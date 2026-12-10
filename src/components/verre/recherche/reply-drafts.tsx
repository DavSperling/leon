'use client';

import { Check, ChevronLeft, ChevronRight, Undo2 } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { useRouter } from 'next/navigation';
import { useLocale, useTranslations } from 'next-intl';
import {
  type Dispatch,
  type ReactNode,
  type TransitionStartFunction,
  useEffect,
  useEffectEvent,
  useId,
  useReducer,
  useState,
  useTransition,
} from 'react';
import {
  answerPreferenceAction,
  answerQuestionsAction,
  answerRelanceAction,
  discardBrouillonAction,
  prepareReplyAction,
  sendBrouillonAction,
  trashMailAction,
} from '@/app/(app)/settings/actions';
import type { SourceKind } from '@/capture/turn';
import { Avatar, CopyButton, Notice, ToolLogo, toast } from '@/components/verre';
import { BorderBeam, TextShimmer } from '@/components/verre/motion';
import {
  answersOf,
  type Flow,
  type FlowAction,
  flowReducer,
  OTHER,
  startFlow,
} from '@/lib/draft-questions';
import { SOURCE_KIND_LABELS } from '@/lib/labels';
import {
  type Asking,
  askingFor,
  CLOSED,
  canTrash,
  confirmsDiscard,
  isRelance,
  type PanelMail,
  panelMails,
  panelReducer,
  quietMails,
  rememberSkip,
  SKIP_TRASH,
  type Sorte,
  sendLater,
  shownIndex,
  skipsConfirm,
  UNDO_MS,
} from '@/lib/reply-drafts';
import { formatDate } from '@/lib/verre';
import { cn } from '@/lib/verre/cn';
import { useInstant } from '@/lib/verre/instant';
import { nb } from '@/lib/verre/nb';
import type {
  HomeBrouillon,
  HomeDemande,
  HomePreference,
  HomeRelance,
  HomeSansReponse,
} from '@/server/portrait/screen';
import { Btn, Choice, EASE, FIELD, LeonMark, LeonSays, Sheet } from './look';
import { useSpan } from './widgets';

// Ce qui vient d'un mail (son nom, son objet, son texte, un brouillon, une question de Leon dans la langue du mail)
// prend son sens de lecture d'après ses lettres, l'hébreu de droite à gauche : `dir="auto"`, ou <bdi> pour un nom posé
// dans une ligne. PARAGRAPHS : un texte de plusieurs paragraphes, chacun dans le sien.
const PARAGRAPHS = '[unicode-bidi:plaintext]';

// Ce qu'attend un mail, en pastille de couleur (la maquette) ; le texte reste lisible dans les deux thèmes.
const PILL: Record<Sorte, string> = {
  questions: 'bg-f1/15 text-[#b0336f] dark:text-f1',
  relance: 'bg-f4/20 text-[#8a5200] dark:text-f4',
  preference: 'bg-f3/15 text-[#1f62a8] dark:text-f3',
  pret: 'bg-f2/20 text-[#1c7147] dark:text-f2',
  ecrit: 'bg-desk text-muted',
  sansReponse: 'bg-desk text-muted',
};
const DOT: Record<Sorte, string> = {
  questions: 'bg-f1',
  relance: 'bg-f4',
  preference: 'bg-f4',
  pret: 'bg-f2',
  ecrit: 'bg-line-strong',
  sansReponse: 'bg-line-strong',
};

// L'outil d'un fil, en mots : « Gmail », « Outlook ».
const toolOf = (kind: string) => SOURCE_KIND_LABELS[kind as SourceKind] ?? kind;

/** Le rond d'un mail : le correspondant, ou la marque de Leon pour une préférence d'écriture (Leon la propose). */
function MailPicture({ mail, size }: { mail: PanelMail; size: 36 | 44 }) {
  const t = useTranslations('draftQuestions');
  if (mail.sorte === 'preference')
    return (
      <LeonMark
        className={cn('rounded-full', size === 44 ? 'size-11' : 'size-9')}
        logo={size === 44 ? 'size-5' : 'size-4'}
      />
    );
  return <Avatar name={mail.mail.from ?? t('someone')} size={size} />;
}

function Pill({ sorte, className }: { sorte: Sorte; className?: string }) {
  const t = useTranslations('draftQuestions');
  return (
    <span
      className={cn(
        'shrink-0 rounded-full px-2.5 py-1 text-[12px] leading-none font-medium',
        PILL[sorte],
        className,
      )}
    >
      {t(`kind.${sorte}`)}
    </span>
  );
}

/**
 * Les questions d'une demande, une par une, comme dans la maquette : « Question 1 sur 3 » et sa barre, la question dite
 * par Leon, ses choix en tuiles (un clic répond et passe à la suivante), et « Autre… », qui ouvre un champ libre. Après
 * la dernière, « Vos réponses », chacune à modifier en revenant à sa question, puis « Envoyer mes réponses ».
 * « Précédent » et « Suivant » (passer sans répondre) restent, discrets ; « Écarter » ferme la demande pour de bon.
 * L'état est celui de lib/draft-questions.ts : ici, rien que son dessin.
 */
