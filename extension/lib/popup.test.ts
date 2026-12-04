import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createMemoryStore } from './memory-store';
import { DROPPED_KEY } from './outbox';
import {
  type CaptureStatus,
  CONSENT_VERSION,
  type KeyValueStore,
  type Settings,
  saveSettings,
  saveStatus,
} from './settings';

// La petite fenêtre se dessine à l'import de sa page. Ici, un document réduit aux éléments de index.html (une page
// qui lit un élément absent de son HTML échoue) et un navigateur dont seule la langue change ; le magasin est en
// mémoire. Aucun navigateur ni réseau.
const HTML = readFileSync(new URL('../entrypoints/popup/index.html', import.meta.url), 'utf8');

type Element = { hidden: boolean; textContent: string; className: string; title: string };

function fakeDocument() {
  const elements = new Map<string, Element>(
    [...HTML.matchAll(/\bid="([^"]+)"/g)].map(([, id]) => [
      id as string,
      {
        hidden: false,
        textContent: '',
        className: '',
        title: '',
        // Ce que la page ne doit jamais faire d'un compte ou d'un texte venu du serveur.
        set innerHTML(_: string) {
          throw new Error('innerHTML');
        },
      },
    ]),
  );
  return {
    documentElement: {},
    getElementById: (id: string) => elements.get(id) ?? null,
    querySelectorAll: () => [],
    byId: (id: string) => elements.get(id) as Element,
  };
}

const ACCOUNT = { space: 'Atelier', email: 'ada@example.com' };

async function openPopup(
  language: string,
  seed: (store: KeyValueStore) => Promise<void> = async () => {},
) {
  vi.resetModules();
  // Les verrous servent aux écritures des réglages (settings.ts).
  vi.stubGlobal('navigator', { language, locks: navigator.locks });
  const document = fakeDocument();
  vi.stubGlobal('document', document);
  const store = createMemoryStore();
  await saveSettings(store, {
    token: 'leon_jeton-invente',
    consentAt: '2026-11-29T09:00:00.000Z',
    consentVersion: CONSENT_VERSION,
  });
  await seed(store);
  vi.doMock('#imports', () => ({
    browser: {
      permissions: { contains: async () => true },
      runtime: { openOptionsPage: () => {} },
    },
  }));
  vi.doMock('./browser-store', () => ({ browserStore: store }));
  await import('../entrypoints/popup/main');
  await vi.waitFor(() => expect(document.byId('state').textContent).not.toBe(''));
  return document;
}

const withStatus =
  (patch: Partial<CaptureStatus>) =>
  (store: KeyValueStore): Promise<void> =>
    saveStatus(store, patch);
const withSettings =
  (patch: Partial<Settings>) =>
  (store: KeyValueStore): Promise<void> =>
    saveSettings(store, patch).then(() => {});

afterEach(() => {
  vi.doUnmock('#imports');
  vi.doUnmock('./browser-store');
  vi.unstubAllGlobals();
});

