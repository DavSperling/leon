import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  env: {} as {
    LEON_CONNECTORS_KEY?: string;
    ANTHROPIC_API_KEY?: string;
    LEON_EMBEDDINGS?: string;
    VOYAGE_API_KEY?: string;
    LEON_LLM?: string;
  },
  order: [] as string[],
}));

vi.mock('@/server/env', () => ({ env: mocks.env }));
vi.mock('@/server/search/worker', () => ({
  startSearchWorker: vi.fn(async () => {
    mocks.order.push('recherche');
  }),
}));
vi.mock('@/server/briefing/worker', () => ({
  startBriefingWorker: vi.fn(async () => {
    mocks.order.push('point');
  }),
}));
vi.mock('@/server/portrait/worker', () => ({
  startFicheWorker: vi.fn(async () => {
    mocks.order.push('fiche');
  }),
}));
vi.mock('@/server/portrait/brouillons-worker', () => ({
  startBrouillonsWorker: vi.fn(async () => {
    mocks.order.push('brouillons');
  }),
}));
vi.mock('@/server/sessions/resume-worker', () => ({
  startResumeWorker: vi.fn(async () => {
    mocks.order.push('resume');
  }),
}));
vi.mock('@/server/sessions/threads', () => ({
  startThreadsWorker: vi.fn(async () => {
    mocks.order.push('fils');
  }),
}));
vi.mock('@/server/sessions/thread-links', () => ({
  startThreadLinksWorker: vi.fn(async () => {
    mocks.order.push('liens');
  }),
}));
vi.mock('@/server/sessions/thread-state-worker', () => ({
  startFilStateWorker: vi.fn(async () => {
    mocks.order.push('etats');
  }),
}));
vi.mock('@/server/memory/dream-worker', () => ({
  startDreamWorker: vi.fn(async () => {
    mocks.order.push('reve');
  }),
}));
vi.mock('@/server/website/worker', () => ({
  startWebsiteWorker: vi.fn(async () => {
    mocks.order.push('site');
  }),
}));
vi.mock('@/server/connectors/worker', () => ({
  startConnectorWorker: vi.fn(async () => {
    mocks.order.push('connecteurs');
  }),
}));
vi.mock('@/server/connectors/oauth-env', () => ({ warnIncompleteOAuthPairs: vi.fn() }));
vi.mock('@/server/db/client', () => ({ assertRlsRole: vi.fn(async () => {}) }));

const { startNodeInstrumentation } = await import('./instrumentation-node');
const { assertRlsRole } = await import('@/server/db/client');
const { startConnectorWorker } = await import('@/server/connectors/worker');
const { startSearchWorker } = await import('@/server/search/worker');
const { startBriefingWorker } = await import('@/server/briefing/worker');
const { startThreadsWorker } = await import('@/server/sessions/threads');
const { startFilStateWorker } = await import('@/server/sessions/thread-state-worker');
const { warnIncompleteOAuthPairs } = await import('@/server/connectors/oauth-env');
const { startDreamWorker } = await import('@/server/memory/dream-worker');

const NO_KEY = 'LEON_CONNECTORS_KEY absente';

