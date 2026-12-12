import '../lib/zod-jitless';
import { browser, defineBackground } from '#imports';
import { browserStore as store } from '../lib/browser-store';
import { recordExchange, recordRejection } from '../lib/capture';
import { flush } from '../lib/flush';
import { hasConsent, loadSettings, SETTINGS_KEY } from '../lib/settings';

const FLUSH_ALARM = 'leon-flush';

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
    if (alarm.name === FLUSH_ALARM) enqueueTask(() => flush(store));
  });

  browser.runtime.onMessage.addListener((message) => {
    enqueueTask(async () => {
      // Un rejet est seulement noté pour la petite fenêtre : il ne part jamais au serveur.
      if (await recordExchange(store, message)) await flush(store);
      else await recordRejection(store, message);
    });
  });

  // Jeton collé ou changé, reprise après une pause : on n'attend pas la prochaine alarme.
  browser.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && SETTINGS_KEY in changes) enqueueTask(() => flush(store));
  });
});
