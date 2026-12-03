'use client';

import { AnimatePresence, motion } from 'motion/react';
import { useRouter } from 'next/navigation';
import { useLocale, useTranslations } from 'next-intl';
import { type ReactNode, useEffect, useOptimistic, useState, useTransition } from 'react';
import {
  acceptProposalAction,
  correctLessonAction,
  readMemoryVersionAction,
  rejectProposalAction,
  restoreMemoryVersionAction,
  retireLessonAction,
  setDreamOnAction,
  setNotesOpenAction,
  writeLessonAction,
} from '@/app/(app)/settings/actions';
import { repoOf } from '@/capture/turn';
import { toast } from '@/components/verre';
import { SOURCE_KIND_LABELS } from '@/lib/labels';
import { unfinishedLesson } from '@/lib/lesson-draft';
import { cn, formatDate } from '@/lib/verre';
import { nb } from '@/lib/verre/nb';
import type {
  MemoryLesson,
  MemoryNote,
  MemoryTarget,
  MemoryThread,
  MemoryVersion,
} from '@/server/memory/memory-section';
import type { Proposal } from '@/server/memory/proposals';
import { BigSwitch, Btn, Card, H, inputCls, Line, LineEditor, Segmented } from './bits';

// L'onglet Mémoire des réglages (T55, T57, T61 ; D33, D37, D38, D39), dessin de la maquette du 02/12 : à gauche les
// leçons par dépôt et les suggestions de la nuit, à droite les fils de travail et les notes de l'agent. Chaque leçon,
// fil ou note garde ses versions, à remettre. Écrire, corriger et remettre exigent une connexion de moins d'une heure :
// `recent` vient de la page, et une action qui rend « reconnexion » (l'heure a passé page ouverte) fait de même.
// Retirer, rejeter et clore restent possibles.

// Le choix « tous mes dépôts » : aucune clé de projet n'est une étoile.
export const ALL_REPOS = '*';
export const projectOf = (choice: string): string | null => (choice === ALL_REPOS ? null : choice);
const repoLabel = (project: string) => repoOf(project) ?? project;
const short = (project: string) => repoLabel(project).split('/').at(-1) ?? project;

type Result = { ok: true } | { error: string };
type ErrorKey = 'errorModified' | 'errorNotFound' | 'errorInvalid' | 'errorFailed';
export type Outcome =
  | { kind: 'ok' }
  | { kind: 'reconnect' }
  | { kind: 'error'; message: ErrorKey; reload: boolean };

// Ce que l'onglet fait d'une réponse des actions : « reconnexion » demande la connexion, « modifiée entre-temps » et
// « introuvable » sont une erreur claire et rechargent la liste, tout autre code est une erreur sans recopie.
export function outcomeOf(result: Result): Outcome {
  if ('ok' in result) return { kind: 'ok' };
  switch (result.error) {
    case 'reconnexion':
      return { kind: 'reconnect' };
    case 'modifiee':
      return { kind: 'error', message: 'errorModified', reload: true };
    case 'introuvable':
      return { kind: 'error', message: 'errorNotFound', reload: true };
    case 'invalide':
      return { kind: 'error', message: 'errorInvalid', reload: false };
    default:
      return { kind: 'error', message: 'errorFailed', reload: false };
  }
}

// Un appel qui échoue (réseau) est une erreur comme une autre.
const attempt = async (call: () => Promise<Result>): Promise<Result> => {
  try {
    return await call();
  } catch {
    return { error: 'echec' };
  }
};

type Control = { stale: boolean; settle: (result: Result) => boolean; error: ErrorKey | null };

// Chaque carte a sa propre erreur, affichée sous son titre ; la reconnexion, elle, vaut pour tout l'onglet.
function useControl(stale: boolean, expire: () => void): Control {
  const router = useRouter();
  const [error, setError] = useState<ErrorKey | null>(null);
  const settle = (result: Result) => {
    const outcome = outcomeOf(result);
    setError(outcome.kind === 'error' ? outcome.message : null);
    if (outcome.kind === 'reconnect') expire();
    if (outcome.kind === 'error' && outcome.reload) router.refresh();
    return outcome.kind === 'ok';
  };
  return { stale, settle, error };
}

