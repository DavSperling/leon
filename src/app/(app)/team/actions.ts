'use server';

import { revalidatePath } from 'next/cache';
import { getLocale } from 'next-intl/server';
import { z } from 'zod';
import { localeOf } from '@/i18n/request';
import {
  cancelInvitation,
  invitationToSend,
  renewInvitationLink,
  setInvitationManager,
} from '@/server/auth/members';
import { setFollowed, setSeeAll } from '@/server/auth/organisation';
import { authAttemptAllowed } from '@/server/auth/rate-limit';
import { getSession, requestHeaders, requireUserContext } from '@/server/auth/session';
import { mailConfigured, sendInvitationEmail } from '@/server/email/invitation';
import { isBlockedRecipient } from '@/server/email/resend';
import { env } from '@/server/env';
import { logError } from '@/server/log';

const FamiliesSchema = z.array(z.string().max(20)).max(20);

// Ce que le lecteur suit d'une personne sous lui ; setFollowed vérifie qu'elle l'est et ne garde que les familles connues.
export async function setFollowedAction(
  memberId: string,
  families: string[],
): Promise<{ ok: boolean }> {
  const ctx = await requireUserContext();
  const parsed = FamiliesSchema.safeParse(families);
  const ok = parsed.success && (await setFollowed(ctx, memberId, parsed.data));
  if (ok) revalidatePath('/team');
  return { ok };
}

// Le lecteur lit-il le privé d'une personne sous lui (0057) ; setSeeAll vérifie qu'elle l'est.
export async function setSeeAllAction(memberId: string, on: boolean): Promise<{ ok: boolean }> {
  const ctx = await requireUserContext();
  const ok = z.boolean().safeParse(on).success && (await setSeeAll(ctx, memberId, on));
  if (ok) revalidatePath('/team');
  return { ok };
}

// Annule un lien d'invitation pas encore servi (propriétaire ou administrateur) : l'invité quitte l'organigramme.
export async function cancelInvitationAction(id: string): Promise<{ ok: boolean }> {
  const ctx = await requireUserContext();
  const ok = await cancelInvitation(ctx, id);
  if (ok) revalidatePath('/', 'layout');
  return { ok };
}

// « Renvoyer le lien » d'une invitation en attente : un nouveau lien, l'ancien ne marche plus. null si refusé.
export async function renewInvitationAction(
  id: string,
): Promise<{ url: string; expiresAt: Date } | null> {
  const ctx = await requireUserContext();
  const link = await renewInvitationLink(ctx, id);
  if (!link) return null;
  revalidatePath('/team');
  return {
    url: new URL(`/invitation/${link.token}`, env.BETTER_AUTH_URL).toString(),
    expiresAt: link.expiresAt,
  };
}

// Le manager d'un invité, appliqué à son arrivée (propriétaire ou administrateur).
export async function setInvitationManagerAction(
  id: string,
  managerId: string | null,
): Promise<{ ok: boolean }> {
  const ctx = await requireUserContext();
  const ok = await setInvitationManager(ctx, id, managerId);
  if (ok) revalidatePath('/team');
  return { ok };
}

export type SendInvitationError = 'address' | 'unconfigured' | 'refused' | 'limit' | 'failed';

const AddressSchema = z.email().max(320);
const URL_TOKEN = /\/invitation\/([A-Za-z0-9_-]{43})$/;

// « Envoyer par e-mail » le lien qui vient d'être créé : par le même envoi que la réinitialisation du mot de passe,
// dans la langue de qui l'envoie. Le lien doit être un lien encore utilisable de son organisation, et lui pouvoir
// inviter (members.ts) : Leon n'envoie jamais une adresse choisie par le navigateur. Un serveur sans service d'e-mail
// le dit au lieu de faire semblant.
export async function sendInvitationEmailAction(
  url: string,
  email: string,
): Promise<{ ok: true } | { error: SendInvitationError }> {
  const ctx = await requireUserContext();
  const address = AddressSchema.safeParse(typeof email === 'string' ? email.trim() : email);
  // Une adresse de la démo (resend.ts) ne recevrait rien : le dire plutôt qu'afficher « Envoyé ».
  if (!address.success || isBlockedRecipient(address.data)) return { error: 'address' };
  if (!mailConfigured()) return { error: 'unconfigured' };
  const token = typeof url === 'string' ? URL_TOKEN.exec(url)?.[1] : undefined;
  const invitation = token ? await invitationToSend(ctx, token) : null;
  if (!token || !invitation) return { error: 'refused' };
  if (!(await authAttemptAllowed('invitation', address.data, await requestHeaders(), ctx.userId))) {
    return { error: 'limit' };
  }
  try {
    const session = await getSession();
    await sendInvitationEmail({
      to: address.data,
      // reconstruit ici : seul le secret vient du navigateur
      url: new URL(`/invitation/${token}`, env.BETTER_AUTH_URL).toString(),
      locale: localeOf(await getLocale()),
      organizationName: invitation.organizationName,
      inviterName: session?.user.name ?? '',
      expiresAt: invitation.expiresAt,
    });
  } catch (error) {
    logError('team.invitation_email_failed', error);
    return { error: 'failed' };
  }
  return { ok: true };
}
