import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import type { IngestPayload } from '../../src/capture/turn';
import { createMemoryStore } from './memory-store';
import {
  countPending,
  enqueuePayload,
  flushOutbox,
  forgetOutboxOnTokenChange,
  noteAccount,
  OUTBOX_MAX,
  OUTBOX_MAX_BYTES,
  takeDropped,
} from './outbox';
import type { KeyValueStore } from './settings';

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

  // Le format d'une version d'avant la marque (1.0.0 sous Chrome, 0.9.0 sous Zen) : le jeton du dernier envoi noté en
  // clair, l'organisation sans userId, des éléments sans owner.
  async function legacyStore(store: KeyValueStore, noted: unknown): Promise<void> {
    if (noted !== undefined) await store.set('leon.outbox-token', noted);
    await store.set('leon.outbox-org', { token: X, tenantId: ORG_A });
    await store.set('leon.outbox', legacyOutbox('a', 'b'));
  }

  it('adopte, une seule fois, les éléments sans marque d’un tampon noté avec le jeton actuel : ils partent avec lui', async () => {
    const store = createMemoryStore();
    await legacyStore(store, X);
    // Marqué par un autre jeton : jamais adopté, il ne part pas avec X.
    await enqueuePayload(store, Y, payload('y'));
    const asked = async () => {
      throw new Error('le même jeton : rien à demander au serveur');
    };
    expect(await forgetOutboxOnTokenChange(store, X, asked)).toBe(true);
    expect(await countPending(store)).toBe(2);
    expect(await takeDropped(store)).toEqual({ token: 1 });
    expect(await store.get('leon.outbox-token')).toBe(sha256(X));
    // La note est devenue l'empreinte : des éléments sans owner arrivés après ne sont plus adoptés.
    await store.set('leon.outbox', [
      ...((await store.get('leon.outbox')) as unknown[]),
      ...legacyOutbox('c'),
    ]);
    expect(await forgetOutboxOnTokenChange(store, X, asked)).toBe(true);
    expect(await countPending(store)).toBe(2);
    expect(await takeDropped(store)).toEqual({ token: 1 });
    const sent: string[] = [];
    const post = async (token: string, body: IngestPayload) => {
      sent.push(`${body.source.external_id}:${token}`);
      return new Response(null, { status: 202 });
    };
    expect(await flushOutbox(store, X, post, always)).toBe('connected');
    expect(sent).toEqual([`a:${X}`, `b:${X}`]);
  });

  // Tout autre tampon d'avant la marque est vidé : cette version a pu y mêler deux comptes du même espace, et rien ne
  // dit qu'il a été capté avec le jeton actuel.
  it.each([
    ['sans note', undefined, X],
    ['noté avec un autre jeton en clair, même du même compte', X, Y],
    ['noté avec le jeton actuel, jeton retiré depuis', X, null],
    ['noté sans jeton, toujours sans jeton', null, null],
    ['avec une note d’une autre forme', { token: X }, X],
    ['avec l’empreinte du jeton actuel', sha256(X), X],
  ])('vide et compte un tampon d’avant la marque (%s)', async (_name, noted, next) => {
    const store = createMemoryStore();
    await legacyStore(store, noted);
    expect(await forgetOutboxOnTokenChange(store, next, async () => A)).toBe(true);
    expect(await countPending(store)).toBe(0);
    expect(await takeDropped(store)).toEqual({ token: 2 });
  });

  it('vide et compte les éléments sans owner même quand l’ancien jeton passe ses éléments au nouveau', async () => {
    const store = createMemoryStore();
    await forgetOutboxOnTokenChange(store, X, unknown);
    await noteAccount(store, X, A);
    await enqueuePayload(store, X, payload('marque'));
    await store.set('leon.outbox', [
      ...((await store.get('leon.outbox')) as unknown[]),
      ...legacyOutbox('a'),
    ]);
    expect(await forgetOutboxOnTokenChange(store, Y, async () => A)).toBe(true);
    expect(await countPending(store)).toBe(1);
    expect(await takeDropped(store)).toEqual({ token: 1 });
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

  // Le jeton ne vit que dans les réglages : les notes du tampon n'en gardent que l'empreinte, et celles d'une version
  // d'avant, qui gardaient le jeton lui-même, sont écrasées dès le premier passage, tampon adopté ou non.
  describe('aucune copie du jeton', () => {
    // Un magasin dont on peut relire toutes les valeurs.
    function openStore(): KeyValueStore & { dump: () => string } {
      const data = new Map<string, unknown>();
      return {
        get: async (key) => data.get(key),
        set: async (key, value) => {
          data.set(key, value);
        },
        dump: () => JSON.stringify([...data.values()]),
      };
    }

    it('le compte et la dernière décision ne notent que l’empreinte', async () => {
      const store = openStore();
      await forgetOutboxOnTokenChange(store, X, unknown);
      await noteAccount(store, X, A);
      await forgetOutboxOnTokenChange(store, null, unknown);
      expect(store.dump()).not.toContain(X.slice(5));
      expect(store.dump()).toContain(sha256(X));
    });

    it.each([
      ['le jeton retiré', null],
      ['le même jeton', X],
      ['un autre jeton', Y],
    ])('les notes d’une version d’avant sont écrasées, avec %s', async (_name, next) => {
      const store = openStore();
      await legacyStore(store, X);
      expect(await forgetOutboxOnTokenChange(store, next, async () => A)).toBe(true);
      expect(store.dump()).not.toContain(X.slice(5));
    });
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