export function Questions({
  id,
  words,
  demande,
  flow,
  dispatch,
  max,
  sending,
  discarding,
  onSend,
  onDiscard,
}: {
  // L'identifiant des questions, et celui de l'en-tête du mail, que ses boutons rappellent.
  id: string;
  words: string;
  demande: Pick<HomeDemande, 'questions' | 'choix'>;
  flow: Flow;
  dispatch: Dispatch<FlowAction>;
  max: number;
  sending?: boolean;
  discarding?: boolean;
  onSend: () => void;
  onDiscard: () => void;
}) {
  const t = useTranslations('draftQuestions');
  const c = useTranslations('common');
  const { questions, choix } = demande;
  // Ce qui prend le focus quand l'étape change : la question montrée, ou le titre du récapitulatif.
  const shown = `${id}-etape`;
  const recap = flow.step >= questions.length;
  const pick = flow.picks[flow.step];
  const choices = choix[flow.step] ?? [];
  const answers = answersOf(choix, flow.picks);
  const busy = sending || discarding;
  const answer = (choice: number) => {
    dispatch({ type: 'pick', choice });
    dispatch({ type: 'next' });
  };

  return (
    <div id={id}>
      <AnimatePresence mode="wait" initial={false}>
        {recap || !pick ? (
          <motion.div
            key="recap"
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -12 }}
          >
            <p id={shown} tabIndex={-1} className="mb-3 text-lead font-semibold outline-none">
              {t('recap')}
            </p>
            <ol className="divide-y divide-line rounded-2xl border border-line bg-sheet">
              {questions.map((question, index) => (
                // biome-ignore lint/suspicious/noArrayIndexKey: les questions d'une demande ne changent pas, dans l'ordre
                <li key={index} className="flex items-center gap-3 px-4 py-3">
                  <div className="min-w-0 flex-1 [overflow-wrap:anywhere]">
                    <p id={`${id}-question-${index}`} dir="auto" className="text-label text-muted">
                      {question}
                    </p>
                    <p
                      dir="auto"
                      className={cn('whitespace-pre-wrap text-ui font-medium text-fg', PARAGRAPHS)}
                    >
                      {answers[index] || <span className="text-muted">{t('noAnswer')}</span>}
                    </p>
                  </div>
                  <Btn
                    tone="quiet"
                    className="h-8 px-2.5 text-label"
                    aria-describedby={`${id}-question-${index}`}
                    disabled={busy}
                    onClick={() => dispatch({ type: 'goto', step: index })}
                  >
                    {t('change')}
                  </Btn>
                </li>
              ))}
            </ol>
            <Btn
              tone="ink"
              className="mt-4 h-11 w-full"
              disabled={discarding}
              loading={sending}
              onClick={onSend}
            >
              {t('send')}
            </Btn>
          </motion.div>
        ) : (
          <motion.div
            // Une autre question : un autre groupe, qui prend le focus.
            key={`q${flow.step}`}
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -12 }}
            transition={{ duration: 0.3, ease: EASE }}
          >
            <div className="mb-2 flex items-center gap-2 text-[12px] font-medium text-muted">
              {t('position', { n: flow.step + 1, total: questions.length })}
              <span aria-hidden="true" className="flex gap-1">
                {questions.map((_, index) => (
                  <span
                    // biome-ignore lint/suspicious/noArrayIndexKey: une barre par question, dans l'ordre
                    key={index}
                    className={cn(
                      'h-1 w-5 rounded-full transition-colors',
                      index <= flow.step ? 'bg-ink' : 'bg-line',
                    )}
                  />
                ))}
              </span>
            </div>
            {/* biome-ignore lint/a11y/useSemanticElements: un groupe nommé par sa question ; pas de formulaire, « Entrée » n'envoie rien */}
            <div
              id={shown}
              role="group"
              aria-labelledby={`${shown}-question`}
              tabIndex={-1}
              className="outline-none"
            >
              <LeonSays id={`${shown}-question`}>{questions[flow.step]}</LeonSays>
              {choices.length > 0 && (
                <div className="mt-4 grid grid-cols-2 gap-2 max-sm:grid-cols-1">
                  {choices.map((choice, index) => (
                    <Choice
                      // biome-ignore lint/suspicious/noArrayIndexKey: les choix d'une question ne changent pas, dans l'ordre
                      key={index}
                      dir="auto"
                      on={pick.choice === index}
                      disabled={busy}
                      onClick={() => answer(index)}
                    >
                      {choice}
                    </Choice>
                  ))}
                  <Choice
                    on={pick.choice === OTHER}
                    disabled={busy}
                    onClick={() => dispatch({ type: 'pick', choice: OTHER })}
                  >
                    {t('other')}…
                  </Choice>
                </div>
              )}
              {/* « Autre » : son texte s'écrit dessous ; sans choix (une demande posée avant eux), le champ seul */}
              <AnimatePresence initial={false}>
                {pick.choice === OTHER && (
                  <motion.form
                    initial={{ opacity: 0, height: 0 }}
                    animate={{ opacity: 1, height: 'auto' }}
                    exit={{ opacity: 0, height: 0 }}
                    onSubmit={(event) => {
                      event.preventDefault();
                      if (pick.text.trim()) dispatch({ type: 'next' });
                    }}
                    className="overflow-hidden"
                  >
                    <div className={cn('flex gap-2', choices.length > 0 ? 'mt-2' : 'mt-4')}>
                      <input
                        aria-label={t('otherAnswer')}
                        placeholder={t('otherAnswer')}
                        dir="auto"
                        // biome-ignore lint/a11y/noAutofocus: le champ vient d'être demandé par « Autre… »
                        autoFocus={choices.length > 0}
                        value={pick.text}
                        maxLength={max}
                        disabled={busy}
                        onChange={(event) => dispatch({ type: 'write', text: event.target.value })}
                        className={cn(FIELD, 'flex-1')}
                      />
                      <Btn type="submit" tone="ink" className="h-11" disabled={busy}>
                        {t('ok')}
                      </Btn>
                    </div>
                  </motion.form>
                )}
              </AnimatePresence>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
      <div className="mt-4 flex flex-wrap items-center gap-1">
        {flow.step > 0 && (
          <Btn
            tone="quiet"
            className="h-9 text-label"
            disabled={busy}
            onClick={() => dispatch({ type: 'previous' })}
          >
            {c('previous')}
          </Btn>
        )}
        {!recap && (
          <Btn
            tone="quiet"
            className="h-9 text-label"
            disabled={busy}
            onClick={() => dispatch({ type: 'next' })}
          >
            {c('next')}
          </Btn>
        )}
        <Btn
          tone="quiet"
          className="ml-auto h-9 text-label"
          aria-describedby={words}
          disabled={sending}
          loading={discarding}
          onClick={onDiscard}
        >
          {t('discard')}
        </Btn>
      </div>
    </div>
  );
}

// Ses réponses aux questions de Leon, une à la fois : l'état de lib/draft-questions.ts, gardé tant que le panneau est
// ouvert, même quand elle va voir un autre mail. Aller d'une question à l'autre porte le focus à la question montrée.
function Asked({
  demande,
  words,
  max,
  sending,
  discarding,
  kept,
  onKeep,
  onAnswers,
  onDiscard,
}: {
  demande: HomeDemande;
  words: string;
  max: number;
  sending?: boolean;
  discarding?: boolean;
  // Ses réponses gardées par le panneau : elles survivent à sa fermeture (un clic à côté ne les perd pas). Sans
  // elles, le mail garde les siennes tant qu'il est monté.
  kept?: Flow;
  onKeep?: Dispatch<FlowAction>;
  onAnswers: (reponses: string[]) => void;
  onDiscard: () => void;
}) {
  const [own, ownDispatch] = useReducer(flowReducer, demande.choix, startFlow);
  const flow = kept ?? own;
  const dispatch = onKeep ?? ownDispatch;
  const [moved, setMoved] = useState(false);
  const panel = `${words}-questions`;
  // biome-ignore lint/correctness/useExhaustiveDependencies: l'étape change ce que porte l'identifiant
  useEffect(() => {
    // après l'animation de sortie de l'étape d'avant (mode « wait »)
    if (!moved) return;
    const timer = setTimeout(() => document.getElementById(`${panel}-etape`)?.focus(), 320);
    return () => clearTimeout(timer);
  }, [moved, flow.step, panel]);
  return (
    <Questions
      id={panel}
      words={words}
      demande={demande}
      flow={flow}
      dispatch={(action) => {
        // Choisir ou écrire laisse le focus où il est.
        if (action.type !== 'pick' && action.type !== 'write') setMoved(true);
        dispatch(action);
      }}
      max={max}
      sending={sending}
      discarding={discarding}
      onSend={() => onAnswers(answersOf(demande.choix, flow.picks))}
      onDiscard={onDiscard}
    />
  );
}

// Ses indications, facultatives, puis le geste qui fait préparer Leon, et l'autre à côté (`children`). Pour son mail
// resté sans réponse, que Leon n'a pas lu : « … Voulez-vous une relance ? », « Préparer la relance » ou « Non merci » ;
// Leon ne lit le mail qu'après « Préparer », au passage suivant, et « Non merci » le ferme pour de bon. Pour un mail
// qu'il a jugé sans réponse à donner : « Préparer une réponse » ou « Retirer de l'accueil ».
function Prepare({
  words,
  max,
  ask,
  placeholder,
  yes,
  sending,
  discarding,
  onYes,
  children,
}: {
  words: string;
  max: number;
  ask: string;
  placeholder: string;
  yes: string;
  sending?: boolean;
  discarding?: boolean;
  onYes: (indications: string) => void;
  children?: ReactNode;
}) {
  const [indications, setIndications] = useState('');
  const asked = `${words}-voir`;
  return (
    <div>
      <LeonSays id={asked}>{nb(ask)}</LeonSays>
      <input
        aria-label={placeholder}
        placeholder={placeholder}
        dir="auto"
        value={indications}
        maxLength={max}
        onChange={(event) => setIndications(event.target.value)}
        className={cn(FIELD, 'mt-4')}
      />
      <div className="mt-3 grid grid-cols-2 gap-2 max-sm:grid-cols-1">
        <Choice
          aria-describedby={`${asked} ${words}`}
          aria-busy={sending || undefined}
          disabled={discarding}
          onClick={() => !sending && onYes(indications)}
        >
          {yes}
        </Choice>
        {children}
      </div>
    </div>
  );
}

