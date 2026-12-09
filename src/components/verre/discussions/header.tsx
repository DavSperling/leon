'use client';

import { Clock, PanelRight, Plus, Trash2 } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useLocale, useTranslations } from 'next-intl';
import { type ReactNode, useState } from 'react';
import { deleteDiscussionAction } from '@/app/(app)/discussions/actions';
import { Popover, PopoverContent, PopoverTrigger, toast } from '@/components/verre';
import { useMobileMenu } from '@/components/verre/shell/mobile-bar';
import { cn, formatRelative, nb } from '@/lib/verre';

// L'en-tête d'une discussion (maquette du 02/12) : « Historique » ouvre la liste des discussions avec sa recherche, puis
// le titre, « Visible par vous seul », la corbeille (confirmation sur place), « Nouvelle discussion » et « Sources », qui
// ouvre ou ferme la colonne des sources. Les discussions ne sont visibles que de leur auteur : la base le garantit.
// Sous 861 px, c'est la seule barre en haut de l'écran : elle prend le menu au début de sa ligne, d'un bord à l'autre.

export type HistoryRow = { id: string; title: string; updatedAt: Date };

export const EASE = [0.16, 1, 0.3, 1] as const;

// Un bouton d'en-tête : 36 px, son texte en 14 px ; ouvert ou enfoncé, il est sur le papier. Au doigt, 44 px, et carré
// sous 640 px, où il n'a plus que son icône.
const HEAD_BUTTON =
  'flex h-9 shrink-0 items-center gap-2 rounded-xl px-3 text-[14px] font-medium text-muted transition-colors hover:bg-selected hover:text-fg data-[state=open]:bg-selected data-[state=open]:text-fg aria-pressed:bg-selected aria-pressed:text-fg max-shell:h-11 max-sm:w-11 max-sm:justify-center max-sm:px-0';
// Un panneau qui tombe d'un bouton de l'en-tête.
const POP = 'rounded-2xl border border-line bg-menu shadow-[0_24px_48px_-20px_rgba(15,15,13,0.4)]';

export function DiscussionHeader({
  rows,
  current,
  title,
  sources,
  onSources,
}: {
  rows: HistoryRow[];
  /** La discussion ouverte ; aucune sur une nouvelle discussion. */
  current?: string;
  title: string;
  /** La colonne des sources : ouverte ou non ; absente sans discussion ouverte. */
  sources?: boolean;
  onSources?: () => void;
}) {
  const t = useTranslations('discussions');
  const tt = useTranslations('thread');
  const menu = useMobileMenu();
  return (
    <header className="relative z-20 flex h-14 shrink-0 items-center gap-2 border-b border-line px-4 max-shell:-mx-[var(--gut)] max-shell:pr-1.5 max-shell:pl-[var(--gut)]">
      {menu}
      <History rows={rows} current={current} />
      <span aria-hidden="true" className="mx-1 h-5 w-px shrink-0 bg-line max-sm:hidden" />
      <AnimatePresence mode="wait" initial={false}>
        <motion.h1
          key={current ?? 'nouvelle'}
          initial={{ opacity: 0, y: 4 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -4 }}
          title={title}
          className="min-w-0 flex-1 truncate text-[14px] font-semibold text-fg max-shell:px-0.5 max-shell:text-[16px] max-shell:leading-tight max-shell:tracking-[-0.012em]"
        >
          {title}
        </motion.h1>
      </AnimatePresence>
      {current && (
        <span
          title={nb(tt('privacyHint'))}
          className="shrink-0 rounded-full bg-selected px-2.5 py-1 text-[12px] font-medium text-muted max-md:hidden"
        >
          {t('visibleOnlyYou')}
        </span>
      )}
      {current && <DeleteDiscussion id={current} title={title} />}
      <Link href="/discussions" className={HEAD_BUTTON}>
        <Plus aria-hidden="true" strokeWidth={2} className="size-3.5" />
        <span className="max-sm:sr-only">{t('newTitle')}</span>
      </Link>
      {onSources && (
        <button
          type="button"
          aria-pressed={sources}
          title={sources ? t('hideSources') : t('showSources')}
          onClick={onSources}
          className={cn(HEAD_BUTTON, 'max-shell:hidden')}
        >
          <PanelRight aria-hidden="true" strokeWidth={1.7} className="size-[18px]" />
          {t('sources')}
        </button>
      )}
    </header>
  );
}

