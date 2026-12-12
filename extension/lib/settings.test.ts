import { describe, expect, it } from 'vitest';
import { createMemoryStore } from './memory-store';
import {
  type CaptureStatus,
  CONSENT_VERSION,
  canCapture,
  captureAllowed,
  hasConsent,
  loadSettings,
  loadStatus,
  refreshAccount,
  rejectionToShow,
  SETTINGS_KEY,
  type Settings,
  STATUS_KEY,
  saveSettings,
  saveStatus,
  saveToken,
} from './settings';

const CONSENTED: Settings = {
  token: null,
  account: null,
  signedIn: false,
  consentAt: '2026-10-13T09:00:00.000Z',
  consentVersion: CONSENT_VERSION,
  sites: { claude_ai: true, chatgpt: true },
  paused: false,
};
const CONFIGURED: Settings = { ...CONSENTED, token: 'leon_jeton-invente' };

describe('loadSettings', () => {
  it('renvoie les défauts sur un magasin vide', async () => {
    expect(await loadSettings(createMemoryStore())).toEqual({
      token: null,
      account: null,
      signedIn: false,
      consentAt: null,
      consentVersion: 0,
      sites: { claude_ai: true, chatgpt: true },
      paused: false,
    });
  });

  it('lit un réglage enregistré avant le compte : ni account ni signedIn', async () => {
    const store = createMemoryStore();
    await store.set(SETTINGS_KEY, {
      token: 'leon_jeton-invente',
      consentAt: '2026-11-24T09:00:00.000Z',
      consentVersion: CONSENT_VERSION,
      sites: { claude_ai: true, chatgpt: true },
      paused: false,
    });

    const settings = await loadSettings(store);

    expect(settings).toMatchObject({ token: 'leon_jeton-invente', account: null, signedIn: false });
    expect(canCapture(settings, 'chatgpt')).toBe(true);
  });
});

describe('saveSettings', () => {
  it('garde les champs non fournis', async () => {
    const store = createMemoryStore();
    await saveSettings(store, {
      consentAt: '2026-10-13T09:00:00.000Z',
      consentVersion: CONSENT_VERSION,
    });
    const saved = await saveSettings(store, { paused: true });
    expect(saved).toEqual({ ...CONSENTED, paused: true });
    expect(await loadSettings(store)).toEqual(saved);
  });
});

describe('canCapture', () => {
  it('est faux sans consentement', () => {
    expect(canCapture({ ...CONFIGURED, consentAt: null }, 'claude_ai')).toBe(false);
  });

  // Un échange capté sans jeton n'a pas de compte : il partirait avec le premier jeton venu, d'un autre compte peut-être.
  it('est faux sans jeton', () => {
    expect(canCapture(CONSENTED, 'claude_ai')).toBe(false);
    expect(canCapture(CONSENTED, 'chatgpt')).toBe(false);
  });

  it('est faux en pause', () => {
    expect(canCapture({ ...CONFIGURED, paused: true }, 'claude_ai')).toBe(false);
  });

  it('est faux quand le site est coupé, vrai pour les autres', () => {
    const settings = { ...CONFIGURED, sites: { claude_ai: false, chatgpt: true } };
    expect(canCapture(settings, 'claude_ai')).toBe(false);
    expect(canCapture(settings, 'chatgpt')).toBe(true);
  });

  it('est vrai avec consentement et jeton, sans pause, site actif', () => {
    expect(canCapture(CONFIGURED, 'chatgpt')).toBe(true);
  });

  // Le texte de l'écran de consentement a changé : un accord donné sur un texte plus ancien ne couvre pas ce qu'il
  // ajoute (des passages envoyés au fournisseur du modèle pour répondre). Rien n'est capté avant le nouvel accord.
  it('est faux avec un accord donné sur une version plus ancienne du texte', () => {
    expect(canCapture({ ...CONFIGURED, consentVersion: CONSENT_VERSION - 1 }, 'claude_ai')).toBe(
      false,
    );
  });

  it('est faux pour un réglage enregistré avant les versions : un accord sans numéro de version', async () => {
    const store = createMemoryStore();
    await store.set(SETTINGS_KEY, {
      token: 'leon_jeton',
      consentAt: '2026-10-13T09:00:00.000Z',
      sites: { claude_ai: true, chatgpt: true },
      paused: false,
    });

    const settings = await loadSettings(store);

    expect(settings.consentVersion).toBe(0);
    expect(canCapture(settings, 'claude_ai')).toBe(false);
    expect(canCapture(settings, 'chatgpt')).toBe(false);
  });
});

