import { createHash, randomUUID } from 'node:crypto';
import { and, asc, eq, inArray, type SQL, sql } from 'drizzle-orm';
import { type SessionFacts, SessionFactsSchema } from '@/capture/session-facts';
import { CAPTURE_KINDS, CODE_SESSION_KINDS, type SourceKind } from '@/capture/turn';
import { resolveTenantContext, type TenantContext } from '@/server/auth/tenant-context';
import { organizations, users } from '@/server/db/schema/auth';
import { sources } from '@/server/db/schema/memory';
import { type Tx, withTenant } from '@/server/db/with-tenant';
import type { Embedder } from '@/server/embeddings/embedder';
import { logError, safeErrorSummary } from '@/server/log';
import { lockTarget } from '@/server/memory/versions';
import { wakeQueueAfter } from '@/server/pipeline/queue';
import { epochToDate, LAST_TS_SQL, RESUME_LIKE, textArray } from '@/server/search/filters-sql';
import { DEFAULT_BRANCHES } from './start-context';
import {
  enqueueFilMaj,
  enqueueLiaison,
  getThreadsBoss,
  LINKED_KINDS,
  RANGEMENT_QUEUE,
  type ThreadJob,
  ThreadJobSchema,
} from './threads-queue';

// Le rangement des sessions en fils de travail (T40 et T41 ; D21, D22 et D34 du plan de la mémoire à disposition), sans
// modèle. Pour une session de code de l'auteur, sous ses droits (withTenant), en une transaction :
// - la session rejoint le fil de sa branche (hors main et master), sinon celui d'une de ses PR, ouvert s'il manque ;
// - sans branche ni PR, elle reste dans un fil qui l'a déjà (le premier par id, sans fusion), sinon rejoint le fil le
//   plus proche par le vecteur de son résumé (nearestFil), et n'en ouvre jamais. Sans résumé, sans l'usage `resume`,
//   sans vecteur ou sans fournisseur, elle reste hors fil ; l'écriture des vecteurs d'un résumé la remet à ranger
//   (embed-missing.ts) ;
// - les fils de l'auteur qui ont sa branche ou une de ses PR fusionnent dans le plus ancien. L'absorbé reste, marqué
//   `absorbe_par`, avec ses listes et ses versions (D21, tranché le 05/11) ; le rangement le saute. Une session passée
//   d'une branche à l'autre garde dans ses faits les PR de la première : une PR qu'elle a déjà rangée dans un autre de
//   ses fils, sans la branche courante, ne fait ni chercher ni fusionner, et n'entre pas dans le fil de la nouvelle ;
// - un fil qui change est mis en file `fil-maj` (T43) : le rangement n'écrit jamais l'état. Il est aussi mis à relier
//   (thread-links.ts, T42) : une PR ou un ticket relevé avant que le fil ait sa clé le rejoint alors.
// Seul le filtre de l'auteur et de CODE_SESSION_KINDS choisit la session : jamais celle d'un collègue, même partagée.
// Les journaux ne citent que des uuid, jamais une branche, un fichier ni une PR.
//
// Les verrous, toujours dans cet ordre : celui de l'auteur (consultatif, pour la transaction), l'organisation en FOR
// KEY SHARE, puis les fils par lockTarget (versions.ts). Le rangement prend les siens dans l'ordre des ids, la fusion
// comprise ; la liaison (thread-links.ts) non. Un fil de branche s'ouvre par la contrainte unique de `sources` (on
// conflict do nothing), puis se verrouille (D34). Le verrou de l'auteur sérialise ses rangements et ses liaisons : sans
// lui, deux sessions de branches neuves qui partagent une PR, rangées au même moment, ouvriraient chacune son fil sans
// voir l'autre, et une source reliée pendant une fusion le serait au fil absorbé. C'est aussi lui qui ordonne les
// verrous de plusieurs fils dans une transaction : un code qui en verrouille deux doit le prendre d'abord. Écrire une
// version (writeVersion) ne prend qu'un fil.

