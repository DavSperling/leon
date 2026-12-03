import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import {
  DeleteAccountSection,
  DeleteOrganizationSection,
} from '@/components/verre/reglages/delete-account';
import { FicheSection } from '@/components/verre/reglages/fiche';
import { IntegrationsSettings } from '@/components/verre/reglages/integrations';
import { MemorySection } from '@/components/verre/reglages/memoire';
import { SharingSection } from '@/components/verre/reglages/partage';
import { ProfileSettings } from '@/components/verre/reglages/profile';
import { SecuritySettings } from '@/components/verre/reglages/security-settings';
import { SettingsTabs } from '@/components/verre/reglages/settings-tabs';
import { WorkspaceSettings } from '@/components/verre/reglages/workspace';
import { COMPUTER_TOKEN_PREFIX, listApiTokens } from '@/server/auth/api-tokens';
import { deletionInfo } from '@/server/auth/delete-account';
import { listGroups } from '@/server/auth/groupes';
import {
  canInvite,
  dreamOffAt,
  getMembership,
  listMembers,
  notesRefusedAt,
} from '@/server/auth/members';
import { managersSeeAll } from '@/server/auth/organisation';
import {
  getSession,
  hasPassword,
  requireUserContext,
  signedInRecently,
} from '@/server/auth/session';
import { readSsoSetup } from '@/server/auth/sso';
import { ABOUT_MAX_CHARS, readAbout } from '@/server/briefing/about';
import { claudeCodeInstructions, installCommand } from '@/server/cli/install-command';
import { listDepotsEquipe } from '@/server/connectors/github/depots-equipe';
import { env } from '@/server/env';
import { logError } from '@/server/log';
import { LESSON_MAX } from '@/server/memory/lessons';
import {
  listMemoryLessons,
  listMemoryNotes,
  listMemoryRepos,
  listMemoryThreads,
} from '@/server/memory/memory-section';
import { readSharing } from '@/server/memory/partages';
import { listProposals } from '@/server/memory/proposals';
import { RESOURCE } from '@/server/oauth/metadata';
import { readFicheScreen } from '@/server/portrait/screen';

export async function generateMetadata(): Promise<Metadata> {
  return { title: await (await getTranslations('settings'))('title') };
}

const one = (value: string | string[] | undefined) => (Array.isArray(value) ? value[0] : value);