const WHO = {
  serveur: 'whoServer',
  modele: 'whoModel',
  agent: 'whoAgent',
  humain: 'whoHuman',
} as const;
const MOTIF = {
  rangement: 'motifTidy',
  note: 'motifNote',
  correction: 'motifEdit',
  acceptation: 'motifAccepted',
  restauration: 'motifRestored',
} as const;

function ErrorLine({ error, max }: { error: ErrorKey | null; max: number }) {
  const t = useTranslations('memory');
  if (!error) return null;
  return (
    <p role="alert" className="px-5 pt-2 text-[13px] leading-[1.5] text-destructive">
      {nb(t(error, { max }))}
    </p>
  );
}

// `message` : les fils et les notes ne perdent que « Remettre » ; les suggestions, que l'ajout d'une leçon.
function Reconnect({
  message = 'reconnect',
}: {
  message?: 'reconnect' | 'reconnectThreads' | 'reconnectProposals';
}) {
  const t = useTranslations('memory');
  return (
    <div
      role="status"
      className="mx-5 mt-3 rounded-xl bg-mark-bg/40 p-3 text-[13px] leading-[1.5] text-warning"
    >
      {nb(t(message))}{' '}
      <a
        href="/sign-in?retour=memoire"
        className="font-medium text-fg underline decoration-line-strong underline-offset-4"
      >
        {t('reconnectLink')}
      </a>
    </div>
  );
}

// Une version plus ancienne que la dernière est à remettre : sans elle, la reconnexion n'a rien à débloquer.
const hasOlderVersion = (items: { n: number; versions: MemoryVersion[] }[]) =>
  items.some((item) => item.versions.some((version) => version.n !== item.n));

/**
 * L'historique d'une leçon, d'un fil ou d'une note, de la plus récente à la plus ancienne : le texte de chaque version
 * (lu à l'ouverture), sa date, qui l'a écrite et pourquoi, et « Remettre » pour une version plus ancienne. `skipLatest` :
 * la leçon montre déjà son texte du moment.
 */
