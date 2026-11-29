import { browser, defineBackground } from '#imports';
import { ViewerProfileSchema } from '../../src/capture/api-contract';
import { getMe, postIngest } from '../lib/api';
import { browserStore as store } from '../lib/browser-store';
import { recordExchange, recordRejection } from '../lib/capture';
import type { Site } from '../lib/exchange';
import {
  countPending,
  flushOutbox,
  forgetOutboxOnTokenChange,
  noteAccount,
  type OutboxAccount,
} from '../lib/outbox';
import {
  type CaptureStatus,
  canCapture,
  hasConsent,
  loadSettings,
  refreshAccount,
  SETTINGS_KEY,
  saveStatus,
} from '../lib/settings';

const FLUSH_ALARM = 'leon-flush';

// Compte du jeton selon /me, collé ou non : noté pour le tampon et pour l'affichage ; null si la réponse est illisible.
async function accountOf(response: Response, token: string): Promise<OutboxAccount | null> {
  const me = ViewerProfileSchema.safeParse(await response.json().catch(() => null));
  if (!me.success) return null;
  const { userId, tenantId, organizationName, email } = me.data;
  await noteAccount(store, token, { userId, tenantId });
  await refreshAccount(store, token, { space: organizationName, email });
  return { userId, tenantId };
}

// Tampon vide : rien à envoyer, on vérifie quand même que le jeton est accepté.
async function probeConnection(token: string): Promise<CaptureStatus['connection']> {
  try {
    const response = await getMe(token);
    if (response.ok) {
      await accountOf(response, token);
      return 'connected';
    }
    return response.status === 401 ? 'unauthorized' : 'unreachable';
  } catch {
    return 'unreachable';
  }
}

// Le tampon suit le jeton. Seul un refus du jeton tranche sans compte ; une panne passagère rend false et laisse la
// décision à l'alarme suivante.
function settleOwner(token: string | null): Promise<boolean> {
  return forgetOutboxOnTokenChange(store, token, async (next) => {
    const response = await getMe(next).catch(() => null);
    if (response?.ok) return accountOf(response, next);
    return response?.status === 401 ? null : undefined;
  });
}

async function flush(): Promise<void> {
  const settings = await loadSettings(store);
  const { token } = settings;
  // Tout envoi passe ici, après le changement de jeton : rien de l'ancien tampon ne part avec le nouveau.
  const settled = await settleOwner(token);
  const pending = await countPending(store);
  if (!settled) {
    await saveStatus(store, { connection: 'unreachable', pending });
    return;
  }
  if (token === null) {
    await saveStatus(store, { connection: 'not_configured', pending });
    return;
  }
  // Pause et sites coupés valent aussi pour ce qui attend déjà en tampon (les tampons ne contiennent que des sites de capture).
  const sent = await flushOutbox(
    store,
    (payload) => postIngest(token, payload),
    (payload) => canCapture(settings, payload.source.kind as Site),
  );
  const connection = sent === 'unknown' ? await probeConnection(token) : sent;
  await saveStatus(store, { connection, pending: await countPending(store) });
}

// Un seul traitement à la fois : le tampon et l'état sont lus puis réécrits.
let queue: Promise<void> = Promise.resolve();
function enqueueTask(task: () => Promise<void>): void {
  queue = queue.then(task).catch((error) => {
    console.error('Leon : échec du service worker', error instanceof Error ? error.name : 'erreur');
  });
}

export default defineBackground(() => {
  browser.runtime.onInstalled.addListener(() => {
    enqueueTask(async () => {
      // À l'installation comme à la mise à jour : sans accord sur le texte actuel, l'écran de consentement s'ouvre.
      if (!hasConsent(await loadSettings(store))) await browser.runtime.openOptionsPage();
    });
  });

  browser.alarms.create(FLUSH_ALARM, { periodInMinutes: 1 });
  browser.alarms.onAlarm.addListener((alarm) => {
    if (alarm.name === FLUSH_ALARM) enqueueTask(flush);
  });

  browser.runtime.onMessage.addListener((message) => {
    enqueueTask(async () => {
      // Le tampon suit le jeton avant d'accueillir l'échange : capté avec un nouveau jeton, l'échange n'est pas vidé
      // avec le tampon de l'ancien.
      await settleOwner((await loadSettings(store)).token);
      // Un rejet est seulement noté pour la petite fenêtre : il ne part jamais au serveur.
      if (await recordExchange(store, message)) await flush();
      else await recordRejection(store, message);
    });
  });

  // Jeton collé ou changé, reprise après une pause : on n'attend pas la prochaine alarme.
  browser.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && SETTINGS_KEY in changes) enqueueTask(flush);
  });
});
