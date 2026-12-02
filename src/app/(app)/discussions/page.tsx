import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { askSuggestions } from '@/components/discussion/ask-suggestions';
import { NewDiscussionForm } from '@/components/discussion/new-discussion-form';
import { Notice } from '@/components/verre';
import { AskTiles } from '@/components/verre/discussions/ask-tiles';
import { DiscussionHeader } from '@/components/verre/discussions/header';
import { NewThreadIntro, Rise } from '@/components/verre/discussions/new-thread';
import { readOnboardingMember } from '@/server/auth/onboarding';
import { requireUserContext } from '@/server/auth/session';
import { listDiscussions } from '@/server/discussion/discussions';
import { env } from '@/server/env';
import { getLlm } from '@/server/llm/get-llm';

export async function generateMetadata(): Promise<Metadata> {
  return { title: await (await getTranslations('discussions'))('newTitle') };
}

// Une nouvelle discussion (maquette du 02/12) : l'en-tête des discussions (« Historique » y range toutes celles de la
// personne, la plus récente d'abord ; elles ne sont visibles que d'elle : la base le garantit), puis au milieu de la
// page « Que voulez-vous savoir ? », le champ, et trois questions à essayer.
export default async function DiscussionsPage() {
  const t = await getTranslations('discussions');
  const ctx = await requireUserContext();
  const [discussions, member] = await Promise.all([
    listDiscussions(ctx),
    readOnboardingMember(ctx),
  ]);
  const modelAvailable = getLlm(env) !== null;
  const questions = modelAvailable ? await askSuggestions(member) : [];

  return (
    <div data-page="pleine" className="flex h-full flex-col">
      <DiscussionHeader
        rows={discussions.map(({ id, title, updatedAt }) => ({ id, title, updatedAt }))}
        title={t('newTitle')}
      />
      <div className="relative min-h-0 flex-1 overflow-y-auto">
        <div className="flex min-h-full flex-col items-center justify-center px-14 py-10 max-shell:px-4">
          <NewThreadIntro title={t('whatToKnow')} />
          <Rise i={2} className="mt-7 grid w-full max-w-[620px] gap-3">
            <NewDiscussionForm disabled={!modelAvailable} />
            {!modelAvailable && (
              <Notice tone="warning" live="status">
                {t('modelUnavailable')}
              </Notice>
            )}
          </Rise>
          {questions.length > 0 && (
            <Rise i={3} className="mt-4 w-full max-w-[620px]">
              <AskTiles questions={questions} stacked />
            </Rise>
          )}
        </div>
      </div>
    </div>
  );
}
