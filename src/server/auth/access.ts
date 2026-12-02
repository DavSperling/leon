import { and, asc, eq, isNotNull, isNull, notExists, sql } from 'drizzle-orm';
import { createTranslator } from 'next-intl';
import { localeOf } from '@/i18n/request';
import { isAdmin } from '@/server/admin/stats';
import { db } from '@/server/db/client';
import { members, users } from '@/server/db/schema/auth';
import { env } from '@/server/env';
import { logError } from '@/server/log';

// Pendant les essais, créer un espace demande l'accord d'un admin de Leon (0108). Sans LEON_ADMINS (en local, dans
// les tests), personne ne pourrait autoriser : l'inscription reste ouverte. Un admin s'autorise lui-même.
export async function accessGranted(userId: string): Promise<boolean> {
  if (env.LEON_ADMINS.length === 0) return true;
  const [user] = await db
    .select({ email: users.email, approvedAt: users.accessApprovedAt })
    .from(users)
    .where(eq(users.id, userId));
  return Boolean(user && (user.approvedAt || isAdmin(user.email)));
}

// Les noms sont choisis par chacun : ils entrent dans du HTML.
const escapeHtml = (text: string) =>
  text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');

async function sendEmail(to: string[], subject: string, html: string): Promise<void> {
  if (!env.RESEND_API_KEY || !env.LEON_EMAIL_FROM) return;
  const response = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ from: env.LEON_EMAIL_FROM, to, subject, html }),
    signal: AbortSignal.timeout(10_000),
  });
  if (!response.ok) throw new Error(`Access email failed (${response.status})`);
}

// La demande d'une personne qui veut créer son espace. Les admins sont prévenus la première fois seulement (le
// « where » ne pose la date qu'une fois), sans attendre l'envoi.
export async function requestAccess(userId: string): Promise<void> {
  const [first] = await db
    .update(users)
    .set({ accessRequestedAt: new Date() })
    .where(and(eq(users.id, userId), isNull(users.accessRequestedAt)))
    .returning({ name: users.name, email: users.email });
  if (!first) return;
  const who = `${escapeHtml(first.name)} (${escapeHtml(first.email)})`;
  void sendEmail(
    env.LEON_ADMINS,
    `Leon : ${first.name} demande un accès`,
    `<p>${who} vient de créer un compte et attend votre accord pour créer son espace.</p>` +
      `<p><a href="${env.BETTER_AUTH_URL}/admin">Autoriser depuis la page Admin</a></p>`,
  ).catch((error) => logError('acces.demande_email', error, { userId }));
}

export type AccessRequest = { id: string; name: string; email: string; requestedAt: Date };

// Les demandes en attente : un compte qui a demandé un espace, sans accord, sans espace, pas supprimé.
export async function pendingAccessRequests(): Promise<AccessRequest[]> {
  const rows = await db
    .select({
      id: users.id,
      name: users.name,
      email: users.email,
      requestedAt: users.accessRequestedAt,
    })
    .from(users)
    .where(
      and(
        isNotNull(users.accessRequestedAt),
        isNull(users.accessApprovedAt),
        isNull(users.deletedAt),
        notExists(db.select({ one: sql`1` }).from(members).where(eq(members.userId, users.id))),
      ),
    )
    .orderBy(asc(users.accessRequestedAt));
  return rows.map((row) => ({ ...row, requestedAt: row.requestedAt ?? new Date() }));
}

// L'accord d'un admin ; la personne est prévenue, dans la langue de son compte. Faux si le compte n'existe pas.
export async function approveAccess(userId: string): Promise<boolean> {
  const [user] = await db
    .update(users)
    .set({ accessApprovedAt: new Date() })
    .where(and(eq(users.id, userId), isNull(users.accessApprovedAt), isNull(users.deletedAt)))
    .returning({ email: users.email, locale: users.locale });
  if (!user) return false;
  const locale = localeOf(user.locale ?? undefined);
  const messages = (await import(`../../../messages/${locale}.json`)).default;
  const t = createTranslator({ locale, messages, namespace: 'onboarding.pending' });
  void sendEmail(
    [user.email],
    t('emailSubject'),
    `<p>${t('emailIntro')}</p><p><a href="${env.BETTER_AUTH_URL}/welcome">${t('emailAction')}</a></p>`,
  ).catch((error) => logError('acces.accord_email', error, { userId }));
  return true;
}
