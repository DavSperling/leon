import { sql } from 'drizzle-orm';
import { createTranslator } from 'next-intl';
import { factText } from '@/capture/session-facts';
import type { Locale } from '@/i18n/request';
import { dreamOffAt } from '@/server/auth/members';
import { resolveTenantContext, type TenantContext } from '@/server/auth/tenant-context';
import { readLocale } from '@/server/briefing/about';
import { db } from '@/server/db/client';
import { propositionsMemoire } from '@/server/db/schema/memory';
import { type Tx, withTenant } from '@/server/db/with-tenant';
import { logError, safeErrorSummary } from '@/server/log';
import { wakeQueueAfter } from '@/server/pipeline/queue';
import { textArray } from '@/server/search/filters-sql';
import { DREAM_QUEUES, DreamJobSchema, enqueueDream, getDreamBoss } from './dream-queue';
import { DREAM_TIME_ZONE, type DreamCandidate, dreamCandidates } from './dream-rules';
import { VISIBLE } from './proposals';

// Le travail de nuit du rêve (T60 ; D39, C15 du plan de la mémoire à disposition) : chaque nuit à 3 h, heure de Paris,
// avant le point de 6 h, le tic `reve-nuit` met en file un job par personne dont le rêve est allumé (reves_a_faire),
// que lit `reve-personne`. Le job prend les candidats de dream-rules.ts, les borne, rédige leur texte et les écrit.
// Ni modèle, ni vecteur, ni réseau : le worker ne reçoit rien de tel, et ne lit jamais par un chemin qui écrit dans
// read_log. Les journaux sont des compteurs, sans id ni texte, pour que T62 distingue « rien trouvé » de « n'a pas
// tourné ».

export const DREAM_CRON = '0 3 * * *';
// 3 propositions nouvelles par nuit, 10 ouvertes (D39).
export const NUIT_MAX = 3;
export const OUVERTES_MAX = 10;
const TEXTE_MAX = 300;
const DREAM_CONCURRENCY = 2;

const count = (evenement: string) => console.info('[leon]', `reve.${evenement}`);

// Qui rêver cette nuit : des identifiants, toutes organisations. Un envoi qui échoue n'empêche pas les suivants.
export async function enqueueDreams(): Promise<number> {
  const { rows } = await db.execute<{ tenant_id: string; user_id: string }>(
    sql`select tenant_id, user_id from reves_a_faire()`,
  );
  let queued = 0;
  for (const row of rows) {
    try {
      if (await enqueueDream({ tenantId: row.tenant_id, userId: row.user_id })) queued += 1;
    } catch (error) {
      logError('reve.enqueue_failed', error, { tenantId: row.tenant_id, userId: row.user_id });
    }
  }
  return queued;
}

// Sous le verrou de la personne, puis l'organisation en FOR KEY SHARE, comme lockAuthor (threads.ts) : une suppression
// du compte (deleteAccount, qui prend l'organisation en FOR UPDATE) est validée avant, et se lit ici, ou attend la fin
// de l'écriture et emporte les propositions. Un membre parti ou un rêve coupé entre-temps n'écrit rien non plus.
async function lockDreamer(tx: Tx, ctx: TenantContext): Promise<boolean> {
  await tx.execute(
    sql`select pg_advisory_xact_lock(hashtextextended(${`leon:reve:${ctx.tenantId}:${ctx.userId}`}, 0))`,
  );
  const { rows: org } = await tx.execute(
    sql`select 1 from organization where id = ${ctx.tenantId} for key share`,
  );
  if (org.length === 0) return false;
  const { rows } = await tx.execute<{ ok: boolean }>(sql`
    select u.deleted_at is null and m."reveCoupeLe" is null as ok
    from "user" u join member m on m."userId" = u.id and m."organizationId" = ${ctx.tenantId}
    where u.id = ${ctx.userId}`);
  return rows[0]?.ok === true;
}

// Ce qui est déjà écrit : les propositions créées depuis minuit, heure de Paris, et les ouvertes.
async function written(tx: Tx, ctx: TenantContext): Promise<{ nuit: number; ouvertes: number }> {
  const { rows } = await tx.execute<{ nuit: number; ouvertes: number }>(sql`
    select
      count(*) filter (where cree_le >= date_trunc('day', now() at time zone ${DREAM_TIME_ZONE})
        at time zone ${DREAM_TIME_ZONE})::int as nuit,
      count(*) filter (where decision is null)::int as ouvertes
    from propositions_memoire where tenant_id = ${ctx.tenantId} and user_id = ${ctx.userId}`);
  return rows[0] ?? { nuit: 0, ouvertes: 0 };
}