export const FIL = 'leon_fil' satisfies SourceKind;
const FICHIERS_MAX = 50;
export const TICKETS_MAX = 50;
// `mots_cles` (D21) : les mots des sources liées, 2 000 caractères au plus en tout.
const MOTS_CLES_MAX = 2000;
const RANGEMENT_CONCURRENCY = 2;
// La distance cosinus (0 : même sens, 1 : sans rapport) sous laquelle deux résumés sont du même travail, et l'écart
// qu'ils peuvent avoir au plus (D22).
// shortcut: une valeur prudente, deux fois plus stricte que celle de la recherche (MAX_VECTOR_DISTANCE, mesurée avec
// voyage-4 sur des passages, pas sur des résumés) ; le lot 11 (T38) la règle sur des cas réels.
const PROCHE_MAX_DISTANCE = 0.3;
export const PROCHE_JOURS = 30;
// Les sources qu'un fil fait relier par la proximité de ses résumés, au plus (nearSources).
const PROCHE_SOURCES_MAX = 20;
// Les listes du `metadata` d'un fil (D21) que le rangement écrit et qu'une fusion réunit. `liees`, `tickets` et
// `mots_cles` viennent de la liaison (thread-links.ts, T42).
export type Liste =
  | 'branches'
  | 'prs'
  | 'sessions'
  | 'fichiers'
  | 'liees'
  | 'tickets'
  | 'mots_cles'
  | 'absorbes';

export type FilingOutcome = 'range' | 'inchange' | 'hors-fil' | 'sans-objet';

export type Fil = { id: string; metadata: Record<string, unknown> };
type SessionRow = {
  kind: string;
  project: string | null;
  faits: unknown;
  last_epoch: string;
  resume: boolean;
};

// `leon:fil:<projet>:<clé>` (D21) : un condensé de la branche, jamais la branche, ou un uuid pour un fil sans branche.
const filKey = (project: string, branch: string | null) =>
  `leon:fil:${project}:${branch === null ? randomUUID() : createHash('sha256').update(branch).digest('hex').slice(0, 32)}`;

// La clé d'un élément de liste : un texte, l'id d'une session ou d'une source liée, ou une PR sans la casse.
export function keyOf(item: unknown): string {
  if (typeof item === 'string') return item;
  const { id, repo, numero } = (item ?? {}) as Record<string, unknown>;
  if (typeof id === 'string') return id;
  if (typeof repo === 'string') return `${repo}#${String(numero)}`.toLowerCase();
  return JSON.stringify(item);
}
// Des listes réunies sans doublon : un élément garde sa place et prend sa dernière valeur (Map garde l'ordre).
export function union(...lists: unknown[][]): unknown[] {
  const byKey = new Map<string, unknown>();
  for (const list of lists) for (const item of list) byKey.set(keyOf(item), item);
  return [...byKey.values()];
}
export const listOf = (fil: Fil, name: Liste): unknown[] => {
  const value = fil.metadata[name];
  return Array.isArray(value) ? value : [];
};
// Les mots des sources liées les plus récentes, dans MOTS_CLES_MAX caractères (D21).
export function boundMots(list: unknown[]): unknown[] {
  let room = MOTS_CLES_MAX;
  const kept: unknown[] = [];
  for (const entry of list.toReversed()) {
    const { mots } = (entry ?? {}) as { mots?: unknown };
    room -= typeof mots === 'string' ? mots.length : 0;
    if (room < 0) break;
    kept.unshift(entry);
  }
  return kept;
}

// Avant tout fil : le verrou de l'auteur, puis l'organisation en FOR KEY SHARE, comme lockTarget. Une suppression du
// compte est alors validée avant (l'auteur se lit supprimé, rien n'est rangé), ou attend la fin du rangement et
// emporte le fil (supprimer_fil).
export async function lockAuthor(tx: Tx, ctx: TenantContext): Promise<boolean> {
  await tx.execute(
    sql`select pg_advisory_xact_lock(hashtextextended(${`leon:fils:${ctx.tenantId}:${ctx.userId}`}, 0))`,
  );
  const [organization] = await tx
    .select({ id: organizations.id })
    .from(organizations)
    .where(eq(organizations.id, ctx.tenantId))
    .for('key share');
  if (!organization) return false;
  const [author] = await tx
    .select({ deletedAt: users.deletedAt })
    .from(users)
    .where(eq(users.id, ctx.userId));
  return author !== undefined && author.deletedAt === null;
}

