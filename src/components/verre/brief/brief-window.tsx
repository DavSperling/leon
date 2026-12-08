'use client';

import { ChevronLeft, ChevronRight, RotateCcw, X } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { usePathname, useRouter } from 'next/navigation';
import { useLocale, useTranslations } from 'next-intl';
import { useEffect, useId, useRef, useState } from 'react';
import { declineBriefAction } from '@/app/(app)/brief-actions';
import { answerAgentAction } from '@/app/(app)/settings/actions';
import type { ToolActivity } from '@/components/discussion/message-segments';
import type { ReplyProgress } from '@/components/discussion/read-reply';
import { Button, DoneMark, IconButton, toast } from '@/components/verre';
import { TextShimmer } from '@/components/verre/motion';
import type { RendezVous } from '@/lib/agenda';
import { briefKey, whenLabel } from '@/lib/brief';
import { cn } from '@/lib/verre';
import { BRIEF_DEPS, BriefPanel } from './brief-panel';
import { answerBrief, type BriefFailure, type BriefRun, runBrief } from './brief-run';

// La fenêtre du brief, en bas à droite de toute page de l'appli (docs/specs/2026-12-07-brief-rendez-vous.md) : chaque
// rendez-vous à venir sans réponse est proposé, « Préparer » ou « Pas besoin ». Les préparations suivent, une à la
// fois (la route des discussions refuse une troisième réponse en cours) : ce que Leon fait, puis « Prêt » et « Voir ».
// La croix remet à plus tard, rien n'est enregistré. Une <section>, pas un role="dialog" : la coque prend tout
// dialogue pour un calque qui garde le focus, et celle-ci ne le prend jamais d'elle-même.

const SPRING = { type: 'spring', stiffness: 380, damping: 32 } as const;
const EASE = [0.16, 1, 0.3, 1] as const;
// Le second clic d'un double-clic tomberait sur le rendez-vous suivant, venu à la place du premier : ignoré.
const DOUBLE_CLICK_MS = 500;
// Une discussion a son champ en bas de page (96 px, la carte à 8 px du bord sur grand écran) : la fenêtre se pose
// au-dessus, pour ne pas cacher le bouton d'envoi ; sur téléphone, le champ s'arrête à la zone sûre du bas.
const ABOVE_COMPOSER =
  'bottom-[124px] max-shell:bottom-[calc(92px+max(12px,env(safe-area-inset-bottom)))]';

type Retry = { discussionId: string; question: string } | null;
type Step =
  | { step: 'attente' }
  | { step: 'cours'; activity: ToolActivity | null }
  | { step: 'pret'; discussionId: string }
  | { step: 'echec'; reason: BriefFailure; retry: Retry };
type Job = { key: string; rendezVous: RendezVous; state: Step };