/** La confirmation sur place, à la façon de la maquette : la question, ce qui se passe ensuite, « Garder » et le geste. */
function Confirm({
  title,
  text,
  extra,
  yes,
  danger,
  no,
  busy,
  onYes,
  onNo,
}: {
  title: string;
  text?: string;
  extra?: ReactNode;
  yes: string;
  danger?: boolean;
  no: string;
  busy?: boolean;
  onYes: () => void;
  onNo: () => void;
}) {
  const id = useId();
  return (
    <motion.div
      role="group"
      aria-labelledby={id}
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      className="mt-4 rounded-2xl border border-line bg-desk p-4"
    >
      <p id={id} className="text-ui font-medium text-fg">
        {nb(title)}
      </p>
      {text && <p className="mt-1 text-label text-muted">{nb(text)}</p>}
      {extra}
      <div className="mt-3 flex flex-wrap gap-2">
        <Btn
          tone="quiet"
          autoFocus
          className="h-9 px-3.5 text-fg hover:bg-sheet"
          disabled={busy}
          onClick={onNo}
        >
          {no}
        </Btn>
        <Btn
          tone="ink"
          className={cn(
            'h-9 px-3.5',
            danger && 'bg-destructive hover:bg-destructive hover:opacity-90',
          )}
          loading={busy}
          onClick={onYes}
        >
          {yes}
        </Btn>
      </div>
    </motion.div>
  );
}

/**
 * « Envoyer » cliqué : à sa place, « Appuyez ici pour annuler », et une barre qui se vide en UNDO_MS. Au bout, le bandeau
 * s'efface et le mail part (`onSend`) ; un clic, Entrée ou Espace l'annulent (`onUndo`) : rien ne part. Le bandeau démonté
 * avant (la page quittée) emporte son minuteur : rien ne part non plus. Il prend le focus, et se lit avec son délai. En
 * mouvement réduit, ni montée, ni fondu, ni barre : il reste là ses trois secondes, puis s'en va.
 */
export function UndoSend({ onUndo, onSend }: { onUndo: () => void; onSend: () => void }) {
  const t = useTranslations('draftQuestions');
  const instant = useInstant();
  const send = useEffectEvent(onSend);
  useEffect(() => sendLater(send), []);
  const seconds = UNDO_MS / 1000;
  return (
    // Son propre AnimatePresence : le panneau montre son mail sans entrée animée (initial={false}), ce que tout élément
    // monté ensuite dedans hériterait ; le bandeau sauterait à sa dernière image, invisible.
    <AnimatePresence>
      <motion.button
        key="annuler"
        type="button"
        // le bouton « Envoyer » qu'elle vient de presser disparaît : le focus va au geste qui le remplace
        autoFocus
        onClick={onUndo}
        initial={instant ? false : { opacity: 0, y: 6 }}
        // il apparaît, tient, puis s'efface juste avant que le mail parte
        animate={instant ? undefined : { opacity: [0, 1, 1, 0], y: 0 }}
        transition={{
          opacity: { duration: seconds, times: [0, 0.07, 0.95, 1], ease: 'linear' },
          y: { duration: 0.25, ease: EASE },
        }}
        className="relative mt-4 flex h-11 w-full items-center justify-center gap-2 overflow-hidden rounded-xl bg-ink px-4 text-ui font-medium text-on-ink transition-colors duration-150 hover:bg-accent-hover"
      >
        <Undo2 aria-hidden="true" className="size-4 shrink-0" strokeWidth={2} />
        {t('sendDraft.undo')}
        <span className="sr-only">{t('sendDraft.undoHint', { seconds })}</span>
        {!instant && (
          <motion.span
            aria-hidden="true"
            initial={{ scaleX: 1 }}
            animate={{ scaleX: 0 }}
            transition={{ duration: seconds, ease: 'linear' }}
            className="absolute inset-x-0 bottom-0 h-[3px] origin-left bg-on-ink/45"
          />
        )}
      </motion.button>
    </AnimatePresence>
  );
}

/**
 * Un mail du panneau, à la façon de la maquette : sa pastille (ce qu'il attend) et sa place, « Voir le mail » qui déplie
 * son texte, puis ce qu'il attend. Des questions : une à la fois, puis « Vos réponses » et « Envoyer mes réponses ». Son
 * mail resté sans réponse : « Votre mail à Léa est resté sans réponse. Voulez-vous une relance ? », ses indications,
 * « Préparer la relance » ou « Non merci ». Une préférence d'écriture tirée de sa retouche : Leon la dit, telle quelle,
 * puis « Oui, en tenir compte » et « Non ». Un mail jugé sans réponse à donner : ses indications, « Préparer une réponse »
 * ou « Retirer de l'accueil ». Un brouillon prêt : son texte, modifiable sur place (la retouche reste ici : « Copier »
 * la prend, « Envoyer » se retire), « Envoyer » s'il est déposé dans sa boîte, « Ouvrir dans Gmail », « Copier »,
 * « Écarter ». Avant ce qu'attend un mail (sauf un brouillon prêt), « Ce que Leon sait déjà » (`known`). Une réponse
 * que Leon écrit : la phrase qui le dit, « Actualiser » et « Écarter ». Un mail reçu relevé par Gmail ou Outlook se
 * supprime d'ici, à chaque étape. La pastille prend le focus quand le mail se montre ; ce que font ses gestes, c'est le
 * panneau qui le tient (ReplyDrafts). `confirm` : la question d'un geste, ou « Appuyez ici pour annuler » après
 * « Envoyer », qui prend la place de ses boutons.
 */
