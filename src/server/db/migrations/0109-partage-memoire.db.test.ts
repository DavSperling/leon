import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { and, eq, sql } from 'drizzle-orm';
import type { PoolClient } from 'pg';
import { afterAll, describe, expect, it } from 'vitest';
import { SOURCE_KINDS } from '@/capture/turn';
import { familleDe } from '@/lib/partage';
import { setManager } from '@/server/auth/organisation';
import { principalsFor, type TenantContext } from '@/server/auth/tenant-context';
import { members, users } from '@/server/db/schema/auth';
import { groupes, membresGroupe } from '@/server/db/schema/groupes';
import { withTenant } from '@/server/db/with-tenant';
import { recordProject } from '@/server/ingest/ingest-turns';
import { writeVersion } from '@/server/memory/versions';
import { adminDb, adminPool } from '@/test/db';
import { seedThread } from '@/test/fixtures';
import { dropTeams, newTeam, seedIndexed } from '@/test/seed-indexed';

// Migration 0109 : ouvrir sa mémoire à un coéquipier (docs/specs/2026-12-01-partage-memoire.md). Ce qui est ouvert se
// lit, seulement avec le drapeau `partages` ; ce qui ne l'est pas reste fermé en base ; rien ne s'écrit chez l'auteur ;
// la clé se pose en base, jamais par l'app.

const PROJET = 'github.com/acme/leon';
const AUTRE = 'github.com/acme/autre';
const lecteur = (ctx: TenantContext): TenantContext => ({ ...ctx, partages: true });
const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

const created: string[] = [];
afterAll(() => dropTeams(created));

const equipe = async () => {
  const { tenantId, members: people } = await newTeam(['Amos', 'David', 'Bob', 'Carla'], created);
  const [amos, david, bob, carla] = people as [
    TenantContext,
    TenantContext,
    TenantContext,
    TenantContext,
  ];
  return { tenantId, amos, david, bob, carla };
};

const memberOf = async (ctx: TenantContext) =>
  (
    await adminDb
      .select({ id: members.id })
      .from(members)
      .where(and(eq(members.userId, ctx.userId), eq(members.organizationId, ctx.tenantId)))
  )[0]?.id ?? '';

const proprietaire = (ctx: TenantContext) =>
  adminDb
    .update(members)
    .set({ role: 'owner' })
    .where(and(eq(members.userId, ctx.userId), eq(members.organizationId, ctx.tenantId)));

// Une session de code sur un dépôt : un tour, un passage, un vecteur factice.
const sessionDe = async (owner: TenantContext, projet: string) =>
  (await seedIndexed(owner, { kind: 'claude_code', metadata: { project: projet } })).sourceId;

const tamponner = async (owner: TenantContext, cle: string) =>
  (
    await withTenant(owner, (tx) =>
      tx.execute<{ n: number }>(sql`select tamponner_cle(${cle}, 50) as n`),
    )
  ).rows[0]?.n ?? 0;

// Ouvrir comme ouvrirPartage : la clé, le tamponnage par lots jusqu'à 0, puis le partage.
const ouvrirSql = async (
  owner: TenantContext,
  famille: string,
  projet: string | null,
  destinataire: string,
) => {
  const cle = (
    await withTenant(owner, (tx) =>
      tx.execute<{ cle: string }>(
        sql`select creer_cle_partage(${famille}, ${projet}::text, ${destinataire}::uuid) as cle`,
      ),
    )
  ).rows[0]?.cle as string;
  let n: number;
  do {
    n = await tamponner(owner, cle);
  } while (n > 0);
  await withTenant(owner, (tx) =>
    tx.execute(sql`select donner_partage(${cle}, ${destinataire}::uuid)`),
  );
  return cle;
};

type Vus = { sources: number; tours: number; passages: number; vecteurs: number };
const TOUT: Vus = { sources: 1, tours: 1, passages: 1, vecteurs: 1 };
const RIEN: Vus = { sources: 0, tours: 0, passages: 0, vecteurs: 0 };

// Ce que `ctx` voit d'une source sous RLS. Les vecteurs sont comptés par les ids de ses passages, lus hors RLS : leur
// propre règle est vérifiée (elle lit la clé du passage, 0109 variante B), pas seulement celle des passages.
const vus = async (ctx: TenantContext, sourceId: string): Promise<Vus> => {
  const passageIds = (
    await adminPool.query<{ id: string }>('select id from passages where source_id = $1', [
      sourceId,
    ])
  ).rows.map((row) => row.id);
  return withTenant(ctx, async (tx) => {
    const { rows } = await tx.execute<Vus>(sql`
      select (select count(*)::int from sources where id = ${sourceId}) as sources,
             (select count(*)::int from turns where source_id = ${sourceId}) as tours,
             (select count(*)::int from passages where source_id = ${sourceId}) as passages,
             (select count(*)::int from passage_vectors
               where passage_id = any(${`{${passageIds.join(',')}}`}::uuid[])) as vecteurs`);
    return rows[0] as Vus;
  });
};

