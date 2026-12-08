'use client';

import { Check, TriangleAlert } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { decideActionAction } from '@/app/(app)/discussions/actions';
import { ToolLogo } from '@/components/verre';
import { BorderBeam } from '@/components/verre/motion';
import { UndoSend } from '@/components/verre/recherche/reply-drafts';
import { type ActionView, actionName, actionTool, actionWarnings } from '@/lib/actions';
import { PROVIDER_LABELS } from '@/lib/providers';
import { cn } from '@/lib/verre';

// Une action que Leon a proposée pendant sa réponse (lot 7 de la spec GitHub) : ce qu'elle fera exactement (le dépôt,
// les valeurs, le diff d'un fichier), et les deux boutons. Rien n'est fait avant le clic ; la confirmation l'exécute
// avec le compte de l'utilisateur sur l'outil (GitHub, Linear, Trello, Notion, sa boîte mail), puis la carte montre le
// résultat. Une action déjà décidée (autre onglet, page rechargée) s'affiche telle qu'elle est. Un mail à envoyer laisse,
// comme sur l'accueil, trois secondes pour annuler après « Envoyer » (UndoSend) : rien ne part avant.

type Decision = 'confirmer' | 'annuler';

// Les paramètres que la carte montre en ligne, dans cet ordre ; `body` et `diff` ont leur bloc.
const DETAILS = [
  'asked',
  'to',
  'cc',
  'subject',
  'title',
  'project',
  'priority',
  'assignee',
  'due',
  'current',
  'name',
  'state',
  'method',
  'event',
  'reviewers',
  'labels',
  'assignees',
  'message',
  'head',
  'base',
  'draft',
  'failed',
  'lines',
] as const;
const TRANSLATED = ['state', 'method', 'event', 'draft', 'failed', 'priority'];
const LISTS = ['reviewers', 'labels', 'assignees', 'to', 'cc']; // séparées par « , » dans les paramètres
const DIFF_TONE = { '+': 'text-success', '-': 'text-destructive' } as const;

