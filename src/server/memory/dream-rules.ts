import { sql } from 'drizzle-orm';
import { CODE_SESSION_KINDS } from '@/capture/turn';
import type { TenantContext } from '@/server/auth/tenant-context';
import type { propositionsMemoire } from '@/server/db/schema/memory';
import { type Tx, withTenant } from '@/server/db/with-tenant';
import { LAST_TS_SQL, textArray } from '@/server/search/filters-sql';
import { prStates } from '@/server/sessions/start-context';
import { filBranch } from '@/server/sessions/thread-read';
import { FIL, listOf } from '@/server/sessions/threads';
import { LISIBLE } from './versions';

// Les six règles du rêve (T60 ; D39 amendé le 27/11 au soir, C15 du plan de la mémoire à disposition) : pour une
// personne, à une date, les propositions possibles, ordonnées, sans texte, sans rien écrire. Le travail de nuit les
// borne, rédige leur texte et les écrit (dream-worker.ts).
// - Seules les données de la personne : sous son withTenant, avec owner_user_id (ou user_id) = ctx.userId sur toute
//   lecture. Jamais la session partagée d'un collègue, jamais ce que equipe_lit (0057) ouvre à un manager.
// - Jamais par un chemin qui écrit dans read_log (readThread, readDossier, readVersions, recordReads, readLessons,
//   briefingResponse) : une lecture à 3 h entrerait dans l'état d'une session ouverte (0066) et dans la mesure T62.
// - Les comptes se font en SQL, en une transaction et deux requêtes au plus par règle : le pool est petit et partagé
//   avec le site. Ni modèle, ni vecteur, ni réseau ; les notes se comparent par trigrammes.

export type DreamRule = (typeof propositionsMemoire.$inferSelect)['regle'];
export type DreamAction = (typeof propositionsMemoire.$inferSelect)['action'];
// La clé d'un gabarit de `messages/*.json` (`memory.dream`) et ses valeurs : des clés réduites, des nombres, des dates.
export type DreamTemplate =
  | { cle: 'echecCommande'; valeurs: { commande: string; n: number; m: number; depuis: Date } }
  | { cle: 'echecOutil'; valeurs: { outil: string; n: number; m: number; depuis: Date } }
  | { cle: 'reprise'; valeurs: { x: string; y: string; n: number; m: number } }
  | { cle: 'echecDisparu'; valeurs: { commande: string; n: number; m: number; depuis: Date } }
  | { cle: 'leconSansPreuve'; valeurs: { derniere: Date } }
  | { cle: 'filDormant'; valeurs: { fil: string; derniere: Date; prs: number } }
  // Un fil sans branche lisible : pas de nom à écrire (« fil du JJ/MM » serait en français dans un texte anglais).
  | { cle: 'filDormantSansBranche'; valeurs: { debut: Date; derniere: Date; prs: number } };
export type DreamCandidate = {
  regle: DreamRule;
  projet: string | null;
  cle: string;
  action: DreamAction;
  leconId: string | null;
  filId: string | null;
  versionCible: number | null;
  // 10 ids de sources au plus, les plus récentes d'abord, visibles de la personne.
  preuves: string[];
  tours: string[];
  // « n sessions sur m » ; nuls pour fil_dormant et lecon_sans_preuve.
  sessionsTouchees: number | null;
  sessionsPeriode: number | null;
  // La preuve la plus récente : l'ordre dans une règle.
  derniere: Date;
  // Aucun pour notes_recurrentes : la personne écrit la leçon.
  gabarit: DreamTemplate | null;
};

// Celui du point du matin, écrit ici : briefing-prompt.ts tire src/server/llm, que le rêve n'importe pas.
export const DREAM_TIME_ZONE = 'Europe/Paris';
const JOUR = 86_400_000;
const FENETRE_JOURS = 14;
const PREUVES_JOURS = 90;
// Une leçon acceptée depuis moins longtemps ne se propose pas au retrait (echec_disparu).
const ACCEPTEE_JOURS = 14;
// 3 fils différents, donc 3 sessions au moins (décision 2 du 27/11 au soir).
const SESSIONS_MIN = 3;
const FILS_MIN = 3;
const REUSSITES_MIN = 5;
const PREUVES_MAX = 10;
// `similarity(a, b)` de pg_trgm, écrit en dur (choix du rédacteur 17) : jamais set_limit ni set_config.
const TRIGRAMMES_SEUIL = 0.5;