// Hors RLS : la clé d'une source, et celles de ses tours et passages (un vecteur n'en porte pas, 0109 variante B).
const clesDe = async (sourceId: string) => {
  const cles = async (query: string) =>
    (await adminPool.query<{ cle: string | null }>(query, [sourceId])).rows.map((row) => row.cle);
  return {
    source: (await cles('select cle_partage as cle from sources where id = $1'))[0] ?? null,
    tours: await cles('select cle_partage as cle from turns where source_id = $1 order by id'),
    passages: await cles(
      'select cle_partage as cle from passages where source_id = $1 order by id',
    ),
  };
};

// Hors RLS : les sources de l'auteur sur ce dépôt, et leurs tours, qui n'ont pas de clé.
const sansCle = async (owner: TenantContext, projet: string) =>
  (
    await adminPool.query<{ n: number }>(
      `select (select count(*)::int from sources s
                where s.owner_user_id = $1 and s.metadata->>'project' = $2 and s.cle_partage is null)
            + (select count(*)::int from turns t join sources s on s.id = t.source_id
                where s.owner_user_id = $1 and s.metadata->>'project' = $2 and t.cle_partage is null) as n`,
      [owner.userId, projet],
    )
  ).rows[0]?.n;

const insertTour = (ctx: TenantContext, sourceId: string) =>
  withTenant(ctx, (tx) =>
    tx.execute(sql`
      insert into turns (tenant_id, source_id, external_id, role, text, ts, capture_mode, acl)
      values (${ctx.tenantId}, ${sourceId}, ${randomUUID()}, 'user', 'Tour.', now(), 'file',
              array[${ctx.userId}]::uuid[])`),
  );

const insertSource = (ctx: TenantContext, { owner }: { owner: string }) =>
  withTenant(ctx, (tx) =>
    tx.execute(sql`
      insert into sources (tenant_id, kind, external_id, owner_user_id, acl)
      values (${ctx.tenantId}, 'chatgpt', ${randomUUID()}, ${owner}, array[${ctx.userId}]::uuid[])`),
  );

const numero = async (ctx: TenantContext, filId: string) =>
  (
    await withTenant(ctx, (tx) =>
      tx.execute<{ n: number | null }>(sql`select derniere_version(${filId}) as n`),
    )
  ).rows[0]?.n;

// Un fil de code d'Amos sur PROJET, avec `versions` versions écrites par l'humain.
const filDe = async (owner: TenantContext, versions: number) => {
  const fil = await seedThread(owner);
  await adminPool.query(
    `update sources set metadata = jsonb_build_object('project', $2::text) where id = $1`,
    [fil, PROJET],
  );
  for (let n = 1; n <= versions; n++) {
    await adminPool.query(
      `insert into versions_memoire (tenant_id, owner_user_id, source_id, n, texte, ecrit_par, motif, acl)
       values ($1, $2, $3, $4, 'État.', 'humain', 'note', array[$2::uuid])`,
      [owner.tenantId, owner.userId, fil, n],
    );
  }
  return fil;
};

// Un client du propriétaire avec le contexte d'une personne, comme withTenant : une capture tenue ouverte.
const contexte = (client: PoolClient, ctx: TenantContext) =>
  client.query(
    `select set_config('app.tenant', $1, true), set_config('app.user', $2, true),
            set_config('app.principals', $3, true)`,
    [ctx.tenantId, ctx.userId, `{${ctx.principals.join(',')}}`],
  );

// Une demande en attente sur le verrou consultatif du partage d'un auteur, dans ce mode (ExclusiveLock, ShareLock) :
// vrai dès qu'elle paraît dans pg_locks, faux si `arret()` devient vrai avant, ou au bout de 5 s.
const enAttente = async (owner: TenantContext, mode: string, arret = () => false) => {
  const fin = Date.now() + 5_000;
  while (!arret() && Date.now() < fin) {
    const { rowCount } = await adminPool.query(
      `with k as (select cle_verrou_partage($1, $2) as v)
       select 1 from pg_locks l, k
        where l.locktype = 'advisory' and l.objsubid = 1 and not l.granted and l.mode = $3
          and l.database = (select oid from pg_database where datname = current_database())
          and l.classid::bigint = (k.v >> 32) & 4294967295 and l.objid::bigint = k.v & 4294967295`,
      [owner.tenantId, owner.userId, mode],
    );
    if (rowCount) return true;
    await pause(10);
  }
  return false;
};

