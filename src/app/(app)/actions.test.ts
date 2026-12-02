import { beforeEach, describe, expect, it, vi } from 'vitest';
import { getSession, requireUserContext, signOutCurrentUser } from '@/server/auth/session';
import { briefingExists, refreshBriefing } from '@/server/briefing/briefings';
import { getLlm } from '@/server/llm/get-llm';
import { LlmError } from '@/server/llm/llm';
import { logError } from '@/server/log';
import { recordReads } from '@/server/memory/read-log';
import { fetchPassageContext } from '@/server/search/context';
import { searchShell } from '@/server/shell/shell';
import {
  previewPassageAction,
  refreshBriefingAction,
  searchShellAction,
  signOutAction,
} from './actions';

vi.mock('@/server/auth/session', () => ({
  getSession: vi.fn(),
  requireUserContext: vi.fn(),
  signOutCurrentUser: vi.fn(),
}));
vi.mock('@/server/search/context', () => ({ fetchPassageContext: vi.fn() }));
vi.mock('@/server/memory/read-log', () => ({ recordReads: vi.fn() }));
vi.mock('@/server/shell/shell', () => ({
  NOTHING_FOUND: { tools: [], people: [], documents: [], discussions: [] },
  searchShell: vi.fn(),
}));
vi.mock('@/server/log', () => ({ logError: vi.fn() }));
vi.mock('@/server/briefing/briefings', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/server/briefing/briefings')>()),
  refreshBriefing: vi.fn(),
  briefingExists: vi.fn(),
}));
vi.mock('@/server/llm/get-llm', () => ({ getLlm: vi.fn() }));
vi.mock('next/navigation', () => ({
  redirect: vi.fn((path: string) => {
    throw new Error(`NEXT_REDIRECT ${path}`);
  }),
}));

const CTX = { userId: 'u1', tenantId: 't1' };
const PASSAGE = '0b6d2c5e-8f2a-4d56-9a43-3d1f2b6a7c10';

beforeEach(() => {
  vi.clearAllMocks();
  // clearAllMocks garde une implémentation posée par un test (mockRejectedValue) : chaque test repart d'un journal qui
  // répond.
  vi.mocked(recordReads).mockResolvedValue(new Set());
  vi.mocked(requireUserContext).mockResolvedValue(CTX as never);
  vi.mocked(getSession).mockResolvedValue({ user: { id: 'u1' } } as never);
});

describe('signOutAction', () => {
  it('ferme la session puis renvoie à la connexion', async () => {
    await expect(signOutAction()).rejects.toThrow('NEXT_REDIRECT /sign-in');

    expect(signOutCurrentUser).toHaveBeenCalledOnce();
  });

  it('déconnecte une session sans organisation, sans passer par /welcome', async () => {
    vi.mocked(requireUserContext).mockRejectedValue(new Error('NEXT_REDIRECT /welcome'));

    await expect(signOutAction()).rejects.toThrow('NEXT_REDIRECT /sign-in');

    expect(requireUserContext).not.toHaveBeenCalled();
    expect(signOutCurrentUser).toHaveBeenCalledOnce();
  });

  it('ne ferme rien sans session valide', async () => {
    vi.mocked(getSession).mockResolvedValue(null);

    await expect(signOutAction()).rejects.toThrow('NEXT_REDIRECT /sign-in');

    expect(signOutCurrentUser).not.toHaveBeenCalled();
  });
});

