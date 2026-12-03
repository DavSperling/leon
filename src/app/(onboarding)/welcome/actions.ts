'use server';

import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { z } from 'zod';
import { PROVIDER_IDS } from '@/capture/turn';
import { TOOLS_COOKIE, toolsCookieValue } from '@/components/verre/onboarding/tools-model';
import { DEPARTMENT_IDS, GOALS } from '@/lib/onboarding';
import { auth } from '@/server/auth/auth';
import {
  completeMemberStep,
  completeOwnerStep,
  isSoleMember,
  readOnboardingMember,
  spaceRole,
  websitePages,
} from '@/server/auth/onboarding';
import { getSession, getUserContext, requestHeaders } from '@/server/auth/session';
import { createOrganizationForUser, OrganizationNameSchema } from '@/server/auth/sign-up';
import { resolveTenantContext } from '@/server/auth/tenant-context';
import { logError } from '@/server/log';
import { normalizeWebsite } from '@/server/website/address';
import { enqueueWebsiteRead } from '@/server/website/queue';

// `errors` a un code par champ (`form` pour ce qui ne vise aucun champ). Le code est une clé de `onboarding.errors` :
// le composant le traduit à l'affichage, donc un changement de langue après un refus traduit aussi les erreurs.
export type AboutStepErrorCode = 'company' | 'website' | 'form';
export type AboutStepField = 'organizationName' | 'website' | 'form';
export type AboutStepErrors = Partial<Record<AboutStepField, AboutStepErrorCode>>;
export type AboutStepState = { errors?: AboutStepErrors };

// Cette action est la frontière de confiance : completeOwnerStep et completeMemberStep écrivent ce qu'on leur donne.
// Le site, facultatif, n'est gardé que normalisé (website/address.ts) ; chaque attente est vérifiée contre `GOALS`.
const GoalsSchema = z.array(z.enum(GOALS)).transform((goals) => [...new Set(goals)]);
const MemberStepSchema = z.object({ goals: GoalsSchema });
const WebsiteSchema = z.string().transform((value, issue) => {
  if (value === '') return null;
  const url = normalizeWebsite(value);
  if (url === null) issue.addIssue({ code: 'custom', message: 'website' });
  return url;
});
// Le rôle choisi à l'arrivée (maquette du 02/12) : un service de la liste, ou rien.
const DepartmentSchema = z.union([z.literal('').transform(() => null), z.enum(DEPARTMENT_IDS)]);
const NameSchema = z.string().trim().min(1).max(100);

export async function completeAboutStepAction(
  _previous: AboutStepState,
  formData: FormData,
): Promise<AboutStepState> {
  const session = await getSession();
  if (!session) redirect('/sign-in');

  const text = (name: string) => String(formData.get(name) ?? '').trim();
  const formError: AboutStepState = { errors: { form: 'form' } };

  // Le nom, redemandé à l'étape « Vous » : changé seulement s'il a changé (une panne ne retient pas l'arrivée).
  const name = NameSchema.safeParse(text('name'));
  if (name.success && name.data !== session.user.name) {
    await auth.api
      .updateUser({ body: { name: name.data }, headers: await requestHeaders() })
      .catch((error) => logError('onboarding.name_failed', error));
  }

  let ctx = await getUserContext();
  // Le site n'est lu que pour un propriétaire (ou un nouveau venu, qui le devient) : un membre n'en envoie pas.
  const website = WebsiteSchema.safeParse(text('website'));
  if (!ctx) {
    // Un nouveau venu : l'organisation n'est créée que si tout le formulaire est bon.
    const company = OrganizationNameSchema.safeParse(text('organizationName'));
    if (!company.success || !website.success) {
      return {
        errors: {
          ...(company.success ? {} : { organizationName: 'company' as const }),
          ...(website.success ? {} : { website: 'website' as const }),
        },
      };
    }
    const created = await createOrganizationForUser(session.user.id, company.data);
    if (!created.ok && created.error === 'invalide') return formError;
    // Pas encore autorisée : l'accueil le lui dit.
    if (!created.ok && created.error === 'en_attente') redirect('/welcome');
    // `deja_membre` : le premier de deux clics a déjà créé l'espace, on poursuit avec lui.
    ctx = created.ok
      ? await resolveTenantContext(session.user.id, created.tenantId)
      : await getUserContext();
    if (!ctx) return formError;
  }

  const member = await readOnboardingMember(ctx);
  if (!member) return formError;
  if (member.onboardedAt !== null) redirect('/');

  // Seul le propriétaire donne le site ; tout autre rôle, ses attentes seulement.
  // Un `false` (étape validée entre-temps par l'autre clic) ne change pas la suite : l'appli avec une équipe, Vos outils sinon.
  if (spaceRole(member.role) === 'owner') {
    if (!website.success) return { errors: { website: 'website' } };
    const department = DepartmentSchema.safeParse(text('department'));
    if (!department.success) return formError;
    const written = await completeOwnerStep(ctx, {
      website: website.data,
      department: department.data,
    });
    if (written && website.data !== null) {
      // La lecture se fait en arrière-plan : un échec de mise en file ne retient pas l'onboarding.
      const { tenantId, userId } = ctx;
      await enqueueWebsiteRead({ tenantId, userId, url: website.data }).catch((error) =>
        logError('site.enqueue_failed', error, { tenantId }),
      );
    }
    // Avec une équipe déjà là, l'appli : ni Vos outils ni Collaborateurs (spec : « Pas d'étapes 2 et 3 »).
    if (!(await isSoleMember(ctx))) redirect('/');
  } else {
    const goals = MemberStepSchema.safeParse({ goals: formData.getAll('goals').map(String) });
    if (!goals.success) return formError;
    await completeMemberStep(ctx, goals.data.goals);
  }
  redirect('/welcome/tools');
}

// Le choix de l'étape Vos outils, puis la file « Branchez-les un par un ». Un identifiant inconnu ne vient que d'un
// formulaire truqué : il est ignoré ; la page ne garde ensuite que les outils qu'elle propose.
export async function chooseToolsAction(formData: FormData): Promise<void> {
  const session = await getSession();
  if (!session) redirect('/sign-in');
  const ids = PROVIDER_IDS.filter((id) => formData.getAll('outils').includes(id));
  (await cookies()).set(TOOLS_COOKIE, toolsCookieValue(session.user.id, ids), {
    maxAge: 60 * 60 * 24 * 7,
    path: '/welcome',
    sameSite: 'lax',
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
  });
  redirect('/welcome/tools?etape=brancher');
}

// L'écran de fin redemande où en est la lecture du site, le temps qu'elle se fasse. Sans espace : rien.
export async function websitePagesAction(): Promise<string[]> {
  const ctx = await getUserContext();
  return ctx ? websitePages(ctx) : [];
}
