'use client';

import { AnimatePresence, motion } from 'motion/react';
import { useTranslations } from 'next-intl';
import { useOptimistic, useState, useTransition } from 'react';
import { setDepotEquipeAction } from '@/app/(app)/settings/actions';
import { ToolLogo, toast } from '@/components/verre';
import { cn } from '@/lib/verre';
import type { DepotEquipe } from '@/server/connectors/github/depots-equipe';
import { Btn, Card, Check, H, inputCls, SPRING } from './bits';

// Un dépôt décoché que la page ne relit plus (saisi à la main, ou coché par un autre administrateur) garde sa ligne,
// décochée, à sa place dans l'ordre de la page : sa case garde le focus, et on le recoche sans le ressaisir.
export const withUnchecked = (depots: DepotEquipe[], unchecked: string[]): DepotEquipe[] =>
  [
    ...depots,
    ...unchecked
      .filter((depot) => !depots.some((d) => d.depot === depot))
      .map((depot) => ({ depot, coche: false })),
  ].sort((a, b) => (a.depot < b.depot ? -1 : 1));

type DepotsProps = { depots: DepotEquipe[]; githubBranche: boolean };

/** Aucun dépôt d'équipe alors qu'un membre a branché GitHub : ce qui a été relevé est privé à qui l'a branché. */
export const depotsMissing = ({ depots, githubBranche }: DepotsProps) =>
  githubBranche && !depots.some((d) => d.coche);

// La forme propriétaire/nom, comme sur github.com ; le serveur la revérifie.
const REPO = /^[\w.-]+\/[\w.-]+$/;

/**
 * La carte « Dépôts d'équipe GitHub », pour un propriétaire ou un administrateur : les dépôts lus par ses propres
 * connexions GitHub et ceux déjà cochés, à cocher ou décocher, et la saisie d'un autre dépôt.
 */
export function DepotsCard({ depots, githubBranche }: DepotsProps) {
  const t = useTranslations('settings');
  const r = useTranslations('reglages');
  const [unchecked, setUnchecked] = useState<string[]>([]);
  // la case suit le clic tout de suite ; un refus la remet comme la page la relit
  const [shown, setShown] = useOptimistic(
    withUnchecked(depots, unchecked),
    (list, { depot, coche }: DepotEquipe) =>
      list.map((d) => (d.depot === depot ? { ...d, coche } : d)),
  );
  const [, startTransition] = useTransition();
  const [repo, setRepo] = useState('');
  const [error, setError] = useState('');
  const [adding, startAdding] = useTransition();
  const badRepo = repo.length > 0 && !REPO.test(repo.trim());

  const toggle = (depot: string, coche: boolean) => {
    if (!coche) setUnchecked((list) => (list.includes(depot) ? list : [...list, depot]));
    startTransition(async () => {
      setShown({ depot, coche });
      try {
        const result = await setDepotEquipeAction(depot, coche);
        if ('error' in result) toast.error(result.error);
      } catch {
        toast.error(t('depotFailed'));
      }
    });
  };

  const add = () => {
    const name = repo.trim();
    if (!name || badRepo) return;
    startAdding(async () => {
      setError('');
      try {
        const result = await setDepotEquipeAction(name, true);
        if ('error' in result) return setError(result.error);
        setRepo('');
        toast.success(r('depotAdded'));
      } catch {
        setError(t('depotFailed'));
      }
    });
  };

  return (
    <Card i={3} id="depots-equipe" className="scroll-mt-6 p-0">
      <div className="px-5 pt-4">
        <H id="depots-titre">{r('depotsTitle')}</H>
        {depotsMissing({ depots, githubBranche }) && (
          <p className="mt-1 text-[12px] leading-[1.5] text-warning">{t('depotsNone')}</p>
        )}
      </div>
      <ul aria-labelledby="depots-titre" className="mt-1">
        {shown.map((d) => (
          <motion.li key={d.depot} layout initial={{ opacity: 0 }} animate={{ opacity: 1 }}>
            <button
              type="button"
              aria-pressed={d.coche}
              onClick={() => toggle(d.depot, !d.coche)}
              className="flex w-full items-center gap-3 px-5 py-2 text-left hover:bg-selected/60"
            >
              <span
                className={cn(
                  'flex size-[18px] shrink-0 items-center justify-center rounded-[5px] border transition-colors',
                  d.coche ? 'border-ink bg-ink text-on-ink' : 'border-line-strong bg-sheet',
                )}
              >
                <AnimatePresence>
                  {d.coche && (
                    <motion.span
                      initial={{ scale: 0 }}
                      animate={{ scale: 1 }}
                      exit={{ scale: 0 }}
                      transition={SPRING}
                    >
                      <Check className="size-3" />
                    </motion.span>
                  )}
                </AnimatePresence>
              </span>
              <ToolLogo kind="github" size={16} />
              <span className={cn('truncate font-mono text-[13px]', !d.coche && 'text-muted')}>
                {d.depot}
              </span>
            </button>
          </motion.li>
        ))}
        {shown.length === 0 && (
          <li className="px-5 py-2 text-[13px] leading-[1.5] text-muted">{t('depotsEmpty')}</li>
        )}
      </ul>
      <form
        noValidate
        className="border-t border-line p-4"
        onSubmit={(e) => {
          e.preventDefault();
          add();
        }}
      >
        <div className="flex gap-2">
          <input
            value={repo}
            onChange={(e) => setRepo(e.target.value)}
            aria-label={t('depotAdd')}
            aria-invalid={badRepo || Boolean(error) || undefined}
            autoComplete="off"
            spellCheck={false}
            placeholder={r('depotPlaceholder')}
            className={cn(
              inputCls,
              'h-9 font-mono text-[13px]',
              (badRepo || error) && 'border-destructive/50',
            )}
          />
          <Btn type="submit" disabled={!repo.trim() || badRepo} busy={adding}>
            {t('depotAddSubmit')}
          </Btn>
        </div>
        {(badRepo || error) && (
          <div role="alert" className="mt-1.5 text-[12px] text-destructive">
            {badRepo ? r('depotFormat') : error}
          </div>
        )}
      </form>
    </Card>
  );
}