export function MailView({
  mail,
  place,
  nav,
  max,
  failed,
  sending,
  discarding,
  kept,
  onKeep,
  onAnswers,
  onRelance,
  onPreference,
  onDiscard,
  onRefresh,
  onSendDraft,
  onTrash,
  onPrepare,
  confirm,
  known = [],
}: {
  mail: PanelMail;
  // L'identifiant de sa place (« Mail 2 sur 4 »), que la pastille rappelle, et la place elle-même avec ses flèches.
  place?: string;
  nav?: ReactNode;
  max: number;
  failed?: boolean | 'bouge' | 'incertain';
  sending?: boolean;
  discarding?: boolean;
  kept?: Flow;
  onKeep?: Dispatch<FlowAction>;
  onAnswers: (reponses: string[]) => void;
  onRelance: (oui: boolean, indications: string) => void;
  onPreference: (oui: boolean) => void;
  onDiscard: () => void;
  onRefresh: () => void;
  // « Envoyer » un brouillon déposé : le panneau laisse UNDO_MS pour l'annuler (UndoSend) avant de l'envoyer.
  onSendDraft?: () => void;
  // « Supprimer le mail » reçu (la corbeille de Gmail) : le panneau demande d'abord.
  onTrash?: () => void;
  // « Préparer une réponse » à un mail jugé sans réponse à donner, avec ses indications.
  onPrepare?: (indications: string) => void;
  confirm?: ReactNode;
  // Ce que Leon sait déjà d'elle et dont il tient compte en écrivant : ses préférences d'écriture acceptées.
  known?: string[];
}) {
  const t = useTranslations('draftQuestions');
  const f = useTranslations('fiche');
  const c = useTranslations('common');
  const words = mail.key;
  const relance = isRelance(mail);
  const { from, source } = mail.mail;
  const tool = toolOf(source.kind);
  // Un mail jugé sans réponse se montre déplié : c'est lui qu'elle vient voir.
  const [read, setRead] = useState(mail.sorte === 'sansReponse');
  // Le brouillon retouché sur place : il reste ici (aucune route n'écrit le texte d'un brouillon), « Copier » prend
  // celui-ci, et « Envoyer », qui enverrait celui de sa boîte, se retire.
  const [edited, setEdited] = useState<string | null>(null);
  const changed = mail.sorte === 'pret' && edited !== null && edited !== mail.mail.texte;
  const text = source.mailText || source.extrait;
  const trash = onTrash && canTrash(mail) && (
    <Btn
      id={`${words}-supprimer`}
      tone="danger"
      aria-describedby={words}
      disabled={sending || discarding}
      onClick={onTrash}
    >
      {t('trash.button')}
    </Btn>
  );
  const openIn = (className?: string) =>
    source.url && (
      <a
        href={source.url}
        target="_blank"
        rel="noreferrer"
        className={cn(
          'inline-flex items-center gap-2 font-medium text-fg underline decoration-line-strong underline-offset-4 hover:decoration-fg',
          className,
        )}
      >
        <ToolLogo kind={source.kind} size={14} />
        {t('openIn', { tool })}
        <span className="sr-only">{c('newTab')}</span>
      </a>
    );

  return (
    <div>
      <div className="-mt-1 mb-5 flex items-center gap-2 text-label text-muted">
        <span
          id={words}
          tabIndex={-1}
          data-autofocus=""
          aria-describedby={mail.sorte === 'ecrit' ? `${place ?? ''} ${words}-ecrit` : place}
          className="rounded-full outline-none"
        >
          <Pill sorte={mail.sorte} />
          <span className="sr-only">
            {' · '}
            <bdi>{from ?? t('someone')}</bdi>
            {' · '}
            {source.title ?? f('untitled')}
          </span>
        </span>
        {nav}
      </div>
      {failed && (
        <Notice tone="error" live="alert" className="mb-4">
          {nb(
            failed === 'bouge'
              ? t('sendDraft.moved')
              : failed === 'incertain'
                ? t('sendDraft.uncertain')
                : f('errorFailed'),
          )}
        </Notice>
      )}

      {known.length > 0 && mail.sorte !== 'pret' && mail.sorte !== 'preference' && (
        <section aria-labelledby={`${words}-sait`} className="mb-5 rounded-2xl bg-desk p-4">
          <h3
            id={`${words}-sait`}
            className="mb-2 text-[12px] font-semibold tracking-[0.04em] text-muted uppercase"
          >
            {t('known')}
          </h3>
          <ul>
            {known.map((line) => (
              <li key={line} dir="auto" className="flex items-center gap-2.5 py-1 text-ui text-fg">
                <LeonMark className="size-4 rounded-full" logo="size-2.5" />
                {line}
              </li>
            ))}
          </ul>
        </section>
      )}

      {mail.sorte !== 'preference' && (
        <div className="mb-2 flex min-h-8 flex-wrap items-center gap-x-4 gap-y-1">
          {text ? (
            <button
              type="button"
              aria-expanded={read}
              onClick={() => setRead(!read)}
              className="flex items-center gap-2 text-label font-medium text-muted hover:text-fg"
            >
              <motion.span animate={{ rotate: read ? 90 : 0 }} className="inline-flex">
                <ChevronRight aria-hidden="true" className="size-3.5" strokeWidth={2} />
              </motion.span>
              {t(read ? 'readHide' : 'read')}
            </button>
          ) : (
            openIn('text-label')
          )}
          {trash && <span className="ml-auto">{trash}</span>}
        </div>
      )}
      <AnimatePresence initial={false}>
        {read && text && (
          <motion.div
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: 'auto', opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.3, ease: EASE }}
            className="overflow-hidden"
          >
            <div className="mb-6 rounded-2xl border border-line bg-sheet p-4">
              <p
                dir="auto"
                className={cn(
                  'max-h-[50vh] overflow-y-auto whitespace-pre-wrap text-ui leading-[1.6] [overflow-wrap:anywhere] text-fg-2',
                  PARAGRAPHS,
                )}
              >
                {text}
              </p>
              {source.url && (
                <p className="mt-3 border-t border-line pt-3 text-label">{openIn()}</p>
              )}
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {mail.sorte === 'questions' ? (
        <Asked
          demande={mail.mail}
          words={words}
          max={max}
          sending={sending}
          discarding={discarding}
          kept={kept}
          onKeep={onKeep}
          onAnswers={onAnswers}
          onDiscard={onDiscard}
        />
      ) : mail.sorte === 'relance' ? (
        <Prepare
          words={words}
          max={max}
          ask={`${t(mail.mail.others > 0 ? 'unansweredMany' : 'unanswered', {
            name: mail.mail.from,
            count: mail.mail.others,
          })} ${t('relanceAsk')}`}
          placeholder={t('relanceInstructions')}
          yes={t('relancePrepare')}
          sending={sending}
          discarding={discarding}
          onYes={(indications) => onRelance(true, indications)}
        >
          <Choice
            aria-describedby={`${words}-voir ${words}`}
            aria-busy={discarding || undefined}
            disabled={sending}
            onClick={() => !discarding && onRelance(false, '')}
          >
            {t('relanceNo')}
          </Choice>
        </Prepare>
      ) : mail.sorte === 'sansReponse' ? (
        <Prepare
          words={words}
          max={max}
          ask={t('quiet.says')}
          placeholder={t('quiet.instructions')}
          yes={t('quiet.prepare')}
          sending={sending}
          discarding={discarding}
          onYes={(indications) => onPrepare?.(indications)}
        >
          <Choice
            aria-describedby={words}
            aria-busy={discarding || undefined}
            disabled={sending}
            onClick={() => !discarding && onDiscard()}
          >
            {t('quiet.remove')}
          </Choice>
        </Prepare>
      ) : mail.sorte === 'preference' ? (
        <div>
          <LeonSays id={`${words}-tenir`}>
            {from ? t('noticed', { name: from }) : t('noticedAnon')} {nb(t('keepInMind'))}
          </LeonSays>
          <p
            id={`${words}-preference`}
            dir="auto"
            className={cn(
              'mt-4 whitespace-pre-wrap rounded-2xl bg-desk p-4 text-ui leading-[1.6] [overflow-wrap:anywhere] text-fg',
              PARAGRAPHS,
            )}
          >
            {mail.mail.preference}
          </p>
          <div className="mt-5 grid grid-cols-2 gap-2 max-sm:grid-cols-1">
            {[true, false].map((oui) => (
              <Choice
                key={String(oui)}
                aria-describedby={`${words}-tenir ${words}-preference`}
                aria-busy={(oui ? sending : discarding) || undefined}
                disabled={oui ? discarding : sending}
                onClick={() => !(oui ? sending : discarding) && onPreference(oui)}
              >
                {t(oui ? 'preferenceYes' : 'no')}
              </Choice>
            ))}
          </div>
        </div>
      ) : mail.sorte === 'pret' ? (
        <motion.div
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ ease: EASE }}
        >
          <p
            id={`${words}-brouillon`}
            className="mb-2 flex items-center gap-2 text-label font-semibold text-fg"
          >
            {t(relance ? 'relanceLabel' : 'draftLabel')}
            <span className="font-normal text-muted">· {t('editable')}</span>
          </p>
          <div className="relative rounded-2xl">
            <BorderBeam size={80} duration={7} />
            {/* biome-ignore lint/a11y/useSemanticElements: un texte de plusieurs paragraphes qui garde son dessin (la maquette), nommé par son titre */}
            <div
              role="textbox"
              aria-multiline="true"
              aria-labelledby={`${words}-brouillon`}
              tabIndex={0}
              // figé pendant une question, ou pendant « Appuyez ici pour annuler » : ce qui part est le texte qu'elle a vu
              contentEditable={confirm ? 'false' : 'plaintext-only'}
              aria-readonly={confirm ? true : undefined}
              suppressContentEditableWarning
              dir="auto"
              spellCheck
              onInput={(event) => setEdited(event.currentTarget.innerText)}
              className={cn(
                'min-h-[180px] whitespace-pre-wrap rounded-2xl border border-line bg-sheet p-5 text-[15px] leading-[1.65] [overflow-wrap:anywhere] text-fg outline-none focus:border-fg',
                PARAGRAPHS,
              )}
            >
              {mail.mail.texte}
            </div>
          </div>
          {confirm ?? (
            <div className="mt-4 flex flex-wrap items-center gap-2">
              {mail.mail.depose && onSendDraft && !changed && (
                <Btn
                  id={`${words}-envoyer`}
                  tone="ink"
                  aria-describedby={words}
                  disabled={discarding}
                  loading={sending}
                  onClick={onSendDraft}
                >
                  {t('sendDraft.button')}
                </Btn>
              )}
              {mail.mail.depose &&
                openIn(
                  'h-10 rounded-xl border border-line bg-sheet px-3.5 text-ui no-underline hover:border-line-strong',
                )}
              <CopyButton
                value={edited ?? mail.mail.texte}
                aria-describedby={words}
                className="h-10 rounded-xl border-line px-3.5 text-ui"
              />
              <span className="flex-1" />
              <Btn
                id={`${words}-ecarter`}
                tone="quiet"
                aria-describedby={words}
                disabled={sending}
                loading={discarding}
                onClick={onDiscard}
              >
                {t('discard')}
              </Btn>
            </div>
          )}
          {changed && mail.mail.depose && (
            <p role="status" className="mt-2 text-label text-muted">
              {t('editedHere', { tool })}
            </p>
          )}
        </motion.div>
      ) : (
        <div>
          <div className="flex items-center gap-3 rounded-2xl border border-line bg-sheet p-5">
            <LeonMark className="size-8 rounded-xl" />
            <span id={`${words}-ecrit`}>
              <TextShimmer as="span" className="text-[15px]">
                {t(relance ? 'relanceWriting' : 'writing')}
              </TextShimmer>
            </span>
          </div>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <Btn aria-describedby={words} disabled={discarding} onClick={onRefresh}>
              {f('refresh')}
            </Btn>
            <Btn
              tone="quiet"
              className="ml-auto"
              aria-describedby={words}
              loading={discarding}
              onClick={onDiscard}
            >
              {t('discard')}
            </Btn>
          </div>
        </div>
      )}
      {mail.sorte !== 'pret' && confirm}
    </div>
  );
}

