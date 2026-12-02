import { type SQL, sql } from 'drizzle-orm';
import {
  CAPTURE_KINDS,
  CODE_SESSION_KINDS,
  repoOf,
  type SourceKind,
  type TurnRole,
} from '@/capture/turn';
import type { TenantContext } from '@/server/auth/tenant-context';
import { type Tx, withTenant } from '@/server/db/with-tenant';
import {
  epochToDate,
  LAST_TS_SQL,
  notBackstage,
  RESUME_LIKE,
  sourceInfoFrom,
  textArray,
} from '@/server/search/filters-sql';
import { myAddresses } from '@/server/search/people';
import type { SourceInfo } from '@/server/search/types';
import { parisDate } from './briefing-prompt';

// La matière du point du matin (T13), rassemblée par le code (D8 du plan du deuxième jet) : les sessions Claude Code
// de l'utilisateur sur le projet, ce qui a bougé dans le dépôt GitHub du projet depuis sa dernière session, et les
// passages qui le mentionnent. Tout se lit dans une seule transaction sous withTenant de l'utilisateur : la sécurité
// par ligne retire ce qu'il ne voit pas (la conversation privée d'un collègue sur le même dépôt), et rien ici
// n'ouvre d'autre accès à la base. Les filtres du point (clé du projet, dépôt, mention) ne s'écrivent pas avec ceux
// de la recherche (C4) : ces lectures sont donc les siennes, toujours sous les droits du lecteur.
//
// Écart assumé à la décision D4 du plan (« le point du matin n'a pas d'accès à la base hors de searchPassages,
// fetchPassageContext, fetchSource et listActivity ») : SearchFilters n'a de filtre ni sur `metadata.project` ni sur
// `origin.repo`, ni de recherche de mention par adresse. Ces trois lectures ne passent que par les tables sous
// sécurité par ligne (sources, turns, passages) et dans withTenant du lecteur. Quand les droits ou les exclusions
// changeront (T16 à T18), elles devront rester ainsi : rien de ce que la sécurité par ligne masque n'y entre, et
// toute nouvelle règle de visibilité qui ne serait pas portée par la sécurité par ligne devra y être ajoutée.
//
// Le texte capté est coupé ici, avant d'aller au modèle : les sessions sont longues (sorties d'outils), et le point
// se refait plusieurs fois par jour.

// Le point dit ce qui s'est passé hier et aujourd'hui (heure de Paris), rien de plus ancien : décision de David du
// 02/12/2026, après un point qui ressortait le début d'une session vieille de trois semaines. Les requêtes lisent
// 2 jours en arrière (de quoi couvrir hier à minuit), puis sinceYesterday garde les seules dates d'hier ou d'après.
export const BRIEFING_DAYS = 2;
// Les dernières sessions lues sur le projet, et leurs derniers tours.
export const BRIEFING_SESSIONS = 3;
export const SESSION_TURNS_MAX = 24;
// Un tour (ou un passage) au-delà est coupé : de quoi comprendre une demande ou une réponse.
export const TURN_CHARS = 400;
// Ce que l'utilisateur a écrit ou collé dit pourquoi il travaille (le message d'un recruteur, un mail de refus) et se
// trouve souvent en début de session : ses messages sont gardés même avant les derniers tours, et plus longs. Au pire
// 3 sessions × 30 × 1 000 caractères, environ 25 000 jetons de plus (7,5 centimes avec Sonnet 5.5) ; d'ordinaire ses
// messages font une ligne.
export const SESSION_USER_TURNS_MAX = 30;
export const USER_TURN_CHARS = 1000;
// Les sources du dépôt qui ont bougé, et leurs derniers tours.
export const CHANGES_MAX = 10;
const CHANGE_TURNS = 2;
// Les passages qui mentionnent l'utilisateur (plan, T13).
export const MENTIONS_MAX = 10;
const DAY_MS = 24 * 60 * 60 * 1000;
// Les outils lus par nom dans les requêtes : typés, pour qu'un nom qui n'est plus dans SOURCE_KINDS ne compile pas.
const GITHUB = 'github' satisfies SourceKind;

// Un extrait de la matière : un tour ou un passage, son texte déjà coupé.
export type BriefingExcerpt = {
  role: TurnRole;
  authorName: string | null;
  ts: Date;
  text: string;
};

