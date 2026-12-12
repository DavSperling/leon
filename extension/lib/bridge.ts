import { z } from 'zod';
import {
  CAPTURE_ALIVE_EVENT,
  CAPTURE_MESSAGE_SOURCE,
  CapturedExchangeSchema,
  CaptureRejectionSchema,
  type RuntimeMessage,
  type Site,
  siteOfMessage,
} from './exchange';
import {
  canCapture,
  type KeyValueStore,
  loadSettings,
  loadStatus,
  SETTINGS_KEY,
  STATUS_KEY,
} from './settings';

// Un échange, ou un rejet (site et raison, rien d'autre : le schéma retire les clés en trop).
const CaptureMessageSchema = z.union([
  z.object({ source: z.literal(CAPTURE_MESSAGE_SOURCE), exchange: CapturedExchangeSchema }),
  z.object({ source: z.literal(CAPTURE_MESSAGE_SOURCE), rejection: CaptureRejectionSchema }),
]);

// Le script de la page demande l'état : l'ordre de chargement des deux scripts n'est pas garanti.
const ReadyMessageSchema = z.object({
  source: z.literal(CAPTURE_MESSAGE_SOURCE),
  ready: z.literal(true),
});

// Le site de l'échange doit être celui de la page : un script de chatgpt.com ne fait pas passer un échange claude_ai.
const SITE_BY_ORIGIN: Record<string, Site> = {
  'https://claude.ai': 'claude_ai',
  'https://chatgpt.com': 'chatgpt',
};

// Monde isolé : ne relaie au service worker qu'un message posté par la page elle-même, conforme au schéma.
export function forwardCaptureMessage(
  event: { source: unknown; origin: string; data: unknown },
  expected: { source: unknown; origin: string },
  send: (message: RuntimeMessage) => void,
): boolean {
  if (event.source !== expected.source || event.origin !== expected.origin) return false;
  const parsed = CaptureMessageSchema.safeParse(event.data);
  if (!parsed.success) return false;
  const message: RuntimeMessage =
    'exchange' in parsed.data
      ? { type: 'leon/exchange', exchange: parsed.data.exchange }
      : { type: 'leon/rejection', ...parsed.data.rejection };
  if (siteOfMessage(message) !== SITE_BY_ORIGIN[expected.origin]) return false;
  send(message);
  return true;
}

// Monde isolé : dit au script de la page s'il peut lire les appels ({ source, capture }), c'est-à-dire si tout est réuni
// (accord, jeton que Leon n'a pas refusé, pas de pause, site de la page actif) : au démarrage, à chaque « ready » de la
// page et à chaque écriture des réglages ou de l'état. Réglages ou état illisibles : faux.
export function startCaptureSignal({
  page,
  store,
  runtimeId,
  onStorageChanged,
}: {
  page: {
    location: { origin: string };
    addEventListener(type: string, listener: (event: Event) => void): void;
    postMessage(message: unknown, targetOrigin: string): void;
  };
  store: KeyValueStore;
  // undefined dans un script resté dans la page après le retrait ou le rechargement de l'extension.
  runtimeId: () => string | undefined;
  onStorageChanged: (listener: (changes: Record<string, unknown>, area: string) => void) => void;
}): void {
  // La preuve de vie, avant le premier signal : annulée tant que l'extension vit.
  page.addEventListener(CAPTURE_ALIVE_EVENT, (event) => {
    if (runtimeId()) event.preventDefault();
  });
  const { origin } = page.location;
  const site = SITE_BY_ORIGIN[origin];
  let latest = 0;
  // Deux lectures des réglages peuvent se croiser : seule la dernière lancée parle.
  async function tell(): Promise<void> {
    const call = ++latest;
    let capture = false;
    try {
      capture =
        site !== undefined &&
        canCapture(await loadSettings(store), site) &&
        // Un jeton que Leon refuse (« Disconnect » dans ses Réglages) ne branche plus rien : on ne lit plus tant que
        // ce refus est noté. flush.ts le garde pendant une panne ; Leon qui accepte le jeton ou un autre jeton le lève.
        (await loadStatus(store)).connection !== 'unauthorized';
    } catch {}
    if (call === latest) page.postMessage({ source: CAPTURE_MESSAGE_SOURCE, capture }, origin);
  }
  page.addEventListener('message', (event) => {
    const { source, origin: from, data } = event as MessageEvent;
    if (source === page && from === origin && ReadyMessageSchema.safeParse(data).success) {
      void tell();
    }
  });
  onStorageChanged((changes, area) => {
    if (area === 'local' && (SETTINGS_KEY in changes || STATUS_KEY in changes)) void tell();
  });
  void tell();
}
