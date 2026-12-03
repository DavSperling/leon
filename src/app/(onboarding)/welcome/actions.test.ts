import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { auth } from '@/server/auth/auth';
import {
  completeMemberStep,
  completeOwnerStep,
  isSoleMember,
  type OnboardingMember,
  readOnboardingMember,
} from '@/server/auth/onboarding';
import { getSession, getUserContext } from '@/server/auth/session';
import { createOrganizationForUser } from '@/server/auth/sign-up';
import { resolveTenantContext } from '@/server/auth/tenant-context';
import { logError } from '@/server/log';
import { enqueueWebsiteRead } from '@/server/website/queue';
import { chooseToolsAction, completeAboutStepAction } from './actions';

// sign-up.ts importe auth.ts, qui ouvrirait Better Auth sur la base : inutile ici.
vi.mock('@/server/auth/auth', () => ({ auth: { api: { updateUser: vi.fn(async () => ({})) } } }));
vi.mock('@/server/auth/session', () => ({
  getSession: vi.fn(),
  getUserContext: vi.fn(),
  requestHeaders: vi.fn(async () => new Headers()),
}));
vi.mock('@/server/auth/sign-up', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/server/auth/sign-up')>()),
  createOrganizationForUser: vi.fn(),
}));
// spaceRole reste réel : c'est lui qui décide, d'après le rôle, de ce que l'action a le droit d'écrire.
vi.mock('@/server/auth/onboarding', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/server/auth/onboarding')>()),
  readOnboardingMember: vi.fn(),
  completeOwnerStep: vi.fn(),
  completeMemberStep: vi.fn(),
  isSoleMember: vi.fn(),
}));
vi.mock('@/server/auth/tenant-context', () => ({ resolveTenantContext: vi.fn() }));
vi.mock('@/server/website/queue', () => ({ enqueueWebsiteRead: vi.fn() }));
vi.mock('@/server/log', () => ({ logError: vi.fn() }));
vi.mock('next/headers', () => ({ cookies: vi.fn() }));
vi.mock('next/navigation', () => ({
  redirect: vi.fn((path: string) => {
    throw new Error(`NEXT_REDIRECT ${path}`);
  }),
}));

const USER_ID = '11111111-1111-4111-8111-111111111111';
const TENANT_ID = '22222222-2222-4222-8222-222222222222';
const ctx = { userId: USER_ID, tenantId: TENANT_ID, principals: [USER_ID, TENANT_ID] };

const member = (over: Partial<OnboardingMember> = {}): OnboardingMember => ({
  role: 'owner',
  department: null,
  job: null,
  seniority: null,
  goals: [],
  onboardedAt: null,
  ...over,
});

// Chaque attente est un `goals` de plus dans le formulaire (formData.getAll côté action).
const form = (fields: Record<string, string | string[]>) => {
  const data = new FormData();
  for (const [key, value] of Object.entries(fields)) {
    for (const item of [value].flat()) data.append(key, item);
  }
  return data;
};

const validOwner = { website: 'exemple.fr' };
const run = (fields: Record<string, string | string[]>) =>
  completeAboutStepAction({}, form(fields));

// `rejects.toThrow('NEXT_REDIRECT /')` passerait aussi pour '/welcome/tools' : on compare le chemin entier.
const redirectsTo = async (result: Promise<unknown>, path: string) => {
  await expect(result).rejects.toThrow('NEXT_REDIRECT');
  expect(redirect).toHaveBeenLastCalledWith(path);
};

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(getSession).mockResolvedValue({ user: { id: USER_ID, name: 'Ana Lopez' } } as never);
  vi.mocked(getUserContext).mockResolvedValue(ctx);
  vi.mocked(readOnboardingMember).mockResolvedValue(member());
  vi.mocked(completeOwnerStep).mockResolvedValue(true);
  vi.mocked(completeMemberStep).mockResolvedValue(true);
  vi.mocked(isSoleMember).mockResolvedValue(false);
  vi.mocked(enqueueWebsiteRead).mockResolvedValue();
});

