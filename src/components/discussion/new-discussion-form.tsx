'use client';

import { useLocale, useTranslations } from 'next-intl';
import { useActionState, useRef, useState } from 'react';
import { type NewDiscussionState, newDiscussionAction } from '@/app/(app)/discussions/actions';
import { ComposerBox, sendsOnEnter } from '@/components/verre/discussions/composer';
import { DISCUSSION_MESSAGE_MAX_CHARS } from '@/lib/discussion-events';
import { cn, formatNumber, nb } from '@/lib/verre';

// Une nouvelle discussion : une question dans le champ, puis la page de la discussion, où Leon y répond tout de
// suite. Ce qui refuse la question se dit sous le champ.
export function NewDiscussionForm({ disabled }: { disabled: boolean }) {
  const locale = useLocale();
  const t = useTranslations('discussions');
  const [state, action, pending] = useActionState<NewDiscussionState, FormData>(
    newDiscussionAction,
    { error: null },
  );
  const [question, setQuestion] = useState('');
  const form = useRef<HTMLFormElement>(null);
  const count = question.length;

  return (
    <form ref={form} action={action}>
      <ComposerBox
        big
        id="nouvelle-question"
        name="question"
        label={t('newQuestionLabel')}
        required
        value={question}
        onChange={(event) => setQuestion(event.target.value)}
        onKeyDown={(event) => {
          // Entrée envoie, Maj + Entrée passe à la ligne, comme dans le fil d'une discussion.
          if (sendsOnEnter(event)) {
            event.preventDefault();
            form.current?.requestSubmit();
          }
        }}
        disabled={disabled}
        // et non disabled : le focus reste dans le champ pendant l'envoi
        readOnly={pending}
        busy={pending}
        empty={question.trim() === ''}
        aria-invalid={state.error ? true : undefined}
        aria-describedby="nouvelle-question-note"
        placeholder={nb(disabled ? t('disabledPlaceholder') : t('askPlaceholder'))}
        aside={
          count >= DISCUSSION_MESSAGE_MAX_CHARS * 0.9 && (
            <span
              className={cn(
                'mb-1.5 shrink-0 text-label tabular-nums',
                count >= DISCUSSION_MESSAGE_MAX_CHARS ? 'text-destructive' : 'text-muted',
              )}
            >
              {formatNumber(count, locale)} / {formatNumber(DISCUSSION_MESSAGE_MAX_CHARS, locale)}
            </span>
          )
        }
      />
      {state.error ? (
        <p id="nouvelle-question-note" role="alert" className="mt-2 ml-5 text-ui text-destructive">
          {nb(state.error)}
        </p>
      ) : (
        <p id="nouvelle-question-note" className="sr-only">
          {t('srDescription')}
        </p>
      )}
    </form>
  );
}