describe('previewPassageAction', () => {
  const context = {
    source: {
      sourceId: 's1',
      kind: 'fathom' as const,
      nature: 'reunion' as const,
      title: 'Call ACME',
      url: 'https://fathom.video/calls/1',
      origin: {},
      lastTs: new Date('2026-10-12T10:00:00Z'),
    },
    turns: [
      {
        turnId: 't1',
        role: 'participant' as const,
        authorName: 'Bob',
        ts: new Date('2026-10-12T10:00:00Z'),
        text: 'Bonjour',
        isHit: true,
      },
    ],
  };

  it('rend l’aperçu du passage sous les droits de l’utilisateur connecté, comme la recherche', async () => {
    vi.mocked(fetchPassageContext).mockResolvedValue(context);

    const result = await previewPassageAction(PASSAGE);

    expect(fetchPassageContext).toHaveBeenCalledWith(
      { ...CTX, equipe: true, partages: true },
      PASSAGE,
    );
    expect(result).toMatchObject({
      ok: true,
      preview: {
        kindLabel: 'Fathom',
        title: 'Call ACME',
        turns: [{ speaker: 'Bob', isHit: true }],
      },
    });
  });

  it('note au journal la lecture d’une ligne ouverte par un coéquipier, et elle seule', async () => {
    vi.mocked(fetchPassageContext).mockResolvedValue(context);

    await previewPassageAction(PASSAGE);

    expect(recordReads).toHaveBeenCalledOnce();
    // Sans `equipe` : une ligne « par partage » n'en a que faire, et il recalculerait les gens sous la personne.
    expect(recordReads).toHaveBeenCalledWith(
      { ...CTX, partages: true },
      {
        tool: 'fetch',
        client: 'interface',
        reads: [{ sourceId: 's1', passageId: PASSAGE }],
        ouvertesSeules: true,
      },
    );
  });

  it('dit « introuvable » pour un passage invisible ou inconnu, sans rien noter', async () => {
    vi.mocked(fetchPassageContext).mockResolvedValue(null);

    expect(await previewPassageAction(PASSAGE)).toEqual({ ok: false, reason: 'introuvable' });
    expect(recordReads).not.toHaveBeenCalled();
  });

  it('ne lit rien quand l’identifiant n’est pas un uuid', async () => {
    for (const bad of [undefined, null, 42, {}, ['x'], 'pas-un-uuid', `${PASSAGE}x`]) {
      expect(await previewPassageAction(bad as never)).toEqual({
        ok: false,
        reason: 'introuvable',
      });
    }

    expect(fetchPassageContext).not.toHaveBeenCalled();
  });

  it('répond « erreur » à une panne, journalise sans le texte de l’erreur, et ne la laisse pas sortir', async () => {
    vi.mocked(fetchPassageContext).mockRejectedValue(new Error('secret : texte de la requête'));

    const result = await previewPassageAction(PASSAGE);

    expect(result).toEqual({ ok: false, reason: 'erreur' });
    expect(JSON.stringify(result)).not.toContain('secret');
    expect(logError).toHaveBeenCalledWith('search.preview_failed', expect.any(Error));
  });

  it('répond « erreur » quand la note au journal échoue, sans rendre l’aperçu ni citer le passage dans le journal', async () => {
    vi.mocked(fetchPassageContext).mockResolvedValue(context);
    vi.mocked(recordReads).mockRejectedValue(new Error('read_log indisponible'));

    const result = await previewPassageAction(PASSAGE);

    expect(result).toEqual({ ok: false, reason: 'erreur' });
    expect(logError).toHaveBeenCalledOnce();
    expect(logError).toHaveBeenCalledWith('search.preview_failed', expect.any(Error));
    // Ni le texte du passage ni son titre ne sortent, vers le client comme vers le journal d'erreurs.
    const sorti = JSON.stringify([
      result,
      vi
        .mocked(logError)
        .mock.calls.map(([event, error, ...reste]) => [event, String(error), reste]),
    ]);
    expect(sorti).not.toContain('Bonjour');
    expect(sorti).not.toContain('Call ACME');
    expect(vi.mocked(logError).mock.calls[0]).toHaveLength(2);
  });

  it('ne lit rien sans session valide', async () => {
    vi.mocked(requireUserContext).mockRejectedValue(new Error('NEXT_REDIRECT /sign-in'));

    await expect(previewPassageAction(PASSAGE)).rejects.toThrow('NEXT_REDIRECT /sign-in');

    expect(fetchPassageContext).not.toHaveBeenCalled();
  });
});

