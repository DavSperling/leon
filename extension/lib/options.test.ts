import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { EXTENSION_TOKEN_NAME } from '../../src/capture/api-contract';
import { createMemoryStore } from './memory-store';
import {
  type CaptureStatus,
  CONSENT_VERSION,
  hasConsent,
  type KeyValueStore,
  loadSettings,
  type Settings,
  STATUS_KEY,
  saveSettings,
  saveStatus,
} from './settings';

// La page d'options se dessine et branche ses boutons à l'import. Ici, un document réduit aux éléments de index.html
// (une page qui lit un élément absent de son HTML échoue), dont les éléments gardent leurs écouteurs pour simuler les
// clics ; un navigateur simulé ; le magasin en mémoire. Aucun navigateur ni réseau.
const HTML = readFileSync(new URL('../entrypoints/options/index.html', import.meta.url), 'utf8');

const ID = 'paafilgmaeadhbpfibjpiffhgkjpjani';
const REDIRECT = `https://${ID}.chromiumapp.org/`;
// Des jetons inventés, au bon format.
const PASTED = `leon_${'p'.repeat(43)}`;
const DRAWN = `leon_${'d'.repeat(43)}`;
const ACCOUNT = { space: 'Atelier', email: 'ada@example.com' };
const CONSENTED = { consentAt: '2026-11-29T09:00:00.000Z', consentVersion: CONSENT_VERSION };

type Handler = (event: unknown) => unknown;
type Element = {
  hidden: boolean;
  textContent: string;
  className: string;
  value: string;
  type: string;
  focus: () => void;
  addEventListener: (type: string, handler: Handler) => void;
};

function fakeDocument() {
  const handlers = new Map<string, Handler[]>();
  const page = { focused: '' };
  const elements = new Map<string, Element>(
    [...HTML.matchAll(/\bid="([^"]+)"/g)].map(([, id]) => [
      id as string,
      {
        hidden: false,
        textContent: '',
        className: '',
        value: '',
        type: id === 'token' ? 'password' : '',
        focus: () => {
          page.focused = id as string;
        },
        addEventListener: (type: string, handler: Handler) => {
          const key = `${id}:${type}`;
          handlers.set(key, [...(handlers.get(key) ?? []), handler]);
        },
        // Ce que la page ne doit jamais faire d'un compte ou d'un texte venu du serveur.
        set innerHTML(_: string) {
          throw new Error('innerHTML');
        },
      },
    ]),
  );
  const byId = (id: string) => elements.get(id) as Element;
  // Rend la fin du traitement du clic (ou de l'envoi du formulaire).
  const fire = (id: string, type: string, event: object = {}) =>
    Promise.all(
      (handlers.get(`${id}:${type}`) ?? []).map((handler) =>
        handler({ currentTarget: byId(id), preventDefault: () => {}, ...event }),
      ),
    );
  return {
    documentElement: {},
    getElementById: (id: string) => elements.get(id) ?? null,
    querySelectorAll: () => [],
    byId,
    page,
    click: (id: string) => fire(id, 'click'),
    submit: () => fire('token-form', 'submit'),
  };
}

type Options = {
  language?: string;
  settings?: Partial<Settings>;
  status?: Partial<CaptureStatus>;
  flow?: (url: URL) => Promise<string | undefined>;
  contains?: boolean;
  getRedirectURL?: () => string;
  revoke?: () => Promise<Response>;
};

const BUSY =
  'Une autre opération est déjà en cours, ici ou dans un autre onglet : attendez sa fin (ou fermez la fenêtre de connexion de Leon), puis réessayez.';

// La page dit « Autoriser » : le retour de l'extension avec un code et l'etat reçu.
const approve = async (page: URL) =>
  `${REDIRECT}?code=code-signe&etat=${page.searchParams.get('etat')}`;

const locks = navigator.locks;

