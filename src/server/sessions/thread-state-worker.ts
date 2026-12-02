import { sql } from 'drizzle-orm';
import { type SessionFacts, SessionFactsSchema } from '@/capture/session-facts';
import {
  CAPTURE_KINDS,
  CODE_SESSION_KINDS,
  type CodeSessionKind,
  type SourceKind,
  type TurnRole,
} from '@/capture/turn';
import { resolveTenantContext, type TenantContext } from '@/server/auth/tenant-context';
import { enReprise } from '@/server/db/retry';
import { type Tx, withTenant } from '@/server/db/with-tenant';
import { env } from '@/server/env';
import { type Llm, LlmError } from '@/server/llm/llm';
import { modelForStep } from '@/server/llm/models';
import { logError, safeErrorSummary } from '@/server/log';
import { oneLine } from '@/server/memory/labels';
import { lockTarget, readLatest, writeVersion } from '@/server/memory/versions';
import { wakeQueueAfter } from '@/server/pipeline/queue';
import {
  epochToDate,
  LAST_TS_SQL,
  RESUME_EXTERNAL_PREFIX,
  RESUME_LIKE,
  textArray,
} from '@/server/search/filters-sql';
import type { CondenseTurn } from './condense';
import { linkPrs } from './start-context';
import {
  buildFilPrompt,
  condenseFil,
  deterministicState,
  type FilCondense,
  type FilSession,
  type FilSource,
  filterFilState,
} from './thread-state';
import { FIL, type Fil, keyOf, listOf, mienOuOuvert } from './threads';
import {
  FIL_MAJ_QUEUE,
  getThreadsBoss,
  LINKED_KINDS,
  type ThreadJob,
  ThreadJobSchema,
} from './threads-queue';

// Le worker de la file `fil-maj` (T43 ; D23, D33 à D36 du plan de la mémoire à disposition) : l'état d'un fil de
// l'auteur, refait quand le rangement, la liaison ou un résumé le change, sous les droits de l'auteur (withTenant), le
// filtre `owner_user_id` en plus de la sécurité par ligne. Il s'écrit en versions (versions.ts), jamais en tour : ni
// passage, ni vecteur, ni indexation. Les journaux ne citent que des uuid.
//
// - Il lit d'abord vn, le numéro de la dernière version, puis le fil, juste avant l'appel ; il n'écrit v(n+1) que si
//   la dernière est encore vn (compare-and-set, D34). Sinon il s'arrête : la tâche en file refait, avec des données
//   fraîches.
// - L'appel au modèle (étape `fil`) ne part que pour un résumé nouveau depuis le dernier état : celui d'une session
//   avec l'usage `resume` dont le numéro (`metadata.resume.tour`) n'est pas celui pris en compte (`etat_session`, D21).
//   Le numéro, pas la date : un tour est daté du début de sa transaction, et un résumé validé après la lecture d'un
//   autre peut être plus ancien que lui. Une session ou une source liée de plus ne change que l'état déterministe.
// - L'usage `resume` est relu sous le verrou du fil, juste avant d'écrire : retiré pendant l'appel, rien n'est écrit.
// - Une session n'entre au condensé que si une CLI qui dit ses retraits au serveur l'a envoyée, celle qui marque les
//   tours (USAGE_RESUME). Une CLI d'avant retirait l'accord sur le poste seul, et avec le dernier outil effaçait le
//   lanceur : aucun crochet ne reste pour rattraper ce retrait, et ses sessions gardent `resume` ici pour toujours.
//   Elles restent à l'état déterministe jusqu'à leur prochain envoi par une CLI à jour.
// - Sans modèle, sans résumé nouveau, ou quand la liste blanche ne garde rien, l'état est la liste déterministe des
//   sessions, des PR et des sources liées visibles, écrite par le serveur quand elle change ; une version lisible du
//   modèle n'est pas écrasée (D33). Un modèle en échec n'écrit rien : l'ancien état reste, et pg-boss reprend le job.
// shortcut: l'usage se lit dans `metadata.usages` des sessions, que la route du retrait vide (faits-routes.ts, T43
// amendé le 06/11), sans la borne d'une heure du résumé : l'état relit des sessions anciennes par nature. `leon
// retirer-crochets` appelle la route, et le poste la rappelle plus tard s'il n'a pas pu (catchUpWithdrawals,
// uninstall-hooks.ts) : d'ici là, et pour une connexion d'avant, que le retrait ne joint pas, les sessions déjà
// envoyées par une CLI à jour partent encore au modèle de l'état (RESUME_LINES le dit). Rappeler la route pour chaque
// connexion qui a reçu des faits avec `resume` le jour où un poste change de serveur ou d'organisation (T43 amendé le
// 10/11).
// - Les sources que l'auteur a lues pendant les sessions du condensé (D35, T44) entrent aux entrées de l'état du
//   modèle, par la date ou par l'id de la session (sources_lues_pendant, 0064) : l'une rendue invisible, l'état se
//   cache. Le texte qu'elles ont apporté n'entre au condensé que par le récit de la session.