// L'instruction de 0109 qui retire des fils existants les mots d'une source fermée, telle qu'elle est écrite.
const NETTOYAGE_MOTS = readFileSync(
  new URL('./0109-partage-memoire.sql', import.meta.url),
  'utf8',
).match(/update sources set metadata = jsonb_set\(metadata, '\{mots_cles\}'[^;]*/)?.[0];

const NO_PRIVILEGE = { cause: { code: '42501' } };

describe('partage_lit : lire ce qui est ouvert, rien d’autre', () => {
  it('le destinataire lit la session du dépôt ouvert, ses tours, passages et vecteurs ; ni un autre dépôt, ni un mail', async () => {
    const { amos, david } = await equipe();
    const session = await sessionDe(amos, PROJET);
    const ailleurs = await sessionDe(amos, AUTRE);
    const conversation = (await seedIndexed(amos, { kind: 'chatgpt' })).sourceId;
    const mail = (await seedIndexed(amos, { kind: 'gmail' })).sourceId;
    await ouvrirSql(amos, 'code', PROJET, david.userId);
    await ouvrirSql(amos, 'conversations', null, david.userId);

    expect(await vus(lecteur(david), session)).toEqual(TOUT);
    expect(await vus(lecteur(david), conversation)).toEqual(TOUT);
    expect(await vus(lecteur(david), ailleurs)).toEqual(RIEN);
    expect(await vus(lecteur(david), mail)).toEqual(RIEN);
  });

  it('sans le drapeau partages (un travail de fond), le destinataire ne voit rien de ce qui est ouvert', async () => {
    const { amos, david } = await equipe();
    const session = await sessionDe(amos, PROJET);
    await ouvrirSql(amos, 'code', PROJET, david.userId);

    expect(await vus(david, session)).toEqual(RIEN);
    expect(await vus(lecteur(david), session)).toEqual(TOUT);
  });

  it('le destinataire n’écrit rien chez l’auteur', async () => {
    const { amos, david } = await equipe();
    const session = await sessionDe(amos, PROJET);
    const fil = await filDe(amos, 1);
    await ouvrirSql(amos, 'code', PROJET, david.userId);
    const passageIds = `{${(await adminPool.query<{ id: string }>('select id from passages where source_id = $1', [session])).rows.map((row) => row.id).join(',')}}`;
    // Ce qui suit ne vaut rien si le destinataire ne voyait pas ces lignes.
    expect(await vus(lecteur(david), session)).toEqual(TOUT);
    expect(
      (
        await withTenant(lecteur(david), (tx) =>
          tx.execute(sql`select n from versions_memoire where source_id = ${fil}`),
        )
      ).rows,
    ).toEqual([{ n: 1 }]);

    const rowCounts = await withTenant(lecteur(david), async (tx) => [
      (await tx.execute(sql`update sources set title = 'Pris' where id = ${session}`)).rowCount,
      (await tx.execute(sql`update turns set text = 'Pris' where source_id = ${session}`)).rowCount,
      (await tx.execute(sql`delete from passages where source_id = ${session}`)).rowCount,
      (
        await tx.execute(
          sql`delete from passage_vectors where passage_id = any(${passageIds}::uuid[])`,
        )
      ).rowCount,
      (await tx.execute(sql`delete from versions_memoire where source_id = ${fil}`)).rowCount,
    ]);
    expect(rowCounts).toEqual([0, 0, 0, 0, 0]);
    // Un tour de David dans la session d'Amos, d'accès [david] ; une source de David au nom d'Amos : tenant_acl les
    // laisserait passer.
    await expect(insertTour(lecteur(david), session)).rejects.toMatchObject(NO_PRIVILEGE);
    await expect(insertSource(lecteur(david), { owner: amos.userId })).rejects.toMatchObject(
      NO_PRIVILEGE,
    );
    // Une lecture notée au nom d'Amos, d'accès [david].
    await expect(
      withTenant(lecteur(david), (tx) =>
        tx.execute(sql`
          insert into read_log (tenant_id, user_id, client, tool, source_id, acl)
          values (${david.tenantId}, ${amos.userId}, 'cli', 'fetch', ${session},
                  array[${david.userId}]::uuid[])`),
      ),
    ).rejects.toMatchObject(NO_PRIVILEGE);
    expect(await vus(amos, session)).toEqual(TOUT);
  });

  it('le destinataire n’insère chez l’auteur ni passage, ni vecteur, ni version, même sous son nom', async () => {
    const { amos, david } = await equipe();
    const session = await sessionDe(amos, PROJET);
    const fil = await filDe(amos, 1);
    await ouvrirSql(amos, 'code', PROJET, david.userId);
    const { rows } = await adminPool.query<{ passage: string; tour: string }>(
      'select id as passage, turn_id as tour from passages where source_id = $1',
      [session],
    );
    const { passage, tour } = rows[0] as { passage: string; tour: string };

    // Chacune d'accès [david] : tenant_acl les laisserait passer, et la clé d'Amos y serait recopiée.
    for (const requete of [
      sql`insert into passages (tenant_id, source_id, turn_id, ord, text, char_start, char_end, ts, acl)
          values (${david.tenantId}, ${session}, ${tour}, 99, 'Glissé.', 0, 7, now(),
                  array[${david.userId}]::uuid[])`,
      sql`insert into passage_vectors (passage_id, tenant_id, model, embedding, acl)
          values (${passage}, ${david.tenantId}, 'glisse', array_fill(0.01::real, array[1024])::halfvec,
                  array[${david.userId}]::uuid[])`,
      sql`insert into versions_memoire (tenant_id, owner_user_id, source_id, n, texte, ecrit_par, motif, acl)
          values (${david.tenantId}, ${david.userId}, ${fil}, 9, 'Glissé.', 'humain', 'note',
                  array[${david.userId}]::uuid[])`,
    ])
      await expect(withTenant(lecteur(david), (tx) => tx.execute(requete))).rejects.toMatchObject(
        NO_PRIVILEGE,
      );
    expect(await numero(amos, fil)).toBe(1);
  });

  it('une ligne du destinataire ne passe pas chez l’auteur : ni sa source à Amos, ni son tour, son passage ou son vecteur dans une session d’Amos', async () => {
    const { amos, david } = await equipe();
    const session = await sessionDe(amos, PROJET);
    await ouvrirSql(amos, 'code', PROJET, david.userId);
    const sienne = await sessionDe(david, PROJET);
    const passageAmos = (
      await adminPool.query<{ id: string }>('select id from passages where source_id = $1', [
        session,
      ])
    ).rows[0]?.id;

    // Sinon la clé d'Amos s'y poserait : par cle_attendue (l'auteur), au prochain tamponnage (la source), ou par la règle
    // des vecteurs (le passage).
    for (const requete of [
      sql`update sources set owner_user_id = ${amos.userId} where id = ${sienne}`,
      sql`update turns set source_id = ${session}, external_id = 'deplace' where source_id = ${sienne}`,
      sql`update passages set source_id = ${session} where source_id = ${sienne}`,
      sql`update passage_vectors set passage_id = ${passageAmos}, model = 'deplace'
           where passage_id in (select id from passages where source_id = ${sienne})`,
    ])
      await expect(withTenant(david, (tx) => tx.execute(requete))).rejects.toMatchObject(
        NO_PRIVILEGE,
      );
    expect(await vus(amos, session)).toEqual(TOUT);
  });

  it('un passage du destinataire ne cite pas un tour de l’auteur, ni à l’insertion ni en changeant de tour', async () => {
    const { amos, david } = await equipe();
    const session = await sessionDe(amos, PROJET);
    await ouvrirSql(amos, 'code', PROJET, david.userId);
    // L'indexation normale de David passe : son passage cite un tour de sa source.
    const sienne = await sessionDe(david, PROJET);
    const tourAmos = (
      await adminPool.query<{ id: string }>('select id from turns where source_id = $1', [session])
    ).rows[0]?.id;

    // Dans sa propre source : unique (turn_id, ord) ferait tomber en silence le passage 99 de ce tour à la prochaine
    // indexation d'Amos (onConflictDoNothing, index-run.ts).
    for (const requete of [
      sql`insert into passages (tenant_id, source_id, turn_id, ord, text, char_start, char_end, ts, acl)
          values (${david.tenantId}, ${sienne}, ${tourAmos}, 99, 'Glissé.', 0, 7, now(),
                  array[${david.userId}]::uuid[])`,
      sql`update passages set turn_id = ${tourAmos}, ord = 99 where source_id = ${sienne}`,
    ])
      await expect(withTenant(lecteur(david), (tx) => tx.execute(requete))).rejects.toMatchObject(
        NO_PRIVILEGE,
      );
    expect(await vus(david, sienne)).toEqual(TOUT);
  });

  it('une session écrite après l’ouverture porte déjà la clé, avec son tour, son passage et son vecteur', async () => {
    const { amos, david } = await equipe();
    await ouvrirSql(amos, 'code', PROJET, david.userId);

    const session = await sessionDe(amos, PROJET);

    expect(await vus(lecteur(david), session)).toEqual(TOUT);
  });

  it('sources_lues_pendant ignore une lecture par partage : l’état d’un fil du destinataire ne la cite pas', async () => {
    const { amos, david } = await equipe();
    const ouverte = await sessionDe(amos, PROJET);
    const sienne = (await seedIndexed(david, { kind: 'slack' })).sourceId;
    const sessionDavid = (await seedIndexed(david, { kind: 'claude_code' })).sourceId;
    for (const [sourceId, acl, parPartage] of [
      [ouverte, [david.userId, amos.userId], true],
      [sienne, [david.userId], false],
    ] as const) {
      await adminPool.query(
        `insert into read_log (tenant_id, user_id, client, tool, source_id, acl, par_partage)
         values ($1, $2, 'cli', 'fetch', $3, $4::uuid[], $5)`,
        [david.tenantId, david.userId, sourceId, acl, parPartage],
      );
    }

    const { rows } = await withTenant(david, (tx) =>
      tx.execute<{ id: string }>(
        sql`select sources_lues_pendant(array[${sessionDavid}]::uuid[]) as id`,
      ),
    );

    expect(rows).toEqual([{ id: sienne }]);
  });

  it('lu_par_partage : une ligne lue par sa clé seule, ni par son accès, ni sans le drapeau', async () => {
    const { tenantId, amos, david } = await equipe();
    const cle = await ouvrirSql(amos, 'code', PROJET, david.userId);
    const lu = async (ctx: TenantContext, acl: string[], cleLue: string | null) =>
      (
        await withTenant(ctx, (tx) =>
          tx.execute<{ lu: boolean }>(
            sql`select lu_par_partage(${`{${acl.join(',')}}`}::uuid[], ${cleLue}::uuid) as lu`,
          ),
        )
      ).rows[0]?.lu;

    expect(await lu(lecteur(david), [amos.userId], cle)).toBe(true);
    expect(await lu(lecteur(david), [tenantId], cle)).toBe(false);
    expect(await lu(lecteur(david), [amos.userId], null)).toBe(false);
    expect(await lu(david, [amos.userId], cle)).toBe(false);
    expect(await lu(lecteur(amos), [amos.userId], cle)).toBe(false);
  });

  it('refermer coupe à la requête suivante', async () => {
    const { amos, david } = await equipe();
    const session = await sessionDe(amos, PROJET);
    await ouvrirSql(amos, 'code', PROJET, david.userId);
    expect(await vus(lecteur(david), session)).toEqual(TOUT);

    await withTenant(amos, (tx) =>
      tx.execute(sql`delete from partages where destinataire = ${david.userId}`),
    );

    expect(await vus(lecteur(david), session)).toEqual(RIEN);
  });

  it('un groupe ouvre à ses membres, plus à un membre retiré, plus du tout une fois supprimé', async () => {
    const { tenantId, amos, david, carla } = await equipe();
    const session = await sessionDe(amos, PROJET);
    const [groupe] = await adminDb
      .insert(groupes)
      .values({ tenantId, nom: 'Technique' })
      .returning({ id: groupes.id });
    const groupeId = groupe?.id as string;
    await adminDb
      .insert(membresGroupe)
      .values({ tenantId, groupeId, memberId: await memberOf(david) });
    await ouvrirSql(amos, 'code', PROJET, groupeId);
    const davidMaintenant = async () =>
      lecteur({ ...david, principals: await principalsFor(david.userId, tenantId) });

    expect(await vus(await davidMaintenant(), session)).toEqual(TOUT);
    await adminDb.delete(membresGroupe).where(eq(membresGroupe.groupeId, groupeId));
    expect(await vus(await davidMaintenant(), session)).toEqual(RIEN);

    const partagesDuGroupe = async () =>
      (await adminPool.query('select 1 from partages where destinataire = $1', [groupeId]))
        .rowCount;
    expect(await partagesDuGroupe()).toBe(1);
    await proprietaire(carla);
    expect(
      (
        await withTenant(carla, (tx) =>
          tx.execute<{ ok: boolean }>(sql`select supprimer_groupe(${groupeId}) as ok`),
        )
      ).rows,
    ).toEqual([{ ok: true }]);
    expect(await partagesDuGroupe()).toBe(0);
  });

  it.each([
    [
      'son compte supprimé',
      (amos: TenantContext) =>
        adminDb.update(users).set({ deletedAt: new Date() }).where(eq(users.id, amos.userId)),
    ],
    [
      'retiré de l’organisation',
      async (amos: TenantContext) =>
        adminDb.delete(members).where(eq(members.id, await memberOf(amos))),
    ],
  ])('un auteur parti de l’organisation (%s) n’ouvre plus rien', async (_depart, partir) => {
    const { amos, david } = await equipe();
    const session = await sessionDe(amos, PROJET);
    await ouvrirSql(amos, 'code', PROJET, david.userId);
    expect(await vus(lecteur(david), session)).toEqual(TOUT);

    await partir(amos);

    expect(await vus(lecteur(david), session)).toEqual(RIEN);
  });

  it('un manager ne lit ni plus ni moins : celui de l’auteur comme avant, celui du destinataire rien', async () => {
    const { amos, david, bob, carla } = await equipe();
    const session = await sessionDe(amos, PROJET);
    await proprietaire(carla);
    expect(await setManager(carla, await memberOf(amos), await memberOf(bob))).toBe('ok');
    expect(await setManager(carla, await memberOf(david), await memberOf(carla))).toBe('ok');
    expect(await vus({ ...bob, equipe: true }, session)).toEqual(TOUT); // avant l'ouverture
    expect(await vus({ ...carla, equipe: true }, session)).toEqual(RIEN);

    await ouvrirSql(amos, 'code', PROJET, david.userId);

    expect(await vus({ ...bob, equipe: true, partages: true }, session)).toEqual(TOUT);
    expect(await vus({ ...carla, equipe: true, partages: true }, session)).toEqual(RIEN);
  });

  it('derniere_version : à l’auteur et au destinataire du fil, à personne d’autre', async () => {
    const { amos, david, carla } = await equipe();
    const fil = await filDe(amos, 2);
    await ouvrirSql(amos, 'code', PROJET, david.userId);

    expect(await numero(amos, fil)).toBe(2);
    expect(await numero(lecteur(david), fil)).toBe(2);
    expect(await numero(david, fil)).toBeNull();
    expect(await numero(lecteur(carla), fil)).toBeNull();
    // Une version d'un autre auteur sur ce fil (que les règles d'insertion refusent à l'app) ne compte pas.
    await adminPool.query(
      `insert into versions_memoire (tenant_id, owner_user_id, source_id, n, texte, ecrit_par, motif, acl)
       values ($1, $2, $3, 9, 'Glissé.', 'humain', 'note', array[$2::uuid])`,
      [david.tenantId, david.userId, fil],
    );
    expect(await numero(amos, fil)).toBe(2);
    expect(await numero(lecteur(david), fil)).toBe(2);
  });
});

describe('la clé se pose en base', () => {
  it('une capture et une ouverture en même temps : aucune ligne de la famille sans clé', async () => {
    const { amos, david } = await equipe();
    const capture = await adminPool.connect();
    try {
      await capture.query('begin');
      await contexte(capture, amos);
      const { rows } = await capture.query<{ id: string }>(
        `insert into sources (tenant_id, kind, external_id, owner_user_id, acl, metadata)
         values ($1, 'claude_code', $2, $3, array[$3::uuid], jsonb_build_object('project', $4::text))
         returning id`,
        [amos.tenantId, randomUUID(), amos.userId, PROJET],
      );
      const ouverture = ouvrirSql(amos, 'code', PROJET, david.userId);
      ouverture.catch(() => {});
      expect(await enAttente(amos, 'ExclusiveLock')).toBe(true);
      await capture.query(
        `insert into turns (tenant_id, source_id, external_id, role, text, ts, capture_mode, acl)
         values ($1, $2, 'tour', 'user', 'Tour.', now(), 'file', array[$3::uuid])`,
        [amos.tenantId, rows[0]?.id, amos.userId],
      );
      await capture.query('commit');
      await ouverture;
    } finally {
      capture.release();
    }

    expect(await sansCle(amos, PROJET)).toBe(0);
  });

  it('un tamponnage pendant qu’une capture écrit une autre source du même auteur ne l’attend pas', async () => {
    // La capture tient le verrou partagé du partage d'Amos, une ouverture des conversations attend le verrou exclusif :
    // un tamponnage qui demanderait le verrou partagé attendrait derrière elle, sous ses verrous de ligne, jusqu'à ce que
    // Postgres réordonne la file au bout de deadlock_timeout.
    const { amos, david } = await equipe();
    const session = await sessionDe(amos, PROJET);
    const cle = (
      await withTenant(amos, (tx) =>
        tx.execute<{ cle: string }>(
          sql`select creer_cle_partage('code', ${PROJET}, ${david.userId}::uuid) as cle`,
        ),
      )
    ).rows[0]?.cle;
    const capture = await adminPool.connect();
    try {
      await capture.query('begin');
      await contexte(capture, amos);
      const { rows } = await capture.query<{ id: string }>(
        `insert into sources (tenant_id, kind, external_id, owner_user_id, acl)
         values ($1, 'chatgpt', $2, $3, array[$3::uuid]) returning id`,
        [amos.tenantId, randomUUID(), amos.userId],
      );
      const ouverture = withTenant(amos, (tx) =>
        tx.execute(sql`select creer_cle_partage('conversations', null, ${david.userId}::uuid)`),
      );
      ouverture.catch(() => {});
      expect(await enAttente(amos, 'ExclusiveLock')).toBe(true);
      let fini = false;
      const tamponnage = withTenant(amos, (tx) =>
        tx.execute<{ n: number }>(sql`select tamponner_cle(${cle}, 50) as n`),
      );
      tamponnage.then(
        () => {
          fini = true;
        },
        () => {
          fini = true;
        },
      );
      const attendu = await enAttente(amos, 'ShareLock', () => fini);
      // Fini avant que la capture valide : sans cela, enAttente a seulement dépassé ses 5 s.
      expect(fini).toBe(true);
      await capture.query(
        `insert into turns (tenant_id, source_id, external_id, role, text, ts, capture_mode, acl)
         values ($1, $2, 'tour', 'user', 'Tour.', now(), 'network', array[$3::uuid])`,
        [amos.tenantId, rows[0]?.id, amos.userId],
      );
      await capture.query('commit');

      expect(attendu).toBe(false);
      expect((await tamponnage).rows).toEqual([{ n: 1 }]);
      await expect(ouverture).resolves.toBeDefined();
    } finally {
      capture.release();
    }
    expect((await clesDe(session)).source).toBe(cle);
  });

  it('l’app ne pose pas la clé : celle d’une source se recalcule, celle d’un tour ou d’un passage est refusée', async () => {
    const { amos, david } = await equipe();
    const session = await sessionDe(amos, PROJET);
    const cle = await ouvrirSql(amos, 'code', PROJET, david.userId);

    await withTenant(amos, (tx) =>
      tx.execute(sql`update sources set cle_partage = null where id = ${session}`),
    );

    expect((await clesDe(session)).source).toBe(cle);
    for (const table of [sql`turns`, sql`passages`])
      await expect(
        withTenant(amos, (tx) =>
          tx.execute(sql`update ${table} set cle_partage = null where source_id = ${session}`),
        ),
      ).rejects.toMatchObject(NO_PRIVILEGE);
  });

  it('partager_document et aligner_sources_github laissent la clé, et l’accès d’une lecture par partage', async () => {
    const { tenantId, amos, david } = await equipe();
    const document = (await seedIndexed(amos, { kind: 'document' })).sourceId;
    const github = (
      await seedIndexed(amos, {
        kind: 'github',
        acl: [tenantId],
        metadata: { origin: { repo: 'acme/perso' } },
      })
    ).sourceId;
    await ouvrirSql(amos, 'documents', null, david.userId);
    await ouvrirSql(amos, 'dev', null, david.userId);
    const avantDocument = await clesDe(document);
    const avantGithub = await clesDe(github);
    expect(avantDocument.source).not.toBeNull();
    expect(avantGithub.source).not.toBeNull();
    // Une lecture du document par David, notée par partage : [lecteur, auteur].
    await adminPool.query(
      `insert into read_log (tenant_id, user_id, client, tool, source_id, acl, par_partage)
       values ($1, $2, 'cli', 'fetch', $3, array[$2::uuid, $4::uuid], true)`,
      [tenantId, david.userId, document, amos.userId],
    );

    await withTenant(amos, async (tx) => {
      await tx.execute(sql`select partager_document(${document}, array[${tenantId}]::uuid[])`);
      await tx.execute(sql`select aligner_sources_github()`);
    });

    const acces = await adminPool.query<{ id: string; acl: string[] }>(
      'select id, acl from sources where id = any($1)',
      [[document, github]],
    );
    expect(Object.fromEntries(acces.rows.map((row) => [row.id, row.acl]))).toEqual({
      [document]: [tenantId],
      [github]: [amos.userId],
    });
    expect(await clesDe(document)).toEqual(avantDocument);
    expect(await clesDe(github)).toEqual(avantGithub);
    expect(
      (await adminPool.query('select acl from read_log where source_id = $1', [document])).rows,
    ).toEqual([{ acl: [david.userId, amos.userId] }]);
  });

  it('une session qui change de dépôt perd la clé de l’ancien, avec ses tours, passages et vecteurs', async () => {
    const { amos, david } = await equipe();
    const session = await sessionDe(amos, PROJET);
    await ouvrirSql(amos, 'code', PROJET, david.userId);
    expect(await vus(lecteur(david), session)).toEqual(TOUT);

    await withTenant(amos, (tx) => recordProject(tx, session, AUTRE));

    expect(await clesDe(session)).toEqual({
      source: null,
      tours: [null],
      passages: [null],
    });
    expect(await vus(lecteur(david), session)).toEqual(RIEN);
  });

  it.each(['après', 'avant'] as const)(
    'une version dont une entrée est un mail n’a pas la clé du fil ; celle des seules sessions l’a (ouvert %s l’écriture)',
    async (quand) => {
      const { amos, david } = await equipe();
      const fil = await filDe(amos, 0);
      if (quand === 'avant') await ouvrirSql(amos, 'code', PROJET, david.userId);
      const session = (
        await seedIndexed(amos, {
          kind: 'claude_code',
          metadata: { project: PROJET, usages: ['resume'] },
        })
      ).sourceId;
      const gmail = (await seedIndexed(amos, { kind: 'gmail' })).sourceId;
      await withTenant(amos, async (tx) => {
        for (const [attendue, entrees] of [
          [0, [session]],
          [1, [session, gmail]],
        ] as const) {
          expect(
            await writeVersion(tx, amos, {
              sourceId: fil,
              attendue,
              texte: `État ${attendue + 1}.`,
              entrees: [...entrees],
              ecritPar: 'modele',
              motif: 'rangement',
            }),
          ).toEqual({ n: attendue + 1 });
        }
      });
      if (quand === 'après') await ouvrirSql(amos, 'code', PROJET, david.userId);

      expect(
        (
          await withTenant(lecteur(david), (tx) =>
            tx.execute(sql`select n from versions_memoire where source_id = ${fil}`),
          )
        ).rows,
      ).toEqual([{ n: 1 }]);
      // La dernière est la 2, fermée : la lecture du fil rend l'état simple, jamais la 1 (D33).
      expect(await numero(lecteur(david), fil)).toBe(2);
    },
  );

  it('Teams ne s’ouvre jamais : une source teams ne porte aucune clé', async () => {
    const { amos, david } = await equipe();
    const teams = (await seedIndexed(amos, { kind: 'teams' })).sourceId;
    const gmail = (await seedIndexed(amos, { kind: 'gmail' })).sourceId;

    await ouvrirSql(amos, 'mails', null, david.userId);

    expect((await clesDe(teams)).source).toBeNull();
    expect((await clesDe(gmail)).source).not.toBeNull();
  });

  it('mots_cles_ouvrables garde les mots d’une source d’équipe ou de code, pas ceux d’un mail privé', async () => {
    const { tenantId, amos } = await equipe();
    const mail = (await seedIndexed(amos, { kind: 'gmail' })).sourceId;
    const slackEquipe = (await seedIndexed(amos, { kind: 'slack', acl: [tenantId] })).sourceId;
    const session = await sessionDe(amos, PROJET);
    const mots = [
      { id: mail, mots: 'Contrat Dupont' },
      { id: slackEquipe, mots: 'dev 06 11 2026' },
      { id: session, mots: 'Refonte' },
      { id: 'pas-un-uuid', mots: 'Rien' },
    ];

    expect(
      (
        await adminPool.query('select mots_cles_ouvrables($1, $2::jsonb) as m', [
          tenantId,
          JSON.stringify(mots),
        ])
      ).rows[0].m,
    ).toEqual([
      { id: slackEquipe, mots: 'dev 06 11 2026' },
      { id: session, mots: 'Refonte' },
    ]);
  });

  it('le nettoyage de 0109 retire d’un fil existant les mots d’un mail privé et garde les autres, sous la même forme', async () => {
    const { amos } = await equipe();
    const mail = (await seedIndexed(amos, { kind: 'gmail' })).sourceId;
    const session = await sessionDe(amos, PROJET);
    const fil = await seedThread(amos);
    await adminPool.query(
      `update sources set metadata = jsonb_build_object('project', $2::text, 'mots_cles', $3::jsonb) where id = $1`,
      [
        fil,
        PROJET,
        JSON.stringify([
          { id: mail, mots: 'Contrat Dupont' },
          { id: session, mots: 'Refonte' },
        ]),
      ],
    );
    expect(NETTOYAGE_MOTS).toBeDefined();

    await adminPool.query(`${NETTOYAGE_MOTS} and id = $1`, [fil]);

    expect(
      (await adminPool.query('select metadata from sources where id = $1', [fil])).rows[0].metadata,
    ).toEqual({ project: PROJET, mots_cles: [{ id: session, mots: 'Refonte' }] });
  });

  it('le nettoyage de 0109 ne réécrit pas un fil dont les mots ne changent pas', async () => {
    const { amos } = await equipe();
    const session = await sessionDe(amos, PROJET);
    const fil = await seedThread(amos);
    await adminPool.query(
      `update sources set metadata = jsonb_build_object('mots_cles', $2::jsonb) where id = $1`,
      [fil, JSON.stringify([{ id: session, mots: 'Refonte' }])],
    );

    expect((await adminPool.query(`${NETTOYAGE_MOTS} and id = $1`, [fil])).rowCount).toBe(0);
  });

  it('famille_de en base vaut familleDe du code, pour chaque kind', async () => {
    for (const kind of SOURCE_KINDS)
      expect((await adminPool.query('select famille_de($1) as f', [kind])).rows[0].f, kind).toBe(
        familleDe(kind),
      );
  });
});

describe('partages', () => {
  it('le destinataire lit sa ligne, un tiers non ; il ne la supprime pas et n’en écrit pas ; l’auteur referme', async () => {
    const { tenantId, amos, david, bob } = await equipe();
    const cle = await ouvrirSql(amos, 'conversations', null, david.userId);
    const lignes = async (ctx: TenantContext) =>
      (
        await withTenant(ctx, (tx) =>
          tx.execute(
            sql`select cle_id, destinataire, ouvert_par from partages where cle_id = ${cle}`,
          ),
        )
      ).rows;
    const ligne = { cle_id: cle, destinataire: david.userId, ouvert_par: amos.userId };

    expect(await lignes(david)).toEqual([ligne]);
    expect(await lignes(amos)).toEqual([ligne]);
    expect(await lignes(bob)).toEqual([]);
    expect(
      (await withTenant(david, (tx) => tx.execute(sql`delete from partages where cle_id = ${cle}`)))
        .rowCount,
    ).toBe(0);
    await expect(
      withTenant(david, (tx) =>
        tx.execute(sql`
          insert into partages (tenant_id, cle_id, destinataire, ouvert_par)
          values (${tenantId}, ${cle}, ${bob.userId}, ${david.userId})`),
      ),
    ).rejects.toMatchObject(NO_PRIVILEGE);
    expect(
      (await withTenant(amos, (tx) => tx.execute(sql`delete from partages where cle_id = ${cle}`)))
        .rowCount,
    ).toBe(1);
    expect(await lignes(david)).toEqual([]);
  });

  it('une clé de code sur autre chose qu’un dépôt GitHub est refusée en base', async () => {
    const { amos, david } = await equipe();
    await expect(
      withTenant(amos, (tx) =>
        tx.execute(
          sql`select creer_cle_partage('code', 'dossier:0123456789abcdef', ${david.userId}::uuid)`,
        ),
      ),
    ).rejects.toMatchObject({ cause: { code: '23514' } });
  });

  it('ouvrir refuse soi-même, personne, un ancien membre, un inconnu, et la clé d’un autre', async () => {
    const { amos, david, bob, carla } = await equipe();
    await adminDb.update(users).set({ deletedAt: new Date() }).where(eq(users.id, carla.userId));
    const appel = (ctx: TenantContext, requete: ReturnType<typeof sql>) =>
      withTenant(ctx, (tx) => tx.execute<{ cle: string }>(requete));

    for (const destinataire of [amos.userId, null, carla.userId, randomUUID()])
      await expect(
        appel(amos, sql`select creer_cle_partage('conversations', null, ${destinataire}::uuid)`),
        String(destinataire),
      ).rejects.toMatchObject(NO_PRIVILEGE);
    const cle = (
      await appel(
        amos,
        sql`select creer_cle_partage('conversations', null, ${david.userId}::uuid) as cle`,
      )
    ).rows[0]?.cle;
    await expect(appel(bob, sql`select tamponner_cle(${cle}, 50)`)).rejects.toMatchObject(
      NO_PRIVILEGE,
    );
    await expect(
      appel(bob, sql`select donner_partage(${cle}, ${david.userId}::uuid)`),
    ).rejects.toMatchObject(NO_PRIVILEGE);
    for (const destinataire of [amos.userId, null, carla.userId, randomUUID()])
      await expect(
        appel(amos, sql`select donner_partage(${cle}, ${destinataire}::uuid)`),
        String(destinataire),
      ).rejects.toMatchObject(NO_PRIVILEGE);

    expect(
      (await adminPool.query('select count(*)::int as n from partages where cle_id = $1', [cle]))
        .rows,
    ).toEqual([{ n: 0 }]);
  });
});