export function BriefWindow({ offers }: { offers: RendezVous[] }) {
  const t = useTranslations('brief');
  const common = useTranslations('common');
  const locale = useLocale();
  const router = useRouter();
  const pathname = usePathname();
  const titleId = useId();
  // ce que la personne a répondu pendant cette visite : la liste du serveur ne le sait qu'au rafraîchissement suivant
  const [answered, setAnswered] = useState<ReadonlySet<string>>(new Set());
  const [stopped, setStopped] = useState(false);
  const [stopping, setStopping] = useState(false);
  const [closed, setClosed] = useState(false);
  const [index, setIndex] = useState(0);
  const [direction, setDirection] = useState(1);
  const [jobs, setJobs] = useState<Job[]>([]);
  const [viewing, setViewing] = useState<{ rendezVous: RendezVous; discussionId: string } | null>(
    null,
  );
  const [panelOpen, setPanelOpen] = useState(false);
  const running = useRef(false);
  const waiting = useRef<{ key: string; retry: Retry }[]>([]);
  const sectionRef = useRef<HTMLElement>(null);
  const prepareRef = useRef<HTMLButtonElement>(null);
  const refocus = useRef(false);
  const lastAnswer = useRef(0);

  const queue = stopped ? [] : offers.filter((r) => !answered.has(briefKey(r)));
  const at = Math.min(index, Math.max(queue.length - 1, 0));
  const current = queue[at];
  const currentKey = current ? briefKey(current) : null;
  const visible = !closed && (queue.length > 0 || jobs.length > 0);

  // Une réponse donnée au clavier : le focus passe au rendez-vous suivant, sinon à la fenêtre, sinon à la page.
  // biome-ignore lint/correctness/useExhaustiveDependencies: relancé à chaque rendez-vous montré ou préparation ajoutée
  useEffect(() => {
    if (!refocus.current) return;
    refocus.current = false;
    (prepareRef.current ?? sectionRef.current ?? document.getElementById('contenu'))?.focus({
      preventScroll: true,
    });
  }, [currentKey, jobs.length]);

  const setStep = (key: string, state: Step) =>
    setJobs((all) => all.map((job) => (job.key === key ? { ...job, state } : job)));

  // Un seul coureur : la préparation suivante attend la fin de la précédente.
  async function pump() {
    if (running.current) return;
    running.current = true;
    for (let next = waiting.current.shift(); next; next = waiting.current.shift()) {
      const { key, retry } = next;
      let activity: ToolActivity | null = null;
      setStep(key, { step: 'cours', activity });
      const onProgress = (progress: ReplyProgress) => {
        if (progress.activity === activity) return;
        activity = progress.activity;
        setStep(key, { step: 'cours', activity });
      };
      const run = await (retry
        ? answerBrief(retry.discussionId, retry.question, BRIEF_DEPS, onProgress)
        : runBrief(key, BRIEF_DEPS, onProgress)
      ).catch((): BriefRun => ({ status: 'echec', reason: 'echec', retry }));
      if (run.status === 'pret') {
        setStep(key, { step: 'pret', discussionId: run.discussionId });
        // la marque du calendrier et les discussions récentes
        router.refresh();
      } else setStep(key, { step: 'echec', reason: run.reason, retry: run.retry });
    }
    running.current = false;
  }

  function answer(r: RendezVous): string | null {
    if (Date.now() - lastAnswer.current < DOUBLE_CLICK_MS) return null;
    lastAnswer.current = Date.now();
    const key = briefKey(r);
    refocus.current = !!sectionRef.current?.contains(document.activeElement);
    setAnswered((keys) => new Set(keys).add(key));
    return key;
  }

  function prepare(r: RendezVous) {
    const key = answer(r);
    if (key === null) return;
    setJobs((all) => [
      ...all.filter((job) => job.key !== key),
      { key, rendezVous: r, state: { step: 'attente' } },
    ]);
    waiting.current.push({ key, retry: null });
    void pump();
  }

  function skip(r: RendezVous) {
    const key = answer(r);
    // une panne : il se repropose à la visite suivante
    if (key !== null) void declineBriefAction(key).catch(() => {});
  }

  function retry(job: Job) {
    if (job.state.step !== 'echec') return;
    waiting.current.push({ key: job.key, retry: job.state.retry });
    setStep(job.key, { step: 'attente' });
    void pump();
  }

  function see(job: Job) {
    if (job.state.step !== 'pret') return;
    setViewing({ rendezVous: job.rendezVous, discussionId: job.state.discussionId });
    setPanelOpen(true);
    setJobs((all) => all.filter((one) => one.key !== job.key));
  }

  async function stop() {
    setStopping(true);
    const result = await answerAgentAction({ agent: 'brief-rendez-vous', oui: false }).catch(
      () => null,
    );
    setStopping(false);
    if (result && 'ok' in result) {
      refocus.current = !!sectionRef.current?.contains(document.activeElement);
      setStopped(true);
      toast.success(t('stopped'));
    } else toast.error(t('stopFailed'));
  }

  function close() {
    setClosed(true);
    document.getElementById('contenu')?.focus({ preventScroll: true });
  }

  function go(step: -1 | 1) {
    setDirection(step);
    setIndex(Math.min(Math.max(at + step, 0), queue.length - 1));
  }

  const heading =
    queue.length > 1
      ? t('newMany', { count: queue.length })
      : queue.length === 1
        ? t('new')
        : t('label');

  return (
    <>
      <AnimatePresence>
        {visible && (
          <motion.section
            ref={sectionRef}
            aria-labelledby={titleId}
            tabIndex={-1}
            initial={{ opacity: 0, y: 24, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 12, transition: { duration: 0.16, ease: 'easeIn' } }}
            transition={SPRING}
            onKeyDown={(e) => {
              if (e.key !== 'Escape') return;
              e.stopPropagation();
              close();
            }}
            className={cn(
              'fixed right-5 bottom-5 z-40 w-[360px] origin-bottom-right overflow-hidden rounded-2xl border border-float-line bg-menu text-fg shadow-float outline-none max-shell:inset-x-[var(--inset)] max-shell:bottom-[max(var(--inset),env(safe-area-inset-bottom))] max-shell:w-auto',
              pathname.startsWith('/discussions') && ABOVE_COMPOSER,
            )}
          >
            <header className="flex items-center gap-1 pt-2 pr-2 pb-1 pl-4">
              <h2
                id={titleId}
                className="min-w-0 flex-1 truncate text-ui font-semibold max-shell:whitespace-normal max-shell:leading-tight max-shell:text-balance"
              >
                {heading}
              </h2>
              {queue.length > 1 && (
                <div className="flex items-center">
                  <IconButton
                    size="sm"
                    icon={ChevronLeft}
                    className="max-shell:size-11"
                    label={t('previous')}
                    disabled={at === 0}
                    onClick={() => go(-1)}
                  />
                  <span className="min-w-[44px] text-center text-label text-muted tabular-nums">
                    {t('position', { index: at + 1, count: queue.length })}
                  </span>
                  <IconButton
                    size="sm"
                    icon={ChevronRight}
                    className="max-shell:size-11"
                    label={t('next')}
                    disabled={at === queue.length - 1}
                    onClick={() => go(1)}
                  />
                </div>
              )}
              <IconButton
                size="sm"
                icon={X}
                className="max-shell:size-11"
                label={queue.length > 0 ? t('later') : common('close')}
                onClick={close}
              />
            </header>

            {current && (
              <motion.div
                key={currentKey}
                initial={{ opacity: 0, x: direction * 14 }}
                animate={{ opacity: 1, x: 0 }}
                transition={{ duration: 0.24, ease: EASE }}
                className="px-4 pt-2 pb-4"
              >
                <p className="line-clamp-2 text-[16px] leading-[1.35] font-semibold tracking-[-0.01em] break-words">
                  {current.titre}
                </p>
                <p className="mt-1 text-ui text-muted first-letter:uppercase">
                  {whenLabel(current.debut, locale)}
                </p>
                {current.avec && (
                  <p className="truncate text-ui text-muted">
                    {t('with', { names: current.avec })}
                  </p>
                )}
                <p className="mt-4 text-ui font-medium">{t('ask')}</p>
                <div className="mt-2.5 flex flex-wrap gap-2">
                  <Button
                    ref={prepareRef}
                    variant="primary"
                    size="sm"
                    onClick={() => prepare(current)}
                  >
                    {t('prepare')}
                  </Button>
                  <Button size="sm" onClick={() => skip(current)}>
                    {t('skip')}
                  </Button>
                </div>
              </motion.div>
            )}

            {/* toujours là, même vide : une zone annoncée doit exister avant ce qu'elle annonce */}
            <ul
              aria-live="polite"
              className={cn('px-4', current && jobs.length > 0 && 'border-t border-line')}
            >
              {jobs.map((job) => (
                <JobRow key={job.key} job={job} onSee={() => see(job)} onRetry={() => retry(job)} />
              ))}
            </ul>

            {queue.length > 0 && (
              <footer className="border-t border-line px-4 py-2.5">
                <Button
                  variant="link"
                  size="xs"
                  className="max-shell:min-h-11"
                  loading={stopping}
                  onClick={stop}
                >
                  {t('stop')}
                </Button>
              </footer>
            )}
          </motion.section>
        )}
      </AnimatePresence>
      {viewing && (
        <BriefPanel
          open={panelOpen}
          onOpenChange={setPanelOpen}
          rendezVous={viewing.rendezVous}
          discussionId={viewing.discussionId}
        />
      )}
    </>
  );
}

