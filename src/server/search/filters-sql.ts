import { type SQL, type SQLWrapper, sql } from 'drizzle-orm';
import {
  BACKSTAGE_ROLES,
  type BackstageRole,
  CODE_SESSION_KINDS,
  ITEM_NATURES,
  type ItemNature,
  type SourceKind,
} from '@/capture/turn';
import { safeUrl } from '@/lib/safe-url';
import { auteurDe } from '@/server/memory/labels';
import type { SearchFilters, SourceInfo } from './types';

// Les morceaux de SQL et de lecture que partagent la recherche, le contexte et l'activité. Les requêtes les
// assemblent sous ces noms d'alias : `p` pour passages, `s` pour sources, `t` pour turns. Tout ce qui vient
// de l'utilisateur passe en paramètre, jamais dans le texte de la requête.

// Un tableau de textes en paramètres : drizzle écrit un tableau JavaScript « ($1, $2) », qui n'est pas un
// tableau SQL.
export function textArray(values: readonly string[]): SQL {
  if (values.length === 0) return sql`'{}'::text[]`;
  const items = values.map((value) => sql`${value}`);
  return sql`array[${sql.join(items, sql`, `)}]::text[]`;
}

// Les résumés d'une session écrits par Leon (T23) : des tours `leon:resume:<n>` de la session. Seul le dernier, que
// nomme `metadata.resume.tour` de sa source, se lit et s'indexe ; les précédents restent des tours, datés, comme des
// versions de la session, hors de la recherche et de la lecture.
export const RESUME_EXTERNAL_PREFIX = 'leon:resume:';
export const RESUME_LIKE = `${RESUME_EXTERNAL_PREFIX}%`;
export function notOldResume(externalId: SQLWrapper, sourceId: SQLWrapper): SQL {
  return sql`(${externalId} not like ${RESUME_LIKE} or ${externalId} = ${RESUME_EXTERNAL_PREFIX}
    || (select r.metadata->'resume'->>'tour' from sources r where r.id = ${sourceId}))`;
}

// Hors des coulisses (lot 14, QD9, D23) : ce qui résume ou démarre (le résumé, le point du matin) ne lit que les
// messages et les tours des outils. `not in`, jamais `in ('user', 'assistant')` : les sources des connecteurs ont des
// tours `document` et `participant`. La recherche, elle, n'écarte que les appels d'outils (`passageConditions`).
export function notBackstage(role: SQLWrapper): SQL {
  const roles = BACKSTAGE_ROLES.map((one) => sql`${one}`);
  return sql`${role} not in (${sql.join(roles, sql`, `)})`;
}

function allOf(conditions: SQL[]): SQL {
  if (conditions.length === 0) return sql`true`;
  return sql.join(
    conditions.map((condition) => sql`(${condition})`),
    sql` and `,
  );
}

// Sans nature écrite, ou avec une nature que le code ne connaît pas : une conversation (la nature d'une source
// de capture n'est écrite nulle part ; celle d'un connecteur est dans `metadata`, voir ingest-items.ts). Un fil de
// travail a la sienne par son type (D21).
const THREAD_KIND = 'leon_fil' satisfies SourceKind;
export const NATURE_SQL = sql`(case when s.kind = ${THREAD_KIND} then 'fil_de_travail'
  when s.metadata->>'nature' = any(${textArray(ITEM_NATURES)}) then s.metadata->>'nature' else 'conversation' end)`;

// Dernière activité de la source : la date du dernier tour que l'ingestion a notée, à défaut celle du plus
// récent des tours, à défaut celle de la création de la source.
export const LAST_TS_SQL = sql`coalesce(s.last_turn_at,
  (select max(t.ts) from turns t where t.tenant_id = s.tenant_id and t.source_id = s.id), s.created_at)`;

function validDate(date: Date | undefined): Date | null {
  return date && !Number.isNaN(date.getTime()) ? date : null;
}

// Les conditions sur la source (alias `s`) : l'outil, la nature, le dépôt et le fil (ses sources, T45). Le dépôt
// garde les sessions de code qui y ont été faites, avec leurs résumés (des tours de la session), et les sources
// GitHub du dépôt, dont `origin.repo` garde la casse de GitHub ; rien des autres outils. Une clé `dossier:` n'est le dépôt d'aucune source
// GitHub. Pour GitHub, la comparaison de projectIsKnown (briefings.ts) ; les sessions, celles de CODE_SESSION_KINDS,
// ici comme là-bas. Sous RLS, elle se fait ligne à ligne parmi les sources de
// l'organisation (sources_github_repo_idx n'y sert pas, voir 0047).
export function sourceConditions(filters: SearchFilters): SQL {
  const conditions: SQL[] = [];
  if (filters.tools?.length) conditions.push(sql`s.kind = any(${textArray(filters.tools)})`);
  if (filters.natures?.length) {
    conditions.push(sql`${NATURE_SQL} = any(${textArray(filters.natures)})`);
  }
  if (filters.depot) {
    conditions.push(
      sql`(s.kind = any(${textArray(CODE_SESSION_KINDS)}) and s.metadata->>'project' = ${filters.depot})
        or (s.kind = 'github' and 'github.com/' || lower(s.metadata->'origin'->>'repo') = ${filters.depot})`,
    );
  }
  if (filters.fil) conditions.push(sql`s.id = any(${textArray(filters.fil)}::uuid[])`);
  return allOf(conditions);
}