// Un geste réussi : `id`, la ligne écrite par son oui à une relance ; `resteDansGmail`, un brouillon écarté que Leon n'a
// pas pu retirer de Gmail.
type Done = { ok: true; resteDansGmail?: boolean; id?: string };
type Result = Done | { error: string };

// Pendant que Leon écrit : relire l'Accueil toutes les 5 s, pendant 3 min au plus.
const REFRESH_MS = 5_000;
const REFRESH_MAX = 180_000;

// « Ne plus me demander », dans la confirmation de « Supprimer le mail » : cochée, le panneau ne redemande plus dans ce
// navigateur (lib/reply-drafts.ts).
function DontAsk({
  checked,
  disabled,
  onChange,
}: {
  checked: boolean;
  disabled?: boolean;
  onChange: (checked: boolean) => void;
}) {
  const t = useTranslations('draftQuestions');
  return (
    <label className="mt-2.5 flex cursor-pointer items-center gap-2 text-label text-muted">
      <input
        type="checkbox"
        className="size-4 cursor-pointer accent-[var(--ink)]"
        checked={checked}
        disabled={disabled}
        onChange={(event) => onChange(event.target.checked)}
      />
      {t('sendDraft.dontAsk')}
    </label>
  );
}

/** « Mail 2 sur 4 », puis les flèches du mail précédent et du suivant. */
function Place({
  id,
  index,
  total,
  disabled,
  onShow,
}: {
  id: string;
  index: number;
  total: number;
  disabled?: boolean;
  onShow: (at: number) => void;
}) {
  const t = useTranslations('draftQuestions');
  const arrow =
    'flex size-8 items-center justify-center rounded-lg text-fg hover:bg-desk disabled:opacity-30';
  return (
    <>
      <span id={id} className="ml-auto tabular-nums">
        {t('mail', { n: index + 1, total })}
      </span>
      <button
        type="button"
        aria-label={t('previousMail')}
        disabled={disabled || index <= 0}
        onClick={() => onShow(index - 1)}
        className={arrow}
      >
        <ChevronLeft aria-hidden="true" className="size-3.5" strokeWidth={2} />
      </button>
      <button
        type="button"
        aria-label={t('nextMail')}
        disabled={disabled || index >= total - 1}
        onClick={() => onShow(index + 1)}
        className={arrow}
      >
        <ChevronRight aria-hidden="true" className="size-3.5" strokeWidth={2} />
      </button>
    </>
  );
}

/** Plus rien à traiter : « C'est tout pour l'instant », et « Fermer ». */
function AllDone({ id, onClose }: { id: string; onClose: () => void }) {
  const t = useTranslations('draftQuestions');
  const c = useTranslations('common');
  return (
    <motion.div
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      className="flex flex-col items-center py-16 text-center"
    >
      <span className="flex size-12 items-center justify-center rounded-full bg-f2/25">
        <Check aria-hidden="true" className="size-5 text-success" strokeWidth={2.2} />
      </span>
      <p className="mt-4 text-[18px] font-semibold">{t('allDone')}</p>
      <Btn id={id} tone="ink" className="mt-6" onClick={onClose}>
        {c('close')}
      </Btn>
    </motion.div>
  );
}

/** La tête du panneau d'un mail : l'objet, puis le correspondant, l'outil et la date. */
function mailHead(
  mail: PanelMail | undefined,
  t: ReturnType<typeof useTranslations<'draftQuestions'>>,
  f: ReturnType<typeof useTranslations<'fiche'>>,
  locale: string,
) {
  if (!mail) return { title: t('title') };
  const { from, receivedAt, source } = mail.mail;
  return {
    picture: <MailPicture mail={mail} size={44} />,
    title: source.title ?? f('untitled'),
    sub: (
      <>
        <bdi className="truncate">{from ?? t('someone')}</bdi>
        <span aria-hidden="true">·</span>
        <ToolLogo kind={source.kind} size={12} />
        <span className="shrink-0">{toolOf(source.kind)}</span>
        <span aria-hidden="true">·</span>
        <time dateTime={receivedAt.toISOString()} className="shrink-0">
          {t(isRelance(mail) ? 'sent' : 'received', { date: formatDate(receivedAt, locale) })}
        </time>
      </>
    ),
  };
}

// Un mail jugé sans réponse à donner n'a aucun des gestes de la pile.
const NO_GESTURES = {
  onAnswers: () => {},
  onRelance: () => {},
  onPreference: () => {},
  onDiscard: () => {},
  onRefresh: () => {},
};

/**
 * Le pied du widget « Vos mails » : ses mails que Leon a jugés sans réponse à donner (portrait/sans-reponse.ts), dits
 * d'une phrase, et « Le voir », qui ouvre leur panneau, mail par mail : « Préparer une réponse », avec ses indications
 * facultatives (Leon l'écrit alors dans la pile), « Retirer de l'accueil » (elle a vu ce mail et n'en fera rien ; il sort
 * de la liste pour de bon, sans que rien ne bouge dans sa boîte), ou « Supprimer le mail » (la corbeille de sa boîte,
 * après confirmation). Un geste passe au mail suivant ; plus rien, le panneau le dit. Rien quand il n'y en a aucun.
 */