// Cursor ne relève aucun échec ; Antigravity range en réussite une commande dont il n'a pas vu la fin (D39).
const ECHECS = ['claude_code', 'codex', 'antigravity'];
const REUSSITES = ['claude_code', 'codex'];
// Les clés jamais proposées (décision 2 du 27/11 au soir), en texte réduit exact : `git` seul n'écarte pas `git push`.
const COMMANDES_EXCLUES = [
  'git',
  '[commande]',
  'cd',
  'ls',
  'pwd',
  'cat',
  'head',
  'tail',
  'echo',
  'grep',
  'rg',
  'find',
  'wc',
  'which',
  'sleep',
  'git status',
  'git diff',
  'git log',
];
const OUTILS_EXCLUS = [
  'Read',
  'Grep',
  'Glob',
  'LS',
  'Edit',
  'Write',
  'MultiEdit',
  'NotebookEdit',
  '[outil]',
  // Leur « erreur » est un refus de la personne (un plan refusé, une question annulée), pas un échec.
  'ExitPlanMode',
  'EnterPlanMode',
  'AskUserQuestion',
];
// Les lanceurs de vérification, jamais le remède d'une reprise (choix du rédacteur 6), plus tout `pnpm test:<nom>`.
const LANCEURS = [
  'pnpm test',
  'pnpm vitest',
  'pnpm typecheck',
  'pnpm lint',
  'pnpm exec',
  'npm test',
  'npx vitest',
  'npx tsc',
  'npx biome',
  'vitest',
  'vitest run',
  'tsc',
  'biome',
  'biome check',
  'biome lint',
];
// Les lectures de fichier de Codex (`sed -n …`, `nl -ba …`), réduites à leur exécutable : jamais un remède non plus.
const LECTURES = ['sed', 'nl'];
const ORDRE: DreamRule[] = [
  'reprise_repetee',
  'echec_repete',
  'echec_disparu',
  'lecon_sans_preuve',
  'fil_dormant',
  'notes_recurrentes',
];

type Window = { ctx: TenantContext; depuis: string };
const iso = (date: Date) => sql`${date.toISOString()}::timestamptz`;
const owned = (ctx: TenantContext) =>
  sql`s.tenant_id = ${ctx.tenantId} and s.owner_user_id = ${ctx.userId}`;
// Un tableau jsonb des faits, vide s'il manque.
const elements = (champ: string) =>
  sql.raw(`jsonb_array_elements(case when jsonb_typeof(w.faits->'${champ}') = 'array'
    then w.faits->'${champ}' else '[]'::jsonb end) with ordinality`);

// Les sessions de code de la personne qui comptent pour les règles de commandes (D39) : avec un dépôt et des faits,
// datées dans la fenêtre. `cmd` : leurs commandes hors suite, la tête (agent 0) puis chaque agent, dans l'ordre ; un
// fait sans `suite` (d'avant T58) compte comme une suite. `fil` : le premier fil non absorbé de la personne qui la
// range, par id, comme sessionThreads, sinon son jour, heure de Paris : les sessions hors fil d'un même jour comptent
// pour un fil (décision 2 du 29/11). `periode` : les dénominateurs, des sessions d'une CLI à jour (choix du
// rédacteur 20).
const base = ({ ctx, depuis }: Window) => sql`
  w as (
    select * from (
      select s.id, s.kind, s.metadata->>'project' as projet, s.metadata->'faits' as faits, ${LAST_TS_SQL} as ts
      from sources s
      where ${owned(ctx)} and s.kind = any(${textArray(CODE_SESSION_KINDS)})
        and s.metadata->>'project' is not null and jsonb_typeof(s.metadata->'faits') = 'object') x
    where x.ts >= ${depuis}::timestamptz),
  cmd as (
    select w.id, w.kind, w.projet, w.ts, 0 as agent, c.ord, c.v->>'texte' as texte,
      c.v->'erreur' = 'true'::jsonb as erreur
    from w cross join lateral ${elements('commandes')} c(v, ord)
    where c.v->'suite' = 'false'::jsonb
    union all
    select w.id, w.kind, w.projet, w.ts, (c.v->>'agent')::int, c.ord, c.v->>'texte',
      c.v->'erreur' = 'true'::jsonb
    from w cross join lateral ${elements('commandes_agents')} c(v, ord)
    where c.v->'suite' = 'false'::jsonb),
  fil as (
    select w.id, coalesce((
      select f.id::text from sources f
      where f.tenant_id = ${ctx.tenantId} and f.owner_user_id = ${ctx.userId} and f.kind = ${FIL}
        and f.metadata->>'absorbe_par' is null
        and f.metadata->'sessions' @> jsonb_build_array(jsonb_build_object('id', w.id::text))
      order by f.id limit 1), 'jour:' || to_char(w.ts at time zone ${DREAM_TIME_ZONE}, 'YYYY-MM-DD')) as fil
    from w),
  periode as (
    select a.projet,
      count(*) filter (where a.kind = any(${textArray(ECHECS)}) and a.a_jour) as echecs,
      count(*) filter (where a.kind = any(${textArray(REUSSITES)}) and a.a_jour) as reussites
    from (select w.*, (w.faits->'commandes_agents' is not null or w.faits->'outils_en_erreur' is not null
        or jsonb_path_exists(w.faits, '$.commandes[*].suite')) as a_jour from w) a
    group by a.projet)`;

