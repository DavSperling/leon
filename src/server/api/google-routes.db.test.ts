import { randomUUID } from 'node:crypto';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { TenantContext } from '@/server/auth/tenant-context';
import { enqueueDueSyncs } from '@/server/connectors/sync';
import { adminPool } from '@/test/db';
import { createTestTenant, seedConnection } from '@/test/fixtures';
import { app } from './app';

vi.mock('@/server/connectors/sync', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/server/connectors/sync')>()),
  enqueueDueSyncs: vi.fn(async () => 1),
}));

const PATH = '/api/google/notifications';
const SECRET = 'secret-des-alertes-gmail';
const LATER = new Date(Date.now() + 15 * 60_000);

const tenantIds: string[] = [];
let paul: TenantContext;
// Les adresses se comparent dans toutes les entreprises : celle d'un test porte sa marque.
let address: string;

afterAll(async () => {
  await adminPool.query('delete from connections where tenant_id = any($1)', [tenantIds]);
});

beforeEach(async () => {
  vi.stubEnv('LEON_GMAIL_PUSH_TOKEN', SECRET);
  vi.mocked(enqueueDueSyncs).mockClear();
  const team = await createTestTenant(['Paul']);
  tenantIds.push(team.tenantId);
  [paul] = team.members as [TenantContext];
  address = `paul-${randomUUID()}@acme.test`;
});
afterEach(() => vi.unstubAllEnvs());

// Une connexion de l'adresse, relevée dans un quart d'heure.
const connection = (
  input: {
    status?: 'active' | 'paused' | 'error';
    provider?: 'gmail' | 'outlook';
    key?: string;
  } = {},
) =>
  seedConnection(paul, {
    provider: input.provider ?? 'gmail',
    status: input.status ?? 'active',
    nextSyncAt: LATER,
    config: { authMode: 'oauth', accountKey: input.key ?? address },
  });

// Dans combien de secondes la connexion est due (négatif : déjà due).
async function dueIn(connectionId: string): Promise<number> {
  const { rows } = await adminPool.query<{ seconds: number }>(
    'select extract(epoch from next_sync_at - now())::float8 as seconds from connections where id = $1',
    [connectionId],
  );
  return rows[0]?.seconds ?? Number.NaN;
}

// L'enveloppe de Pub/Sub, telle que la doc de Gmail la montre.
const envelope = (data: string) =>
  JSON.stringify({
    message: { data, messageId: '2070443601311540', publishTime: '2026-11-28T10:00:00.000Z' },
    subscription: 'projects/leon-essai/subscriptions/gmail',
  });
const encode = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64url');

const send = (body: string, token: string | null = SECRET) =>
  app.request(token === null ? PATH : `${PATH}?token=${encodeURIComponent(token)}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body,
  });
const alert = (emailAddress: string, token?: string | null) =>
  send(envelope(encode({ emailAddress, historyId: '9876543210' })), token);

describe('POST /api/google/notifications : les alertes de Gmail (0105)', () => {
  it('rend due tout de suite la connexion Gmail de l’adresse, quelle que soit sa casse, et met sa relève en file', async () => {
    const id = await connection();

    const response = await alert(address.toUpperCase());

    expect(response.status).toBe(204);
    expect(await dueIn(id)).toBeLessThanOrEqual(0);
    expect(enqueueDueSyncs).toHaveBeenCalledTimes(1);
  });

  it('ne réveille ni une connexion en pause ou en erreur, ni une autre adresse, ni un autre outil', async () => {
    const ids = [
      await connection({ status: 'paused' }),
      await connection({ status: 'error' }),
      await connection({ key: `autre-${randomUUID()}@acme.test` }),
      await connection({ provider: 'outlook' }),
    ];

    expect((await alert(address)).status).toBe(204);

    for (const id of ids) expect(await dueIn(id)).toBeGreaterThan(600);
    expect(enqueueDueSyncs).not.toHaveBeenCalled();
  });

  it('au plus une relève par minute : une alerte pendant une relève la refait une minute après son début', async () => {
    const id = await connection();
    await adminPool.query(
      "update connections set last_sync_started_at = now() - interval '20 seconds' where id = $1",
      [id],
    );

    await alert(address);
    const first = await dueIn(id);
    expect(first).toBeGreaterThan(30);
    expect(first).toBeLessThanOrEqual(40);

    // Une échéance plus proche, demandée depuis le début de la relève (« Synchroniser maintenant »), reste.
    await adminPool.query(
      "update connections set next_sync_at = now() + interval '5 seconds' where id = $1",
      [id],
    );
    await alert(address);
    expect(await dueIn(id)).toBeLessThanOrEqual(5);
  });

  it('refuse une alerte sans le bon secret, et n’existe pas sans secret réglé', async () => {
    const id = await connection();

    expect((await alert(address, null)).status).toBe(401);
    expect((await alert(address, 'pas-le-secret')).status).toBe(401);
    vi.stubEnv('LEON_GMAIL_PUSH_TOKEN', '');
    expect((await alert(address)).status).toBe(404);

    expect(await dueIn(id)).toBeGreaterThan(600);
  });

  it('refuse une enveloppe ou une alerte illisible', async () => {
    const id = await connection();

    for (const body of [
      'pas du json',
      JSON.stringify({ message: {} }),
      envelope('@@ pas du base64 @@'),
      envelope(encode({ historyId: '1' })),
      envelope(encode({ emailAddress: 'pas une adresse', historyId: '1' })),
    ]) {
      expect((await send(body)).status).toBe(400);
    }
    expect(await dueIn(id)).toBeGreaterThan(600);
  });
});
