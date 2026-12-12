import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { CAPTURE_MESSAGE_SOURCE } from './exchange';
import { createMemoryStore } from './memory-store';
import { CONSENT_VERSION, type Settings, STATUS_KEY, saveSettings, saveStatus } from './settings';

// Les deux scripts de contenu tels quels, sur une même fenêtre : le script de la page (monde MAIN) et le script isolé.
// Rien d'autre que la forme des messages qu'ils se postent ne les relie : ce test la tient des deux côtés.
const ORIGIN = 'https://chatgpt.com';
const fixture = (name: string) =>
  readFileSync(new URL(`./parsers/fixtures/${name}`, import.meta.url), 'utf8');
// Un jeton inventé, au bon format.
const ALLOWED: Partial<Settings> = {
  token: `leon_${'a'.repeat(43)}`,
  consentAt: '2026-12-08T09:00:00.000Z',
  consentVersion: CONSENT_VERSION,
};
const settle = () => new Promise((resolve) => setTimeout(resolve, 20));

// La fenêtre de chatgpt.com : un message posté vers sa propre origine arrive plus tard, avec elle pour source ; son
// réseau rend l'échange ChatGPT réel.
function chatgptPage() {
  const posted: Array<Record<string, unknown>> = [];
  const page = Object.assign(new EventTarget(), {
    location: { origin: ORIGIN },
    fetch: (async () =>
      new Response(fixture('chatgpt-reel.sse'), {
        headers: { 'content-type': 'text/event-stream; charset=utf-8' },
      })) as typeof fetch,
    postMessage(data: Record<string, unknown>, targetOrigin: string) {
      posted.push(data);
      if (targetOrigin !== ORIGIN) return;
      const event = Object.assign(new Event('message'), { data, origin: ORIGIN, source: page });
      setTimeout(() => page.dispatchEvent(event));
    },
  });
  return { page, posted };
}

// Charge les deux scripts dans l'ordre donné ; le second arrive après les messages du premier, que personne n'a donc
// entendus.
async function load(
  order: ReadonlyArray<'page' | 'isolated'>,
  { settings = ALLOWED, extensionGone = false, refused = false } = {},
) {
  vi.resetModules();
  const { page, posted } = chatgptPage();
  vi.stubGlobal('window', page);
  const store = createMemoryStore();
  await saveSettings(store, settings);
  // Leon a refusé le jeton (« Disconnect » dans ses Réglages) : l'arrière-plan l'a noté.
  if (refused) await saveStatus(store, { connection: 'unauthorized' });
  const sendMessage = vi.fn(async (_message: unknown) => {});
  // L'écouteur que le script isolé pose sur le stockage : le navigateur l'appelle à chaque écriture.
  let onChanged = (_changes: Record<string, unknown>, _area: string) => {};
  vi.doMock('#imports', () => ({
    defineContentScript: (definition: unknown) => definition,
    browser: {
      // Plus de runtime.id dans un script resté dans la page après le retrait ou le rechargement de l'extension.
      runtime: { id: extensionGone ? undefined : 'id-de-l-extension', sendMessage },
      storage: {
        onChanged: {
          addListener: (listener: typeof onChanged) => {
            onChanged = listener;
          },
        },
      },
    },
  }));
  vi.doMock('./browser-store', () => ({ browserStore: store }));
  const scripts = {
    page: () => import('../entrypoints/network-capture.content'),
    isolated: () => import('../entrypoints/bridge.content'),
  };
  for (const name of order) {
    (await scripts[name]()).default.main(undefined as never);
    await settle();
  }
  // La page envoie un message sur ChatGPT et lit toute la réponse.
  const chat = () =>
    page
      .fetch(`${ORIGIN}/backend-api/f/conversation`, {
        method: 'POST',
        body: fixture('chatgpt-reel-request.json'),
      })
      .then((response) => response.text());
  const stored = (key: string) => onChanged({ [key]: {} }, 'local');
  return { posted, sendMessage, chat, store, stored };
}

afterEach(() => {
  vi.doUnmock('#imports');
  vi.doUnmock('./browser-store');
  vi.unstubAllGlobals();
});

describe('les deux scripts de contenu ensemble', () => {
  it.each([
    ['le script de la page d’abord', ['page', 'isolated']],
    ['le script isolé d’abord', ['isolated', 'page']],
  ] as const)('%s : l’échange réel arrive au service worker', async (_label, order) => {
    const { chat, sendMessage } = await load(order);
    await chat();
    await vi.waitFor(() => expect(sendMessage).toHaveBeenCalledOnce());
    expect(sendMessage.mock.calls[0]?.[0]).toMatchObject({
      type: 'leon/exchange',
      exchange: { site: 'chatgpt', assistant: { text: 'Comptez dix jours, pas moins.' } },
    });
  });

  it('retire de la page la configuration de Zod, que le script de la page garde en jitless', async () => {
    await load(['page']);
    expect('__zod_globalConfig' in globalThis).toBe(false);
    expect(z.config().jitless).toBe(true);
  });

  it('l’extension retirée ou rechargée : le script de la page se coupe, rien n’est posté', async () => {
    const { chat, posted, sendMessage } = await load(['page', 'isolated'], {
      extensionGone: true,
    });
    await chat();
    await settle();
    expect(posted.some((message) => 'exchange' in message)).toBe(false);
    expect(sendMessage).not.toHaveBeenCalled();
  });

  it('sans accord : seul « capture: false » est dit, et rien n’est lu', async () => {
    const { chat, posted, sendMessage } = await load(['page', 'isolated'], {
      settings: { ...ALLOWED, consentAt: null },
    });
    await chat();
    await settle();
    expect(posted).toEqual([
      { source: CAPTURE_MESSAGE_SOURCE, ready: true },
      { source: CAPTURE_MESSAGE_SOURCE, capture: false },
    ]);
    expect(sendMessage).not.toHaveBeenCalled();
  });

  it('jeton refusé par Leon : seul « capture: false » est dit, et rien n’est lu', async () => {
    const { chat, posted, sendMessage } = await load(['page', 'isolated'], { refused: true });
    await chat();
    await settle();
    expect(posted).toEqual([
      { source: CAPTURE_MESSAGE_SOURCE, ready: true },
      { source: CAPTURE_MESSAGE_SOURCE, capture: false },
    ]);
    expect(sendMessage).not.toHaveBeenCalled();
  });

  it('« Disconnect » pendant qu’un onglet capte : l’échange suivant n’est plus lu', async () => {
    const { chat, posted, sendMessage, store, stored } = await load(['page', 'isolated']);
    await chat();
    await vi.waitFor(() => expect(sendMessage).toHaveBeenCalledOnce());
    // L'arrière-plan note le refus de Leon, et le navigateur prévient le script isolé.
    await saveStatus(store, { connection: 'unauthorized' });
    stored(STATUS_KEY);
    await settle();
    await chat();
    await settle();
    expect(posted.filter((message) => 'exchange' in message)).toHaveLength(1);
    expect(posted.at(-1)).toEqual({ source: CAPTURE_MESSAGE_SOURCE, capture: false });
    expect(sendMessage).toHaveBeenCalledOnce();
  });
});