function Versions({
  cible,
  id,
  versions,
  latest,
  ctl,
  skipLatest,
  timeline,
}: {
  cible: MemoryTarget['cible'];
  id: string;
  versions: MemoryVersion[];
  latest: number;
  ctl: Control;
  skipLatest?: boolean;
  /** Le dessin des fils : une frise à points, le plus récent en vert. */
  timeline?: boolean;
}) {
  const t = useTranslations('memory');
  const locale = useLocale();
  const shown = [...versions].reverse().filter((v) => !(skipLatest && v.n === latest));
  const [texts, setTexts] = useState<Record<number, string | null>>({});
  const [restoring, startRestoring] = useTransition();

  // les versions se lisent une fois, à l'ouverture de l'historique
  // biome-ignore lint/correctness/useExhaustiveDependencies: une lecture par ouverture
  useEffect(() => {
    let live = true;
    for (const version of shown) {
      readMemoryVersionAction({ cible, id, n: version.n }).then(
        (result) =>
          live &&
          setTexts((all) => ({
            ...all,
            [version.n]: 'ok' in result ? result.version.texte : null,
          })),
        () => live && setTexts((all) => ({ ...all, [version.n]: null })),
      );
    }
    return () => {
      live = false;
    };
  }, []);

  const restore = (n: number) =>
    startRestoring(async () => {
      const result = await attempt(() =>
        restoreMemoryVersionAction({ cible, id, n, depuis: latest }),
      );
      if (ctl.settle(result)) toast.success(t('restored'));
    });

  if (shown.length === 0) return <p className="mt-3 text-[13px] text-muted">{t('noVersions')}</p>;

  return (
    <motion.div
      initial={{ opacity: 0, height: 0 }}
      animate={{ opacity: 1, height: 'auto' }}
      exit={{ opacity: 0, height: 0 }}
      className="overflow-hidden"
    >
      <ol
        aria-label={t('history')}
        className={cn('mt-3 border-l-2 border-line pl-4', timeline ? 'space-y-2.5' : 'space-y-1')}
      >
        {shown.map((v, k) => {
          const text = texts[v.n];
          return (
            <motion.li
              key={v.n}
              id={`version-${id}-${v.n}`}
              initial={{ opacity: 0, x: -6 }}
              animate={{ opacity: 1, x: 0 }}
              transition={{ delay: k * 0.05 }}
              className={cn('relative flex items-center gap-3', !timeline && 'py-1')}
            >
              {timeline && (
                <span
                  aria-hidden="true"
                  className={cn(
                    'absolute top-1.5 -left-[21px] size-2 rounded-full',
                    k === 0 ? 'bg-f2' : 'bg-line-strong',
                  )}
                />
              )}
              <div className="min-w-0 flex-1">
                <div
                  className={cn(
                    'line-clamp-3 text-[13px] whitespace-pre-wrap [overflow-wrap:anywhere]',
                    timeline ? 'text-fg' : 'text-muted line-through decoration-line-strong',
                  )}
                >
                  {text === undefined ? '…' : text === null ? t('versionGone') : text}
                </div>
                <div className="text-[12px] text-muted">
                  {formatDate(v.creeLe, locale)} · {t(WHO[v.ecritPar])} · {t(MOTIF[v.motif])}
                </div>
              </div>
              {!ctl.stale && v.n !== latest && (
                <Btn kind="quiet" busy={restoring} onClick={() => restore(v.n)}>
                  {t('putBack')}
                </Btn>
              )}
            </motion.li>
          );
        })}
      </ol>
    </motion.div>
  );
}

function LessonLine({
  lesson,
  ctl,
  max,
  history,
  onHistory,
}: {
  lesson: MemoryLesson;
  ctl: Control;
  max: number;
  history: boolean;
  onHistory: () => void;
}) {
  const t = useTranslations('memory');
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(lesson.texte);
  const [saving, startSaving] = useTransition();
  const [removing, startRemoving] = useTransition();
  const textId = `texte-${lesson.id}`;

  const save = () => {
    if (draft.trim() === lesson.texte) return setEditing(false);
    startSaving(async () => {
      const result = await attempt(() =>
        correctLessonAction({ id: lesson.id, texte: draft.trim(), depuis: lesson.n }),
      );
      if (ctl.settle(result)) {
        toast.success(t('saved'));
        setEditing(false);
      }
    });
  };
  const remove = () =>
    startRemoving(async () => {
      const result = await attempt(() => retireLessonAction(lesson.id));
      if (ctl.settle(result)) toast.success(t('removed'));
    });

  return (
    <Line
      textId={textId}
      editor={
        editing && !ctl.stale ? (
          <LineEditor
            label={t('lessonText')}
            value={draft}
            onChange={setDraft}
            onSave={save}
            onCancel={() => setEditing(false)}
            busy={saving}
            maxLength={max}
          />
        ) : undefined
      }
      actions={
        <>
          {lesson.versions.length > 1 && (
            <Btn kind="quiet" aria-expanded={history} aria-describedby={textId} onClick={onHistory}>
              {t('history')}
            </Btn>
          )}
          {!ctl.stale && (
            <Btn
              kind="quiet"
              aria-describedby={textId}
              onClick={() => {
                setDraft(lesson.texte);
                setEditing(true);
              }}
            >
              {t('edit')}
            </Btn>
          )}
          <Btn kind="quiet" busy={removing} aria-describedby={textId} onClick={remove}>
            {t('remove')}
          </Btn>
        </>
      }
      below={
        <AnimatePresence initial={false}>
          {history && (
            <Versions
              cible="lecon"
              id={lesson.id}
              versions={lesson.versions}
              latest={lesson.n}
              ctl={ctl}
              skipLatest
            />
          )}
        </AnimatePresence>
      }
    >
      <span className="whitespace-pre-wrap">{lesson.texte}</span>
    </Line>
  );
}

