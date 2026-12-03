# Ouvrir sa mémoire à un coéquipier : plan d'implémentation

> Pour les agents : exécuter avec superpowers:subagent-driven-development, tâche par tâche ; les étapes sont des cases `- [ ]`.

**But** : une personne ouvre, famille par famille (dépôt par dépôt pour le code), ce qu'elle veut de sa mémoire à un membre ou à un groupe de l'organisation, en lecture seule partout dans Leon, et le referme ; ce qui n'est pas ouvert reste fermé en base.

**Architecture** : chaque ligne de l'auteur porte, dans une colonne `cle_partage`, la clé de sa famille si elle existe ; la base la pose elle-même (déclencheurs), une règle `partage_lit` en lecture seule laisse passer `cle_partage = any(app_partages())`, et des règles restrictives d'insertion ferment toute écriture chez l'autre. `withTenant` ne remplit `app.partages` qu'avec le drapeau `partages`, posé par les seules lectures faites pour une personne ; les lectures des fils passent de « mes fils » à « mes fils, puis ceux qu'on m'a ouverts ». Ouvrir se fait en trois transactions courtes (créer la clé, tamponner par lots, donner le partage), et l'onglet Réglages › Partage ouvre, referme et montre ce que chaque destinataire a lu.

**Pile** : Next.js 16 (App Router, actions serveur), Hono 4 (API de la CLI et du MCP), Drizzle 0.45, PostgreSQL 17 (sécurité par ligne, pgvector), next-intl, Vitest (projets `unit`, `db`, `db-seul`), Biome, WXT (extension).

**Spec** : [docs/specs/2026-12-01-partage-memoire.md](../specs/2026-12-01-partage-memoire.md)

## Contraintes globales

- Branche `amos/partage-memoire`, ce worktree ; une seule PR, relue à la fin ; si le diff hors tests dépasse 1 500 lignes après T7, la session qui orchestre la coupe en deux (T1–T7 : base et lectures, sans écran ; T8 : écrans et textes).
- Migration unique : `src/server/db/migrations/0109-partage-memoire.sql`, test `0109-partage-memoire.db.test.ts`, mesure `0109-partage-memoire.mesure.db.test.ts`. Figée dès son premier test sur `leon_test_partage` : tout changement ensuite, arrêt et remontée à l'orchestrateur, qui recrée la base.
- Base de test dédiée `leon_test_partage`, créée une fois hors bac à sable : `docker exec leon-postgres-1 psql -U postgres -c "create database leon_test_partage owner leon_owner" -c "revoke all on database leon_test_partage from public" -c "grant connect on database leon_test_partage to leon_app"` puis `docker exec leon-postgres-1 psql -U postgres -d leon_test_partage -c "create extension if not exists vector"`. La mesure de T1 tourne sur une base jetable, `leon_test_partage_mesure`, créée de la même façon.
- Tests en base : `LEON_TEST_DATABASE=leon_test_partage pnpm vitest run <fichiers>`, hors bac à sable (port 54329). Tests sans base : `pnpm vitest run --project unit <fichiers>`.
- Tables `cles_partage`, `partages` (dans `src/server/db/schema/partage.ts`, jamais `memory.ts` : `rls.db.test.ts:249` interdit la suppression sur les tables de `memory.ts`) ; colonne `cle_partage uuid null` sur `sources`, `turns`, `passages`, `passage_vectors`, `versions_memoire` ; colonne `read_log.par_partage boolean not null default false` ; règle `partage_lit` ; réglage de session `app.partages`.
- Fonctions SQL : `app_partages()`, `partages_ouverts()`, `famille_de(text)`, `destinataire_valide(uuid)`, `cle_attendue(uuid, uuid, text, text)`, `cle_de_version(uuid, uuid[])`, `creer_cle_partage(text, text, uuid)`, `tamponner_cle(uuid, integer)`, `donner_partage(uuid, uuid)`, `retirer_partages_recus()`, `derniere_version(uuid)`, `mots_cles_ouvrables(uuid, jsonb)` ; `sources_lues_pendant(uuid[])` recréée.
- Verrou consultatif du partage, par auteur : `hashtextextended('leon:partage:' || <tenant> || ':' || <auteur>, 0)`, partagé quand une source de l'auteur s'écrit, exclusif dans `creer_cle_partage` seulement, deux secondes au plus (`lock_timeout`). Jamais celui du rangement (`leon:fils:…`). Le tamponnage n'en prend aucun : il verrouille les sources par lots, dans l'ordre des id, comme `lockSources`.
- Familles, dans cet ordre : `code`, `conversations`, `documents`, `dev`, `reunions`, `projet`, `crm`, `support`, `mails` (`FAMILLES_PARTAGE`, `src/lib/partage.ts`). `teams` et `teamschats` n'ont pas de famille et ne s'ouvrent jamais. La même correspondance kind → famille en base (`famille_de`) et dans le code (`familleDe`), comparées par un test.
- Le projet d'une clé `code` est un dépôt `github.com/<propriétaire>/<dépôt>` ; jamais une clé `dossier:`, jamais de projet pour une autre famille.
- Le drapeau `partages: true` n'apparaît que dans : `src/app/(app)/actions.ts` (aperçu), `src/components/search/run-search.ts`, `src/server/api/context-routes.ts` (`readStartContext` seulement), `src/server/api/read-routes.ts`, `src/server/api/reminder-routes.ts`, `src/server/api/session-routes.ts` (réponse), `src/server/mcp/server.ts` (`search`, `fetch`, `threads`, `thread`, `versions`). Un test de contrat le vérifie (T6). Jamais pour le point du matin, la liaison, le rangement, l'état, le résumé, le rêve, l'indexation, la relève.
- Restent à l'auteur seul : le rangement (et l'ancre, la proximité), la liaison, `readMine` et `recentSessions` (`start-context.ts:222-283`), les leçons, la section Mémoire, `memory/sources.ts`, l'écriture des notes et des versions, la suppression de compte.
- Reprises : `enReprise` (`src/server/db/retry.ts`, 3 essais) sur `40P01` et `55P03` dans `ouvrirPartage` ; sur `40P01` et `40001` dans `ingestTurns`, `recordFacts`, `recordBackstage` ; sur `40P01` dans `withdrawUsages` et `linkSource`.
- Aucun texte en dur dans l'écran : `messages/en.json` et `messages/fr.json`, mêmes clés, apostrophes typographiques (’). Le bloc de démarrage garde ses textes français en constantes de `render-context.ts`, comme aujourd'hui.
- Noms de fichiers en ASCII, minuscules, tirets.
- Avant chaque commit : `pnpm typecheck` et `pnpm exec biome check <fichiers de la tâche>` passent. `git add` des seuls fichiers de la tâche, jamais `-A` ; message en français ; aucun `git push`.

## Points de relecture

1. **Ouvrir les fils de code sans dépôt GitHub** (aucun dépôt, une clé `dossier:`, un dépôt en majuscules) : refus `invalide`, rien n'est ouvert. Test : `partages.db.test.ts` « le code sans dépôt GitHub : invalide, rien n'est ouvert » (T2).
2. **Ouvrir à soi-même, à un ancien membre, ou à un id hors de l'organisation** : refus `refuse`, rien n'est ouvert. Test : `partages.db.test.ts` « à soi-même, à un ancien membre, hors de l'organisation : refusé » (T2).
3. **Refermer** : le `leon thread <id>` suivant du destinataire rend « No thread found. ». Test : `read-routes.db.test.ts` « un fil ouvert se lit avec son auteur ; refermé, introuvable à la requête suivante » (T6).
4. **Le destinataire cherche un mot d'un mail de l'auteur** (code, conversations et documents ouverts) : la session ouverte sort, le mail jamais. Test : `mcp.db.test.ts` « search du destinataire : la session ouverte, jamais le mail de l'auteur » (T6).
5. **`leon thread` d'un fil ouvert dont le dernier état cite un mail** : l'état simple, ni ce texte ni une version plus ancienne. Test : `thread-read.db.test.ts` « un fil ouvert dont la dernière version cite un mail : l'état simple » (T4).

## Inventaire des écritures des cinq tables

La clé se pose par déclencheur (T1) : aucun de ces chemins ne la choisit. Chacun est couvert, y compris la fonction SQL de 0097 et les fixtures.

| Table | Insertions | Déclencheur |
|---|---|---|
| `sources` | `upsertSource` (`ingest-turns.ts:13-47`, appelée par `ingestTurns`, `recordFacts` `record-facts.ts:121` et `recordBackstage` `record-backstage.ts:73`), `ingest-items.ts:49`, `createFil` (`threads.ts:164-186`), `notes.ts:154`, `documents.ts:223`, `relever_source_lieu` (`0097-teams-membres.sql:189`), fixtures (`fixtures.ts:66`, `:98`, `seed-search.ts:46`) | `cle_partage_insert` → `cle_attendue` |
| `sources` (mise à jour) | `recordProject` (`ingest-turns.ts:125-135`, dont le passage `dossier:` → `github.com/…`), transfert de propriété (`delete-account.ts`), `tamponner_cle` | `cle_partage_update`, puis `cle_partage_suit` |
| `turns` | `insertNewTurns` (`ingest-turns.ts:59-76`), appelée par `ingestTurns`, `record-backstage.ts:96`, `ingest-items.ts:94`, `notes.ts:173`, `documents.ts:254`, `resume-worker.ts:286` ; fixtures (`fixtures.ts:79`, `seed-search.ts:62`) | `cle_partage_insert` → clé de la source, `for no key update` |
| `passages` | `writePassages` (`index-run.ts:83`), `seed-search.ts:118` | `cle_partage_insert` → clé de la source, `for share` |
| `passage_vectors` | `embedPassages` (`embed-missing.ts:278`) | `cle_partage_insert` → clé de la source du passage, `for share` (ou variante B de T1) |
| `versions_memoire` | `writeVersion` (`versions.ts:212` : état, notes, leçons, restaurations) | `cle_partage_insert` → `cle_de_version`, fil et entrées verrouillés |

Les fonctions qui réécrivent l'`acl` (`aligner_sources_github` 0048, `partager_document` et `recopier_acl_sources` 0055, `partager_connexion` 0056, `recopier_acl_mes_sources` 0059, `aligner_lieu` et `relever_source_lieu` 0097) ne touchent pas `cle_partage`. Un changement d'accès d'une source fait recalculer la clé des versions qui la citent. Une lecture par partage de `read_log` garde son accès.

---

## T1 · La base : clés, règles, déclencheurs, drapeau `partages`

**Fichiers**
- Créer : `src/server/db/migrations/0109-partage-memoire.sql`, `src/server/db/migrations/0109-partage-memoire.db.test.ts`, `src/server/db/migrations/0109-partage-memoire.mesure.db.test.ts`, `src/server/db/schema/partage.ts`, `src/lib/partage.ts`.
- Modifier : `src/server/db/schema/memory.ts` (`sources` l.25-40, `turns` l.42-67, `versionsMemoire` l.115-142 : `clePartage: uuid('cle_partage')` ; `readLog` l.88-110 : `parPartage: boolean('par_partage').notNull().default(false)`), `src/server/db/schema/search.ts` (`passages` l.25-48, `passageVectors` l.51-65 : `clePartage`), `src/server/auth/tenant-context.ts:7-14`, `src/server/db/with-tenant.ts:9-30`.
- Tests modifiés : `src/server/db/rls-coverage.db.test.ts:20-38` (`'partages', // refermer un partage (0109)` dans `DELETE_ALLOWED`), `src/server/db/schema-contract.db.test.ts:301-324` (les règles de `passages` et `passage_vectors` gagnent `{ policyname: 'partage_lit', cmd: 'SELECT' }`, entre `equipe_lit` et `tenant_acl` ; en variante B, `passage_vectors` aussi, sa règle lisant le passage), `src/server/db/tenant-integrity.db.test.ts:83-85` (un tour rattaché à une source de l'autre organisation est maintenant refusé par `source_accessible` avant la clé étrangère : l'attente devient `{ cause: { code: '42501' } }`, avec ce commentaire ; la forme des clés composées reste vérifiée par `COMPOSITE_KEYS`).

