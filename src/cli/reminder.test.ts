import { existsSync } from 'node:fs';
import { mkdtemp, rm, utimes } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  API_PATHS,
  RAPPEL_MESSAGE_MAX,
  type RappelRequest,
  RappelRequestSchema,
} from '../capture/api-contract';
import { maskSecrets, SECRET_MASK } from '../capture/mask-secrets';
import { QUERY_MAX_CHARS } from '../lib/search-limits';
import { addUsage, writeConsent } from './consent';
import type { GitRunner } from './project-key';
import {
  askExcerpts,
  askReminder,
  EXTRAITS_TIMEOUT_MS,
  HOOK_OUTPUT_MAX_CHARS,
  REMINDER_TIMEOUT_MS,
  runReminder,
} from './reminder';
import { hasTemoin, TEMOIN_MAX_AGE_MS, temoinPath, writeTemoin } from './temoins';

// La purge des vieux témoins, réelle, sauf quand un cas la fait échouer.
const purge = vi.hoisted(() => ({ fails: false }));
vi.mock('./temoins', async (importOriginal) => {
  const real = await importOriginal<typeof import('./temoins')>();
  return {
    ...real,
    purgeOldTemoins: async (...args: Parameters<typeof real.purgeOldTemoins>) => {
      if (purge.fails) throw new Error('disque en panne');
      return real.purgeOldTemoins(...args);
    },
  };
});

const env = { url: 'http://localhost:3000', token: `leon_${'a'.repeat(43)}` };
const serverEnv = { LEON_URL: env.url, LEON_TOKEN: env.token };
const SESSION = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee';
const LINE =
  '<rappel-leon>Le fil de la branche amos/etude (id 3f2a) touche à ce message.</rappel-leon>';
// Un faux secret assemblé à l'exécution : aucun jeton réaliste n'est écrit dans le dépôt.
const FAKE_SECRET = `sk-ant-${'aB3dE5gH7jK9mN1pQ2sT4vW6xY8zC0fL'.slice(0, 30)}`;

const asFetch = (fn: unknown) => fn as typeof fetch;
const answering = (response: () => Response) => vi.fn(async () => response());
// Un serveur qui ne répond jamais : seul le signal de la requête le fait sortir.
const neverAnswers = (_url: URL, init: RequestInit) =>
  new Promise<Response>((_resolve, reject) => {
    init.signal?.addEventListener('abort', () => reject(init.signal?.reason));
  });
const bodyOf = (fetchImpl: ReturnType<typeof vi.fn>): RappelRequest => {
  const [, init] = (fetchImpl.mock.calls[0] ?? []) as unknown as [URL, RequestInit];
  return RappelRequestSchema.parse(JSON.parse(String(init.body)));
};

afterEach(() => vi.restoreAllMocks());

// L'accord local (C7) de chaque cas, dans des HOME temporaires : jamais le vrai ~/.leon.
let homes: string;
let withRappel: string;
let withoutRappel: string;
let withdrawn: string;
let codexHome: string;
beforeAll(async () => {
  homes = await mkdtemp(join(tmpdir(), 'leon-rappel-'));
  withRappel = join(homes, 'avec');
  withoutRappel = join(homes, 'sans');
  withdrawn = join(homes, 'retire');
  codexHome = join(homes, 'codex');
  await writeConsent(withRappel, 'claude_code', 2);
  await addUsage(withRappel, 'claude_code', 'lecture');
  await addUsage(withRappel, 'claude_code', 'rappel');
  await writeConsent(withoutRappel, 'claude_code', 2);
  await addUsage(withoutRappel, 'claude_code', 'lecture');
  await writeConsent(withdrawn, 'claude_code', 0);
  await writeConsent(codexHome, 'codex', 2);
});
afterAll(() => rm(homes, { recursive: true, force: true }));