function LessonsCard({
  lessons,
  repos,
  max,
  ctl,
}: {
  lessons: MemoryLesson[];
  repos: string[];
  max: number;
  ctl: Control;
}) {
  const t = useTranslations('memory');
  const r = useTranslations('reglages');
  const choices = [
    ...new Set([...repos, ...lessons.flatMap((l) => (l.projet ? [l.projet] : []))]),
  ].sort();
  const [repo, setRepo] = useState(ALL_REPOS);
  const [adding, setAdding] = useState(false);
  const [draft, setDraft] = useState('');
  const [hist, setHist] = useState<string | null>(null);
  const [pending, startAdding] = useTransition();
  const list = lessons.filter((l) => (l.projet ?? ALL_REPOS) === repo);

  const add = () => {
    if (!draft.trim()) return;
    startAdding(async () => {
      const result = await attempt(() =>
        writeLessonAction({ texte: draft.trim(), projet: projectOf(repo) }),
      );
      if (ctl.settle(result)) {
        toast.success(t('added'));
        setDraft('');
        setAdding(false);
      }
    });
  };

  return (
    <Card i={0} className="p-0">
      <div className="flex items-center justify-between gap-4 px-5 pt-4">
        <H id="lecons-titre">{t('lessonsTitle')}</H>
        {!ctl.stale && <Btn onClick={() => setAdding(true)}>{t('newLesson')}</Btn>}
      </div>
      <ErrorLine error={ctl.error} max={max} />
      {ctl.stale && <Reconnect />}
      <div className="px-5 pt-3">
        <Segmented
          id="lesson-repo"
          label={t('repository')}
          value={repo}
          onChange={(v) => {
            setRepo(v);
            setHist(null);
          }}
          options={[
            { v: ALL_REPOS, label: r('allRepos') },
            ...choices.map((v) => ({ v, label: short(v) })),
          ]}
        />
      </div>
      <AnimatePresence initial={false}>
        {adding && !ctl.stale && (
          <motion.div
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: 'auto' }}
            exit={{ opacity: 0, height: 0 }}
            className="overflow-hidden"
          >
            <div className="flex gap-2 px-5 pt-4">
              <input
                // biome-ignore lint/a11y/noAutofocus: le champ s'ouvre sur un clic, le curseur y va
                autoFocus
                aria-label={t('newLesson')}
                value={draft}
                maxLength={max}
                onChange={(e) => setDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') add();
                  if (e.key === 'Escape') setAdding(false);
                }}
                placeholder={r('lessonPlaceholder')}
                className={inputCls}
              />
              <Btn kind="primary" disabled={!draft.trim()} busy={pending} onClick={add}>
                {r('add')}
              </Btn>
              <Btn kind="quiet" className="h-10" onClick={() => setAdding(false)}>
                {t('cancel')}
              </Btn>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
      <AnimatePresence mode="wait" initial={false}>
        <motion.ul
          key={repo}
          aria-labelledby="lecons-titre"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.18 }}
          className="mt-2"
        >
          <AnimatePresence initial={false}>
            {list.map((l) => (
              <LessonLine
                key={l.id}
                lesson={l}
                ctl={ctl}
                max={max}
                history={hist === l.id}
                onHistory={() => setHist(hist === l.id ? null : l.id)}
              />
            ))}
          </AnimatePresence>
          {list.length === 0 && (
            <li className="px-5 py-6 text-center text-[14px] text-muted">{r('noLessonsHere')}</li>
          )}
        </motion.ul>
      </AnimatePresence>
    </Card>
  );
}