// La session de l'auteur : le filtre `owner_user_id` en plus de la sécurité par ligne, et un kind de session de code.
// `resume` : l'usage du dernier envoi de faits, comme à la lecture de l'état (versions.ts) ; retiré, l'ancien résumé
// garde ses passages mais ne rattache plus, ni la session ni d'autres par elle (anchor).
async function readSession(
  tx: Tx,
  ctx: TenantContext,
  sessionId: string,
): Promise<(Omit<SessionRow, 'faits'> & { faits: SessionFacts }) | null> {
  const {
    rows: [row],
  } = await tx.execute<SessionRow>(sql`
    select s.kind, s.metadata->>'project' as project, s.metadata->'faits' as faits,
      extract(epoch from ${LAST_TS_SQL}) as last_epoch,
      coalesce(s.metadata->'usages' @> '["resume"]'::jsonb, false) as resume
    from sources s
    where s.tenant_id = ${ctx.tenantId} and s.id = ${sessionId} and s.owner_user_id = ${ctx.userId}
      and s.kind = any(${textArray(CODE_SESSION_KINDS)})`);
  const faits = SessionFactsSchema.safeParse(row?.faits);
  return row && faits.success ? { ...row, faits: faits.data } : null;
}

// Ouvre un fil de l'auteur : rend son id, ou null si sa clé existe déjà (la contrainte unique de `sources`).
async function createFil(
  tx: Tx,
  ctx: TenantContext,
  project: string,
  branch: string | null,
): Promise<string | null> {
  const [created] = await tx
    .insert(sources)
    .values({
      tenantId: ctx.tenantId,
      kind: FIL,
      externalId: filKey(project, branch),
      ownerUserId: ctx.userId,
      acl: [ctx.userId],
      metadata: { project, branches: branch === null ? [] : [branch] },
    })
    .onConflictDoNothing({
      target: [sources.tenantId, sources.ownerUserId, sources.kind, sources.externalId],
    })
    .returning({ id: sources.id });
  return created?.id ?? null;
}

// Écrit ces listes du fil, verrouillé, et `maj_le`, s'il change. Rien de changé (jsonb compare sans l'ordre des clés) :
// rien n'est écrit, et rend false.
export async function writeLists(
  tx: Tx,
  filId: string,
  lists: Partial<Record<Liste, unknown[]>>,
): Promise<boolean> {
  const patch = sql`${JSON.stringify(lists)}::jsonb`;
  const updated = await tx
    .update(sources)
    .set({ metadata: sql`${sources.metadata} || ${patch} || jsonb_build_object('maj_le', now())` })
    .where(
      and(
        eq(sources.id, filId),
        sql`${sources.metadata} || ${patch} is distinct from ${sources.metadata}`,
      ),
    )
    .returning({ id: sources.id });
  return updated.length > 0;
}

// Une clé d'un fil : cet élément dans une de ses listes.
export const has = (name: Liste, item: unknown) =>
  sql`s.metadata->${name}::text @> ${JSON.stringify([item])}::jsonb`;

// Une ligne du lecteur, ou d'un auteur qui la lui a ouverte (0108), sous cet alias. Sans le drapeau `partages` de
// withTenant (le rangement, la liaison, l'état), app_partages() est vide : seulement les siennes.
export const mienOuOuvert = (alias: string, ctx: TenantContext): SQL =>
  sql`(${sql.identifier(alias)}.owner_user_id = ${ctx.userId} or ${sql.identifier(alias)}.cle_partage = any(app_partages()))`;