describe('searchShellAction', () => {
  const NOTHING = { tools: [], people: [], documents: [], discussions: [] };
  const found = { ...NOTHING, people: [{ id: 'm1', name: 'Karim Benali', image: null }] };

  it('cherche sous les droits de la personne connectée', async () => {
    vi.mocked(searchShell).mockResolvedValue(found);

    expect(await searchShellAction('karim')).toEqual(found);

    expect(searchShell).toHaveBeenCalledWith(CTX, 'karim');
  });

  it('ne lit rien quand la requête n’est pas un texte', async () => {
    for (const bad of [undefined, null, 42, {}, ['karim']]) {
      expect(await searchShellAction(bad as never)).toEqual(NOTHING);
    }

    expect(searchShell).not.toHaveBeenCalled();
  });

  it('ne trouve rien pendant une panne, la journalise, et ne la laisse pas sortir', async () => {
    vi.mocked(searchShell).mockRejectedValue(new Error('secret : titre d’un document'));

    const result = await searchShellAction('karim');

    expect(result).toEqual(NOTHING);
    expect(logError).toHaveBeenCalledWith('shell.search_failed', expect.any(Error));
  });

  it('ne lit rien sans session valide', async () => {
    vi.mocked(requireUserContext).mockRejectedValue(new Error('NEXT_REDIRECT /sign-in'));

    await expect(searchShellAction('karim')).rejects.toThrow('NEXT_REDIRECT /sign-in');

    expect(searchShell).not.toHaveBeenCalled();
  });
});

describe('refreshBriefingAction', () => {
  const PROJECT = 'github.com/acme/leon';
  const llm = { streamText: vi.fn(), runAgent: vi.fn() };

  beforeEach(() => {
    vi.mocked(getLlm).mockReturnValue(llm);
    vi.mocked(briefingExists).mockResolvedValue(true);
  });

  it('ne crée pas de point pour un projet qui n’en a pas encore', async () => {
    vi.mocked(briefingExists).mockResolvedValue(false);

    expect(await refreshBriefingAction(PROJECT)).toBe('erreur');
    expect(briefingExists).toHaveBeenCalledWith(CTX, PROJECT);
    expect(refreshBriefing).not.toHaveBeenCalled();
  });

  it('refait le point tout de suite, sous les droits de la personne connectée, et dit s’il n’y avait rien de neuf', async () => {
    vi.mocked(refreshBriefing).mockResolvedValueOnce('fait').mockResolvedValueOnce('rien');

    expect(await refreshBriefingAction(PROJECT)).toBe('fait');
    expect(await refreshBriefingAction(PROJECT)).toBe('rien');

    expect(refreshBriefing).toHaveBeenCalledWith(CTX, PROJECT, { llm });
  });

  it('dit « plafond » quand le plafond du jour est atteint', async () => {
    vi.mocked(refreshBriefing).mockResolvedValue('plafond');

    expect(await refreshBriefingAction(PROJECT)).toBe('plafond');
  });

  it('rend « erreur » sans modèle, ou pour un projet mal formé, sans rien refaire', async () => {
    for (const bad of [undefined, 42, '', 'pas un projet']) {
      expect(await refreshBriefingAction(bad as never)).toBe('erreur');
    }
    vi.mocked(getLlm).mockReturnValue(null);
    expect(await refreshBriefingAction(PROJECT)).toBe('erreur');

    expect(refreshBriefing).not.toHaveBeenCalled();
  });

  it('rend « erreur » à une panne du modèle et la journalise', async () => {
    vi.mocked(refreshBriefing).mockRejectedValue(new LlmError('erreur du modèle'));

    expect(await refreshBriefingAction(PROJECT)).toBe('erreur');
    expect(logError).toHaveBeenCalledWith('point.refaire', expect.any(LlmError));
  });
});