// Un réglage du compte, comme l'interrupteur des managers : le réglage `noter` (T65, C16) et celui du rêve (T61). Il
// suit le clic tout de suite, et un refus le remet comme la page le relit. Ni texte poussé ni connexion récente (D37).
function useSetting(
  on: boolean,
  action: (on: boolean) => Promise<{ ok: boolean }>,
  failed: string,
  saved?: string,
) {
  const [shown, setShown] = useOptimistic(on);
  const [, startTransition] = useTransition();
  const toggle = (next: boolean) =>
    startTransition(async () => {
      setShown(next);
      try {
        const { ok } = await action(next);
        if (!ok) toast.error(failed);
        else if (saved) toast.success(saved);
      } catch {
        toast.error(failed);
      }
    });
  return [shown, toggle] as const;
}

const ACTION = {
  ajouter: { title: 'actionAdd', done: 'added' },
  retirer: { title: 'actionRemove', done: 'removed' },
  clore: { title: 'actionClose', done: 'closedDone' },
} as const;

// Une preuve : une session (son outil, sa date, sa branche, la clé réduite, « session externe ») ou une note de l'agent,
// avec le début de son texte. Les 200 caractères sont lus à l'affichage par le serveur, jamais rangés.
function ProofItem({ proof, cle }: { proof: Proposal['preuves'][number]; cle: string | null }) {
  const t = useTranslations('memory');
  const locale = useLocale();
  const parts: ReactNode[] =
    proof.outil === 'mcp_remember'
      ? [t('byAgent'), formatDate(proof.date, locale)]
      : [
          (SOURCE_KIND_LABELS as Record<string, string>)[proof.outil] ?? proof.outil,
          formatDate(proof.date, locale),
          ...(proof.branche ? [t('onBranch', { branche: proof.branche })] : []),
          ...(cle ? [cle] : []),
          ...(proof.externe ? [t('externalSession')] : []),
        ];
  return (
    <li className="flex items-start gap-2 text-[13px] text-muted">
      <span className="mt-[7px] size-1.5 shrink-0 rounded-full bg-f3" />
      <span className="min-w-0 [overflow-wrap:anywhere]">
        {parts.join(' · ')}
        {proof.outil === 'mcp_remember' && proof.extrait && (
          <span className="mt-0.5 block whitespace-pre-wrap text-fg-2">{proof.extrait}</span>
        )}
      </span>
    </li>
  );
}