export type FilStateOutcome = 'modele' | 'serveur' | 'inchange' | 'depassee' | 'sans-objet';

const FIL_STATE_CONCURRENCY = 2;
// Borne le texte ET la réflexion du modèle (llm.ts) : 2 000 caractères en prennent environ 700, l'effort low peu.
const FIL_MAX_TOKENS = 6000;
const FIL_TIMEOUT_MS = 60_000;
// Les sessions `resume` et les sources liées les plus récentes qu'on lit pour le condensé, au plus : il n'en garde pas
// davantage (une source y prend environ 1 250 caractères sur 40 000).
const CONDENSE_SESSIONS_MAX = 20;
const CONDENSE_SOURCES_MAX = 40;
// La fin des tours d'une session, et le début d'une source liée, lus au plus (thread-state.ts n'en garde pas plus).
const SESSION_TAIL_CHARS = 8000;
const SOURCE_TURNS_MAX = 20;
const SOURCE_TEXT_CHARS = 1000;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
// Le nom de l'auteur d'un fil ouvert : choisi par la personne, il va au modèle, dans le texte gardé comme dans la sortie
// structurée du MCP ; sur une ligne, borné. Sans rien de visible (vide, contrôle ou format seulement), un nom de
// repli : un fil ouvert porte toujours un auteur, qui le distingue des miens.
const AUTEUR_MAX = 80;
const AUTEUR_REPLI = 'un coéquipier';
const auteurDe = (name: string) => {
  const nom = oneLine(name).slice(0, AUTEUR_MAX).toWellFormed();
  // Décidé sans les \p{Cf}, les contrôles ni les blancs : « \u200b \u200b » n'est pas un nom.
  return oneLine(nom.replace(/\p{Cf}/gu, '')) === '' ? AUTEUR_REPLI : nom;
};
// L'usage `resume`, sur une session envoyée par une CLI qui dit ses retraits au serveur : seule celle-là marque les
// tours (`turns.injecte` non null, PR 3b du lot 12).
const USAGE_RESUME = sql`(coalesce(s.metadata->'usages' @> '["resume"]'::jsonb, false)
  and exists (select 1 from turns t
    where t.tenant_id = s.tenant_id and t.source_id = s.id and t.injecte is not null))`;

