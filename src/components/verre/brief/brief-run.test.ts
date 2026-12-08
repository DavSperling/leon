import { describe, expect, it, vi } from 'vitest';
import type { ReplyOutcome } from '@/components/discussion/read-reply';
import { answerBrief, type BriefDeps, BUSY_RETRY_MS, runBrief } from './brief-run';

const FINIE: ReplyOutcome = { status: 'finie', content: 'Le brief.', citations: [], actions: [] };

function make(
  outcomes: ReplyOutcome[],
  prepare: BriefDeps['prepare'] = async () => ({ ok: true, discussionId: 'd1', question: 'Q' }),
) {
  const queue = [...outcomes];
  return {
    prepare: vi.fn(prepare),
    read: vi.fn<BriefDeps['read']>(async (_id, _question, onProgress) => {
      onProgress({ text: 'Le', citations: [], activity: null });
      return queue.shift() ?? FINIE;
    }),
    wait: vi.fn(async () => {}),
  };
}

describe('runBrief', () => {
  it('prépare, puis lance la réponse : prête, avec sa discussion', async () => {
    const deps = make([FINIE]);
    const progress = vi.fn();
    expect(await runBrief('k', deps, progress)).toEqual({ status: 'pret', discussionId: 'd1' });
    expect(deps.read).toHaveBeenCalledWith('d1', 'Q', expect.any(Function));
    expect(progress).toHaveBeenCalledWith({ text: 'Le', citations: [], activity: null });
  });

  it('le plafond, ou un rendez-vous disparu : rien à réessayer', async () => {
    for (const error of ['plafond', 'introuvable'] as const) {
      const deps = make([], async () => ({ error }));
      expect(await runBrief('k', deps, vi.fn())).toEqual({
        status: 'echec',
        reason: error,
        retry: null,
      });
      expect(deps.read).not.toHaveBeenCalled();
    }
  });

  it('une action en panne : un échec, sans discussion', async () => {
    const deps = make([], async () => {
      throw new Error('réseau');
    });
    expect(await runBrief('k', deps, vi.fn())).toEqual({
      status: 'echec',
      reason: 'echec',
      retry: null,
    });
  });
});

describe('answerBrief', () => {
  it('deux réponses déjà en cours : une seconde tentative après une pause', async () => {
    const deps = make([{ status: 'occupe' }, FINIE]);
    expect(await answerBrief('d1', 'Q', deps, vi.fn())).toEqual({
      status: 'pret',
      discussionId: 'd1',
    });
    expect(deps.wait).toHaveBeenCalledWith(BUSY_RETRY_MS);
    expect(deps.read).toHaveBeenCalledTimes(2);
  });

  it('toujours occupé : « occupé », à réessayer dans la même discussion', async () => {
    const deps = make([{ status: 'occupe' }, { status: 'occupe' }]);
    expect(await answerBrief('d1', 'Q', deps, vi.fn())).toEqual({
      status: 'echec',
      reason: 'occupe',
      retry: { discussionId: 'd1', question: 'Q' },
    });
  });

  it('le flux coupé : prête, le serveur finit la réponse', async () => {
    expect(await answerBrief('d1', 'Q', make([{ status: 'coupee' }]), vi.fn())).toEqual({
      status: 'pret',
      discussionId: 'd1',
    });
  });

  it('le modèle en panne : pas abouti, à réessayer ; le plafond des discussions : « plafond »', async () => {
    expect(
      await answerBrief(
        'd1',
        'Q',
        make([{ status: 'indisponible', questionGardee: true }]),
        vi.fn(),
      ),
    ).toEqual({ status: 'echec', reason: 'echec', retry: { discussionId: 'd1', question: 'Q' } });
    expect(await answerBrief('d1', 'Q', make([{ status: 'plafond' }]), vi.fn())).toMatchObject({
      status: 'echec',
      reason: 'plafond',
    });
  });
});
