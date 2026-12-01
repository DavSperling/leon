import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import type { IngestPayload } from '../../src/capture/turn';
import { recordExchange } from './capture';
import { createMemoryStore } from './memory-store';
import {
  countPending,
  enqueuePayload,
  flushOutbox,
  forgetOutboxOnTokenChange,
  noteAccount,
  OUTBOX_MAX,
  OUTBOX_MAX_BYTES,
  type OutboxAccount,
  takeDropped,
} from './outbox';
import { CONSENT_VERSION, type KeyValueStore, loadSettings, saveSettings } from './settings';

function payload(externalId: string): IngestPayload {
  return {
    source: { kind: 'chatgpt', external_id: externalId },
    turns: [
      {
        external_id: `${externalId}-u`,
        role: 'user',
        text: 'Bonjour',
        ts: '2026-10-13T09:00:00.000Z',
        capture_mode: 'network',
      },
    ],
  };
}

const respond = (status: number) => async () => new Response(null, { status });
const always = () => true;
// Jetons inventés pour les tests.
const T = 'leon_jeton-invente-t';
const U = 'leon_jeton-invente-u';
const sha256 = (text: string) => createHash('sha256').update(text).digest('hex');

// Un tampon d'une version d'avant la marque : des éléments sans owner.
const legacyOutbox = (...ids: string[]) =>
  ids.map((id) => ({ id, payload: payload(id), createdAt: '2026-11-01T09:00:00.000Z' }));

describe('flushOutbox', () => {
  it('n’envoie un élément qu’avec le jeton qui l’a capté ; les autres attendent', async () => {
    const store = createMemoryStore();
    await enqueuePayload(store, T, payload('t1'));
    await enqueuePayload(store, U, payload('u1'));
    await enqueuePayload(store, T, payload('t2'));
    const sent: string[] = [];
    const post = async (token: string, body: IngestPayload) => {
      sent.push(`${body.source.external_id}:${token}`);
      return new Response(null, { status: 202 });
    };
    expect(await flushOutbox(store, T, post, always)).toBe('connected');
    expect(sent).toEqual([`t1:${T}`, `t2:${T}`]);
    expect(await countPending(store)).toBe(1);
  });

  it('lit un tampon d’avant la marque sans erreur et n’en envoie rien', async () => {
    const store = createMemoryStore();
    await store.set('leon.outbox', legacyOutbox('a', 'b'));
    expect(await countPending(store)).toBe(2);
    const post = async () => {
      throw new Error('ne doit pas être appelé');
    };
    expect(await flushOutbox(store, T, post, always)).toBe('unknown');
    expect(await countPending(store)).toBe(2);
  });

  it('retire l’élément accepté (202) et se dit connecté', async () => {
    const store = createMemoryStore();
    await enqueuePayload(store, T, payload('a'));
    expect(await flushOutbox(store, T, respond(202), always)).toBe('connected');
    expect(await countPending(store)).toBe(0);
  });

  it('garde tout sur un 401 et s’arrête au premier envoi', async () => {
    const store = createMemoryStore();
    await enqueuePayload(store, T, payload('a'));
    await enqueuePayload(store, T, payload('b'));
    let calls = 0;
    const post = async () => {
      calls += 1;
      return new Response(null, { status: 401 });
    };
    expect(await flushOutbox(store, T, post, always)).toBe('unauthorized');
    expect(await countPending(store)).toBe(2);
    expect(calls).toBe(1);
  });

  it('garde tout sur une erreur réseau', async () => {
    const store = createMemoryStore();
    await enqueuePayload(store, T, payload('a'));
    const post = async () => {
      throw new TypeError('Failed to fetch');
    };
    expect(await flushOutbox(store, T, post, always)).toBe('unreachable');
    expect(await countPending(store)).toBe(1);
  });

  it('garde tout sur une erreur du serveur (5xx)', async () => {
    const store = createMemoryStore();
    await enqueuePayload(store, T, payload('a'));
    expect(await flushOutbox(store, T, respond(503), always)).toBe('unreachable');
    expect(await countPending(store)).toBe(1);
  });

  it.each([400, 413])(
    'retire une charge refusée pour toujours (%i) et continue',
    async (status) => {
      const store = createMemoryStore();
      await enqueuePayload(store, T, payload('refusee'));
      await enqueuePayload(store, T, payload('bonne'));
      const sent: string[] = [];
      const post = async (_token: string, body: IngestPayload) => {
        sent.push(body.source.external_id);
        return new Response(null, { status: body.source.external_id === 'refusee' ? status : 202 });
      };
      expect(await flushOutbox(store, T, post, always)).toBe('connected');
      expect(sent).toEqual(['refusee', 'bonne']);
      expect(await countPending(store)).toBe(0);
      // Une perte comme une autre : la popup la dit.
      expect(await takeDropped(store)).toEqual({ refused: 1 });
    },
  );

  it('envoie dans l’ordre d’arrivée', async () => {
    const store = createMemoryStore();
    for (const id of ['a', 'b', 'c']) await enqueuePayload(store, T, payload(id));
    const sent: string[] = [];
    await flushOutbox(
      store,
      T,
      async (_token, body) => {
        sent.push(body.source.external_id);
        return new Response(null, { status: 202 });
      },
      always,
    );
    expect(sent).toEqual(['a', 'b', 'c']);
  });

  it('garde en tampon, sans l’envoyer, ce que shouldSend refuse', async () => {
    const store = createMemoryStore();
    for (const id of ['a', 'coupe', 'b']) await enqueuePayload(store, T, payload(id));
    const sent: string[] = [];
    const post = async (_token: string, body: IngestPayload) => {
      sent.push(body.source.external_id);
      return new Response(null, { status: 202 });
    };
    const connection = await flushOutbox(
      store,
      T,
      post,
      (body) => body.source.external_id !== 'coupe',
    );
    expect(connection).toBe('connected');
    expect(sent).toEqual(['a', 'b']);
    expect(await countPending(store)).toBe(1);
  });

  it('n’envoie rien et reste inconnu quand shouldSend refuse tout', async () => {
    const store = createMemoryStore();
    await enqueuePayload(store, T, payload('a'));
    const post = async () => {
      throw new Error('ne doit pas être appelé');
    };
    expect(await flushOutbox(store, T, post, () => false)).toBe('unknown');
    expect(await countPending(store)).toBe(1);
  });

  it('ne contacte pas le serveur quand le tampon est vide', async () => {
    const post = async () => {
      throw new Error('ne doit pas être appelé');
    };
    expect(await flushOutbox(createMemoryStore(), T, post, always)).toBe('unknown');
  });
});