/** Une préparation : le rendez-vous, puis ce que Leon fait, « Prêt » ou ce qui a manqué ; à droite, son geste. */
function JobRow({ job, onSee, onRetry }: { job: Job; onSee: () => void; onRetry: () => void }) {
  const t = useTranslations('brief');
  const viewT = useTranslations('discussionView');
  const { state } = job;
  const canRetry =
    state.step === 'echec' && (state.reason === 'occupe' || state.reason === 'echec');
  return (
    <li className="flex items-center gap-3 border-b border-line py-3 last:border-b-0">
      <div className="min-w-0 flex-1">
        <p className="truncate text-ui font-medium">{job.rendezVous.titre}</p>
        <p className="mt-0.5 text-label">
          {state.step === 'attente' && <span className="text-muted">{t('waiting')}</span>}
          {state.step === 'cours' && (
            <TextShimmer as="span" className="text-label">
              {state.activity ? viewT(`activity.${state.activity}`) : t('preparing')}
            </TextShimmer>
          )}
          {state.step === 'pret' && <DoneMark className="font-medium">{t('ready')}</DoneMark>}
          {state.step === 'echec' && (
            <span className="text-muted">{t(`failure.${state.reason}`)}</span>
          )}
        </p>
      </div>
      {state.step === 'pret' && (
        <Button size="xs" className="max-shell:h-11" onClick={onSee}>
          {t('see')}
        </Button>
      )}
      {canRetry && (
        <Button size="xs" icon={RotateCcw} className="max-shell:h-11" onClick={onRetry}>
          {t('retry')}
        </Button>
      )}
    </li>
  );
}