// Une suggestion du rêve : ce qu'elle ferait, ses preuves à ouvrir, Rejeter et Accepter. Pour un ajout, le texte se
// corrige avant d'accepter (vide pour les notes : il s'écrit d'abord). Retirer et clore sont décidés sans connexion
// récente ; un ajout l'exige.
function ProposalItem({ proposal, ctl, max }: { proposal: Proposal; ctl: Control; max: number }) {
  const t = useTranslations('memory');
  const r = useTranslations('reglages');
  const adds = proposal.action === 'ajouter';
  const kind = ACTION[proposal.action];
  const [text, setText] = useState(proposal.texte);
  const unfinished = adds && unfinishedLesson(text);
  const [editing, setEditing] = useState(adds && (proposal.texte.trim() === '' || unfinished));
  const [proofs, setProofs] = useState(false);
  const [accepting, startAccepting] = useTransition();
  const [rejecting, startRejecting] = useTransition();
  const title = `proposition-${proposal.id}`;
  const field = `proposition-texte-${proposal.id}`;

  const accept = () =>
    startAccepting(async () => {
      const result = await attempt(() =>
        acceptProposalAction({ id: proposal.id, ...(adds ? { texte: text } : {}) }),
      );
      if (ctl.settle(result)) toast.success(t(kind.done));
    });
  const reject = () =>
    startRejecting(async () => {
      const result = await attempt(() => rejectProposalAction(proposal.id));
      if (ctl.settle(result)) toast.success(t('rejectedDone'));
    });

  return (
    <motion.li
      layout
      exit={{ opacity: 0, x: 24, transition: { duration: 0.2 } }}
      className="border-b border-line px-5 py-3.5 last:border-b-0"
    >
      {editing && !ctl.stale ? (
        <div>
          <textarea
            id={field}
            aria-label={t('proposalText')}
            aria-describedby={unfinished ? `${field}-note` : undefined}
            value={text}
            maxLength={max}
            rows={2}
            onChange={(e) => setText(e.target.value)}
            placeholder={t('proposalPlaceholder')}
            className={cn(inputCls, 'h-auto resize-none py-2.5 leading-[1.5]')}
          />
          {unfinished && (
            <p id={`${field}-note`} className="mt-1.5 text-[12px] text-warning">
              {t('proposalUnfinished')}
            </p>
          )}
        </div>
      ) : (
        <div className="text-[14px] leading-[1.5] whitespace-pre-wrap [overflow-wrap:anywhere]">
          {text}
        </div>
      )}
      <div className="mt-2 flex flex-wrap items-center gap-1.5">
        <span id={title} className="mr-auto text-[12px] text-muted">
          {t(kind.title)} ·{' '}
          <span className="font-mono">
            {proposal.projet ? short(proposal.projet) : r('allRepos')}
          </span>
          {proposal.sessionsTouchees !== null && proposal.sessionsPeriode !== null && (
            <> · {t('frequency', { n: proposal.sessionsTouchees, m: proposal.sessionsPeriode })}</>
          )}
        </span>
        <Btn
          kind="quiet"
          aria-expanded={proofs}
          aria-describedby={title}
          onClick={() => setProofs(!proofs)}
        >
          {r('proofs')}
          <motion.svg
            aria-hidden="true"
            animate={{ rotate: proofs ? 180 : 0 }}
            viewBox="0 0 16 16"
            className="size-3"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
          >
            <path d="m4 6 4 4 4-4" />
          </motion.svg>
        </Btn>
        {adds && !editing && !ctl.stale && (
          <Btn kind="quiet" aria-describedby={title} onClick={() => setEditing(true)}>
            {t('edit')}
          </Btn>
        )}
        <Btn kind="quiet" busy={rejecting} aria-describedby={title} onClick={reject}>
          {t('reject')}
        </Btn>
        {!(adds && ctl.stale) && (
          <Btn
            className="h-8"
            busy={accepting}
            disabled={adds && (text.trim() === '' || unfinished)}
            aria-describedby={unfinished ? `${title} ${field}-note` : title}
            onClick={accept}
          >
            {r('accept')}
          </Btn>
        )}
      </div>
      <AnimatePresence initial={false}>
        {proofs && (
          <motion.div
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: 'auto' }}
            exit={{ opacity: 0, height: 0 }}
            className="overflow-hidden"
          >
            <ul
              aria-label={t('evidenceList')}
              className="mt-2 space-y-1.5 rounded-xl bg-selected p-3"
            >
              {proposal.preuves.map((proof) => (
                <ProofItem key={proof.id} proof={proof} cle={proposal.cle} />
              ))}
            </ul>
          </motion.div>
        )}
      </AnimatePresence>
    </motion.li>
  );
}

// Les suggestions du rêve (T61 ; D39) et son interrupteur : coupé, rien de nouveau n'est écrit, mais les suggestions
// ouvertes restent et se décident encore.
function ProposalsCard({
  proposals,
  on,
  max,
  ctl,
}: {
  proposals: Proposal[];
  on: boolean;
  max: number;
  ctl: Control;
}) {
  const t = useTranslations('memory');
  const r = useTranslations('reglages');
  const [shown, toggle] = useSetting(on, setDreamOnAction, t('dreamToggleFailed'), r('saved'));
  return (
    <Card i={2} className="p-0">
      <div className="flex items-center justify-between gap-4 px-5 pt-4">
        <H>{t('dreamTitle')}</H>
        <BigSwitch
          checked={shown}
          onCheckedChange={toggle}
          aria-label={t('dreamToggle')}
          aria-describedby="dream-hint"
        />
      </div>
      <p id="dream-hint" className="sr-only">
        {nb(t('dreamToggleHint'))}
      </p>
      <ErrorLine error={ctl.error} max={max} />
      {ctl.stale && proposals.some((p) => p.action === 'ajouter') && (
        <Reconnect message="reconnectProposals" />
      )}
      <ul aria-label={t('proposalsList')} className="mt-2">
        <AnimatePresence initial={false}>
          {proposals.map((p) => (
            <ProposalItem key={p.id} proposal={p} ctl={ctl} max={max} />
          ))}
        </AnimatePresence>
        {proposals.length === 0 && (
          <li className="px-5 py-6 text-center text-[14px] text-muted">
            {shown ? r('nothingToReview') : t('noProposalsOff')}
          </li>
        )}
      </ul>
    </Card>
  );
}

