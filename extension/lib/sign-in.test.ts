import { createHash } from 'node:crypto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { API_TOKEN_PATTERN, EXTENSION_TOKEN_NAME } from '../../src/capture/api-contract';
import { createMemoryStore } from './memory-store';
import {
  type CaptureStatus,
  CONSENT_VERSION,
  hasConsent,
  loadSettings,
  loadStatus,
  type Settings,
  saveSettings,
  saveStatus,
} from './settings';
import {
  acceptConsent,
  accountToShow,
  pastedTokenField,
  type SignInDeps,
  savePastedToken,
  signIn,
  signOut,
} from './sign-in';

const SERVER = 'http://localhost:3000';
const ID = 'paafilgmaeadhbpfibjpiffhgkjpjani';
const REDIRECT = `https://${ID}.chromiumapp.org/`;
// Des jetons inventés, au bon format.
const PASTED = `leon_${'p'.repeat(43)}`;
const DRAWN_BEFORE = `leon_${'a'.repeat(43)}`;

const CONSENTED = { consentAt: '2026-11-29T09:00:00.000Z', consentVersion: CONSENT_VERSION };
const WITH_PASTED = { ...CONSENTED, token: PASTED, signedIn: false };
const WITH_DRAWN = {
  ...CONSENTED,
  token: DRAWN_BEFORE,
  signedIn: true,
  account: { space: 'Ancien', email: 'ancien@example.com' },
};

afterEach(() => vi.restoreAllMocks());

const created = (ordinateur = EXTENSION_TOKEN_NAME) =>
  Response.json(
    { espace: 'Atelier', ordinateur, compte: 'ada@example.com', usages: [], refus: [] },
    { status: 201 },
  );
const status = (code: number) => async () => new Response(null, { status: code });
const fails = async (): Promise<never> => {
  throw new TypeError('Failed to fetch');
};

// La page dit « Autoriser » : le retour de l'extension avec un code et l'etat reçu.
const approve = (page: URL) => `${REDIRECT}?code=code-signe&etat=${page.searchParams.get('etat')}`;

type Options = {
  settings?: Partial<Settings>;
  answer?: (page: URL) => string | undefined;
  flow?: () => Promise<string | undefined>;
  exchange?: () => Promise<Response>;
  revoke?: () => Promise<Response>;
  contains?: boolean;
};

async function setup(options: Options = {}) {
  const store = createMemoryStore();
  await saveSettings(store, options.settings ?? CONSENTED);
  const calls = {
    opened: [] as { url: string; interactive: boolean }[],
    exchanged: [] as { token: string; code: string }[],
    revoked: [] as string[],
    asked: [] as string[][],
  };
  const deps: SignInDeps = {
    store,
    serverUrl: SERVER,
    runtimeId: ID,
    getRedirectURL: () => REDIRECT,
    launchWebAuthFlow: async (details) => {
      calls.opened.push(details);
      if (options.flow) return options.flow();
      return (options.answer ?? approve)(new URL(details.url));
    },
    contains: async ({ origins }) => {
      calls.asked.push(origins);
      return options.contains ?? true;
    },
    exchange: async (token, code) => {
      calls.exchanged.push({ token, code });
      return options.exchange ? options.exchange() : created();
    },
    revoke: async (token) => {
      calls.revoked.push(token);
      return options.revoke ? options.revoke() : new Response(null, { status: 204 });
    },
    random: (length) => crypto.getRandomValues(new Uint8Array(length)),
  };
  return { store, deps, calls, before: await loadSettings(store) };
}

const sha256 = (text: string) => createHash('sha256').update(text).digest('hex');

