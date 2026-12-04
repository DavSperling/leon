import { eq, inArray, like, sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { principalsFor } from '@/server/auth/tenant-context';
import { members, organizations, users } from '@/server/db/schema/auth';
import { connections } from '@/server/db/schema/connections';
import { ingestRuns, sources, turns } from '@/server/db/schema/memory';
import { reportingLines } from '@/server/db/schema/organisation';
import { withTenant } from '@/server/db/with-tenant';
import { textArray } from '@/server/search/filters-sql';
import { adminDb } from '@/test/db';
import { createTestTenant } from '@/test/fixtures';
import { createNouchka, deleteNouchka, indexingState, NOUCHKA, NOUCHKA_SLUG } from './nouchka';

// La file de l'indexation est simulée : les runs restent « queued ».
vi.mock('@/server/pipeline/queue');

// Un seul fichier touche à l'organisation « nouchka » et au domaine nouchka.com : ses tests s'exécutent dans l'ordre.

const HASH = 'hachage-de-test';
const RIEMANN = 'riemann.poincare@nouchka.com';
const KURT = 'kurt.godel@nouchka.com';
const EMMY = 'emmy.noether@nouchka.com';
const RESTRICTED = ['channel:DM Kurt Gödel:2026-12-01', 'file:drive-salary-bands'];

let tenantId: string;
let ids: Map<string, string>; // e-mail → user.id

async function people() {
  return adminDb
    .select({
      userId: users.id,
      memberId: members.id,
      email: users.email,
      emailVerified: users.emailVerified,
      locale: users.locale,
      role: members.role,
      department: members.department,
      job: members.job,
      onboardedAt: members.onboardedAt,
    })
    .from(users)
    .innerJoin(members, eq(members.userId, users.id))
    .where(eq(members.organizationId, tenantId));
}

async function sourcesOf(tenant: string) {
  return adminDb
    .select({
      id: sources.id,
      kind: sources.kind,
      externalId: sources.externalId,
      acl: sources.acl,
    })
    .from(sources)
    .where(eq(sources.tenantId, tenant));
}

async function turnsOf(externalId: string) {
  const [source] = (await sourcesOf(tenantId)).filter((s) => s.externalId === externalId);
  if (!source) throw new Error(`source ${externalId} introuvable`);
  return adminDb
    .select({
      externalId: turns.externalId,
      role: turns.role,
      text: turns.text,
      authorName: turns.authorName,
      authorEmail: turns.authorEmail,
      authorSide: turns.authorSide,
      ts: turns.ts,
      acl: turns.acl,
    })
    .from(turns)
    .where(eq(turns.sourceId, source.id))
    .orderBy(turns.ts, turns.createdAt);
}

const sorted = (list: string[]) => [...list].sort();
const id = (email: string) => {
  const found = ids.get(email);
  if (!found) throw new Error(`${email} introuvable`);
  return found;
};

beforeAll(async () => {
  const created = await createNouchka(adminDb, HASH);
  tenantId = created.tenantId;
  ids = new Map((await people()).map((p) => [p.email, p.userId]));
});

afterAll(async () => {
  await deleteNouchka(adminDb);
});

describe('createNouchka', () => {
  it('crée l’organisation, ses six personnes et le seul compte qui se connecte', async () => {
    const orgs = await adminDb
      .select({ id: organizations.id })
      .from(organizations)
      .where(eq(organizations.slug, NOUCHKA_SLUG));
    expect(orgs).toEqual([{ id: tenantId }]);

    const rows = await people();
    expect(rows).toHaveLength(6);
    for (const row of rows) {
      expect(row.emailVerified).toBe(true);
      expect(row.locale).toBe('en');
      expect(row.onboardedAt).not.toBeNull();
      expect(row.role).toBe(row.email === RIEMANN ? 'owner' : 'member');
    }
    // Un poste de la liste de l'app, pas le titre libre : la page Équipe afficherait « Other ».
    const riemann = rows.find((row) => row.email === RIEMANN);
    expect([riemann?.department, riemann?.job]).toEqual(['leadership', 'ceo']);

    const accounts = await adminDb.execute<{
      userId: string;
      providerId: string;
      password: string;
    }>(
      sql`select "userId", "providerId", password from account
          where "userId" = any(${textArray([...ids.values()])}::uuid[])`,
    );
    expect(accounts.rows).toEqual([
      { userId: id(RIEMANN), providerId: 'credential', password: HASH },
    ]);
  });

  it('rattache chacun à son manager', async () => {
    const rows = await people();
    const emailOf = new Map(rows.map((row) => [row.memberId, row.email]));
    const lines = await adminDb
      .select({ memberId: reportingLines.memberId, managerId: reportingLines.managerId })
      .from(reportingLines)
      .where(eq(reportingLines.tenantId, tenantId));
    const expected = NOUCHKA.members.flatMap((m) => (m.manager ? [`${m.email}>${m.manager}`] : []));
    expect(lines).toHaveLength(5);
    expect(
      sorted(lines.map((l) => `${emailOf.get(l.memberId)}>${emailOf.get(l.managerId)}`)),
    ).toEqual(sorted(expected));
  });

  it('crée quatre connexions de Riemann, jamais relevées, partagées à l’équipe', async () => {
    const rows = await adminDb
      .select({
        provider: connections.provider,
        createdBy: connections.createdBy,
        nextSyncAt: connections.nextSyncAt,
        partage: connections.partage,
        status: connections.status,
      })
      .from(connections)
      .where(eq(connections.tenantId, tenantId));
    expect(sorted(rows.map((r) => r.provider))).toEqual(['drive', 'gmail', 'linear', 'slack']);
    for (const row of rows) {
      expect(row).toMatchObject({ createdBy: id(RIEMANN), nextSyncAt: null, status: 'active' });
      expect(row.partage).toEqual([tenantId]);
    }
  });

  it('range les 20 éléments par outil, le restreint à Riemann et Kurt seuls', async () => {
    const rows = await sourcesOf(tenantId);
    expect(rows).toHaveLength(20);
    const kinds = Object.fromEntries(
      ['gmail', 'slack', 'linear', 'drive'].map((kind) => [
        kind,
        rows.filter((r) => r.kind === kind).length,
      ]),
    );
    const expected = Object.fromEntries(
      ['gmail', 'slack', 'linear', 'drive'].map((kind) => [
        kind,
        NOUCHKA.items.filter((i) => i.source === kind).length,
      ]),
    );
    expect(kinds).toEqual(expected);
    expect(kinds).toEqual({ gmail: 3, slack: 8, linear: 5, drive: 4 });

    const pair = sorted([id(RIEMANN), id(KURT)]);
    for (const row of rows) {
      const restricted = RESTRICTED.includes(row.externalId);
      expect(sorted(row.acl)).toEqual(restricted ? pair : [tenantId]);
      for (const turn of await turnsOf(row.externalId))
        expect(sorted(turn.acl)).toEqual(restricted ? pair : [tenantId]);
    }
    expect(rows.filter((r) => RESTRICTED.includes(r.externalId))).toHaveLength(2);
    const runs = await adminDb
      .select({ acl: ingestRuns.acl })
      .from(ingestRuns)
      .where(eq(ingestRuns.tenantId, tenantId));
    expect(runs).toHaveLength(20);
    expect(runs.filter((r) => sorted(r.acl).join() === pair.join())).toHaveLength(2);
  });

  it('écrit un fil de mails avec ses auteurs, ses dates et le côté de chacun', async () => {
    const thread = await turnsOf('thread:gmail-halden-001');
    expect(
      thread.map((t) => [t.authorName, t.authorEmail, t.authorSide, t.ts.toISOString()]),
    ).toEqual([
      ['Sophie Germain', 'sophie.germain@nouchka.com', 'team', '2026-11-17T09:02:00.000Z'],
      [
        'Grace Holloway',
        'grace.holloway@thehalden.example',
        'external',
        '2026-11-18T20:37:00.000Z',
      ],
      ['Sophie Germain', 'sophie.germain@nouchka.com', 'team', '2026-11-19T08:10:00.000Z'],
    ]);
    expect(thread[1]?.text).toContain('all 600 dinner plates');
  });

  it('écrit un échange Slack avec ses réponses', async () => {
    const day = await turnsOf('channel:ops:2026-11-19');
    expect(day.map((t) => t.authorName)).toEqual([
      'Sophie Germain',
      'Emmy Noether',
      'Riemann Poincaré',
    ]);
    expect(day[0]?.text).toContain('Halden accepted the split');
  });

  it('écrit un ticket Linear : état, description, puis commentaires', async () => {
    const issue = await turnsOf('issue:linear-NOU-148');
    expect(issue.map((t) => [t.role, t.authorName])).toEqual([
      ['document', 'Sophie Germain'],
      ['participant', 'Kurt Gödel'],
      ['document', 'Sophie Germain'],
      ['participant', 'Emmy Noether'],
    ]);
    const etat = issue.find((t) => t.text.startsWith('Status:'));
    expect(etat?.text).toBe('Status: In Progress · Assignee: Emmy Noether');
    expect(etat?.ts.toISOString()).toBe('2026-12-01T16:30:00.000Z');
  });

  it('cache le restreint à Emmy, le montre à Kurt (RLS)', async () => {
    const visible = async (email: string) => {
      const userId = id(email);
      const ctx = { tenantId, userId, principals: await principalsFor(userId, tenantId) };
      const rows = await withTenant(ctx, (tx) =>
        tx
          .select({ externalId: sources.externalId })
          .from(sources)
          .where(eq(sources.tenantId, tenantId)),
      );
      const seenTurns = await withTenant(ctx, (tx) =>
        tx.select({ id: turns.id }).from(turns).where(eq(turns.tenantId, tenantId)),
      );
      return { sources: rows.map((r) => r.externalId), turns: seenTurns.length };
    };
    const emmy = await visible(EMMY);
    const kurt = await visible(KURT);
    expect(emmy.sources).toHaveLength(18);
    expect(emmy.sources.filter((s) => RESTRICTED.includes(s))).toEqual([]);
    expect(sorted(kurt.sources.filter((s) => RESTRICTED.includes(s)))).toEqual(sorted(RESTRICTED));
    expect(kurt.turns - emmy.turns).toBe(2);
  });

  it('se relance sans rien doubler', async () => {
    const again = await createNouchka(adminDb, HASH);
    tenantId = again.tenantId;
    ids = new Map((await people()).map((p) => [p.email, p.userId]));
    expect(again).toMatchObject({ people: 6, connections: 4, sources: 20, turns: 43 });
    expect(await people()).toHaveLength(6);
    expect(await sourcesOf(tenantId)).toHaveLength(20);
    const all = await adminDb
      .select({ id: users.id })
      .from(users)
      .where(like(users.email, '%@nouchka.com'));
    expect(all).toHaveLength(6);
    expect(await indexingState(adminDb, tenantId)).toEqual({
      pending: 20,
      failed: 0,
      error: null,
      passages: 0,
      vectors: 0,
    });
  });

  it('refuse des données hors du domaine, sans rien écrire', async () => {
    const outside = { ...NOUCHKA, workspace: { ...NOUCHKA.workspace, domain: 'example.com' } };
    await expect(createNouchka(adminDb, HASH, outside)).rejects.toThrow('must stay in nouchka.com');
    expect(await sourcesOf(tenantId)).toHaveLength(20);
  });

  it('refuse quand un compte nouchka.com est membre d’une autre organisation', async () => {
    const other = await createTestTenant([]);
    await adminDb.insert(members).values({
      organizationId: other.tenantId,
      userId: id(EMMY),
      role: 'member',
      createdAt: new Date(),
    });
    try {
      await expect(createNouchka(adminDb, HASH)).rejects.toThrow('Refused');
      await expect(deleteNouchka(adminDb)).rejects.toThrow('Refused');
      expect(await sourcesOf(tenantId)).toHaveLength(20);
    } finally {
      await adminDb.delete(organizations).where(eq(organizations.id, other.tenantId));
    }
  });

  it('refuse quand un compte nouchka.com n’est pas un membre des données : on n’efface jamais un inconnu', async () => {
    const [stranger] = await adminDb
      .insert(users)
      .values({ name: 'Inconnu', email: 'stranger@nouchka.com', emailVerified: true })
      .returning({ id: users.id });
    try {
      await expect(createNouchka(adminDb, HASH)).rejects.toThrow('not one of the demo members');
      await expect(deleteNouchka(adminDb)).rejects.toThrow('not one of the demo members');
      expect(await sourcesOf(tenantId)).toHaveLength(20);
      expect(await people()).toHaveLength(6);
    } finally {
      if (stranger) await adminDb.delete(users).where(eq(users.id, stranger.id));
    }
  });
});

describe('indexingState', () => {
  it('compte à part les runs en échec, avec l’erreur de l’un d’eux', async () => {
    await adminDb
      .update(ingestRuns)
      .set({ status: 'failed', error: 'Error: embeddings refusés' })
      .where(eq(ingestRuns.tenantId, tenantId));
    expect(await indexingState(adminDb, tenantId)).toMatchObject({
      pending: 0,
      failed: 20,
      error: 'Error: embeddings refusés',
    });
  });
});

describe('deleteNouchka', () => {
  it('efface tout l’espace et ses comptes, puis ne trouve plus rien', async () => {
    const userIds = [...ids.values()];
    const deleted = await deleteNouchka(adminDb);
    expect(deleted).toEqual({ organizations: 1, users: 6, connections: 4, sources: 20, turns: 43 });

    expect(await sourcesOf(tenantId)).toEqual([]);
    expect(await adminDb.select().from(turns).where(eq(turns.tenantId, tenantId))).toEqual([]);
    expect(
      await adminDb.select().from(ingestRuns).where(eq(ingestRuns.tenantId, tenantId)),
    ).toEqual([]);
    expect(
      await adminDb.select().from(connections).where(eq(connections.tenantId, tenantId)),
    ).toEqual([]);
    expect(await adminDb.select().from(users).where(like(users.email, '%@nouchka.com'))).toEqual(
      [],
    );
    expect(await adminDb.select().from(members).where(inArray(members.userId, userIds))).toEqual(
      [],
    );
    const accounts = await adminDb.execute(
      sql`select 1 from account where "userId" = any(${textArray(userIds)}::uuid[])`,
    );
    expect(accounts.rows).toEqual([]);
    expect(
      await adminDb.select().from(organizations).where(eq(organizations.slug, NOUCHKA_SLUG)),
    ).toEqual([]);

    expect(await deleteNouchka(adminDb)).toEqual({
      organizations: 0,
      users: 0,
      connections: 0,
      sources: 0,
      turns: 0,
    });
  });
});