// Une session de code de l'utilisateur sur le projet, avec ses derniers tours.
export type BriefingSession = { source: SourceInfo; turns: BriefingExcerpt[] };
// Une source du dépôt du projet qui a bougé depuis la dernière session, avec ses derniers tours.
export type BriefingChange = { source: SourceInfo; turns: BriefingExcerpt[] };
// Un passage qui mentionne l'utilisateur, depuis sa dernière session.
export type BriefingMention = { source: SourceInfo; passageId: string; excerpt: BriefingExcerpt };

export type BriefingMaterial = {
  project: string;
  // Le début de la fenêtre lue (BRIEFING_DAYS avant) : ce qui a bougé se compte depuis.
  since: Date;
  sessions: BriefingSession[];
  changes: BriefingChange[];
  mentions: BriefingMention[];
};

// Toutes les sources de la matière, une fois chacune, dans l'ordre où le prompt les numérote.
export function materialSourceIds(material: BriefingMaterial): string[] {
  const ids = [
    ...material.sessions.map((entry) => entry.source.sourceId),
    ...material.changes.map((entry) => entry.source.sourceId),
    ...material.mentions.map((entry) => entry.source.sourceId),
  ];
  return [...new Set(ids)];
}

// Ne garde que ce qui date d'hier ou d'aujourd'hui à Paris : les tours, les mentions, et les sessions et changements
// à qui il reste un tour. Le début ancien d'une session reprise hier n'entre pas dans le point.
export function sinceYesterday(material: BriefingMaterial, now: Date): BriefingMaterial {
  const yesterday = parisDate(new Date(now.getTime() - DAY_MS));
  const recent = (ts: Date) => parisDate(ts) >= yesterday;
  const keep = <T extends { turns: BriefingExcerpt[] }>(entries: T[]) =>
    entries
      .map((entry) => ({ ...entry, turns: entry.turns.filter((turn) => recent(turn.ts)) }))
      .filter((entry) => entry.turns.length > 0);
  return {
    ...material,
    sessions: keep(material.sessions),
    changes: keep(material.changes),
    mentions: material.mentions.filter((mention) => recent(mention.excerpt.ts)),
  };
}

export function isEmptyMaterial(material: BriefingMaterial): boolean {
  return (
    material.sessions.length === 0 &&
    material.changes.length === 0 &&
    material.mentions.length === 0
  );
}

// Coupe à `max` unités UTF-16 sans séparer les deux moitiés d'un émoji, et le dit par « … ».
function cut(text: string, max = TURN_CHARS): string {
  if (text.length <= max) return text;
  const high = text.charCodeAt(max - 1);
  const end = high >= 0xd800 && high <= 0xdbff ? max - 1 : max;
  return `${text.slice(0, end).trimEnd()}…`;
}

const uuids = (ids: readonly string[]): SQL => sql`${textArray(ids)}::uuid[]`;

type SourceRow = {
  id: string;
  kind: string;
  title: string | null;
  metadata: unknown;
  last_epoch: string;
};

type TurnRow = {
  source_id: string;
  role: TurnRole;
  author_name: string | null;
  epoch: string;
  text: string;
};

type MentionRow = SourceRow & {
  passage_id: string;
  source_id: string;
  role: TurnRole;
  author_name: string | null;
  epoch: string;
  text: string;
};

export const sourceOf = (row: SourceRow): SourceInfo =>
  sourceInfoFrom({
    id: row.id,
    kind: row.kind,
    title: row.title,
    metadata: row.metadata,
    lastTs: epochToDate(row.last_epoch),
  });

const excerptOf = (
  row: Pick<TurnRow, 'role' | 'author_name' | 'epoch' | 'text'>,
  max = TURN_CHARS,
): BriefingExcerpt => ({
  role: row.role,
  authorName: row.author_name,
  ts: epochToDate(row.epoch),
  text: cut(row.text, max),
});

const USER_ROLE = 'user' satisfies TurnRole;