describe('signIn', () => {
  it('ouvre la page d’autorisation avec exactement extension, etat et empreinte, en mode interactif', async () => {
    const { store, deps, calls } = await setup();

    await signIn(deps);

    expect(calls.opened).toHaveLength(1);
    const { url, interactive } = calls.opened[0] ?? { url: '', interactive: false };
    expect(interactive).toBe(true);
    const page = new URL(url);
    expect(`${page.origin}${page.pathname}`).toBe(`${SERVER}/computer/authorize`);
    expect([...page.searchParams.keys()].sort()).toEqual(['empreinte', 'etat', 'extension']);
    expect(page.searchParams.get('extension')).toBe(ID);
    // La règle du serveur (computer-authorize.ts) : 22 à 64 caractères de base64url.
    expect(page.searchParams.get('etat')).toMatch(/^[A-Za-z0-9_-]{22,64}$/);
    const { token } = await loadSettings(store);
    expect(token).toMatch(API_TOKEN_PATTERN);
    expect(page.searchParams.get('empreinte')).toBe(sha256(token ?? ''));
  });

  it('tire un jeton et un etat neufs à chaque connexion', async () => {
    const { deps, calls } = await setup();
    await signIn(deps);
    await signIn(deps);
    const [first, second] = calls.opened.map(({ url }) => new URL(url).searchParams);
    expect(first?.get('etat')).not.toBe(second?.get('etat'));
    expect(first?.get('empreinte')).not.toBe(second?.get('empreinte'));
  });

  it('201 « Extension » : garde le jeton échangé, le compte et signedIn', async () => {
    const { store, deps, calls } = await setup();

    const outcome = await signIn(deps);

    const settings = await loadSettings(store);
    expect(calls.exchanged).toEqual([{ token: settings.token, code: 'code-signe' }]);
    expect(settings).toMatchObject({
      signedIn: true,
      account: { space: 'Atelier', email: 'ada@example.com' },
    });
    expect(outcome).toEqual({
      kind: 'connected',
      account: { space: 'Atelier', email: 'ada@example.com' },
      previous: 'none',
    });
    expect(calls.revoked).toEqual([]);
  });

  it('demande l’accès à l’origine du serveur avant l’échange', async () => {
    const { deps, calls } = await setup();
    await signIn(deps);
    expect(calls.asked).toContainEqual(['http://localhost/*']);
  });

  it('révoque l’ancien jeton tiré, après avoir gardé le nouveau', async () => {
    const { store, deps, calls } = await setup({ settings: WITH_DRAWN });
    // La révocation peut attendre 15 s : le nouveau jeton sert déjà.
    let storedDuringRevoke: string | null = null;
    const revoke = deps.revoke;
    deps.revoke = async (token) => {
      storedDuringRevoke = (await loadSettings(store)).token;
      return revoke(token);
    };

    const outcome = await signIn(deps);

    expect(calls.revoked).toEqual([DRAWN_BEFORE]);
    expect(storedDuringRevoke).not.toBeNull();
    expect(storedDuringRevoke).not.toBe(DRAWN_BEFORE);
    expect((await loadSettings(store)).token).toBe(storedDuringRevoke);
    expect(outcome).toMatchObject({ kind: 'connected', previous: 'revoked' });
  });

  // URL.parse n'existe que depuis Chrome 126 : la capture marche dès Chrome 111.
  it('lit la réponse de la fenêtre sans URL.parse', async () => {
    vi.spyOn(URL, 'parse').mockImplementation(() => {
      throw new TypeError('URL.parse is not a function');
    });
    const { deps } = await setup();
    expect(await signIn(deps)).toMatchObject({ kind: 'connected' });
  });

  it('l’ancien jeton tiré déjà inconnu du serveur (401) compte comme révoqué', async () => {
    const { deps } = await setup({ settings: WITH_DRAWN, revoke: status(401) });
    expect(await signIn(deps)).toMatchObject({ kind: 'connected', previous: 'revoked' });
  });

  it('après « Déconnecter » dans Réglages (401) : se reconnecter révoque l’ancien jeton et remontre le compte', async () => {
    const { store, deps, calls } = await setup({ settings: WITH_DRAWN, revoke: status(401) });
    await saveStatus(store, { connection: 'unauthorized' });

    expect(await signIn(deps)).toMatchObject({ kind: 'connected', previous: 'revoked' });

    expect(calls.revoked).toEqual([DRAWN_BEFORE]);
    expect(accountToShow(await loadSettings(store), await loadStatus(store))).toEqual({
      space: 'Atelier',
      email: 'ada@example.com',
    });
  });

  it('garde le nouveau jeton et le dit quand l’ancien jeton tiré n’a pas pu être révoqué', async () => {
    const { store, deps } = await setup({ settings: WITH_DRAWN, revoke: fails });

    const outcome = await signIn(deps);

    expect(outcome).toMatchObject({ kind: 'connected', previous: 'revoke_failed' });
    expect(await loadSettings(store)).toMatchObject({ signedIn: true });
  });

  it('ne révoque jamais un jeton collé, et le dit', async () => {
    const { store, deps, calls } = await setup({ settings: WITH_PASTED });

    const outcome = await signIn(deps);

    expect(calls.revoked).toEqual([]);
    expect(outcome).toMatchObject({ kind: 'connected', previous: 'pasted' });
    const settings = await loadSettings(store);
    expect(settings.token).not.toBe(PASTED);
    expect(settings.signedIn).toBe(true);
  });

  it.each<[string, Options, string]>([
    ['la fenêtre fermée', { flow: async () => Promise.reject(new Error('closed')) }, 'closed'],
    ['la fenêtre sans adresse', { flow: async () => undefined }, 'closed'],
    ['une adresse illisible', { answer: () => 'pas une adresse' }, 'mismatch'],
    [
      'un etat différent',
      { answer: () => `${REDIRECT}?code=code-signe&etat=${'x'.repeat(22)}` },
      'mismatch',
    ],
    [
      'une autre origine',
      {
        answer: (page) =>
          `https://ailleurs.chromiumapp.org/?code=code-signe&etat=${page.searchParams.get('etat')}`,
      },
      'mismatch',
    ],
    [
      'ni code ni refus',
      { answer: (page) => `${REDIRECT}?etat=${page.searchParams.get('etat')}` },
      'mismatch',
    ],
    [
      'refus=1',
      { answer: (page) => `${REDIRECT}?refus=1&etat=${page.searchParams.get('etat')}` },
      'refused',
    ],
    ['l’accès au serveur retiré', { contains: false }, 'access_removed'],
  ])('%s : aucun échange, rien d’enregistré', async (_, options, kind) => {
    const { store, deps, calls, before } = await setup({ settings: WITH_DRAWN, ...options });

    expect(await signIn(deps)).toEqual({ kind });

    expect(calls.exchanged).toEqual([]);
    expect(calls.revoked).toEqual([]);
    expect(await loadSettings(store)).toEqual(before);
  });

  it('une 401 à l’échange : rien d’enregistré, rien de révoqué', async () => {
    const { store, deps, calls, before } = await setup({
      settings: WITH_DRAWN,
      exchange: status(401),
    });

    expect(await signIn(deps)).toEqual({ kind: 'rejected' });

    expect(calls.exchanged).toHaveLength(1);
    expect(calls.revoked).toEqual([]);
    expect(await loadSettings(store)).toEqual(before);
  });

  // Une passerelle (502, 504) peut répondre après l'enregistrement sur le serveur, et 409 dit que ce jeton y est déjà.
  it.each([500, 502, 504, 409])(
    'une réponse %i à l’échange : rien d’enregistré, le jeton échangé révoqué au mieux',
    async (code) => {
      const { store, deps, calls, before } = await setup({
        settings: WITH_DRAWN,
        exchange: status(code),
      });

      expect(await signIn(deps)).toEqual({ kind: 'unexpected', status: code });

      expect(calls.revoked).toEqual([calls.exchanged[0]?.token]);
      expect(calls.revoked).not.toContain(DRAWN_BEFORE);
      expect(await loadSettings(store)).toEqual(before);
    },
  );

  // La réponse a pu se perdre après l'enregistrement sur le serveur : le jeton tiré, que plus rien ne garde, est révoqué.
  it('le serveur injoignable : rien d’enregistré, le jeton tiré révoqué au mieux', async () => {
    const { store, deps, calls, before } = await setup({ settings: WITH_DRAWN, exchange: fails });

    expect(await signIn(deps)).toEqual({ kind: 'unreachable' });

    expect(calls.revoked).toEqual([calls.exchanged[0]?.token]);
    expect(calls.revoked).not.toContain(DRAWN_BEFORE);
    expect(await loadSettings(store)).toEqual(before);
  });

  it.each<[string, () => Promise<Response>]>([
    ['un autre nom qu’« Extension »', async () => created('mon-mac')],
    ['un corps illisible', async () => new Response('pas du json', { status: 201 })],
  ])('201 avec %s : rien de gardé, le jeton échangé révoqué', async (_, exchange) => {
    const { store, deps, calls, before } = await setup({ settings: WITH_DRAWN, exchange });

    expect(await signIn(deps)).toEqual({ kind: 'not_extension', revoked: true });

    expect(calls.revoked).toEqual([calls.exchanged[0]?.token]);
    expect(await loadSettings(store)).toEqual(before);
  });

  it('201 inattendue dont la révocation échoue : rien de gardé, et le dit', async () => {
    const { store, deps, before } = await setup({
      exchange: async () => created('mon-mac'),
      revoke: fails,
    });
    expect(await signIn(deps)).toEqual({ kind: 'not_extension', revoked: false });
    expect(await loadSettings(store)).toEqual(before);
  });

  it('le jeton tiré n’est ni dans l’adresse ouverte, ni dans ce que rend la connexion, ni dans le champ', async () => {
    for (const options of [{}, { exchange: async () => created('mon-mac') }]) {
      const { store, deps, calls } = await setup(options);
      const outcome = await signIn(deps);
      const drawn = calls.exchanged[0]?.token ?? '';
      expect(drawn).toMatch(API_TOKEN_PATTERN);
      expect(calls.opened.map(({ url }) => url).join(' ')).not.toContain(drawn);
      expect(calls.opened.map(({ url }) => url).join(' ')).not.toContain(drawn.slice(5));
      expect(JSON.stringify(outcome)).not.toContain(drawn.slice(5));
      expect(pastedTokenField(await loadSettings(store))).toBe('');
    }
  });
});

