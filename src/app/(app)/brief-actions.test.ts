import { beforeEach, describe, expect, it, vi } from 'vitest';
import { declineBrief, prepareBrief } from '@/server/agenda/briefs';
import { logError } from '@/server/log';
import { declineBriefAction, prepareBriefAction } from './brief-actions';

const CTX = vi.hoisted(() => ({ userId: 'u1', tenantId: 't1', principals: ['u1', 't1'] }));
vi.mock('@/server/auth/session', () => ({ requireUserContext: vi.fn(async () => CTX) }));
vi.mock('next-intl/server', () => ({ getLocale: vi.fn(async () => 'en') }));
vi.mock('@/server/agenda/briefs', () => ({ prepareBrief: vi.fn(), declineBrief: vi.fn() }));
vi.mock('@/server/log', () => ({ logError: vi.fn() }));

const KEY = '0b9c1f8e-4f3a-4c4e-9a59-3c2b1d0e8f7a|2026-12-10T14:00';

beforeEach(() => vi.clearAllMocks());

describe('prepareBriefAction', () => {
  it('refuse ce qui n’est pas une clé, sans rien demander au serveur', async () => {
    expect(await prepareBriefAction('pas une clé')).toEqual({ error: 'invalide' });
    expect(await prepareBriefAction(42 as unknown as string)).toEqual({ error: 'invalide' });
    expect(prepareBrief).not.toHaveBeenCalled();
  });

  it('prépare dans la langue de la page', async () => {
    vi.mocked(prepareBrief).mockResolvedValue({ ok: true, discussionId: 'd1', question: 'Q' });
    expect(await prepareBriefAction(KEY)).toEqual({ ok: true, discussionId: 'd1', question: 'Q' });
    expect(prepareBrief).toHaveBeenCalledWith(CTX, KEY, 'en');
  });

  it('une panne ne sort qu’en code, et se note', async () => {
    vi.mocked(prepareBrief).mockRejectedValue(new Error('base'));
    expect(await prepareBriefAction(KEY)).toEqual({ error: 'echec' });
    expect(logError).toHaveBeenCalledWith('brief.preparation', expect.any(Error), { userId: 'u1' });
  });
});

describe('declineBriefAction', () => {
  it('garde « Pas besoin » pour une clé valide seulement', async () => {
    expect(await declineBriefAction('x')).toEqual({ ok: false });
    expect(await declineBriefAction(KEY)).toEqual({ ok: true });
    expect(declineBrief).toHaveBeenCalledWith(CTX, KEY);
  });
});
