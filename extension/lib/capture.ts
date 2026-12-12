import { z } from 'zod';
import {
  CapturedExchangeSchema,
  CaptureRejectionSchema,
  type RuntimeMessage,
  siteOfMessage,
} from './exchange';
import { enqueuePayload } from './outbox';
import {
  canCapture,
  captureAllowed,
  type KeyValueStore,
  loadSettings,
  loadStatus,
  saveStatus,
} from './settings';
import { exchangeToPayload } from './to-payload';

const ExchangeMessageSchema = z.object({
  type: z.literal('leon/exchange'),
  exchange: CapturedExchangeSchema,
});

const RejectionMessageSchema = CaptureRejectionSchema.extend({
  type: z.literal('leon/rejection'),
});

// Rien ne quitte la page sans accord : consentement, jeton que Leon n'a pas refusé, pas de pause, site actif (C13). Un
// rejet passe la même porte. Réglages ou état illisibles : rien ne passe.
// Service worker sans écouteur ou extension rechargée : l'échange est perdu, la page n'en sait rien.
export async function relayIfAllowed(
  store: KeyValueStore,
  message: RuntimeMessage,
  send: (message: RuntimeMessage) => Promise<unknown>,
): Promise<void> {
  try {
    if (await captureAllowed(store, siteOfMessage(message))) await send(message);
  } catch {}
}

// Seconde ligne de défense : le script isolé a déjà contrôlé, mais les réglages ont pu changer.
// L'élément porte la marque du jeton de ces mêmes réglages : il ne partira qu'avec lui.
// Renvoie vrai quand un élément a été mis en tampon.
export async function recordExchange(store: KeyValueStore, message: unknown): Promise<boolean> {
  const parsed = ExchangeMessageSchema.safeParse(message);
  if (!parsed.success) return false;
  const { exchange } = parsed.data;
  const settings = await loadSettings(store);
  // canCapture exige déjà un jeton ; le second test le dit à TypeScript.
  if (!canCapture(settings, exchange.site) || settings.token === null) return false;
  const payload = exchangeToPayload(exchange);
  if (payload === null) return false;
  await enqueuePayload(store, settings.token, payload);
  const { lastCaptureAt } = await loadStatus(store);
  await saveStatus(store, {
    lastCaptureAt: { ...lastCaptureAt, [exchange.site]: new Date().toISOString() },
  });
  return true;
}

// Un rejet n'est jamais envoyé au serveur : il est noté pour la petite fenêtre (site, raison, heure), derrière la
// même porte qu'un échange. Renvoie vrai quand il a été noté.
export async function recordRejection(store: KeyValueStore, message: unknown): Promise<boolean> {
  const parsed = RejectionMessageSchema.safeParse(message);
  if (!parsed.success) return false;
  const { site, reason } = parsed.data;
  if (!canCapture(await loadSettings(store), site)) return false;
  const { lastRejection } = await loadStatus(store);
  await saveStatus(store, {
    lastRejection: { ...lastRejection, [site]: { reason, at: new Date().toISOString() } },
  });
  return true;
}