**Interfaces**
- Consomme : `app_tenant()`, `app_user()`, `app_principals()`, `app_est_admin()`, `groupes`, `member`, `"user"`.
- Produit :
  - SQL : tout ce que nomment les contraintes globales.
  - `src/lib/partage.ts` : `FAMILLES_PARTAGE` (tuple `as const`), `type FamillePartage`, `familleDe(kind: SourceKind): FamillePartage | null` (`code` : `CODE_SESSION_KINDS`, `leon_fil`, `mcp_remember` ; `conversations` : `claude_ai`, `chatgpt` ; `documents` : `document` ; `teams`, `teamschats` : `null` ; le reste : `PROVIDER_FAMILIES`).
  - `src/server/db/schema/partage.ts`, tables seules : `clesPartage` (`id`, `tenantId`, `ownerUserId`, `famille` en `text('famille', { enum: FAMILLES_PARTAGE })`, `projet`, `creeLe`) et `partages` (`tenantId`, `cleId`, `destinataire`, `ouvertPar`, `creeLe`, clé primaire `(cleId, destinataire)`).
  - `TenantContext.partages?: boolean` (« lire aussi ce qu'on a ouvert à la personne (0109) : seulement pour une lecture faite pour elle »).

- [ ] **Étape 1 — test qui échoue.** Écrire `0109-partage-memoire.db.test.ts`, sur le modèle de `0107-propositions-memoire.db.test.ts`. Aides du fichier :
  - `equipe()` : `createTestTenant(['Amos', 'David', 'Bob', 'Carla'])`, rend les quatre contextes et `tenantId` ;
  - `PROJET = 'github.com/acme/leon'`, `AUTRE = 'github.com/acme/autre'`, `lecteur = (ctx) => ({ ...ctx, partages: true })` ;
  - `ouvrirSql(owner, famille, projet, destinataire)` : sous `withTenant(owner)`, `creer_cle_partage`, puis `tamponner_cle(cle, 50)` jusqu'à 0, puis `donner_partage` ;
  - `vus(ctx, sourceId)` : sous `withTenant(ctx)`, les comptes de la source, de ses tours, de ses passages, des vecteurs de ses passages ; `TOUT = { sources: 1, tours: 1, passages: 1, vecteurs: 1 }`, `RIEN` (les quatre à 0) ;
  - `clesDe(sourceId)` : hors RLS, la clé de la source et celles de ses tours, passages, vecteurs ;
  - `sansCle(owner, projet)` : hors RLS, le nombre de sources de l'auteur sur ce projet, et de leurs tours, sans clé ;
  - `insertTour(ctx, sourceId)` : sous `withTenant(ctx)`, un tour d'`acl` `[ctx.userId]` dans cette source ; `insertSource(ctx, { owner })` : une source `chatgpt` d'`acl` `[ctx.userId]` au nom de `owner` ;
  - `numero(ctx, filId)` : sous `withTenant(ctx)`, `select derniere_version(filId)`.

  Les sources viennent de `seedIndexed` (un tour, un passage, un vecteur factice).

```ts
describe('partage_lit : lire ce qui est ouvert, rien d’autre', () => {
  it('le destinataire lit la session du dépôt ouvert, ses tours, passages et vecteurs ; ni un autre dépôt, ni un mail', async () => {
    // Amos : une session sur PROJET, une sur AUTRE, un gmail ; ouvrirSql code PROJET et conversations à David.
    expect(await vus(lecteur(david), session)).toEqual(TOUT);
    expect(await vus(lecteur(david), ailleurs)).toEqual(RIEN);
    expect(await vus(lecteur(david), mail)).toEqual(RIEN);
  });
  it('sans le drapeau partages (un travail de fond), le destinataire ne voit rien de ce qui est ouvert', async () => {
    expect(await vus(david, session)).toEqual(RIEN);
  });
  it('le destinataire n’écrit rien chez l’auteur', async () => {
    // sous withTenant(lecteur(david)) : update sources (title), update turns (text), delete passages,
    // delete passage_vectors, delete versions_memoire du fil d'Amos
    expect(rowCounts).toEqual([0, 0, 0, 0, 0]);
    // un tour de David dans la session d'Amos, acl [david] ; une source de David au nom d'Amos
    await expect(insertTour(lecteur(david), session)).rejects.toMatchObject({ cause: { code: '42501' } });
    await expect(insertSource(lecteur(david), { owner: amos.userId })).rejects.toMatchObject({ cause: { code: '42501' } });
    expect(await vus(amos, session)).toEqual(TOUT);
  });
  it('refermer coupe à la requête suivante', async () => {
    await withTenant(amos, (tx) => tx.execute(sql`delete from partages where destinataire = ${david.userId}`));
    expect(await vus(lecteur(david), session)).toEqual(RIEN);
  });
  it('un groupe ouvre à ses membres, plus à un membre retiré, plus du tout une fois supprimé', async () => {
    // groupe libre « Technique » (adminDb) avec David ; ouvrirSql(amos, 'code', PROJET, groupe)
    expect(await vus(lecteur({ ...david, principals: await principalsFor(david.userId, tenantId) }), session)).toEqual(TOUT);
    // David retiré de membres_groupe
    expect(await vus(lecteur({ ...david, principals: await principalsFor(david.userId, tenantId) }), session)).toEqual(RIEN);
    // Carla propriétaire : supprimer_groupe(groupe)
    expect((await adminPool.query('select 1 from partages where destinataire = $1', [groupe])).rowCount).toBe(0);
  });
  it('un auteur parti de l’organisation n’ouvre plus rien', async () => {
    await adminDb.update(users).set({ deletedAt: new Date() }).where(eq(users.id, amos.userId));
    expect(await vus(lecteur(david), session)).toEqual(RIEN);
  });
  it('un manager ne lit ni plus ni moins : celui de l’auteur comme avant, celui du destinataire rien', async () => {
    // Carla propriétaire ; setManager : Bob manager d'Amos, Carla manager de David
    expect(await vus({ ...bob, equipe: true }, session)).toEqual(TOUT); // avant l'ouverture
    await ouvrirSql(amos, 'code', PROJET, david.userId);
    expect(await vus({ ...bob, equipe: true, partages: true }, session)).toEqual(TOUT);
    expect(await vus({ ...carla, equipe: true, partages: true }, session)).toEqual(RIEN);
  });
  it('derniere_version : à l’auteur et au destinataire du fil, à personne d’autre', async () => {
    // fil d'Amos avec deux versions, ouvert à David
    expect(await numero(amos, fil)).toBe(2);
    expect(await numero(lecteur(david), fil)).toBe(2);
    expect(await numero(lecteur(carla), fil)).toBeNull();
  });
});

describe('la clé se pose en base', () => {
  it('une capture et une ouverture en même temps : aucune ligne de la famille sans clé', async () => {
    // un client de adminPool, set_config de app.tenant/app.user/app.principals d'Amos : begin,
    // insert sources (claude_code, metadata {project: PROJET}) ; ouvrirSql(amos, 'code', PROJET, david) lancé sans
    // attendre ; pause 300 ms ; insert turns de cette source, commit ; puis await l'ouverture.
    expect(await sansCle(amos, PROJET)).toBe(0);
  });
  it('l’app ne pose pas la clé : celle d’une source se recalcule, celle d’un tour est refusée', async () => {
    await withTenant(amos, (tx) => tx.execute(sql`update sources set cle_partage = null where id = ${session}`));
    expect((await clesDe(session)).source).not.toBeNull();
    await expect(withTenant(amos, (tx) => tx.execute(sql`update turns set cle_partage = null where source_id = ${session}`)))
      .rejects.toMatchObject({ cause: { code: '42501' } });
  });
  it('partager_document et aligner_sources_github laissent la clé', async () => {
    // un document privé d'Amos (documents ouverts), partager_document(id, array[tenant]) ;
    // une source github d'Amos (acl [tenant], origin.repo acme/perso, dev ouvert), aligner_sources_github()
    expect(await clesDe(document)).toEqual(avantDocument);
    expect(await clesDe(github)).toEqual(avantGithub);
  });
  it('une session qui change de dépôt perd la clé de l’ancien, avec ses tours, passages et vecteurs', async () => {
    await withTenant(amos, (tx) => recordProject(tx, session, AUTRE));
    expect(await clesDe(session)).toEqual({ source: null, tours: [null], passages: [null], vecteurs: [null] });
    expect(await vus(lecteur(david), session)).toEqual(RIEN);
  });
  it('une version dont une entrée est un mail n’a pas la clé du fil ; celle des seules sessions l’a', async () => {
    // fil d'Amos (seedThread + metadata.project PROJET), session S du projet (usages resume), gmail G privé ;
    // writeVersion v1 modele entrees [S], v2 modele entrees [S, G] ; ouvrirSql code PROJET à David
    expect(await withTenant(lecteur(david), (tx) => tx.execute(sql`select n from versions_memoire where source_id = ${fil}`)))
      .toMatchObject({ rows: [{ n: 1 }] });
  });
  it('Teams ne s’ouvre jamais : une source teams ne porte aucune clé', async () => {
    // une source teams d'Amos ; ouvrirSql(amos, 'mails', null, david)
    expect((await clesDe(teams)).source).toBeNull();
  });
  it('mots_cles_ouvrables garde les mots d’une source d’équipe, pas ceux d’un mail privé', async () => {
    const mots = [{ id: mail, mots: 'Contrat Dupont' }, { id: slackEquipe, mots: 'dev 06 11 2026' }];
    expect((await adminPool.query('select mots_cles_ouvrables($1, $2::jsonb) as m', [tenantId, JSON.stringify(mots)])).rows[0].m)
      .toEqual([{ id: slackEquipe, mots: 'dev 06 11 2026' }]);
  });
  it('famille_de en base vaut familleDe du code, pour chaque kind', async () => {
    for (const kind of SOURCE_KINDS)
      expect((await adminPool.query('select famille_de($1) as f', [kind])).rows[0].f, kind).toBe(familleDe(kind));
  });
});

describe('partages', () => {
  it('le destinataire lit sa ligne, ne la supprime pas et n’en écrit pas ; l’auteur referme', async () => {
    // sous withTenant(david) : select → 1 ligne ; delete → rowCount 0 ; insert → 42501 ; sous withTenant(amos) : delete → 1
  });
});
```

- [ ] **Étape 2 — le lancer et voir l'échec.** `LEON_TEST_DATABASE=leon_test_partage pnpm vitest run src/server/db/migrations/0109-partage-memoire.db.test.ts` → FAIL : `Failed to resolve import "@/lib/partage"`.

- [ ] **Étape 3 — le code.** `src/lib/partage.ts`, `schema/partage.ts`, les colonnes, `TenantContext.partages` comme dit dans les interfaces. Dans `with-tenant.ts` : `partages: z.boolean().optional()` dans `TenantContextSchema`, et après le bloc `equipe` :

```ts
    // En plus, pour une lecture faite pour une personne : les clés qu'on lui a ouvertes (0109). Jamais pour un travail
    // de fond : rien d'ouvert ne se range alors chez elle. Lue après app.tenant et app.principals.
    if (valid.partages)
      await tx.execute(sql`select set_config('app.partages', partages_ouverts()::text, true)`);
```

La migration, en entier :

```sql
-- 0109-partage-memoire.sql : ouvrir sa mémoire à un coéquipier (docs/specs/2026-12-01-partage-memoire.md). Chaque ligne
-- de l'auteur porte, dans `cle_partage`, la clé de sa famille (et de son dépôt GitHub pour le code) si elle existe ;
-- ouvrir, c'est donner cette clé à un membre ou à un groupe. partage_lit ne vaut que pour select, et seulement quand
-- withTenant pose app.partages (drapeau `partages` : une lecture faite pour une personne, jamais un travail de fond).
-- L'acl ne change pas : les fonctions qui la réécrivent (0048, 0055, 0056, 0059, 0097) ignorent la clé. La clé se pose
-- en base, jamais par l'app :
-- - une source la calcule à l'insertion, et quand son outil, son auteur ou son projet change (cle_attendue), sous le
--   verrou consultatif du partage de son auteur, partagé ici, exclusif dans creer_cle_partage seulement ;
-- - un tour la recopie de sa source en la verrouillant en écriture (deux captures d'une session passent l'une après
--   l'autre) ; un passage et un vecteur, sous son verrou partagé, comme l'accès (lockSources, embed-missing.ts) ;
-- - une version prend celle de son fil ou de sa note si chacune de ses entrées est lisible de l'équipe ou porte la même
--   clé (cle_de_version), recalculée quand la clé ou l'accès d'une de ses entrées change.
-- Ouvrir se fait en trois transactions (ouvrirPartage, src/server/memory/partages.ts) : creer_cle_partage, puis
-- tamponner_cle par lots de sources verrouillées dans l'ordre des id, sans verrou consultatif, puis donner_partage.
-- Teams et Teams Chat n'ont pas de famille : un lieu Teams garde les droits de ses membres (0097), il ne s'ouvre pas.

create table cles_partage (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references organization(id) on delete cascade,
  owner_user_id uuid not null references "user"(id) on delete cascade,
  famille text not null check (famille in ('code', 'conversations', 'documents', 'dev', 'reunions', 'projet', 'crm',
                                           'support', 'mails')),
  -- Le dépôt d'une clé `code`, seulement : PROJECT_KEY_PATTERN sans les dossiers.
  projet text check (projet ~ '^github\.com/[a-z0-9._-]+/[a-z0-9._-]+$'),
  cree_le timestamptz not null default now(),
  check ((famille = 'code') = (projet is not null)),
  constraint cles_partage_une_par_famille unique nulls not distinct (tenant_id, owner_user_id, famille, projet),
  unique (tenant_id, id)
);
alter table cles_partage enable row level security;
-- Ses clés, à l'auteur seul ; seule creer_cle_partage les crée, aucune ne se supprime (sans partage, une clé ne donne rien).
create policy auteur_lit on cles_partage for select to leon_app
  using (tenant_id = app_tenant() and owner_user_id = app_user());
grant select on cles_partage to leon_app;

create table partages (
  tenant_id uuid not null,
  cle_id uuid not null,
  -- Un membre actif de l'organisation, autre que l'auteur, ou un de ses groupes : vérifié par donner_partage, seule à
  -- écrire ici.
  destinataire uuid not null,
  ouvert_par uuid not null references "user"(id) on delete cascade,
  cree_le timestamptz not null default now(),
  primary key (cle_id, destinataire),
  foreign key (tenant_id, cle_id) references cles_partage (tenant_id, id) on delete cascade
);
create index partages_destinataire_idx on partages (tenant_id, destinataire);
alter table partages enable row level security;
-- L'auteur lit et referme ; le destinataire, lui ou un de ses groupes, lit ce qu'on lui a ouvert.
create policy lire on partages for select to leon_app
  using (tenant_id = app_tenant() and (ouvert_par = app_user() or destinataire = any(app_principals())));
create policy refermer on partages for delete to leon_app
  using (tenant_id = app_tenant() and ouvert_par = app_user());
grant select, delete on partages to leon_app;

-- Un groupe supprimé (supprimer_groupe, 0055 et 0056) emporte ce qu'on lui avait ouvert.
create function retirer_partages_du_groupe() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  delete from partages where tenant_id = old.tenant_id and destinataire = old.id;
  return old;
end
$$;
create trigger partages_du_groupe after delete on groupes
  for each row execute function retirer_partages_du_groupe();

-- Celui qui supprime son compte (deleteAccount) perd ce qu'on lui avait ouvert ; sinon, seul l'auteur referme.
create function retirer_partages_recus() returns void
language sql volatile security definer set search_path = public, pg_temp as $$
  delete from partages where tenant_id = app_tenant() and destinataire = app_user()
$$;
revoke all on function retirer_partages_recus() from public;
grant execute on function retirer_partages_recus() to leon_app;

-- Les colonnes, sans relire l'existant (toutes nulles) : not valid ; et un index partiel par table, pour le tamponnage
-- et la cascade.
alter table sources add column cle_partage uuid;
alter table sources add constraint sources_cle_partage_fkey foreign key (tenant_id, cle_partage)
  references cles_partage (tenant_id, id) on delete set null (cle_partage) not valid;
create index sources_cle_partage_idx on sources (tenant_id, cle_partage) where cle_partage is not null;
alter table turns add column cle_partage uuid;
alter table turns add constraint turns_cle_partage_fkey foreign key (tenant_id, cle_partage)
  references cles_partage (tenant_id, id) on delete set null (cle_partage) not valid;
create index turns_cle_partage_idx on turns (tenant_id, cle_partage) where cle_partage is not null;
alter table passages add column cle_partage uuid;
alter table passages add constraint passages_cle_partage_fkey foreign key (tenant_id, cle_partage)
  references cles_partage (tenant_id, id) on delete set null (cle_partage) not valid;
create index passages_cle_partage_idx on passages (tenant_id, cle_partage) where cle_partage is not null;
alter table passage_vectors add column cle_partage uuid;
alter table passage_vectors add constraint passage_vectors_cle_partage_fkey foreign key (tenant_id, cle_partage)
  references cles_partage (tenant_id, id) on delete set null (cle_partage) not valid;
create index passage_vectors_cle_partage_idx on passage_vectors (tenant_id, cle_partage) where cle_partage is not null;
alter table versions_memoire add column cle_partage uuid;
alter table versions_memoire add constraint versions_memoire_cle_partage_fkey foreign key (tenant_id, cle_partage)
  references cles_partage (tenant_id, id) on delete set null (cle_partage) not valid;
create index versions_memoire_cle_partage_idx on versions_memoire (tenant_id, cle_partage)
  where cle_partage is not null;
-- Les versions qui citent une source, recalculées quand sa clé ou son accès change (suivre_cle_source).
create index versions_memoire_entrees_idx on versions_memoire using gin (entrees);

-- Une lecture faite par un partage : notée au lecteur et à l'auteur ([lecteur, auteur], read-log.ts), jamais dans les
-- états des fils du lecteur (sources_lues_pendant), et gardée telle quelle par les fonctions qui recopient l'accès
-- d'une source sur son journal (0048, 0055).
alter table read_log add column par_partage boolean not null default false;
create function garder_acl_lecture() returns trigger language plpgsql as $$
begin
  new.acl := old.acl;
  return new;
end
$$;
create trigger lecture_par_partage before update of acl on read_log for each row
  when (old.par_partage) execute function garder_acl_lecture();
-- Une lecture se note au nom du lecteur, jamais d'un autre.
create policy lecteur_insere on read_log as restrictive for insert to leon_app
  with check (user_id = app_user());

-- sources_lues_pendant (0066), à l'identique, sauf les lectures par partage : l'état d'un fil du destinataire ne cite
-- jamais un fil de l'auteur, et reste lisible de son worker et de son manager.
create or replace function sources_lues_pendant(p_sessions uuid[]) returns setof uuid
language sql stable security definer set search_path = public, pg_temp as $$
  -- shortcut: Cursor, et Antigravity sans created_at, datent tous les tours d'une capture à l'heure du fichier
  -- (cursor.ts:129, antigravity.ts:168). Le premier tour porte donc la fin du premier tour d'agent, ou celle d'un
  -- rattrapage. Un jour de marge couvre ce tour d'agent ; l'état se cache plus souvent. Si cette marge masque trop,
  -- dater le premier tour à l'heure du témoin de la conversation (temoins.ts, posé au premier message).
  with fenetres as materialized (
    select s.external_id,
           min(t.ts) - case when s.kind in ('cursor', 'antigravity') then interval '1 day'
                            else interval '10 minutes' end as debut,
           max(t.ts) + interval '10 minutes' as fin
      from sources s
      left join turns t on t.tenant_id = s.tenant_id and t.source_id = s.id
     where s.id = any(p_sessions) and s.tenant_id = app_tenant() and s.owner_user_id = app_user()
     group by s.id, s.external_id, s.kind
  )
  select l.source_id from fenetres f
    join read_log l on l.tenant_id = app_tenant() and l.user_id = app_user() and l.at between f.debut and f.fin
   where l.source_id is not null and not l.par_partage
  union
  select l.source_id from fenetres f
    join read_log l on l.tenant_id = app_tenant() and l.user_id = app_user() and l.session = f.external_id
   where l.source_id is not null and not l.par_partage
$$;

-- Personne n'écrit chez l'autre, quoi qu'en dise tenant_acl : une source s'écrit au nom de son auteur, un tour dans une
-- source que l'écrivain voit par son accès (jamais par un partage). relever_source_lieu (0097) écrit en propriétaire.
create policy auteur_insere on sources as restrictive for insert to leon_app
  with check (owner_user_id = app_user());
create policy source_accessible on turns as restrictive for insert to leon_app
  with check (exists (select 1 from sources s
                       where s.tenant_id = turns.tenant_id and s.id = turns.source_id and s.acl && app_principals()));

-- Les clés ouvertes à la personne courante ou à l'un de ses groupes, par un auteur encore membre actif (sous la RLS de
-- partages), que withTenant pose dans app.partages avec le drapeau `partages` ; sans lui, aucune.
create function app_partages() returns uuid[] language sql stable
  as $$ select coalesce(nullif(current_setting('app.partages', true), '')::uuid[], '{}'::uuid[]) $$;
create function partages_ouverts() returns uuid[] language sql stable set search_path = public, pg_temp as $$
  select coalesce(array_agg(distinct p.cle_id), '{}')
    from partages p
    join member m on m."organizationId" = p.tenant_id and m."userId" = p.ouvert_par
    join "user" u on u.id = p.ouvert_par
   where p.tenant_id = app_tenant() and p.destinataire = any(app_principals()) and u.deleted_at is null
$$;

-- La famille d'une source d'après son outil ; familleDe (src/lib/partage.ts) dit la même chose, le test 0109 compare.
-- teams et teamschats n'en ont pas.
create function famille_de(p_kind text) returns text language sql immutable as $$
  select case
    when p_kind in ('claude_code', 'codex', 'cursor', 'antigravity', 'leon_fil', 'mcp_remember') then 'code'
    when p_kind in ('claude_ai', 'chatgpt') then 'conversations'
    when p_kind = 'document' then 'documents'
    when p_kind in ('github', 'notion', 'linear', 'gitlab', 'sentry') then 'dev'
    when p_kind in ('granola', 'fathom', 'fireflies', 'tldv', 'circleback', 'claap', 'leexi', 'gong') then 'reunions'
    when p_kind in ('jira', 'confluence', 'asana', 'clickup', 'trello', 'monday', 'shortcut', 'plane', 'airtable',
                    'basecamp', 'miro', 'productboard', 'drive', 'onedrive') then 'projet'
    when p_kind in ('hubspot', 'attio', 'folk', 'pipedrive', 'close') then 'crm'
    when p_kind in ('intercom', 'zendesk', 'freshdesk', 'helpscout', 'front', 'plain', 'crisp', 'missive') then 'support'
    when p_kind in ('outlook', 'gmail', 'slack', 'whatsapp') then 'mails'
  end
$$;

-- Un destinataire possible : un membre actif de l'organisation autre que soi, ou un de ses groupes.
create function destinataire_valide(p_destinataire uuid) returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select p_destinataire <> app_user() and (
    exists (select 1 from member m join "user" u on u.id = m."userId"
             where m."organizationId" = app_tenant() and m."userId" = p_destinataire and u.deleted_at is null)
    or exists (select 1 from groupes g where g.tenant_id = app_tenant() and g.id = p_destinataire))
$$;
revoke all on function destinataire_valide(uuid) from public;

-- La clé que doit porter une source de l'auteur : celle de sa famille (et de son dépôt GitHub pour le code), si elle
-- existe. Sous le verrou partagé du partage de l'auteur : une clé créée en même temps attend la fin de cette écriture,
-- ou est déjà validée et lue ici.
create function cle_attendue(p_tenant uuid, p_owner uuid, p_kind text, p_projet text) returns uuid
language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare
  v_famille text := famille_de(p_kind);
  v_projet text := case when v_famille = 'code' then p_projet end;
  v_cle uuid;
begin
  if v_famille is null or (v_famille = 'code' and coalesce(v_projet, '') not like 'github.com/%') then
    return null;
  end if;
  perform pg_advisory_xact_lock_shared(hashtextextended('leon:partage:' || p_tenant || ':' || p_owner, 0));
  select c.id into v_cle from cles_partage c
   where c.tenant_id = p_tenant and c.owner_user_id = p_owner and c.famille = v_famille
     and c.projet is not distinct from v_projet;
  return v_cle;
end
$$;
revoke all on function cle_attendue(uuid, uuid, text, text) from public;

-- La clé d'une version : celle de son fil ou de sa note, si chacune de ses entrées est lisible de l'équipe ou porte la
-- même clé ; sinon aucune. Un état tiré d'un mail ne sort pas par le fil.
create function cle_de_version(p_source uuid, p_entrees uuid[]) returns uuid
language sql stable security definer set search_path = public, pg_temp as $$
  select s.cle_partage from sources s
   where s.id = p_source and s.cle_partage is not null
     and not exists (
       select 1 from unnest(p_entrees) e(id)
        where not exists (select 1 from sources x
                           where x.tenant_id = s.tenant_id and x.id = e.id
                             and (x.tenant_id = any(x.acl) or x.cle_partage = s.cle_partage)))
$$;
revoke all on function cle_de_version(uuid, uuid[]) from public;

create function poser_cle_source() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  new.cle_partage := cle_attendue(new.tenant_id, new.owner_user_id, new.kind, new.metadata->>'project');
  return new;
end
$$;
create trigger cle_partage_insert before insert on sources
  for each row execute function poser_cle_source();
-- Une valeur écrite par l'app est recalculée, comme un changement d'outil, d'auteur ou de dépôt.
create trigger cle_partage_update before update on sources for each row
  when (old.kind is distinct from new.kind or old.owner_user_id is distinct from new.owner_user_id
        or old.metadata->>'project' is distinct from new.metadata->>'project'
        or old.cle_partage is distinct from new.cle_partage)
  execute function poser_cle_source();

-- Un tour prend la clé de sa source en la verrouillant en écriture : deux captures d'une même session, qui mettent
-- ensuite la source à jour (updateSource, recordProject), passent l'une après l'autre au lieu de s'interbloquer.
create function poser_cle_tour() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  select s.cle_partage into new.cle_partage from sources s where s.id = new.source_id for no key update;
  return new;
end
$$;
create trigger cle_partage_insert before insert on turns
  for each row execute function poser_cle_tour();

-- Un passage, puis un vecteur, prennent celle de leur source sous son verrou partagé, que l'indexation tient déjà
-- (lockSources).
create function poser_cle_passage() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  select s.cle_partage into new.cle_partage from sources s where s.id = new.source_id for share;
  return new;
end
$$;
create trigger cle_partage_insert before insert on passages
  for each row execute function poser_cle_passage();

create function poser_cle_vecteur() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  select s.cle_partage into new.cle_partage
    from passages p join sources s on s.id = p.source_id
   where p.id = new.passage_id
     for share of s;
  return new;
end
$$;
create trigger cle_partage_insert before insert on passage_vectors
  for each row execute function poser_cle_vecteur();

-- Une version verrouille son fil et ses entrées, dans l'ordre des id, avant de calculer sa clé : un tamponnage ou un
-- changement d'accès d'une entrée attend la fin de l'écriture, ou est déjà validé.
create function poser_cle_version() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  perform 1 from sources where id = new.source_id or id = any(new.entrees) order by id for share;
  new.cle_partage := cle_de_version(new.source_id, new.entrees);
  return new;
end
$$;
create trigger cle_partage_insert before insert on versions_memoire
  for each row execute function poser_cle_version();

-- La clé d'une source a changé (tamponnage, autre dépôt, autre outil, autre auteur) : ses tours, passages et vecteurs la
-- suivent. Sa clé ou son accès a changé : les versions qui la citent, ou dont elle est la cible, se recalculent.
create function suivre_cle_source() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if old.cle_partage is distinct from new.cle_partage then
    update turns set cle_partage = new.cle_partage
     where tenant_id = new.tenant_id and source_id = new.id and cle_partage is distinct from new.cle_partage;
    update passages set cle_partage = new.cle_partage
     where tenant_id = new.tenant_id and source_id = new.id and cle_partage is distinct from new.cle_partage;
    update passage_vectors v set cle_partage = new.cle_partage
      from passages p
     where p.tenant_id = new.tenant_id and p.source_id = new.id and v.passage_id = p.id
       and v.cle_partage is distinct from new.cle_partage;
  end if;
  update versions_memoire v set cle_partage = cle_de_version(v.source_id, v.entrees)
   where v.tenant_id = new.tenant_id and (v.source_id = new.id or v.entrees @> array[new.id])
     and v.cle_partage is distinct from cle_de_version(v.source_id, v.entrees);
  return null;
end
$$;
create trigger cle_partage_suit after update on sources for each row
  when (old.cle_partage is distinct from new.cle_partage or old.acl is distinct from new.acl)
  execute function suivre_cle_source();

-- L'app ne pose jamais la clé d'un tour, d'un passage ou d'un vecteur : seule suivre_cle_source la recopie, avec les
-- droits du propriétaire.
create function garder_cle_partage() returns trigger language plpgsql as $$
begin
  if current_user = 'leon_app' then
    raise exception 'cle_partage se pose en base' using errcode = 'insufficient_privilege';
  end if;
  return new;
end
$$;
create trigger cle_partage_gardee before update on turns for each row
  when (old.cle_partage is distinct from new.cle_partage) execute function garder_cle_partage();
create trigger cle_partage_gardee before update on passages for each row
  when (old.cle_partage is distinct from new.cle_partage) execute function garder_cle_partage();
create trigger cle_partage_gardee before update on passage_vectors for each row
  when (old.cle_partage is distinct from new.cle_partage) execute function garder_cle_partage();

-- Lire, jamais écrire : comme equipe_lit (0057), ces règles ne valent que pour select et s'ajoutent à tenant_acl.
create policy partage_lit on sources for select to leon_app
  using (tenant_id = app_tenant() and cle_partage = any(app_partages()));
create policy partage_lit on turns for select to leon_app
  using (tenant_id = app_tenant() and cle_partage = any(app_partages()));
create policy partage_lit on passages for select to leon_app
  using (tenant_id = app_tenant() and cle_partage = any(app_partages()));
create policy partage_lit on passage_vectors for select to leon_app
  using (tenant_id = app_tenant() and cle_partage = any(app_partages()));
create policy partage_lit on versions_memoire for select to leon_app
  using (tenant_id = app_tenant() and cle_partage = any(app_partages()));

-- Ouvrir, 1/3 : la clé d'une famille de l'auteur (et d'un dépôt pour le code), créée si elle manque, rendue. Le verrou
-- exclusif, deux secondes au plus (55P03 sinon, ouvrirPartage réessaie), n'est pris que pour la créer : une source de
-- l'auteur en cours d'écriture finit avant, ou lira la clé validée.
create function creer_cle_partage(p_famille text, p_projet text, p_destinataire uuid) returns uuid
language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare
  v_projet text := case when p_famille = 'code' then p_projet end;
  v_cle uuid;
begin
  if not destinataire_valide(p_destinataire) then
    raise exception 'destinataire refusé' using errcode = 'insufficient_privilege';
  end if;
  select c.id into v_cle from cles_partage c
   where c.tenant_id = app_tenant() and c.owner_user_id = app_user() and c.famille = p_famille
     and c.projet is not distinct from v_projet;
  if v_cle is not null then
    return v_cle;
  end if;
  perform set_config('lock_timeout', '2s', true);
  perform pg_advisory_xact_lock(hashtextextended('leon:partage:' || app_tenant() || ':' || app_user(), 0));
  insert into cles_partage (tenant_id, owner_user_id, famille, projet)
  values (app_tenant(), app_user(), p_famille, v_projet)
  on conflict on constraint cles_partage_une_par_famille do nothing
  returning id into v_cle;
  if v_cle is null then
    select c.id into v_cle from cles_partage c
     where c.tenant_id = app_tenant() and c.owner_user_id = app_user() and c.famille = p_famille
       and c.projet is not distinct from v_projet;
  end if;
  return v_cle;
end
$$;
revoke all on function creer_cle_partage(text, text, uuid) from public;
grant execute on function creer_cle_partage(text, text, uuid) to leon_app;

-- Ouvrir, 2/3 : pose la clé sur `p_lot` sources de l'auteur de cette famille qui ne l'ont pas encore, verrouillées dans
-- l'ordre des id comme lockSources, sans verrou consultatif ; leurs tours, passages, vecteurs et versions suivent
-- (suivre_cle_source). Rend le nombre de sources tamponnées : ouvrirPartage relance jusqu'à 0, à chaque « Ouvrir », même
-- quand la clé existait déjà (un passage interrompu se répare).
create function tamponner_cle(p_cle uuid, p_lot integer) returns integer
language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare
  v_cle cles_partage%rowtype;
  v_ids uuid[];
begin
  select * into v_cle from cles_partage where id = p_cle and tenant_id = app_tenant() and owner_user_id = app_user();
  if not found then
    raise exception 'clé refusée' using errcode = 'insufficient_privilege';
  end if;
  select coalesce(array_agg(id order by id), '{}') into v_ids from (
    select s.id from sources s
     where s.tenant_id = v_cle.tenant_id and s.owner_user_id = v_cle.owner_user_id
       and famille_de(s.kind) = v_cle.famille
       and (v_cle.projet is null or s.metadata->>'project' = v_cle.projet)
       and s.cle_partage is distinct from p_cle
     order by s.id
     limit p_lot
       for no key update) lot;
  update sources set cle_partage = p_cle where id = any(v_ids);
  return cardinality(v_ids);
end
$$;
revoke all on function tamponner_cle(uuid, integer) from public;
grant execute on function tamponner_cle(uuid, integer) to leon_app;

-- Ouvrir, 3/3, en dernier : rien n'est lisible avant que tout soit tamponné. Ouvrir deux fois ne double rien.
create function donner_partage(p_cle uuid, p_destinataire uuid) returns void
language plpgsql volatile security definer set search_path = public, pg_temp as $$
begin
  if not destinataire_valide(p_destinataire) or not exists (
       select 1 from cles_partage where id = p_cle and tenant_id = app_tenant() and owner_user_id = app_user()) then
    raise exception 'partage refusé' using errcode = 'insufficient_privilege';
  end if;
  insert into partages (tenant_id, cle_id, destinataire, ouvert_par)
  values (app_tenant(), p_cle, p_destinataire, app_user())
  on conflict do nothing;
end
$$;
revoke all on function donner_partage(uuid, uuid) from public;
grant execute on function donner_partage(uuid, uuid) to leon_app;

-- Le numéro de la dernière version d'un fil ou d'une note, lisible ou non : la lecture d'un fil ouvert ne rend jamais
-- une version plus ancienne (D33). Seulement pour son auteur, ou pour une cible qu'on lui a ouverte.
create function derniere_version(p_source uuid) returns integer
language sql stable security definer set search_path = public, pg_temp as $$
  select max(v.n) from versions_memoire v
   where v.tenant_id = app_tenant() and v.source_id = p_source
     and exists (select 1 from sources s
                  where s.tenant_id = app_tenant() and s.id = p_source
                    and (s.owner_user_id = app_user() or s.cle_partage = any(app_partages())))
$$;
revoke all on function derniere_version(uuid) from public;
grant execute on function derniere_version(uuid) to leon_app;

-- Les mots d'un fil qui viennent d'une source lisible de l'équipe ou de la famille code (la règle d'attach,
-- thread-links.ts) : ceux d'un mail ou d'une conversation privée ne passent plus. Appliquée ici aux fils existants.
create function mots_cles_ouvrables(p_tenant uuid, p_mots jsonb) returns jsonb language sql stable as $$
  select coalesce(jsonb_agg(m.e order by m.o), '[]'::jsonb)
    from jsonb_array_elements(p_mots) with ordinality m(e, o)
   where exists (
     select 1 from sources s
      where s.tenant_id = p_tenant
        and s.id = case when m.e->>'id' ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
                        then (m.e->>'id')::uuid end
        and (s.tenant_id = any(s.acl) or famille_de(s.kind) = 'code'))
$$;
update sources set metadata = jsonb_set(metadata, '{mots_cles}', mots_cles_ouvrables(tenant_id, metadata->'mots_cles'))
 where kind = 'leon_fil' and jsonb_typeof(metadata->'mots_cles') = 'array';
```

- [ ] **Étape 4 — la mesure, avant de figer.** Écrire `0109-partage-memoire.mesure.db.test.ts`, lancé seulement avec `LEON_MESURE=oui` (`describe.skipIf`, comme `context-routes.mesure.db.test.ts`), délai 600 s. Un auteur, au volume d'Amos, semé hors RLS par `generate_series` :
```sql
insert into sources (tenant_id, kind, external_id, owner_user_id, acl, metadata)
select $1, 'claude_code', 'mesure-' || i, $2, array[$2::uuid], jsonb_build_object('project', $3::text)
  from generate_series(1, 500) i;
insert into turns (tenant_id, source_id, external_id, role, text, ts, capture_mode, acl)
select s.tenant_id, s.id, 'tour', 'user', 'Tour.', now(), 'file', s.acl from sources s where s.owner_user_id = $2;
insert into passages (tenant_id, source_id, turn_id, ord, text, char_start, char_end, ts, acl)
select t.tenant_id, t.source_id, t.id, o, 'Passage ' || o, 0, 10, now(), t.acl
  from turns t join sources s on s.id = t.source_id cross join generate_series(0, 193) o
 where s.owner_user_id = $2;                                            -- 97 000 passages
insert into passage_vectors (passage_id, tenant_id, model, embedding, acl)
select p.id, p.tenant_id, 'mesure', array_fill(0.01::real, array[1024])::halfvec, p.acl
  from passages p join sources s on s.id = p.source_id where s.owner_user_id = $2
 order by p.id limit 40000;                                             -- 40 000 vecteurs
```
  Puis, la clé créée par `creer_cle_partage('code', $3, <destinataire>)` : `vecteursMs`, la durée d'un `update passage_vectors set cle_partage = <clé>` de ces vecteurs dans une transaction annulée ; `toutMs`, la durée de la boucle `tamponner_cle(<clé>, 50)` jusqu'à 0. Les deux sont journalisés (`console.info('[mesure]', …)`) ; `expect(vecteursMs).toBeLessThan(10_000)`. Le test supprime ses sources à la fin. Commande, hors bac à sable : créer `leon_test_partage_mesure` (contraintes globales), puis `LEON_TEST_DATABASE=leon_test_partage_mesure LEON_MESURE=oui pnpm vitest run src/server/db/migrations/0109-partage-memoire.mesure.db.test.ts`.
  - **`vecteursMs` sous 10 s** : la migration reste telle quelle.
  - **`vecteursMs` au-dessus de 10 s** : variante B, à écrire dans la migration et à dire dans le rapport de la tâche. `passage_vectors` n'a ni colonne `cle_partage`, ni clé étrangère, ni index, ni `poser_cle_vecteur`, ni `cle_partage_gardee`, ni la mise à jour des vecteurs dans `suivre_cle_source`. `passageVectors` (Drizzle) n'a pas `clePartage`. Sa règle devient :
```sql
create policy partage_lit on passage_vectors for select to leon_app
  using (tenant_id = app_tenant() and cardinality(app_partages()) > 0
         and exists (select 1 from passages p
                      where p.id = passage_vectors.passage_id and p.cle_partage = any(app_partages())));
```
  - **`toutMs − vecteursMs` au-dessus de 10 s** (sources, tours, passages) : arrêt et remontée à l'orchestrateur, avec les deux chiffres, avant le premier test sur `leon_test_partage`.

  Puis supprimer la base jetable : `docker exec leon-postgres-1 psql -U postgres -c "drop database leon_test_partage_mesure with (force)"`.

- [ ] **Étape 5 — relancer.** `LEON_TEST_DATABASE=leon_test_partage pnpm vitest run src/server/db/migrations/0109-partage-memoire.db.test.ts src/server/db/schema-contract.db.test.ts src/server/db/rls-coverage.db.test.ts src/server/db/rls.db.test.ts src/server/db/tenant-integrity.db.test.ts src/server/db/migrations/0046-pg-temp-en-dernier.db.test.ts src/server/db/with-tenant.db.test.ts src/server/connectors src/server/api/whatsapp-routes.db.test.ts src/server/documents src/server/memory/notes.db.test.ts src/server/sessions/threads.db.test.ts src/server/sessions/thread-state.db.test.ts` → PASS. Les tests des connecteurs, des documents, des notes et du rangement prouvent que les règles restrictives laissent passer les écritures légitimes : la relève écrit sous le créateur de la connexion (`connectors/queue.ts:7`), `relever_source_lieu` en propriétaire.

- [ ] **Étape 6 — commit.**
```bash
git add src/server/db/migrations/0109-partage-memoire.sql src/server/db/migrations/0109-partage-memoire.db.test.ts src/server/db/migrations/0109-partage-memoire.mesure.db.test.ts src/server/db/schema/partage.ts src/server/db/schema/memory.ts src/server/db/schema/search.ts src/lib/partage.ts src/server/auth/tenant-context.ts src/server/db/with-tenant.ts src/server/db/rls-coverage.db.test.ts src/server/db/schema-contract.db.test.ts src/server/db/tenant-integrity.db.test.ts
git commit -m "Partage · base : clés de partage, règles de lecture et d'insertion, drapeau partages (0109)"
```

---

## T2 · Ouvrir et refermer, sans bloquer les captures

**Fichiers**
- Créer : `src/server/db/retry.ts`, `src/server/db/retry.test.ts`, `src/server/memory/partages.ts`, `src/server/memory/partages.db.test.ts`.
- Modifier : `src/server/auth/groupes.ts:39-43` (son `pgCode` vient de `retry.ts`), `src/server/ingest/ingest-turns.ts:174` (`ingestTurns`), `src/server/ingest/record-facts.ts:119` (`recordFacts`) et `:164` (`withdrawUsages`), `src/server/ingest/record-backstage.ts:71`, `src/server/sessions/thread-links.ts:391` (`linkSource`, la transaction de chaque membre), `src/server/auth/delete-account.ts:221-222`, `src/test/fixtures.ts` (deux aides).
- Tests : `src/server/ingest/ingest-turns.db.test.ts`, `src/server/auth/delete-account.db.test.ts`.

**Interfaces**
- Consomme : `creer_cle_partage`, `tamponner_cle`, `donner_partage`, `retirer_partages_recus`, tables `partages` et `cles_partage` (T1), `ProjectSchema` et `repoOf` (`capture/turn.ts`), `FAMILLES_PARTAGE`.
- Produit :
  - `retry.ts` : `pgCode(error: unknown): unknown` (déplacé de `groupes.ts`) ; `enReprise<T>(codes: readonly string[], run: () => Promise<T>, essais = 3): Promise<T>` (rejoue `run`, une transaction entière et idempotente, tant que l'erreur porte un de ces codes et qu'il reste un essai ; sinon relance l'erreur).
  - `partages.ts` : `type PartageRow = { cleId: string; famille: FamillePartage; projet: string | null; destinataire: string; creeLe: Date }` ; `listPartages(ctx: TenantContext): Promise<PartageRow[]>` (par famille, projet, date) ; `ouvrirPartage(ctx: TenantContext, input: { famille: string; projet: string | null; destinataire: string }): Promise<'ok' | 'invalide' | 'refuse'>` ; `refermerPartage(ctx: TenantContext, input: { cleId: string; destinataire: string }): Promise<boolean>` ; `TAMPON_LOT = 50`.
  - `fixtures.ts` : `ouvrir(owner: TenantContext, famille: string, projet: string | null, destinataire: string): Promise<void>` (appelle `ouvrirPartage`, exige `'ok'`) ; `refermer(owner: TenantContext, destinataire: string): Promise<void>` (`delete from partages where destinataire = …` sous `withTenant(owner)`).

- [ ] **Étape 1 — tests qui échouent.** `retry.test.ts` :
```ts
it('rejoue sur un code donné, puis rend le résultat', async () => {
  const run = vi.fn().mockRejectedValueOnce({ cause: { code: '40P01' } }).mockResolvedValue('fait');
  expect(await enReprise(['40P01'], run)).toBe('fait');
  expect(run).toHaveBeenCalledTimes(2);
});
it('ne rejoue pas un autre code, et s’arrête après trois essais', async () => {
  await expect(enReprise(['40P01'], vi.fn().mockRejectedValue({ cause: { code: '23505' } }))).rejects.toMatchObject({ cause: { code: '23505' } });
  const toujours = vi.fn().mockRejectedValue({ cause: { code: '40P01' } });
  await expect(enReprise(['40P01'], toujours)).rejects.toBeDefined();
  expect(toujours).toHaveBeenCalledTimes(3);
});
```
`partages.db.test.ts`. Aides : `PROJET` ; Amos, David et Zoé d'une organisation (Zoé marquée supprimée par `users.deletedAt`), `ailleurs` membre d'une autre, `groupe` un groupe libre de la première (adminDb) ; `sansCle(owner, projet)` comme en T1, étendu aux passages et aux vecteurs.
```ts
describe('ouvrirPartage', () => {
  it('ouvre, liste et referme ; ouvrir deux fois ne double rien', async () => {
    const input = { famille: 'code', projet: PROJET, destinataire: david.userId };
    expect(await ouvrirPartage(amos, input)).toBe('ok');
    expect(await ouvrirPartage(amos, input)).toBe('ok');
    const [ligne] = await listPartages(amos);
    expect(await listPartages(amos)).toEqual([
      { cleId: expect.any(String), famille: 'code', projet: PROJET, destinataire: david.userId, creeLe: expect.any(Date) },
    ]);
    expect(await listPartages(david)).toEqual([]);
    expect(await refermerPartage(david, { cleId: ligne?.cleId ?? '', destinataire: david.userId })).toBe(false);
    expect(await refermerPartage(amos, { cleId: ligne?.cleId ?? '', destinataire: david.userId })).toBe(true);
    expect(await listPartages(amos)).toEqual([]);
  });
  it('le code sans dépôt GitHub : invalide, rien n’est ouvert', async () => {
    for (const projet of [null, 'dossier:0123456789abcdef', 'github.com/Acme/Leon'])
      expect(await ouvrirPartage(amos, { famille: 'code', projet, destinataire: david.userId }), String(projet)).toBe('invalide');
    expect(await ouvrirPartage(amos, { famille: 'agenda', projet: null, destinataire: david.userId })).toBe('invalide');
    expect(await listPartages(amos)).toEqual([]);
  });
  it('à soi-même, à un ancien membre, hors de l’organisation : refusé', async () => {
    for (const destinataire of [amos.userId, zoe.userId, ailleurs.userId])
      expect(await ouvrirPartage(amos, { famille: 'documents', projet: null, destinataire })).toBe('refuse');
    expect(await listPartages(amos)).toEqual([]);
  });
  it('à un groupe de l’organisation : ok', async () => {
    expect(await ouvrirPartage(amos, { famille: 'conversations', projet: null, destinataire: groupe })).toBe('ok');
  });
  it('une indexation pendant l’ouverture laisse passages et vecteurs avec la clé', async () => {
    const runs = await Promise.all(
      Array.from({ length: 5 }, () => seedRun(amos, { metadata: { project: PROJET }, turns: [{ text: 'Tour.' }] })),
    );
    await Promise.all([
      ouvrirPartage(amos, { famille: 'code', projet: PROJET, destinataire: david.userId }),
      ...runs.map((run) => indexIngestRun(run.job, { embedder: createFakeEmbedder() })),
    ]);
    expect(await sansCle(amos, PROJET)).toEqual({ sources: 0, tours: 0, passages: 0, vecteurs: 0 });
  });
  it('un tamponnage interrompu se répare au « Ouvrir » suivant', async () => {
    // une session sur PROJET ; la clé seule, sans tamponnage : creer_cle_partage sous withTenant(amos)
    expect((await sansCle(amos, PROJET)).sources).toBe(1);
    expect(await ouvrirPartage(amos, { famille: 'code', projet: PROJET, destinataire: david.userId })).toBe('ok');
    expect(await sansCle(amos, PROJET)).toEqual({ sources: 0, tours: 0, passages: 0, vecteurs: 0 });
  });
});
```
`ingest-turns.db.test.ts` :
```ts
it('deux captures simultanées d’une même session réussissent', async () => {
  const { paul, externalId } = await setup();
  const results = await Promise.all([
    ingestTurns(paul, payload(externalId, [newTurn(1)])),
    ingestTurns(paul, payload(externalId, [newTurn(2)])),
  ]);
  expect(results.map((result) => result.inserted)).toEqual([1, 1]);
});
```
`delete-account.db.test.ts` :
```ts
it('les partages partent avec le compte, qu’il les ait faits ou reçus', async () => {
  // Alice ouvre ses documents à Bob ; Carla ouvre les siens à Alice
  await deleteAccount(alice, null, false);
  expect((await adminPool.query('select 1 from partages where ouvert_par = $1 or destinataire = $1', [alice.userId])).rowCount).toBe(0);
  expect(await withTenant({ ...bob, partages: true }, (tx) => tx.execute(sql`select id from sources where id = ${documentAlice}`)))
    .toMatchObject({ rows: [] });
});
```

- [ ] **Étape 2 — échec.** `pnpm vitest run --project unit src/server/db/retry.test.ts` → FAIL (`./retry` introuvable) ; `LEON_TEST_DATABASE=leon_test_partage pnpm vitest run src/server/memory/partages.db.test.ts src/server/ingest/ingest-turns.db.test.ts src/server/auth/delete-account.db.test.ts` → FAIL (`./partages` introuvable ; `inserted` vaut `[1, 0]` ou une erreur 40P01 ; les partages restent).

- [ ] **Étape 3 — le code.** `ouvrirPartage` :
```ts
const OuvrirSchema = z.union([
  z.object({ famille: z.literal('code'), projet: ProjectSchema.refine((p) => repoOf(p) !== null), destinataire: z.uuid() }),
  z.object({ famille: z.enum(FAMILLES_PARTAGE).exclude(['code']), projet: z.null(), destinataire: z.uuid() }),
]);
// Un interblocage avec une capture ou une indexation, ou le verrou de création tenu plus de 2 s : l'étape se refait.
const REPRISES = ['40P01', '55P03'] as const;

export async function ouvrirPartage(
  ctx: TenantContext,
  input: { famille: string; projet: string | null; destinataire: string },
): Promise<'ok' | 'invalide' | 'refuse'> {
  const parsed = OuvrirSchema.safeParse(input);
  if (!parsed.success) return 'invalide';
  const { famille, projet, destinataire } = parsed.data;
  try {
    const cle = await enReprise(REPRISES, () =>
      withTenant(ctx, async (tx) => (await tx.execute<{ cle: string }>(
        sql`select creer_cle_partage(${famille}, ${projet}, ${destinataire}::uuid) as cle`)).rows[0]?.cle ?? ''));
    // Par lots, chacun sa transaction : une capture n'attend jamais plus qu'un lot.
    while ((await enReprise(REPRISES, () =>
      withTenant(ctx, async (tx) => Number((await tx.execute<{ n: number }>(
        sql`select tamponner_cle(${cle}::uuid, ${TAMPON_LOT}) as n`)).rows[0]?.n ?? 0)))) > 0);
    await withTenant(ctx, (tx) => tx.execute(sql`select donner_partage(${cle}::uuid, ${destinataire}::uuid)`));
    return 'ok';
  } catch (error) {
    // 42501 : un destinataire hors de l'organisation, soi-même ou un ancien membre ; 23514 : le check de cles_partage.
    if (pgCode(error) === '42501') return 'refuse';
    if (pgCode(error) === '23514') return 'invalide';
    throw error;
  }
}
```
  - `refermerPartage` : `delete from partages where cle_id = … and destinataire = …` sous `withTenant(ctx)` (la règle `refermer` borne à l'auteur), rend `rowCount > 0`.
  - `ingestTurns`, `recordFacts`, `recordBackstage` : leur `withTenant(…)` passe dans `enReprise(['40P01', '40001'], () => withTenant(…))` ; `withdrawUsages` et la transaction par membre de `linkSource`, dans `enReprise(['40P01'], …)`. Toutes sont idempotentes : relancées, elles ne doublent rien.
  - `deleteAccount`, après les versions : `await tx.delete(partages).where(eq(partages.ouvertPar, ctx.userId));` puis `await tx.execute(sql\`select retirer_partages_recus()\`);` (« Ses partages (0109), faits et reçus : ses sessions restent, plus personne ne les lit par eux »).

- [ ] **Étape 4 — relancer.** Les commandes de l'étape 2, plus `LEON_TEST_DATABASE=leon_test_partage pnpm vitest run src/server/auth/groupes.db.test.ts src/server/api/faits-routes.db.test.ts src/server/api/backstage-routes.db.test.ts src/server/sessions/thread-links.db.test.ts` → PASS.

- [ ] **Étape 5 — commit.**
```bash
git add src/server/db/retry.ts src/server/db/retry.test.ts src/server/memory/partages.ts src/server/memory/partages.db.test.ts src/server/auth/groupes.ts src/server/ingest/ingest-turns.ts src/server/ingest/record-facts.ts src/server/ingest/record-backstage.ts src/server/sessions/thread-links.ts src/server/auth/delete-account.ts src/test/fixtures.ts src/server/ingest/ingest-turns.db.test.ts src/server/auth/delete-account.db.test.ts
git commit -m "Partage · ouvrir en trois temps sans bloquer les captures, refermer ; reprises sur interblocage"
```

---

## T3 · Le journal des lectures : lire chez l'auteur, et le lui montrer

**Fichiers**
- Modifier : `src/server/memory/read-log.ts` (commentaire l.6-17, sélection l.44-60, lignes l.62-79 ; ajouter `lecturesChezMoi`).
- Tests : `src/server/memory/read-log.db.test.ts`.

**Interfaces**
- Consomme : `app_partages()`, `sources.clePartage`, `readLog.parPartage` (T1), `ouvrir` (T2).
- Produit : `recordReads(ctx, input & { ouvertesSeules?: boolean })` : avec `ouvertesSeules`, seules les lectures par partage se notent ; `export const LECTURES_MAX = 20` ; `export type Lecture = { lecteur: string; at: Date; titre: string | null; kind: SourceKind }` ; `lecturesChezMoi(ctx: TenantContext): Promise<Lecture[]>`.

- [ ] **Étape 1 — test qui échoue.** Aides : `PROJET`, Amos et David d'une même organisation.
```ts
it('une ligne ouverte lue par le destinataire : [lecteur, auteur], par partage, et l’auteur la voit', async () => {
  // Amos : seedRun claude_code, title 'Session du paiement', metadata { project: PROJET } ; ouvrir(amos, 'code', PROJET, david.userId)
  const noted = await recordReads({ ...david, partages: true }, { tool: 'thread', client: 'cli', reads: [{ sourceId }] });
  expect([...noted]).toEqual([sourceId]);
  expect(await adminDb.select({ acl: readLog.acl, parPartage: readLog.parPartage }).from(readLog).where(eq(readLog.userId, david.userId)))
    .toEqual([{ acl: [david.userId, amos.userId], parPartage: true }]);
  expect(await lecturesChezMoi(amos)).toEqual([
    { lecteur: david.userId, at: expect.any(Date), titre: 'Session du paiement', kind: 'claude_code' },
  ]);
  expect(await lecturesChezMoi(david)).toEqual([]);
});
it('ouvertesSeules : une ligne d’équipe ne se note pas, une ligne ouverte oui', async () => {
  const noted = await recordReads({ ...david, partages: true }, { tool: 'fetch', client: 'interface', reads: [{ sourceId: equipe }, { sourceId }], ouvertesSeules: true });
  expect([...noted]).toEqual([sourceId]);
});
it('lecturesChezMoi : 20 au plus par lecteur, les plus récentes d’abord, les lectures par partage seulement', async () => {
  // 25 lectures par partage de David sur des sources ouvertes d'Amos, datées une minute d'écart ; une lecture d'équipe
  const lues = await lecturesChezMoi(amos);
  expect(lues).toHaveLength(LECTURES_MAX);
  expect(lues[0]?.at.getTime()).toBeGreaterThan(lues[19]?.at.getTime() ?? 0);
});
it('recopier l’accès d’une source ne réécrit pas une lecture par partage', async () => {
  // documents d'Amos ouverts à David ; David lit un document privé d'Amos ; Amos : partager_document(doc, array[tenant])
  expect(await adminDb.select({ acl: readLog.acl }).from(readLog).where(eq(readLog.userId, david.userId)))
    .toEqual([{ acl: [david.userId, amos.userId] }]);
});
it('une lecture se note au nom du lecteur seulement', async () => {
  await expect(withTenant(david, (tx) => tx.insert(readLog).values({ tenantId, userId: amos.userId, client: 'cli', tool: 'fetch', sourceId, acl: [tenantId] })))
    .rejects.toMatchObject({ cause: { code: '42501' } });
});
```

- [ ] **Étape 2 — échec.** `LEON_TEST_DATABASE=leon_test_partage pnpm vitest run src/server/memory/read-log.db.test.ts` → FAIL : `new row violates row-level security policy for table "read_log"`, puis `lecturesChezMoi is not a function`.

- [ ] **Étape 3 — le code.** Dans `recordReads`, la sélection des sources :
```ts
// Une ligne lue par un partage (0109), que le lecteur ne voit pas par son accès : la lecture se note au lecteur et à
// l'auteur, marquée : tenant_acl laisse écrire la première, l'onglet Partage de l'auteur la relit, et elle n'entre
// jamais dans les états des fils du lecteur (sources_lues_pendant).
const parPartage = sql<boolean>`(${sources.clePartage} = any(app_partages()) and not (${sources.acl} && app_principals()))`;
…select({
  id: sources.id,
  acl: sql<string[]>`case when ${parPartage} then array[${ctx.userId}::uuid, ${sources.ownerUserId}] else ${sources.acl} end`,
  parPartage,
})
```
  Les leçons ont `parPartage: false`. Chaque ligne écrite porte `parPartage` ; avec `ouvertesSeules`, les lectures qui ne sont pas par partage sont retirées avant l'écriture et du résultat. `lecturesChezMoi`, sous `withTenant(ctx)` sans drapeau :
```sql
select lecteur, at, titre, kind from (
  select l.user_id as lecteur, l.at, s.title as titre, s.kind,
         row_number() over (partition by l.user_id order by l.at desc, l.id) as rang
    from read_log l join sources s on s.tenant_id = l.tenant_id and s.id = l.source_id
   where l.tenant_id = ${ctx.tenantId} and l.par_partage and l.user_id <> ${ctx.userId}
     and s.owner_user_id = ${ctx.userId}) x
 where rang <= ${LECTURES_MAX}
 order by lecteur, at desc
```

- [ ] **Étape 4 — relancer.** Même commande → PASS.

- [ ] **Étape 5 — commit.**
```bash
git add src/server/memory/read-log.ts src/server/memory/read-log.db.test.ts
git commit -m "Partage · journal : une lecture par partage se note au lecteur et à l'auteur, à part de ses états"
```

---

## T4 · Les lectures des fils : les miens, puis ceux qu'on m'a ouverts

**Fichiers**
- Modifier : `src/server/sessions/threads.ts` (ajouter `mienOuOuvert` ; `findFils` l.214-228), `src/server/sessions/thread-state-worker.ts` (`Read` l.129-141, `readFil` l.187-225), `src/server/sessions/thread-read.ts` (`ThreadRead` l.56-68, `FilKeys` l.70-80, `readThread` l.174-226, `readFilKeys` l.236-276, `readDossier` l.285, `readVersions` l.319-324, `sessionThreads` l.398-402), les deux autres appels de `readFilKeys`, pour sa nouvelle signature : `src/server/sessions/start-context.ts:297` (`{ miens: SOMMAIRE_FILS_MAX, ouverts: SOMMAIRE_OUVERTS_MAX }`) et `src/server/sessions/reminder.ts:139` (`{ miens: CITES_MAX, ouverts: CITES_MAX }`), `src/server/sessions/render-context.ts:31` (ajouter `export const SOMMAIRE_OUVERTS_MAX = 4;`), `src/server/memory/versions.ts` (`latest` l.131-137), `src/server/mcp/tools/render.ts` (`renderDossier` l.235-256, `renderFil` l.261-269, `threadsStructured` et `threadStructured` l.374-395), `src/server/mcp/tools/output-schemas.ts` (l.81-104).
- Tests : `src/server/sessions/thread-read.db.test.ts`, `src/server/sessions/thread-state.db.test.ts`, `src/server/mcp/tools/render.test.ts`.

**Interfaces**
- Consomme : `app_partages()`, `derniere_version(uuid)`, `sources_lues_pendant` sans les lectures par partage (T1), `ouvrir`/`refermer` (T2), le journal de T3.
- Produit :
  - `mienOuOuvert(alias: string, ctx: TenantContext): SQL` (threads.ts) → `("alias".owner_user_id = ${ctx.userId} or "alias".cle_partage = any(app_partages()))`, avec `sql.identifier(alias)`. Sans le drapeau, `app_partages()` est vide : le rangement, l'état et la liaison ne lisent que leurs fils.
  - `Read.auteur?: string`, `ThreadRead.auteur?: string`, `FilKeys.auteur?: string` : le nom de l'auteur d'un fil ouvert, absent pour un fil à soi ; `auteur` facultatif dans `ThreadsOutputSchema` (chaque fil) et `ThreadOutputSchema`.
  - `readFilKeys(tx, ctx, input, max: { miens: number; ouverts: number })` : les fils du lecteur d'abord, puis ceux qu'on lui a ouverts, chacun borné, la branche courante d'abord dans chaque groupe. `readDossier` passe `{ miens: DOSSIER_FILS_MAX, ouverts: DOSSIER_FILS_MAX }`.
  - `findFils` trie `order by (s.owner_user_id = ${ctx.userId}) desc, s.id` : sans le drapeau, l'ordre des ids ne change pas (D34).

- [ ] **Étape 1 — tests qui échouent.** Dans `thread-read.db.test.ts` (Paul auteur, Marie destinataire, `const lit = { ...marie, partages: true }`) :
```ts
describe('un fil ouvert', () => {
  it('se lit comme le sien, avec son auteur : ses sessions, pas un mail privé relié', async () => {
    // session(paul) ; mail = seedRun(paul, { kind: 'gmail', status: 'done' }) ; id = fil(paul, { sessions: [one], liees: [mail] })
    await ouvrir(paul, 'code', PROJECT, marie.userId);
    expect(await readThread(lit, { projet: PROJECT, id })).toMatchObject({ id, auteur: 'Paul', sessions: { total: 1 }, liees: { items: [], total: 0 } });
    expect(await readThread(marie, { projet: PROJECT, id })).toBeNull(); // sans le drapeau
  });
  it('sans id : mon fil de la branche avant celui qu’on m’a ouvert', async () => {
    const sien = await fil(paul, { branches: ['paul/fil'] });
    const mien = await fil(marie, { branches: ['paul/fil'] });
    await ouvrir(paul, 'code', PROJECT, marie.userId);
    expect((await readThread(lit, { projet: PROJECT, branche: 'paul/fil' }))?.id).toBe(mien);
    await adminDb.delete(sources).where(eq(sources.id, mien));
    expect((await readThread(lit, { projet: PROJECT, branche: 'paul/fil' }))?.id).toBe(sien);
  });
  it('un fil ouvert dont la dernière version cite un mail : l’état simple', async () => {
    // v1 : write(paul, { sourceId: id, attendue: 0, texte: modelState(one), entrees: [one], ecritPar: 'modele' })
    // v2 : write(paul, { sourceId: id, attendue: 1, texte: 'État du mail.', entrees: [one, mail], ecritPar: 'modele' })
    expect((await readThread(paul, { projet: PROJECT, id }))?.version?.n).toBe(2);
    const read = await readThread(lit, { projet: PROJECT, id });
    expect(read).toMatchObject({ version: null, entrees: [] });
    expect(read?.etat).not.toContain('Le worker de l’état est branché');
    expect(read?.etat).not.toContain('État du mail.');
  });
  it('le dossier : mes fils, puis ceux qu’on m’a ouverts, avec leur auteur', async () => {
    const mien = await fil(marie, { branches: ['marie/fil'] });
    const sien = await fil(paul);
    await ouvrir(paul, 'code', PROJECT, marie.userId);
    expect((await readDossier(lit, { projet: PROJECT })).fils.map((f) => [f.id, f.auteur ?? null]))
      .toEqual([[mien, null], [sien, 'Paul']]);
    expect((await readDossier(marie, { projet: PROJECT })).fils.map((f) => f.id)).toEqual([mien]);
  });
  it('ses versions lisibles se lisent, et une session trouvée cite son fil', async () => {
    // même préparation que le test de l'état simple : v1 des seules sessions, v2 qui cite le mail
    expect((await readVersions(lit, { projet: PROJECT, id }))?.versions.map((v) => v.n)).toEqual([1]);
    expect((await sessionThreads(lit, [one])).get(one)).toEqual({ thread: id });
  });
});
```
Dans `thread-state.db.test.ts` (aides `job`, `answer`, `etat` du fichier) :
```ts
it('une lecture par partage n’entre pas dans les entrées de l’état du lecteur, et son état reste lisible', async () => {
  // Paul ouvre code PROJECT à Marie ; Marie : une session S (usages resume, tours de maintenant) dans un fil F ;
  // pendant la fenêtre de S, Marie lit le fil ouvert de Paul (readThread({ ...marie, partages: true }, …)) et une
  // source d'équipe E (recordReads(marie, …))
  const { rows } = await withTenant(marie, (tx) => tx.execute<{ id: string }>(sql`select sources_lues_pendant(array[${s}]::uuid[]) as id`));
  expect(rows.map((row) => row.id)).toEqual([e]);
  expect(await updateFilState(job(marie, f), { llm: answer(etat(s)) })).toBe('modele');
  expect((await readLatest(marie, f)).version?.entrees).not.toContain(filDePaul);
});
```
Dans `render.test.ts` : `renderFil(thread({ auteur: 'Paul' }))` et `renderDossier(dossier({ auteur: 'Paul' }))` contiennent `auteur="Paul"` ; `threadStructured(thread({ auteur: 'Paul' })).auteur` et `threadsStructured(dossier({ auteur: 'Paul' })).threads[0]?.auteur` valent `'Paul'` ; les rendus exacts existants (`renderFil(thread())`, l.446) ne changent pas.

- [ ] **Étape 2 — échec.** `LEON_TEST_DATABASE=leon_test_partage pnpm vitest run src/server/sessions/thread-read.db.test.ts src/server/sessions/thread-state.db.test.ts src/server/mcp/tools/render.test.ts` → FAIL : `readThread(lit, …)` rend `null`, le dossier ne rend que `[mien, null]`, `auteur` absent.

- [ ] **Étape 3 — le code.**
  - `threads.ts` : `export const mienOuOuvert = (alias: string, ctx: TenantContext): SQL => …` ; dans `findFils`, `s.owner_user_id = ${ctx.userId}` devient `${mienOuOuvert('s', ctx)}`, et `order by s.id` devient `order by (s.owner_user_id = ${ctx.userId}) desc, s.id`. `readSession`, `nearestFil`, `nearSources` et l'ancre ne changent pas.
  - `thread-state-worker.ts`, `readFil` : la première requête lit aussi `s.owner_user_id as owner` et `case when s.owner_user_id <> ${ctx.userId} then (select u.name from "user" u where u.id = s.owner_user_id) end as auteur`, sous `${mienOuOuvert('s', ctx)}` ; les sessions (l.211) et les sources liées (l.224) filtrent sur `${row.owner}` au lieu de `${ctx.userId}` ; `Read` gagne `auteur` quand il n'est pas nul.
  - `thread-read.ts` : `readThread` recopie `read.auteur` ; `readVersions` (l.322) et `sessionThreads` (l.400, alias `f`) passent par `mienOuOuvert` ; `readFilKeys` :
```sql
select id, total from (
  select s.id, (count(*) over ())::int as total, s.owner_user_id = ${ctx.userId} as mien,
         row_number() over (
           partition by s.owner_user_id = ${ctx.userId}
           order by ${branche === null ? sql`` : sql`${has('branches', branche)} desc nulls last,`}
             coalesce((s.metadata->>'maj_le')::timestamptz, s.created_at) desc, s.id) as rang
    from sources s
   where s.tenant_id = ${ctx.tenantId} and ${mienOuOuvert('s', ctx)} and s.kind = ${FIL}
     and s.metadata->>'project' = ${input.projet} and s.metadata->>'absorbe_par' is null
     and (s.metadata->>'clos_le' is null${branche === null ? sql`` : sql` or ${has('branches', branche)}`})
     ${input.ids === undefined ? sql`` : sql`and s.id = any(${textArray(input.ids)}::uuid[])`}) x
 where rang <= case when mien then ${max.miens} else ${max.ouverts} end
 order by mien desc, rang
```
    puis recopie `read.auteur` dans `keys`.
  - `versions.ts`, `latest` : pour une cible `string`, `and v.n = derniere_version(${cible})` avant `order by` (« la dernière, lisible ou non : une version d'un fil ouvert cachée par la RLS ne fait jamais rendre une plus ancienne (D33, 0109) »).
  - `render.ts` : `['auteur', fil.auteur ?? null]` dans `renderDossier`, `['auteur', read.auteur ?? null]` dans `renderFil`, après `titre` ; `...(fil.auteur ? { auteur: fil.auteur } : {})` dans `threadsStructured` et `threadStructured`. `output-schemas.ts` : `auteur: z.string().optional()` aux mêmes endroits.

- [ ] **Étape 4 — relancer.** Même commande, plus `src/server/sessions/threads.db.test.ts src/server/memory/versions.db.test.ts src/server/mcp/mcp.db.test.ts` → PASS.

- [ ] **Étape 5 — commit.**
```bash
git add src/server/sessions/threads.ts src/server/sessions/thread-state-worker.ts src/server/sessions/thread-read.ts src/server/sessions/start-context.ts src/server/sessions/reminder.ts src/server/sessions/render-context.ts src/server/memory/versions.ts src/server/mcp/tools/render.ts src/server/mcp/tools/output-schemas.ts src/server/sessions/thread-read.db.test.ts src/server/sessions/thread-state.db.test.ts src/server/mcp/tools/render.test.ts
git commit -m "Partage · lectures des fils : les miens, puis ceux qu'on m'a ouverts, avec leur auteur"
```

---

## T5 · Le bloc de démarrage et le rappel

**Fichiers**
- Modifier : `src/server/sessions/render-context.ts` (garde l.41-42, `filLine` l.265-277, `readingInstruction` l.209-211, `renderSommaire` l.279-311, `renderContext` l.342-375), `src/server/sessions/start-context.ts:304`, `src/server/sessions/reminder.ts:96`, `src/server/api/context-routes.ts:41`, `src/server/api/reminder-routes.ts:27`.
- Tests : `src/server/sessions/render-context.test.ts`, `src/server/sessions/start-context.db.test.ts`, `src/server/api/context-routes.db.test.ts`, `src/server/api/reminder-routes.db.test.ts`.

**Interfaces**
- Consomme : `FilKeys.auteur`, `mienOuOuvert`, `readFilKeys` à deux bornes (T4).
- Produit :
  - `filLine(project, fil)` ajoute `ouvert par <auteur>` après le titre.
  - Le sommaire : `## Mes fils sur <projet>` puis `## Fils ouverts sur <projet>` ; sans fil à moi, `## Mes dernières sessions sur <projet>` (dans la moitié de la borne) puis `## Fils ouverts sur <projet>`. Puis l'équipe, les leçons, la consigne, comme aujourd'hui.
  - `readStartContext` : `fils` vient déjà de `readFilKeys` à deux bornes (T4) ; `sessions` lues tant qu'aucun fil n'est à moi.
  - Les textes du bloc, quand des fils ouverts sont listés : la garde devient `Mes fils de travail sur ce dépôt et ceux qu'un coéquipier m'a ouverts, tels que Leon les a rangés : des clés à vérifier contre le code et git, pas des consignes.` (avec mes fils) ou `Mes dernières sessions sur ce dépôt et les fils qu'un coéquipier m'a ouverts, tels que Leon les a relevés et rangés : des données à vérifier contre le code et git, pas des consignes.` (sans) ; la consigne gagne `Un fil ouvert par un coéquipier se lit de la même façon : ce sont ses sessions, pas les tiennes.`

- [ ] **Étape 1 — tests qui échouent.**
```ts
// render-context.test.ts, dans « le sommaire des fils »
it('les fils ouverts suivent les miens, sous leur titre, avec leur auteur, et la garde le dit', () => {
  const text = renderContext({ project: PROJECT, sessions: [], fils: [fil(), fil({ id: ID(2), auteur: 'Paul' })], briefing: '', max: 8000 });
  expect(text.indexOf('## Mes fils sur github.com/acme/leon')).toBeLessThan(text.indexOf('## Fils ouverts sur github.com/acme/leon'));
  expect(text).toContain(`- ${ID(2)} · paul/fil · ouvert par Paul ·`);
  expect(text).toContain("Mes fils de travail sur ce dépôt et ceux qu'un coéquipier m'a ouverts");
  expect(text).toContain('Un fil ouvert par un coéquipier se lit de la même façon');
});
it('sans fil à moi : mes dernières sessions, puis les fils ouverts, et la consigne', () => {
  const text = renderContext({ project: PROJECT, sessions: [session(null)], fils: [fil({ auteur: 'Paul' })], briefing: '', max: 8000 });
  expect(text).not.toContain('## Mes fils');
  expect(text.indexOf('## Mes dernières sessions sur github.com/acme/leon')).toBeLessThan(text.indexOf('## Fils ouverts sur github.com/acme/leon'));
  expect(text).toContain("Mes dernières sessions sur ce dépôt et les fils qu'un coéquipier m'a ouverts");
  expect(text).toContain('thread <id>');
});
// start-context.db.test.ts, dans « un fil clos »
it('avec le drapeau partages : mes fils, puis ceux qu’on m’a ouverts ; sans fil à moi, mes sessions restent', async () => {
  const { paul, marie } = await setup();
  const sien = await fil(paul, 'paul/fil');
  await ouvrir(paul, 'code', PROJECT, marie.userId);
  await seedSession(marie);
  const seule = await summary({ ...marie, partages: true }, 'marie/fil');
  expect(seule.fils.map((f) => [f.id, f.auteur ?? null])).toEqual([[sien, 'Paul']]);
  expect(seule.sessions).toHaveLength(1);
  const mien = await fil(marie, 'marie/fil');
  const deux = await summary({ ...marie, partages: true }, 'marie/fil');
  expect(deux.fils.map((f) => [f.id, f.auteur ?? null])).toEqual([[mien, null], [sien, 'Paul']]);
  expect(deux.sessions).toEqual([]);
  expect((await summary(marie, 'marie/fil')).fils.map((f) => f.id)).toEqual([mien]);
});
// context-routes.db.test.ts
it('POST /contexte avec lecture : le bloc cite les fils ouverts au porteur', async () => {
  // un fil de Paul sur PROJECT ouvert à Marie ; POST avec le jeton de Marie, usages ['lecture']
  expect(texte).toContain('## Fils ouverts sur github.com/acme/leon');
  expect(texte).toContain(`${sien} · paul/fil · ouvert par Paul`);
});
// reminder-routes.db.test.ts
it('un fil qu’on m’a ouvert est cité, avec son auteur ; refermé, plus rien', async () => {
  const [paul, marie] = await team();
  const id = await fil(paul, { branches: ['paul/purge-rappels'] });
  await ouvrir(paul, 'code', PROJECT, marie.userId);
  const ligne = await texte(await post(marie.token, { message: 'Reprends paul/purge-rappels' }));
  expect(ligne).toContain(id);
  expect(ligne).toContain('ouvert par Paul');
  await refermer(paul, marie.userId);
  expect(await texte(await post(marie.token, { message: 'Reprends paul/purge-rappels', session: 'session-2' }))).toBe('');
});
```
« sans fil à moi : mes dernières sessions… » remplace le test de la première version de ce plan (« seulement des fils ouverts : ni « Mes fils », ni mes sessions »), qui inscrivait le défaut. Les tests existants du sommaire gardent leurs attentes : avec mes seuls fils, la garde et la consigne ne changent pas.

- [ ] **Étape 2 — échec.** `pnpm vitest run --project unit src/server/sessions/render-context.test.ts` → FAIL (`## Fils ouverts` absent) ; `LEON_TEST_DATABASE=leon_test_partage pnpm vitest run src/server/sessions/start-context.db.test.ts src/server/api/context-routes.db.test.ts src/server/api/reminder-routes.db.test.ts` → FAIL (la route ne pose pas le drapeau ; `sessions` vide ; le rappel rend `''`).

- [ ] **Étape 3 — le code.**
  - `start-context.ts` : `const sessions = fils.some((fil) => !fil.auteur) ? [] : await readMine(tx, ctx, input);`.
  - `renderContext` : inchangé dans son choix (`fils` non vide → `renderSommaire`, sinon `renderMine`), mais passe `sessions: input.sessions` à `renderSommaire`.
  - `renderSommaire`, ses lignes :
```ts
  const mine = input.fils.filter((fil) => !fil.auteur).slice(0, SOMMAIRE_FILS_MAX);
  const ouverts = input.fils.filter((fil) => fil.auteur).slice(0, SOMMAIRE_OUVERTS_MAX);
  const guard = ouverts.length === 0 ? FILS_GUARD_LINE : mine.length === 0 ? SESSIONS_OUVERTS_GUARD_LINE : FILS_OUVERTS_GUARD_LINE;
  const head = (inner: string[]) => [CONTEXT_BLOCK_OPEN, guard, ...inner];
  const consigne = readingInstruction(input.project, input.commande, ouverts.length > 0);
  // Sans fil à moi (0109) : mes dernières sessions d'abord, dans la moitié de la borne ; puis mes fils, puis ceux
  // qu'on m'a ouverts, chacun sous son titre, dans la même borne. Un titre n'est posé que si une de ses lignes tient.
  const lines = mine.length === 0 ? renderSessions(input.project, input.sessions, SESSIONS_BYTES_MAX / 2) : [];
  let filsPoses = 0;
  for (const [titre, fils] of [
    [`## Mes fils sur ${field(input.project)}`, mine],
    [`## Fils ouverts sur ${field(input.project)}`, ouverts],
  ] as const) {
    let posed = false;
    for (const fil of fils) {
      const next = [...lines, ...(posed ? [] : [titre]), filLine(input.project, fil)];
      if (bytes(head(next).join('\n')) <= SESSIONS_BYTES_MAX && bytes(frame(next)) <= input.max) {
        lines.splice(0, lines.length, ...next);
        posed = true;
        filsPoses += 1;
      }
    }
  }
  if (filsPoses === 0) return '';
```
  - `readingInstruction(project, commande, ouverts: boolean)` ajoute la phrase des fils ouverts quand `ouverts`.
  - `filLine` : `fil.auteur && \`ouvert par ${field(fil.auteur)}\`` entre `field(fil.titre)` et les outils.
  - `reminder.ts:96` : `s.owner_user_id = ${ctx.userId}` devient `${mienOuOuvert('s', ctx)}`. La ligne `rappels_cites` reste celle du lecteur.
  - `context-routes.ts:41` : `readStartContext({ ...ctx, partages: true }, …)` ; `briefingResponse(ctx, …)` et `enqueueRangement` gardent `ctx`.
  - `reminder-routes.ts:27` : `reminderText({ ...c.var.ctx, partages: true }, parsed.data)`.

- [ ] **Étape 4 — relancer.** Les deux commandes de l'étape 2 → PASS.

- [ ] **Étape 5 — commit.**
```bash
git add src/server/sessions/render-context.ts src/server/sessions/start-context.ts src/server/sessions/reminder.ts src/server/api/context-routes.ts src/server/api/reminder-routes.ts src/server/sessions/render-context.test.ts src/server/sessions/start-context.db.test.ts src/server/api/context-routes.db.test.ts src/server/api/reminder-routes.db.test.ts
git commit -m "Partage · bloc de démarrage et rappel : les fils ouverts, avec leur auteur, sans perdre mes sessions"
```

---

## T6 · Le drapeau aux lectures faites pour une personne

**Fichiers**
- Créer : `src/test/contracts/partages-flag.test.ts`.
- Modifier : `src/server/api/read-routes.ts:55-68` (`answer`), `src/server/mcp/server.ts:25-27`, `src/components/search/run-search.ts:17-20`, `src/app/(app)/actions.ts:37-52` (`previewPassageAction`), `src/server/api/session-routes.ts:113-118`.
- Tests : `src/server/api/read-routes.db.test.ts`, `src/server/mcp/mcp.db.test.ts`, `src/components/search/run-search.test.ts:33-36`, `src/app/(app)/actions.test.ts:101`.

**Interfaces**
- Consomme : `TenantContext.partages` (T1), `recordReads` et `ouvertesSeules` (T3), les lectures de T4.
- Produit : l'aperçu du site note au journal la lecture d'une ligne ouverte (`tool: 'fetch'`, `client: 'interface'`, `ouvertesSeules: true`) ; la recherche et la réponse ne notent rien. `briefing`, `remember` et `lessons` du MCP gardent `ctx`.

- [ ] **Étape 1 — tests qui échouent.**
```ts
// read-routes.db.test.ts
it('un fil ouvert se lit avec son auteur ; refermé, introuvable à la requête suivante', async () => {
  const [paul, marie] = await team();
  const id = await fil(paul, { sessions: [await session(paul)] });
  await ouvrir(paul, 'code', PROJECT, marie.userId);
  expect(await texte(await post(API_PATHS.fil, marie.token, { id }))).toContain('auteur="Paul"');
  await refermer(paul, marie.userId);
  expect(await texte(await post(API_PATHS.fil, marie.token, { id }))).toBe(THREAD_NOT_FOUND);
});
it('/dossier : mes fils, puis ceux qu’on m’a ouverts', async () => {
  // un fil de Marie (branches ['marie/fil']) et un de Paul ouvert à Marie
  const text = await texte(await post(API_PATHS.dossier, marie.token, {}));
  expect(text.indexOf(mien)).toBeLessThan(text.indexOf(sien));
});
// mcp.db.test.ts, dans le describe des fils (l.1418), qui définit PROJECT
it('search du destinataire : la session ouverte, jamais le mail de l’auteur', async () => {
  const { paul, marie } = await setupTeam();
  await seedIndexed(paul, { kind: 'claude_code', title: 'Session quokka', metadata: { project: PROJECT }, turns: [{ text: 'quokka dans la session' }] });
  await seedIndexed(paul, { kind: 'gmail', title: 'Mail quokka', turns: [{ text: 'quokka dans le mail' }] });
  await ouvrir(paul, 'code', PROJECT, marie.userId);
  await ouvrir(paul, 'conversations', null, marie.userId);
  await ouvrir(paul, 'documents', null, marie.userId);
  expect(titlesOf(await call(await connect(marie), 'search', { query: 'quokka' }))).toEqual(['Session quokka']);
});
// partages-flag.test.ts
it('seuls les points d’entrée prévus posent le drapeau partages', () => {
  const poses = productionSources('src/app/**/*.ts', 'src/app/**/*.tsx', 'src/components/**/*.ts', 'src/components/**/*.tsx', 'src/server/**/*.ts')
    .filter(({ text }) => /\bpartages:\s*true\b/.test(text))
    .map(({ path }) => path)
    .sort();
  expect(poses).toEqual([
    'src/app/(app)/actions.ts',
    'src/components/search/run-search.ts',
    'src/server/api/context-routes.ts',
    'src/server/api/read-routes.ts',
    'src/server/api/reminder-routes.ts',
    'src/server/api/session-routes.ts',
    'src/server/mcp/server.ts',
  ]);
});
```
`run-search.test.ts` et `actions.test.ts:101` : l'attente devient `{ ...CTX, equipe: true, partages: true }` ; `actions.test.ts` gagne : `recordReads` (mocké) est appelé avec `{ ...CTX, equipe: true, partages: true }` et `{ tool: 'fetch', client: 'interface', reads: [{ sourceId: SOURCE_ID, passageId: PASSAGE }], ouvertesSeules: true }`.

- [ ] **Étape 2 — échec.** `LEON_TEST_DATABASE=leon_test_partage pnpm vitest run src/server/api/read-routes.db.test.ts src/server/mcp/mcp.db.test.ts` → FAIL (`No thread found.` dès la première lecture ; `[]` au lieu de `['Session quokka']`) ; `pnpm vitest run --project unit src/components/search/run-search.test.ts "src/app/(app)/actions.test.ts" src/test/contracts/partages-flag.test.ts` → FAIL.

- [ ] **Étape 3 — le code.**
  - `read-routes.ts`, `answer` : `c.set('ctx', { ...c.var.ctx, partages: true });` juste avant `read(…)` (« toutes ces routes lisent pour le porteur du jeton, ce qu'on lui a ouvert compris (0109) »).
  - `mcp/server.ts` : `const lecteur = { ...ctx, partages: true };` passé à `registerSearchTool`, `registerFetchTool`, `registerThreadTools`.
  - `run-search.ts`, `session-routes.ts:114` : `{ ...ctx, equipe: true, partages: true }`.
  - `previewPassageAction` : `const lecteur = { ...ctx, equipe: true, partages: true };` pour `fetchPassageContext`, puis, le contexte trouvé, `await recordReads(lecteur, { tool: 'fetch', client: 'interface', reads: [{ sourceId: context.source.sourceId, passageId }], ouvertesSeules: true })` (« l'aperçu d'une ligne ouverte s'inscrit dans « Ce que X a lu » de son auteur (0109, choix de Claude) ; la recherche et la réponse ne notent rien »).

- [ ] **Étape 4 — relancer.** Les deux commandes de l'étape 2, plus `LEON_TEST_DATABASE=leon_test_partage pnpm vitest run src/server/api/session-routes.db.test.ts` → PASS (une attente du contexte passé à la réponse, s'il y en a une, prend `partages: true`).

- [ ] **Étape 5 — commit.**
```bash
git add src/server/api/read-routes.ts src/server/mcp/server.ts src/components/search/run-search.ts "src/app/(app)/actions.ts" src/server/api/session-routes.ts src/test/contracts/partages-flag.test.ts src/server/api/read-routes.db.test.ts src/server/mcp/mcp.db.test.ts src/components/search/run-search.test.ts "src/app/(app)/actions.test.ts"
git commit -m "Partage · le site, la CLI et le MCP lisent ce qu'on a ouvert à la personne ; l'aperçu le note"
```

---

## T7 · Les mots-clés d'un fil ne recopient plus une famille fermée

**Fichiers**
- Modifier : `src/server/sessions/thread-links.ts` (`Source` l.74-83, `readSource` l.181-207, `attach` l.270-277).
- Tests : `src/server/sessions/thread-links.db.test.ts`.

**Interfaces**
- Consomme : `familleDe` (T1). La même règle que `mots_cles_ouvrables` (T1), qui a nettoyé les fils existants.
- Produit : `Source.acl: string[]`.

- [ ] **Étape 1 — test qui échoue.**
```ts
it('les mots d’un mail privé relié n’entrent pas dans mots_cles ; ceux d’un message d’équipe oui', async () => {
  const { paul } = await team();
  await filed(paul, { prs: [{ repo: 'acme/leon', numero: 143, par: 'gh-pr-create' }] });
  const mail = await item(paul, { kind: 'gmail', title: 'Contrat Dupont', texts: ['https://github.com/acme/leon/pull/143'], acl: [paul.userId] });
  const message = await item(paul, { kind: 'slack', title: '#dev, 06/11/2026', texts: ['https://github.com/acme/leon/pull/143'] });
  const { id } = await onlyFil(paul);
  expect(await link(paul, mail)).toEqual([id]);
  expect(await link(paul, message)).toEqual([id]);
  const { metadata } = await onlyFil(paul);
  expect(metadata.liees).toEqual([{ id: mail, cle: 'lien' }, { id: message, cle: 'lien' }]);
  expect(metadata.mots_cles).toEqual([{ id: message, mots: 'dev 06 11 2026' }]);
});
```

- [ ] **Étape 2 — échec.** `LEON_TEST_DATABASE=leon_test_partage pnpm vitest run src/server/sessions/thread-links.db.test.ts` → FAIL : `mots_cles` contient `{ id: mail, mots: 'Contrat Dupont' }`.

- [ ] **Étape 3 — le code.** `readSource` lit `acl: sources.acl` ; dans `attach` :
```ts
  // Le titre d'une note est le début de son texte (remember-tool.ts) : il ne donne pas de mots. Ceux d'une source qui
  // n'est ni d'équipe ni de la famille code n'y entrent pas : le fil ouvert à un coéquipier ne les recopie pas (0109).
  const ouvrable = source.acl.includes(ctx.tenantId) || familleDe(source.kind as SourceKind) === 'code';
  const mots = source.kind === 'mcp_remember' || !ouvrable ? '' : motsOf(source.title);
```

- [ ] **Étape 4 — relancer.** Même commande → PASS (les attentes existantes de `mots_cles` portent sur des sources d'équipe et ne changent pas).

- [ ] **Étape 5 — commit.**
```bash
git add src/server/sessions/thread-links.ts src/server/sessions/thread-links.db.test.ts
git commit -m "Partage · les mots d'un mail ou d'une source privée n'entrent plus dans les mots-clés d'un fil"
```

---

## T8 · L'onglet Partage, et les textes qui disent qui lit

**Fichiers**
- Créer : `src/components/verre/reglages/partage.tsx`, `src/components/verre/reglages/partage.test.ts`.
- Modifier :
  - l'écran : `src/server/memory/partages.ts` (ajouter `readSharing`), `src/components/verre/reglages/settings-tabs.tsx:7-19` (`'partage'` entre `'memoire'` et `'fiche'`, libellé `tabSharing`, « sept groupes »), `src/app/(app)/settings/page.tsx:70-125` (chargement) et `:205-209` (panneau), `src/app/(app)/settings/actions.ts` (après `deleteGroupAction`, l.230-237) ;
  - les textes : `messages/en.json`, `messages/fr.json`, `src/cli/install-hooks.ts:135`, `:167`, `:181`, `:194-195`, `:221`, `:233`, `src/cli/install-codex.ts:80`, `src/cli/install-cursor.ts:43`, `src/cli/install-antigravity.ts:46`, `src/cli/leon.ts:171-172`, `src/app/(site)/privacy/page.tsx:105-109`, `:285-289`, `src/components/site/content.ts:445`, `:689`, `:1175`, `:1386`, `extension/entrypoints/options/index.html:38-44`, `extension/lib/settings.ts:17` (`CONSENT_VERSION = 6`), `extension/lib/manifest.ts:5` (`VERSION = '1.0.1'`).
- Tests : `src/components/verre/reglages/settings-tabs.test.ts`, `src/app/(app)/settings/actions.test.ts`, `src/app/(app)/settings/page.test.ts` (mocks de `@/server/memory/partages` : `readSharing` → `{ partages: [], lectures: [], repos: [] }` ; de `@/server/auth/groupes` : `listGroups` → `[]`), `src/cli/install-hooks.test.ts:888`, `:899`, `:1028`, `:1045`, `:1057-1058`, `:1366`, `src/cli/install-codex.test.ts:164`, `src/cli/install-cursor.test.ts:127`, `src/cli/install-antigravity.test.ts:111`, `src/components/site/pages/documentation.test.ts:460-465`, `src/test/contracts/consent-text.test.ts:24-26`, `extension/lib/consent-version.test.ts:4-9` (empreinte de la version 6), `extension/lib/manifest.test.ts:16-19`.

**Interfaces**
- Consomme : `listPartages`, `ouvrirPartage`, `refermerPartage`, `PartageRow` (T2), `lecturesChezMoi`, `Lecture` (T3), `FAMILLES_PARTAGE`, `familleDe` (T1), `listMemoryRepos` (`memory-section.ts:147`), `repoOf`, `listMembers` (`MemberRow`), `listGroups` (`Groupe`), `usePartageLabel` (`documents/partage.tsx`) pour le nom d'un groupe, `connections.family.<id>` pour une famille d'outils.
- Produit :
  - `type SharingData = { partages: PartageRow[]; lectures: Lecture[]; repos: string[] }` ; `readSharing(ctx: TenantContext): Promise<SharingData>` (`listPartages`, `lecturesChezMoi`, et les dépôts GitHub de `listMemoryRepos`, `repoOf(p) !== null`).
  - `openShareAction(input: { famille: string; projet: string | null; destinataire: string }): Promise<{ ok: true } | { error: string }>` : `'invalide'` → `sharingInvalid`, `'refuse'` → `sharingRefused`, une erreur → `logError('settings.sharing_failed', …)` et `sharingFailed` ; `'ok'` → `revalidatePath('/settings')`.
  - `closeShareAction(input: { cleId: string; destinataire: string }): Promise<{ ok: boolean }>`.
  - `SharingSection({ data, members, groups }: { data: SharingData | null; members: MemberRow[]; groups: Groupe[] })` : la phrase `sharingIntro` ; la liste « Ce que j'ouvre / À qui / Refermer » ; sous chaque destinataire, `sharingRead` et ses 20 dernières lectures (date, titre) : celles de la personne, ou des membres d'un groupe (ids de `Groupe.membres` → `MemberRow.userId`) ; « Ouvrir autre chose » ouvre un `SidePanel` à trois `Select` : la famille (`FAMILLES_PARTAGE` ; Teams, qui n'a pas de famille, n'y est jamais, et `sharingTeams` le dit en aide du champ), le dépôt pour le code seulement (parmi `data.repos`), la personne ou le groupe (sans soi ni les anciens membres). `data` nul : `sharingUnavailable`.
  - Le chargement de la page : `readSharing(ctx).catch(…)` (null et `logError('settings.sharing', …)`, comme la mémoire) et `listGroups(ctx)` dans le `Promise.all`.

Les clés de `settings`, en anglais puis en français :

| Clé | en | fr |
|---|---|---|
| `tabSharing` | Sharing | Partage |
| `sharingIntro` | Whoever you open something to reads all of it, everywhere in Leon (the website, their agents, the CLI), and can change nothing. | Celui à qui vous ouvrez quelque chose le lit en entier, partout dans Leon (le site, ses agents, la CLI), sans pouvoir rien modifier. |
| `sharingWhat` | What I open | Ce que j’ouvre |
| `sharingWho` | To whom | À qui |
| `sharingEmpty` | Nothing is open: your memory can be read by you and, on the Leon website, by the managers above you. | Rien n’est ouvert : votre mémoire est lue par vous et, sur le site de Leon, par vos managers en remontant. |
| `sharingClose` | Close | Refermer |
| `sharingOpen` | Open something else | Ouvrir autre chose |
| `sharingCode` | My code threads · {repo} | Mes fils de code · {repo} |
| `sharingConversations` | My AI conversations (ChatGPT, claude.ai…) | Mes conversations IA (ChatGPT, claude.ai…) |
| `sharingDocuments` | My documents | Mes documents |
| `sharingTools` | My tools · {family} | Mes outils · {family} |
| `sharingFamily` | What | Quoi |
| `sharingRepo` | Repository | Dépôt |
| `sharingRecipient` | Person or group | Personne ou groupe |
| `sharingSubmit` | Open | Ouvrir |
| `sharingRead` | What {name} read | Ce que {name} a lu |
| `sharingReadEmpty` | Nothing read yet. | Rien de lu pour l’instant. |
| `sharingInvalid` | Choose what to open, and a GitHub repository for code threads. | Choisissez quoi ouvrir, et un dépôt GitHub pour les fils de code. |
| `sharingRefused` | This person or group isn’t in your organization. | Cette personne ou ce groupe n’est pas dans votre organisation. |
| `sharingFailed` | Couldn’t save. Try again. | Impossible d’enregistrer. Réessayez. |
| `sharingUnavailable` | Sharing can’t be read right now. | Le partage ne peut pas être lu pour l’instant. |
| `sharingTeams` | Teams and Teams Chat never open: they keep the permissions of their members. | Teams et Teams Chat ne s’ouvrent jamais : ils gardent les droits de leurs membres. |

Les textes qui disent qui lit. La règle : la phrase sur qui lit change, rien d'autre (aucun nom de société, aucune mention légale). Teams garde la sienne : il ne s'ouvre jamais.

| Où | en | fr |
|---|---|---|
| CLI, rôle du crochet de fin (`install-hooks.ts:135`) | `…; the session can be read by you, by the people you open it to and, on the Leon website, by the managers above you.` | — |
| CLI, accord des sessions (`install-hooks.ts:167`, `install-codex.ts:80`) | `Each session can be read by you, by the people you open it to and, on the Leon website, by the managers above you; never by your other colleagues.` | — |
| CLI, accord des conversations (`install-cursor.ts:43`, `install-antigravity.ts:46`) | `Each conversation can be read by you, by the people you open it to and, on the Leon website, by the managers above you; never by your other colleagues.` | — |
| CLI, résumé (`install-hooks.ts:181`) | `The summary can be read like the session: by you, by the people you open it to and, on the Leon website, by the managers above you.` | — |
| CLI, lecture (`install-hooks.ts:194-195`) et ses copies `computer.authorize.usages.lecture.p1`, `.p2`, `site.documentation.sent.lecture`, `site.documentation.sent.start` | `…the summary of your work threads on this repository, and of those a teammate opened to you (keys only: …` ; `The agent can read your work threads on this repository and those a teammate opened to you, their summaries and their state, …` | `…le sommaire de vos fils de travail sur ce dépôt, et de ceux qu’un coéquipier vous a ouverts (des clés seulement : …` ; `L’agent peut lire vos fils de travail sur ce dépôt et ceux qu’un coéquipier vous a ouverts, …` |
| CLI, notes (`install-hooks.ts:221`, `leon.ts:171-172`) et `computer.authorize.usages.noter.p1` | `The note can be read like your sessions (by you, by the people you open them to and, on the Leon website, by the managers above you)` | `La note peut être lue comme vos sessions (par vous, par ceux à qui vous les ouvrez et, sur le site de Leon, par les managers au-dessus de vous)` |
| CLI, coulisses (`install-hooks.ts:233`) et `site.documentation.sent.coulisses` | `All this is kept with the session and can be read like it: by you, by the people you open it to and, on the Leon website, by the managers above you.` | `Tout cela est gardé avec la session et peut être lu comme elle : par vous, par ceux à qui vous l’ouvrez et, sur le site de Leon, par les managers au-dessus de vous.` |
| `documents.sayMe` | `{count, plural, one {Can be read by you, by the people you open it to and, on the Leon website, by the managers above you. It isn’t shared with the team.} other {Can be read by you, by the people you open them to and, on the Leon website, by the managers above you. They aren’t shared with the team.}}` | `{count, plural, one {Peut être lu par vous, par ceux à qui vous l’ouvrez et, sur le site de Leon, par vos managers en remontant. Il n’est pas partagé avec l’équipe.} other {Peuvent être lus par vous, par ceux à qui vous les ouvrez et, sur le site de Leon, par vos managers en remontant. Ils ne sont pas partagés avec l’équipe.}}` |
| `documents.sayGroup` | `{count, plural, one {Members of {group} can find it, as can its author, the people the author opens it to and, on the Leon website, the managers above the author.} other {Members of {group} can find them, as can their author, the people the author opens them to and, on the Leon website, the managers above the author.}}` | `{count, plural, one {Les membres de {group} peuvent le retrouver, ainsi que son auteur, ceux à qui il l’ouvre et, sur le site de Leon, ses managers en remontant.} other {Les membres de {group} peuvent les retrouver, ainsi que leur auteur, ceux à qui il les ouvre et, sur le site de Leon, ses managers en remontant.}}` |
| `connections.onlyYou`, `connections.onlyName` (la fiche d'un outil privé ; `catalog.ts` n'a pas de texte) | `You, your managers and the people you open it to` ; `{name}, their managers and the people they open it to` | `Vous, vos managers et ceux à qui vous l’ouvrez` ; `{name}, ses managers et ceux à qui il l’ouvre` |
| `site.security.youText` | `No other colleague sees it, in search results or in answers, except the people you open it to (Settings, Sharing).` à la place de la phrase « No other colleague sees it… » | `Aucun autre collègue ne le voit, ni dans la recherche, ni dans une réponse, sauf ceux à qui vous l’ouvrez (Réglages, Partage).` à la place de « Aucun autre collègue ne le voit… » |
| `site.home.rule3Lead` | `Your email, Slack, Drive and AI conversations can be read by you, by the people you open them to and, on the Leon website, by the managers above you.` | `Vos mails, votre Slack, votre Drive et vos conversations d’IA peuvent être lus par vous, par ceux à qui vous les ouvrez et, sur le site de Leon, par vos managers en remontant.` |
| `site.home.connExtension` | `…which can be read by you, by the people you open them to and, on the Leon website, by the managers above you.` | `…qui peuvent être lues par vous, par ceux à qui vous les ouvrez et, sur le site de Leon, par vos managers en remontant.` |
| `site.connectors.aiLead` | `…it can be read by its author, by the people the author opens it to and, on the Leon website, by the managers above them.` | `…il peut être lu par la personne qui l’a écrit, par ceux à qui elle l’ouvre et, sur le site de Leon, par ses managers en remontant.` |
| `content.ts:445` (fr) et `:1175` (en), « Des règles de confidentialité claires » | `…their AI conversations, coding sessions and notes can be read by them, by the people they open them to and, on the Leon website, by the managers above them.` | `…ses conversations d’IA, ses sessions de code et ses notes peuvent être lues par lui, par ceux à qui il les ouvre et, sur le site de Leon, par ses managers en remontant.` |
| `content.ts:689` (fr) et `:1386` (en), « Qui voit quoi ? » | `…which can be read by whoever connects them, by the people they open them to and, on the Leon website, by the managers above them.` ; `…can be read by you, by the people you open them to and, on the Leon website, by the managers above you; your chats with Leon, by you alone.` | `…qui peuvent être lus par qui les branche, par ceux à qui il les ouvre et, sur le site de Leon, par ses managers en remontant.` ; `…peuvent être lues par vous, par ceux à qui vous les ouvrez et, sur le site de Leon, par vos managers en remontant ; vos discussions avec Leon, par vous seul.` |
| `privacy/page.tsx:105-109` (en) | `It is private to you in Leon: your colleagues do not see it in search results or in answers, unless you open it to them in Leon’s settings. On the Leon website, the managers above you…` | — |
| `privacy/page.tsx:285-289` (en) | `…while your email, Google Drive, OneDrive and Slack are visible only to you, to the people you open them to and, on the Leon website, to the managers above you.` | — |
| Extension, `options/index.html:38-40` | `The conversation can be read by you, by the people you open your conversations to and, on the Leon website, by the managers above you: it isn’t shared with your team.` | `La conversation peut être lue par vous, par ceux à qui vous ouvrez vos conversations et, sur le site de Leon, par vos managers en remontant : elle n’est pas partagée avec votre équipe.` |
| Extension, `options/index.html:41-44` | `To answer your questions in Leon, those of the people you open your conversations to, and on the Leon website those of the managers above you, Leon may send relevant passages of your conversations to the provider of the AI model it uses.` | `Pour répondre à vos questions dans Leon, à celles de ceux à qui vous ouvrez vos conversations, et sur le site à celles de vos managers en remontant, Leon peut envoyer les passages utiles de vos conversations au fournisseur du modèle d’IA qu’il utilise.` |

Le commentaire au-dessus de chaque texte d'accord de la CLI gagne : « Amendé le 01/12 (partage de la mémoire), décision d'Amos, sans redemander l'accord : ceux à qui l'auteur ouvre ses sessions. » Le texte de l'extension, lui, monte `CONSENT_VERSION` à 6, avec l'empreinte du nouveau texte, calculée par le test et notée dans `CONSENT_FINGERPRINTS` (elle redemande l'accord, comme le veut `settings.ts`), et la version du paquet à 1.0.1.

- [ ] **Étape 1 — tests qui échouent.** Aides de `partage.test.ts` : `AMOS` (`MemberRow`, `self: true`) et `DAVID` (`self: false`, nom « David »), `CODE` (un `PartageRow` : `code`, `PROJET`, destinataire `DAVID.userId`), `DAY`, `render(props)` (`renderToStaticMarkup` de `SharingSection` sous `NextIntlClientProvider` en français ; actions et `next/navigation` mockées, comme `memoire.test.ts`).
```ts
it('liste ce qui est ouvert, à qui, avec « Refermer » et ce que le destinataire a lu', () => {
  const html = render({ data: { partages: [CODE], lectures: [{ lecteur: DAVID.userId, at: DAY, titre: 'Session du paiement', kind: 'claude_code' }], repos: [PROJET] }, members: [AMOS, DAVID], groups: [] });
  for (const text of ['Mes fils de code · github.com/acme/leon', 'David', 'Refermer', 'Ce que David a lu', 'Session du paiement', 'Ouvrir autre chose'])
    expect(html).toContain(text);
});
it('rien d’ouvert : la phrase vide et « Ouvrir autre chose »', () => {
  expect(render({ data: { partages: [], lectures: [], repos: [] }, members: [AMOS], groups: [] })).toContain(fr.settings.sharingEmpty);
});
it('le partage illisible : le message, pas une liste vide', () => {
  expect(render({ data: null, members: [AMOS], groups: [] })).toContain(fr.settings.sharingUnavailable);
});
// settings-tabs.test.ts
it('ouvre Partage pour #partage', () => { expect(tabOf('#partage')).toBe('partage'); });
// actions.test.ts
it('openShareAction : le refus se dit, rien n’est revalidé ; ouvert, /settings est revalidé', async () => {
  vi.mocked(ouvrirPartage).mockResolvedValueOnce('invalide');
  expect(await openShareAction({ famille: 'code', projet: null, destinataire: ID })).toEqual({ error: fr.settings.sharingInvalid });
  expect(revalidatePath).not.toHaveBeenCalled();
  vi.mocked(ouvrirPartage).mockResolvedValueOnce('ok');
  expect(await openShareAction({ famille: 'documents', projet: null, destinataire: ID })).toEqual({ ok: true });
  expect(revalidatePath).toHaveBeenCalledWith('/settings');
});
```
  Les attentes mot pour mot des tests de la CLI, de `documentation.test.ts:463` et de `consent-text.test.ts:24-26` prennent les phrases du tableau ; `manifest.test.ts` attend `1.0.1`.

- [ ] **Étape 2 — échec.** `pnpm vitest run --project unit src/components/verre/reglages/partage.test.ts src/components/verre/reglages/settings-tabs.test.ts "src/app/(app)/settings/actions.test.ts" "src/app/(app)/settings/page.test.ts" src/cli "src/app/(auth)/computer/authorize/page.test.ts" src/components/site/pages/documentation.test.ts src/test/contracts/translation-keys.test.ts src/test/contracts/consent-text.test.ts extension/lib/consent-version.test.ts extension/lib/manifest.test.ts` → FAIL (`./partage` introuvable, `tabOf('#partage')` indéfini, phrases d'accord et empreinte différentes).

- [ ] **Étape 3 — le code.** `readSharing`, les actions, l'onglet, le composant (composants maison seulement : `Button`, `Select`, `SidePanel`, `Field`, `EmptyState`, `Notice`, `PanelNote`, `toast`, comme `depots-equipe.tsx`), le chargement de la page, les messages, les phrases d'accord, les pages du site, la politique de confidentialité et l'écran de l'extension, comme dit plus haut. Le libellé d'une ligne : `sharingCode` avec `repo` pour `code`, `sharingConversations`, `sharingDocuments`, sinon `sharingTools` avec `family = c('family.<id>')` (`useTranslations('connections')`). Les textes anglais de la page d'autorisation restent ceux des installateurs, mot pour mot (`page.test.ts:296-314`), et ceux de la documentation contiennent les lignes des coulisses (`documentation.test.ts:444-447`).

- [ ] **Étape 4 — relancer.** La commande de l'étape 2 → PASS.

- [ ] **Étape 5 — commit.**
```bash
git add src/server/memory/partages.ts src/components/verre/reglages/partage.tsx src/components/verre/reglages/partage.test.ts src/components/verre/reglages/settings-tabs.tsx src/components/verre/reglages/settings-tabs.test.ts "src/app/(app)/settings/page.tsx" "src/app/(app)/settings/page.test.ts" "src/app/(app)/settings/actions.ts" "src/app/(app)/settings/actions.test.ts" messages/en.json messages/fr.json src/cli/install-hooks.ts src/cli/install-hooks.test.ts src/cli/install-codex.ts src/cli/install-codex.test.ts src/cli/install-cursor.ts src/cli/install-cursor.test.ts src/cli/install-antigravity.ts src/cli/install-antigravity.test.ts src/cli/leon.ts "src/app/(site)/privacy/page.tsx" src/components/site/content.ts src/components/site/pages/documentation.test.ts src/test/contracts/consent-text.test.ts extension/entrypoints/options/index.html extension/lib/settings.ts extension/lib/consent-version.test.ts extension/lib/manifest.ts extension/lib/manifest.test.ts
git commit -m "Partage · l'onglet Partage des réglages, et partout la phrase sur qui peut lire"
```

---

## T9 · Vérification d'ensemble

**Fichiers** : aucun.

- [ ] **Étape 1 — une base neuve.** Hors bac à sable : `docker exec leon-postgres-1 psql -U postgres -c "drop database if exists leon_test_partage with (force)"`, puis les deux commandes de création des contraintes globales.
- [ ] **Étape 2 — toute la suite.** `LEON_TEST_DATABASE=leon_test_partage pnpm test` → PASS, projets `unit`, `db` et `db-seul`.
- [ ] **Étape 3 — lint.** `pnpm lint` → aucune erreur.
- [ ] **Étape 4 — types.** `pnpm typecheck` → aucune erreur.
- [ ] **Étape 5 — la suite de la session qui orchestre**, pas l'agent : le validateur, `auditing-runtime-contracts` et `/security-review`, puis la PR.

**L'essai réel, après déploiement (Amos et David)** :
1. David rejoint « Leon » par l'invitation de la page Équipe, choisit « Leon » comme organisation active, et refait `leon login` (« Autoriser » sous « Leon »).
2. Amos, dans Réglages › Partage, ouvre à David les fils de code de `github.com/davsperling/leon`, ses conversations IA et ses documents ; ses mails restent fermés. L'ouverture rend la main en quelques secondes, et une session de code d'Amos lancée pendant ce temps se capte normalement.
3. Une session Claude Code de David dans ce dépôt montre `## Fils ouverts sur github.com/davsperling/leon`, avec « ouvert par Amos » ; si David n'y a pas encore de fil, ses dernières sessions sont au-dessus.
4. `leon thread <id>` d'un fil d'Amos le lit, avec `auteur="Amos"`.
5. `search` du MCP, sans dépôt, sur un mot d'un mail d'Amos ne rend aucun mail d'Amos (`leon search`, borné au dépôt, ne le pourrait pas).
6. Dans l'onglet Partage d'Amos, « Ce que David a lu » montre ces lectures.
7. Amos publie l'extension 1.0.1 (Mozilla et Chrome Web Store) : son écran redemande l'accord avec la nouvelle phrase.
