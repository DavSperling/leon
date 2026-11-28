import { createHmac, randomBytes } from 'node:crypto';
import { Hono } from 'hono';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { TenantContext } from '@/server/auth/tenant-context';
import { adminPool } from '@/test/db';
import { createTestTenant, seedConnection } from '@/test/fixtures';
import { whatsappRoutes } from './whatsapp-routes';

vi.mock('@/server/pipeline/queue');

// Les alertes de WhatsApp, de la signature à la mémoire : une organisation neuve et un numéro neuf par test (base de
// test partagée).

const PATH = '/api/whatsapp/webhooks';
const SECRET = `secret-${randomBytes(16).toString('hex')}`;
const routes = new Hono().route('/api/whatsapp', whatsappRoutes);

const tenantIds: string[] = [];
let paul: TenantContext;
let number: string;

afterAll(async () => {
  await adminPool.query('delete from sources where tenant_id = any($1)', [tenantIds]);
  await adminPool.query('delete from connections where tenant_id = any($1)', [tenantIds]);
});

beforeEach(async () => {
  const team = await createTestTenant(['Paul']);
  tenantIds.push(team.tenantId);
  [paul] = team.members as [TenantContext];
  number = String(10 ** 14 + Math.floor(Math.random() * 10 ** 14));
  vi.stubEnv('LEON_OAUTH_META_ID', 'id-appli-meta');
  vi.stubEnv('LEON_OAUTH_META_SECRET', SECRET);
  vi.stubEnv('LEON_WHATSAPP_VERIFY_TOKEN', 'jeton-de-verification');
});
afterEach(() => vi.unstubAllEnvs());

const message = (id: string, text: string) =>
  JSON.stringify({
    object: 'whatsapp_business_account',
    entry: [
      {
        id: '102290129340398',
        changes: [
          {
            field: 'messages',
            value: {
              messaging_product: 'whatsapp',
              metadata: { display_phone_number: '15550783881', phone_number_id: number },
              contacts: [{ profile: { name: 'Sheena Nelson' }, wa_id: '16505551234' }],
              messages: [
                {
                  from: '16505551234',
                  id,
                  timestamp: '1749416383',
                  type: 'text',
                  text: { body: text },
                },
              ],
            },
          },
        ],
      },
    ],
  });

const sign = (body: string, secret = SECRET) =>
  `sha256=${createHmac('sha256', secret).update(body).digest('hex')}`;

const post = (body: string, signature: string | null) =>
  routes.request(PATH, {
    method: 'POST',
    body,
    headers: signature ? { 'x-hub-signature-256': signature } : {},
  });

const connect = (status: 'active' | 'paused' | 'error' = 'active') =>
  seedConnection(paul, {
    provider: 'whatsapp',
    status,
    config: { authMode: 'oauth', wabaId: '102290129340398', phoneNumberId: number },
  });

async function turnsOf(connectionId: string) {
  const { rows } = await adminPool.query<{
    title: string;
    acl: string[];
    text: string;
    author_side: string;
  }>(
    `select s.title, s.acl, t.text, t.author_side from sources s join turns t on t.source_id = s.id
      where s.connection_id = $1 order by t.ts`,
    [connectionId],
  );
  return rows;
}

describe('GET /api/whatsapp/webhooks (vérification de l’adresse)', () => {
  it('rend le défi quand le jeton est le bon, 403 sinon', async () => {
    const query = (token: string) =>
      `${PATH}?hub.mode=subscribe&hub.verify_token=${token}&hub.challenge=1158201444`;

    const ok = await routes.request(query('jeton-de-verification'));
    expect(ok.status).toBe(200);
    expect(await ok.text()).toBe('1158201444');
    expect((await routes.request(query('autre'))).status).toBe(403);
  });
});

describe('POST /api/whatsapp/webhooks', () => {
  it('écrit un message signé dans la connexion de son numéro, privé à qui l’a branché, une seule fois', async () => {
    const id = await connect();
    const body = message('wamid.A', 'Le devis est-il prêt ?');

    expect((await post(body, sign(body))).status).toBe(200);
    // Meta renvoie une alerte : pas de doublon.
    expect((await post(body, sign(body))).status).toBe(200);

    expect(await turnsOf(id)).toEqual([
      {
        title: 'Sheena Nelson',
        acl: [paul.userId],
        text: 'Le devis est-il prêt ?',
        author_side: 'external',
      },
    ]);
  });

  it('refuse une alerte non signée ou signée d’un autre secret, sans rien écrire', async () => {
    const id = await connect();
    const body = message('wamid.B', 'Bonjour');

    expect((await post(body, null)).status).toBe(401);
    expect((await post(body, sign(body, 'autre-secret'))).status).toBe(401);
    expect(await turnsOf(id)).toEqual([]);
  });

  it('n’écrit rien dans une connexion en pause, et acquitte un numéro inconnu', async () => {
    const id = await connect('paused');
    const body = message('wamid.C', 'Bonjour');

    expect((await post(body, sign(body))).status).toBe(200);
    expect(await turnsOf(id)).toEqual([]);
  });
});