describe('refreshAccount', () => {
  const ACCOUNT = { space: 'Espace inventé', email: 'a@example.com' };

  it('écrit le compte du jeton enregistré', async () => {
    const store = createMemoryStore();
    await saveSettings(store, CONFIGURED);
    await refreshAccount(store, 'leon_jeton-invente', ACCOUNT);
    expect(await loadSettings(store)).toEqual({ ...CONFIGURED, account: ACCOUNT });
  });

  // /me répond pour le jeton avec lequel on l'a appelé : changé pendant l'appel, son compte ne vaut plus.
  it('n’écrit rien quand le jeton a changé pendant l’appel', async () => {
    const store = createMemoryStore();
    await saveSettings(store, { ...CONFIGURED, token: 'leon_autre-jeton' });
    await refreshAccount(store, 'leon_jeton-invente', ACCOUNT);
    expect((await loadSettings(store)).account).toBeNull();
  });

  // Chaque écriture des réglages relance l'arrière-plan, qui rappelle /me : sans changement, rien n'est écrit.
  it('n’écrit rien quand le compte n’a pas changé', async () => {
    const inner = createMemoryStore();
    await saveSettings(inner, { ...CONFIGURED, account: ACCOUNT });
    let writes = 0;
    const store = {
      get: (key: string) => inner.get(key),
      async set(key: string, value: unknown) {
        writes += 1;
        await inner.set(key, value);
      },
    };
    await refreshAccount(store, 'leon_jeton-invente', { ...ACCOUNT });
    expect(writes).toBe(0);
  });

  // L'arrière-plan écrit le compte pendant qu'une page écrit un réglage (pause, site, jeton) : aucune ne se perd.
  it('ne perd pas une écriture des réglages faite en même temps', async () => {
    const store = createMemoryStore();
    await saveSettings(store, CONFIGURED);
    await Promise.all([
      refreshAccount(store, 'leon_jeton-invente', ACCOUNT),
      saveSettings(store, { paused: true }),
    ]);
    expect(await loadSettings(store)).toMatchObject({ account: ACCOUNT, paused: true });
  });
});

describe('saveStatus', () => {
  // « Se connecter » (la page) et l'arrière-plan écrivent tous deux l'état.
  it('ne perd pas une écriture de l’état faite en même temps', async () => {
    const store = createMemoryStore();
    await Promise.all([
      saveStatus(store, { connection: 'connected' }),
      saveStatus(store, { pending: 3 }),
    ]);
    expect(await loadStatus(store)).toMatchObject({ connection: 'connected', pending: 3 });
  });

  // L'arrière-plan décide sur l'état qu'il relit (flush.ts) : lu avant le verrou, il a pu être remplacé.
  it('calcule l’écriture sur l’état relu sous le verrou', async () => {
    const store = createMemoryStore();
    const oneMore = (previous: CaptureStatus) => ({ pending: previous.pending + 1 });
    await Promise.all([saveStatus(store, oneMore), saveStatus(store, oneMore)]);
    expect((await loadStatus(store)).pending).toBe(2);
  });

  // Sans cela, plus rien ne réécrirait l'état, et la lecture des pages, qu'un état illisible coupe, ne reprendrait pas.
  it('repart des défauts quand l’état enregistré est hors schéma', async () => {
    const store = createMemoryStore();
    await store.set(STATUS_KEY, { connection: 'valeur-d-une-autre-version', pending: 4 });
    await expect(loadStatus(store)).rejects.toThrow();
    await saveStatus(store, { pending: 1 });
    expect(await loadStatus(store)).toEqual({
      lastCaptureAt: {},
      lastRejection: {},
      connection: 'unknown',
      pending: 1,
    });
  });
});