type CountRow = {
  projet: string;
  n: number;
  m: number;
  preuves: string[];
  derniere: string;
};
const PREUVES = sql.raw(`(array_agg(e.id order by e.ts desc, e.id))[1:${PREUVES_MAX}] as preuves`);

// echec_repete : une commande ou un outil en échec dans 3 sessions du dépôt, venues de 3 fils au moins.
async function echecs(tx: Tx, win: Window): Promise<DreamCandidate[]> {
  const { rows } = await tx.execute<CountRow & { cle: string }>(sql`
    with ${base(win)},
    e as (
      select 'commande:' || c.texte as cle, c.id, c.projet, c.ts from cmd c
      where c.erreur and c.kind = any(${textArray(ECHECS)}) and c.texte <> all(${textArray(COMMANDES_EXCLUES)})
      union
      select 'outil:' || (o.v->>'outil'), w.id, w.projet, w.ts
      from w cross join lateral ${elements('outils_en_erreur')} o(v, ord)
      where w.kind = any(${textArray(ECHECS)}) and (o.v->>'outil') <> all(${textArray(OUTILS_EXCLUS)}))
    select e.projet, e.cle, count(*)::int as n, p.echecs::int as m, ${PREUVES}, max(e.ts) as derniere
    from e join fil using (id) join periode p using (projet)
    group by e.projet, e.cle, p.echecs
    having count(distinct fil.fil) >= ${FILS_MIN}`);
  return rows.map((row) => {
    const commande = row.cle.startsWith('commande:');
    const nom = row.cle.slice(row.cle.indexOf(':') + 1);
    const valeurs = { n: row.n, m: row.m, depuis: new Date(win.depuis) };
    return {
      ...counted('echec_repete', row),
      gabarit: commande
        ? { cle: 'echecCommande', valeurs: { commande: nom, ...valeurs } }
        : { cle: 'echecOutil', valeurs: { outil: nom, ...valeurs } },
    };
  });
}

// reprise_repetee : dans une même suite, X échoue, Y réussit, X réussit ; la paire dans 3 sessions de 3 fils. Pour
// chaque réussite de X, la dernière entrée de X avant elle doit être un échec ; Y est la dernière réussite entre les
// deux, autre que X et hors des Y écartés.
async function reprises(tx: Tx, win: Window): Promise<DreamCandidate[]> {
  const { rows } = await tx.execute<CountRow & { x: string; y: string }>(sql`
    with ${base(win)},
    rc as (select * from cmd where kind = any(${textArray(REUSSITES)})),
    xs as (
      select rc.*, lag(rc.ord) over suite as i, lag(rc.erreur) over suite as avant
      from rc window suite as (partition by rc.id, rc.agent, rc.texte order by rc.ord)),
    e as (
      select distinct xs.id, xs.projet, xs.ts, xs.texte as x, y.texte as y
      from xs cross join lateral (
        select r.texte from rc r
        where r.id = xs.id and r.agent = xs.agent and r.ord > xs.i and r.ord < xs.ord and not r.erreur
          and r.texte <> xs.texte and r.texte <> all(${textArray([...COMMANDES_EXCLUES, ...LANCEURS, ...LECTURES])})
          and r.texte not like 'pnpm test:%'
        order by r.ord desc limit 1) y
      where not xs.erreur and xs.avant and xs.texte <> all(${textArray(COMMANDES_EXCLUES)}))
    select e.projet, e.x, e.y, count(*)::int as n, p.reussites::int as m, ${PREUVES}, max(e.ts) as derniere
    from e join fil using (id) join periode p using (projet)
    group by e.projet, e.x, e.y, p.reussites
    having count(distinct fil.fil) >= ${FILS_MIN}`);
  return rows.map((row) => ({
    ...counted('reprise_repetee', { ...row, cle: `${row.x} → ${row.y}` }),
    gabarit: { cle: 'reprise', valeurs: { x: row.x, y: row.y, n: row.n, m: row.m } },
  }));
}