// Les `limit` derniers tours de chacune de ces sources, dans l'ordre de la source. Avec `userTurns`, s'y ajoutent les
// `userTurns` derniers messages de l'utilisateur, même plus anciens, coupés à USER_TURN_CHARS au lieu de TURN_CHARS.
// Le texte n'est lu qu'au début : une sortie d'outil de 20 000 caractères ne traverse pas la base pour en garder 400.
// Sans les résumés de Leon (T23) : le point du matin lit ce qui s'est passé, pas ce que le modèle en a dit. Sans les
// coulisses (QD9).
export async function lastTurns(
  tx: Tx,
  ctx: TenantContext,
  sourceIds: string[],
  limit: number,
  userTurns = 0,
): Promise<Map<string, BriefingExcerpt[]>> {
  const bySource = new Map<string, BriefingExcerpt[]>();
  if (sourceIds.length === 0) return bySource;
  const userMax = userTurns > 0 ? USER_TURN_CHARS : TURN_CHARS;
  const { rows } = await tx.execute<TurnRow>(sql`
    select source_id, role, author_name, extract(epoch from ts) as epoch, text from (
      select t.source_id, t.role, t.author_name, t.ts, t.created_at, t.id,
             left(t.text, case when t.role = ${USER_ROLE} then ${userMax + 1}::int else ${TURN_CHARS + 1}::int end) as text,
             row_number() over (partition by t.source_id order by t.ts desc, t.created_at desc, t.id desc) as n,
             row_number() over (partition by t.source_id, t.role order by t.ts desc, t.created_at desc, t.id desc) as n_role
      from turns t
      where t.tenant_id = ${ctx.tenantId} and t.source_id = any(${uuids(sourceIds)})
        and t.external_id not like ${RESUME_LIKE} and ${notBackstage(sql`t.role`)}
    ) recent
    where n <= ${limit} or (role = ${USER_ROLE} and n_role <= ${userTurns})
    order by source_id, ts, created_at, id`);
  for (const row of rows) {
    const list = bySource.get(row.source_id) ?? [];
    list.push(excerptOf(row, row.role === USER_ROLE ? userMax : TURN_CHARS));
    bySource.set(row.source_id, list);
  }
  return bySource;
}

// Les dernières sessions de code du lecteur sur ce projet (Claude Code, Codex), actives depuis `cutoff`, la plus récente d'abord.
async function readSessions(tx: Tx, ctx: TenantContext, project: string, cutoff: Date) {
  const { rows } = await tx.execute<SourceRow>(sql`
    select s.id, s.kind, s.title, s.metadata, extract(epoch from l.last_ts) as last_epoch
    from sources s
    cross join lateral (select ${LAST_TS_SQL} as last_ts) l
    where s.tenant_id = ${ctx.tenantId} and s.owner_user_id = ${ctx.userId}
      and s.kind = any(${textArray(CODE_SESSION_KINDS)})
      and s.metadata->>'project' = ${project}
      and l.last_ts >= ${cutoff.toISOString()}::timestamptz
    order by l.last_ts desc, s.id
    limit ${BRIEFING_SESSIONS}`);
  const turns = await lastTurns(
    tx,
    ctx,
    rows.map((row) => row.id),
    SESSION_TURNS_MAX,
    SESSION_USER_TURNS_MAX,
  );
  return rows.map((row) => ({ source: sourceOf(row), turns: turns.get(row.id) ?? [] }));
}

// Les sources GitHub du dépôt du projet qui ont bougé depuis `since`, la plus récente d'abord.
async function readChanges(tx: Tx, ctx: TenantContext, project: string, since: Date) {
  const repo = repoOf(project);
  if (repo === null) return [];
  const { rows } = await tx.execute<SourceRow>(sql`
    select s.id, s.kind, s.title, s.metadata, extract(epoch from l.last_ts) as last_epoch
    from sources s
    cross join lateral (select ${LAST_TS_SQL} as last_ts) l
    where s.tenant_id = ${ctx.tenantId} and s.kind = ${GITHUB}
      and lower(s.metadata->'origin'->>'repo') = ${repo}
      and l.last_ts >= ${since.toISOString()}::timestamptz
    order by l.last_ts desc, s.id
    limit ${CHANGES_MAX}`);
  const turns = await lastTurns(
    tx,
    ctx,
    rows.map((row) => row.id),
    CHANGE_TURNS,
  );
  return rows.map((row) => ({ source: sourceOf(row), turns: turns.get(row.id) ?? [] }));
}

