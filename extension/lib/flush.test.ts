import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { API_PATHS } from '../../src/capture/api-contract';
import type { IngestPayload } from '../../src/capture/turn';
import { recordExchange } from './capture';
import { flush } from './flush';
import { createMemoryStore } from './memory-store';
import { countPending, OUTBOX_KEY, takeDropped } from './outbox';
import {
  CONSENT_VERSION,
  type KeyValueStore,
  loadSettings,
  loadStatus,
  SETTINGS_KEY,
  STATUS_KEY,
  saveSettings,
  saveStatus,
} from './settings';
import { savePastedToken, signOut } from './sign-in';

// Jetons inventés. A a deux jetons, B est du même espace ; un jeton absent de PROFILES est refusé (401).
const TOKEN_A = 'leon_jeton-invente-a';
const TOKEN_A2 = 'leon_jeton-invente-a-bis';
const TOKEN_B = 'leon_jeton-invente-b';
const ORG = '00000000-0000-4000-8000-00000000000a';
const profile = (userId: string, userName: string) => ({
  userId,
  tenantId: ORG,
  userName,
  email: `${userName.toLowerCase()}@example.com`,
  organizationName: 'Atelier',
});
const PROFILES: Record<string, ReturnType<typeof profile>> = {
  [TOKEN_A]: profile('00000000-0000-4000-8000-0000000000a1', 'Ada'),
  [TOKEN_A2]: profile('00000000-0000-4000-8000-0000000000a1', 'Ada'),
  [TOKEN_B]: profile('00000000-0000-4000-8000-0000000000b1', 'Bea'),
};

// Le serveur, sans réseau : /ingest répond `ingest` ; /me rend le profil du jeton, ou ne répond pas (`me` en panne).
// `beforeMe` passe avant la réponse de /me. Chaque envoi accepté est noté « échange:jeton ».
const server = {
  ingest: 202,
  me: 'up' as 'up' | 'down',
  beforeMe: async () => {},
  sent: [] as string[],
};

beforeEach(() => {
  Object.assign(server, { ingest: 202, me: 'up', beforeMe: async () => {}, sent: [] });
  vi.stubGlobal('fetch', async (url: URL, init: RequestInit) => {
    const token = (init.headers as Record<string, string>).Authorization?.replace('Bearer ', '');
    if (token === undefined) throw new Error('sans jeton');
    if (url.pathname === API_PATHS.ingest) {
      const body = JSON.parse(String(init.body)) as IngestPayload;
      if (server.ingest === 202) server.sent.push(`${body.source.external_id}:${token}`);
      return new Response(null, { status: server.ingest });
    }
    if (url.pathname === API_PATHS.me) {
      await server.beforeMe();
      if (server.me === 'down') throw new TypeError('Failed to fetch');
      const found = PROFILES[token];
      return found ? Response.json(found) : new Response(null, { status: 401 });
    }
    throw new Error(`appel inattendu : ${url.pathname}`);
  });
});

afterEach(() => vi.unstubAllGlobals());

// Un envoi de l'arrière-plan ; rend les envois acceptés.
async function send(
  store: KeyValueStore,
  ingest = 202,
  me: 'up' | 'down' = 'up',
): Promise<string[]> {
  Object.assign(server, { ingest, me, sent: [] });
  await flush(store);
  return server.sent;
}

const connect = (store: KeyValueStore, token: string, signedIn = true) =>
  saveSettings(store, {
    token,
    signedIn,
    consentAt: '2026-11-29T09:00:00.000Z',
    consentVersion: CONSENT_VERSION,
  });

const capture = (store: KeyValueStore, conversationId: string) =>
  recordExchange(store, {
    type: 'leon/exchange',
    exchange: {
      site: 'chatgpt',
      conversationId,
      title: null,
      user: { messageId: `${conversationId}-u`, text: 'Bonjour', ts: '2026-11-29T09:30:00.000Z' },
      assistant: {
        messageId: `${conversationId}-a`,
        text: 'Bonjour !',
        ts: '2026-11-29T09:30:00.000Z',
      },
    },
  });