const counted = (regle: DreamRule, row: CountRow & { cle: string }) => ({
  regle,
  projet: row.projet,
  cle: row.cle,
  action: 'ajouter' as const,
  leconId: null,
  filId: null,
  versionCible: null,
  preuves: row.preuves,
  tours: [],
  sessionsTouchees: row.n,
  sessionsPeriode: row.m,
  derniere: new Date(row.derniere),
});

// Les leçons de règle de la personne, non retirées, dont la dernière version se lit (D33), avec leur dépôt.
const regleLessons = (ctx: TenantContext) => sql`
  select l.id, l.projet, l.acceptee_le, d.n, d.entrees
  from lecons l
  cross join lateral (
    select v.n, v.entrees, ${LISIBLE} as lisible
    from versions_memoire v left join versions_memoire o on o.id = v.restaure_de
    where v.tenant_id = l.tenant_id and v.lecon_id = l.id
    order by v.n desc limit 1) d
  where l.tenant_id = ${ctx.tenantId} and l.owner_user_id = ${ctx.userId} and l.origine = 'regle'
    and l.retiree_le is null and l.projet is not null and d.lisible`;

type LessonRow = CountRow & { lecon: string; version: number; x: string };
// echec_disparu : la commande d'une leçon acceptée depuis 14 jours (sa proposition d'origine le dit) a réussi dans 5
// sessions du dépôt, sans un échec, dans la fenêtre.
async function disparus(tx: Tx, win: Window, now: Date): Promise<DreamCandidate[]> {
  const { ctx } = win;
  const { rows } = await tx.execute<LessonRow>(sql`
    with ${base(win)},
    l as (
      select distinct on (l.id) l.id, l.projet, l.n,
        case p.regle when 'echec_repete' then substr(p.cle, ${'commande:'.length + 1})
          else split_part(p.cle, ' → ', 1) end as x
      from (${regleLessons(ctx)}) l
      join propositions_memoire p on p.tenant_id = ${ctx.tenantId} and p.user_id = ${ctx.userId}
        and p.lecon_id = l.id and p.decision = 'acceptee'
        and (p.regle = 'reprise_repetee' or (p.regle = 'echec_repete' and p.cle like 'commande:%'))
      where l.acceptee_le <= ${iso(new Date(now.getTime() - ACCEPTEE_JOURS * JOUR))}
      order by l.id, p.cree_le)
    select l.id as lecon, l.projet, l.n as version, l.x, ok.n, p.reussites::int as m, ok.preuves, ok.derniere
    from l
    cross join lateral (
      select count(*)::int as n, ${PREUVES}, max(e.ts) as derniere
      from (select distinct c.id, c.ts from cmd c
        where c.projet = l.projet and c.texte = l.x and not c.erreur and c.kind = any(${textArray(REUSSITES)})) e) ok
    join periode p on p.projet = l.projet
    where ok.n >= ${REUSSITES_MIN} and not exists (
      select 1 from cmd c
      where c.projet = l.projet and c.texte = l.x and c.erreur and c.kind = any(${textArray(ECHECS)}))`);
  return rows.map((row) => ({
    ...retrait('echec_disparu', row),
    sessionsTouchees: row.n,
    sessionsPeriode: row.m,
    gabarit: {
      cle: 'echecDisparu',
      valeurs: { commande: row.x, n: row.n, m: row.m, depuis: new Date(win.depuis) },
    },
  }));
}