describe('acceptConsent', () => {
  it('sans jeton : enregistre l’accord, redessine la page, puis ouvre la fenêtre', async () => {
    const { store, deps, calls } = await setup({ settings: {} });
    const order: string[] = [];
    const flow = deps.launchWebAuthFlow;
    deps.launchWebAuthFlow = async (details) => {
      order.push('fenêtre');
      return flow(details);
    };

    const outcome = await acceptConsent(deps, async () => {
      order.push(hasConsent(await loadSettings(store)) ? 'page avec accord' : 'page sans accord');
    });

    expect(order).toEqual(['page avec accord', 'fenêtre']);
    expect(calls.opened).toHaveLength(1);
    expect(outcome).toMatchObject({ kind: 'connected' });
  });

  it.each([
    ['collé', { token: PASTED, signedIn: false }],
    ['tiré', { token: DRAWN_BEFORE, signedIn: true }],
  ])('avec un jeton %s : enregistre l’accord, aucune fenêtre ouverte', async (_, settings) => {
    const { store, deps, calls } = await setup({ settings });

    expect(await acceptConsent(deps, async () => {})).toBeNull();

    expect(calls.opened).toEqual([]);
    const after = await loadSettings(store);
    expect(hasConsent(after)).toBe(true);
    expect(after.token).toBe(settings.token);
  });
});