// L'expression régulière (Postgres) qui trouve `text` tel quel, sans caractère d'adresse ou d'identifiant collé avant
// ni après.
export function wholeWord(text: string): string {
  const literal = text.replace(/[\\^$.|?*+()[\]{}]/g, '\\$&');
  return `(?<![[:alnum:]._%+-])${literal}(?![[:alnum:]_-])`;
}

// Les passages qui mentionnent le lecteur depuis `since` : son adresse e-mail dans le texte, ou son identifiant
// d'outil précédé de « @ » dans un élément de cet outil (T19). Ni ce qu'il a écrit lui-même, ni ses propres
// conversations, ni une source déjà comptée parmi les changements, ni une coulisse (QD9). Sans adresse connue : rien
// (on ne devine pas).
async function readMentions(
  tx: Tx,
  ctx: TenantContext,
  me: Awaited<ReturnType<typeof myAddresses>>,
  since: Date,
  excluded: string[],
): Promise<BriefingMention[]> {
  const emails = me.emails.map((email) => email.toLowerCase()).filter((email) => email !== '');
  const names = me.names.filter((name) => name.name.trim() !== '');
  // Un mot entier, pas un morceau : « bob@acme.fr » n'est pas mentionné par « jacob@acme.fr », ni « @al » par « @alice »
  // (le texte d'un tiers qui ne le concerne pas entrerait sinon dans son point).
  const mentions: SQL[] = [
    ...emails.map((email) => sql`lower(p.text) ~ ${wholeWord(email)}`),
    ...names.map(
      (name) =>
        sql`(s.kind = ${name.kind} and lower(p.text) ~ ${wholeWord(`@${name.name.toLowerCase()}`)})`,
    ),
  ];
  if (mentions.length === 0) return [];
  const mine: SQL[] = [
    ...(emails.length > 0 ? [sql`lower(p.author_email) = any(${textArray(emails)})`] : []),
    ...names.map(
      (name) => sql`(s.kind = ${name.kind} and lower(p.author_name) = ${name.name.toLowerCase()})`,
    ),
  ];
  const { rows } = await tx.execute<MentionRow>(sql`
    select m.passage_id, m.source_id, t.role, m.author_name, extract(epoch from m.ts) as epoch, m.text,
           s.id, s.kind, s.title, s.metadata, extract(epoch from ${LAST_TS_SQL}) as last_epoch
    from (
      select p.id as passage_id, p.tenant_id, p.source_id, p.turn_id, p.author_name, p.ts,
             left(p.text, ${TURN_CHARS + 1}) as text
      from passages p
      join sources s on s.tenant_id = p.tenant_id and s.id = p.source_id
      where p.tenant_id = ${ctx.tenantId} and p.ts >= ${since.toISOString()}::timestamptz
        and not (s.owner_user_id = ${ctx.userId} and s.kind = any(${textArray(CAPTURE_KINDS)}))
        and not (s.id = any(${uuids(excluded)}))
        and (${sql.join(mentions, sql` or `)})
        and not coalesce(${sql.join(mine, sql` or `)}, false)
        and exists (select 1 from turns pt
          where pt.tenant_id = p.tenant_id and pt.id = p.turn_id and ${notBackstage(sql`pt.role`)})
      order by p.ts desc, p.id
      limit ${MENTIONS_MAX}
    ) m
    join sources s on s.tenant_id = m.tenant_id and s.id = m.source_id
    join turns t on t.tenant_id = m.tenant_id and t.id = m.turn_id
    order by m.ts desc, m.passage_id`);
  return rows.map((row) => ({
    source: sourceOf(row),
    passageId: row.passage_id,
    excerpt: excerptOf(row),
  }));
}

export async function gatherBriefingMaterial(
  ctx: TenantContext,
  project: string,
  now: Date,
): Promise<BriefingMaterial> {
  const cutoff = new Date(now.getTime() - BRIEFING_DAYS * DAY_MS);
  const me = await myAddresses(ctx);
  return withTenant(ctx, async (tx) => {
    const sessions = await readSessions(tx, ctx, project, cutoff);
    const changes = await readChanges(tx, ctx, project, cutoff);
    const mentions = await readMentions(
      tx,
      ctx,
      me,
      cutoff,
      changes.map((entry) => entry.source.sourceId),
    );
    return sinceYesterday({ project, since: cutoff, sessions, changes, mentions }, now);
  });
}