type SessionRow = {
  id: string;
  kind: CodeSessionKind;
  faits: unknown;
  resume: boolean;
  last_epoch: string;
  // Le numéro de son dernier résumé (`metadata.resume.tour`), null sans résumé : `etat_session` le garde.
  resume_tour: string | null;
  nouveau: boolean;
};
type SourceRow = {
  id: string;
  kind: string;
  external_id: string;
  title: string | null;
  nature: string | null;
  cote: string | null;
  outil: string | null;
  last_epoch: string | null;
  texte: string | null;
  equipe: boolean;
};
type TailRow = {
  id: string;
  external_id: string;
  role: TurnRole;
  injecte: boolean | null;
  epoch: string;
  text: string;
};
// Les résumés pris en compte (D21) : pour chaque session, le numéro de son dernier résumé.
type EtatSession = Record<string, string>;
export type Read = {
  fil: Fil;
  // Le nom de l'auteur d'un fil qu'on a ouvert au lecteur (0109) ; absent pour un fil à soi.
  auteur?: string;
  list: Parameters<typeof deterministicState>[0];
  // Ce que la lecture commune rend de chaque élément de `list` (thread-read.ts) : l'outil et la date d'une session,
  // l'outil et le titre d'une source liée.
  shown: {
    sessions: Array<{ id: string; kind: SourceKind; date: Date }>;
    sources: Array<{ id: string; kind: SourceKind; title: string | null }>;
  };
  // Le condensé à faire, quand un résumé est nouveau depuis le dernier état.
  // `prs` : les sources GitHub des PR dont l'état entre au condensé, des entrées de la version (D33).
  model: {
    input: { sessions: FilSession[]; sources: FilSource[] };
    // Le numéro du résumé de chaque session candidate ; seules celles du condensé s'écrivent (writeModelState).
    tours: EtatSession;
    // Les sessions dont le résumé est nouveau : l'appel ne part que si l'une d'elles entre au condensé.
    nouveaux: string[];
    prs: string[];
  } | null;
};

const ids = (fil: Fil, name: 'sessions' | 'liees') =>
  listOf(fil, name)
    .map(keyOf)
    .filter((id) => UUID.test(id));

// La fin des tours d'une session, sans ses résumés, en `maxChars` caractères au plus (comme resume-worker.ts). Les
// messages seulement : les coulisses du lot 14 n'entrent jamais au condensé (D23).
async function readTail(
  tx: Tx,
  ctx: TenantContext,
  sessionId: string,
  maxChars: number,
): Promise<CondenseTurn[]> {
  const { rows } = await tx.execute<TailRow>(sql`
    select id, external_id, role, injecte, extract(epoch from ts) as epoch, text
    from (
      select t.id, t.external_id, t.role, t.injecte, t.ts, t.created_at, t.text,
        sum(char_length(t.text)) over (order by t.ts desc, t.created_at desc, t.id desc) as running
      from turns t
      where t.tenant_id = ${ctx.tenantId} and t.source_id = ${sessionId}
        and t.external_id not like ${RESUME_LIKE} and t.role in ('user', 'assistant')
    ) recent
    where running - char_length(text) <= ${maxChars}
    order by ts, created_at, id`);
  return rows.map((row) => ({
    id: row.id,
    externalId: row.external_id,
    role: row.role,
    ts: epochToDate(row.epoch),
    text: row.text,
    injecte: row.injecte,
  }));
}