describe('signOut', () => {
  it('jeton tiré : le révoque, puis efface le jeton, le compte et signedIn', async () => {
    const { store, deps, calls } = await setup({ settings: WITH_DRAWN });

    expect(await signOut(deps)).toBe(true);

    expect(calls.revoked).toEqual([DRAWN_BEFORE]);
    expect(await loadSettings(store)).toMatchObject({
      token: null,
      account: null,
      signedIn: false,
    });
  });

  it.each([
    ['serveur injoignable', fails],
    ['réponse inattendue', status(500)],
  ])('%s : efface quand même, et le dit', async (_, revoke) => {
    const { store, deps } = await setup({ settings: WITH_DRAWN, revoke });

    expect(await signOut(deps)).toBe(false);

    expect(await loadSettings(store)).toMatchObject({
      token: null,
      account: null,
      signedIn: false,
    });
  });

  it('jeton collé : jamais révoqué', async () => {
    const { store, deps, calls } = await setup({ settings: WITH_PASTED });

    expect(await signOut(deps)).toBe(true);

    expect(calls.revoked).toEqual([]);
    expect((await loadSettings(store)).token).toBeNull();
  });
});

describe('savePastedToken', () => {
  it('par-dessus un jeton tiré : enregistre le jeton collé, signedIn faux, et révoque le jeton tiré', async () => {
    const { store, deps, calls } = await setup({ settings: WITH_DRAWN });

    expect(await savePastedToken(deps, PASTED)).toBe('saved');

    expect(calls.revoked).toEqual([DRAWN_BEFORE]);
    expect(await loadSettings(store)).toMatchObject({
      token: PASTED,
      signedIn: false,
      account: null,
    });
  });

  it('par-dessus un jeton tiré que le serveur ne révoque pas : enregistre quand même, et le dit', async () => {
    const { store, deps } = await setup({ settings: WITH_DRAWN, revoke: fails });

    expect(await savePastedToken(deps, PASTED)).toBe('saved_revoke_failed');

    expect(await loadSettings(store)).toMatchObject({ token: PASTED, signedIn: false });
  });

  it('par-dessus un jeton collé : rien de révoqué', async () => {
    const other = `leon_${'q'.repeat(43)}`;
    const { store, deps, calls } = await setup({ settings: WITH_PASTED });

    expect(await savePastedToken(deps, other)).toBe('saved');

    expect(calls.revoked).toEqual([]);
    expect((await loadSettings(store)).token).toBe(other);
  });

  it('un autre jeton : le refus noté pour l’ancien est effacé ; le même jeton recollé : il reste', async () => {
    const { store, deps } = await setup({ settings: WITH_PASTED });
    await saveStatus(store, { connection: 'unauthorized' });

    expect(await savePastedToken(deps, PASTED)).toBe('saved');
    expect((await loadStatus(store)).connection).toBe('unauthorized');

    expect(await savePastedToken(deps, `leon_${'q'.repeat(43)}`)).toBe('saved');
    expect((await loadStatus(store)).connection).toBe('unknown');
  });

  it('champ vide avec un jeton tiré : rien ne change (« Se déconnecter » le retire)', async () => {
    const { store, deps, calls, before } = await setup({ settings: WITH_DRAWN });

    expect(await savePastedToken(deps, null)).toBe('kept_signed_in');

    expect(calls.revoked).toEqual([]);
    expect(await loadSettings(store)).toEqual(before);
  });

  it('champ vide avec un jeton collé : le retire, sans révocation', async () => {
    const { store, deps, calls } = await setup({ settings: WITH_PASTED });

    expect(await savePastedToken(deps, null)).toBe('removed');

    expect(calls.revoked).toEqual([]);
    expect((await loadSettings(store)).token).toBeNull();
  });
});

