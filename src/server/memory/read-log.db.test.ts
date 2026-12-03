import { randomUUID } from 'node:crypto';
import { eq, sql } from 'drizzle-orm';
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';
import type { TenantContext } from '@/server/auth/tenant-context';
import { readLog, sources } from '@/server/db/schema/memory';
import { withTenant } from '@/server/db/with-tenant';
import { adminDb, adminPool } from '@/test/db';
import { createTestTenant, ouvrir, seedSource } from '@/test/fixtures';
import { dropTeams, newTeam } from '@/test/seed-indexed';
import { seedRun } from '@/test/seed-search';
import { LECTURES_MAX, lecturesChezMoi, recordReads } from './read-log';

// withTenant reste celui de l'app ; `entreDeux.avant`, s'il est posé, s'exécute une fois juste avant la première
// insertion qui suit : une source qui change entre la sélection et l'insertion de recordReads.
const entreDeux = vi.hoisted(() => ({ avant: null as null | (() => Promise<unknown>) }));
vi.mock('@/server/db/with-tenant', async (importOriginal) => {
  const original = await importOriginal<typeof import('@/server/db/with-tenant')>();
  const withTenant: typeof original.withTenant = (ctx, fn) =>
    original.withTenant(ctx, (tx) =>
      fn(
        new Proxy(tx, {
          get(target, prop, receiver) {
            const avant = entreDeux.avant;
            if (prop !== 'insert' || avant === null) return Reflect.get(target, prop, receiver);
            entreDeux.avant = null;
            return (table: Parameters<typeof target.insert>[0]) => ({
              values: async (rows: unknown) => {
                await avant();
                return target.insert(table).values(rows as never);
              },
            });
          },
        }),
      ),
    );
  return { ...original, withTenant };
});

async function seedRead(
  ctx: TenantContext,
  input: { sourceId: string; acl: string[]; client?: string; passageId?: string; at?: Date },
): Promise<string> {
  const [row] = await adminDb
    .insert(readLog)
    .values({
      tenantId: ctx.tenantId,
      userId: ctx.userId,
      client: input.client ?? 'claude-code',
      tool: 'fetch',
      sourceId: input.sourceId,
      passageId: input.passageId ?? null,
      acl: input.acl,
      at: input.at,
    })
    .returning({ id: readLog.id });
  if (!row) throw new Error('lecture de test non créée');
  return row.id;
}

// Paul et Marie dans une équipe, Zoé dans une autre. Une source privée à Paul, une source d'équipe (outil),
// une source de Zoé. Paul lit la sienne, Marie lit celle de l'équipe, Zoé lit la sienne.
async function seedScenario() {
  const team = await createTestTenant(['Paul Martin', 'Marie Durand']);
  const other = await createTestTenant(['Zoé Bernard']);
  const [paul, marie] = team.members as [TenantContext, TenantContext];
  const [zoe] = other.members as [TenantContext];
  const paulSource = await seedSource(paul, { kind: 'claude_code', title: 'Session ACME' });
  const [teamSource] = await adminDb
    .insert(sources)
    .values({
      tenantId: team.tenantId,
      kind: 'github',
      externalId: randomUUID(),
      ownerUserId: paul.userId,
      title: 'Ticket 12',
      acl: [team.tenantId],
    })
    .returning({ id: sources.id });
  if (!teamSource) throw new Error('source d’équipe non créée');
  const zoeSource = await seedSource(zoe, { kind: 'chatgpt', title: 'Relance ACME' });
  return {
    paul,
    marie,
    zoe,
    paulSourceId: paulSource.sourceId,
    teamSourceId: teamSource.id,
    paulRead: await seedRead(paul, { sourceId: paulSource.sourceId, acl: [paul.userId] }),
    marieRead: await seedRead(marie, {
      sourceId: teamSource.id,
      acl: [team.tenantId],
      client: 'interface',
    }),
    zoeRead: await seedRead(zoe, { sourceId: zoeSource.sourceId, acl: [zoe.userId] }),
  };
}