describe('le tampon appartient au compte', () => {
  it('rien n’est capté sans jeton', async () => {
    const store = createMemoryStore();
    await connect(store, TOKEN_A);
    await saveSettings(store, { token: null });
    expect(await capture(store, 'c1')).toBe(false);
    expect(await countPending(store)).toBe(0);
  });

  it('A se déconnecte, une capture a lieu, B se connecte : rien de A ne part', async () => {
    const store = createMemoryStore();
    await connect(store, TOKEN_A);
    await send(store);
    expect(await capture(store, 'a1')).toBe(true);
    expect(await send(store, 503)).toEqual([]);
    await saveSettings(store, { token: null, account: null, signedIn: false });
    expect(await capture(store, 'a2')).toBe(false);
    await connect(store, TOKEN_B);
    expect(await send(store)).toEqual([]);
    expect(await countPending(store)).toBe(0);
    expect(await takeDropped(store)).toEqual({ token: 1 });
  });

  it('après un 401, B du même espace se connecte : le tampon est vidé et compté comme perdu', async () => {
    const store = createMemoryStore();
    await connect(store, TOKEN_A);
    await send(store);
    await capture(store, 'a1');
    await capture(store, 'a2');
    expect(await send(store, 401)).toEqual([]);
    await connect(store, TOKEN_B);
    expect(await send(store)).toEqual([]);
    expect(await countPending(store)).toBe(0);
    expect(await takeDropped(store)).toEqual({ token: 2 });
  });

  it('A se reconnecte après un 401 : son tampon part', async () => {
    const store = createMemoryStore();
    await connect(store, TOKEN_A);
    await send(store);
    await capture(store, 'a1');
    await capture(store, 'a2');
    expect(await send(store, 401)).toEqual([]);
    await connect(store, TOKEN_A2);
    expect(await send(store)).toEqual([`a1:${TOKEN_A2}`, `a2:${TOKEN_A2}`]);
    expect(await countPending(store)).toBe(0);
    expect(await takeDropped(store)).toEqual({});
  });

  // A a un échange en attente ; B se connecte pendant une panne de /me et capte ; puis A revient.
  async function bCapturesDuringOutage(store: KeyValueStore): Promise<void> {
    await connect(store, TOKEN_A);
    await send(store);
    expect(await capture(store, 'a1')).toBe(true);
    expect(await send(store, 503)).toEqual([]);
    await connect(store, TOKEN_B);
    expect(await send(store, 202, 'down')).toEqual([]);
    expect(await capture(store, 'b1')).toBe(true);
    expect(await send(store, 202, 'down')).toEqual([]);
  }

  it.each([
    ['avec le même jeton', TOKEN_A],
    ['avec un nouveau jeton du même compte', TOKEN_A2],
  ])(
    'B capte pendant une panne de /me, puis A revient %s : rien de B ne part chez A',
    async (_name, back) => {
      const store = createMemoryStore();
      await bCapturesDuringOutage(store);
      await connect(store, back);
      expect(await send(store)).toEqual([`a1:${back}`]);
      expect(await countPending(store)).toBe(0);
      expect(await takeDropped(store)).toEqual({ token: 1 });
    },
  );

  it('B capte pendant une panne de /me, puis /me répond pour B : seul ce que A a capté est perdu', async () => {
    const store = createMemoryStore();
    await bCapturesDuringOutage(store);
    expect(await send(store)).toEqual([`b1:${TOKEN_B}`]);
    expect(await countPending(store)).toBe(0);
    expect(await takeDropped(store)).toEqual({ token: 1 });
  });

  it('en pause, ce qui attend ne part pas', async () => {
    const store = createMemoryStore();
    await connect(store, TOKEN_A);
    await capture(store, 'a1');
    expect(await send(store, 503)).toEqual([]);
    await saveSettings(store, { paused: true });
    expect(await send(store)).toEqual([]);
    expect(await countPending(store)).toBe(1);
  });
});

describe('le compte et l’état', () => {
  it('note le compte de /me, même pour un jeton collé', async () => {
    const store = createMemoryStore();
    await connect(store, TOKEN_A, false);
    await send(store);
    expect((await loadSettings(store)).account).toEqual({
      space: 'Atelier',
      email: 'ada@example.com',
    });
    expect((await loadStatus(store)).connection).toBe('connected');
  });

  it('note un jeton refusé', async () => {
    const store = createMemoryStore();
    await connect(store, 'leon_jeton-invente-refuse');
    await send(store);
    expect((await loadStatus(store)).connection).toBe('unauthorized');
  });

  // Sans cela, la lecture des pages, que le refus coupe (bridge.ts), reprendrait à la première coupure de réseau.
  it('un échange attend : un serveur en panne, ou qui ne répond pas, ne lève pas un refus', async () => {
    const store = createMemoryStore();
    await connect(store, TOKEN_A);
    await capture(store, 'a1');
    expect(await send(store, 401)).toEqual([]);
    expect((await loadStatus(store)).connection).toBe('unauthorized');
    // /ingest en panne, puis sans réponse du tout : l'échange attend toujours, le jeton reste refusé.
    expect(await send(store, 503)).toEqual([]);
    expect((await loadStatus(store)).connection).toBe('unauthorized');
    vi.stubGlobal('fetch', async () => {
      throw new TypeError('Failed to fetch');
    });
    await flush(store);
    expect(await loadStatus(store)).toMatchObject({ connection: 'unauthorized', pending: 1 });
  });

  it('rien à envoyer : /me en panne ne lève pas un refus, /me qui accepte le jeton le lève', async () => {
    const store = createMemoryStore();
    await connect(store, TOKEN_A);
    await saveStatus(store, { connection: 'unauthorized' });
    await send(store, 202, 'down');
    expect((await loadStatus(store)).connection).toBe('unauthorized');
    await send(store);
    expect((await loadStatus(store)).connection).toBe('connected');
  });

  // Le tampon d'un autre jeton attend que /me dise à qui il est : cette panne-là ne lève pas un refus non plus.
  it('tampon d’un autre jeton à trancher, /me en panne : ne lève pas un refus', async () => {
    const store = createMemoryStore();
    await connect(store, TOKEN_A);
    await send(store);
    await capture(store, 'a1');
    expect(await send(store, 503)).toEqual([]);
    await connect(store, TOKEN_B);
    await saveStatus(store, { connection: 'unauthorized' });
    expect(await send(store, 202, 'down')).toEqual([]);
    expect(await loadStatus(store)).toMatchObject({ connection: 'unauthorized', pending: 1 });
  });

  it('sans refus avant, une panne est notée « injoignable »', async () => {
    const store = createMemoryStore();
    await connect(store, TOKEN_A);
    await send(store);
    await send(store, 202, 'down');
    expect((await loadStatus(store)).connection).toBe('unreachable');
  });

  // « Se connecter » pendant un envoi fait avec l'ancien jeton : son refus ne vaut pas pour le nouveau.
  it('n’écrit pas l’état de l’ancien jeton une fois le jeton changé pendant l’envoi', async () => {
    const store = createMemoryStore();
    await connect(store, 'leon_jeton-invente-refuse');
    server.beforeMe = async () => {
      await connect(store, TOKEN_A);
      await saveStatus(store, { connection: 'unknown' });
    };
    await flush(store);
    expect((await loadStatus(store)).connection).toBe('unknown');
  });

  // Même chose quand « Se connecter » écrit le nouveau jeton puis « unknown » après /me, juste avant l'écriture de l'état.
  it('n’écrit pas l’état de l’ancien jeton quand le jeton change juste avant l’écriture', async () => {
    const memory = createMemoryStore();
    let meCalled = false;
    let signedIn = false;
    const store: KeyValueStore = {
      get: async (key) => {
        if (key === OUTBOX_KEY && meCalled && !signedIn) {
          signedIn = true;
          await connect(memory, TOKEN_A);
          await saveStatus(memory, { connection: 'unknown' });
        }
        return memory.get(key);
      },
      set: (key, value) => memory.set(key, value),
    };
    await connect(store, 'leon_jeton-invente-refuse');
    server.beforeMe = async () => {
      meCalled = true;
    };
    await flush(store);
    expect(signedIn).toBe(true);
    expect((await loadStatus(store)).connection).toBe('unknown');
  });
});

