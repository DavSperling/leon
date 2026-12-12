import { describe, expect, it, vi } from 'vitest';
import { forwardCaptureMessage, startCaptureSignal } from './bridge';
import { CAPTURE_ALIVE_EVENT, CAPTURE_MESSAGE_SOURCE, type CapturedExchange } from './exchange';
import { createMemoryStore } from './memory-store';
import { OUTBOX_KEY } from './outbox';
import {
  CONSENT_VERSION,
  type KeyValueStore,
  SETTINGS_KEY,
  type Settings,
  STATUS_KEY,
  saveSettings,
  saveStatus,
} from './settings';

const pageWindow = { name: 'page' };
const expected = { source: pageWindow, origin: 'https://claude.ai' };
const exchange: CapturedExchange = {
  site: 'claude_ai',
  conversationId: 'conv-1',
  title: null,
  user: { messageId: 'u-1', text: 'Bonjour', ts: '2026-10-13T09:30:00.000Z' },
  assistant: { messageId: 'a-1', text: 'Bonjour !', ts: '2026-10-13T09:30:00.000Z' },
};
const validEvent = {
  source: pageWindow,
  origin: 'https://claude.ai',
  data: { source: CAPTURE_MESSAGE_SOURCE, exchange },
};

describe('forwardCaptureMessage', () => {
  it('relaie un message valide de la page', () => {
    const send = vi.fn();
    expect(forwardCaptureMessage(validEvent, expected, send)).toBe(true);
    expect(send).toHaveBeenCalledWith({ type: 'leon/exchange', exchange });
  });

  it('relaie un très long message coupé à 200 000 caractères', () => {
    const send = vi.fn();
    const long = { ...exchange, assistant: { ...exchange.assistant, text: 'a'.repeat(250_000) } };
    const event = { ...validEvent, data: { source: CAPTURE_MESSAGE_SOURCE, exchange: long } };
    expect(forwardCaptureMessage(event, expected, send)).toBe(true);
    expect(send.mock.calls[0]?.[0].exchange.assistant.text).toHaveLength(200_000);
  });

  it.each([
    ['venu d’une autre fenêtre', { ...validEvent, source: { name: 'iframe' } }],
    ['venu d’une autre origine', { ...validEvent, origin: 'https://evil.example' }],
    ['sans source leon-capture', { ...validEvent, data: { exchange } }],
    ['avec une autre source', { ...validEvent, data: { source: 'autre', exchange } }],
    [
      'hors schéma',
      {
        ...validEvent,
        data: { source: CAPTURE_MESSAGE_SOURCE, exchange: { ...exchange, site: 'gemini' } },
      },
    ],
    [
      'au texte vide',
      {
        ...validEvent,
        data: {
          source: CAPTURE_MESSAGE_SOURCE,
          exchange: { ...exchange, user: { ...exchange.user, text: '' } },
        },
      },
    ],
    [
      'd’un autre site que la page',
      {
        ...validEvent,
        data: { source: CAPTURE_MESSAGE_SOURCE, exchange: { ...exchange, site: 'chatgpt' } },
      },
    ],
    ['sans données', { ...validEvent, data: null }],
  ])('refuse un message %s', (_label, event) => {
    const send = vi.fn();
    expect(forwardCaptureMessage(event, expected, send)).toBe(false);
    expect(send).not.toHaveBeenCalled();
  });

  it('relaie un rejet de la page avec son site et sa raison, et rien d’autre', () => {
    const send = vi.fn();
    const rejection = { site: 'claude_ai', reason: 'format', text: 'CONTENU-CACHE' };
    const event = { ...validEvent, data: { source: CAPTURE_MESSAGE_SOURCE, rejection } };
    expect(forwardCaptureMessage(event, expected, send)).toBe(true);
    expect(send).toHaveBeenCalledExactlyOnceWith({
      type: 'leon/rejection',
      site: 'claude_ai',
      reason: 'format',
    });
  });

  it.each([
    ['à la raison inconnue', { site: 'claude_ai', reason: 'autre' }],
    ['sans site', { reason: 'format' }],
    ['d’un autre site que la page', { site: 'chatgpt', reason: 'format' }],
  ])('refuse un rejet %s', (_label, rejection) => {
    const send = vi.fn();
    const event = { ...validEvent, data: { source: CAPTURE_MESSAGE_SOURCE, rejection } };
    expect(forwardCaptureMessage(event, expected, send)).toBe(false);
    expect(send).not.toHaveBeenCalled();
  });

  it('refuse un rejet venu d’une autre origine', () => {
    const send = vi.fn();
    const rejection = { site: 'claude_ai', reason: 'format' };
    const event = {
      ...validEvent,
      origin: 'https://evil.example',
      data: { source: CAPTURE_MESSAGE_SOURCE, rejection },
    };
    expect(forwardCaptureMessage(event, expected, send)).toBe(false);
    expect(send).not.toHaveBeenCalled();
  });
});