beforeEach(() => {
  mocks.order.length = 0;
  delete mocks.env.LEON_CONNECTORS_KEY;
  delete mocks.env.ANTHROPIC_API_KEY;
  delete mocks.env.LEON_EMBEDDINGS;
  delete mocks.env.VOYAGE_API_KEY;
  delete mocks.env.LEON_LLM;
  // Le message « LEON_EMBEDDINGS absente » n'a rien à faire dans la sortie des tests qui ne le lisent pas.
  vi.spyOn(console, 'info').mockImplementation(() => {});
  vi.mocked(startSearchWorker).mockClear();
  vi.mocked(startBriefingWorker).mockClear();
  vi.mocked(startThreadsWorker).mockClear();
  vi.mocked(startFilStateWorker).mockClear();
  vi.mocked(startConnectorWorker).mockClear();
  vi.mocked(warnIncompleteOAuthPairs).mockClear();
  vi.mocked(assertRlsRole).mockClear();
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe('démarrage des tâches de fond', () => {
  it('lance l’indexation, le point du matin, la fiche, les brouillons, le résumé, le rangement des sessions, la liaison des sources, l’état des fils, le rêve et la lecture des sites, puis la relève des connecteurs, même sans clé Anthropic', async () => {
    mocks.env.LEON_CONNECTORS_KEY = 'cle-de-test';

    await startNodeInstrumentation();

    // L'indexation d'abord : la relève met des jobs dans sa file dès son premier passage.
    expect(mocks.order).toEqual([
      'recherche',
      'point',
      'fiche',
      'brouillons',
      'resume',
      'fils',
      'liens',
      'etats',
      'reve',
      'site',
      'connecteurs',
    ]);
  });

  // Le tri par modèle n'existe plus : la clé Anthropic ne change que le modèle donné au point du matin.
  it('démarre la même chose, avec ou sans clé Anthropic', async () => {
    mocks.env.LEON_CONNECTORS_KEY = 'cle-de-test';
    const without = await (async () => {
      await startNodeInstrumentation();
      return [...mocks.order];
    })();
    mocks.order.length = 0;
    mocks.env.ANTHROPIC_API_KEY = 'cle-anthropic-de-test';

    await startNodeInstrumentation();

    expect(mocks.order).toEqual(without);
    expect(mocks.order).toEqual([
      'recherche',
      'point',
      'fiche',
      'brouillons',
      'resume',
      'fils',
      'liens',
      'etats',
      'reve',
      'site',
      'connecteurs',
    ]);
  });

  it('lance l’indexation et le point du matin sans clé des connecteurs ni clé Anthropic', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});

    await startNodeInstrumentation();

    expect(mocks.order).toEqual([
      'recherche',
      'point',
      'fiche',
      'brouillons',
      'resume',
      'fils',
      'liens',
      'etats',
      'reve',
      'site',
    ]);
  });

  it("ne prévient pas de l'absence de clé Anthropic", async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    mocks.env.LEON_CONNECTORS_KEY = 'cle-de-test';

    await startNodeInstrumentation();

    expect(warn).not.toHaveBeenCalledWith(expect.stringContaining('ANTHROPIC_API_KEY'));
  });

  it('prévient sans lancer la relève quand LEON_CONNECTORS_KEY manque', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    mocks.env.ANTHROPIC_API_KEY = 'cle-anthropic-de-test';

    await startNodeInstrumentation();

    expect(startConnectorWorker).not.toHaveBeenCalled();
    expect(warn).toHaveBeenCalledWith(expect.stringContaining(NO_KEY));
    expect(mocks.order).toEqual([
      'recherche',
      'point',
      'fiche',
      'brouillons',
      'resume',
      'fils',
      'liens',
      'etats',
      'reve',
      'site',
    ]);
  });

  it('signale les paires OAuth incomplètes au démarrage', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});

    await startNodeInstrumentation();

    expect(warnIncompleteOAuthPairs).toHaveBeenCalledOnce();
  });

  it('ne lance rien pendant `next build`', async () => {
    vi.stubEnv('NEXT_PHASE', 'phase-production-build');
    mocks.env.LEON_CONNECTORS_KEY = 'cle-de-test';
    mocks.env.ANTHROPIC_API_KEY = 'cle-anthropic-de-test';

    await startNodeInstrumentation();

    expect(mocks.order).toEqual([]);
    expect(warnIncompleteOAuthPairs).not.toHaveBeenCalled();
    expect(assertRlsRole).not.toHaveBeenCalled();
  });

  // Le propriétaire des tables passe outre la RLS sans erreur : aucun worker ne démarre avec lui.
  it('échoue franchement sans rien lancer quand DATABASE_URL passe outre la RLS', async () => {
    mocks.env.LEON_CONNECTORS_KEY = 'cle-de-test';
    vi.mocked(assertRlsRole).mockRejectedValueOnce(
      new Error('« leon_owner », qui possède les tables'),
    );

    await expect(startNodeInstrumentation()).rejects.toThrow('leon_owner');

    expect(mocks.order).toEqual([]);
    expect(warnIncompleteOAuthPairs).not.toHaveBeenCalled();
  });
});