// D35 : chaque preuve et chaque tour encore visibles de la personne, et à elle, au moment d'écrire.
async function stillVisible(tx: Tx, ctx: TenantContext, c: DreamCandidate): Promise<boolean> {
  const { rows } = await tx.execute<{ ok: boolean }>(sql`
    select
      (select count(*) from sources s where s.tenant_id = ${ctx.tenantId} and s.owner_user_id = ${ctx.userId}
        and s.id = any(${textArray(c.preuves)}::uuid[])) = ${c.preuves.length}
      and (select count(*) from turns t join sources s on s.tenant_id = t.tenant_id and s.id = t.source_id
        where t.tenant_id = ${ctx.tenantId} and s.owner_user_id = ${ctx.userId}
          and t.id = any(${textArray(c.tours)}::uuid[])) = ${c.tours.length} as ok`);
  return rows[0]?.ok === true;
}

// Décision 4 du 29/11 : les ouvertes de la personne dont la cible a bougé passent à « dépassée », aux conditions
// d'apply() (proposals.ts), pour ne pas se doubler ni compter dans les 10 ouvertes. Leur clé revient la nuit suivante :
// les candidats de cette nuit ont été lus avant. La clé d'un fil dormant : `<id du fil>:<date ISO de sa dernière
// session>` (D39).
async function sweep(tx: Tx, ctx: TenantContext): Promise<void> {
  const { rows } = await tx.execute<{ id: string }>(sql`
    update propositions_memoire p set decision = 'depassee', decide_le = now()
    where p.tenant_id = ${ctx.tenantId} and p.user_id = ${ctx.userId} and p.decision is null
      and (not ${VISIBLE(ctx)} or case p.action
        when 'retirer' then not exists (
            select 1 from lecons l where l.tenant_id = p.tenant_id and l.id = p.lecon_id and l.retiree_le is null)
          or coalesce((select max(v.n) from versions_memoire v
            where v.tenant_id = p.tenant_id and v.lecon_id = p.lecon_id), 0) is distinct from p.version_cible
        when 'clore' then not exists (
            select 1 from sources f where f.tenant_id = p.tenant_id and f.id = p.fil_id
              and f.metadata->>'absorbe_par' is null and not exists (
                select 1 from jsonb_array_elements(case when jsonb_typeof(f.metadata->'sessions') = 'array'
                  then f.metadata->'sessions' else '[]'::jsonb end) e
                where (e->>'date')::timestamptz > substr(p.cle, strpos(p.cle, ':') + 1)::timestamptz))
          or coalesce((select max(v.n) from versions_memoire v
            where v.tenant_id = p.tenant_id and v.source_id = p.fil_id), 0) <> coalesce(p.version_cible, 0)
        else false end)
    returning p.id`);
  for (let i = 0; i < rows.length; i++) count('depassee');
}

type Translator = (key: NonNullable<DreamCandidate['gabarit']>['cle'], values: object) => string;

// Le texte d'un gabarit de `memory.dream`, ses dates en jour et mois courts, heure de Paris ; vide sans gabarit (la
// personne l'écrit). Masqué puis coupé avant l'écriture.
function draft(t: Translator, locale: Locale, c: DreamCandidate): string {
  if (c.gabarit === null) return '';
  const day = new Intl.DateTimeFormat(locale, {
    day: 'numeric',
    month: 'short',
    timeZone: DREAM_TIME_ZONE,
  });
  const values = Object.fromEntries(
    Object.entries(c.gabarit.valeurs).map(([key, value]) => [
      key,
      value instanceof Date ? day.format(value) : value,
    ]),
  );
  return factText(t(c.gabarit.cle, values), TEXTE_MAX);
}

// La langue de la personne, en anglais si elle n'en a pas, et ses gabarits.
async function language(userId: string): Promise<{ locale: Locale; t: Translator }> {
  const locale: Locale = (await readLocale(userId)) ?? 'en';
  const messages = (await import(`../../../messages/${locale}.json`)).default;
  return {
    locale,
    t: createTranslator({ locale, messages, namespace: 'memory.dream' }) as Translator,
  };
}