function ThreadsCard({
  threads,
  max,
  ctl,
}: {
  threads: MemoryThread[];
  max: number;
  ctl: Control;
}) {
  const t = useTranslations('memory');
  const r = useTranslations('reglages');
  const locale = useLocale();
  const [open, setOpen] = useState<string | null>(null);
  return (
    <Card i={1} className="p-0">
      <div className="px-5 pt-4">
        <H id="fils-titre">{t('threadsTitle')}</H>
      </div>
      <ErrorLine error={ctl.error} max={max} />
      {/* « Remettre » est le seul geste de cette carte : sans lui, rien à dire */}
      {ctl.stale && hasOlderVersion(threads) && <Reconnect message="reconnectThreads" />}
      <ul aria-labelledby="fils-titre" className="mt-1">
        {threads.map((th) => {
          const last = th.versions.at(-1)?.creeLe;
          return (
            <li key={th.id} className="border-b border-line px-5 py-3 last:border-b-0">
              <div className="flex items-center gap-3">
                <div className="min-w-0 flex-1">
                  <div id={`titre-${th.id}`} className="truncate text-[14px] font-medium">
                    {th.titre}
                  </div>
                  <div className="mt-1 flex flex-wrap items-center gap-2 text-[12px] text-muted">
                    {th.projet && (
                      <span className="rounded-md bg-selected px-1.5 py-0.5 font-mono text-muted">
                        {repoLabel(th.projet)}
                      </span>
                    )}
                    {th.absorbe && (
                      <span className="rounded-md bg-selected px-1.5 py-0.5">{t('merged')}</span>
                    )}
                    {th.clos && (
                      <span className="rounded-md bg-selected px-1.5 py-0.5">
                        {t('closedMark')}
                      </span>
                    )}
                    {last && formatDate(last, locale)}
                  </div>
                </div>
                <Btn
                  kind="quiet"
                  aria-expanded={open === th.id}
                  aria-describedby={`titre-${th.id}`}
                  onClick={() => setOpen(open === th.id ? null : th.id)}
                >
                  {t('history')}
                </Btn>
              </div>
              <AnimatePresence initial={false}>
                {open === th.id && (
                  <Versions
                    cible="fil"
                    id={th.id}
                    versions={th.versions}
                    latest={th.n}
                    ctl={ctl}
                    timeline
                  />
                )}
              </AnimatePresence>
            </li>
          );
        })}
        {threads.length === 0 && (
          <li className="px-5 py-6 text-center text-[14px] text-muted">{r('noThreads')}</li>
        )}
      </ul>
    </Card>
  );
}