// Le fournisseur de vecteurs se règle par LEON_EMBEDDINGS ; aucun n'est choisi par défaut.
describe('fournisseur de vecteurs', () => {
  it('démarre le worker de la recherche sans fournisseur quand LEON_EMBEDDINGS est absente, et le dit', async () => {
    const info = vi.spyOn(console, 'info').mockImplementation(() => {});

    await startNodeInstrumentation();

    expect(startSearchWorker).toHaveBeenCalledExactlyOnceWith({ embedder: null });
    // Sans ce message, la recherche resterait en plein texte seul sans que personne le voie.
    expect(info).toHaveBeenCalledWith(expect.stringContaining('LEON_EMBEDDINGS'));
  });

  it('démarre le worker avec le fournisseur factice quand LEON_EMBEDDINGS=factice', async () => {
    mocks.env.LEON_EMBEDDINGS = 'factice';

    await startNodeInstrumentation();

    const [deps] = vi.mocked(startSearchWorker).mock.calls[0] ?? [];
    expect(deps?.embedder?.model).toBe('factice-1024');
    // Le rangement compare les résumés avec les vecteurs de l'indexation (T41).
    expect(vi.mocked(startThreadsWorker).mock.calls[0]?.[0]?.embedder).toBe(deps?.embedder);
  });

  // Voyage, Mistral et bge-m3 arrivent en T30 : d'ici là l'environnement est valide mais le fournisseur n'existe
  // pas. Un fournisseur nul après un simple avertissement laisserait la recherche en plein texte sans que
  // personne le voie : le démarrage échoue franchement, comme pour une variable d'environnement invalide, et
  // ne lance rien à moitié.
  it.each([
    ['voyage', { VOYAGE_API_KEY: 'cle-de-test' }],
    ['mistral', { MISTRAL_API_KEY: 'cle-de-test' }],
    ['bge-m3', { LEON_BGE_URL: 'http://bge-service:8080' }],
  ] as const)(
    'échoue franchement au démarrage avec LEON_EMBEDDINGS=%s tant que son adaptateur n’est pas livré',
    async (id, setting) => {
      Object.assign(mocks.env, {
        LEON_EMBEDDINGS: id,
        LEON_CONNECTORS_KEY: 'cle-de-test',
        ...setting,
      });

      await expect(startNodeInstrumentation()).rejects.toThrow(`LEON_EMBEDDINGS=${id}`);
      await expect(startNodeInstrumentation()).rejects.toThrow('fournisseur non livré');

      expect(startSearchWorker).not.toHaveBeenCalled();
      expect(startConnectorWorker).not.toHaveBeenCalled();
      expect(mocks.order).toEqual([]);
      for (const key of Object.keys(setting)) delete (mocks.env as Record<string, unknown>)[key];
    },
  );

  it('échoue franchement quand le worker de la recherche ne démarre pas, sans lancer la relève', async () => {
    mocks.env.LEON_CONNECTORS_KEY = 'cle-de-test';
    vi.mocked(startSearchWorker).mockRejectedValueOnce(new Error('pg-boss indisponible'));

    await expect(startNodeInstrumentation()).rejects.toThrow('pg-boss indisponible');

    expect(startConnectorWorker).not.toHaveBeenCalled();
  });

  it('ne lance pas le worker de la recherche pendant `next build`', async () => {
    vi.stubEnv('NEXT_PHASE', 'phase-production-build');
    mocks.env.LEON_EMBEDDINGS = 'voyage';

    await startNodeInstrumentation();

    expect(startSearchWorker).not.toHaveBeenCalled();
  });
});

// Le point du matin (T13) : un appel au modèle par recalcul. Sans modèle, son worker démarre quand même et termine
// chaque job sans rien faire (briefing/worker.ts) : le démarrage le dit, sans avertissement.
describe('point du matin', () => {
  it('démarre son worker sans modèle quand la clé Anthropic manque, et le dit', async () => {
    const info = vi.spyOn(console, 'info').mockImplementation(() => {});

    await startNodeInstrumentation();

    expect(startBriefingWorker).toHaveBeenCalledExactlyOnceWith({ llm: null });
    expect(info).toHaveBeenCalledWith(expect.stringContaining('ANTHROPIC_API_KEY'));
  });

  it('démarre son worker avec le modèle réglé', async () => {
    const info = vi.spyOn(console, 'info').mockImplementation(() => {});
    mocks.env.LEON_LLM = 'factice';

    await startNodeInstrumentation();

    expect(startBriefingWorker).toHaveBeenCalledOnce();
    const [deps] = vi.mocked(startBriefingWorker).mock.calls[0] ?? [];
    expect(typeof deps?.llm?.streamText).toBe('function');
    expect(info).not.toHaveBeenCalledWith(expect.stringContaining('ANTHROPIC_API_KEY'));
  });

  it('ne démarre pas son worker pendant `next build`', async () => {
    vi.stubEnv('NEXT_PHASE', 'phase-production-build');

    await startNodeInstrumentation();

    expect(startBriefingWorker).not.toHaveBeenCalled();
  });
});

// L'état des fils (T43) : le même modèle que le point du matin et le résumé. Le retrait atteint le serveur (la route du
// retrait, appelée par `leon retirer-crochets` et rattrapée ensuite) : une session retirée ne part plus au modèle.
describe('état des fils', () => {
  it('démarre son worker avec le modèle réglé, le même que celui des autres workers', async () => {
    mocks.env.LEON_LLM = 'factice';

    await startNodeInstrumentation();

    expect(startFilStateWorker).toHaveBeenCalledOnce();
    const [deps] = vi.mocked(startFilStateWorker).mock.calls[0] ?? [];
    expect(typeof deps?.llm?.streamText).toBe('function');
    expect(deps?.llm).toBe(vi.mocked(startBriefingWorker).mock.calls[0]?.[0]?.llm);
  });

  it('démarre son worker sans modèle quand aucun n’est réglé', async () => {
    await startNodeInstrumentation();

    expect(startFilStateWorker).toHaveBeenCalledExactlyOnceWith({ llm: null });
  });
});

// Le rêve (T60) : des règles, sans modèle ni vecteur, quelle que soit la configuration.
describe('rêve', () => {
  it('démarre son worker sans rien lui donner, même avec un modèle et un fournisseur de vecteurs réglés', async () => {
    mocks.env.LEON_LLM = 'factice';
    mocks.env.LEON_EMBEDDINGS = 'factice';
    vi.mocked(startDreamWorker).mockClear();

    await startNodeInstrumentation();

    expect(startDreamWorker).toHaveBeenCalledExactlyOnceWith();
  });
});