describe('askReminder', () => {
  const consent = (usages: ('lecture' | 'rappel')[]) => ({
    version: 2,
    installe_le: new Date('2026-11-11T10:00:00Z'),
    usages,
    usages_le: {},
    refus: [],
  });
  const ask = (
    fetchImpl: unknown,
    over: Partial<Parameters<typeof askReminder>[0]> = {},
  ): Promise<string> =>
    askReminder({
      fetch: asFetch(fetchImpl),
      server: env,
      consent: consent(['lecture', 'rappel']),
      outil: 'claude_code',
      projet: 'github.com/acme/leon',
      branche: 'amos/etude',
      session: SESSION,
      message: 'où en est la branche etude ?',
      ...over,
    });

  it('envoie le corps de C8 avec le jeton, et rend la ligne', async () => {
    const fetchImpl = answering(() => Response.json({ texte: LINE }));

    expect(await ask(fetchImpl)).toBe(LINE);

    const [url, init] = fetchImpl.mock.calls[0] as unknown as [URL, RequestInit];
    expect(url.href).toBe(new URL(API_PATHS.rappel, env.url).href);
    expect(init.method).toBe('POST');
    expect(init.headers).toEqual({
      Authorization: `Bearer ${env.token}`,
      'Content-Type': 'application/json',
    });
    expect(bodyOf(fetchImpl)).toEqual({
      projet: 'github.com/acme/leon',
      branche: 'amos/etude',
      session: SESSION,
      message: 'où en est la branche etude ?',
      outil: 'claude_code',
      usages: ['lecture', 'rappel'],
    });
  });

  it.each([
    ['aucun accord', null],
    ['un accord sans usage', consent([])],
    ['un accord sans rappel', consent(['lecture'])],
  ])('sans l’usage rappel (%s) : aucune requête', async (_name, accord) => {
    const fetchImpl = answering(() => Response.json({ texte: LINE }));

    expect(await ask(fetchImpl, { consent: accord })).toBe('');
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('un message vide ne part pas', async () => {
    const fetchImpl = answering(() => Response.json({ texte: LINE }));

    expect(await ask(fetchImpl, { message: '' })).toBe('');
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('masque le message puis le coupe à 2 000 caractères : un faux secret ne part jamais', async () => {
    const fetchImpl = answering(() => Response.json({ texte: '' }));
    const message = `${'a '.repeat(900)}${FAKE_SECRET} ${'b'.repeat(500)}`;

    await ask(fetchImpl, { message });

    const sent = bodyOf(fetchImpl).message;
    expect(sent).toContain(SECRET_MASK);
    expect(sent).not.toContain(FAKE_SECRET);
    expect(sent.length).toBeLessThanOrEqual(RAPPEL_MESSAGE_MAX);

    // Le secret au-delà des 2 000 premiers caractères ne part pas.
    const far = answering(() => Response.json({ texte: '' }));
    await ask(far, { message: `${'a'.repeat(RAPPEL_MESSAGE_MAX)}${FAKE_SECRET}` });
    expect(bodyOf(far).message).toBe('a'.repeat(RAPPEL_MESSAGE_MAX));

    // À cheval sur la borne, coupé avant le masque, il serait trop court pour son motif et partirait en morceau.
    const across = answering(() => Response.json({ texte: '' }));
    await ask(across, { message: `${'a '.repeat((RAPPEL_MESSAGE_MAX - 20) / 2)}${FAKE_SECRET}` });
    expect(bodyOf(across).message).not.toContain('sk-ant-');
  });

  it('un message qui grossit en étant masqué reste sous la borne du serveur', async () => {
    const fetchImpl = answering(() => Response.json({ texte: '' }));
    // Chaque « ;Pwd=a » devient « ;Pwd=[secret masqué] » : le texte masqué est plus long que celui d'origine.
    await ask(fetchImpl, { message: ';Pwd=a'.repeat(500) });

    const sent = bodyOf(fetchImpl).message;
    expect(sent).toContain(SECRET_MASK);
    expect(sent.length).toBeLessThanOrEqual(RAPPEL_MESSAGE_MAX);
  });

  it.each([
    ['un 404 (serveur ancien)', () => new Response('{}', { status: 404 })],
    ['un 400 (serveur ancien)', () => new Response('{}', { status: 400 })],
    ['un 401', () => new Response('{}', { status: 401 })],
    ['un 500', () => new Response('{}', { status: 500 })],
    ['un corps non conforme', () => Response.json({ texte: 3 })],
    ['un corps non JSON', () => new Response('<html>', { status: 200 })],
  ])('rend vide sur %s', async (_name, response) => {
    expect(await ask(answering(response))).toBe('');
  });

  it('rend vide quand la connexion est refusée', async () => {
    const refused = vi.fn(async () => {
      throw new TypeError('fetch failed');
    });

    expect(await ask(refused)).toBe('');
  });

  it('un seul signal de 1,5 s pour toute la demande', async () => {
    const timeout = vi.spyOn(AbortSignal, 'timeout');

    await ask(answering(() => Response.json({ texte: LINE })));

    expect(REMINDER_TIMEOUT_MS).toBe(1500);
    expect(timeout).toHaveBeenCalledTimes(1);
    expect(timeout).toHaveBeenCalledWith(1500);
  });

  it('un serveur lent : vide en moins de 2 s', async () => {
    const started = Date.now();

    expect(await ask(neverAnswers)).toBe('');

    expect(Date.now() - started).toBeLessThan(2000);
  });
});

describe('runReminder', () => {
  const hookJson = (extra: Record<string, unknown> = {}) =>
    JSON.stringify({
      session_id: SESSION,
      hook_event_name: 'UserPromptSubmit',
      cwd: '/projets/leon',
      prompt: 'où en est la branche etude ?',
      ...extra,
    });

  function setup(input: {
    stdin: string;
    home?: string;
    env?: Record<string, string | undefined>;
    fetch?: unknown;
  }) {
    const out: string[] = [];
    const err: string[] = [];
    const fetchImpl = input.fetch ?? answering(() => Response.json({ texte: LINE }));
    const git: GitRunner = vi.fn(async (args: string[]) =>
      args[0] === 'branch' ? 'amos/etude' : 'git@github.com:Acme/Leon.git',
    );
    const run = () =>
      runReminder({
        stdin: Readable.from([input.stdin]),
        env: input.env ?? serverEnv,
        cwd: '/leon',
        home: input.home ?? withRappel,
        git,
        fetch: asFetch(fetchImpl),
        out: (text) => out.push(text),
        err: (text) => err.push(text),
      });
    return { run, out, err, git, fetchImpl: fetchImpl as ReturnType<typeof vi.fn> };
  }

  it('lit le message du JSON du crochet, le demande pour le projet et la branche du cwd, et écrit la ligne seule', async () => {
    const { run, out, err, fetchImpl } = setup({ stdin: hookJson() });

    expect(await run()).toBe(0);

    expect(out).toEqual([LINE]);
    expect(err).toEqual([]);
    expect(bodyOf(fetchImpl)).toMatchObject({
      projet: 'github.com/acme/leon',
      branche: 'amos/etude',
      session: SESSION,
      message: 'où en est la branche etude ?',
      outil: 'claude_code',
    });
  });

  it('un texte vide du serveur : rien sur la sortie standard', async () => {
    const { run, out } = setup({
      stdin: hookJson(),
      fetch: answering(() => Response.json({ texte: '' })),
    });

    expect(await run()).toBe(0);
    expect(out).toEqual([]);
  });

  it.each([
    ['sans l’usage rappel', () => ({ home: withoutRappel })],
    ['sans accord', () => ({ home: join(homes, 'absent') })],
    ['l’accord retiré', () => ({ home: withdrawn })],
  ])('%s : rien ne part, rien ne s’écrit, code 0', async (_name, over) => {
    const { run, out, fetchImpl, git } = setup({ stdin: hookJson(), ...over() });

    expect(await run()).toBe(0);

    expect(fetchImpl).not.toHaveBeenCalled();
    expect(git).not.toHaveBeenCalled();
    expect(out).toEqual([]);
  });

  it.each([
    [
      'une entrée Cursor (cursor_version)',
      () => hookJson({ cursor_version: '3.29.9' }),
      () => serverEnv,
    ],
    ['CURSOR_VERSION', () => hookJson(), () => ({ ...serverEnv, CURSOR_VERSION: '3.29.9' })],
    [
      'un transcript de Codex',
      () => hookJson({ transcript_path: `${homes}/.codex/sessions/2026/11/11/rollout.jsonl` }),
      () => ({ ...serverEnv, CODEX_HOME: join(homes, '.codex') }),
    ],
  ])('lancée par un autre outil (%s) : rien du tout', async (_name, stdin, env) => {
    const { run, out, err, fetchImpl } = setup({ stdin: stdin(), env: env() });

    expect(await run()).toBe(0);

    expect(fetchImpl).not.toHaveBeenCalled();
    expect(out).toEqual([]);
    expect(err).toEqual([]);
  });

  it.each([
    ['sans message', () => hookJson({ prompt: '' })],
    ['sans champ prompt', () => JSON.stringify({ session_id: SESSION, cwd: '/projets/leon' })],
    ['sans session', () => JSON.stringify({ prompt: 'bonjour', cwd: '/projets/leon' })],
    ['une entrée vide', () => ''],
    ['une entrée illisible', () => '{pas du json'],
  ])('%s : aucune requête', async (_name, stdin) => {
    const { run, out, fetchImpl } = setup({ stdin: stdin() });

    expect(await run()).toBe(0);
    expect(fetchImpl).not.toHaveBeenCalled();
    expect(out).toEqual([]);
  });

  it.each([
    ['un 404', answering(() => new Response('{}', { status: 404 }))],
    ['un 400', answering(() => new Response('{}', { status: 400 }))],
    [
      'une connexion refusée',
      vi.fn(async () => {
        throw new TypeError('fetch failed');
      }),
    ],
  ])(
    'serveur ancien ou absent (%s) : rien sur la sortie standard, code 0',
    async (_name, fetch) => {
      const { run, out } = setup({ stdin: hookJson(), fetch });

      expect(await run()).toBe(0);
      expect(out).toEqual([]);
    },
  );

  it('un serveur lent : rien sur la sortie standard, en moins de 2 s, code 0', async () => {
    const { run, out } = setup({ stdin: hookJson(), fetch: neverAnswers });
    const started = Date.now();

    expect(await run()).toBe(0);

    expect(Date.now() - started).toBeLessThan(2000);
    expect(out).toEqual([]);
  });

  it('un poste sans connexion : un message fixe sur la sortie d’erreur, rien sur la sortie standard, code 0', async () => {
    const { run, out, err, fetchImpl } = setup({ stdin: hookJson(), env: {} });

    expect(await run()).toBe(0);

    expect(fetchImpl).not.toHaveBeenCalled();
    expect(out).toEqual([]);
    expect(err).toHaveLength(1);
    expect(err.join('')).not.toContain('où en est');
  });

  it('un accord de Codex seul ne donne pas le rappel à Claude Code', async () => {
    await addUsage(codexHome, 'codex', 'rappel');
    const { run, out, fetchImpl } = setup({ stdin: hookJson(), home: codexHome });

    expect(await run()).toBe(0);
    expect(fetchImpl).not.toHaveBeenCalled();
    expect(out).toEqual([]);
  });
});

// La mémoire au premier message (usage `extraits`) : une demande à part, en parallèle du rappel, une fois par session.
const BLOCK = '<memoire-leon>\nLeon : ce que la mémoire…\n</memoire-leon>';
const LONG = 'peux-tu reprendre la purge des rappels cités hier ?';

describe('askExcerpts', () => {
  const consent = (usages: ('lecture' | 'rappel' | 'extraits')[]) => ({
    version: 2,
    installe_le: new Date('2026-11-11T10:00:00Z'),
    usages,
    usages_le: {},
    refus: [],
  });
  const ask = (fetchImpl: unknown, over: Partial<Parameters<typeof askExcerpts>[0]> = {}) =>
    askExcerpts({
      fetch: asFetch(fetchImpl),
      server: env,
      consent: consent(['lecture', 'extraits']),
      outil: 'claude_code',
      projet: 'github.com/acme/leon',
      branche: 'amos/etude',
      session: SESSION,
      message: `${LONG} ${FAKE_SECRET}`,
      ...over,
    });

  it('ne laisse partir que le début du message, masqué d’abord : le plafond de toute recherche', async () => {
    const fetchImpl = answering(() => Response.json({ texte: BLOCK }));
    const long = `${'reprends la purge des rappels '.repeat(20)}${FAKE_SECRET}`;

    await ask(fetchImpl, { message: long });

    const sent = (bodyOf(fetchImpl) as { message: string }).message;
    expect(sent).toBe(maskSecrets(long).slice(0, QUERY_MAX_CHARS));
    expect(sent).toHaveLength(QUERY_MAX_CHARS);
  });

  it('envoie le corps du rappel à la route des extraits, masqué, et rend le bloc', async () => {
    const fetchImpl = answering(() => Response.json({ texte: BLOCK }));

    expect(await ask(fetchImpl)).toEqual({ answered: true, texte: BLOCK });

    const [url, init] = fetchImpl.mock.calls[0] as unknown as [URL, RequestInit];
    expect(url.href).toBe(new URL(API_PATHS.extraits, env.url).href);
    expect(init.headers).toEqual({
      Authorization: `Bearer ${env.token}`,
      'Content-Type': 'application/json',
    });
    expect(bodyOf(fetchImpl)).toEqual({
      projet: 'github.com/acme/leon',
      branche: 'amos/etude',
      session: SESSION,
      message: `${LONG} ${SECRET_MASK}`,
      outil: 'claude_code',
      usages: ['lecture', 'extraits'],
    });
  });

  it('un texte vide reste une réponse', async () => {
    expect(await ask(answering(() => Response.json({ texte: '' })))).toEqual({
      answered: true,
      texte: '',
    });
  });

  it.each([
    ['un 404 (serveur ancien)', () => new Response('{}', { status: 404 })],
    ['un 400 (serveur ancien)', () => new Response('{}', { status: 400 })],
    ['un 500', () => new Response('{}', { status: 500 })],
    ['un corps non conforme', () => Response.json({ texte: 3 })],
    ['un corps non JSON', () => new Response('<html>', { status: 200 })],
  ])('pas de réponse sur %s', async (_name, response) => {
    expect(await ask(answering(response))).toEqual({ answered: false, texte: '' });
  });

  it('pas de réponse quand la connexion est refusée, jamais une erreur', async () => {
    const refused = vi.fn(async () => {
      throw new TypeError('fetch failed');
    });
    expect(await ask(refused)).toEqual({ answered: false, texte: '' });
  });

  it.each([
    ['sans extraits', ['lecture', 'rappel']],
    ['sans lecture', ['extraits']],
  ] as const)('%s : aucune requête', async (_name, usages) => {
    const fetchImpl = answering(() => Response.json({ texte: BLOCK }));
    expect(await ask(fetchImpl, { consent: consent([...usages]) })).toEqual({
      answered: false,
      texte: '',
    });
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('un seul signal de 3,5 s', async () => {
    const timeout = vi.spyOn(AbortSignal, 'timeout');

    await ask(answering(() => Response.json({ texte: BLOCK })));

    expect(EXTRAITS_TIMEOUT_MS).toBe(3500);
    expect(timeout).toHaveBeenCalledTimes(1);
    expect(timeout).toHaveBeenCalledWith(3500);
  });
});

describe('runReminder avec la mémoire au premier message', () => {
  let withExtraits: string;
  let withBoth: string;
  beforeAll(async () => {
    withExtraits = join(homes, 'extraits');
    withBoth = join(homes, 'les-deux');
    await writeConsent(withExtraits, 'claude_code', 2);
    await addUsage(withExtraits, 'claude_code', 'lecture');
    await addUsage(withExtraits, 'claude_code', 'extraits');
    await writeConsent(withBoth, 'claude_code', 2);
    for (const usage of ['lecture', 'rappel', 'extraits'] as const) {
      await addUsage(withBoth, 'claude_code', usage);
    }
  });

  // Chaque cas a sa session : les témoins restent dans le HOME temporaire d'un cas à l'autre.
  const hook = (session: string, prompt = LONG) =>
    JSON.stringify({
      session_id: session,
      hook_event_name: 'UserPromptSubmit',
      cwd: '/leon',
      prompt,
    });
  const byPath = (extraits: () => Response) =>
    vi.fn(async (url: URL) =>
      url.pathname === API_PATHS.extraits ? extraits() : Response.json({ texte: LINE }),
    );
  const paths = (fetchImpl: ReturnType<typeof vi.fn>) =>
    fetchImpl.mock.calls.map(([url]) => (url as URL).pathname);

  function run(home: string, stdin: string, fetchImpl: ReturnType<typeof vi.fn>) {
    const out: string[] = [];
    const err: string[] = [];
    const git: GitRunner = vi.fn(async (args: string[]) =>
      args[0] === 'branch' ? 'amos/etude' : 'git@github.com:Acme/Leon.git',
    );
    return runReminder({
      stdin: Readable.from([stdin]),
      env: serverEnv,
      cwd: '/leon',
      home,
      git,
      fetch: asFetch(fetchImpl),
      out: (text) => out.push(text),
      err: (text) => err.push(text),
    }).then((code) => ({ code, out, err, git }));
  }

  it('sans rappel : le bloc seul, une fois par session, sous un témoin à part de celui de read-first', async () => {
    const session = crypto.randomUUID();
    const fetchImpl = byPath(() => Response.json({ texte: BLOCK }));

    const first = await run(withExtraits, hook(session), fetchImpl);
    expect(first).toMatchObject({ code: 0, out: [BLOCK], err: [] });
    expect(paths(fetchImpl)).toEqual([API_PATHS.extraits]);
    expect(await hasTemoin(withExtraits, 'claude_code', `${session}:extraits`)).toBe(true);
    expect(await hasTemoin(withExtraits, 'claude_code', session)).toBe(false);

    const second = await run(withExtraits, hook(session), fetchImpl);
    expect(second.out).toEqual([]);
    expect(second.git).not.toHaveBeenCalled();
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it('avec rappel : les deux demandes en parallèle, la ligne puis le bloc ; ensuite le rappel seul', async () => {
    const session = crypto.randomUUID();
    let release = () => {};
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const fetchImpl = vi.fn(async (url: URL) => {
      await gate;
      return Response.json({ texte: url.pathname === API_PATHS.extraits ? BLOCK : LINE });
    });

    const pending = run(withBoth, hook(session), fetchImpl);
    await vi.waitFor(() => expect(fetchImpl).toHaveBeenCalledTimes(2));
    release();
    expect((await pending).out).toEqual([`${LINE}\n${BLOCK}`]);
    expect(paths(fetchImpl).toSorted()).toEqual([API_PATHS.extraits, API_PATHS.rappel].toSorted());

    const next = await run(withBoth, hook(session), fetchImpl);
    expect(next.out).toEqual([LINE]);
    expect(paths(fetchImpl).slice(2)).toEqual([API_PATHS.rappel]);
  });

  it('la ligne et le bloc ne dépassent jamais ensemble le plafond d’un crochet : le bloc passe seul', async () => {
    // Claude Code remplace par un aperçu une sortie de plus de 10 000 caractères : la ligne cède, le bloc reste entier.
    const bloc = `<memoire-leon>\n${'p'.repeat(7960)}\n</memoire-leon>`;
    const longue = `<rappel-leon>${'f'.repeat(2100)}</rappel-leon>`;
    const answering = (line: string) =>
      vi.fn(async (url: URL) =>
        Response.json({ texte: url.pathname === API_PATHS.extraits ? bloc : line }),
      );

    const serre = await run(withBoth, hook(crypto.randomUUID()), answering(longue));
    expect(serre.out).toEqual([bloc]);

    const large = await run(withBoth, hook(crypto.randomUUID()), answering(LINE));
    expect(large.out).toEqual([`${LINE}\n${bloc}`]);
    expect(large.out[0]?.length).toBeLessThanOrEqual(HOOK_OUTPUT_MAX_CHARS);
  });

  it('un message de moins de six mots : pas de bloc demandé, et le prochain message le demandera', async () => {
    const session = crypto.randomUUID();
    const fetchImpl = byPath(() => Response.json({ texte: BLOCK }));

    const short = await run(withBoth, hook(session, 'on  reprend la purge ?'), fetchImpl);
    expect(short.out).toEqual([LINE]);
    expect(paths(fetchImpl)).toEqual([API_PATHS.rappel]);
    expect(await hasTemoin(withBoth, 'claude_code', `${session}:extraits`)).toBe(false);

    const alone = byPath(() => Response.json({ texte: BLOCK }));
    expect((await run(withExtraits, hook(session, 'on reprend'), alone)).out).toEqual([]);
    expect(alone).not.toHaveBeenCalled();
  });

  it('pas de réponse (serveur ancien) : pas de témoin, le message suivant redemande', async () => {
    const session = crypto.randomUUID();
    const old = byPath(() => new Response('{}', { status: 404 }));

    expect((await run(withExtraits, hook(session), old)).out).toEqual([]);
    expect(await hasTemoin(withExtraits, 'claude_code', `${session}:extraits`)).toBe(false);

    const fetchImpl = byPath(() => Response.json({ texte: BLOCK }));
    expect((await run(withExtraits, hook(session), fetchImpl)).out).toEqual([BLOCK]);
  });

  // Comme `leon read-first` : le rattrapage, qui purge aussi, ne tourne pas sur un poste qui n'a que Claude Code.
  it('le témoin posé, les témoins de plus de 7 jours sont effacés', async () => {
    await writeTemoin(withExtraits, 'claude_code', 'ancienne');
    const oldPath = temoinPath(withExtraits, 'claude_code', 'ancienne');
    const old = new Date(Date.now() - TEMOIN_MAX_AGE_MS - 60_000);
    await utimes(oldPath, old, old);
    const session = crypto.randomUUID();

    const run1 = await run(
      withExtraits,
      hook(session),
      byPath(() => Response.json({ texte: BLOCK })),
    );

    expect(run1.out).toEqual([BLOCK]);
    expect(existsSync(oldPath)).toBe(false);
    expect(await hasTemoin(withExtraits, 'claude_code', `${session}:extraits`)).toBe(true);
  });

  it('une purge qui échoue ne change ni la sortie ni le code', async () => {
    purge.fails = true;
    try {
      const session = crypto.randomUUID();
      const failed = await run(
        withExtraits,
        hook(session),
        byPath(() => Response.json({ texte: BLOCK })),
      );

      expect(failed).toMatchObject({ code: 0, out: [BLOCK], err: [] });
      expect(await hasTemoin(withExtraits, 'claude_code', `${session}:extraits`)).toBe(true);
    } finally {
      purge.fails = false;
    }
  });

  it('un texte vide du serveur : rien sur la sortie standard, mais la session n’est plus redemandée', async () => {
    const session = crypto.randomUUID();
    const fetchImpl = byPath(() => Response.json({ texte: '' }));

    expect((await run(withExtraits, hook(session), fetchImpl)).out).toEqual([]);
    expect(await hasTemoin(withExtraits, 'claude_code', `${session}:extraits`)).toBe(true);
  });
});