describe('saveToken', () => {
  it('écrit le jeton et remet la connexion à « inconnu », sans toucher au reste', async () => {
    const store = createMemoryStore();
    await saveSettings(store, { ...CONFIGURED, paused: true });
    await saveStatus(store, { connection: 'unauthorized', pending: 2 });
    await saveToken(store, { token: 'leon_autre-jeton-invente', account: null, signedIn: false });
    expect(await loadSettings(store)).toMatchObject({
      token: 'leon_autre-jeton-invente',
      paused: true,
    });
    expect(await loadStatus(store)).toMatchObject({ connection: 'unknown', pending: 2 });
  });

  it('repart des défauts quand l’état enregistré est hors schéma', async () => {
    const store = createMemoryStore();
    await store.set(STATUS_KEY, { connection: 'valeur-d-une-autre-version' });
    await saveToken(store, { token: 'leon_autre-jeton-invente', account: null, signedIn: false });
    expect((await loadStatus(store)).connection).toBe('unknown');
  });
});

describe('captureAllowed', () => {
  it('suit les réglages, et devient faux tant que Leon refuse le jeton', async () => {
    const store = createMemoryStore();
    await saveSettings(store, CONFIGURED);
    expect(await captureAllowed(store, 'chatgpt')).toBe(true);
    await saveStatus(store, { connection: 'unauthorized' });
    expect(await captureAllowed(store, 'chatgpt')).toBe(false);
    await saveStatus(store, { connection: 'unreachable' });
    expect(await captureAllowed(store, 'chatgpt')).toBe(true);
    await saveSettings(store, { paused: true });
    expect(await captureAllowed(store, 'chatgpt')).toBe(false);
  });
});

describe('rejectionToShow', () => {
  const status = (patch: Partial<CaptureStatus>): CaptureStatus => ({
    lastCaptureAt: {},
    lastRejection: { chatgpt: { reason: 'format', at: '2026-11-19T10:00:00.000Z' } },
    connection: 'connected',
    pending: 0,
    ...patch,
  });

  it('montre le dernier rejet quand rien n’a été capté depuis', () => {
    expect(rejectionToShow(status({}), 'chatgpt')).toBe('format');
    expect(
      rejectionToShow(
        status({ lastCaptureAt: { chatgpt: '2026-11-19T09:59:59.999Z' } }),
        'chatgpt',
      ),
    ).toBe('format');
  });

  it('ne montre plus le rejet une fois une capture faite après', () => {
    expect(
      rejectionToShow(
        status({ lastCaptureAt: { chatgpt: '2026-11-19T10:00:00.001Z' } }),
        'chatgpt',
      ),
    ).toBeNull();
  });

  it('ne montre que le rejet du site', () => {
    expect(rejectionToShow(status({}), 'claude_ai')).toBeNull();
  });
});

describe('hasConsent', () => {
  it('ne vaut que pour un accord donné sur la version actuelle du texte, ou une plus récente', () => {
    expect(hasConsent(CONSENTED)).toBe(true);
    expect(hasConsent({ ...CONSENTED, consentVersion: CONSENT_VERSION + 1 })).toBe(true);
    expect(hasConsent({ ...CONSENTED, consentVersion: CONSENT_VERSION - 1 })).toBe(false);
    expect(hasConsent({ ...CONSENTED, consentAt: null })).toBe(false);
  });
});
