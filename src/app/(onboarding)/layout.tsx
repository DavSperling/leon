import { getTranslations } from 'next-intl/server';
import type { ReactNode } from 'react';
import { type ArrivalInit, ArrivalShell } from '@/components/verre/onboarding/arrival';
import { accessGranted } from '@/server/auth/access';
import {
  isSoleMember,
  organizationWebsite,
  readOnboardingMember,
  spaceRole,
} from '@/server/auth/onboarding';
import { getSession, getUserContext } from '@/server/auth/session';
import { getViewerProfile } from '@/server/auth/viewer';

// Les écrans d'arrivée d'une personne connectée : le cadre de la maquette (ArrivalShell), qui reste en place d'une
// étape à l'autre. Le gabarit ne lit que ce qui remplit l'aperçu ; chaque page garde ses propres règles de
// redirection (une personne sans session, ou dont l'étape est faite, n'arrive jamais jusqu'au cadre complet).
async function arrivalInit(): Promise<ArrivalInit | null> {
  const session = await getSession();
  if (!session) return null;
  const ctx = await getUserContext();
  if (!ctx) {
    // Sans espace : un nouveau venu, ou l'attente de l'accord d'un admin (la page le dit, sans le parcours).
    if (!(await accessGranted(session.user.id))) return null;
    return { path: 'soleOwner', company: '', site: '', name: session.user.name, department: null };
  }
  const member = await readOnboardingMember(ctx);
  if (!member) return null;
  const role = spaceRole(member.role);
  const profile = await getViewerProfile(ctx);
  const website = role === 'owner' ? await organizationWebsite(ctx) : null;
  return {
    path: role !== 'owner' ? 'member' : (await isSoleMember(ctx)) ? 'soleOwner' : 'ownerWithTeam',
    company: profile.organizationName,
    site: website ? new URL(website).hostname : '',
    name: profile.userName,
    department: member.department,
  };
}

export default async function OnboardingLayout({ children }: { children: ReactNode }) {
  const a = await getTranslations('auth');
  return (
    <>
      <a
        href="#contenu"
        className="fixed top-3 left-3 z-50 inline-flex min-h-10 -translate-y-20 items-center rounded-full bg-ink px-4 text-ui font-medium text-on-ink transition-transform focus-visible:translate-y-0"
      >
        {a('skip')}
      </a>
      <ArrivalShell init={await arrivalInit()}>{children}</ArrivalShell>
    </>
  );
}