async function openOptions(options: Options = {}) {
  vi.resetModules();
  vi.stubGlobal('navigator', { language: options.language ?? 'fr-FR', locks });
  const document = fakeDocument();
  vi.stubGlobal('document', document);
  const store: KeyValueStore = createMemoryStore();
  await saveSettings(store, { ...CONSENTED, ...options.settings });
  await saveStatus(store, options.status ?? {});
  const calls = { opened: [] as URL[], revoked: [] as string[] };
  let onChanged: (changes: Record<string, unknown>, area: string) => void = () => {};
  vi.doMock('#imports', () => ({
    browser: {
      runtime: { id: ID },
      identity: {
        getRedirectURL: options.getRedirectURL ?? (() => REDIRECT),
        launchWebAuthFlow: async ({ url }: { url: string }) => {
          calls.opened.push(new URL(url));
          return (options.flow ?? approve)(new URL(url));
        },
      },
      permissions: { contains: async () => options.contains ?? true },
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
  vi.doMock('./api', () => ({
    SERVER_URL: 'http://localhost:3000',
    getMe: async () => new Response(null, { status: 401 }),
    postOrdinateurs: async () =>
      Response.json(
        { espace: 'Atelier', ordinateur: EXTENSION_TOKEN_NAME, compte: 'ada@example.com' },
        { status: 201 },
      ),
    deleteJeton: async (token: string) => {
      calls.revoked.push(token);
      return options.revoke ? options.revoke() : new Response(null, { status: 204 });
    },
  }));
  await import('../entrypoints/options/main');
  await vi.waitFor(() => expect(document.byId('server-url').textContent).not.toBe(''));
  // Ce que fait le navigateur quand l'arrière-plan ou un autre onglet écrit dans le magasin.
  const changed = async (key: string) => {
    onChanged({ [key]: {} }, 'local');
    await new Promise((resolve) => setTimeout(resolve, 0));
  };
  return { document, store, calls, changed };
}

afterEach(() => {
  vi.doUnmock('#imports');
  vi.doUnmock('./browser-store');
  vi.doUnmock('./api');
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const WITH_DRAWN = { token: DRAWN, signedIn: true, account: ACCOUNT };

describe('la page d’options, en français', () => {
  it('n’a aucun style en ligne : la mise en forme vit dans leon.css', () => {
    expect(HTML).not.toMatch(/\sstyle=/);
  });

  it('jeton tiré accepté : le compte par textContent, « Se déconnecter », et le champ vide même après « Voir »', async () => {
    const { document } = await openOptions({
      settings: WITH_DRAWN,
      status: { connection: 'connected' },
    });
    expect(document.byId('signed-in').hidden).toBe(false);
    expect(document.byId('account').hidden).toBe(false);
    expect(document.byId('account').textContent).toBe(
      'Connecté à Atelier en tant que ada@example.com',
    );
    expect(document.byId('switch-account').hidden).toBe(false);
    expect(document.byId('signed-out').hidden).toBe(true);
    expect(document.byId('connection-refused').hidden).toBe(true);
    expect(document.byId('token').value).toBe('');
    await document.click('show-token');
    expect(document.byId('token').type).toBe('text');
    expect(document.byId('token').value).toBe('');
  });

  it('jeton collé dont le compte n’est pas encore connu : le champ le montre, « Se connecter » et « Pas de compte ? »', async () => {
    const { document } = await openOptions({ settings: { token: PASTED } });
    expect(document.byId('token').value).toBe(PASTED);
    expect(document.byId('account').hidden).toBe(true);
    expect(document.byId('signed-out').hidden).toBe(false);
    expect(document.byId('no-account').hidden).toBe(false);
    expect(document.byId('signed-in').hidden).toBe(true);
  });

  // #signed-in porte « Se déconnecter » et la ligne pour changer de compte : un jeton collé se retire par son champ.
  it('jeton collé accepté : le compte par textContent, puis « Se connecter », sans « Pas de compte ? » ni « Se déconnecter »', async () => {
    const { document } = await openOptions({
      settings: { token: PASTED, account: ACCOUNT },
      status: { connection: 'connected' },
    });
    expect(document.byId('account').hidden).toBe(false);
    expect(document.byId('account').textContent).toBe(
      'Connecté à Atelier en tant que ada@example.com',
    );
    expect(document.byId('signed-out').hidden).toBe(false);
    expect(document.byId('no-account').hidden).toBe(true);
    expect(document.byId('signed-in').hidden).toBe(true);
    expect(document.byId('token').value).toBe(PASTED);
    // Le document simulé est plat : dans la vraie page, le compte ne se voit que hors de #signed-in, caché ici, qui
    // cache avec lui « Se déconnecter » et la ligne pour changer de compte.
    const signedIn = HTML.slice(HTML.indexOf('id="signed-in"'), HTML.indexOf('id="signed-out"'));
    expect(signedIn).not.toContain('id="account"');
    expect(signedIn).toContain('id="switch-account"');
    expect(signedIn).toContain('id="sign-out"');
  });

  it('jeton collé refusé : pas de compte, « Se connecter » et « Pas de compte ? »', async () => {
    const { document } = await openOptions({
      settings: { token: PASTED, account: ACCOUNT },
      status: { connection: 'unauthorized' },
    });
    expect(document.byId('account').hidden).toBe(true);
    expect(document.byId('signed-out').hidden).toBe(false);
    expect(document.byId('no-account').hidden).toBe(false);
    expect(document.byId('connection-refused').hidden).toBe(true);
    expect(document.byId('signed-in').hidden).toBe(true);
  });

  it('jeton tiré refusé : « Se connecter » et « Se déconnecter » à l’écran, la phrase de #connection-refused, et le champ vide enregistré dit que rien n’a changé', async () => {
    const { document, store } = await openOptions({
      settings: WITH_DRAWN,
      status: { connection: 'unauthorized' },
    });
    expect(document.byId('signed-out').hidden).toBe(false);
    expect(document.byId('signed-in').hidden).toBe(false);
    expect(document.byId('account').hidden).toBe(true);
    expect(document.byId('connection-refused').hidden).toBe(false);
    expect(document.byId('no-account').hidden).toBe(true);
    await document.submit();
    expect(document.byId('token-message').textContent).toBe('Le champ est vide : rien n’a changé.');
    expect((await loadSettings(store)).token).toBe(DRAWN);
  });

  it('connexion réussie : annoncée, et le focus va à « Se déconnecter », resté seul à l’écran', async () => {
    const { document, store, calls } = await openOptions();
    await document.click('sign-in');
    expect(calls.opened).toHaveLength(1);
    expect(document.byId('sign-in-message').textContent).toBe('Extension connectée.');
    expect(document.byId('signed-out').hidden).toBe(true);
    expect(document.page.focused).toBe('sign-out');
    expect(document.byId('token').value).toBe('');
    expect((await loadSettings(store)).signedIn).toBe(true);
  });

  it('« Se déconnecter » : le focus revient à « Se connecter »', async () => {
    const { document, calls } = await openOptions({
      settings: WITH_DRAWN,
      status: { connection: 'connected' },
    });
    await document.click('sign-out');
    expect(calls.revoked).toEqual([DRAWN]);
    expect(document.byId('sign-in-message').textContent).toBe('Extension déconnectée.');
    expect(document.byId('signed-in').hidden).toBe(true);
    expect(document.page.focused).toBe('sign-in');
  });

  it('deux clics pendant la fenêtre n’en ouvrent qu’une ; chaque connexion tire un etat et une empreinte neufs', async () => {
    const random = vi.spyOn(crypto, 'getRandomValues');
    let answer: (url: string) => void = () => {};
    const { document, calls } = await openOptions({
      flow: (page) =>
        new Promise((resolve) => {
          answer = () => resolve(`${REDIRECT}?refus=1&etat=${page.searchParams.get('etat')}`);
        }),
    });
    const first = document.click('sign-in');
    await vi.waitFor(() => expect(calls.opened).toHaveLength(1));
    await document.click('sign-in');
    expect(calls.opened).toHaveLength(1);
    expect(document.byId('sign-in-message').textContent).toBe(BUSY);
    answer('');
    await first;
    const second = document.click('sign-in');
    await vi.waitFor(() => expect(calls.opened).toHaveLength(2));
    answer('');
    await second;
    const [a, b] = calls.opened.map((url) => url.searchParams);
    expect(a?.get('etat')).not.toBe(b?.get('etat'));
    expect(a?.get('empreinte')).not.toBe(b?.get('empreinte'));
    expect(random).toHaveBeenCalled();
  });

  it('« Enregistrer le jeton » pendant « Se déconnecter » : rien d’annoncé à tort, la page dit d’attendre', async () => {
    let open: () => void = () => {};
    const gate = new Promise<void>((resolve) => {
      open = resolve;
    });
    const { document, store, calls } = await openOptions({
      settings: WITH_DRAWN,
      status: { connection: 'connected' },
      revoke: async () => {
        await gate;
        return new Response(null, { status: 204 });
      },
    });
    const signingOut = document.click('sign-out');
    await vi.waitFor(() => expect(calls.revoked).toEqual([DRAWN]));
    document.byId('token').value = PASTED;
    // Le verrou est pris : l'enregistrement est refusé aussitôt, et la page dit d'attendre.
    await document.submit();
    expect(document.byId('token-message').textContent).toBe(BUSY);
    open();
    await signingOut;
    // La déconnexion change le jeton enregistré : ce message d'attente ne vaut plus.
    expect(document.byId('token-message').textContent).toBe('');
    expect(document.byId('sign-in-message').textContent).toBe('Extension déconnectée.');
    expect((await loadSettings(store)).token).toBeNull();
  });

  it('« Jeton enregistré. » disparaît quand le jeton enregistré change, « Se connecter » ou « Se déconnecter »', async () => {
    const { document, changed } = await openOptions();
    document.byId('token').value = PASTED;
    await document.submit();
    expect(document.byId('token-message').textContent).toBe('Jeton enregistré.');
    // Un nouveau dessin sans changement de jeton (un autre onglet, l'arrière-plan) laisse le message.
    await changed(STATUS_KEY);
    expect(document.byId('token-message').textContent).toBe('Jeton enregistré.');
    await document.click('sign-in');
    expect(document.byId('token-message').textContent).toBe('');
    expect(document.byId('sign-in-message').textContent).toContain('Extension connectée.');
    // Le champ vide enregistré avec un jeton tiré dit que l'extension garde sa connexion : « Se déconnecter » l'efface.
    await document.submit();
    expect(document.byId('token-message').textContent).not.toBe('');
    await document.click('sign-out');
    expect(document.byId('token-message').textContent).toBe('');
    expect(document.byId('sign-in-message').textContent).toBe('Extension déconnectée.');
    // Un jeton collé change le jeton enregistré : « Extension déconnectée. » ne vaut plus.
    document.byId('token').value = PASTED;
    await document.submit();
    expect(document.byId('token-message').textContent).toBe('Jeton enregistré.');
    expect(document.byId('sign-in-message').textContent).toBe('');
  });

  it.each([
    ['collé', { token: PASTED, signedIn: false }],
    ['tiré', { token: DRAWN, signedIn: true }],
  ])('« J’accepte » avec un jeton %s : l’accord, et aucune fenêtre', async (_, settings) => {
    const { document, store, calls } = await openOptions({
      settings: { ...settings, consentVersion: CONSENT_VERSION - 1 },
    });
    expect(document.byId('consent').hidden).toBe(false);
    await document.click('accept');
    expect(calls.opened).toEqual([]);
    expect(hasConsent(await loadSettings(store))).toBe(true);
    expect(document.byId('consent').hidden).toBe(true);
  });

  it('l’accès au serveur retiré : rien n’est envoyé, et le message dit où le rendre', async () => {
    const { document } = await openOptions({ contains: false });
    await document.click('sign-in');
    expect(document.byId('sign-in-message').textContent).toContain(
      'Leon n’a pas accès à localhost:3000 : rien n’a été envoyé.',
    );
  });

  it('une erreur inattendue est dite, au lieu d’un silence', async () => {
    const { document } = await openOptions({
      getRedirectURL: () => {
        throw new Error('panne');
      },
    });
    await document.click('sign-in');
    expect(document.byId('sign-in-message').textContent).toBe(
      'Une erreur inattendue a interrompu l’opération. Rechargez cette page, puis réessayez.',
    );
  });

  it('l’état ou les réglages changent ailleurs : la page suit, sans toucher au jeton en cours de frappe', async () => {
    const { document, store, changed } = await openOptions({
      settings: WITH_DRAWN,
      status: { connection: 'connected' },
    });
    document.byId('token').value = 'leon_en-cours-de-frappe';
    // « Déconnecter » dans les Réglages du site : l'arrière-plan note le refus.
    await saveStatus(store, { connection: 'unauthorized' });
    await changed(STATUS_KEY);
    expect(document.byId('account').hidden).toBe(true);
    expect(document.byId('signed-out').hidden).toBe(false);
    expect(document.byId('connection-refused').hidden).toBe(false);
    expect(document.byId('no-account').hidden).toBe(true);
    expect(document.byId('token').value).toBe('leon_en-cours-de-frappe');
    // Un autre onglet colle un jeton : le champ le montre.
    await saveSettings(store, { token: PASTED, signedIn: false, account: null });
    await changed('leon.settings');
    expect(document.byId('token').value).toBe(PASTED);
    expect(document.byId('signed-in').hidden).toBe(true);
    expect(document.byId('connection-refused').hidden).toBe(true);
    expect(document.byId('no-account').hidden).toBe(false);
  });

  it('Leon refuse ensuite le jeton tiré : « Extension connectée. » ne reste pas sous la phrase du refus', async () => {
    const { document, store, changed } = await openOptions();
    await document.click('sign-in');
    expect(document.byId('sign-in-message').textContent).toBe('Extension connectée.');
    // « Déconnecter » dans les Réglages du site : le jeton ne change pas, seul l'état passe à « unauthorized ».
    await saveStatus(store, { connection: 'unauthorized' });
    await changed(STATUS_KEY);
    expect(document.byId('connection-refused').hidden).toBe(false);
    expect(document.byId('sign-in-message').textContent).toBe('');
  });

  it('Leon refuse ensuite le jeton tiré : le message du champ vide ne reste pas sous la phrase du refus', async () => {
    const { document, store, changed } = await openOptions({
      settings: WITH_DRAWN,
      status: { connection: 'connected' },
    });
    await document.submit();
    expect(document.byId('token-message').textContent).toContain('garde la connexion');
    await saveStatus(store, { connection: 'unauthorized' });
    await changed(STATUS_KEY);
    expect(document.byId('connection-refused').hidden).toBe(false);
    expect(document.byId('token-message').textContent).toBe('');
  });

  it('Leon refuse ensuite le jeton tiré : le message du champ vide ne reste pas non plus si un jeton a été tapé depuis', async () => {
    const { document, store, changed } = await openOptions({
      settings: WITH_DRAWN,
      status: { connection: 'connected' },
    });
    await document.submit();
    expect(document.byId('token-message').textContent).toContain('garde la connexion');
    // Un jeton tapé, pas encore enregistré : le champ n'est plus vide, mais le message parle toujours de la connexion.
    document.byId('token').value = PASTED;
    await saveStatus(store, { connection: 'unauthorized' });
    await changed(STATUS_KEY);
    expect(document.byId('connection-refused').hidden).toBe(false);
    expect(document.byId('token-message').textContent).toBe('');
  });

  it('Leon refuse ensuite le jeton tiré : le résultat du test d’un jeton tapé reste', async () => {
    const { document, store, changed } = await openOptions({
      settings: WITH_DRAWN,
      status: { connection: 'connected' },
    });
    document.byId('token').value = PASTED;
    await document.click('test-connection');
    expect(document.byId('token-message').textContent).toBe('Jeton refusé par le serveur.');
    await saveStatus(store, { connection: 'unauthorized' });
    await changed(STATUS_KEY);
    expect(document.byId('connection-refused').hidden).toBe(false);
    expect(document.byId('token-message').textContent).toBe('Jeton refusé par le serveur.');
  });

  // Le document simulé ne traduit pas : le texte exact se lit dans le HTML, français et anglais.
  it('le paragraphe de la connexion refusée porte son français et son anglais', () => {
    const start = HTML.indexOf('id="connection-refused"');
    const block = HTML.slice(start, HTML.indexOf('</p>', start)).replace(/\s+/g, ' ');
    expect(block).toContain(
      'data-en="Leon no longer accepts this connection: it was cut, for example in Leon\'s Settings. Click “Sign in” to connect the extension again, or “Sign out” to remove this connection."',
    );
    expect(block).toContain(
      "Leon n'accepte plus cette connexion : elle a été coupée, par exemple dans les Réglages de Leon. Cliquez sur « Se connecter » pour reconnecter l'extension, ou sur « Se déconnecter » pour retirer cette connexion.",
    );
  });
});

describe('la page d’options, en anglais', () => {
  it('signed in : shows the account, and an empty field keeps the “Sign in” connection', async () => {
    const { document } = await openOptions({
      language: 'en-US',
      settings: WITH_DRAWN,
      status: { connection: 'connected' },
    });
    expect(document.byId('account').textContent).toBe('Connected to Atelier as ada@example.com');
    expect(document.byId('signed-out').hidden).toBe(true);
    await document.submit();
    expect(document.byId('token-message').textContent).toBe(
      'The field is empty: the extension keeps its “Sign in” connection. To remove it, click “Sign out”.',
    );
  });

  it('pasted token accepted : shows the account, then “Sign in”', async () => {
    const { document } = await openOptions({
      language: 'en-US',
      settings: { token: PASTED, account: ACCOUNT },
      status: { connection: 'unreachable' },
    });
    expect(document.byId('account').textContent).toBe('Connected to Atelier as ada@example.com');
    expect(document.byId('signed-out').hidden).toBe(false);
    expect(document.byId('no-account').hidden).toBe(true);
    expect(document.byId('signed-in').hidden).toBe(true);
  });

  it('a successful sign-in is announced', async () => {
    const { document } = await openOptions({ language: 'en-US' });
    await document.click('sign-in');
    expect(document.byId('sign-in-message').textContent).toBe('Extension connected.');
  });
});