const retrait = (regle: DreamRule, row: Omit<LessonRow, 'n' | 'm' | 'x'>) => ({
  regle,
  projet: row.projet,
  cle: `${row.lecon}:${row.version}`,
  action: 'retirer' as const,
  leconId: row.lecon,
  filId: null,
  versionCible: row.version,
  preuves: row.preuves,
  tours: [],
  sessionsTouchees: null,
  sessionsPeriode: null,
  derniere: new Date(row.derniere),
});

// lecon_sans_preuve : une leçon de règle dont toutes les preuves, des sessions de la personne, ont plus de 90 jours.
// Une leçon à la main n'a pas de preuve (writeLesson) : elle serait vraie à vide.
async function sansPreuve(tx: Tx, ctx: TenantContext, now: Date): Promise<DreamCandidate[]> {
  const { rows } = await tx.execute<Omit<LessonRow, 'n' | 'm' | 'x'>>(sql`
    select l.id as lecon, l.projet, l.n as version, e.preuves, e.derniere
    from (${regleLessons(ctx)}) l
    cross join lateral (
      select count(*) as nb, ${PREUVES}, max(e.ts) as derniere
      from (select s.id, ${LAST_TS_SQL} as ts from sources s where ${owned(ctx)} and s.id = any(l.entrees)) e) e
    where cardinality(l.entrees) >= 1 and e.nb = cardinality(l.entrees)
      and e.derniere < ${iso(new Date(now.getTime() - PREUVES_JOURS * JOUR))}`);
  return rows.map((row) => ({
    ...retrait('lecon_sans_preuve', row),
    gabarit: { cle: 'leconSansPreuve', valeurs: { derniere: new Date(row.derniere) } },
  }));
}

type FilRow = {
  id: string;
  projet: string | null;
  metadata: Record<string, unknown>;
  date: string;
  preuves: string[] | null;
  version: number | null;
};
// fil_dormant : un fil ouvert de la personne, sans session depuis 14 jours (la date rangée de sa dernière session,
// pas maj_le), dont toutes les PR sont fusionnées ou fermées ; aucune PR compte, une PR d'état inconnu non.
async function dormants(tx: Tx, ctx: TenantContext, now: Date): Promise<DreamCandidate[]> {
  const sessionsOf =
    sql.raw(`jsonb_array_elements(case when jsonb_typeof(f.metadata->'sessions') = 'array'
    then f.metadata->'sessions' else '[]'::jsonb end)`);
  const { rows } = await tx.execute<FilRow>(sql`
    select f.id, f.metadata->>'project' as projet, f.metadata, d.date, p.preuves,
      (select max(v.n) from versions_memoire v where v.tenant_id = f.tenant_id and v.source_id = f.id) as version
    from sources f
    cross join lateral (
      select e->>'date' as date from ${sessionsOf} e order by (e->>'date')::timestamptz desc limit 1) d
    cross join lateral (
      select (array_agg(x.id order by x.d desc, x.id))[1:${sql.raw(String(PREUVES_MAX))}] as preuves
      from (select s.id, (e->>'date')::timestamptz as d from ${sessionsOf} e
        join sources s on s.tenant_id = f.tenant_id and s.id = (e->>'id')::uuid and s.owner_user_id = ${ctx.userId}) x) p
    where f.tenant_id = ${ctx.tenantId} and f.owner_user_id = ${ctx.userId} and f.kind = ${FIL}
      and f.metadata->>'absorbe_par' is null and f.metadata->>'clos_le' is null
      and d.date::timestamptz < ${iso(new Date(now.getTime() - FENETRE_JOURS * JOUR))}
      and p.preuves is not null`);
  const prsOf = (row: FilRow) =>
    (Array.isArray(row.metadata.prs) ? row.metadata.prs : []).flatMap((pr) => {
      const { repo, numero } = (pr ?? {}) as Record<string, unknown>;
      return typeof repo === 'string' && typeof numero === 'number' ? [{ repo, numero }] : [];
    });
  // Toutes les PR de tous les fils, en une lecture.
  const all = rows.flatMap(prsOf);
  const states = all.length === 0 ? [] : await prStates(tx, ctx, all);
  let at = 0;
  return rows.flatMap((row) => {
    const prs = prsOf(row);
    const etats = states.slice(at, at + prs.length);
    at += prs.length;
    if (!etats.every((etat) => etat === 'merged' || etat === 'closed')) return [];
    const derniere = new Date(row.date);
    const branche = filBranch(row);
    // Le début : la date de la première session de la liste, comme la lit filTitle ; la dernière si elle est illisible.
    const [premiere] = listOf(row, 'sessions');
    const date = new Date(String((premiere as { date?: unknown } | undefined)?.date));
    const debut = Number.isNaN(date.getTime()) ? derniere : date;
    return [
      {
        regle: 'fil_dormant' as const,
        projet: row.projet,
        cle: `${row.id}:${row.date}`,
        action: 'clore' as const,
        leconId: null,
        filId: row.id,
        versionCible: row.version,
        preuves: row.preuves ?? [],
        tours: [],
        sessionsTouchees: null,
        sessionsPeriode: null,
        derniere,
        gabarit:
          branche === null
            ? { cle: 'filDormantSansBranche', valeurs: { debut, derniere, prs: prs.length } }
            : { cle: 'filDormant', valeurs: { fil: branche, derniere, prs: prs.length } },
      },
    ];
  });
}