// Les fils du lecteur sur ce projet (null : sur tous), hors absorbés, qui ont une de ces clés, dans l'ordre des ids
// (D34) ; avec le drapeau `partages`, ceux qu'on lui a ouverts ensuite, dans l'ordre des ids.
export async function findFils(
  tx: Tx,
  ctx: TenantContext,
  project: string | null,
  keys: SQL[],
): Promise<Fil[]> {
  const { rows } = await tx.execute<Fil>(sql`
    select s.id, s.metadata from sources s
    where s.tenant_id = ${ctx.tenantId} and ${mienOuOuvert('s', ctx)} and s.kind = ${FIL}
      ${project === null ? sql`` : sql`and s.metadata->>'project' = ${project}`}
      and s.metadata->>'absorbe_par' is null and (${sql.join(keys, sql` or `)})
    order by (s.owner_user_id = ${ctx.userId}) desc, s.id`);
  return rows;
}

// L'ancre de la proximité (D22), `s` et `t` : un passage du résumé d'une session de code de l'auteur qui garde l'usage
// `resume`, comme readSession.
const anchor = (ctx: TenantContext) => sql`s.owner_user_id = ${ctx.userId}
  and s.kind = any(${textArray(CODE_SESSION_KINDS)}) and t.external_id like ${RESUME_LIKE}
  and coalesce(s.metadata->'usages' @> '["resume"]'::jsonb, false)`;

// Le fil de l'auteur le plus proche d'une source (D22) : la plus petite distance entre un de ses passages (ceux de son
// résumé pour une session, `resumeOnly`) et un passage du résumé d'une autre de ses sessions du fil, datés à
// PROCHE_JOURS au plus l'un de l'autre, sous le seuil. Seul le dernier résumé d'une session a des passages
// (resume-worker.ts, index-run.ts). Sur ce projet, ou sur tous ceux de l'auteur (null : une source sans projet, T42).
// Rend null sans vecteur de ce modèle pour la source, ou sans fil assez proche.
export async function nearestFil(
  tx: Tx,
  ctx: TenantContext,
  sourceId: string,
  project: string | null,
  model: string,
  resumeOnly: boolean,
): Promise<string | null> {
  const {
    rows: [nearest],
  } = await tx.execute<{ id: string }>(sql`
    select f.id, min(v.embedding <=> m.embedding) as dist
    from sources f
    cross join lateral jsonb_array_elements(f.metadata->'sessions') e
    join sources s on s.tenant_id = f.tenant_id and s.id = (e->>'id')::uuid
    join passages p on p.tenant_id = s.tenant_id and p.source_id = s.id
    join turns t on t.tenant_id = p.tenant_id and t.id = p.turn_id
    join passage_vectors v on v.passage_id = p.id and v.model = ${model}
    join (
      select mp.ts, mv.embedding
      from passages mp
      join turns mt on mt.tenant_id = mp.tenant_id and mt.id = mp.turn_id
      join passage_vectors mv on mv.passage_id = mp.id and mv.model = ${model}
      where mp.tenant_id = ${ctx.tenantId} and mp.source_id = ${sourceId}
        ${resumeOnly ? sql`and mt.external_id like ${RESUME_LIKE}` : sql``}
    ) m on p.ts between m.ts - make_interval(days => ${PROCHE_JOURS})
      and m.ts + make_interval(days => ${PROCHE_JOURS})
    where f.tenant_id = ${ctx.tenantId} and f.owner_user_id = ${ctx.userId} and f.kind = ${FIL}
      ${project === null ? sql`` : sql`and f.metadata->>'project' = ${project}`}
      and f.metadata->>'absorbe_par' is null and s.id <> ${sourceId} and ${anchor(ctx)}
    group by f.id
    having min(v.embedding <=> m.embedding) < ${PROCHE_MAX_DISTANCE}
    order by dist, f.id
    limit 1`);
  return nearest?.id ?? null;
}

