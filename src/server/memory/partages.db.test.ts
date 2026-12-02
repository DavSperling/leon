import { eq, sql } from 'drizzle-orm';
import { afterAll, describe, expect, it } from 'vitest';
import type { TenantContext } from '@/server/auth/tenant-context';
import { users } from '@/server/db/schema/auth';
import { groupes } from '@/server/db/schema/groupes';
import { withTenant } from '@/server/db/with-tenant';
import { createFakeEmbedder } from '@/server/embeddings/fake-embedder';
import { indexIngestRun } from '@/server/search/index-run';
import { adminDb, adminPool } from '@/test/db';
import { dropTeams, newTeam, seedIndexed } from '@/test/seed-indexed';
import { seedRun } from '@/test/seed-search';
import { listPartages, ouvrirPartage, refermerPartage } from './partages';

// Ouvrir et refermer (0108, docs/specs/2026-12-01-partage-memoire.md) : en trois temps, la clé, le tamponnage par lots,
// puis le partage ; à un membre actif ou à un groupe de l'organisation, jamais à soi ; le code, dépôt GitHub par dépôt.

const PROJET = 'github.com/acme/leon';

const created: string[] = [];
afterAll(() => dropTeams(created));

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
// source ou pas de clé (un vecteur n'en porte pas : celle de son passage, 0108 variante B).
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

  // Une capture tient le verrou partagé du partage de l'auteur (cle_attendue) plus que les 2 s du verrou exclusif :
  // creer_cle_partage échoue (55P03), l'étape se refait, et aboutit quand la capture finit.
  it('une capture plus longue que le verrou de création : l’ouverture reprend, puis aboutit', async () => {
    const { amos, david } = await equipe();
    const capture = await adminPool.connect();
    try {
      await capture.query('begin');
      await capture.query(
        `insert into sources (tenant_id, kind, external_id, owner_user_id, acl)
         values ($1, 'chatgpt', gen_random_uuid()::text, $2, array[$2::uuid])`,
        [amos.tenantId, amos.userId],
      );
      const ouvert = ouvrirPartage(amos, {
        famille: 'conversations',
        projet: null,
        destinataire: david.userId,
      });
      ouvert.catch(() => {}); // rejetée pendant la pause : lue plus bas, pas « non gérée »
      await new Promise((resolve) => setTimeout(resolve, 3_000));
      await capture.query('commit');

      expect(await ouvert).toBe('ok');
    } finally {
      await capture.query('rollback').catch(() => {});
      capture.release();
    }
    expect((await listPartages(amos)).map((ligne) => ligne.famille)).toEqual(['conversations']);
    const { rows } = await adminPool.query<{ n: number }>(
      `select count(*)::int as n from sources
        where owner_user_id = $1 and kind = 'chatgpt' and cle_partage is null`,
      [amos.userId],
    );
    expect(rows[0]?.n).toBe(0);
  });
});