describe('recordReads', () => {
  const readsOf = (sourceId: string) =>
    adminDb.select().from(readLog).where(eq(readLog.sourceId, sourceId));

  it('journalise la lecture avec l’accès de la source et le passage lu', async () => {
    const s = await seedScenario();
    const passageId = randomUUID();

    const written = await recordReads(s.paul, {
      tool: 'search',
      client: 'claude-code',
      reads: [{ sourceId: s.paulSourceId, passageId }],
    });

    expect(written).toEqual(new Set([s.paulSourceId]));
    const rows = await readsOf(s.paulSourceId);
    const row = rows.find((entry) => entry.passageId === passageId);
    expect(row).toMatchObject({
      tenantId: s.paul.tenantId,
      userId: s.paul.userId,
      client: 'claude-code',
      tool: 'search',
      sourceId: s.paulSourceId,
      acl: [s.paul.userId],
    });
  });

  it('journalise une lecture de source entière sans passage, avec l’accès d’équipe d’une source d’équipe', async () => {
    const s = await seedScenario();

    await recordReads(s.marie, {
      tool: 'fetch',
      client: 'cursor',
      reads: [{ sourceId: s.teamSourceId }],
    });

    const rows = await readsOf(s.teamSourceId);
    const row = rows.find((entry) => entry.client === 'cursor');
    expect(row).toMatchObject({ userId: s.marie.userId, passageId: null, acl: [s.marie.tenantId] });
  });

  it('n’écrit rien et rend false pour une source que le lecteur ne voit pas', async () => {
    const s = await seedScenario();
    const before = (await readsOf(s.paulSourceId)).length;

    const written = await recordReads(s.marie, {
      tool: 'fetch',
      client: 'claude-code',
      reads: [{ sourceId: s.paulSourceId }],
    });

    expect(written.size).toBe(0);
    expect(await readsOf(s.paulSourceId)).toHaveLength(before);
  });

  it('n’écrit rien pour une source d’une autre organisation', async () => {
    const s = await seedScenario();

    const written = await recordReads(s.zoe, {
      tool: 'fetch',
      client: 'claude-code',
      reads: [{ sourceId: s.paulSourceId }],
    });

    expect(written.size).toBe(0);
  });

  it('dans un lot, note les sources visibles et omet les autres', async () => {
    const s = await seedScenario();
    const before = (await readsOf(s.paulSourceId)).length;
    const [first, second] = [randomUUID(), randomUUID()];

    const written = await recordReads(s.marie, {
      tool: 'search',
      client: 'cursor',
      reads: [
        { sourceId: s.teamSourceId, passageId: first },
        { sourceId: s.paulSourceId, passageId: randomUUID() },
        { sourceId: s.teamSourceId, passageId: second },
      ],
    });

    expect(written).toEqual(new Set([s.teamSourceId]));
    const rows = (await readsOf(s.teamSourceId)).filter((row) => row.client === 'cursor');
    expect(rows.map((row) => row.passageId).sort()).toEqual([first, second].sort());
    expect(await readsOf(s.paulSourceId)).toHaveLength(before);
  });

  it('note la session de la lecture quand le corps la donne, null sinon (D35)', async () => {
    const s = await seedScenario();

    await recordReads(s.paul, {
      tool: 'thread',
      client: 'claude_code',
      session: 's-1',
      reads: [{ sourceId: s.paulSourceId }],
    });
    await recordReads(s.paul, {
      tool: 'threads',
      client: 'cli',
      reads: [{ sourceId: s.paulSourceId }],
    });

    const rows = (await readsOf(s.paulSourceId)).filter((row) => row.tool !== 'fetch');
    expect(rows.map(({ tool, client, session }) => ({ tool, client, session }))).toEqual(
      expect.arrayContaining([
        { tool: 'thread', client: 'claude_code', session: 's-1' },
        { tool: 'threads', client: 'cli', session: null },
      ]),
    );
    expect(rows).toHaveLength(2);
  });

  it('tout ou rien (whole) : une seule source invisible et rien n’est noté', async () => {
    const s = await seedScenario();
    const before = (await readsOf(s.teamSourceId)).length;

    const written = await recordReads(s.marie, {
      tool: 'briefing',
      client: 'chatgpt',
      reads: [{ sourceId: s.teamSourceId }, { sourceId: s.paulSourceId }],
      whole: true,
    });

    expect(written.size).toBe(0);
    expect(await readsOf(s.teamSourceId)).toHaveLength(before);
  });
});

