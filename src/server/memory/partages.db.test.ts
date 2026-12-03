import { randomUUID } from 'node:crypto';
import { eq, sql } from 'drizzle-orm';
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';
import { listGroups } from '@/server/auth/groupes';
import { listMembers } from '@/server/auth/members';
import type { TenantContext } from '@/server/auth/tenant-context';
import { members as memberTable, users } from '@/server/db/schema/auth';
import { groupes, membresGroupe } from '@/server/db/schema/groupes';
import { readLog, sources } from '@/server/db/schema/memory';
import { withTenant } from '@/server/db/with-tenant';
import { createFakeEmbedder } from '@/server/embeddings/fake-embedder';
import { indexIngestRun } from '@/server/search/index-run';
import { adminDb, adminPool } from '@/test/db';
import { seedSource, seedThread } from '@/test/fixtures';
import { bloquePar, interbloquer, ligne } from '@/test/interblocage';
import { dropTeams, newTeam, seedIndexed } from '@/test/seed-indexed';
import { seedRun } from '@/test/seed-search';
import { listPartages, ouvrirPartage, readSharing, refermerPartage, TAMPON_LOT } from './partages';

// Ouvrir et refermer (0109, docs/specs/2026-12-01-partage-memoire.md) : en trois temps, la clé, le tamponnage par lots,
// puis le partage ; à un membre actif ou à un groupe de l'organisation, jamais à soi ; le code, dépôt GitHub par dépôt.

const PROJET = 'github.com/acme/leon';

const created: string[] = [];
afterAll(() => dropTeams(created));
afterEach(() => {
  vi.restoreAllMocks();
});

// Amos, David et Zoé (compte supprimé) d'une organisation, `ailleurs` membre d'une autre, `groupe` un groupe libre de
// la première.
const equipe = async () => {
  const { tenantId, members } = await newTeam(['Amos', 'David', 'Zoé'], created);
  const [amos, david, zoe] = members as [TenantContext, TenantContext, TenantContext];
  await adminDb.update(users).set({ deletedAt: new Date() }).where(eq(users.id, zoe.userId));
  const [ailleurs] = (await newTeam(['Ailleurs'], created)).members as [TenantContext];
  const [row] = await adminDb
    .insert(groupes)
    .values({ tenantId, nom: 'Produit' })
    .returning({ id: groupes.id });
  return { amos, david, zoe, ailleurs, groupe: row?.id ?? '' };
};

// Hors RLS : les sources de l'auteur sur ce dépôt, et leurs tours, passages et vecteurs, qui n'ont pas la clé de leur
// source ou pas de clé (un vecteur n'en porte pas : celle de son passage, 0109 variante B).
const sansCleDetail = async (owner: TenantContext, projet: string) =>
  (
    await adminPool.query<{ sources: number; tours: number; passages: number; vecteurs: number }>(
      `with s as (select id, cle_partage from sources
                   where owner_user_id = $1 and metadata->>'project' = $2)
       select (select count(*)::int from s where s.cle_partage is null) as sources,
              (select count(*)::int from turns t join s on s.id = t.source_id
                where t.cle_partage is distinct from s.cle_partage or t.cle_partage is null) as tours,
              (select count(*)::int from passages p join s on s.id = p.source_id
                where p.cle_partage is distinct from s.cle_partage or p.cle_partage is null) as passages,
              (select count(*)::int from passage_vectors v join passages p on p.id = v.passage_id
                 join s on s.id = p.source_id
                where p.cle_partage is distinct from s.cle_partage or p.cle_partage is null) as vecteurs`,
      [owner.userId, projet],
    )
  ).rows[0];

// Hors RLS : les vecteurs des sources de l'auteur sur ce dépôt, pour que « aucun sans clé » ne passe pas à vide.
const vecteurs = async (owner: TenantContext, projet: string) =>
  (
    await adminPool.query<{ n: number }>(
      `select count(*)::int as n from passage_vectors v join passages p on p.id = v.passage_id
         join sources s on s.id = p.source_id
        where s.owner_user_id = $1 and s.metadata->>'project' = $2`,
      [owner.userId, projet],
    )
  ).rows[0]?.n;

