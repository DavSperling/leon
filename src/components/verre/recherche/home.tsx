'use client';

import { X } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { useRouter } from 'next/navigation';
import { useLocale, useTranslations } from 'next-intl';
import {
  startTransition,
  useActionState,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import {
  dismissBriefingLinesAction,
  refreshBriefingAction,
  restoreBriefingLinesAction,
} from '@/app/(app)/actions';
import { type NewDiscussionState, newDiscussionAction } from '@/app/(app)/discussions/actions';
import { Button, CitationChip, IconButton, ToolLogo, toast, toneOf } from '@/components/verre';
import { HOME_TITLE_ID } from '@/components/verre/discussions/about-suggestion-card';
import { type PanelSource, useSourcePanel } from '@/components/verre/discussions/preview';
import { TextEffect } from '@/components/verre/motion';
import { Logo } from '@/components/verre/shell/brand';
import type { BriefingLine, BriefingSection } from '@/lib/briefing-view';
import { type DayPart, dayLabel, dayPart } from '@/lib/day-part';
import { DISCUSSION_MESSAGE_MAX_CHARS, type SourceVisibility } from '@/lib/discussion-events';
import { QUERY_MAX_CHARS } from '@/lib/search-limits';
import { cn, nb, useMinWidth } from '@/lib/verre';
import { Btn, rise, Sheet, Spinner } from './look';
import { useSpan } from './widgets';

// L'Accueil (la maquette du 02/12) : le bonjour et sa date, le champ où l'on demande et ses questions à essayer, puis
// le widget du point du matin. page.tsx pose la grille (widgets.tsx) et les autres widgets.

const noSubscription = () => () => {};

/** Une source du point, à son numéro : de quoi ouvrir son original (son premier passage) dans le panneau. */
export type BriefingSourceView = {
  n: number;
  passageId: string | null;
  title: string | null;
  url: string | null;
  kind: string;
  visibility: SourceVisibility;
};

/**
 * Une ligne du point : sa phrase, puis ses numéros. Toute la ligne ouvre sa première source dans le panneau ; les
 * autres numéros restent des boutons. Pointée, le surligneur de cette source passe sous la phrase (.hl-pass, kit.css).
 * Les sources ne sont listées nulle part : l'infobulle de la ligne nomme la sienne.
 */
function Line({
  line,
  sources,
  open,
  className,
}: {
  line: BriefingLine;
  sources: Map<number, BriefingSourceView>;
  open: (source: PanelSource) => void;
  className?: string;
}) {
  const tv = useTranslations('discussionView');
  // une source sans passage à ouvrir garde son numéro, sans bouton
  const opens = line.refs.flatMap((n) => {
    const source = sources.get(n);
    return source?.passageId ? [{ ...source, passageId: source.passageId }] : [];
  });
  const first = opens[0];
  const label = (source: BriefingSourceView) =>
    nb(tv('sourceLabel', { number: source.n, title: source.title?.trim() || tv('untitled') }));
  // seuls les mots que la ligne a pris à la source sont marqués dans l'original
  const show = (source: PanelSource) => open({ ...source, used: [line.text] });
  // le dernier mot reste avec ses numéros : un numéro ne passe jamais seul à la ligne
  const cut = line.text.lastIndexOf(' ') + 1;
  // une ligne qui n'ouvre rien reste de l'encre : pas de trait à tracer
  const stroke = (edge: string) => first && cn('hl', edge);
  return (
    <div
      className={cn(
        'relative -mx-1 rounded-xl px-1 py-2 text-lead leading-[1.5]',
        first && `hl-pass hl-${toneOf(first.n)}`,
        className,
      )}
    >
      {first && (
        <button
          type="button"
          aria-label={label(first)}
          title={label(first)}
          onClick={() => show(first)}
          className="absolute inset-0 rounded-xl"
        />
      )}
      <p className="text-pretty">
        <span className={stroke('hl--a')}>{line.text.slice(0, cut)}</span>
        <span className="whitespace-nowrap">
          <span className={stroke('hl--b')}>{line.text.slice(cut)}</span>
          {line.refs.map((n) => {
            const source = opens.find((one) => one.n === n);
            return source && source !== first ? (
              <CitationChip
                key={n}
                n={n}
                label={label(source)}
                className="z-[1]"
                onClick={() => show(source)}
              />
            ) : (
              // le numéro de la source que la ligne ouvre : le bouton de la ligne le nomme, le clic le traverse
              <span
                key={n}
                aria-hidden={source ? true : undefined}
                className={cn('cite pointer-events-none', `c${toneOf(n)}`)}
              >
                {n}
              </span>
            );
          })}
        </span>
      </p>
    </div>
  );
}

const byNumber = (sources: BriefingSourceView[]) =>
  new Map(sources.map((source) => [source.n, source]));

/**
 * « Bonjour, Claire. » à l'heure de la personne : le serveur ne la connaît pas, le navigateur corrige au montage. Avec
 * `today` (l'Accueil), la date du jour au-dessus, et le bonjour en grand qui arrive mot à mot (la maquette).
 */
export function Greeting({
  name,
  serverPart,
  today,
  centered = false,
  brand = false,
  titleId = HOME_TITLE_ID,
}: {
  name: string | null;
  serverPart: DayPart;
  /** La date du jour, écrite par le serveur (« mercredi 2 décembre ») ; le navigateur la récrit à son heure. */
  today?: string;
  centered?: boolean;
  brand?: boolean;
  titleId?: string;
}) {
  const t = useTranslations('welcome');
  const locale = useLocale();
  const part = useSyncExternalStore(
    noSubscription,
    () => dayPart(new Date().getHours()),
    () => serverPart,
  );
  const date = useSyncExternalStore(
    noSubscription,
    () => dayLabel(new Date(), locale),
    () => today ?? '',
  );
  const hello = name ? t(`greeting.${part}`, { name }) : t(`greetingAnon.${part}`);
  if (today !== undefined)
    return (
      <header>
        <motion.p
          {...rise(0)}
          className="text-label font-medium text-muted first-letter:uppercase"
          suppressHydrationWarning
        >
          {date}
        </motion.p>
        <h1 id={titleId} tabIndex={-1} className="mt-1.5 outline-none">
          <TextEffect
            // le bonjour change d'heure au montage : il rejoue alors son entrée
            key={hello}
            as="span"
            per="word"
            preset="fade-in-blur"
            delay={0.05}
            className="block text-[40px] leading-none font-semibold tracking-[-0.035em] text-balance text-fg max-sm:text-[30px]"
          >
            {hello}
          </TextEffect>
        </h1>
      </header>
    );
  return (
    <header className={centered ? 'text-center' : undefined}>
      <h1
        id={titleId}
        tabIndex={-1}
        className={cn(
          'text-h1 font-semibold tracking-[-0.022em] text-balance text-fg outline-none max-sm:text-[26px]',
          centered && 'flex items-center justify-center gap-3',
        )}
      >
        {brand && <Logo className="size-8 max-sm:size-6" />}
        {hello}
      </h1>
    </header>
  );
}

/**
 * Le champ où l'on demande, dans la page (la maquette : la marque de Leon, la question, ↵). ⌘K met le curseur ici
 * (app-shell.tsx). La question ouvre une discussion, où Leon répond tout de suite ; sans modèle branché, c'est une
 * recherche (`/?q=`), qui marche sans lui. ↵ est aussi un bouton, pour qui n'a pas de clavier.
 */
export function HomeAsk({ canAsk }: { canAsk: boolean }) {
  const t = useTranslations('welcome');
  const shell = useTranslations('shell');
  const d = useTranslations('discussions');
  const s = useTranslations('search');
  const [state, action, pending] = useActionState<NewDiscussionState, FormData>(
    newDiscussionAction,
    { error: null },
  );
  const form = useRef<HTMLFormElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const roomy = useMinWidth(form, 480); // champ étroit : un indicatif court, jamais coupé au milieu d'un mot
  const label = canAsk ? t('ask') : s('searchEverything');

  // Sur un ordinateur, le curseur est déjà dans le champ ; au doigt, le clavier ne s'ouvre pas tout seul.
  useEffect(() => {
    if (window.matchMedia('(min-width: 861px) and (hover: hover)').matches)
      input.current?.focus({ preventScroll: true });
  }, []);

  return (
    <search aria-label={label} className="mt-7 block max-w-[760px]">
      <motion.form
        {...rise(1)}
        ref={form}
        action={canAsk ? action : '/'}
        // rien d'écrit : ↵ mène au champ, sans message du navigateur
        onSubmit={(event) => {
          if (input.current?.value.trim() !== '') return;
          event.preventDefault();
          input.current?.focus();
        }}
        // un clic sur la feuille, à côté des mots, met le curseur dans le champ
        onMouseDown={(event) => {
          if ((event.target as HTMLElement).closest('input, button')) return;
          event.preventDefault();
          input.current?.focus();
        }}
        className="group relative flex h-14 w-full cursor-text items-center gap-3 rounded-2xl border border-line bg-sheet px-5 shadow-[0_8px_24px_-16px_rgba(15,15,13,0.25)] transition-[border-color,box-shadow] hover:border-line-strong has-[input:focus-visible]:border-fg"
      >
        <Logo className="size-5" />
        <label htmlFor="demander-accueil" className="sr-only">
          {label}
        </label>
        <input
          ref={input}
          id="demander-accueil"
          // le champ de l'écran : ⌘K y vient (app-shell.tsx)
          data-ask=""
          name={canAsk ? 'question' : 'q'}
          type="text"
          maxLength={canAsk ? DISCUSSION_MESSAGE_MAX_CHARS : QUERY_MAX_CHARS}
          placeholder={roomy ? label : canAsk ? shell('askOrSearch') : s('placeholder')}
          autoComplete="off"
          spellCheck={false}
          enterKeyHint="search"
          // et non disabled : le focus reste dans le champ pendant l'envoi
          readOnly={pending}
          aria-busy={pending || undefined}
          aria-invalid={state.error ? true : undefined}
          aria-describedby={state.error ? 'demander-accueil-note' : undefined}
          aria-keyshortcuts="Meta+K Control+K"
          className="h-full min-w-0 flex-1 bg-transparent text-[16px] text-ellipsis text-fg outline-none placeholder:text-muted focus-visible:outline-none"
        />
        <button
          type="submit"
          aria-label={canAsk ? d('ask') : s('submit')}
          aria-busy={pending || undefined}
          className="flex h-6 min-w-6 shrink-0 items-center justify-center rounded-md border border-line bg-glass-3 px-1.5 text-label text-muted transition-colors hover:border-line-strong hover:text-fg max-shell:size-11"
        >
          {pending ? <Spinner className="size-3" /> : <span aria-hidden="true">↵</span>}
        </button>
      </motion.form>
      {state.error && (
        <p id="demander-accueil-note" role="alert" className="mt-2 ml-5 text-ui text-destructive">
          {nb(state.error)}
        </p>
      )}
    </search>
  );
}

/**
 * « Essayez de demander », en puces sous le champ de l'Accueil (la maquette). Un clic ouvre la discussion et Leon y
 * répond tout de suite. Toutes se figent pendant l'envoi : un double clic ne crée pas deux discussions.
 */
export function AskChips({ questions }: { questions: string[] }) {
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
  if (questions.length === 0) return null;
  return (
    <motion.div {...rise(2)} aria-busy={pending || undefined} className="mt-3">
      <ul aria-label={t('examplesLabel')} className="flex flex-wrap gap-2">
        {questions.map((question) => (
          <li key={question}>
            <button
              type="button"
              onClick={() => ask(question)}
              disabled={pending}
              className="rounded-full border border-line bg-glass-3 px-3.5 py-1.5 text-label text-muted transition-colors hover:border-line-strong hover:text-fg disabled:opacity-60 max-shell:min-h-11"
            >
              {nb(question)}
            </button>
          </li>
        ))}
      </ul>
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
    </motion.div>
  );
}

// Les titres que le point écrit en anglais (BRIEFING_SECTIONS), dans la langue de l'écran ; un autre reste tel quel.
const SECTION_KEYS: Record<string, 'did' | 'changed' | 'open'> = {
  'What you did': 'did',
  'What changed': 'changed',
  'What is still open': 'open',
};
// Le point de couleur de chaque partie (la maquette).
const SECTION_DOTS = { did: 'bg-f2', changed: 'bg-f3', open: 'bg-f1' } as const;
// Le trait de feutre sous « encore ouvert », sur la carte : la moitié basse des mots (la maquette).
const FELT =
  'bg-[linear-gradient(transparent_55%,var(--mark-bg)_55%,var(--mark-bg)_92%,transparent_92%)] px-[0.1em] [box-decoration-break:clone]';

// Le temps d'« Annuler » après « C'est réglé » ou « Supprimer », avant que la ligne ou le point ne parte de la page.
const UNDO_MS = 6000;

/**
 * Le point du matin d'un dossier, dans son panneau : ses trois parties l'une sous l'autre, chacune sous son titre et son
 * point de couleur ; chaque ligne finit par ses numéros et ouvre sa source. Une croix au bout de chaque ligne (au
 * pointeur, toujours visible au doigt) la retire : « c'est réglé ». La base le garde tout de suite (0074) ; la ligne
 * laisse sur place « Ligne retirée · Annuler » quelques secondes, puis s'en va. Au pied, « Refaire ce point » (quand un
 * modèle est branché) le refait tout de suite, la page le relit ensuite ; « Supprimer le point » (`onDelete`) reçoit
 * toutes ses lignes encore là.
 */
export function BriefingSheet({
  project,
  sections,
  sources,
  canRedo = false,
  onDelete,
}: {
  project: string;
  sections: BriefingSection[];
  sources: BriefingSourceView[];
  /** Un modèle est branché : « Refaire ce point » est proposé. */
  canRedo?: boolean;
  onDelete?: (texts: string[]) => void;
}) {
  const t = useTranslations('welcome');
  const router = useRouter();
  const panel = useSourcePanel();
  const byN = byNumber(sources);
  // les lignes retirées sur cette page, par leur texte : « undo » le temps d'annuler, puis « gone »
  const [removed, setRemoved] = useState<ReadonlyMap<string, 'undo' | 'gone'>>(new Map());
  const timers = useRef(new Map<string, ReturnType<typeof setTimeout>>());
  const [redoing, setRedoing] = useState(false);
  useEffect(() => {
    const pending = timers.current;
    return () => {
      for (const timer of pending.values()) clearTimeout(timer);
    };
  }, []);

  const mark = (text: string, state: 'undo' | 'gone' | null) =>
    setRemoved((current) => {
      const next = new Map(current);
      if (state) next.set(text, state);
      else next.delete(text);
      return next;
    });
  const leave = (text: string) => {
    timers.current.delete(text);
    mark(text, 'gone');
    // le point entier vidé suit : le serveur relit le point sans cette ligne
    router.refresh();
  };
  const dismiss = async (text: string) => {
    mark(text, 'undo');
    if (!(await dismissBriefingLinesAction(project, [text]))) {
      mark(text, null);
      toast.error(t('briefing.dismissFailed'));
      return;
    }
    timers.current.set(
      text,
      setTimeout(() => leave(text), UNDO_MS),
    );
  };
  const undo = async (text: string) => {
    clearTimeout(timers.current.get(text));
    timers.current.delete(text);
    mark(text, null);
    if (!(await restoreBriefingLinesAction(project, [text]))) {
      mark(text, 'gone');
      toast.error(t('briefing.undoFailed'));
    }
  };

  // le point refait a une autre heure : la page le relit, et cette carte est remplacée (sa clé, page.tsx)
  const redo = async () => {
    setRedoing(true);
    const result = await refreshBriefingAction(project);
    setRedoing(false);
    if (result === 'fait' || result === 'rien') router.refresh();
    if (result === 'rien') toast(t('briefing.redoNothing'));
    else if (result === 'plafond') toast(t('briefing.redoCapped'));
    else if (result === 'erreur') toast.error(t('briefing.redoFailed'));
  };

  return (
    <div>
      <div className="space-y-6">
        {sections.map((section) => {
          const key = SECTION_KEYS[section.title];
          const lines = section.lines.filter((line) => removed.get(line.text) !== 'gone');
          if (lines.length === 0) return null;
          return (
            <section key={section.title}>
              <h3 className="mb-2 flex items-center gap-2 text-label font-semibold text-fg">
                <span
                  aria-hidden="true"
                  className={cn(
                    'size-1.5 rounded-full',
                    key ? SECTION_DOTS[key] : 'bg-line-strong',
                  )}
                />
                {key ? t(`briefing.${key}`) : section.title}
              </h3>
              <ul>
                {lines.map((line, index) =>
                  removed.get(line.text) === 'undo' ? (
                    <li
                      // biome-ignore lint/suspicious/noArrayIndexKey: lignes fixes, jamais réordonnées ; deux lignes identiques ne se confondent pas
                      key={`${index}-${line.text}`}
                      data-undo=""
                      className="flex min-h-[38px] items-center gap-2 py-1 text-ui text-muted"
                    >
                      <span role="status">{t('briefing.dismissed')}</span>
                      <Button
                        size="xs"
                        variant="quiet"
                        // « Annuler » prend la place de la croix : le focus du clavier y passe
                        autoFocus
                        onClick={() => undo(line.text)}
                      >
                        {t('briefing.undo')}
                      </Button>
                    </li>
                  ) : (
                    <li
                      // biome-ignore lint/suspicious/noArrayIndexKey: lignes fixes, jamais réordonnées ; deux lignes identiques ne se confondent pas
                      key={`${index}-${line.text}`}
                      className="group/line relative"
                    >
                      <Line line={line} sources={byN} open={panel.open} className="pr-10" />
                      <IconButton
                        icon={X}
                        label={t('briefing.dismiss')}
                        onClick={() => dismiss(line.text)}
                        // au pointeur : visible quand on pointe la ligne ou qu'on y arrive au clavier ; au doigt : toujours
                        className="absolute top-1.5 right-0 z-[2] rounded-full opacity-0 transition-opacity group-hover/line:opacity-100 focus-visible:opacity-100 [@media(hover:none)]:opacity-100"
                      />
                    </li>
                  ),
                )}
              </ul>
            </section>
          );
        })}
      </div>
      <div className="mt-8 flex flex-wrap gap-2 border-t border-line pt-5">
        {canRedo && (
          <Btn loading={redoing} onClick={redo}>
            {redoing ? t('briefing.redoing') : t('briefing.redo')}
          </Btn>
        )}
        <span className="flex-1" />
        {onDelete && (
          <Btn
            tone="danger"
            onClick={() =>
              onDelete(
                sections.flatMap((section) =>
                  section.lines
                    .map((line) => line.text)
                    .filter((text) => removed.get(text) !== 'gone'),
                ),
              )
            }
          >
            {t('briefing.delete')}
          </Btn>
        )}
      </div>
      {panel.panel}
    </div>
  );
}

/** Un point du matin, tel que l'Accueil le montre : un dossier, son heure, ses parties et ses sources. */
export type PointView = {
  project: string;
  label: string | null;
  preparedAt: Date;
  sections: BriefingSection[];
  sources: BriefingSourceView[];
};

const firstLine = (sections: BriefingSection[], key: 'changed' | 'open') =>
  sections.find((section) => SECTION_KEYS[section.title] === key)?.lines[0]?.text;

/**
 * Un dossier du point, en carte (la maquette) : son nom et les outils d'où viennent ses sources, ce qui a changé, et ce
 * qui reste ouvert, souligné au feutre. Un clic ouvre son panneau (BriefingSheet). « Supprimer le point » retire toutes
 * ses lignes d'un coup : la carte laisse « Point supprimé · Annuler » quelques secondes, puis la page le relit ; le point
 * s'en va jusqu'à ce qu'il y ait du neuf sur son dossier, et le recalcul ne redit pas ce qui a été supprimé.
 */
function PointCard({ point, canRedo }: { point: PointView; canRedo: boolean }) {
  const t = useTranslations('welcome');
  const locale = useLocale();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  // « Supprimer » : les lignes retirées d'un coup, le temps d'annuler (null : le point est là)
  const [deleted, setDeleted] = useState<string[] | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  const name = point.label ?? t('briefing.folder');
  const kinds = [...new Set(point.sources.map((source) => source.kind))].slice(0, 3);
  const changed =
    firstLine(point.sections, 'changed') ?? point.sections.find((s) => s.lines[0])?.lines[0]?.text;
  const still = firstLine(point.sections, 'open');

  const deletePoint = async (texts: string[]) => {
    if (texts.length === 0) return;
    setOpen(false);
    setDeleted(texts);
    if (!(await dismissBriefingLinesAction(point.project, texts))) {
      setDeleted(null);
      toast.error(t('briefing.deleteFailed'));
      return;
    }
    timer.current = setTimeout(() => {
      if (document.activeElement?.closest('[data-undo]'))
        document.getElementById(HOME_TITLE_ID)?.focus();
      // le serveur relit les points : celui-ci n'a plus de ligne, il n'est plus montré
      router.refresh();
    }, UNDO_MS);
  };
  const undoDelete = async (texts: string[]) => {
    clearTimeout(timer.current);
    setDeleted(null);
    if (!(await restoreBriefingLinesAction(point.project, texts))) {
      toast.error(t('briefing.undoFailed'));
      router.refresh();
    }
  };

  return (
    <>
      {deleted ? (
        <div
          data-undo=""
          className="flex min-h-[120px] items-center justify-center gap-2 rounded-xl border border-dashed border-line text-ui text-muted"
        >
          <span role="status">{t('briefing.deleted')}</span>
          <Button size="xs" variant="quiet" autoFocus onClick={() => undoDelete(deleted)}>
            {t('briefing.undo')}
          </Button>
        </div>
      ) : (
        <motion.button
          layout
          type="button"
          aria-haspopup="dialog"
          exit={{ opacity: 0, scale: 0.95, filter: 'blur(4px)', transition: { duration: 0.25 } }}
          onClick={() => setOpen(true)}
          className="group flex flex-col rounded-xl border border-line bg-desk/40 p-4 text-left transition-[border-color,box-shadow,background-color] hover:border-line-strong hover:bg-sheet hover:shadow-[0_14px_34px_-20px_rgba(15,15,13,0.3)]"
        >
          <span className="flex w-full items-center gap-2">
            <span title={name} className="flex-1 truncate text-lead font-semibold text-fg">
              {name}
            </span>
            <span aria-hidden="true" className="flex -space-x-1.5">
              {kinds.map((kind) => (
                <span
                  key={kind}
                  className="flex size-5 items-center justify-center rounded-full border border-line bg-sheet"
                >
                  <ToolLogo kind={kind} size={12} />
                </span>
              ))}
            </span>
          </span>
          {changed && (
            <span className="mt-2 line-clamp-2 text-ui leading-[1.45] text-fg">{changed}</span>
          )}
          {still && (
            <span className="mt-auto pt-2.5 text-label font-medium text-fg">
              <span className={FELT}>{still}</span>
            </span>
          )}
        </motion.button>
      )}
      <Sheet
        open={open}
        onOpenChange={setOpen}
        width={520}
        big
        title={name}
        sub={
          <span className="truncate">
            {t('briefing.title')} ·{' '}
            <time dateTime={point.preparedAt.toISOString()}>
              {formatTime(point.preparedAt, locale)}
            </time>
          </span>
        }
      >
        <BriefingSheet
          // un autre point (refait) : les lignes retirées sur la page repartent de zéro
          key={point.preparedAt.toISOString()}
          project={point.project}
          sections={point.sections}
          sources={point.sources}
          canRedo={canRedo}
          onDelete={deletePoint}
        />
      </Sheet>
    </>
  );
}

// « 2 déc., 07:00 », à l'heure de Paris comme le reste de l'Accueil.
const formatTime = (date: Date, locale: string) =>
  new Intl.DateTimeFormat(locale === 'en' ? 'en-US' : 'fr-FR', {
    timeZone: 'Europe/Paris',
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  }).format(date);

/** Le widget « Point du matin » : un dossier par carte, sur deux colonnes (quatre en large, une en petit). */
export function PointWidget({ points, canRedo }: { points: PointView[]; canRedo: boolean }) {
  const t = useTranslations('welcome');
  const span = useSpan();
  if (points.length === 0)
    return (
      <p className="rounded-xl border border-dashed border-line px-4 py-6 text-center text-ui text-muted">
        {t('briefing.empty')}
      </p>
    );
  return (
    <div
      className={cn(
        'grid gap-3 max-sm:grid-cols-1',
        span === 1 ? 'grid-cols-1' : span === 2 ? 'grid-cols-2' : 'grid-cols-4',
      )}
    >
      <AnimatePresence mode="popLayout">
        {points.map((point) => (
          <PointCard
            // un autre point (refait, autre projet) : sa carte repart de zéro
            key={`${point.project}\u0000${point.preparedAt.toISOString()}`}
            point={point}
            canRedo={canRedo}
          />
        ))}
      </AnimatePresence>
    </div>
  );
}