describe('la petite fenêtre, en français', () => {
  it('n’a aucun style en ligne : la mise en forme vit dans leon.css', () => {
    expect(HTML).not.toMatch(/\sstyle=/);
  });

  it('connecté : montre le compte et l’espace, par textContent', async () => {
    const popup = await openPopup('fr-FR', async (store) => {
      await withSettings({ account: ACCOUNT })(store);
      await withStatus({ connection: 'connected' })(store);
    });
    expect(popup.byId('state').textContent).toBe('● Connecté');
    expect(popup.byId('account').hidden).toBe(false);
    expect(popup.byId('account').textContent).toBe(
      'Connecté à Atelier en tant que ada@example.com',
    );
  });

  it.each([
    ['en pause', { paused: true }, { connection: 'connected' }, '❚❚ En pause'],
    ['serveur injoignable', {}, { connection: 'unreachable' }, '■ Serveur injoignable'],
  ] as const)('%s : montre toujours le compte', async (_name, settings, status, badge) => {
    const popup = await openPopup('fr-FR', async (store) => {
      await withSettings({ ...settings, account: ACCOUNT })(store);
      await withStatus(status)(store);
    });
    expect(popup.byId('state').textContent).toBe(badge);
    expect(popup.byId('account').hidden).toBe(false);
    expect(popup.byId('account').textContent).toBe(
      'Connecté à Atelier en tant que ada@example.com',
    );
  });

  it('connecté sans compte encore connu : rien à montrer', async () => {
    const popup = await openPopup('fr-FR', withStatus({ connection: 'connected' }));
    expect(popup.byId('account').hidden).toBe(true);
    expect(popup.byId('account').textContent).toBe('');
  });

  it('jeton refusé : ne montre plus le compte, et dit de se reconnecter ou de coller un jeton', async () => {
    const popup = await openPopup('fr-FR', async (store) => {
      await withSettings({ account: ACCOUNT })(store);
      await withStatus({ connection: 'unauthorized' })(store);
    });
    expect(popup.byId('state').textContent).toBe('■ Jeton refusé');
    expect(popup.byId('hint-text').textContent).toBe(
      'Reconnectez l’extension ou collez un nouveau jeton dans les options.',
    );
    expect(popup.byId('account').hidden).toBe(true);
  });

  // Après « Se déconnecter », l'accord reste : seul le jeton manque.
  it('non configuré, l’accord donné : dit de se connecter ou de coller un jeton dans les options', async () => {
    const popup = await openPopup('fr-FR', withSettings({ token: null }));
    expect(popup.byId('state').textContent).toBe('▲ Non configuré');
    expect(popup.byId('hint-text').textContent).toBe(
      'Connectez-vous ou collez un jeton dans les options.',
    );
    expect(popup.byId('account').hidden).toBe(true);
  });

  it.each([
    [null, 'Acceptez l’écran de Leon, puis connectez-vous ou collez un jeton dans les options.'],
    ['leon_jeton-invente', 'Acceptez l’écran de Leon dans les options.'],
  ])('non configuré, sans l’accord (jeton %s) : dit ce qui manque', async (token, hint) => {
    const popup = await openPopup('fr-FR', withSettings({ token, consentAt: null }));
    expect(popup.byId('hint-text').textContent).toBe(hint);
  });

  it('un tampon vidé (déconnexion, autre compte, mise à jour) le dit', async () => {
    const popup = await openPopup('fr-FR', (store) => store.set(DROPPED_KEY, { token: 2 }));
    expect(popup.byId('dropped').textContent).toBe(
      '2 échanges perdus : en attente quand l’extension a été déconnectée, a changé de compte ou a été mise à jour (rien ne part vers un autre compte).',
    );
  });
});

describe('la petite fenêtre, en anglais', () => {
  it('connected : shows the account and the space, by textContent', async () => {
    const popup = await openPopup('en-US', async (store) => {
      await withSettings({ account: ACCOUNT })(store);
      await withStatus({ connection: 'connected' })(store);
    });
    expect(popup.byId('state').textContent).toBe('● Connected');
    expect(popup.byId('account').hidden).toBe(false);
    expect(popup.byId('account').textContent).toBe('Connected to Atelier as ada@example.com');
  });

  it('token rejected : hides the account, and says to sign in again or paste a token', async () => {
    const popup = await openPopup('en-US', async (store) => {
      await withSettings({ account: ACCOUNT })(store);
      await withStatus({ connection: 'unauthorized' })(store);
    });
    expect(popup.byId('state').textContent).toBe('■ Token rejected');
    expect(popup.byId('hint-text').textContent).toBe(
      'Reconnect the extension or paste a new token in the options.',
    );
    expect(popup.byId('account').hidden).toBe(true);
  });

  it('not set up, agreed : says to sign in or paste a token in the options', async () => {
    const popup = await openPopup('en-US', withSettings({ token: null }));
    expect(popup.byId('state').textContent).toBe('▲ Not set up');
    expect(popup.byId('hint-text').textContent).toBe('Sign in or paste a token in the options.');
  });

  it('not set up, not agreed : says to accept the Leon screen first', async () => {
    const popup = await openPopup('en-US', withSettings({ token: null, consentAt: null }));
    expect(popup.byId('hint-text').textContent).toBe(
      'Accept the Leon screen, then sign in or paste a token in the options.',
    );
  });

  it('paused : still shows the account', async () => {
    const popup = await openPopup('en-US', async (store) => {
      await withSettings({ account: ACCOUNT, paused: true })(store);
      await withStatus({ connection: 'unreachable' })(store);
    });
    expect(popup.byId('state').textContent).toBe('❚❚ Paused');
    expect(popup.byId('account').textContent).toBe('Connected to Atelier as ada@example.com');
  });

  it('an emptied buffer (signed out, other account, update) says so', async () => {
    const popup = await openPopup('en-US', (store) => store.set(DROPPED_KEY, { token: 1 }));
    expect(popup.byId('dropped').textContent).toBe(
      '1 exchange lost: waiting when the extension was signed out, changed accounts or was updated (nothing is sent to another account).',
    );
  });
});