type NoteRow = {
  id: string;
  projet: string;
  session: string;
  ts: string;
  tour: string;
  proches: string[];
  m: number;
};
// notes_recurrentes : des notes `leon note` proches, dans 3 sessions vérifiées du même dépôt. Une note compte si sa
// session existe comme session de code de la personne (même kind, même external_id, même dépôt), datée dans la
// fenêtre ; jamais `remember` (`mcp:…`). Les groupes, sans transitivité : de la plus récente à la plus ancienne, une
// note et toutes ses proches encore libres. Une note déjà citée par une proposition non dépassée n'est plus libre :
// sinon chaque note proche de plus ferait une autre clé, et les mêmes notes reviendraient.
async function notes(tx: Tx, { ctx, depuis }: Window): Promise<DreamCandidate[]> {
  const { rows: cites } = await tx.execute<{ id: string }>(sql`
    select unnest(preuves) as id from propositions_memoire
    where tenant_id = ${ctx.tenantId} and user_id = ${ctx.userId} and regle = 'notes_recurrentes'
      and decision is distinct from 'depassee'`);
  const since = sql`${depuis}::timestamptz`;
  const { rows } = await tx.execute<NoteRow>(sql`
      with code as (
        select * from (
          select s.id, s.kind, s.external_id, s.metadata->>'project' as projet, ${LAST_TS_SQL} as ts
          from sources s
          where ${owned(ctx)} and s.kind = any(${textArray(CODE_SESSION_KINDS)})
            and s.metadata->>'project' is not null) x
        where x.ts >= ${since}),
      n as (
        select x.id, x.projet, c.id as session, x.ts, tr.id as tour, tr.text as texte
        from (
          select s.id, s.metadata->>'project' as projet, s.metadata->>'outil' as outil,
            s.metadata->>'session' as session, ${LAST_TS_SQL} as ts
          from sources s
          where ${owned(ctx)} and s.kind = 'mcp_remember'
            and s.metadata->>'outil' = any(${textArray(CODE_SESSION_KINDS)})) x
        join code c on c.kind = x.outil and c.external_id = x.session and c.projet = x.projet
        cross join lateral (
          select t.id, t.text from turns t where t.tenant_id = ${ctx.tenantId} and t.source_id = x.id
          order by t.created_at, t.id limit 1) tr
        where x.ts >= ${since})
      select a.id, a.projet, a.session, a.ts, a.tour,
        array(select b.id from n b where b.projet = a.projet and b.id <> a.id
          and similarity(a.texte, b.texte) >= ${TRIGRAMMES_SEUIL}) as proches,
        (select count(*) from code c where c.projet = a.projet)::int as m
      from n a order by a.ts desc, a.id`);
  const used = new Set(cites.map((row) => row.id));
  const found: DreamCandidate[] = [];
  for (const row of rows) {
    if (used.has(row.id)) continue;
    const proches = new Set(row.proches);
    // Dans l'ordre des lignes : les plus récentes d'abord.
    const group = rows.filter(
      (other) => !used.has(other.id) && (other === row || proches.has(other.id)),
    );
    const sessionsTouchees = new Set(group.map((other) => other.session)).size;
    if (sessionsTouchees < SESSIONS_MIN) continue;
    for (const other of group) used.add(other.id);
    const cites = group.slice(0, PREUVES_MAX);
    found.push({
      regle: 'notes_recurrentes',
      projet: row.projet,
      cle: cites
        .map((other) => other.id)
        .toSorted()
        .join(','),
      action: 'ajouter',
      leconId: null,
      filId: null,
      versionCible: null,
      preuves: cites.map((other) => other.id),
      tours: cites.map((other) => other.tour),
      sessionsTouchees,
      sessionsPeriode: row.m,
      derniere: new Date(group[0]?.ts ?? row.ts),
      gabarit: null,
    });
  }
  return found;
}

