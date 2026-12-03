import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { getLocale, getTranslations } from 'next-intl/server';
import { DoneStep } from '@/components/verre/onboarding/done-step';
import { toolStates } from '@/components/verre/onboarding/tools-model';
import {
  organizationWebsite,
  readOnboardingMember,
  spaceRole,
  websitePages,
} from '@/server/auth/onboarding';
import { getSession, getUserContext } from '@/server/auth/session';
import { listCatalog } from '@/server/connectors/catalog';
import { listConnections } from '@/server/connectors/connections';

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations('onboarding.done'))('title') };
}

// Jamais requireUserContext() (voir l'étape Vos outils). Le même écran pour le propriétaire et pour l'invité.
export default async function DonePage() {
  const session = await getSession();
  if (!session) redirect('/sign-in');

  const ctx = await getUserContext();
  if (!ctx) redirect('/welcome');

  const member = await readOnboardingMember(ctx);
  if (!member) redirect('/');
  if (member.onboardedAt === null) redirect('/welcome');

  // Ce que Leon lit déjà pour cette personne : la même règle que l'étape Vos outils (le mien ou celui de l'espace,
  // jamais l'outil privé d'un collègue, jamais ma connexion en erreur).
  const reading = toolStates(
    listCatalog(await getLocale(), '/welcome/tools'),
    await listConnections(ctx),
    [],
  )
    .filter((state) => state.status !== 'free' && state.broken === null)
    .map((state) => ({ id: state.item.id, label: state.item.label }));

  // Le site que le propriétaire vient de donner : Leon le lit en arrière-plan (website/worker.ts).
  const website = spaceRole(member.role) === 'owner' ? await organizationWebsite(ctx) : null;
  return (
    <DoneStep
      reading={reading}
      website={website && new URL(website).hostname}
      pages={website ? await websitePages(ctx) : []}
    />
  );
}