describe('enqueuePayload', () => {
  it('plafonne le tampon : les plus anciens sortent', async () => {
    const store = createMemoryStore();
    for (let i = 0; i < OUTBOX_MAX + 2; i += 1) await enqueuePayload(store, T, payload(`p${i}`));
    expect(await countPending(store)).toBe(OUTBOX_MAX);
    const sent: string[] = [];
    await flushOutbox(
      store,
      T,
      async (_token, body) => {
        sent.push(body.source.external_id);
        return new Response(null, { status: 202 });
      },
      always,
    );
    expect(sent[0]).toBe('p2');
    expect(sent.at(-1)).toBe(`p${OUTBOX_MAX + 1}`);
  });

  it('compte les échanges sortis par le plafond', async () => {
    const store = createMemoryStore();
    for (let i = 0; i < OUTBOX_MAX + 2; i += 1) await enqueuePayload(store, T, payload(`p${i}`));
    expect(await takeDropped(store)).toEqual({ full: 2 });
    expect(await takeDropped(store)).toEqual({});
  });

  // Au-delà du quota du navigateur, l'écriture échouerait et la capture serait perdue sans un mot.
  it('borne le tampon en octets : les plus anciens sortent et sont comptés', async () => {
    const store = createMemoryStore();
    const third = Math.ceil(OUTBOX_MAX_BYTES / 3);
    for (const id of ['a', 'b', 'c']) await enqueuePayload(store, T, heavyPayload(id, third));
    expect(await countPending(store)).toBe(2);
    expect(await takeDropped(store)).toEqual({ full: 1 });
    const stored = JSON.stringify(await store.get('leon.outbox'));
    expect(new TextEncoder().encode(stored).length).toBeLessThanOrEqual(OUTBOX_MAX_BYTES);
  });

  it('refuse et compte un échange plus gros que tout le tampon', async () => {
    const store = createMemoryStore();
    await enqueuePayload(store, T, payload('petit'));
    await enqueuePayload(store, T, heavyPayload('enorme', OUTBOX_MAX_BYTES + 1));
    expect(await countPending(store)).toBe(1);
    expect(await takeDropped(store)).toEqual({ full: 1 });
  });
});

