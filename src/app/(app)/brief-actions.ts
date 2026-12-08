'use server';

import { getLocale } from 'next-intl/server';
import { z } from 'zod';
import type { Locale } from '@/i18n/request';
import { BRIEF_KEY } from '@/lib/brief';
import { declineBrief, type PrepareResult, prepareBrief } from '@/server/agenda/briefs';
import { requireUserContext } from '@/server/auth/session';
import { logError } from '@/server/log';

// La fenêtre du brief et la grande fenêtre du calendrier : « Préparer » (ou « Refaire ») et « Pas besoin ». Points
// d'entrée publics : seule une clé de rendez-vous passe, retrouvée parmi les siens côté serveur ; une panne ne sort
// qu'en code. Aucun revalidatePath : la fenêtre tient sa liste, et rafraîchit la page quand un brief est prêt.

const KeySchema = z.string().regex(BRIEF_KEY);

export async function prepareBriefAction(
  key: string,
): Promise<PrepareResult | { error: 'invalide' | 'echec' }> {
  const ctx = await requireUserContext();
  const parsed = KeySchema.safeParse(key);
  if (!parsed.success) return { error: 'invalide' };
  try {
    // la langue de la page est celle de son compte quand elle en a choisi une (i18n/request.ts)
    const locale: Locale = (await getLocale()) === 'en' ? 'en' : 'fr';
    return await prepareBrief(ctx, parsed.data, locale);
  } catch (error) {
    logError('brief.preparation', error, { userId: ctx.userId });
    return { error: 'echec' };
  }
}

export async function declineBriefAction(key: string): Promise<{ ok: boolean }> {
  const ctx = await requireUserContext();
  const parsed = KeySchema.safeParse(key);
  if (!parsed.success) return { ok: false };
  try {
    await declineBrief(ctx, parsed.data);
    return { ok: true };
  } catch (error) {
    logError('brief.pas_besoin', error, { userId: ctx.userId });
    return { ok: false };
  }
}