describe('pastedTokenField', () => {
  it('reste vide avec un jeton tiré, montre un jeton collé', async () => {
    const { before: drawn } = await setup({ settings: WITH_DRAWN });
    const { before: pasted } = await setup({ settings: WITH_PASTED });
    const { before: none } = await setup();
    expect(pastedTokenField(drawn)).toBe('');
    expect(pastedTokenField(pasted)).toBe(PASTED);
    expect(pastedTokenField(none)).toBe('');
  });
});

describe('accountToShow', () => {
  const ACCOUNT = WITH_DRAWN.account;
  const withConnection = async (connection: CaptureStatus['connection']) => ({
    ...(await loadStatus(createMemoryStore())),
    connection,
  });

  const TOKENS = [
    ['tiré', WITH_DRAWN],
    ['collé', { ...WITH_PASTED, account: ACCOUNT }],
  ] as const;

  it.each(
    TOKENS.flatMap(([kind, settings]) =>
      (['connected', 'unknown', 'unreachable'] as const).map(
        (connection) => [kind, connection, settings] as const,
      ),
    ),
  )('jeton %s, connexion %s : le compte', async (_kind, connection, settings) => {
    const { before } = await setup({ settings });
    expect(accountToShow(before, await withConnection(connection))).toEqual(ACCOUNT);
  });

  it.each(['connected', 'unreachable'] as const)(
    'jeton collé, en pause, connexion %s : le compte',
    async (connection) => {
      const { before } = await setup({
        settings: { ...WITH_PASTED, account: ACCOUNT, paused: true },
      });
      expect(accountToShow(before, await withConnection(connection))).toEqual(ACCOUNT);
    },
  );

  it.each(TOKENS)(
    'jeton %s refusé par le serveur (401) : pas de compte, « Se connecter » revient',
    async (_kind, settings) => {
      const { before } = await setup({ settings });
      expect(accountToShow(before, await withConnection('unauthorized'))).toBeNull();
    },
  );

  it('aucun jeton : pas de compte, même s’il en reste un noté', async () => {
    const { before } = await setup({ settings: { ...CONSENTED, account: ACCOUNT } });
    expect(accountToShow(before, await withConnection('connected'))).toBeNull();
  });

  it('jeton collé dont le compte n’est pas encore connu : pas de compte', async () => {
    const { before } = await setup({ settings: WITH_PASTED });
    expect(accountToShow(before, await withConnection('connected'))).toBeNull();
  });
});