describe('ouvrirPartage', () => {
  it('ouvre, liste et referme ; ouvrir deux fois ne double rien', async () => {
    const { amos, david } = await equipe();
    const input = { famille: 'code', projet: PROJET, destinataire: david.userId };
    expect(await ouvrirPartage(amos, input)).toBe('ok');
    expect(await ouvrirPartage(amos, input)).toBe('ok');
    const [ligne] = await listPartages(amos);
    expect(await listPartages(amos)).toEqual([
      {
        cleId: expect.any(String),
        famille: 'code',
        projet: PROJET,
        destinataire: david.userId,
        creeLe: expect.any(Date),
      },
    ]);
    expect(await listPartages(david)).toEqual([]);
    expect(
      await refermerPartage(david, { cleId: ligne?.cleId ?? '', destinataire: david.userId }),
    ).toBe(false);
    expect(await refermerPartage(amos, { cleId: 'pas-un-id', destinataire: david.userId })).toBe(
      false,
    );
    expect(
      await refermerPartage(amos, { cleId: ligne?.cleId ?? '', destinataire: david.userId }),
    ).toBe(true);
    expect(await listPartages(amos)).toEqual([]);
  });

  it('un membre retiré emporte ses partages : réinvité, il ne retrouve rien', async () => {
    const { amos, david } = await equipe();
    const session = await seedIndexed(amos, { kind: 'claude_code', metadata: { project: PROJET } });
    expect(
      await ouvrirPartage(amos, { famille: 'code', projet: PROJET, destinataire: david.userId }),
    ).toBe('ok');
    const [membre] = await adminDb
      .delete(memberTable)
      .where(eq(memberTable.userId, david.userId))
      .returning();
    if (membre) await adminDb.insert(memberTable).values({ ...membre, id: randomUUID() });
    const visible = await withTenant({ ...david, partages: true }, (tx) =>
      tx.execute(sql`select id from sources where id = ${session.sourceId}`),
    );

    expect(await listPartages(amos)).toEqual([]);
    expect(visible.rows).toEqual([]);
  });

  // Le partage (étape 3) tient les adhésions de l'auteur et du destinataire jusqu'à sa validation : le retrait de l'un
  // ou de l'autre l'attend, puis son déclencheur emporte le partage validé.
  it.each([
    ['du destinataire', 'david'],
    ['de l’auteur', 'amos'],
  ] as const)(
    'un retrait %s pendant le partage l’emporte : réinvité, rien ne se rallume',
    async (_, qui) => {
      const equipier = await equipe();
      const { amos, david } = equipier;
      const session = await seedIndexed(amos, {
        kind: 'claude_code',
        metadata: { project: PROJET },
      });
      const cle = await withTenant(amos, async (tx) => {
        const { rows } = await tx.execute<{ cle: string }>(
          sql`select creer_cle_partage('code', ${PROJET}, ${david.userId}::uuid) as cle`,
        );
        return rows[0]?.cle ?? '';
      });
      await withTenant(amos, (tx) =>
        tx.execute(sql`select tamponner_cle(${cle}::uuid, ${TAMPON_LOT})`),
      );
      const tenu = Promise.withResolvers<void>();
      const donne = Promise.withResolvers<number>();
      const partage = withTenant(amos, async (tx) => {
        await tx.execute(sql`select donner_partage(${cle}::uuid, ${david.userId}::uuid)`);
        const { rows } = await tx.execute<{ pid: number }>(sql`select pg_backend_pid() as pid`);
        donne.resolve(rows[0]?.pid ?? 0);
        await tenu.promise;
      });
      const pid = await donne.promise;
      let retire = false;
      const retrait = adminDb
        .delete(memberTable)
        .where(eq(memberTable.userId, equipier[qui].userId))
        .returning()
        .then((rows) => {
          retire = true;
          return rows;
        });
      await bloquePar(pid, () => retire);
      tenu.resolve();
      await partage;
      const [membre] = await retrait;
      if (membre) await adminDb.insert(memberTable).values({ ...membre, id: randomUUID() });
      const visible = await withTenant({ ...david, partages: true }, (tx) =>
        tx.execute(sql`select id from sources where id = ${session.sourceId}`),
      );

      const { rows } = await adminPool.query('select 1 from partages where cle_id = $1', [cle]);
      expect(rows).toEqual([]);
      expect(visible.rows).toEqual([]);
    },
  );

  // L'inverse : un retrait pas encore validé ; le partage l'attend, puis est refusé.
  it.each([
    ['du destinataire', 'delete from member where "userId" = $1', 'david'],
    ['d’un groupe destinataire', 'delete from groupes where id = $1', 'groupe'],
    ['de l’auteur', 'delete from member where "userId" = $1', 'amos'],
  ] as const)('un retrait %s déjà en cours fait refuser le partage', async (_, retrait, qui) => {
    const { amos, david, groupe } = await equipe();
    const retire = { amos: amos.userId, david: david.userId, groupe }[qui];
    const destinataire = qui === 'groupe' ? groupe : david.userId;
    const autre = await adminPool.connect();
    try {
      await autre.query('begin');
      await autre.query(retrait, [retire]);
      const { rows: moi } = await autre.query<{ pid: number }>('select pg_backend_pid() as pid');
      let fini = false;
      const ouvert = ouvrirPartage(amos, {
        famille: 'documents',
        projet: null,
        destinataire,
      }).finally(() => {
        fini = true;
      });
      ouvert.catch(() => {}); // rejetée pendant l'attente : lue plus bas, pas « non gérée »
      await bloquePar(moi[0]?.pid ?? 0, () => fini);
      await autre.query('commit');

      expect(await ouvert).toBe('refuse');
    } finally {
      await autre.query('rollback').catch(() => {});
      autre.release();
    }
    const { rows } = await adminPool.query('select 1 from partages where ouvert_par = $1', [
      amos.userId,
    ]);
    expect(rows).toEqual([]);
  });

  it('liste par famille, puis par dépôt', async () => {
    const { amos, david } = await equipe();
    for (const [famille, projet] of [
      ['documents', null],
      ['code', 'github.com/acme/zeta'],
      ['conversations', null],
      ['code', PROJET],
    ] as const) {
      expect(await ouvrirPartage(amos, { famille, projet, destinataire: david.userId })).toBe('ok');
    }

    expect((await listPartages(amos)).map((ligne) => [ligne.famille, ligne.projet])).toEqual([
      ['code', PROJET],
      ['code', 'github.com/acme/zeta'],
      ['conversations', null],
      ['documents', null],
    ]);
  });

  it('le code sans dépôt GitHub : invalide, rien n’est ouvert', async () => {
    const { amos, david } = await equipe();
    for (const projet of [null, 'dossier:0123456789abcdef', 'github.com/Acme/Leon'])
      expect(
        await ouvrirPartage(amos, { famille: 'code', projet, destinataire: david.userId }),
        String(projet),
      ).toBe('invalide');
    expect(
      await ouvrirPartage(amos, {
        famille: 'documents',
        projet: PROJET,
        destinataire: david.userId,
      }),
    ).toBe('invalide');
    expect(
      await ouvrirPartage(amos, { famille: 'agenda', projet: null, destinataire: david.userId }),
    ).toBe('invalide');
    expect(
      await ouvrirPartage(amos, { famille: 'documents', projet: null, destinataire: 'David' }),
    ).toBe('invalide');
    expect(await listPartages(amos)).toEqual([]);
  });

  it('à soi-même, à un ancien membre, hors de l’organisation : refusé', async () => {
    const { amos, zoe, ailleurs } = await equipe();
    for (const destinataire of [amos.userId, zoe.userId, ailleurs.userId])
      expect(await ouvrirPartage(amos, { famille: 'documents', projet: null, destinataire })).toBe(
        'refuse',
      );
    expect(await listPartages(amos)).toEqual([]);
    const { rows } = await adminPool.query('select 1 from cles_partage where owner_user_id = $1', [
      amos.userId,
    ]);
    expect(rows).toEqual([]);
  });

  it('à un groupe de l’organisation : ok', async () => {
    const { amos, groupe } = await equipe();
    expect(
      await ouvrirPartage(amos, { famille: 'conversations', projet: null, destinataire: groupe }),
    ).toBe('ok');
    expect((await listPartages(amos)).map((ligne) => ligne.destinataire)).toEqual([groupe]);
  });

  it('une indexation pendant l’ouverture laisse passages et vecteurs avec la clé', async () => {
    const { amos, david } = await equipe();
    const runs = await Promise.all(
      Array.from({ length: 5 }, () =>
        seedRun(amos, { metadata: { project: PROJET }, turns: [{ text: 'Tour.' }] }),
      ),
    );

    const [ouvert, ...indexes] = await Promise.all([
      ouvrirPartage(amos, { famille: 'code', projet: PROJET, destinataire: david.userId }),
      ...runs.map((run) => indexIngestRun(run.job, { embedder: createFakeEmbedder() })),
    ]);

    expect([ouvert, ...indexes]).toEqual(['ok', ...runs.map(() => 'indexe')]);
    expect(await vecteurs(amos, PROJET)).toBeGreaterThanOrEqual(5);
    expect(await sansCleDetail(amos, PROJET)).toEqual({
      sources: 0,
      tours: 0,
      passages: 0,
      vecteurs: 0,
    });
  });

  it('un tamponnage interrompu se répare au « Ouvrir » suivant', async () => {
    const { amos, david } = await equipe();
    await seedIndexed(amos, { metadata: { project: PROJET } });
    // La clé seule, sans tamponnage : un « Ouvrir » coupé après son premier temps.
    await withTenant(amos, (tx) =>
      tx.execute(sql`select creer_cle_partage('code', ${PROJET}, ${david.userId}::uuid)`),
    );
    expect(await sansCleDetail(amos, PROJET)).toEqual({
      sources: 1,
      tours: 1,
      passages: 1,
      vecteurs: 1,
    });

    expect(
      await ouvrirPartage(amos, { famille: 'code', projet: PROJET, destinataire: david.userId }),
    ).toBe('ok');

    expect(await sansCleDetail(amos, PROJET)).toEqual({
      sources: 0,
      tours: 0,
      passages: 0,
      vecteurs: 0,
    });
  });

  it('tamponne par lots, au-delà d’un lot', async () => {
    const { amos, david } = await equipe();
    await Promise.all(
      Array.from({ length: 60 }, () => seedRun(amos, { metadata: { project: PROJET } })),
    );

    expect(
      await ouvrirPartage(amos, { famille: 'code', projet: PROJET, destinataire: david.userId }),
    ).toBe('ok');

    expect((await sansCleDetail(amos, PROJET))?.sources).toBe(0);
  });

  // Un autre « Ouvrir » de la même clé tamponne un lot (ici, un client qui fait comme lui) : celui-ci attend ces
  // sources, les trouve tamponnées, et ne doit pas s'arrêter là ni donner le partage avant les suivantes.
  it('deux « Ouvrir » de la même clé : le partage n’est donné qu’une fois tout tamponné', async () => {
    const { amos, david } = await equipe();
    await Promise.all(
      Array.from({ length: 60 }, () => seedRun(amos, { metadata: { project: PROJET } })),
    );
    const { rows: cles } = await withTenant(amos, (tx) =>
      tx.execute<{ cle: string }>(
        sql`select creer_cle_partage('code', ${PROJET}, ${david.userId}::uuid) as cle`,
      ),
    );
    const autre = await adminPool.connect();
    try {
      await autre.query('begin');
      await autre.query(
        `update sources set cle_partage = $3
          where id in (select id from sources where owner_user_id = $1 and metadata->>'project' = $2
                        order by id limit ${TAMPON_LOT})`,
        [amos.userId, PROJET, cles[0]?.cle],
      );
      const { rows: moi } = await autre.query<{ pid: number }>('select pg_backend_pid() as pid');
      const ouvert = ouvrirPartage(amos, {
        famille: 'code',
        projet: PROJET,
        destinataire: david.userId,
      });
      ouvert.catch(() => {}); // rejetée pendant l'attente : lue plus bas, pas « non gérée »
      await bloquePar(moi[0]?.pid ?? 0);
      await autre.query('commit');

      expect(await ouvert).toBe('ok');
    } finally {
      await autre.query('rollback').catch(() => {});
      autre.release();
    }
    expect((await sansCleDetail(amos, PROJET))?.sources).toBe(0);
  });

  it('deux « Ouvrir » simultanés de la même clé : un seul partage, tout tamponné', async () => {
    const { amos, david } = await equipe();
    await Promise.all(
      Array.from({ length: 120 }, () => seedRun(amos, { metadata: { project: PROJET } })),
    );
    const input = { famille: 'code', projet: PROJET, destinataire: david.userId };

    expect(await Promise.all([ouvrirPartage(amos, input), ouvrirPartage(amos, input)])).toEqual([
      'ok',
      'ok',
    ]);

    expect(await listPartages(amos)).toHaveLength(1);
    expect((await sansCleDetail(amos, PROJET))?.sources).toBe(0);
  });

  // Le partage (étape 3) tient le compte du destinataire (for share), puis attend la clé ; ici, un client tient la clé
  // et demande ce compte. Le partage, qui attendait la clé, est annulé (40P01) et se refait.
  it('un interblocage pendant le partage : il se refait, un seul partage', async () => {
    const { amos, david, groupe } = await equipe();
    expect(
      await ouvrirPartage(amos, { famille: 'documents', projet: null, destinataire: groupe }),
    ).toBe('ok');
    const [ligneGroupe] = await listPartages(amos);
    const info = vi.spyOn(console, 'info');

    expect(
      await interbloquer(
        ligne('cles_partage', ligneGroupe?.cleId ?? ''),
        ligne('"user"', david.userId),
        () =>
          ouvrirPartage(amos, { famille: 'documents', projet: null, destinataire: david.userId }),
      ),
    ).toBe('ok');

    expect((await listPartages(amos)).map((partage) => partage.destinataire).sort()).toEqual(
      [groupe, david.userId].sort(),
    );
    expect(info).toHaveBeenCalledWith('[leon]', 'reprise', {
      label: 'partage.donner',
      code: '40P01',
      essai: 1,
    });
  });

  // Une capture tient le verrou partagé du partage de l'auteur (cle_attendue) : creer_cle_partage attend le verrou
  // exclusif. La capture le tient encore 2,5 s après que l'ouverture bute dessus : le premier essai échoue au bout des
  // 2 s de lock_timeout (55P03), le second attend et aboutit quand la capture finit.
  it('une capture plus longue que le verrou de création : l’ouverture reprend, puis aboutit', async () => {
    const { amos, david } = await equipe();
    const info = vi.spyOn(console, 'info');
    const capture = await adminPool.connect();
    try {
      await capture.query('begin');
      await capture.query(
        `insert into sources (tenant_id, kind, external_id, owner_user_id, acl)
         values ($1, 'chatgpt', gen_random_uuid()::text, $2, array[$2::uuid])`,
        [amos.tenantId, amos.userId],
      );
      const { rows: moi } = await capture.query<{ pid: number }>('select pg_backend_pid() as pid');
      const ouvert = ouvrirPartage(amos, {
        famille: 'conversations',
        projet: null,
        destinataire: david.userId,
      });
      ouvert.catch(() => {}); // rejetée pendant l'attente : lue plus bas, pas « non gérée »
      await bloquePar(moi[0]?.pid ?? 0);
      await new Promise((resolve) => setTimeout(resolve, 2_500));
      await capture.query('commit');

      expect(await ouvert).toBe('ok');
    } finally {
      await capture.query('rollback').catch(() => {});
      capture.release();
    }
    expect(info).toHaveBeenCalledWith('[leon]', 'reprise', {
      label: 'partage.cle',
      code: '55P03',
      essai: 1,
    });
    expect((await listPartages(amos)).map((ligne) => ligne.famille)).toEqual(['conversations']);
    const { rows } = await adminPool.query<{ n: number }>(
      `select count(*)::int as n from sources
        where owner_user_id = $1 and kind = 'chatgpt' and cle_partage is null`,
      [amos.userId],
    );
    expect(rows[0]?.n).toBe(0);
  });
});