describe('completeAboutStepAction', () => {
  it('sans session, renvoie vers la connexion', async () => {
    vi.mocked(getSession).mockResolvedValue(null);

    await expect(run(validOwner)).rejects.toThrow('NEXT_REDIRECT /sign-in');

    expect(getUserContext).not.toHaveBeenCalled();
    expect(createOrganizationForUser).not.toHaveBeenCalled();
    expect(completeOwnerStep).not.toHaveBeenCalled();
    expect(completeMemberStep).not.toHaveBeenCalled();
  });

  describe('propriétaire', () => {
    it("enregistre le site normalisé, le met en lecture, puis ouvre l'appli", async () => {
      await redirectsTo(run(validOwner), '/');

      expect(completeOwnerStep).toHaveBeenCalledWith(ctx, {
        website: 'https://exemple.fr',
        department: null,
      });
      expect(enqueueWebsiteRead).toHaveBeenCalledWith({
        tenantId: TENANT_ID,
        userId: USER_ID,
        url: 'https://exemple.fr',
      });
    });

    it('sans site, valide l’étape sans rien mettre en lecture', async () => {
      await redirectsTo(run({ website: '  ' }), '/');

      expect(completeOwnerStep).toHaveBeenCalledWith(ctx, { website: null, department: null });
      expect(enqueueWebsiteRead).not.toHaveBeenCalled();
    });

    it('ne demande plus ni service, ni poste, ni niveau, ni taille, ni attentes', async () => {
      await redirectsTo(run({}), '/');

      expect(completeOwnerStep).toHaveBeenCalledWith(ctx, { website: null, department: null });
    });

    it('garde le rôle choisi à l’arrivée comme service', async () => {
      await redirectsTo(run({ department: 'sales' }), '/');

      expect(completeOwnerStep).toHaveBeenCalledWith(ctx, { website: null, department: 'sales' });
    });

    it('refuse un service inconnu, sans rien écrire', async () => {
      const state = await run({ department: 'toString' });

      expect(state.errors).toEqual({ form: 'form' });
      expect(completeOwnerStep).not.toHaveBeenCalled();
    });

    it('change le nom de la personne seulement s’il a changé', async () => {
      await redirectsTo(run({ name: ' Ana Lopez ' }), '/');
      expect(auth.api.updateUser).not.toHaveBeenCalled();

      await redirectsTo(run({ name: 'Ana López' }), '/');
      expect(auth.api.updateUser).toHaveBeenCalledWith({
        body: { name: 'Ana López' },
        headers: expect.any(Headers),
      });
    });

    it.each(['http://localhost:3000', 'ftp://exemple.fr', '10.0.0.1', 'intranet', 'a b.fr'])(
      'refuse un site qui n’est pas un site public (%j)',
      async (website) => {
        const state = await run({ website });

        expect(state.errors).toEqual({ website: 'website' });
        expect(completeOwnerStep).not.toHaveBeenCalled();
      },
    );

    it('une mise en file en panne ne retient pas l’onboarding', async () => {
      vi.mocked(enqueueWebsiteRead).mockRejectedValue(new Error('pg-boss'));

      await redirectsTo(run(validOwner), '/');

      expect(logError).toHaveBeenCalledWith('site.enqueue_failed', expect.any(Error), {
        tenantId: TENANT_ID,
      });
    });

    it("l'étape déjà validée par l'autre clic ne remet pas le site en lecture", async () => {
      vi.mocked(completeOwnerStep).mockResolvedValue(false);

      await redirectsTo(run(validOwner), '/');

      expect(enqueueWebsiteRead).not.toHaveBeenCalled();
    });

    it("seul dans l'espace : l'étape Vos outils suit", async () => {
      vi.mocked(isSoleMember).mockResolvedValue(true);

      await redirectsTo(run(validOwner), '/welcome/tools');

      expect(isSoleMember).toHaveBeenCalledWith(ctx);
      expect(completeOwnerStep).toHaveBeenCalled();
    });

    it("avec une équipe, l'étape validée entre-temps ailleurs mène quand même à l'appli", async () => {
      vi.mocked(completeOwnerStep).mockResolvedValue(false);
      vi.mocked(isSoleMember).mockResolvedValue(false);

      await redirectsTo(run(validOwner), '/');
    });

    it("seul, l'étape validée entre-temps ailleurs mène quand même à l'étape Vos outils", async () => {
      vi.mocked(completeOwnerStep).mockResolvedValue(false);
      vi.mocked(isSoleMember).mockResolvedValue(true);

      await redirectsTo(run(validOwner), '/welcome/tools');
    });
  });

  describe('autres rôles', () => {
    it.each(['member', 'admin'])(
      "%s : n'enregistre que les attentes, même si le formulaire envoie un site, puis l'étape Vos outils",
      async (role) => {
        vi.mocked(readOnboardingMember).mockResolvedValue(member({ role }));

        await redirectsTo(run({ website: 'exemple.fr', goals: ['meetings'] }), '/welcome/tools');

        expect(completeMemberStep).toHaveBeenCalledWith(ctx, ['meetings']);
        expect(completeOwnerStep).not.toHaveBeenCalled();
        expect(enqueueWebsiteRead).not.toHaveBeenCalled();
        expect(isSoleMember).not.toHaveBeenCalled();
      },
    );

    it("ne lit pas le site : un site invalide n'empêche pas un membre", async () => {
      vi.mocked(readOnboardingMember).mockResolvedValue(member({ role: 'member' }));

      await redirectsTo(run({ website: 'localhost', goals: ['team'] }), '/welcome/tools');

      expect(completeMemberStep).toHaveBeenCalledWith(ctx, ['team']);
    });

    it('accepte des rôles multiples sans propriétaire (« member,admin »)', async () => {
      vi.mocked(readOnboardingMember).mockResolvedValue(member({ role: 'member,admin' }));

      await redirectsTo(run({ goals: ['find'] }), '/welcome/tools');

      expect(completeMemberStep).toHaveBeenCalledWith(ctx, ['find']);
      expect(completeOwnerStep).not.toHaveBeenCalled();
    });

    it('refuse une attente inconnue', async () => {
      vi.mocked(readOnboardingMember).mockResolvedValue(member({ role: 'member' }));

      const state = await run({ goals: ['find', 'nope'] });

      expect(state.errors).toEqual({ form: 'form' });
      expect(completeMemberStep).not.toHaveBeenCalled();
    });
  });

  describe('étape déjà validée ou membre introuvable', () => {
    it("ouvre l'appli sans rien réécrire", async () => {
      vi.mocked(readOnboardingMember).mockResolvedValue(member({ onboardedAt: new Date() }));
      vi.mocked(isSoleMember).mockResolvedValue(true);

      await redirectsTo(run(validOwner), '/');

      expect(isSoleMember).not.toHaveBeenCalled();
      expect(completeOwnerStep).not.toHaveBeenCalled();
      expect(completeMemberStep).not.toHaveBeenCalled();
    });

    it("ouvre l'appli sans rien réécrire pour un membre non plus", async () => {
      vi.mocked(readOnboardingMember).mockResolvedValue(
        member({ role: 'member', onboardedAt: new Date() }),
      );

      await redirectsTo(run({ goals: ['find'] }), '/');

      expect(completeMemberStep).not.toHaveBeenCalled();
    });

    it("rend une erreur si l'appartenance n'est pas trouvée", async () => {
      vi.mocked(readOnboardingMember).mockResolvedValue(null);

      const state = await run(validOwner);

      expect(state.errors).toEqual({ form: 'form' });
      expect(completeOwnerStep).not.toHaveBeenCalled();
      expect(completeMemberStep).not.toHaveBeenCalled();
    });
  });

  describe('nouveau venu', () => {
    const newcomer = { ...validOwner, organizationName: 'Acme' };

    beforeEach(() => {
      vi.mocked(getUserContext).mockResolvedValueOnce(null);
    });

    it("crée l'organisation, puis enregistre l'étape du propriétaire", async () => {
      vi.mocked(createOrganizationForUser).mockResolvedValue({ ok: true, tenantId: TENANT_ID });
      vi.mocked(resolveTenantContext).mockResolvedValue(ctx);

      await redirectsTo(run(newcomer), '/');

      expect(createOrganizationForUser).toHaveBeenCalledWith(USER_ID, 'Acme');
      expect(resolveTenantContext).toHaveBeenCalledWith(USER_ID, TENANT_ID);
      expect(readOnboardingMember).toHaveBeenCalledWith(ctx);
      expect(completeOwnerStep).toHaveBeenCalledWith(ctx, {
        website: 'https://exemple.fr',
        department: null,
      });
      expect(enqueueWebsiteRead).toHaveBeenCalledWith(
        expect.objectContaining({ tenantId: TENANT_ID, url: 'https://exemple.fr' }),
      );
    });

    it("l'espace créé, l'étape Vos outils suit", async () => {
      vi.mocked(createOrganizationForUser).mockResolvedValue({ ok: true, tenantId: TENANT_ID });
      vi.mocked(resolveTenantContext).mockResolvedValue(ctx);
      vi.mocked(isSoleMember).mockResolvedValue(true);

      await redirectsTo(run(newcomer), '/welcome/tools');

      expect(isSoleMember).toHaveBeenCalledWith(ctx);
    });

    it("un double clic poursuit avec l'espace déjà créé", async () => {
      vi.mocked(createOrganizationForUser).mockResolvedValue({ ok: false, error: 'deja_membre' });
      vi.mocked(getUserContext).mockResolvedValueOnce(ctx);

      await redirectsTo(run(newcomer), '/');

      expect(resolveTenantContext).not.toHaveBeenCalled();
      expect(completeOwnerStep).toHaveBeenCalledWith(ctx, {
        website: 'https://exemple.fr',
        department: null,
      });
    });

    it('« déjà membre » sans espace retrouvé rend une erreur, sans rien écrire', async () => {
      vi.mocked(createOrganizationForUser).mockResolvedValue({ ok: false, error: 'deja_membre' });
      vi.mocked(getUserContext).mockResolvedValueOnce(null);

      const state = await run(newcomer);

      expect(state.errors).toEqual({ form: 'form' });
      expect(completeOwnerStep).not.toHaveBeenCalled();
    });

    it('une création refusée rend une erreur, sans rien écrire', async () => {
      vi.mocked(createOrganizationForUser).mockResolvedValue({ ok: false, error: 'invalide' });

      const state = await run(newcomer);

      expect(state.errors).toEqual({ form: 'form' });
      expect(completeOwnerStep).not.toHaveBeenCalled();
    });

    it('une organisation créée mais introuvable rend une erreur, sans rien écrire', async () => {
      vi.mocked(createOrganizationForUser).mockResolvedValue({ ok: true, tenantId: TENANT_ID });
      vi.mocked(resolveTenantContext).mockResolvedValue(null);

      const state = await run(newcomer);

      expect(state.errors).toEqual({ form: 'form' });
      expect(completeOwnerStep).not.toHaveBeenCalled();
    });

    it("un nom d'entreprise trop court ne crée rien", async () => {
      const state = await run({ ...newcomer, organizationName: 'A' });

      expect(state.errors).toEqual({ organizationName: 'company' });
      expect(createOrganizationForUser).not.toHaveBeenCalled();
      expect(completeOwnerStep).not.toHaveBeenCalled();
    });

    it('un site invalide ne crée rien non plus', async () => {
      const state = await run({ ...newcomer, website: 'http://192.168.1.1' });

      expect(state.errors).toEqual({ website: 'website' });
      expect(createOrganizationForUser).not.toHaveBeenCalled();
    });

    it('signale ensemble le nom et le site faux', async () => {
      const state = await run({ ...newcomer, organizationName: ' ', website: 'localhost' });

      expect(state.errors).toEqual({ organizationName: 'company', website: 'website' });
      expect(createOrganizationForUser).not.toHaveBeenCalled();
    });

    it('le nom seul suffit : le site est facultatif', async () => {
      vi.mocked(createOrganizationForUser).mockResolvedValue({ ok: true, tenantId: TENANT_ID });
      vi.mocked(resolveTenantContext).mockResolvedValue(ctx);

      await redirectsTo(run({ organizationName: 'Acme' }), '/');

      expect(completeOwnerStep).toHaveBeenCalledWith(ctx, { website: null, department: null });
    });
  });
});

describe('chooseToolsAction', () => {
  const set = vi.fn();
  beforeEach(() => vi.mocked(cookies).mockResolvedValue({ set } as never));

  it('garde le choix au nom de la personne, sans identifiant inconnu, puis ouvre la file', async () => {
    await redirectsTo(
      chooseToolsAction(form({ outils: ['gmail', 'inconnu', 'github', 'gmail'] })),
      '/welcome/tools?etape=brancher',
    );

    expect(set).toHaveBeenCalledWith(
      'leon_outils',
      `${USER_ID}:github,gmail`,
      expect.objectContaining({ path: '/welcome', httpOnly: true, sameSite: 'lax' }),
    );
  });

  it('sans session → /sign-in, rien de gardé', async () => {
    vi.mocked(getSession).mockResolvedValue(null);

    await redirectsTo(chooseToolsAction(form({ outils: 'gmail' })), '/sign-in');

    expect(set).not.toHaveBeenCalled();
  });
});
