'use client';

import { useTranslations } from 'next-intl';
import { startTransition, useActionState } from 'react';
import { type NewDiscussionState, newDiscussionAction } from '@/app/(app)/discussions/actions';
import { cn, nb } from '@/lib/verre';

// « Essayez de demander » : trois questions, en puces sous le champ de l'Accueil, en lignes sous celui d'une nouvelle
// discussion (maquette du 02/12 : des puces centrées). Un clic ouvre la discussion et Leon y répond tout de suite (comme le champ : une discussion gardée, une
// réponse du modèle). Toutes se figent pendant l'envoi : un double clic ne crée pas deux discussions.
export function AskTiles({
  questions,
  stacked,
}: {
  questions: string[];
  /** Sous le champ d'une nouvelle discussion : centrées, plus fines. */
  stacked?: boolean;
}) {
  const t = useTranslations('discussions');
  const [state, action, pending] = useActionState<NewDiscussionState, FormData>(
    newDiscussionAction,
    { error: null },
  );
  const ask = (question: string) => {
    if (pending) return;
    const data = new FormData();
    data.set('question', question);
    startTransition(() => action(data));
  };
  return (
    <div aria-busy={pending || undefined}>
      {stacked ? (
        // sous le champ d'une nouvelle discussion (maquette du 02/12) : des puces fines, centrées
        <ul aria-label={t('examplesLabel')} className="flex flex-wrap justify-center gap-2">
          {questions.map((question) => (
            <li key={question}>
              <button
                type="button"
                onClick={() => ask(question)}
                disabled={pending}
                className="min-h-8 rounded-full border border-line px-3.5 py-1.5 text-left text-[13px] leading-[1.3] text-muted transition-colors duration-150 hover:border-line-strong hover:text-fg disabled:opacity-60 max-shell:min-h-11"
              >
                {nb(question)}
              </button>
            </li>
          ))}
        </ul>
      ) : (
        // sous le champ de l'Accueil : des puces discrètes ; le surligneur passe sous la question qu'on pointe, dans
        // les trois couleurs des traits du champ (.hl-pass, kit.css)
        <ul aria-label={t('examplesLabel')} className="flex flex-wrap gap-2">
          {questions.map((question, i) => (
            <li key={question}>
              <button
                type="button"
                onClick={() => ask(question)}
                disabled={pending}
                className={cn(
                  'hl-pass inline-flex min-h-8 items-center rounded-full border border-line bg-sheet px-3.5 py-1 text-left text-ui leading-[1.3] text-fg transition-[border-color,scale,opacity] duration-150 hover:border-line-strong active:scale-[.98] disabled:opacity-60 max-shell:min-h-11',
                  `hl-${(i % 3) + 1}`,
                )}
              >
                <span className="hl -mx-[0.14em]">{nb(question)}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {state.error && (
        <p role="alert" className="mt-2 text-ui text-destructive">
          {nb(state.error)}
        </p>
      )}
      {pending && (
        <p role="status" className="sr-only">
          {t('busy')}
        </p>
      )}
    </div>
  );
}