describe('takeDropped', () => {
  // La popup lit les pertes pendant que le service worker en ajoute : aucune ne doit disparaître.
  it('ne perd pas une perte comptée entre la lecture et l’écriture de la popup', async () => {
    const inner = createMemoryStore();
    await inner.set('leon.dropped', { full: 2 });
    let injected = false;
    const store = {
      async get(key: string) {
        const value = await inner.get(key);
        if (key === 'leon.dropped' && !injected) {
          injected = true;
          await inner.set('leon.dropped', { full: 3 });
        }
        return value;
      },
      set: (key: string, value: unknown) => inner.set(key, value),
    };
    expect(await takeDropped(store)).toEqual({ full: 2 });
    expect(await takeDropped(store)).toEqual({ full: 1 });
    expect(await takeDropped(store)).toEqual({});
  });
});

describe('forgetOutboxOnTokenChange', () => {
  const X = `leon_${'x'.repeat(43)}`;
  const Y = `leon_${'y'.repeat(43)}`;
  const ORG_A = '00000000-0000-4000-8000-00000000000a';
  const ORG_B = '00000000-0000-4000-8000-00000000000b';
  const USER_A = '00000000-0000-4000-8000-0000000000a1';
  const USER_B = '00000000-0000-4000-8000-0000000000b1';
  const A = { userId: USER_A, tenantId: ORG_A };
  const unknown = async () => null;

  it.each([
    ['un autre jeton', Y],
    ['le jeton retiré', null],
  ])('vide le tampon et compte la perte quand le jeton change (%s)', async (_name, next) => {
    const store = createMemoryStore();
    await forgetOutboxOnTokenChange(store, X, unknown);
    await enqueuePayload(store, X, payload('a'));
    await enqueuePayload(store, X, payload('b'));
    await forgetOutboxOnTokenChange(store, next, unknown);
    expect(await countPending(store)).toBe(0);
    expect(await takeDropped(store)).toEqual({ token: 2 });
  });

  it('garde le tampon avec le même jeton', async () => {
    const store = createMemoryStore();
    await forgetOutboxOnTokenChange(store, X, unknown);
    await enqueuePayload(store, X, payload('a'));
    await forgetOutboxOnTokenChange(store, X, unknown);
    expect(await countPending(store)).toBe(1);
  });

  // Des éléments sans owner viennent d'une version d'avant la marque, qui a pu y mêler deux comptes du même espace.
  it.each([
    ['sans jeton noté', null, X],
    ['avec le même jeton', X, X],
    ['avec un jeton du même compte', X, Y],
  ])('vide et compte un tampon d’avant la marque (%s)', async (_name, noted, next) => {
    const store = createMemoryStore();
    if (noted !== null) {
      await forgetOutboxOnTokenChange(store, noted, unknown);
      await noteAccount(store, noted, A);
    }
    await store.set('leon.outbox', legacyOutbox('a', 'b'));
    expect(await forgetOutboxOnTokenChange(store, next, async () => A)).toBe(true);
    expect(await countPending(store)).toBe(0);
    expect(await takeDropped(store)).toEqual({ token: 2 });
  });

  it('garde le tampon quand le nouveau jeton est du même compte', async () => {
    const store = createMemoryStore();
    await forgetOutboxOnTokenChange(store, X, unknown);
    await noteAccount(store, X, A);
    await enqueuePayload(store, X, payload('a'));
    await forgetOutboxOnTokenChange(store, Y, async (token) => (token === Y ? A : null));
    expect(await countPending(store)).toBe(1);
    expect(await takeDropped(store)).toEqual({});
    // L'élément est passé au nouveau jeton, par son empreinte : aucun jeton en clair dans le tampon.
    const stored = JSON.stringify(await store.get('leon.outbox'));
    expect(stored).toContain(sha256(Y));
    expect(stored).not.toContain(X);
    expect(stored).not.toContain(Y);
    // Le compte suit le nouveau jeton : un troisième jeton d'un autre compte vide le tampon.
    await forgetOutboxOnTokenChange(store, X, async () => ({ userId: USER_B, tenantId: ORG_A }));
    expect(await countPending(store)).toBe(0);
  });

  it.each([
    ['d’un autre compte du même espace', async () => ({ userId: USER_B, tenantId: ORG_A })],
    ['du même utilisateur dans un autre espace', async () => ({ userId: USER_A, tenantId: ORG_B })],
    ['dont le compte est inconnu', unknown],
  ])('vide le tampon quand le nouveau jeton est %s', async (_name, accountOf) => {
    const store = createMemoryStore();
    await forgetOutboxOnTokenChange(store, X, unknown);
    await noteAccount(store, X, A);
    await enqueuePayload(store, X, payload('a'));
    await forgetOutboxOnTokenChange(store, Y, accountOf);
    expect(await countPending(store)).toBe(0);
    expect(await takeDropped(store)).toEqual({ token: 1 });
  });

  it('ne tranche pas sur une panne passagère : tampon gardé, nouvel essai plus tard', async () => {
    const store = createMemoryStore();
    await forgetOutboxOnTokenChange(store, X, unknown);
    await noteAccount(store, X, A);
    await enqueuePayload(store, X, payload('a'));
    expect(await forgetOutboxOnTokenChange(store, Y, async () => undefined)).toBe(false);
    expect(await countPending(store)).toBe(1);
    expect(await takeDropped(store)).toEqual({});
    // Capté avec le nouveau jeton avant que la décision soit prise : gardé.
    await enqueuePayload(store, Y, payload('b'));
    // À l'essai suivant, /me répond : même compte, le tampon part avec le nouveau jeton.
    expect(await forgetOutboxOnTokenChange(store, Y, async () => A)).toBe(true);
    expect(await countPending(store)).toBe(2);
    expect(await takeDropped(store)).toEqual({});
    expect(await forgetOutboxOnTokenChange(store, Y, async () => undefined)).toBe(true);
  });

  it('vide le tampon quand le compte de l’ancien jeton n’a jamais été noté', async () => {
    const store = createMemoryStore();
    await forgetOutboxOnTokenChange(store, X, unknown);
    await noteAccount(store, Y, A);
    await enqueuePayload(store, X, payload('a'));
    await forgetOutboxOnTokenChange(store, Y, async () => A);
    expect(await countPending(store)).toBe(0);
  });

  // Le format d'avant le compte : le jeton noté seul, en chaîne, l'organisation sans userId, et des éléments sans
  // owner. Un tel tampon a pu mêler deux comptes du même espace : il ne part avec aucun jeton, même celui qui l'a capté.
  it.each([
    ['le même jeton', X],
    ['un jeton du même compte', Y],
  ])('vide un tampon enregistré avant le compte, avec %s', async (_name, next) => {
    const store = createMemoryStore();
    await store.set('leon.outbox-token', X);
    await store.set('leon.outbox-org', { token: X, tenantId: ORG_A });
    await store.set('leon.outbox', legacyOutbox('a'));
    await forgetOutboxOnTokenChange(store, next, async () => A);
    expect(await countPending(store)).toBe(0);
    expect(await takeDropped(store)).toEqual({ token: 1 });
  });
});