function QuietMails({
  sansReponse,
  max,
  known,
}: {
  sansReponse: HomeSansReponse[];
  max: number;
  known?: string[];
}) {
  const t = useTranslations('draftQuestions');
  const f = useTranslations('fiche');
  const locale = useLocale();
  const place = useId();
  const doneId = useId();
  const [open, setOpen] = useState(false);
  // La clé du mail dont « Supprimer le mail » attend sa confirmation, et sa case « Ne plus me demander ».
  const [asked, setAsked] = useState<string | null>(null);
  const [dontAsk, setDontAsk] = useState(false);
  const [failed, setFailed] = useState(false);
  const [panel, dispatch] = useReducer(panelReducer, CLOSED);
  const [sending, startSending] = useTransition();
  const [discarding, startDiscarding] = useTransition();
  const working = sending || discarding;
  const mails = quietMails(sansReponse, panel.done);
  const index = shownIndex(mails, panel.at);
  const shown = mails[index];
  const asking = shown !== undefined && asked === shown.key;

  // Le panneau reste sur le mail qu'il montre quand l'Accueil relu en range un plus récent devant lui.
  const shownId = shown?.id;
  useEffect(() => {
    if (shownId && shownId !== panel.at) dispatch({ type: 'show', id: shownId });
  }, [shownId, panel.at]);
  // Le mail montré change (un geste, « Mail suivant ») : sa pastille prend le focus ; plus rien, « Fermer ».
  const target = shown?.key ?? doneId;
  useEffect(() => {
    if (open && !working) document.getElementById(target)?.focus();
  }, [target, working, open]);

  const show = (at: number) => {
    setFailed(false);
    setAsked(null);
    dispatch({ type: 'show', id: mails[at]?.id ?? '' });
  };
  // Un geste qui fait partir le mail montré : réussi, il le dit, et le panneau passe au suivant. Un mail qui n'est plus
  // dans la liste (le fil a bougé, déjà traité ailleurs) s'en va aussi ; un échec (Gmail qui refuse, le réseau) se dit
  // sur le mail, qui reste.
  const close = (
    mail: PanelMail,
    start: TransitionStartFunction,
    call: () => Promise<Result>,
    said: string | null,
  ) =>
    start(async () => {
      setFailed(false);
      const result = await call().catch((): Result => ({ error: 'echec' }));
      setAsked(null);
      if ('error' in result && result.error !== 'introuvable') return setFailed(true);
      if ('error' in result) toast.error(t('quiet.gone'));
      else if (said) toast.success(said);
      dispatch({ type: 'close', mails, key: mail.key, id: null });
      // « Retirer de l'accueil » sur le dernier mail : plus rien à montrer, le panneau se ferme
      if (said === null && mails.length === 1) setOpen(false);
    });
  const trash = (mail: PanelMail) =>
    close(
      mail,
      startDiscarding,
      () => trashMailAction(mail.id),
      t('trash.done', { boite: mail.mail.source.kind }),
    );
  // « Retirer de l'accueil » : vu, rien à en faire. Le mail sort de la liste, et ni la relève suivante ni le tri de
  // Leon ne l'y remettent (sans-reponse.db.test.ts) ; rien ne bouge dans sa boîte.
  const seen = (mail: PanelMail) =>
    close(mail, startDiscarding, () => discardBrouillonAction(mail.id), null);

  if (sansReponse.length === 0 && !open) return null;
  const head = mailHead(shown, t, f, locale);
  return (
    <>
      {mails.length > 0 && (
        <button
          type="button"
          aria-haspopup="dialog"
          onClick={() => {
            setFailed(false);
            dispatch({ type: 'open', keys: [] });
            setOpen(true);
          }}
          className="mt-2 flex items-center gap-2 px-0.5 text-label text-muted hover:text-fg"
        >
          {t('quiet.line', { count: mails.length })}
          <span className="font-medium text-fg underline decoration-line-strong underline-offset-4">
            {t('quiet.see', { count: mails.length })}
          </span>
        </button>
      )}
      <Sheet
        open={open}
        onOpenChange={(next) => {
          if (working) return;
          setAsked(null);
          setOpen(next);
        }}
        width={620}
        busy={working}
        big={!shown}
        {...head}
      >
        {shown ? (
          <AnimatePresence mode="wait" initial={false}>
            <motion.div
              key={shown.key}
              initial={{ opacity: 0, x: 24 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: -24 }}
              transition={{ duration: 0.28, ease: EASE }}
            >
              <MailView
                mail={shown}
                place={place}
                nav={
                  <Place
                    id={place}
                    index={index}
                    total={mails.length}
                    disabled={working}
                    onShow={show}
                  />
                }
                max={max}
                failed={failed}
                sending={sending}
                discarding={discarding}
                known={known}
                {...NO_GESTURES}
                onDiscard={() => seen(shown)}
                onPrepare={(indications) =>
                  close(
                    shown,
                    startSending,
                    () => prepareReplyAction({ id: shown.id, indications }),
                    t('writing'),
                  )
                }
                onTrash={() => {
                  if (skipsConfirm(SKIP_TRASH)) return trash(shown);
                  setDontAsk(false);
                  setAsked(shown.key);
                }}
                confirm={
                  asking && (
                    <Confirm
                      title={t('trash.confirm')}
                      text={t('trash.confirmText', { boite: shown.mail.source.kind })}
                      extra={
                        <DontAsk checked={dontAsk} disabled={discarding} onChange={setDontAsk} />
                      }
                      yes={t('trash.yes')}
                      danger
                      no={t('keep')}
                      busy={discarding}
                      onYes={() => {
                        if (dontAsk) rememberSkip(SKIP_TRASH);
                        trash(shown);
                      }}
                      onNo={() => {
                        setAsked(null);
                        document.getElementById(`${shown.key}-supprimer`)?.focus();
                      }}
                    />
                  )
                }
              />
            </motion.div>
          </AnimatePresence>
        ) : (
          <AllDone id={doneId} onClose={() => setOpen(false)} />
        )}
      </Sheet>
    </>
  );
}

/**
 * Le widget « Vos mails » (la maquette du 02/12) : ce que les agents « Brouillons de réponse » et « Relances » ont pour
 * elle (portrait/brouillons.ts). En haut, ses boîtes (« Toutes les boîtes », puis Gmail, Outlook…, quand elle en a) et
 * « Tout traiter » ; puis un mail par ligne, dans l'ordre de lib/reply-drafts.ts : le correspondant, l'objet, et ce
 * qu'il attend (une pastille, un point de couleur quand le widget est petit). Un clic ouvre le panneau sur ce mail, avec
 * sa place et ses flèches. Un geste qui clôt un mail (ses réponses envoyées, son oui avec ses indications, son non,
 * « Écarter ») passe au suivant sans attendre que l'Accueil soit relu ; plus rien, le panneau le dit. Au pied, ses mails
 * jugés sans réponse à donner (QuietMails). Rien ne part d'ici sans son geste. `max` vient du serveur
 * (brouillon-prompt.ts).
 */