// L'onglet Partage : ce qui est ouvert, les dernières lectures de chaque destinataire (la personne, ou les membres d'un
// groupe, tous partages confondus) et les seuls dépôts GitHub de l'auteur.
describe('readSharing', () => {
  it('la lecture d’un fil montre sa branche, comme la liste des fils', async () => {
    const { amos, david } = await equipe();
    const fil = await seedThread(amos);
    await adminDb
      .update(sources)
      .set({ metadata: { project: PROJET, branches: ['amos/paiement'] } })
      .where(eq(sources.id, fil));
    expect(
      await ouvrirPartage(amos, { famille: 'code', projet: PROJET, destinataire: david.userId }),
    ).toBe('ok');
    await adminDb.insert(readLog).values({
      tenantId: amos.tenantId,
      userId: david.userId,
      client: 'cli',
      tool: 'thread',
      sourceId: fil,
      acl: [david.userId, amos.userId],
      parPartage: true,
    });

    const data = await readSharing(amos, await listMembers(amos), await listGroups(amos));

    expect(data.lectures).toEqual({
      [david.userId]: [
        { lecteur: david.userId, at: expect.any(Date), titre: 'amos/paiement', kind: 'leon_fil' },
      ],
    });
  });

  it('les partages, les lectures par destinataire, les dépôts GitHub seulement', async () => {
    const { amos, david, groupe } = await equipe();
    const [membre] = await adminDb
      .select({ id: memberTable.id })
      .from(memberTable)
      .where(eq(memberTable.userId, david.userId));
    await adminDb
      .insert(membresGroupe)
      .values({ tenantId: amos.tenantId, groupeId: groupe, memberId: membre?.id ?? '' });
    await adminDb.insert(sources).values(
      [PROJET, 'dossier:/Users/amos/notes'].map((project) => ({
        tenantId: amos.tenantId,
        kind: 'leon_fil' as const,
        externalId: `leon:fil:${project}:${randomUUID()}`,
        ownerUserId: amos.userId,
        metadata: { project },
        acl: [amos.userId],
      })),
    );
    expect(
      await ouvrirPartage(amos, { famille: 'documents', projet: null, destinataire: david.userId }),
    ).toBe('ok');
    expect(
      await ouvrirPartage(amos, { famille: 'conversations', projet: null, destinataire: groupe }),
    ).toBe('ok');
    const { sourceId } = await seedSource(amos, { kind: 'document', title: 'Plan de la V2' });
    // Écrite par le propriétaire, telle quelle : une lecture de David par un partage.
    await adminDb.insert(readLog).values({
      tenantId: amos.tenantId,
      userId: david.userId,
      client: 'cli',
      tool: 'fetch',
      sourceId,
      acl: [david.userId, amos.userId],
      parPartage: true,
    });
    const lue = {
      lecteur: david.userId,
      at: expect.any(Date),
      titre: 'Plan de la V2',
      kind: 'document',
    };

    const data = await readSharing(amos, await listMembers(amos), await listGroups(amos));

    expect(data.partages.map((p) => [p.famille, p.destinataire])).toEqual([
      ['conversations', groupe],
      ['documents', david.userId],
    ]);
    expect(data.lectures).toEqual({ [david.userId]: [lue], [groupe]: [lue] });
    expect(data.repos).toEqual([PROJET]);
    // David ne voit rien de ce qu'Amos ouvre ni lit chez lui.
    expect(await readSharing(david, await listMembers(david), await listGroups(david))).toEqual({
      partages: [],
      lectures: {},
      repos: [],
    });
  });
});
