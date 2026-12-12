import '../lib/zod-jitless';
import { browser, defineContentScript } from '#imports';
import { forwardCaptureMessage, startCaptureSignal } from '../lib/bridge';
import { browserStore } from '../lib/browser-store';
import { relayIfAllowed } from '../lib/capture';
import { CAPTURE_HOSTS } from '../lib/permissions';

// Monde isolé : dit au script du monde MAIN s'il peut lire les appels, et relaie au service worker les échanges qu'il
// poste.
export default defineContentScript({
  matches: [...CAPTURE_HOSTS],
  runAt: 'document_start',
  main() {
    startCaptureSignal({
      page: window,
      store: browserStore,
      runtimeId: () => browser.runtime?.id,
      onStorageChanged: (listener) => browser.storage.onChanged.addListener(listener),
    });
    window.addEventListener('message', (event) => {
      forwardCaptureMessage(
        event,
        { source: window, origin: window.location.origin },
        (message) => {
          void relayIfAllowed(browserStore, message, (m) => browser.runtime.sendMessage(m));
        },
      );
    });
  },
});