describe('le tampon appartient au compte', () => {
  const TOKEN_A = 'leon_jeton-invente-a';
  const TOKEN_A2 = 'leon_jeton-invente-a-bis';
  const TOKEN_B = 'leon_jeton-invente-b';
  const ORG = '00000000-0000-4000-8000-00000000000a';
  // Ce que /me rend pour chaque jeton : A a deux jetons, B est du même espace.
  const ACCOUNTS: Record<string, OutboxAccount> = {
    [TOKEN_A]: { userId: '00000000-0000-4000-8000-0000000000a1', tenantId: ORG },
    [TOKEN_A2]: { userId: '00000000-0000-4000-8000-0000000000a1', tenantId: ORG },
    [TOKEN_B]: { userId: '00000000-0000-4000-8000-0000000000b1', tenantId: ORG },
  };

  const signIn = (store: KeyValueStore, token: string) =>
    saveSettings(store, {
      token,
      signedIn: true,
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

  // flush() de background.ts, sans navigateur : /ingest répond `ingest`, /me rend le compte du jeton et le note, ou
  // ne répond pas (`me` en panne). Rend « échange:jeton » pour chaque envoi accepté.
  async function runBackground(
    store: KeyValueStore,
    ingest: number,
    me: 'up' | 'down' = 'up',
  ): Promise<string[]> {
    const { token } = await loadSettings(store);
    const accountOf = async (next: string) => {
      if (me === 'down') return undefined;
      const account = ACCOUNTS[next] ?? null;
      if (account) await noteAccount(store, next, account);
      return account;
    };
    if (!(await forgetOutboxOnTokenChange(store, token, accountOf)) || token === null) return [];
    const sent: string[] = [];
    const post = async (used: string, body: IngestPayload) => {
      if (ingest === 202) sent.push(`${body.source.external_id}:${used}`);
      return new Response(null, { status: ingest });
    };
    if ((await flushOutbox(store, token, post, always)) === 'unknown') await accountOf(token);
    return sent;
  }

  it('rien n’est capté sans jeton', async () => {
    const store = createMemoryStore();
    await signIn(store, TOKEN_A);
    await saveSettings(store, { token: null });
    expect(await capture(store, 'c1')).toBe(false);
    expect(await countPending(store)).toBe(0);
  });

  it('A se déconnecte, une capture a lieu, B se connecte : rien de A ne part', async () => {
    const store = createMemoryStore();
    await signIn(store, TOKEN_A);
    await runBackground(store, 202);
    expect(await capture(store, 'a1')).toBe(true);
    expect(await runBackground(store, 503)).toEqual([]);
    await saveSettings(store, { token: null, account: null, signedIn: false });
    expect(await capture(store, 'a2')).toBe(false);
    await signIn(store, TOKEN_B);
    expect(await runBackground(store, 202)).toEqual([]);
    expect(await countPending(store)).toBe(0);
    expect(await takeDropped(store)).toEqual({ token: 1 });
  });

  it('après un 401, B du même espace se connecte : le tampon est vidé et compté comme perdu', async () => {
    const store = createMemoryStore();
    await signIn(store, TOKEN_A);
    await runBackground(store, 202);
    await capture(store, 'a1');
    await capture(store, 'a2');
    expect(await runBackground(store, 401)).toEqual([]);
    await signIn(store, TOKEN_B);
    expect(await runBackground(store, 202)).toEqual([]);
    expect(await countPending(store)).toBe(0);
    expect(await takeDropped(store)).toEqual({ token: 2 });
  });

  it('A se reconnecte après un 401 : son tampon part', async () => {
    const store = createMemoryStore();
    await signIn(store, TOKEN_A);
    await runBackground(store, 202);
    await capture(store, 'a1');
    await capture(store, 'a2');
    expect(await runBackground(store, 401)).toEqual([]);
    await signIn(store, TOKEN_A2);
    expect(await runBackground(store, 202)).toEqual([`a1:${TOKEN_A2}`, `a2:${TOKEN_A2}`]);
    expect(await countPending(store)).toBe(0);
    expect(await takeDropped(store)).toEqual({});
  });

  // A a un échange en attente ; B se connecte pendant une panne de /me et capte ; puis A revient.
  async function bCapturesDuringOutage(store: KeyValueStore): Promise<void> {
    await signIn(store, TOKEN_A);
    await runBackground(store, 202);
    expect(await capture(store, 'a1')).toBe(true);
    expect(await runBackground(store, 503)).toEqual([]);
    await signIn(store, TOKEN_B);
    expect(await runBackground(store, 202, 'down')).toEqual([]);
    expect(await capture(store, 'b1')).toBe(true);
    expect(await runBackground(store, 202, 'down')).toEqual([]);
  }

  it.each([
    ['avec le même jeton', TOKEN_A],
    ['avec un nouveau jeton du même compte', TOKEN_A2],
  ])(
    'B capte pendant une panne de /me, puis A revient %s : rien de B ne part chez A',
    async (_name, back) => {
      const store = createMemoryStore();
      await bCapturesDuringOutage(store);
      await signIn(store, back);
      expect(await runBackground(store, 202)).toEqual([`a1:${back}`]);
      expect(await countPending(store)).toBe(0);
      expect(await takeDropped(store)).toEqual({ token: 1 });
    },
  );

  it('B capte pendant une panne de /me, puis /me répond pour B : seul ce que A a capté est perdu', async () => {
    const store = createMemoryStore();
    await bCapturesDuringOutage(store);
    expect(await runBackground(store, 202)).toEqual([`b1:${TOKEN_B}`]);
    expect(await countPending(store)).toBe(0);
    expect(await takeDropped(store)).toEqual({ token: 1 });
  });
});

// Une charge d'au moins `bytes` octets en UTF-8 (« é » en vaut deux), en tours de 20 000 caractères au plus.
function heavyPayload(externalId: string, bytes: number): IngestPayload {
  const turns = Math.ceil(bytes / 2 / 20_000);
  return {
    source: { kind: 'chatgpt', external_id: externalId },
    turns: Array.from({ length: turns }, (_, i) => ({
      external_id: `${externalId}-${i}`,
      role: 'user' as const,
      text: 'é'.repeat(20_000),
      ts: '2026-10-13T09:00:00.000Z',
      capture_mode: 'network' as const,
    })),
  };
}
