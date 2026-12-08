import { and, eq, inArray, sql } from 'drizzle-orm';
import type { Locale } from '@/i18n/request';
import { nextDays, parisTime, type RendezVous, weekDays } from '@/lib/agenda';
import { type BriefMark, briefKey, pendingOffers } from '@/lib/brief';
import type { TenantContext } from '@/server/auth/tenant-context';
import { briefsRendezVous, reponsesAgent } from '@/server/db/schema/portrait';
import { withTenant } from '@/server/db/with-tenant';
import { isReplying } from '@/server/discussion/agent';
import { createDiscussion } from '@/server/discussion/discussions';
import { reserveCall } from '@/server/llm/daily-cap';
import { answerOrDefault } from '@/server/portrait/agents';
import { textArray } from '@/server/search/filters-sql';
import { readDays } from './agenda';
import { briefQuestion } from './brief-prompt';

// L'agent « Brief avant rendez-vous » (docs/specs/2026-12-07-brief-rendez-vous.md), sous les droits de la personne :
// les rendez-vous que la fenêtre lui propose, sa réponse à chacun (0111), et le brief, une discussion que Leon commence
// pour elle ; la route des discussions écrit la réponse. Le navigateur n'envoie qu'une clé : le rendez-vous se retrouve
// ici, parmi les siens, et la question s'écrit ici.

// La fenêtre propose les rendez-vous des quinze jours qui commencent aujourd'hui.
export const BRIEF_DAYS = 15;

// Les jours où un brief se prépare : la semaine de l'Accueil (« Refaire » depuis le calendrier, même un rendez-vous
// passé) et les quinze jours de la fenêtre.
const briefDays = (now: Date): string[] =>
  [...new Set([...weekDays(now), ...nextDays(now, BRIEF_DAYS)])].sort();

async function briefIsOn(ctx: TenantContext): Promise<boolean> {
  const [row] = await withTenant(ctx, (tx) =>
    tx
      .select({ oui: reponsesAgent.oui })
      .from(reponsesAgent)
      .where(
        and(
          eq(reponsesAgent.tenantId, ctx.tenantId),
          eq(reponsesAgent.userId, ctx.userId),
          eq(reponsesAgent.agent, 'brief-rendez-vous'),
        ),
      ),
  );
  return answerOrDefault('brief-rendez-vous', row?.oui) === true;
}

// Les clés parmi `keys` auxquelles elle a déjà répondu (« Préparer » ou « Pas besoin »).
async function answeredKeys(ctx: TenantContext, keys: string[]): Promise<Set<string>> {
  if (keys.length === 0) return new Set();
  const rows = await withTenant(ctx, (tx) =>
    tx
      .select({ cle: briefsRendezVous.cle })
      .from(briefsRendezVous)
      .where(
        and(
          eq(briefsRendezVous.tenantId, ctx.tenantId),
          eq(briefsRendezVous.userId, ctx.userId),
          inArray(briefsRendezVous.cle, keys),
        ),
      ),
  );
  return new Set(rows.map((row) => row.cle));
}

// Ce que la fenêtre propose : ses rendez-vous à venir des quinze jours, sans réponse de sa part ; rien quand elle a
// coupé l'agent. L'appelant vérifie qu'un modèle est branché.
// shortcut: la boîte qu'elle a branchée n'est pas vérifiée (missingFor) : sans boîte, son calendrier est vide ; à
// vérifier si des rendez-vous d'une boîte débranchée se proposent.
export async function readBriefOffers(
  ctx: TenantContext,
  now: Date = new Date(),
): Promise<RendezVous[]> {
  if (!(await briefIsOn(ctx))) return [];
  const { rendezVous } = await readDays(ctx, nextDays(now, BRIEF_DAYS));
  const answered = await answeredKeys(ctx, rendezVous.map(briefKey));
  return pendingOffers(rendezVous, answered, parisTime(now));
}

export type PrepareResult =
  | { ok: true; discussionId: string; question: string }
  | { error: 'introuvable' | 'plafond' };

// « Préparer » dans la fenêtre, « Refaire » depuis le calendrier : retrouve le rendez-vous parmi les siens, réserve une
// préparation du jour, commence la discussion du brief avec la question écrite ici (dans `locale`, la langue de son
// compte), et la lie au rendez-vous ; « Refaire » la lie à la place de l'ancienne, qui reste dans ses discussions. La
// réponse, le navigateur la lance par la route des discussions (readReply), qui la finit même si la page part.
export async function prepareBrief(
  ctx: TenantContext,
  key: string,
  locale: Locale,
  now: Date = new Date(),
): Promise<PrepareResult> {
  const { rendezVous } = await readDays(ctx, briefDays(now));
  const found = rendezVous.find((r) => briefKey(r) === key);
  if (!found) return { error: 'introuvable' };
  if (!(await reserveCall(ctx.userId, 'brief'))) return { error: 'plafond' };
  const { question, title } = briefQuestion(found, locale);
  const discussionId = await createDiscussion(ctx, { question, title });
  await withTenant(ctx, (tx) =>
    tx
      .insert(briefsRendezVous)
      .values({
        tenantId: ctx.tenantId,
        userId: ctx.userId,
        cle: key,
        decision: 'prepare',
        discussionId,
        acl: [ctx.userId],
      })
      .onConflictDoUpdate({
        target: [briefsRendezVous.tenantId, briefsRendezVous.userId, briefsRendezVous.cle],
        set: { decision: 'prepare', discussionId, updatedAt: sql`now()` },
      }),
  );
  return { ok: true, discussionId, question };
}

// « Pas besoin » : ce rendez-vous ne se propose plus. Une réponse déjà donnée (un brief préparé) reste. Une clé qui
// n'est pas la sienne n'écarte qu'une proposition qu'elle ne verra jamais : rien à vérifier de plus que sa forme.
export async function declineBrief(ctx: TenantContext, key: string): Promise<void> {
  await withTenant(ctx, (tx) =>
    tx
      .insert(briefsRendezVous)
      .values({
        tenantId: ctx.tenantId,
        userId: ctx.userId,
        cle: key,
        decision: 'pas-besoin',
        acl: [ctx.userId],
      })
      .onConflictDoNothing(),
  );
}

// L'état du brief de chacun de ses rendez-vous préparés parmi `keys`, pour le calendrier. Un brief dont elle a supprimé
// la discussion n'en a plus. « En cours » se lit dans ce processus (isReplying), comme la page d'une discussion.
export async function readBriefMarks(
  ctx: TenantContext,
  keys: string[],
): Promise<Record<string, BriefMark>> {
  if (keys.length === 0) return {};
  const { rows } = await withTenant(ctx, (tx) =>
    tx.execute<{ cle: string; discussionId: string; answered: boolean }>(sql`
      select b.cle, b.discussion_id as "discussionId",
             exists (select 1 from discussion_messages m
                     where m.tenant_id = b.tenant_id and m.discussion_id = b.discussion_id
                       and m.role = 'assistant') as answered
      from briefs_rendez_vous b
      where b.tenant_id = ${ctx.tenantId} and b.user_id = ${ctx.userId}
        and b.discussion_id is not null and b.cle = any(${textArray(keys)})`),
  );
  return Object.fromEntries(
    rows.map((row) => [
      row.cle,
      {
        discussionId: row.discussionId,
        etat: row.answered ? 'pret' : isReplying(ctx, row.discussionId) ? 'en-cours' : 'pas-abouti',
      } satisfies BriefMark,
    ]),
  );
}