// Le fil de l'auteur, hors absorbé, ses sessions de code et ses sources liées qu'il voit ; avec `withModel`, et un
// résumé nouveau, de quoi faire le condensé. Les textes (résumés, sources liées) ne se lisent que pour lui : l'état
// déterministe n'a besoin que des ids. La lecture commune (thread-read.ts) la reprend sans le modèle, et lit aussi,
// avec le drapeau `partages`, un fil qu'on a ouvert au lecteur : les sessions et les conversations de son auteur, que
// la sécurité par ligne filtre, et son nom. Le worker n'a jamais le drapeau : seulement les fils de l'auteur.
export async function readFil(
  tx: Tx,
  ctx: TenantContext,
  filId: string,
  withModel: boolean,
): Promise<Read | null> {
  const {
    rows: [row],
  } = await tx.execute<{
    metadata: Record<string, unknown>;
    owner: string;
    auteur: string | null;
  }>(sql`
    select s.metadata, s.owner_user_id as owner,
      case when s.owner_user_id <> ${ctx.userId}
        then coalesce((select u.name from "user" u where u.id = s.owner_user_id), '') end as auteur
    from sources s
    where s.tenant_id = ${ctx.tenantId} and s.id = ${filId} and ${mienOuOuvert('s', ctx)}
      and s.kind = ${FIL} and s.metadata->>'absorbe_par' is null`);
  if (!row) return null;
  const fil: Fil = { id: filId, metadata: row.metadata };
  const auteur = row.auteur === null ? {} : { auteur: auteurDe(row.auteur) };
  const pris = (row.metadata.etat_session as { tours?: unknown } | undefined)?.tours ?? {};
  const { rows: sessions } = await tx.execute<SessionRow>(sql`
    select s.id, s.kind, s.metadata->'faits' as faits, ${USAGE_RESUME} as resume,
      extract(epoch from ${LAST_TS_SQL}) as last_epoch,
      case when r.id is not null then s.metadata->'resume'->>'tour' end as resume_tour,
      (r.id is not null
        and (s.metadata->'resume'->>'tour') is distinct from (${JSON.stringify(pris)}::jsonb ->> s.id::text)) as nouveau
    from sources s
    left join turns r on r.tenant_id = s.tenant_id and r.source_id = s.id
      and r.external_id = ${RESUME_EXTERNAL_PREFIX} || (s.metadata->'resume'->>'tour')
    where s.tenant_id = ${ctx.tenantId} and s.owner_user_id = ${row.owner}
      and s.kind = any(${textArray(CODE_SESSION_KINDS)})
      and s.id = any(${textArray(ids(fil, 'sessions'))}::uuid[])
    order by ${LAST_TS_SQL} desc, s.id`);
  // Une note ou une conversation captée : seulement celle de l'auteur du fil, comme la liaison (thread-links.ts).
  const { rows: linked } = await tx.execute<{
    id: string;
    kind: SourceKind;
    title: string | null;
  }>(sql`
    select s.id, s.kind, s.title from sources s
    where s.tenant_id = ${ctx.tenantId} and s.id = any(${textArray(ids(fil, 'liees'))}::uuid[])
      and s.kind = any(${textArray([...LINKED_KINDS])})
      and (s.kind <> all(${textArray(CAPTURE_KINDS)}) or s.owner_user_id = ${row.owner})
    order by ${LAST_TS_SQL} desc, s.id`);
  const prs = listOf(fil, 'prs').flatMap((pr) => {
    const { repo, numero } = (pr ?? {}) as Record<string, unknown>;
    return typeof repo === 'string' && typeof numero === 'number' ? [{ repo, numero }] : [];
  });
  const list = {
    sessions: sessions.map((one) => one.id),
    prs,
    sources: linked.map((one) => one.id),
  };
  const shown = {
    sessions: sessions.map((one) => ({
      id: one.id,
      kind: one.kind,
      date: epochToDate(one.last_epoch),
    })),
    sources: linked,
  };

  const withResume = sessions.flatMap((one) => {
    const faits = SessionFactsSchema.safeParse(one.faits);
    return one.resume && faits.success ? [{ ...one, faits: faits.data }] : [];
  });
  if (!withModel || !withResume.some((one) => one.nouveau))
    return { fil, ...auteur, list, shown, model: null };
  const tours: EtatSession = Object.fromEntries(
    withResume.flatMap((one) => (one.resume_tour === null ? [] : [[one.id, one.resume_tour]])),
  );

  const kept = withResume.slice(0, CONDENSE_SESSIONS_MAX);
  const { rows: resumes } = await tx.execute<{ id: string; text: string }>(sql`
    select s.id, r.text from sources s
    join turns r on r.tenant_id = s.tenant_id and r.source_id = s.id
      and r.external_id = ${RESUME_EXTERNAL_PREFIX} || (s.metadata->'resume'->>'tour')
    where s.tenant_id = ${ctx.tenantId} and s.id = any(${textArray(kept.map((one) => one.id))}::uuid[])`);
  const resumeOf = new Map(resumes.map((one) => [one.id, one.text]));
  const project = typeof row.metadata.project === 'string' ? row.metadata.project : '';
  const states = await linkPrs(
    tx,
    ctx,
    project,
    kept.map((one): SessionFacts => one.faits),
  );
  // Toutes les copies visibles d'une PR dont l'état entre au condensé : l'une rendue privée (0048), l'état se cache.
  const prKeys = states
    .flat()
    .flatMap((pr) => (pr.etat === null ? [] : [`pr:${pr.repo}#${pr.numero}`.toLowerCase()]));
  const { rows: prSources } = await tx.execute<{ id: string }>(sql`
    select s.id from sources s
    where s.tenant_id = ${ctx.tenantId} and s.kind = 'github'
      and lower(s.external_id) = any(${textArray([...new Set(prKeys)])})`);
  const input: FilSession[] = [];
  for (const [index, one] of kept.entries()) {
    input.push({
      id: one.id,
      kind: one.kind,
      date: epochToDate(one.last_epoch),
      faits: {
        ...one.faits,
        prs: (states[index] ?? []).map((pr) => ({
          repo: pr.repo,
          numero: pr.numero,
          etat: pr.etat,
        })),
      },
      resume: resumeOf.get(one.id) ?? null,
      turns: one.faits.externe ? [] : await readTail(tx, ctx, one.id, SESSION_TAIL_CHARS),
    });
  }
  // `equipe` : chacun des tours lus est de l'équipe d'après l'outil ; un tour sans côté (l'outil ne le dit pas) non.
  const { rows: linkedRows } = await tx.execute<SourceRow>(sql`
    select s.id, s.kind, s.external_id, s.title, s.metadata->>'nature' as nature,
      s.metadata->'origin'->>'cote' as cote, s.metadata->>'outil' as outil,
      extract(epoch from ${LAST_TS_SQL}) as last_epoch, x.texte, x.equipe
    from sources s
    cross join lateral (
      select left(string_agg(lus.text, E'\\n' order by lus.ts, lus.id), ${SOURCE_TEXT_CHARS}) as texte,
        coalesce(bool_and(lus.author_side is not distinct from 'team'), false) as equipe
      from (
        select t.id, t.ts, left(t.text, ${SOURCE_TEXT_CHARS}) as text, t.author_side from turns t
        where t.tenant_id = s.tenant_id and t.source_id = s.id
        order by t.ts, t.id limit ${SOURCE_TURNS_MAX}) lus) x
    where s.tenant_id = ${ctx.tenantId}
      and s.id = any(${textArray(list.sources.slice(0, CONDENSE_SOURCES_MAX))}::uuid[])
    order by ${LAST_TS_SQL} desc, s.id`);
  const sources = linkedRows.map(
    (one): FilSource => ({
      id: one.id,
      kind: one.kind,
      externalId: one.external_id,
      nature: one.nature,
      cote: one.cote,
      equipe: one.equipe,
      outil: one.outil,
      titre: one.title,
      date: one.last_epoch === null ? null : epochToDate(one.last_epoch),
      texte: one.texte ?? '',
    }),
  );
  return {
    fil,
    ...auteur,
    list,
    shown,
    model: {
      input: { sessions: input, sources },
      tours,
      nouveaux: withResume.filter((one) => one.nouveau).map((one) => one.id),
      prs: prSources.map((one) => one.id),
    },
  };
}