// Les notes de l'agent (D38) et l'interrupteur `noter` : le texte de chaque note, qui l'a écrite et quand. Aucune
// écriture depuis le site, hors « Remettre » une version.
function NotesCard({
  notes,
  open: on,
  max,
  ctl,
}: {
  notes: MemoryNote[];
  open: boolean;
  max: number;
  ctl: Control;
}) {
  const t = useTranslations('memory');
  const r = useTranslations('reglages');
  const locale = useLocale();
  const [shown, toggle] = useSetting(on, setNotesOpenAction, t('notesToggleFailed'), r('saved'));
  const [hist, setHist] = useState<string | null>(null);
  return (
    <Card i={3} className="p-0">
      <div className="px-5 pt-4">
        <H
          right={
            <BigSwitch
              checked={shown}
              onCheckedChange={toggle}
              aria-label={t('notesToggle')}
              aria-describedby="notes-remember"
            />
          }
        >
          {t('notesTitle')}
        </H>
        <div id="notes-remember" className="text-[13px] text-muted">
          {r('notesSub')}
        </div>
      </div>
      <ErrorLine error={ctl.error} max={max} />
      {ctl.stale && hasOlderVersion(notes) && <Reconnect message="reconnectThreads" />}
      <ul
        aria-label={t('notesTitle')}
        className={cn('mt-2 transition-opacity duration-300', !shown && 'opacity-40')}
      >
        {notes.map((n) => (
          <li key={n.id} className="border-b border-line px-5 py-3 last:border-b-0">
            <div className="flex items-start gap-3">
              <div
                id={`note-${n.id}`}
                className="min-w-0 flex-1 text-[14px] leading-[1.5] whitespace-pre-wrap [overflow-wrap:anywhere]"
              >
                {n.titre}
              </div>
              <div className="shrink-0 pt-0.5 text-right text-[12px] leading-[1.4] text-muted">
                {n.outil ?? (n.projet ? short(n.projet) : '')}
                <br />
                {formatDate(n.creeLe, locale)}
              </div>
            </div>
            {n.versions.length > 1 && (
              <Btn
                kind="quiet"
                className="mt-1 -ml-2.5"
                aria-expanded={hist === n.id}
                aria-describedby={`note-${n.id}`}
                onClick={() => setHist(hist === n.id ? null : n.id)}
              >
                {t('history')}
              </Btn>
            )}
            <AnimatePresence initial={false}>
              {hist === n.id && (
                <Versions
                  cible="note"
                  id={n.id}
                  versions={n.versions}
                  latest={n.n}
                  ctl={ctl}
                  skipLatest
                />
              )}
            </AnimatePresence>
          </li>
        ))}
        {notes.length === 0 && (
          <li className="px-5 py-6 text-center text-[14px] text-muted">{r('noNotes')}</li>
        )}
      </ul>
    </Card>
  );
}

export type MemoryData = {
  threads: MemoryThread[];
  lessons: MemoryLesson[];
  notes: MemoryNote[];
  repos: string[];
  notesOpen: boolean; // le réglage `noter` du compte est nul : `remember` écrit (T65)
  proposals: Proposal[];
  dreamOn: boolean; // "reveCoupeLe" est nul : le rêve cherche des suggestions chaque nuit (T61)
};

/** L'onglet Mémoire : `data` est null quand la page n'a pas pu lire (une erreur, pas une liste vide). */
export function MemorySection({
  recent,
  max,
  data,
}: {
  recent: boolean;
  max: number;
  data: MemoryData | null;
}) {
  const t = useTranslations('memory');
  const [expired, setExpired] = useState(false);
  const stale = !recent || expired;
  const lessons = useControl(stale, () => setExpired(true));
  const threads = useControl(stale, () => setExpired(true));
  const notes = useControl(stale, () => setExpired(true));
  const proposals = useControl(stale, () => setExpired(true));
  if (!data) {
    return (
      <p role="alert" className="text-[14px] text-destructive">
        {nb(t('loadFailed'))}
      </p>
    );
  }
  return (
    <div className="grid grid-cols-2 items-start gap-4 max-lg:grid-cols-1">
      <div className="space-y-4">
        <LessonsCard lessons={data.lessons} repos={data.repos} max={max} ctl={lessons} />
        <ProposalsCard proposals={data.proposals} on={data.dreamOn} max={max} ctl={proposals} />
      </div>
      <div className="space-y-4">
        <ThreadsCard threads={data.threads} max={max} ctl={threads} />
        <NotesCard notes={data.notes} open={data.notesOpen} max={max} ctl={notes} />
      </div>
    </div>
  );
}