// Les clés déjà là : une proposition ouverte, acceptée ou rejetée n'est jamais reproposée ; une dépassée peut revenir.
// `repris` : le X de chaque reprise déjà là, sous la forme de la clé de son échec répété (`<dépôt>|commande:<X>`).
async function decided(
  tx: Tx,
  ctx: TenantContext,
): Promise<{ cles: Set<string>; repris: string[] }> {
  const { rows } = await tx.execute<{ k: string; x: string | null }>(sql`
    select coalesce(projet, '') || '|' || regle || '|' || cle as k,
      case regle when 'reprise_repetee'
        then coalesce(projet, '') || '|commande:' || split_part(cle, ' → ', 1) end as x
    from propositions_memoire
    where tenant_id = ${ctx.tenantId} and user_id = ${ctx.userId} and decision is distinct from 'depassee'`);
  return {
    cles: new Set(rows.map((row) => row.k)),
    repris: rows.flatMap((row) => (row.x === null ? [] : [row.x])),
  };
}
const keyOf = (c: DreamCandidate) => `${c.projet ?? ''}|${c.regle}|${c.cle}`;

// L'ordre de T60 : la règle, puis le plus de sessions touchées, puis la preuve la plus récente, puis la clé. Une
// reprise prime sur l'échec répété de son X dans le même dépôt, qu'elle soit trouvée cette nuit ou déjà écrite
// (`dejaRepris` : elle a pu sortir de la fenêtre), et une leçon n'a qu'une proposition (echec_disparu d'abord).
function ordered(list: DreamCandidate[], dejaRepris: string[]): DreamCandidate[] {
  const sorted = list.toSorted(
    (a, b) =>
      ORDRE.indexOf(a.regle) - ORDRE.indexOf(b.regle) ||
      (b.sessionsTouchees ?? 0) - (a.sessionsTouchees ?? 0) ||
      b.derniere.getTime() - a.derniere.getTime() ||
      (a.cle < b.cle ? -1 : a.cle > b.cle ? 1 : 0),
  );
  const repris = new Set([
    ...dejaRepris,
    ...sorted.flatMap((c) =>
      c.gabarit?.cle === 'reprise' ? [`${c.projet}|commande:${c.gabarit.valeurs.x}`] : [],
    ),
  ]);
  const lecons = new Set<string>();
  return sorted.filter((c) => {
    if (c.regle === 'echec_repete' && repris.has(`${c.projet}|${c.cle}`)) return false;
    if (c.leconId === null) return true;
    if (lecons.has(c.leconId)) return false;
    lecons.add(c.leconId);
    return true;
  });
}

// Les candidats de la personne à `now`, dans l'ordre où le travail de nuit les écrit.
export async function dreamCandidates(
  ctx: TenantContext,
  now: Date = new Date(),
): Promise<DreamCandidate[]> {
  const win: Window = {
    ctx,
    depuis: new Date(now.getTime() - FENETRE_JOURS * JOUR).toISOString(),
  };
  return withTenant(ctx, async (tx) => {
    const found = [
      ...(await reprises(tx, win)),
      ...(await echecs(tx, win)),
      ...(await disparus(tx, win, now)),
      ...(await sansPreuve(tx, ctx, now)),
      ...(await dormants(tx, ctx, now)),
      ...(await notes(tx, win)),
    ];
    const known = await decided(tx, ctx);
    // La priorité avant les clés connues : une reprise déjà écrite tait toujours l'échec de son X, et une leçon déjà
    // proposée au retrait par une règle ne l'est pas par l'autre la nuit suivante.
    return ordered(found, known.repris).filter((c) => !known.cles.has(keyOf(c)));
  });
}