// Dans l'autre sens : les sources que la proximité peut relier (LINKED_KINDS), visibles de l'auteur (RLS), pas encore
// liées à ce fil, dont un passage est sous le seuil d'un passage du résumé d'une session du fil, à PROCHE_JOURS au
// plus, les plus proches d'abord. Une note ou une réunion relevée avant le premier résumé du fil le rejoint ainsi ; la
// liaison (linkOne) lui choisit ensuite son fil, le plus proche.
// shortcut: toutes les paires de passages des 30 jours sont comparées, sans l'index hnsw ; passer par l'index, comme
// searchPassages, quand une organisation aura des dizaines de milliers de passages par mois.
export async function nearSources(
  tx: Tx,
  ctx: TenantContext,
  filId: string,
  model: string,
): Promise<string[]> {
  const { rows } = await tx.execute<{ id: string }>(sql`
    select o.id
    from sources f
    cross join lateral jsonb_array_elements(f.metadata->'sessions') e
    join sources s on s.tenant_id = f.tenant_id and s.id = (e->>'id')::uuid
    join passages p on p.tenant_id = s.tenant_id and p.source_id = s.id
    join turns t on t.tenant_id = p.tenant_id and t.id = p.turn_id
    join passage_vectors v on v.passage_id = p.id and v.model = ${model}
    join passages op on op.tenant_id = p.tenant_id
      and op.ts between p.ts - make_interval(days => ${PROCHE_JOURS})
      and p.ts + make_interval(days => ${PROCHE_JOURS})
    join sources o on o.tenant_id = op.tenant_id and o.id = op.source_id
    join passage_vectors ov on ov.passage_id = op.id and ov.model = ${model}
    where f.tenant_id = ${ctx.tenantId} and f.id = ${filId} and ${anchor(ctx)}
      and o.kind = any(${textArray([...LINKED_KINDS])})
      -- Une capture d'un collègue n'est jamais reliée (readSource) : écartée avant la limite, pour ne pas en prendre la place.
      and (o.kind <> all(${textArray(CAPTURE_KINDS)}) or o.owner_user_id = ${ctx.userId})
      and not coalesce(f.metadata->'liees', '[]'::jsonb) @> jsonb_build_array(jsonb_build_object('id', o.id))
    group by o.id
    having min(v.embedding <=> ov.embedding) < ${PROCHE_MAX_DISTANCE}
    order by min(v.embedding <=> ov.embedding), o.id
    limit ${PROCHE_SOURCES_MAX}`);
  return rows.map((row) => row.id);
}