export default async function SettingsPage({
  searchParams,
}: {
  searchParams: Promise<{ annuaire?: string | string[]; error?: string | string[] }>;
}) {
  // ?annuaire=… et ?error=… : le retour de Google ou de Microsoft après « Importer l'organigramme », qui vit
  // maintenant dans l'écran Équipe : le retour y est remis tel quel.
  const { annuaire, error } = await searchParams;
  if (one(annuaire)) {
    const query = new URLSearchParams({ annuaire: one(annuaire) as string });
    if (one(error)) query.set('error', one(error) as string);
    redirect(`/team?${query}`);
  }
  const t = await getTranslations('settings');
  const claude = await getTranslations('claudeCode');
  const ctx = await requireUserContext();
  // Les membres et les groupes, lus une fois : la page, et les destinataires et lecteurs de l'onglet Partage.
  const people = Promise.all([listMembers(ctx), listGroups(ctx)]);
  const [
    allTokens,
    [members, groups],
    mayInvite,
    session,
    membership,
    about,
    deletion,
    depotsEquipe,
    sso,
    seeAll,
    recent,
    memory,
    sharing,
    fiche,
  ] = await Promise.all([
    listApiTokens(ctx),
    people,
    canInvite(ctx),
    getSession(),
    getMembership(ctx),
    readAbout(ctx.userId),
    deletionInfo(ctx),
    listDepotsEquipe(ctx),
    readSsoSetup(ctx),
    managersSeeAll(ctx),
    signedInRecently(),
    // Une lecture qui échoue donne une erreur dans l'onglet, pas une page cassée ni une liste vide.
    Promise.all([
      listMemoryThreads(ctx),
      listMemoryLessons(ctx),
      listMemoryNotes(ctx),
      listMemoryRepos(ctx),
      notesRefusedAt(ctx),
      listProposals(ctx),
      dreamOffAt(ctx),
    ]).then(
      ([threads, lessons, notes, repos, refusedAt, proposals, dreamOff]) => ({
        threads,
        lessons,
        notes,
        repos,
        notesOpen: refusedAt === null, // le réglage `noter` du compte (T65)
        proposals,
        dreamOn: dreamOff === null, // l'interrupteur du rêve (T61)
      }),
      (error) => {
        logError('settings.memory', error);
        return null;
      },
    ),
    // Ce qu'il a ouvert de sa mémoire et ce qu'on y a lu (0109). Comme la mémoire : une erreur dans l'onglet.
    people
      .then(([all, groupes]) => readSharing(ctx, all, groupes))
      .catch((error) => {
        logError('settings.sharing', error);
        return null;
      }),
    // Sa fiche, lue sous ses droits. Comme la mémoire : une lecture qui échoue donne une erreur dans l'onglet.
    readFicheScreen(ctx).catch((error) => {
      logError('settings.fiche', error);
      return null;
    }),
  ]);
  const twoFactor = Boolean(session?.user.twoFactorEnabled);
  const password = await hasPassword(ctx.userId);
  const live = allTokens
    .filter((token) => !token.revokedAt)
    .map(({ revokedAt: _, ...token }) => token);
  // Quatre listes, une par sorte de jeton : les ordinateurs connectés par `leon login` (sous leur nom sans le préfixe),
  // les assistants branchés par OAuth, les extensions branchées par « Se connecter » (sous le titre traduit du panneau
  // de la tuile, « Extension navigateur » : l'échange les nomme toutes « Extension », et `kindExtension`, le mot court
  // de la tuile, y serait coupé s'il s'allongeait), et les jetons personnels (les autres, collés dans l'extension ou non).
  const tokens = live.filter((token) => token.kind === 'manuel');
  const computers = live
    .filter((token) => token.kind === 'ordinateur')
    .map((token) => ({ ...token, name: token.name.slice(COMPUTER_TOKEN_PREFIX.length) }));
  const extensions = live
    .filter((token) => token.kind === 'extension')
    .map((token) => ({ ...token, name: t('extensionTitle') }));
  // Un assistant dont le renouvellement est échu ne se reconnectera plus : il n'est pas listé.
  const now = new Date();
  const assistants = live.filter(
    (token) => token.kind === 'assistant' && token.refreshExpiresAt && token.refreshExpiresAt > now,
  );
  const serverUrl = env.BETTER_AUTH_URL;
  const owners = members
    .filter((m) => !m.former && m.role.split(',').includes('owner'))
    .map(({ name }) => ({ name }));

  return (
    // Trois des quatre colonnes de l'application : une feuille de champs reste lisible, les cartes ont la taille de
    // celles de Connexions ; jamais moins que la largeur de trois cartes.
    <div className="max-w-[max(calc(75%-3px),876px)]">
      <SettingsTabs
        title={t('title')}
        panels={{
          profil: (
            <>
              <ProfileSettings
                name={session?.user.name ?? ''}
                email={session?.user.email ?? ''}
                image={session?.user.image}
                membership={membership}
                about={about ?? ''}
                aboutMax={ABOUT_MAX_CHARS}
              />
              <DeleteAccountSection info={deletion} twoFactor={twoFactor} hasPassword={password} />
            </>
          ),
          securite: <SecuritySettings enabled={twoFactor} />,
          integrations: (
            <IntegrationsSettings
              computers={computers}
              assistants={assistants}
              extensions={extensions}
              tokens={tokens}
              command={installCommand()}
              instructions={claudeCodeInstructions(claude)}
              address={RESOURCE}
              serverUrl={serverUrl}
              // La demande à coller dans Claude Code : il construit l'extension et la charge dans Chrome ; la
              // connexion (« Se connecter », ou un jeton collé) reste à l'utilisateur.
              extensionPrompt={t('extensionPrompt', { serverUrl })}
            />
          ),
          equipe: (
            <WorkspaceSettings
              organizationName={deletion.organizationName}
              owners={owners}
              admin={mayInvite}
              sso={sso}
              managersSeeAll={seeAll}
              depots={depotsEquipe}
            >
              {deletion.isOwner && (
                <DeleteOrganizationSection
                  info={deletion}
                  twoFactor={twoFactor}
                  hasPassword={password}
                />
              )}
            </WorkspaceSettings>
          ),
          // la section Mémoire du lot 13 (leçons, notes, fils, dépôts), cinquième groupe
          memoire: <MemorySection recent={recent} max={LESSON_MAX} data={memory} />,
          // ouvrir sa mémoire à un coéquipier (0109), sixième groupe
          partage: <SharingSection data={sharing} members={members} groups={groups} />,
          // la fiche de la personne (portrait/), visible d'elle seule, septième groupe
          fiche: <FicheSection data={fiche} />,
        }}
      />
    </div>
  );
}
