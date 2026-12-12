import '../lib/zod-jitless';
import { defineContentScript } from '#imports';
import { CAPTURE_ALIVE_EVENT, CAPTURE_MESSAGE_SOURCE } from '../lib/exchange';
import { captureSignal, installFetchInterceptor } from '../lib/intercept';
import { chatgptParser } from '../lib/parsers/chatgpt';
import { createClaudeAiParser } from '../lib/parsers/claude-ai';
import { CAPTURE_HOSTS } from '../lib/permissions';

// Monde MAIN, avant les scripts du site : enveloppe fetch tout de suite, mais ne copie ni n'analyse rien tant que le
// script isolé ne lui a pas dit que tout est réuni ({ capture: true }), et s'arrête dès qu'il dit le contraire ou qu'il
// n'est plus là. Actif, observe les appels de complétion (pour claude.ai, l'envoi et le flux de la réponse), n'écrit
// jamais dans la page. Poste vers sa propre origine un échange ({ exchange }) ou un rejet sans contenu
// ({ rejection: { site, reason } }).
// La page peut forger le signal et la preuve de vie : elle ne ferait lire à ce script que ses propres appels, dans sa
// propre page, et rien ne sort sans relayIfAllowed ni la revérification du fond.
export default defineContentScript({
  matches: [...CAPTURE_HOSTS],
  world: 'MAIN',
  runAt: 'document_start',
  main() {
    // Zod range sa configuration (jitless compris) sur globalThis, ici la fenêtre du site : on la retire avant ses
    // scripts, pour que le Zod du site ne la reprenne pas. Notre Zod garde sa référence, lue à l'import.
    delete (globalThis as { __zod_globalConfig?: unknown }).__zod_globalConfig;
    // Prises au démarrage : la page ne peut pas les avoir remplacées avant.
    const dispatch = window.dispatchEvent.bind(window);
    const PageEvent = Event;
    const setActive = installFetchInterceptor(
      window,
      () => [createClaudeAiParser(), chatgptParser],
      (message) =>
        window.postMessage({ source: CAPTURE_MESSAGE_SOURCE, ...message }, window.location.origin),
      // Le script isolé l'annule tant qu'il est là et que son extension vit.
      () => !dispatch(new PageEvent(CAPTURE_ALIVE_EVENT, { cancelable: true })),
    );
    window.addEventListener('message', (event) => {
      const capture = captureSignal(event, { source: window, origin: window.location.origin });
      if (capture !== null) setActive(capture);
    });
    // L'ordre de chargement des deux scripts n'est pas garanti : on demande l'état.
    window.postMessage({ source: CAPTURE_MESSAGE_SOURCE, ready: true }, window.location.origin);
  },
});