/** « Historique » : les discussions de la personne, la plus récente d'abord, et un champ pour en retrouver une. */
function History({ rows, current }: { rows: HistoryRow[]; current?: string }) {
  const t = useTranslations('discussions');
  const locale = useLocale();
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const needle = q.trim().toLocaleLowerCase(locale);
  const shown = needle
    ? rows.filter((row) => row.title.toLocaleLowerCase(locale).includes(needle))
    : rows;
  const now = new Date();
  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) setQ('');
      }}
    >
      <PopoverTrigger className={HEAD_BUTTON}>
        <Clock aria-hidden="true" strokeWidth={1.7} className="size-[17px]" />
        <span className="max-sm:sr-only">{t('history')}</span>
      </PopoverTrigger>
      <PopoverContent align="start" sideOffset={8} className={cn(POP, 'w-[320px] p-2')} asChild>
        <motion.div
          initial={{ opacity: 0, y: -6, scale: 0.98 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          transition={{ duration: 0.18, ease: EASE }}
          style={{ transformOrigin: 'top left' }}
        >
          <label htmlFor="historique-recherche" className="sr-only">
            {t('historySearch')}
          </label>
          <input
            id="historique-recherche"
            type="search"
            value={q}
            onChange={(event) => setQ(event.target.value)}
            placeholder={t('historySearch')}
            autoComplete="off"
            className="h-9 w-full rounded-xl bg-selected px-3 text-[14px] text-fg outline-none placeholder:text-icon "
          />
          <ul className="mt-1.5 max-h-[340px] overflow-y-auto">
            {shown.map((row) => (
              <li key={row.id}>
                <Link
                  href={`/discussions/${row.id}`}
                  aria-current={row.id === current ? 'page' : undefined}
                  onClick={() => setOpen(false)}
                  className={cn(
                    'flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left hover:bg-selected',
                    row.id === current && 'bg-selected',
                  )}
                >
                  <span className="min-w-0 flex-1 truncate text-[14px] font-medium text-fg">
                    {row.title}
                  </span>
                  <span className="shrink-0 text-[12px] text-icon first-letter:uppercase">
                    {formatRelative(row.updatedAt, now, locale)}
                  </span>
                </Link>
              </li>
            ))}
            {shown.length === 0 && (
              <li className="px-3 py-2.5 text-[14px] text-muted">
                {rows.length === 0 ? t('historyEmpty') : t('historyNone')}
              </li>
            )}
          </ul>
        </motion.div>
      </PopoverContent>
    </Popover>
  );
}

/** La corbeille : « Supprimer cette discussion ? », Garder ou Supprimer, sur place. */
function DeleteDiscussion({ id, title }: { id: string; title: string }) {
  const t = useTranslations('discussions');
  const shell = useTranslations('shell');
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [pending, setPending] = useState(false);

  const remove = () => {
    setPending(true);
    deleteDiscussionAction(id)
      .then(({ ok }) => {
        if (!ok) throw new Error('refusée');
        setOpen(false);
        toast.success(t('deleteSuccess'));
        router.push('/discussions');
        router.refresh();
      })
      .catch(() => {
        setPending(false);
        toast.error(t('deleteFailed'));
      });
  };

  return (
    <Popover open={open} onOpenChange={(next) => !pending && setOpen(next)}>
      <PopoverTrigger
        aria-label={nb(shell('discussionMenu', { title }))}
        title={t('delete')}
        className="flex size-9 shrink-0 items-center justify-center rounded-xl text-icon transition-colors hover:bg-selected hover:text-destructive data-[state=open]:bg-selected data-[state=open]:text-destructive max-shell:size-11"
      >
        <Trash2 aria-hidden="true" strokeWidth={1.7} className="size-[17px]" />
      </PopoverTrigger>
      <PopoverContent align="end" sideOffset={8} className={cn(POP, 'w-[260px] p-4')} asChild>
        <motion.div
          role="alertdialog"
          aria-labelledby="supprimer-titre"
          initial={{ opacity: 0, y: -6 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.18, ease: EASE }}
        >
          <p id="supprimer-titre" className="text-[14px] font-medium text-fg">
            {t('deleteTitle')}
          </p>
          <p className="sr-only">{t('deleteDescription')}</p>
          <div className="mt-3 flex gap-2">
            <ConfirmButton onClick={() => setOpen(false)} disabled={pending}>
              {t('keep')}
            </ConfirmButton>
            <ConfirmButton danger onClick={remove} disabled={pending}>
              {pending ? t('deleting') : t('delete')}
            </ConfirmButton>
          </div>
        </motion.div>
      </PopoverContent>
    </Popover>
  );
}

function ConfirmButton({
  danger,
  children,
  ...props
}: {
  danger?: boolean;
  children: ReactNode;
  onClick: () => void;
  disabled: boolean;
}) {
  return (
    <button
      type="button"
      {...props}
      className={cn(
        'h-9 flex-1 rounded-xl text-[13px] font-medium transition-opacity disabled:opacity-60 max-shell:h-11',
        danger ? 'bg-destructive text-on-ink' : 'bg-selected text-fg',
      )}
    >
      {children}
    </button>
  );
}