// Lire chez l'auteur (0109) : une ligne ouverte se note au lecteur et à l'auteur, par partage, et l'auteur la voit.
describe('lectures par partage', () => {
  const PROJET = 'github.com/acme/leon';
  const created: string[] = [];
  afterAll(() => dropTeams(created));
  const lecteur = (ctx: TenantContext): TenantContext => ({ ...ctx, partages: true });
  const lecturesDe = (ctx: TenantContext) =>
    adminDb
      .select({ sourceId: readLog.sourceId, acl: readLog.acl, parPartage: readLog.parPartage })
      .from(readLog)
      .where(eq(readLog.userId, ctx.userId));

  // Amos, David et Bob d'une organisation. Amos ouvre le code de PROJET à David ; `equipe` : une source d'Amos lisible
  // de toute l'équipe.
  const partage = async () => {
    const { tenantId, members } = await newTeam(['Amos', 'David', 'Bob'], created);
    const [amos, david, bob] = members as [TenantContext, TenantContext, TenantContext];
    const { sourceId } = await seedRun(amos, {
      kind: 'claude_code',
      title: 'Session du paiement',
      metadata: { project: PROJET },
      status: 'done',
    });
    const equipe = (await seedRun(amos, { kind: 'github', acl: [tenantId], status: 'done' }))
      .sourceId;
    await ouvrir(amos, 'code', PROJET, david.userId);
    return { tenantId, amos, david, bob, sourceId, equipe };
  };

  it('une ligne ouverte lue par le destinataire : [lecteur, auteur], par partage, et l’auteur la voit', async () => {
    const { amos, david, bob, sourceId } = await partage();

    const noted = await recordReads(lecteur(david), {
      tool: 'thread',
      client: 'cli',
      reads: [{ sourceId }],
    });
    // L'auteur qui relit sa ligne : rien ne change.
    await recordReads(lecteur(amos), { tool: 'fetch', client: 'cli', reads: [{ sourceId }] });

    expect([...noted]).toEqual([sourceId]);
    expect(await lecturesDe(david)).toEqual([
      { sourceId, acl: [david.userId, amos.userId], parPartage: true },
    ]);
    expect(await lecturesDe(amos)).toEqual([{ sourceId, acl: [amos.userId], parPartage: false }]);
    expect(await lecturesChezMoi(amos, [david.userId, amos.userId])).toEqual([
      {
        lecteur: david.userId,
        at: expect.any(Date),
        titre: 'Session du paiement',
        kind: 'claude_code',
        sourceId,
        metadata: null,
      },
    ]);
    // Ni le lecteur, ni un tiers, qui ne voit pas non plus la ligne du journal.
    expect(await lecturesChezMoi(david, [david.userId])).toEqual([]);
    expect(await lecturesChezMoi(bob, [david.userId])).toEqual([]);
    expect(
      await withTenant(bob, (tx) =>
        tx.select().from(readLog).where(eq(readLog.userId, david.userId)),
      ),
    ).toEqual([]);
    expect(await lecturesChezMoi(amos, [])).toEqual([]);
  });

  it('ouvertesSeules : une ligne d’équipe ne se note pas, même ouverte ; une ligne ouverte oui', async () => {
    const { tenantId, amos, david, sourceId, equipe } = await partage();
    await ouvrir(amos, 'dev', null, david.userId);

    const noted = await recordReads(lecteur(david), {
      tool: 'fetch',
      client: 'interface',
      reads: [{ sourceId: equipe }, { sourceId }],
      ouvertesSeules: true,
    });
    expect([...noted]).toEqual([sourceId]);
    // Sans ouvertesSeules, la ligne d'équipe se note avec son accès : David la voit par l'équipe, pas par le partage.
    await recordReads(lecteur(david), {
      tool: 'fetch',
      client: 'interface',
      reads: [{ sourceId: equipe }],
    });

    expect(await lecturesDe(david)).toEqual(
      expect.arrayContaining([
        { sourceId, acl: [david.userId, amos.userId], parPartage: true },
        { sourceId: equipe, acl: [tenantId], parPartage: false },
      ]),
    );
    expect(await lecturesDe(david)).toHaveLength(2);
  });

  it('lecturesChezMoi : les 20 dernières sources lues par partage des lecteurs donnés, les plus récentes d’abord', async () => {
    const { tenantId, amos, david, bob, sourceId, equipe } = await partage();
    const lues25 = await adminDb
      .insert(sources)
      .values(
        Array.from({ length: 25 }, () => ({
          tenantId,
          kind: 'claude_code' as const,
          externalId: randomUUID(),
          ownerUserId: amos.userId,
          metadata: { project: PROJET },
          acl: [amos.userId],
        })),
      )
      .returning({ id: sources.id });
    const t0 = Date.now();
    const lecture = (ctx: TenantContext, source: string, parPartage: boolean, minutes: number) => ({
      tenantId,
      userId: ctx.userId,
      client: 'cli',
      tool: 'fetch' as const,
      sourceId: source,
      acl: parPartage ? [ctx.userId, amos.userId] : [tenantId],
      parPartage,
      at: new Date(t0 - minutes * 60_000),
    });
    await adminDb.insert(readLog).values([
      ...lues25.map((lue, i) => lecture(david, lue.id, true, i + 1)),
      // La plus récente, une lecture d'équipe : jamais. Celle de Bob : seulement s'il est demandé.
      lecture(david, equipe, false, 0),
      lecture(bob, sourceId, true, 0.5),
    ]);

    const lues = await lecturesChezMoi(amos, [david.userId]);

    expect(lues.map((lue) => lue.at.getTime())).toEqual(
      Array.from({ length: LECTURES_MAX }, (_, i) => t0 - (i + 1) * 60_000),
    );
    expect(new Set(lues.map((lue) => lue.lecteur))).toEqual(new Set([david.userId]));
    const deux = await lecturesChezMoi(amos, [david.userId, bob.userId]);
    expect(deux).toHaveLength(LECTURES_MAX);
    expect(deux[0]?.lecteur).toBe(bob.userId);
  });

  it('lecturesChezMoi : trois passages d’une même session lus en une recherche font une seule ligne', async () => {
    const { amos, david, sourceId } = await partage();

    await recordReads(lecteur(david), {
      tool: 'search',
      client: 'cli',
      reads: [1, 2, 3].map(() => ({ sourceId, passageId: randomUUID() })),
    });

    expect((await lecturesChezMoi(amos, [david.userId])).map((lue) => lue.sourceId)).toEqual([
      sourceId,
    ]);
  });

  it('recopier l’accès d’une source ne réécrit pas une lecture par partage', async () => {
    const { tenantId, amos, david } = await partage();
    const document = (await seedRun(amos, { kind: 'document', status: 'done' })).sourceId;
    await ouvrir(amos, 'documents', null, david.userId);
    await recordReads(lecteur(david), {
      tool: 'fetch',
      client: 'cli',
      reads: [{ sourceId: document }],
    });

    const { rows } = await withTenant(amos, (tx) =>
      tx.execute<{ ok: boolean }>(
        sql`select partager_document(${document}, array[${tenantId}]::uuid[]) as ok`,
      ),
    );

    expect(rows).toEqual([{ ok: true }]);
    expect(await lecturesDe(david)).toEqual([
      { sourceId: document, acl: [david.userId, amos.userId], parPartage: true },
    ]);
  });

  it('une lecture se note au nom du lecteur seulement', async () => {
    // Une source qu'il voit par l'équipe : seul lecteur_insere peut refuser.
    const { tenantId, amos, david, equipe } = await partage();

    await expect(
      withTenant(david, (tx) =>
        tx.insert(readLog).values({
          tenantId,
          userId: amos.userId,
          client: 'cli',
          tool: 'fetch',
          sourceId: equipe,
          acl: [tenantId],
        }),
      ),
    ).rejects.toMatchObject({ cause: { code: '42501' } });
  });

  // La base pose l'accès et le drapeau d'une lecture de source (0109, poser_acces_lecture), quoi qu'écrive l'app.
  const noter = (ctx: TenantContext, sourceId: string, acl: string[], parPartage: boolean) =>
    withTenant(ctx, (tx) =>
      tx.insert(readLog).values({
        tenantId: ctx.tenantId,
        userId: ctx.userId,
        client: 'cli',
        tool: 'fetch',
        sourceId,
        acl,
        parPartage,
      }),
    );

  it('la base pose l’accès d’une lecture par partage : [lecteur] écrit par l’app devient [lecteur, auteur]', async () => {
    const { amos, david, sourceId } = await partage();

    await noter(lecteur(david), sourceId, [david.userId], false);

    expect(await lecturesDe(david)).toEqual([
      { sourceId, acl: [david.userId, amos.userId], parPartage: true },
    ]);
    expect(await lecturesChezMoi(amos, [david.userId])).toHaveLength(1);
  });

  it('une ligne d’équipe marquée par partage par l’app est ramenée à son accès', async () => {
    const { tenantId, amos, david, equipe } = await partage();

    await noter(lecteur(david), equipe, [david.userId, amos.userId], true);

    expect(await lecturesDe(david)).toEqual([
      { sourceId: equipe, acl: [tenantId], parPartage: false },
    ]);
  });

  it('une lecture d’une source que le lecteur ne voit pas est refusée : pas de fausse lecture chez l’auteur', async () => {
    const { amos, david } = await partage();
    const fermee = (await seedRun(amos, { kind: 'chatgpt', status: 'done' })).sourceId;

    await expect(
      noter(lecteur(david), fermee, [david.userId, amos.userId], true),
    ).rejects.toMatchObject({ cause: { code: '42501' } });
    expect(await lecturesChezMoi(amos, [david.userId])).toEqual([]);
  });

  it('une lecture par partage n’entre jamais dans l’état d’un fil du lecteur', async () => {
    const { david, sourceId } = await partage();
    const sienne = (await seedRun(david, { kind: 'slack', status: 'done' })).sourceId;
    const externalId = randomUUID();
    const session = (await seedRun(david, { kind: 'claude_code', externalId, status: 'done' }))
      .sourceId;
    // Lues pendant la session, par sa date et par son identifiant.
    await recordReads(lecteur(david), {
      tool: 'thread',
      client: 'claude_code',
      session: externalId,
      reads: [{ sourceId }, { sourceId: sienne }],
    });

    const { rows } = await withTenant(david, (tx) =>
      tx.execute<{ id: string }>(sql`select sources_lues_pendant(array[${session}]::uuid[]) as id`),
    );

    expect(rows).toEqual([{ id: sienne }]);
  });

  describe('une source qui se ferme pendant la lecture', () => {
    afterEach(() => {
      vi.restoreAllMocks();
      entreDeux.avant = null;
    });

    it('la base refuse sa lecture, recordReads se refait une fois sans elle, et la reprise se note', async () => {
      const { david, sourceId } = await partage();
      const sienne = (await seedRun(david, { kind: 'slack', status: 'done' })).sourceId;
      const info = vi.spyOn(console, 'info');
      // Entre la sélection et l'insertion, la session d'Amos passe sur un autre dépôt : elle perd la clé ouverte à David.
      entreDeux.avant = () =>
        adminPool.query(
          `update sources set metadata = jsonb_set(metadata, '{project}', '"github.com/acme/autre"')
            where id = $1`,
          [sourceId],
        );

      const noted = await recordReads(lecteur(david), {
        tool: 'fetch',
        client: 'cli',
        reads: [{ sourceId }, { sourceId: sienne }],
      });

      expect(entreDeux.avant).toBeNull();
      expect([...noted]).toEqual([sienne]);
      expect(await lecturesDe(david)).toEqual([
        { sourceId: sienne, acl: [david.userId], parPartage: false },
      ]);
      expect(info.mock.calls.filter(([, quoi]) => quoi === 'reprise')).toEqual([
        ['[leon]', 'reprise', { label: 'journal.lecture', code: '42501', essai: 1 }],
      ]);
    });
  });
});