const TOOL_CALL = 'appel_outil' satisfies BackstageRole;

// Les conditions sur le passage (alias `p`) : les dates, l'auteur et le rôle de son tour. `kind` est l'expression SQL
// de l'outil de sa source, pour les noms d'auteur qui ne valent que dans un outil.
// Les auteurs s'additionnent : un passage d'une adresse ou d'un nom listés convient.
export function passageConditions(filters: SearchFilters, kind: SQL): SQL {
  const conditions: SQL[] = [];
  // Un rôle des coulisses (T51) : par le tour du passage ; les passages n'en gardent rien. Sans rôle demandé, jamais un
  // appel d'outil : nombreux et courts, ils évinçaient les messages (décision d'Amos du 18/11, amende QD9) ; le
  // raisonnement et les sous-agents restent. Pas une clé de `filters` : une requête vide ne rend toujours rien.
  // shortcut: toute recherche paie ce test sur turns, que Postgres parcourt (mesures du 18/11 sur 160 000 tours :
  // environ 40 ms par jambe, une recherche avec des mots perd de 15 à 60 %, une faite de filtres seuls passe de 7 ms à
  // 19-31 ms), recopier le rôle sur passages et passage_vectors (une migration, écartée le 18/11 pendant le changement
  // d'hébergeur de la base) quand une recherche sans filtre dépassera 500 ms.
  if (filters.roles?.length) {
    conditions.push(sql`exists (select 1 from turns rt
      where rt.tenant_id = p.tenant_id and rt.id = p.turn_id and rt.role = any(${textArray(filters.roles)}))`);
  } else {
    conditions.push(sql`not exists (select 1 from turns rt
      where rt.tenant_id = p.tenant_id and rt.id = p.turn_id and rt.role = ${TOOL_CALL})`);
  }
  const since = validDate(filters.since);
  const until = validDate(filters.until);
  if (since) conditions.push(sql`p.ts >= ${since.toISOString()}::timestamptz`);
  if (until) conditions.push(sql`p.ts < ${until.toISOString()}::timestamptz`);
  const emails = (filters.authorEmails ?? []).map((email) => email.toLowerCase());
  const names = filters.authorNames ?? [];
  const authors: SQL[] = [];
  if (emails.length > 0) authors.push(sql`lower(p.author_email) = any(${textArray(emails)})`);
  for (const author of names) {
    authors.push(
      sql`(${kind} = ${author.kind} and lower(p.author_name) = ${author.name.toLowerCase()})`,
    );
  }
  if (authors.length > 0) conditions.push(sql`(${sql.join(authors, sql` or `)})`);
  return allOf(conditions);
}

// Une date lue en secondes depuis 1970 (`extract(epoch from …)`) : drizzle rend les dates de ses requêtes SQL
// brutes en texte, que seul `extract` donne sans ambiguïté.
export function epochToDate(epoch: string | number): Date {
  return new Date(Math.round(Number(epoch) * 1000));
}

const NATURES = new Set<string>(ITEM_NATURES);

const ORIGIN_KEYS_MAX = 20;
// Ce qu'une valeur d'origine garde à la lecture ; un connecteur coupe la sienne d'avance (github/map.ts).
export const ORIGIN_VALUE_MAX = 300;

function origin(value: unknown): Record<string, string> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return {};
  const entries = Object.entries(value)
    .filter((entry): entry is [string, string] => typeof entry[1] === 'string')
    .slice(0, ORIGIN_KEYS_MAX)
    .map(([key, text]) => [key, text.slice(0, ORIGIN_VALUE_MAX)] as const);
  return Object.fromEntries(entries);
}

// Ce que la recherche et le contexte disent d'une source, à partir de sa ligne : la nature, le lien et l'origine
// viennent de `metadata`, qu'un connecteur remplit et qu'on ne croit pas sur parole. `ouvertPar` : le nom de l'auteur
// d'une ligne lue par un partage (lu_par_partage), borné.
export function sourceInfoFrom(row: {
  id: string;
  kind: string;
  title: string | null;
  metadata: unknown;
  lastTs: Date;
  ouvertPar?: string | null;
}): SourceInfo {
  const metadata =
    typeof row.metadata === 'object' && row.metadata !== null
      ? (row.metadata as Record<string, unknown>)
      : {};
  const nature: ItemNature =
    row.kind === THREAD_KIND
      ? 'fil_de_travail'
      : typeof metadata.nature === 'string' && NATURES.has(metadata.nature)
        ? (metadata.nature as ItemNature)
        : 'conversation';
  return {
    sourceId: row.id,
    kind: row.kind as SourceKind,
    nature,
    title: row.title,
    url: safeUrl(metadata.url),
    origin: origin(metadata.origin),
    lastTs: row.lastTs,
    ...(row.ouvertPar != null ? { ouvertPar: auteurDe(row.ouvertPar) } : {}),
  };
}