export function ActionCard({ action }: { action: ActionView }) {
  const t = useTranslations('discussionView.action');
  const [view, setView] = useState(action);
  const [pending, setPending] = useState<Decision | null>(null);
  const [lost, setLost] = useState(false);
  const [undoing, setUndoing] = useState(false);
  const { kind, params } = view;
  const name = actionName(kind);
  const tool = PROVIDER_LABELS[actionTool(kind)];

  async function decide(decision: Decision) {
    setPending(decision);
    setLost(false);
    const next = await decideActionAction(view.id, decision).catch(() => null);
    setPending(null);
    if (next) setView(next);
    else setLost(true);
  }

  const status =
    view.status === 'proposee'
      ? t('waiting')
      : view.status === 'en-cours'
        ? t('running')
        : view.status === 'faite'
          ? t('done')
          : view.status === 'echouee'
            ? actionTool(kind) === 'github'
              ? t(`errors.${view.result.error ?? 'echec'}`)
              : t(`toolErrors.${view.result.error ?? 'echec'}`, { tool })
            : view.status === 'annulee'
              ? t('cancelled')
              : t('expired');
  // Un commit se lit en 7 caractères ; une liste vide se dit.
  const shown = { ...params, sha: params.sha?.slice(0, 7) ?? '' };
  const details = DETAILS.filter((key) => key in params).map((key) => {
    const value = params[key] ?? '';
    let text = value;
    if (TRANSLATED.includes(key)) text = t(`values.${value}` as 'values.open');
    else if (LISTS.includes(key))
      text = value === '' ? t('values.none') : value.split(',').join(', ');
    return [key, text] as const;
  });

  const warnings = actionWarnings(kind, params);

  // Les lignes d'un diff n'ont pas d'identité : leur rang tient lieu de clé.
  const diffLines = (params.diff ?? '').split('\n').map((line, key) => ({ key, line }));

  return (
    // la carte de la maquette (02/12) : un bandeau « Leon propose », ce que l'action fera, puis les deux boutons ;
    // tant qu'elle attend, un trait fait le tour de la carte
    <section
      aria-label={t('label')}
      className="relative overflow-hidden rounded-2xl border border-line bg-sheet"
    >
      {view.status === 'proposee' && (
        <BorderBeam size={70} duration={6} colorFrom="var(--f2)" colorTo="var(--f3)" />
      )}
      <p className="flex items-center gap-2.5 border-b border-line bg-desk/50 px-4 py-2.5 text-[13px] font-medium text-muted">
        <ToolLogo kind={actionTool(kind)} size={16} />
        {view.status === 'proposee' ? t('awaiting') : t('label')}
      </p>
      <div className="p-4">
        <p className="text-[16px] font-semibold break-words text-fg">{t(`kinds.${name}`, shown)}</p>
        {details.length > 0 && (
          <dl className="mt-3 grid grid-cols-[120px_minmax(0,1fr)] gap-y-1.5 text-[14px] max-sm:grid-cols-[96px_minmax(0,1fr)]">
            {details.map(([key, text]) => (
              <div key={key} className="contents">
                <dt className="text-icon">{t(`details.${key}`)}</dt>
                <dd className="break-words text-fg">{text}</dd>
              </div>
            ))}
          </dl>
        )}
        {'body' in params && (
          <blockquote className="mt-3 max-h-48 overflow-auto border-l-2 border-line-strong pl-3 text-[14px] whitespace-pre-wrap text-fg-2">
            {params.body || <span className="text-muted">{t('emptyBody')}</span>}
          </blockquote>
        )}
        {kind === 'github.ecrire_fichier' && params.diff === '' && (
          <p className="mt-2 text-label text-muted">{t('newlineOnly')}</p>
        )}
        {params.diff && (
          <>
            <p className="mt-3 text-label text-muted">{t('details.diff')}</p>
            <pre className="mt-1 max-h-72 overflow-auto rounded-xl bg-selected px-3 py-2 font-mono text-[12px] leading-5 text-fg-2">
              {diffLines.map(({ key, line }) => (
                <span
                  key={key}
                  className={`block whitespace-pre ${DIFF_TONE[line[0] as '+' | '-'] ?? ''}`}
                >
                  {line}
                </span>
              ))}
            </pre>
          </>
        )}
        {view.status === 'proposee' &&
          warnings.map((warning) => (
            <p key={warning} className="mt-2 flex gap-2 text-label text-warning">
              <TriangleAlert aria-hidden="true" className="mt-[1px] size-3.5 shrink-0" />
              {t(warning)}
            </p>
          ))}
        {view.status === 'proposee' && undoing && (
          <UndoSend
            onUndo={() => setUndoing(false)}
            onSend={() => {
              setUndoing(false);
              decide('confirmer');
            }}
          />
        )}
        {view.status === 'proposee' && !undoing && (
          <div className="mt-4 flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => (kind === 'gmail.envoyer' ? setUndoing(true) : decide('confirmer'))}
              disabled={pending !== null}
              aria-busy={pending === 'confirmer' || undefined}
              className="flex h-10 items-center gap-2 rounded-xl bg-ink px-4 text-[14px] font-medium text-on-ink transition-[background-color,opacity] hover:bg-accent-hover disabled:opacity-70 max-shell:h-11"
            >
              {pending === 'confirmer' && <Spinner />}
              {pending === 'confirmer' ? t('running') : t(`confirm.${name}`)}
            </button>
            <button
              type="button"
              onClick={() => decide('annuler')}
              disabled={pending !== null}
              aria-busy={pending === 'annuler' || undefined}
              className="flex h-10 items-center gap-2 rounded-xl px-3.5 text-[14px] font-medium text-muted transition-colors hover:bg-selected hover:text-fg disabled:opacity-60 max-shell:h-11"
            >
              {pending === 'annuler' && <Spinner />}
              {t('cancel')}
            </button>
          </div>
        )}
        <p
          role="status"
          aria-live="polite"
          className={cn(
            'mt-4 flex flex-wrap items-center gap-x-2 gap-y-1 text-[14px] font-medium text-fg',
            view.status === 'proposee' && !lost && 'sr-only',
          )}
        >
          {view.status === 'faite' && (
            <Check aria-hidden="true" strokeWidth={2.2} className="size-4 text-success" />
          )}
          <span className={cn(view.status !== 'faite' && 'text-muted')}>
            {lost ? t('lost') : status}
          </span>
          {view.status === 'faite' && view.result.url && (
            <a
              href={view.result.url}
              target="_blank"
              rel="noreferrer"
              className="ml-2 text-muted underline decoration-line-strong underline-offset-4 hover:text-fg"
            >
              {t('open', { tool })}
            </a>
          )}
        </p>
      </div>
    </section>
  );
}

/** Le rond qui tourne pendant l'envoi. */
function Spinner() {
  return (
    <span
      aria-hidden="true"
      className="inline-block size-3.5 animate-spin rounded-full border-2 border-current border-t-transparent motion-reduce:animate-none"
    />
  );
}
