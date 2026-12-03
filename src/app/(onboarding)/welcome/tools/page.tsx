import type { Metadata } from 'next';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { getLocale, getTranslations } from 'next-intl/server';
import {
  chosenTools,
  nextAfterTools,
  TOOLS_COOKIE,
  toolStates,
} from '@/components/verre/onboarding/tools-model';
import { ToolsStep } from '@/components/verre/onboarding/tools-step';
import { oauthNotice } from '@/lib/connection-form';
import { DEPARTMENTS, isDepartment, onboardingSteps } from '@/lib/onboarding';
import { isSoleMember, readOnboardingMember, spaceRole } from '@/server/auth/onboarding';
import { getSession, getUserContext } from '@/server/auth/session';
import { claudeCodeInstructions, installCommand } from '@/server/cli/install-command';
import { listCatalog } from '@/server/connectors/catalog';
import { listConnections } from '@/server/connectors/connections';
import { connectorsKey } from '@/server/connectors/crypto';

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations('onboarding.tools'))('title') };
}

// Jamais requireUserContext() : sans espace, il renverrait vers /welcome, qui n'a pas la même règle. L'étape 1 doit
// être faite.
export default async function ToolsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const session = await getSession();
  if (!session) redirect('/sign-in');

  const ctx = await getUserContext();
  if (!ctx) redirect('/welcome');

  const member = await readOnboardingMember(ctx);
  if (!member) redirect('/');
  if (member.onboardedAt === null) redirect('/welcome');

  const locale = await getLocale();
  // Le lien d'accord de l'administrateur revient ici, comme les branchements.
  const catalog = listCatalog(locale, '/welcome/tools');
  // Sans service (un propriétaire ne le donne plus à l'onboarding), les outils d'un dirigeant.
  const recommended =
    DEPARTMENTS[
      member.department !== null && isDepartment(member.department)
        ? member.department
        : 'leadership'
    ].tools;
  // Les connexions de l'espace restent côté serveur (config, indice du secret) : le client ne reçoit que l'état de chaque outil,
  // avec ma propre connexion en erreur (`broken`) pour la reconnecter, jamais celle d'un collègue.
  const conns = await listConnections(ctx);
  // Le retour de l'éditeur (`?branche=` ou `?erreur=`). Le lien d'accord de l'administrateur vient du
  // catalogue, jamais de l'adresse.
  const params = await searchParams;
  const notice = oauthNotice(params, locale);
  const owner = spaceRole(member.role) === 'owner';
  const soleOwner = owner && (await isSoleMember(ctx));
  return (
    <ToolsStep
      states={toolStates(catalog, conns, recommended)}
      viewerId={ctx.userId}
      now={new Date()}
      canConnect={connectorsKey() !== null}
      consentUrl={catalog.find((item) => item.id === notice?.tool)?.adminConsentUrl ?? null}
      nextHref={nextAfterTools(soleOwner)}
      steps={onboardingSteps(soleOwner ? 'soleOwner' : owner ? 'ownerWithTeam' : 'member')}
      notice={notice}
      // La file « Branchez-les un par un » : après le choix, et au retour de l'éditeur.
      connecting={params.etape === 'brancher' || notice !== null}
      chosen={chosenTools((await cookies()).get(TOOLS_COOKIE)?.value, ctx.userId)}
      codeCommand={installCommand()}
      codeInstructions={claudeCodeInstructions(await getTranslations('claudeCode'))}
    />
  );
}