async function range(
  tx: Tx,
  ctx: TenantContext,
  sessionId: string,
  model: string | null,
): Promise<Exclude<FilingOutcome, 'range'> | { fil: string }> {
  if (!(await lockAuthor(tx, ctx))) return 'sans-objet';
  const session = await readSession(tx, ctx, sessionId);
  if (!session) return 'sans-objet';
  const { faits, project } = session;
  if (project === null) return 'hors-fil';
  const branch =
    faits.branche !== null && !DEFAULT_BRANCHES.has(faits.branche) ? faits.branche : null;
  // Les PR que la session a rangées dans un autre de ses fils, qui n'a pas sa branche : elle a changé de branche depuis.
  const elsewhere = new Set(
    (branch === null ? [] : await findFils(tx, ctx, project, [has('sessions', { id: sessionId })]))
      .filter((fil) => !listOf(fil, 'branches').includes(branch))
      .flatMap((fil) => listOf(fil, 'prs').map(keyOf)),
  );
  // Comme les clés des PR de GitHub : le dépôt sans la casse (start-context.ts). Rangées comme C1.
  const prs = faits.prs
    .map((pr) => ({ ...pr, repo: pr.repo.toLowerCase() }))
    .filter((pr) => !elsewhere.has(keyOf(pr)));

  let ids: string[];
  if (branch === null && prs.length === 0) {
    // Sans clé (T41) : un fil qui l'a déjà, sinon le plus proche, jamais un fil ouvert. Un seul : deux fils qui l'ont
    // (elle a changé de branche) ne partagent ni branche ni PR, et ne fusionnent pas (D22).
    ids = (await findFils(tx, ctx, project, [has('sessions', { id: sessionId })]))
      .slice(0, 1)
      .map((fil) => fil.id);
    if (ids.length === 0 && model !== null && session.resume) {
      const nearest = await nearestFil(tx, ctx, sessionId, project, model, true);
      if (nearest !== null) ids = [nearest];
    }
    if (ids.length === 0) return 'hors-fil';
  } else {
    // Le fil d'une branche existe dès qu'elle a été vue, même absorbé : sa clé ne s'ouvre qu'une fois, et le fil gardé
    // reprend ses branches.
    if (branch !== null) await createFil(tx, ctx, project, branch);
    ids = (
      await findFils(tx, ctx, project, [
        ...(branch === null ? [] : [has('branches', branch)]),
        ...prs.map((pr) => has('prs', { repo: pr.repo, numero: pr.numero })),
      ])
    ).map((fil) => fil.id);
    if (ids.length === 0) {
      const created = branch === null ? await createFil(tx, ctx, project, null) : null;
      if (created === null) throw new Error('fil de la branche introuvable');
      ids = [created];
    }
  }
  // Les fils d'un autre projet qui ont déjà cette session et une de ses clés : elle a changé de projet (importée d'un
  // worktree supprimé sous la clé de son dossier, puis réimportée sous celle du dépôt). Ils sont fondus dans le fil
  // gardé, qui reste du projet courant : sinon la session vivrait dans deux fils, dont un introuvable depuis le dépôt et
  // remis à jour pour rien. Sans branche ni PR, rien n'est fondu.
  const prKeys = new Set(prs.map(keyOf));
  const moved =
    branch === null && prs.length === 0
      ? []
      : (await findFils(tx, ctx, null, [has('sessions', { id: sessionId })]))
          .filter(
            (fil) =>
              fil.metadata.project !== project &&
              !ids.includes(fil.id) &&
              ((branch !== null && listOf(fil, 'branches').includes(branch)) ||
                listOf(fil, 'prs').some((pr) => prKeys.has(keyOf(pr)))),
          )
          .map((fil) => fil.id);
  // Dans l'ordre des ids, comme findFils : deux rangements qui se croisent prennent les verrous dans le même ordre.
  for (const id of [...ids, ...moved].sort()) {
    if (!(await lockTarget(tx, ctx, id))) throw new Error('fil introuvable');
  }
  // Relus sous le verrou : ce que T42 ou T43 y a écrit entre-temps n'est pas perdu. Le gardé est le plus ancien des
  // fils du projet courant, jamais un fil d'un autre projet.
  const rows = await tx
    .select({ id: sources.id, metadata: sources.metadata })
    .from(sources)
    .where(and(eq(sources.tenantId, ctx.tenantId), inArray(sources.id, [...ids, ...moved])))
    .orderBy(asc(sources.createdAt), asc(sources.id));
  const keeper = rows.find((row) => ids.includes(row.id));
  if (!keeper) throw new Error('fil introuvable');
  const others = rows.filter((row) => row !== keeper);

  const entry = {
    id: sessionId,
    kind: session.kind,
    date: epochToDate(session.last_epoch).toISOString(),
  };
  // Un fil clos (T61) se rouvre à toute session datée d'après sa clôture, par une écriture à part (writeLists ne sait que
  // fusionner) ; une vieille session réimportée ne rouvre rien.
  if (keeper.metadata.clos_le != null) {
    await tx
      .update(sources)
      .set({ metadata: sql`${sources.metadata} - 'clos_le'` })
      .where(
        and(
          eq(sources.id, keeper.id),
          sql`(${sources.metadata}->>'clos_le')::timestamptz < ${entry.date}::timestamptz`,
        ),
      );
  }
  const merged = (name: Liste) =>
    union(listOf(keeper, name), ...others.map((fil) => listOf(fil, name)));
  const knownPrs = new Set(merged('prs').map(keyOf));
  const lists: Record<Liste, unknown[]> = {
    branches: union(merged('branches'), branch === null ? [] : [branch]),
    // Une PR déjà dans le fil garde son entrée : `par` peut changer d'une session à l'autre.
    prs: union(
      merged('prs'),
      prs.filter((pr) => !knownPrs.has(keyOf(pr))),
    ),
    sessions: union(merged('sessions'), [entry]),
    fichiers: union(merged('fichiers'), faits.fichiers).slice(-FICHIERS_MAX),
    liees: merged('liees'),
    tickets: merged('tickets').slice(-TICKETS_MAX),
    mots_cles: boundMots(merged('mots_cles')),
    absorbes: union(
      merged('absorbes'),
      others.map((fil) => fil.id),
    ),
  };
  // Une fusion change toujours `absorbes`.
  if (!(await writeLists(tx, keeper.id, lists))) return 'inchange';
  for (const fil of others) {
    await tx
      .update(sources)
      .set({
        metadata: sql`${sources.metadata} || jsonb_build_object('absorbe_par', ${keeper.id}::text, 'maj_le', now())`,
      })
      .where(eq(sources.id, fil.id));
  }
  return { fil: keeper.id };
}