async function askModel(llm: Llm, condense: FilCondense): Promise<string> {
  const prompt = buildFilPrompt(condense);
  let answer = '';
  for await (const delta of llm.streamText({
    step: 'fil',
    system: prompt.system,
    messages: prompt.messages,
    maxTokens: FIL_MAX_TOKENS,
    signal: AbortSignal.timeout(FIL_TIMEOUT_MS),
  })) {
    answer += delta;
  }
  if (answer.trim() === '') throw new LlmError('réponse vide');
  return answer;
}

// Le verrou du fil (lockTarget, D34), puis `absorbe_par` relu sous lui, comme la liaison (thread-links.ts) : un fil
// absorbé par une fusion validée pendant l'appel au modèle ne change plus.
async function lockFil(tx: Tx, ctx: TenantContext, filId: string): Promise<boolean> {
  if (!(await lockTarget(tx, ctx, filId))) return false;
  const {
    rows: [row],
  } = await tx.execute<{ libre: boolean }>(sql`
    select s.metadata->>'absorbe_par' is null as libre from sources s
    where s.tenant_id = ${ctx.tenantId} and s.id = ${filId}`);
  return row?.libre === true;
}

// shortcut: au-delà de ENTREES_MAX entrées (lectures en cascade d'un fil à l'autre), l'état reste déterministe ;
// relever le plafond ou couper la cascade quand le compteur fil.entrees_trop monte.
export const ENTREES_MAX = 500;