// La page d'options enregistre un autre jeton pendant que l'arrière-plan envoie : le refus noté ne vaut que pour le
// jeton que Leon a refusé. Le magasin de la page lance l'envoi de l'arrière-plan au moment voulu, puis tarde un peu.
describe('un autre jeton est enregistré pendant un envoi', () => {
  const tarde = () => new Promise((resolve) => setTimeout(resolve, 20));
  const paste = (store: KeyValueStore, token: string) =>
    savePastedToken({ store, revoke: async () => new Response(null, { status: 204 }) }, token);

  it('le refus de l’ancien jeton ne passe pas au nouveau, même serveur en panne', async () => {
    const memory = createMemoryStore();
    await connect(memory, TOKEN_A, false);
    await saveStatus(memory, { connection: 'unauthorized' });
    server.me = 'down';
    let sending: Promise<void> | undefined;
    const page: KeyValueStore = {
      get: (key) => memory.get(key),
      set: async (key, value) => {
        // L'envoi part avec le nouveau jeton juste avant que la page remette l'état à « inconnu ».
        if (key === STATUS_KEY && sending === undefined) {
          sending = flush(memory);
          await tarde();
        }
        await memory.set(key, value);
      },
    };
    expect(await paste(page, TOKEN_B)).toBe('saved');
    await sending;
    expect((await loadStatus(memory)).connection).toBe('unreachable');
  });

  it('le refus du nouveau jeton n’est pas effacé par la remise à « inconnu »', async () => {
    const memory = createMemoryStore();
    await connect(memory, TOKEN_A, false);
    let sending: Promise<void> | undefined;
    const page: KeyValueStore = {
      get: (key) => memory.get(key),
      set: async (key, value) => {
        await memory.set(key, value);
        // L'envoi part dès que le nouveau jeton est écrit, et Leon le refuse avant la suite de la page.
        if (key === SETTINGS_KEY && sending === undefined) {
          sending = flush(memory);
          await tarde();
        }
      },
    };
    expect(await paste(page, 'leon_jeton-invente-refuse')).toBe('saved');
    await sending;
    expect((await loadStatus(memory)).connection).toBe('unauthorized');
  });
});

// « Se déconnecter » sans réponse du serveur : le jeton tiré reste valide là-bas, il ne doit rester nulle part ici.
it('après « Se déconnecter », aucune valeur du magasin ne garde le jeton', async () => {
  const data = new Map<string, unknown>();
  const store: KeyValueStore = {
    get: async (key) => data.get(key),
    set: async (key, value) => {
      data.set(key, value);
    },
  };
  await connect(store, TOKEN_A);
  await send(store);
  const revoke = async (): Promise<Response> => {
    throw new TypeError('Failed to fetch');
  };
  expect(await signOut({ store, revoke })).toBe(false);
  await send(store);
  expect(JSON.stringify([...data.values()])).not.toContain(TOKEN_A);
});