// Range la session du job. Idempotent : un envoi répété ne change rien, et rien ne part en file. Sans fournisseur de
// vecteurs, une session sans clé n'est jamais rattachée.
export async function fileSession(
  job: ThreadJob,
  deps: { embedder: Embedder | null },
): Promise<FilingOutcome> {
  const ctx = await resolveTenantContext(job.ownerUserId, job.tenantId);
  // Parti de l'organisation : plus personne sous les droits de qui ranger.
  if (!ctx) return 'sans-objet';
  const model = deps.embedder?.model ?? null;
  const result = await withTenant(ctx, (tx) => range(tx, ctx, job.sourceId, model));
  if (typeof result === 'string') return result;
  // Après la validation, pour que la mise à jour et la liaison lisent le fil rangé. Une file indisponible ne défait pas
  // le rangement : le prochain changement du fil le remet en file.
  const fil = { tenantId: ctx.tenantId, sourceId: result.fil, ownerUserId: ctx.userId };
  try {
    await enqueueFilMaj(fil);
  } catch (error) {
    logError('threads.fil_maj_enqueue', error, { tenantId: ctx.tenantId, sourceId: result.fil });
  }
  try {
    await enqueueLiaison(fil);
  } catch (error) {
    logError('threads.liaison_enqueue', error, { tenantId: ctx.tenantId, sourceId: result.fil });
  }
  return 'range';
}

// pg-boss relance ce qu'on lui renvoie : jamais l'erreur d'origine, dont le message peut citer une branche (une erreur
// de base cite ses paramètres) ; seulement son résumé (safeErrorSummary).
async function processThreadJob(data: unknown, deps: { embedder: Embedder | null }): Promise<void> {
  const job = ThreadJobSchema.parse(data);
  try {
    await fileSession(job, deps);
  } catch (error) {
    logError('threads.failed', error, { tenantId: job.tenantId, sourceId: job.sourceId });
    throw new Error(safeErrorSummary(error));
  }
}

const globalForWorker = globalThis as typeof globalThis & { leonThreadsWorker?: Promise<void> };

// Idempotent : le rechargement à chaud de Next réexécute `register()`.
export function startThreadsWorker(deps: { embedder: Embedder | null }): Promise<void> {
  globalForWorker.leonThreadsWorker ??= (async () => {
    const boss = await getThreadsBoss();
    await boss.work(
      RANGEMENT_QUEUE,
      { batchSize: 1, localConcurrency: RANGEMENT_CONCURRENCY },
      wakeQueueAfter(boss, RANGEMENT_QUEUE, async ([job]) => processThreadJob(job?.data, deps)),
    );
  })().catch((error) => {
    globalForWorker.leonThreadsWorker = undefined; // un démarrage raté doit pouvoir être retenté
    throw error;
  });
  return globalForWorker.leonThreadsWorker;
}