// L'état du modèle, sous le verrou du fil (lockFil, D34), dans une transaction : l'usage `resume` des sessions du
// condensé relu, la version écrite en compare-and-set, puis `etat_session`. Sans rien de gardé, ou avec trop
// d'entrées (ENTREES_MAX, compté sans texte ni id), seul `etat_session` avance (pas de second appel pour le même
// résumé), et rend null : l'appelant passe à l'état déterministe.
async function writeModelState(
  tx: Tx,
  ctx: TenantContext,
  filId: string,
  attendue: number,
  condense: FilCondense,
  kept: { texte: string; cites: string[] } | null,
  model: { tours: EtatSession; prs: string[] },
): Promise<FilStateOutcome | null> {
  // Seuls les résumés entrés au condensé sont pris ; une session écartée garde son ancien numéro, toujours nouvelle.
  const pris = Object.fromEntries(
    condense.sessions.flatMap((id) =>
      model.tours[id] === undefined ? [] : [[id, model.tours[id]]],
    ),
  );
  if (!(await lockFil(tx, ctx, filId))) return 'sans-objet';
  const {
    rows: [still],
  } = await tx.execute<{ n: number }>(sql`
    select count(*)::int as n from sources s
    where s.tenant_id = ${ctx.tenantId} and s.owner_user_id = ${ctx.userId}
      and s.kind = any(${textArray(CODE_SESSION_KINDS)})
      and s.id = any(${textArray(condense.sessions)}::uuid[]) and ${USAGE_RESUME}`);
  if (still?.n !== condense.sessions.length) return 'sans-objet';
  let wrote = false;
  if (kept !== null) {
    const { rows: lues } = await tx.execute<{ id: string }>(
      sql`select sources_lues_pendant(${textArray(condense.sessions)}::uuid[]) as id`,
    );
    const entrees = [
      ...new Set([
        ...condense.sessions,
        ...condense.sources,
        ...model.prs,
        ...lues.map((one) => one.id),
      ]),
    ];
    if (entrees.length > ENTREES_MAX) console.info('[leon]', 'fil.entrees_trop');
    else {
      const written = await writeVersion(tx, ctx, {
        sourceId: filId,
        attendue,
        texte: kept.texte,
        entrees,
        // Les tours cités, pour la provenance seulement (D33) : ni une session, ni une source, ni une PR, ni un commit.
        tours: kept.cites.filter((id) => UUID.test(id) && !entrees.includes(id)),
        ecritPar: 'modele',
        motif: 'rangement',
        etape: 'fil',
        modele: modelForStep('fil', env),
      });
      if (written === 'depassee') return 'depassee';
      if (typeof written !== 'object') return 'sans-objet';
      wrote = true;
    }
  }
  await tx.execute(sql`update sources s set metadata = s.metadata
      || jsonb_build_object('etat_session', jsonb_build_object('tours',
        coalesce(s.metadata->'etat_session'->'tours', '{}'::jsonb) || ${JSON.stringify(pris)}::jsonb))
    where s.tenant_id = ${ctx.tenantId} and s.id = ${filId}`);
  return wrote ? 'modele' : null;
}