// Le rêve d'une personne à `now`. Rejoué (reprise, seconde instance), il n'écrit jamais deux fois la même clé (l'index
// unique) ni plus que les bornes, comptées sous le verrou d'après ce qui est déjà écrit. Le balayage des dépassées a
// lieu même sans candidat, dans sa propre transaction, validée avant l'écriture : une acceptation au même moment (la
// cible, puis la proposition) le trouve fait au lieu de l'attendre pendant que l'écriture attend sa cible.
export async function processDreamJob(data: unknown, now: Date = new Date()): Promise<void> {
  const job = DreamJobSchema.parse(data);
  try {
    const ctx = await resolveTenantContext(job.userId, job.tenantId);
    if (!ctx || (await dreamOffAt(ctx)) !== null) return;
    count('personne');
    const candidates = await dreamCandidates(ctx, now);
    await withTenant(ctx, async (tx) => {
      if (await lockDreamer(tx, ctx)) await sweep(tx, ctx);
    });
    if (candidates.length === 0) return;
    const { locale, t } = await language(ctx.userId);
    await withTenant(ctx, async (tx) => {
      if (!(await lockDreamer(tx, ctx))) return;
      let { nuit, ouvertes } = await written(tx, ctx);
      for (const c of candidates) {
        if (nuit >= NUIT_MAX || ouvertes >= OUVERTES_MAX) {
          count('plafond');
          continue;
        }
        if (!(await stillVisible(tx, ctx, c))) continue;
        const inserted = await tx
          .insert(propositionsMemoire)
          .values({
            tenantId: ctx.tenantId,
            userId: ctx.userId,
            projet: c.projet,
            regle: c.regle,
            cle: c.cle,
            action: c.action,
            leconId: c.leconId,
            filId: c.filId,
            versionCible: c.versionCible,
            texte: draft(t, locale, c),
            preuves: c.preuves,
            tours: c.tours,
            sessionsTouchees: c.sessionsTouchees,
            sessionsPeriode: c.sessionsPeriode,
            acl: [ctx.userId],
          })
          .onConflictDoNothing()
          .returning({ id: propositionsMemoire.id });
        if (inserted.length === 0) continue;
        nuit += 1;
        ouvertes += 1;
        count(`ecrite.${c.regle}`);
      }
    });
  } catch (error) {
    // pg-boss relance ce qu'on lui renvoie : seulement le résumé, jamais un message qui citerait une clé.
    logError('reve.job_failed', error, { tenantId: job.tenantId, userId: job.userId });
    throw new Error(safeErrorSummary(error));
  }
}

async function registerWorkers(pollingIntervalSeconds: number | undefined): Promise<void> {
  const boss = await getDreamBoss();
  // pg-boss teste la présence de la clé : `pollingIntervalSeconds: undefined` y est refusé.
  const polling = pollingIntervalSeconds === undefined ? {} : { pollingIntervalSeconds };
  // Un tic manqué (serveur arrêté à 3 h) part une fois au redémarrage.
  await boss.schedule(DREAM_QUEUES.nuit, DREAM_CRON, null, { tz: DREAM_TIME_ZONE, missed: 'once' });
  await boss.work(
    DREAM_QUEUES.nuit,
    { batchSize: 1, localConcurrency: 1, ...polling },
    wakeQueueAfter(boss, DREAM_QUEUES.nuit, async () => {
      await enqueueDreams();
    }),
  );
  await boss.work(
    DREAM_QUEUES.personne,
    { batchSize: 1, localConcurrency: DREAM_CONCURRENCY, ...polling },
    wakeQueueAfter(boss, DREAM_QUEUES.personne, async ([job]) => processDreamJob(job?.data)),
  );
}

const globalForWorker = globalThis as typeof globalThis & { leonDreamWorker?: Promise<void> };

// Idempotent : le rechargement à chaud de Next réexécute `register()`.
export function startDreamWorker(options: { pollingIntervalSeconds?: number } = {}): Promise<void> {
  globalForWorker.leonDreamWorker ??= registerWorkers(options.pollingIntervalSeconds).catch(
    (error) => {
      globalForWorker.leonDreamWorker = undefined; // un démarrage raté doit pouvoir être retenté
      throw error;
    },
  );
  return globalForWorker.leonDreamWorker;
}