describe('startCaptureSignal', () => {
  const ORIGIN = 'https://claude.ai';
  // Un jeton inventé, au bon format.
  const ALLOWED: Partial<Settings> = {
    token: `leon_${'a'.repeat(43)}`,
    consentAt: '2026-12-08T09:00:00.000Z',
    consentVersion: CONSENT_VERSION,
  };
  type Listener = (event: Event) => void;
  type StorageListener = (changes: Record<string, unknown>, area: string) => void;

  // La fenêtre de la page vue du script isolé : ses écouteurs, et ce qu'il y poste (avec, pour chaque envoi, si la
  // preuve de vie avait déjà sa réponse).
  function start({
    settings,
    store = createMemoryStore(),
    origin = ORIGIN,
    extensionGone = false,
  }: {
    settings?: Partial<Settings>;
    store?: KeyValueStore;
    origin?: string;
    // Vrai pour un script resté dans la page après le retrait ou le rechargement de l'extension : plus de runtime.id.
    extensionGone?: boolean;
  } = {}) {
    const listeners = new Map<string, Listener[]>();
    const posted: Array<{ message: unknown; targetOrigin: string; aliveFirst: boolean }> = [];
    const page = {
      location: { origin },
      addEventListener: (type: string, listener: Listener) => {
        listeners.set(type, [...(listeners.get(type) ?? []), listener]);
      },
      postMessage: (message: unknown, targetOrigin: string) => {
        posted.push({ message, targetOrigin, aliveFirst: listeners.has(CAPTURE_ALIVE_EVENT) });
      },
    };
    let onChanged: StorageListener = () => {};
    const ready = (async () => {
      if (settings) await saveSettings(store, settings);
      startCaptureSignal({
        page,
        store,
        runtimeId: () => (extensionGone ? undefined : 'id-de-l-extension'),
        onStorageChanged: (listener) => {
          onChanged = listener;
        },
      });
    })();
    const fire = (type: string, event: unknown) => {
      for (const listener of listeners.get(type) ?? []) listener(event as Event);
    };
    const said = () => posted.map(({ message }) => message);
    return {
      page,
      posted,
      fire,
      said,
      ready,
      changed: (...args: Parameters<StorageListener>) => onChanged(...args),
    };
  }

  const settle = () => new Promise((resolve) => setTimeout(resolve, 10));
  const signal = (capture: boolean) => ({ source: CAPTURE_MESSAGE_SOURCE, capture });

  // Une page gardée dans le cache du navigateur a pu manquer le changement : rien ne lui rejoue l'événement du stockage.
  it('redit l’état au retour de la page (« pageshow »), sans événement du stockage', async () => {
    const store = createMemoryStore();
    const { fire, said, ready } = start({ settings: ALLOWED, store });
    await ready;
    await vi.waitFor(() => expect(said()).toEqual([signal(true)]));
    await saveSettings(store, { paused: true });
    fire('pageshow', {});
    await vi.waitFor(() => expect(said()).toEqual([signal(true), signal(false)]));
  });

  it('dit l’état au démarrage, vers sa propre origine : vrai quand tout est réuni', async () => {
    const { posted, ready } = start({ settings: ALLOWED });
    await ready;
    await vi.waitFor(() => expect(posted).toHaveLength(1));
    expect(posted[0]).toEqual({ message: signal(true), targetOrigin: ORIGIN, aliveFirst: true });
  });

  it.each([
    ['sans accord', { ...ALLOWED, consentAt: null }],
    [
      'avec un accord sur un texte plus ancien',
      { ...ALLOWED, consentVersion: CONSENT_VERSION - 1 },
    ],
    ['sans jeton', { ...ALLOWED, token: null }],
    ['en pause', { ...ALLOWED, paused: true }],
    ['le site coupé', { ...ALLOWED, sites: { claude_ai: false, chatgpt: true } }],
  ])('dit faux %s', async (_label, settings) => {
    const { said, ready } = start({ settings });
    await ready;
    await vi.waitFor(() => expect(said()).toEqual([signal(false)]));
  });

  it('juge le site de la page : sur chatgpt.com, seul compte l’interrupteur de ChatGPT', async () => {
    const { said, ready } = start({
      origin: 'https://chatgpt.com',
      settings: { ...ALLOWED, sites: { claude_ai: false, chatgpt: true } },
    });
    await ready;
    await vi.waitFor(() => expect(said()).toEqual([signal(true)]));
  });

  it.each([
    [
      'que le magasin ne rend pas',
      {
        get: async () => {
          throw new Error('stockage indisponible');
        },
        set: async () => {},
      },
    ],
    ['hors schéma', { get: async () => ({ paused: 'oui' }), set: async () => {} }],
    [
      'lisibles, mais un état de la connexion hors schéma',
      {
        get: async (key: string) => (key === STATUS_KEY ? { connection: 'peut-être' } : ALLOWED),
        set: async () => {},
      },
    ],
  ])('dit faux avec des réglages illisibles (%s)', async (_label, store) => {
    const { said } = start({ store });
    await vi.waitFor(() => expect(said()).toEqual([signal(false)]));
  });

  it('redit l’état à chaque « ready » de la page elle-même', async () => {
    const { page, fire, said, ready } = start({ settings: ALLOWED });
    await ready;
    await vi.waitFor(() => expect(said()).toHaveLength(1));
    const readyEvent = {
      source: page,
      origin: ORIGIN,
      data: { source: CAPTURE_MESSAGE_SOURCE, ready: true },
    };
    fire('message', readyEvent);
    await vi.waitFor(() => expect(said()).toHaveLength(2));
    fire('message', readyEvent);
    await vi.waitFor(() => expect(said()).toEqual([signal(true), signal(true), signal(true)]));
  });

  it.each([
    ['d’une autre fenêtre', { source: { name: 'iframe' } }],
    ['d’une autre origine', { origin: 'https://evil.example' }],
    ['sans « ready »', { data: { source: CAPTURE_MESSAGE_SOURCE } }],
    ['au « ready » en chaîne', { data: { source: CAPTURE_MESSAGE_SOURCE, ready: 'true' } }],
    ['d’une autre source', { data: { source: 'autre', ready: true } }],
    ['qui est son propre signal', { data: signal(true) }],
    ['sans données', { data: null }],
  ])('ne répond pas à un « ready » %s', async (_label, other) => {
    const { page, fire, said, ready } = start({ settings: ALLOWED });
    await ready;
    await vi.waitFor(() => expect(said()).toHaveLength(1));
    fire('message', {
      source: page,
      origin: ORIGIN,
      data: { source: CAPTURE_MESSAGE_SOURCE, ready: true },
      ...other,
    });
    await settle();
    expect(said()).toHaveLength(1);
  });

  it('redit l’état quand les réglages changent, dans le stockage local seulement, pas pour une autre clé', async () => {
    const store = createMemoryStore();
    const { said, changed, ready } = start({ store, settings: ALLOWED });
    await ready;
    await vi.waitFor(() => expect(said()).toEqual([signal(true)]));
    await saveSettings(store, { paused: true });
    changed({ [OUTBOX_KEY]: {} }, 'local');
    changed({ [SETTINGS_KEY]: {} }, 'sync');
    changed({ [STATUS_KEY]: {} }, 'sync');
    await settle();
    expect(said()).toEqual([signal(true)]);
    changed({ [SETTINGS_KEY]: {} }, 'local');
    await vi.waitFor(() => expect(said()).toEqual([signal(true), signal(false)]));
  });

  it('un jeton que Leon refuse : faux au démarrage, vrai quand le refus est levé, faux quand il revient', async () => {
    const store = createMemoryStore();
    await saveStatus(store, { connection: 'unauthorized' });
    const { said, changed, ready } = start({ store, settings: ALLOWED });
    await ready;
    await vi.waitFor(() => expect(said()).toEqual([signal(false)]));
    // « Se connecter » remet l'état à « unknown » ; l'arrière-plan, qui rappelle Leon chaque minute, écrit le sien.
    await saveStatus(store, { connection: 'unknown' });
    changed({ [STATUS_KEY]: {} }, 'local');
    await vi.waitFor(() => expect(said()).toEqual([signal(false), signal(true)]));
    await saveStatus(store, { connection: 'unauthorized' });
    changed({ [STATUS_KEY]: {} }, 'local');
    await vi.waitFor(() => expect(said()).toEqual([signal(false), signal(true), signal(false)]));
  });

  it.each(['connected', 'unreachable', 'unknown', 'not_configured'] as const)(
    'seul le refus du jeton coupe la lecture : vrai quand l’état de la connexion est « %s »',
    async (connection) => {
      const store = createMemoryStore();
      await saveStatus(store, { connection });
      const { said, ready } = start({ store, settings: ALLOWED });
      await ready;
      await vi.waitFor(() => expect(said()).toEqual([signal(true)]));
    },
  );

  it.each([
    ['la dernière finit la première', [1, 0]],
    ['la première finit la première', [0, 1]],
  ])('deux lectures croisées : seule la dernière lancée parle (%s)', async (_label, order) => {
    // Le magasin rend les réglages quand le test le dit : la première lecture voit la capture permise, la seconde
    // la pause. L'état de la connexion, lui, répond tout de suite (aucun refus).
    const answers: Array<(value: unknown) => void> = [];
    const store: KeyValueStore = {
      get: (key) =>
        key === SETTINGS_KEY
          ? new Promise((resolve) => answers.push(resolve))
          : Promise.resolve(undefined),
      set: async () => {},
    };
    const { said, changed } = start({ store });
    changed({ [SETTINGS_KEY]: {} }, 'local');
    expect(answers).toHaveLength(2);
    const values = [ALLOWED, { ...ALLOWED, paused: true }];
    for (const index of order) answers[index]?.(values[index]);
    await settle();
    expect(said()).toEqual([signal(false)]);
  });

  it('annule la preuve de vie tant que l’extension vit, avant le premier signal', async () => {
    const { fire, posted, ready } = start({ settings: ALLOWED });
    await ready;
    const preventDefault = vi.fn();
    fire(CAPTURE_ALIVE_EVENT, { preventDefault });
    expect(preventDefault).toHaveBeenCalledOnce();
    await vi.waitFor(() => expect(posted).toHaveLength(1));
    expect(posted[0]?.aliveFirst).toBe(true);
  });

  it('laisse passer la preuve de vie quand l’extension n’est plus là (retirée ou rechargée)', async () => {
    const { fire, ready } = start({ settings: ALLOWED, extensionGone: true });
    await ready;
    const preventDefault = vi.fn();
    fire(CAPTURE_ALIVE_EVENT, { preventDefault });
    expect(preventDefault).not.toHaveBeenCalled();
  });
});