export async function updateFilState(
  job: ThreadJob,
  deps: { llm: Llm | null },
): Promise<FilStateOutcome> {
  const ctx = await resolveTenantContext(job.ownerUserId, job.tenantId);
  // Parti de l'organisation : plus personne sous les droits de qui écrire.
  if (!ctx) return 'sans-objet';
  const { n, version } = await readLatest(ctx, job.sourceId);
  const read = await withTenant(ctx, (tx) => readFil(tx, ctx, job.sourceId, deps.llm !== null));
  if (read === null) return 'sans-objet';
  const { llm } = deps;
  if (llm !== null && read.model !== null) {
    const condense = condenseFil(read.model.input);
    const { nouveaux } = read.model;
    if (condense.sessions.some((id) => nouveaux.includes(id))) {
      const kept = filterFilState(await askModel(llm, condense), condense);
      const { model } = read;
      // Seule l'écriture reprend après un interblocage (poser_cle_version, 0109) : jamais l'appel au modèle.
      const written = await enReprise('fil_etat.modele', ['40P01'], () =>
        withTenant(ctx, (tx) => writeModelState(tx, ctx, job.sourceId, n, condense, kept, model)),
      );
      if (written !== null) return written;
    }
  }
  const list = deterministicState(read.list);
  if (list.texte === '' || version?.texte === list.texte) return 'inchange';
  const written = await enReprise('fil_etat.serveur', ['40P01'], () =>
    withTenant(ctx, async (tx) =>
      (await lockFil(tx, ctx, job.sourceId))
        ? writeVersion(tx, ctx, {
            sourceId: job.sourceId,
            attendue: n,
            texte: list.texte,
            entrees: list.entrees,
            ecritPar: 'serveur',
            motif: 'rangement',
          })
        : 'introuvable',
    ),
  );
  if (typeof written === 'object') return 'serveur';
  if (written === 'gardee') return 'inchange';
  return written === 'depassee' ? 'depassee' : 'sans-objet';
}

// pg-boss relance ce qu'on lui renvoie : jamais l'erreur d'origine, dont le message peut citer du texte capté (une
// erreur de base cite ses paramètres) ; seulement son résumé (safeErrorSummary).
async function processFilJob(data: unknown, deps: { llm: Llm | null }): Promise<void> {
  const job = ThreadJobSchema.parse(data);
  try {
    await updateFilState(job, deps);
  } catch (error) {
    logError('fil_etat.failed', error, { tenantId: job.tenantId, sourceId: job.sourceId });
    throw new Error(safeErrorSummary(error));
  }
}

const globalForWorker = globalThis as typeof globalThis & { leonFilStateWorker?: Promise<void> };

// Idempotent : le rechargement à chaud de Next réexécute `register()`.
export function startFilStateWorker(deps: { llm: Llm | null }): Promise<void> {
  globalForWorker.leonFilStateWorker ??= (async () => {
    const boss = await getThreadsBoss();
    await boss.work(
      FIL_MAJ_QUEUE,
      { batchSize: 1, localConcurrency: FIL_STATE_CONCURRENCY },
      wakeQueueAfter(boss, FIL_MAJ_QUEUE, async ([job]) => processFilJob(job?.data, deps)),
    );
  })().catch((error) => {
    globalForWorker.leonFilStateWorker = undefined; // un démarrage raté doit pouvoir être retenté
    throw error;
  });
  return globalForWorker.leonFilStateWorker;
}