export function ReplyDrafts({
  demandes,
  prets,
  sansReponse = [],
  max,
  known,
}: {
  demandes: Array<HomeDemande | HomePreference | HomeRelance>;
  prets: HomeBrouillon[];
  // Ses mails que Leon a jugés sans réponse à donner : le pied du widget, à part de la liste.
  sansReponse?: HomeSansReponse[];
  max: number;
  // « Ce que Leon sait déjà », montré dans le panneau d'un mail (MailView).
  known?: string[];
}) {
  const t = useTranslations('draftQuestions');
  const f = useTranslations('fiche');
  const locale = useLocale();
  const router = useRouter();
  const span = useSpan();
  const place = useId();
  const doneId = useId();
  const [open, setOpen] = useState(false);
  const [box, setBox] = useState('all');
  // La confirmation sur place (écarter un brouillon déposé, supprimer le mail), ou « Appuyez ici pour annuler » après
  // « Envoyer ».
  const [asked, setAsking] = useState<Asking>(null);
  // « Ne plus me demander » : coché dans la confirmation de « Supprimer le mail », puis retenu.
  const [dontAsk, setDontAsk] = useState(false);
  const [failed, setFailed] = useState<boolean | 'bouge' | 'incertain'>(false);
  const [panel, dispatch] = useReducer(panelReducer, CLOSED);
  // Ses réponses en cours, mail par mail : fermer le panneau (un clic à côté) ne les perd pas.
  const [kept, setKept] = useState<Record<string, Flow>>({});
  const [sending, startSending] = useTransition();
  const [discarding, startDiscarding] = useTransition();
  const working = sending || discarding;
  const mails = panelMails(demandes, prets, panel.done, panel.order);
  const index = shownIndex(mails, panel.at);
  const shown = mails[index];
  const asking = askingFor(asked, shown);
  // Les secondes où « Envoyer » s'annule : le panneau reste ouvert sur ce mail, qui part au bout ou pas du tout.
  const holding = asking === 'send';

  // Leon écrit : l'Accueil se relit seul, toutes les REFRESH_MS, tant que l'onglet se voit et que rien ne travaille ici,
  // REFRESH_MAX au plus (l'appel au modèle dure jusqu'à 90 s) ; « Actualiser » reste là. Ses réponses en cours tiennent.
  const pending = mails.some((mail) => mail.sorte === 'ecrit');
  useEffect(() => {
    if (!pending || working) return;
    const until = Date.now() + REFRESH_MAX;
    const timer = setInterval(() => {
      if (Date.now() > until) return clearInterval(timer);
      if (document.visibilityState === 'visible') router.refresh();
    }, REFRESH_MS);
    return () => clearInterval(timer);
  }, [pending, working, router]);

  // Le panneau reste sur le mail qu'il montre : l'Accueil relu peut ranger devant lui un mail qui arrive, qui ne doit
  // pas prendre sa place sous le clic.
  const shownId = shown?.id;
  useEffect(() => {
    if (shownId && shownId !== panel.at) dispatch({ type: 'show', id: shownId });
  }, [shownId, panel.at]);

  // Le mail montré change (une flèche, un geste, un brouillon arrivé) : sa pastille prend le focus ; plus rien,
  // « Fermer ». Pendant un geste, le corps du panneau est figé : le focus attend la fin.
  const target = shown?.key ?? doneId;
  useEffect(() => {
    if (open && !working) document.getElementById(target)?.focus();
  }, [target, working, open]);

  const show = (at: number) => {
    setFailed(false);
    setAsking(null);
    dispatch({ type: 'show', id: mails[at]?.id ?? '' });
  };
  // Un geste qui clôt le mail montré. Réussi, `after` dit ce qui en reste (la ligne où Leon écrit) ou rien, et le
  // panneau passe au suivant. Un mail qui n'existe plus (répondu ou écarté ailleurs) s'en va aussi, avec `goneWord` ;
  // un appel qui échoue (réseau) est dit sur le mail, qui reste.
  const close = (
    mail: PanelMail,
    start: TransitionStartFunction,
    call: () => Promise<Result>,
    after: (result: Done) => string | null,
    goneWord = t('gone'),
  ) =>
    start(async () => {
      setFailed(false);
      const result = await call().catch((): Result => ({ error: 'echec' }));
      // Le fil a bougé depuis, ou le mail est peut-être parti : la question se referme et le mail dit pourquoi.
      if ('error' in result && (result.error === 'bouge' || result.error === 'incertain')) {
        setAsking(null);
        return setFailed(result.error);
      }
      if ('error' in result && result.error !== 'introuvable') return setFailed(true);
      if ('error' in result) toast.error(goneWord);
      setAsking(null);
      dispatch({ type: 'close', mails, key: mail.key, id: 'ok' in result ? after(result) : null });
    });
  // Leon l'écrit : le mail garde sa place, et le panneau passe au suivant ; ce qui ne se voit plus se dit.
  const writes = (mail: PanelMail, id: string) => {
    if (mails[index + 1]) toast.success(t(isRelance(mail) ? 'relanceWriting' : 'writing'));
    return id;
  };
  // « Envoyer », pas annulé : le mail part de sa boîte, le panneau passe au suivant. Gmail qui refuse : le mail reste,
  // et le panneau le dit ; plus rien à envoyer d'ici (déjà envoyé, écarté ailleurs) : il s'en va.
  const send = (mail: PanelMail) =>
    close(
      mail,
      startSending,
      // Leon qui ne répond pas non plus : le mail est peut-être parti quand même.
      () => sendBrouillonAction(mail.id).catch(() => ({ error: 'incertain' })),
      () => {
        toast.success(t(isRelance(mail) ? 'sendDraft.doneRelance' : 'sendDraft.done'));
        return null;
      },
      t('draftGone'),
    );
  const discard = (mail: PanelMail) =>
    close(
      mail,
      startDiscarding,
      () => discardBrouillonAction(mail.id),
      (result) => {
        // Écarté dans Leon, mais resté dans sa boîte : elle doit le savoir, il peut encore en partir.
        if (result.resteDansGmail) toast.error(t('discardedKeptInGmail'));
        else if (mail.sorte === 'pret') toast.success(t('discarded'));
        return null;
      },
      mail.sorte === 'pret' ? t('draftGone') : t('gone'),
    );
  // « Supprimer le mail », confirmé : le mail reçu part à la corbeille de sa boîte Gmail, ou dans les Éléments supprimés
  // d'Outlook, et sa ligne s'en va avec le brouillon que Leon avait déposé. Sa boîte qui refuse : rien n'est supprimé, le
  // mail reste et le panneau le dit.
  const trash = (mail: PanelMail) =>
    close(
      mail,
      startDiscarding,
      () => trashMailAction(mail.id),
      (result) => {
        if (result.resteDansGmail) toast.error(t('discardedKeptInGmail'));
        else toast.success(t('trash.done', { boite: mail.mail.source.kind }));
        return null;
      },
    );
  // Le panneau s'ouvre sur `at` : « Tout traiter » (le premier de la liste montrée), ou le mail cliqué.
  const openPanel = (at: PanelMail | undefined) => {
    setFailed(false);
    setAsking(null);
    dispatch({ type: 'open', keys: panelMails(demandes, prets, panel.done).map((one) => one.key) });
    if (at) dispatch({ type: 'show', id: at.id });
    setOpen(true);
  };
  const gestures = (mail: PanelMail) => ({
    ...(mail.sorte === 'questions' && {
      kept: kept[mail.key],
      onKeep: (action: FlowAction) =>
        setKept((all) => ({
          ...all,
          [mail.key]: flowReducer(all[mail.key] ?? startFlow(mail.mail.choix), action),
        })),
    }),
    onAnswers: (reponses: string[]) =>
      close(
        mail,
        startSending,
        () => answerQuestionsAction({ id: mail.id, reponses }),
        () => writes(mail, mail.id),
      ),
    onRelance: (oui: boolean, indications: string) => {
      if (mail.sorte !== 'relance') return;
      close(
        mail,
        oui ? startSending : startDiscarding,
        () => answerRelanceAction({ ...mail.mail.mail, oui, indications: oui ? indications : '' }),
        (result) => (oui && result.id ? writes(mail, result.id) : null),
      );
    },
    // « Oui » ou « Non » à une préférence : l'un ou l'autre la clôt.
    onPreference: (oui: boolean) =>
      close(
        mail,
        oui ? startSending : startDiscarding,
        () => answerPreferenceAction({ id: mail.id, oui }),
        () => null,
      ),
    // Un brouillon déposé dans Gmail en sera supprimé pour de bon : le panneau demande d'abord.
    // shortcut: un mail où Leon écrit est celui de l'Accueil chargé ; si son brouillon a été déposé depuis,
    // « Écarter » le retire de Gmail sans demander (son geste vise cette réponse). Une garde dans
    // discardBrouillonAction le jour où ça se voit.
    onDiscard: () => {
      if (!confirmsDiscard(mail)) return discard(mail);
      setAsking({ type: 'discard', key: mail.key });
    },
    // Rien ne part encore : « Appuyez ici pour annuler » prend sa place, et le mail part au bout de UNDO_MS.
    onSendDraft: () => setAsking({ type: 'send', key: mail.key }),
    // Le mail reçu part à la corbeille de Gmail, qui le garde trente jours : le panneau demande d'abord, sauf si elle a
    // coché « Ne plus me demander ».
    onTrash: () => {
      if (skipsConfirm(SKIP_TRASH)) return trash(mail);
      setDontAsk(false);
      setAsking({ type: 'trash', key: mail.key });
    },
    onRefresh: () => router.refresh(),
  });

  const confirm =
    shown &&
    (asking === 'discard' ? (
      <Confirm
        title={t('confirmDiscard')}
        text={t('confirmDiscardText')}
        yes={t('discard')}
        danger
        no={t('keep')}
        busy={discarding}
        onYes={() => discard(shown)}
        onNo={() => {
          setAsking(null);
          // « Garder » : le focus revient à « Écarter », qui avait demandé
          setTimeout(() => document.getElementById(`${shown.key}-ecarter`)?.focus());
        }}
      />
    ) : asking === 'trash' ? (
      <Confirm
        title={t('trash.confirm')}
        text={t('trash.confirmText', { boite: shown.mail.source.kind })}
        extra={<DontAsk checked={dontAsk} disabled={discarding} onChange={setDontAsk} />}
        yes={t('trash.yes')}
        danger
        no={t('keep')}
        busy={discarding}
        onYes={() => {
          if (dontAsk) rememberSkip(SKIP_TRASH);
          trash(shown);
        }}
        onNo={() => {
          setAsking(null);
          setTimeout(() => document.getElementById(`${shown.key}-supprimer`)?.focus());
        }}
      />
    ) : holding ? (
      <UndoSend
        onUndo={() => {
          setAsking(null);
          // annulé : le brouillon revient comme avant, et le focus à « Envoyer »
          setTimeout(() => document.getElementById(`${shown.key}-envoyer`)?.focus());
        }}
        onSend={() => {
          setAsking(null);
          send(shown);
        }}
      />
    ) : null);

  // Ses boîtes : celles des mails qu'elle a ici, dans l'ordre où elles arrivent.
  const boxes = [...new Set(mails.map((mail) => mail.mail.source.kind))];
  const list = mails.filter((mail) => box === 'all' || mail.mail.source.kind === box);
  const wide = span > 1;
  const head = mailHead(shown, t, f, locale);

  return (
    <div>
      {mails.length > 0 && (
        <div className="-mt-1 mb-3 flex flex-wrap items-center gap-1.5">
          {['all', ...boxes].map((one) => (
            <button
              key={one}
              type="button"
              aria-pressed={box === one}
              onClick={() => setBox(one)}
              className={cn(
                'relative flex h-8 items-center gap-1.5 rounded-full px-3 text-label font-medium transition-colors',
                box === one ? 'text-on-ink' : 'text-muted hover:text-fg',
              )}
            >
              {box === one && (
                <motion.span
                  layoutId="accueil-boite"
                  className="absolute inset-0 rounded-full bg-ink"
                  transition={{ type: 'spring', stiffness: 420, damping: 34 }}
                />
              )}
              {one !== 'all' && <ToolLogo kind={one} size={14} className="relative" />}
              <span className="relative max-w-[200px] truncate">
                {one === 'all' ? t('allBoxes') : toolOf(one)}
              </span>
            </button>
          ))}
          {list.length > 0 && (
            <Btn
              aria-haspopup="dialog"
              className="ml-auto h-8 rounded-full px-3 text-label hover:border-fg"
              onClick={() => openPanel(list[0])}
            >
              {t('pile.all')}
            </Btn>
          )}
        </div>
      )}

      <ul aria-label={t('list')} className="-mx-2">
        <AnimatePresence initial={false} mode="popLayout">
          {list.map((mail, at) => (
            <motion.li
              layout
              key={mail.key}
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, x: 40, transition: { duration: 0.2 } }}
              transition={{ delay: at * 0.04, ease: EASE }}
            >
              <button
                type="button"
                aria-haspopup="dialog"
                onClick={() => openPanel(mail)}
                className="group flex w-full items-center gap-3.5 rounded-xl px-2 py-2.5 text-left transition-colors hover:bg-desk"
              >
                <span className="relative shrink-0">
                  <MailPicture mail={mail} size={36} />
                  <span className="absolute -right-0.5 -bottom-0.5 flex size-[18px] items-center justify-center rounded-full border border-line bg-sheet">
                    <ToolLogo kind={mail.mail.source.kind} size={10} />
                  </span>
                </span>
                <span className={cn('min-w-0 flex-1', wide && 'flex items-center gap-3')}>
                  <bdi
                    className={cn(
                      'block truncate text-ui font-semibold text-fg',
                      wide && 'w-[150px] shrink-0',
                    )}
                  >
                    {mail.mail.from ?? t('someone')}
                  </bdi>
                  <span dir="auto" className="block min-w-0 truncate text-ui text-muted">
                    {mail.mail.source.title ?? f('untitled')}
                  </span>
                </span>
                {wide ? (
                  <Pill sorte={mail.sorte} />
                ) : (
                  <>
                    <span
                      aria-hidden="true"
                      className={cn('size-2 shrink-0 rounded-full', DOT[mail.sorte])}
                    />
                    <span className="sr-only">{t(`kind.${mail.sorte}`)}</span>
                  </>
                )}
              </button>
            </motion.li>
          ))}
        </AnimatePresence>
      </ul>
      {list.length === 0 && (
        <motion.p
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          className="flex items-center gap-3 rounded-xl bg-desk px-4 py-5 text-ui text-muted"
        >
          <Check aria-hidden="true" className="size-4 text-success" strokeWidth={2.2} />
          {nb(box === 'all' ? t('pile.empty') : t('boxEmpty'))}
        </motion.p>
      )}
      {/* à une place fixe, que la liste soit vide ou non : son panneau ouvert ne se referme pas quand elle change */}
      <QuietMails sansReponse={sansReponse} max={max} known={known} />

      <Sheet
        open={open}
        onOpenChange={(next) => {
          // pendant « Appuyez ici pour annuler », le fermer annulerait sans le dire : il reste ouvert ces trois secondes
          if (working || holding) return;
          setAsking(null);
          setOpen(next);
        }}
        width={620}
        busy={working}
        big={!shown}
        {...head}
      >
        {shown ? (
          <AnimatePresence mode="wait" initial={false}>
            <motion.div
              key={shown.key}
              initial={{ opacity: 0, x: 24 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: -24 }}
              transition={{ duration: 0.28, ease: EASE }}
            >
              <MailView
                mail={shown}
                place={place}
                nav={
                  <Place
                    id={place}
                    index={index}
                    total={mails.length}
                    disabled={working || holding}
                    onShow={show}
                  />
                }
                max={max}
                failed={failed}
                sending={sending}
                discarding={discarding}
                confirm={confirm}
                known={known}
                {...gestures(shown)}
              />
            </motion.div>
          </AnimatePresence>
        ) : (
          <AllDone id={doneId} onClose={() => setOpen(false)} />
        )}
      </Sheet>
    </div>
  );
}
