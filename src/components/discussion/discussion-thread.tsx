'use client';

import { ExternalLink, LogIn, RotateCcw } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
  citationDetailsAction,
  type DiscussionMessageView,
  readDiscussionMessagesAction,
} from '@/app/(app)/discussions/actions';
import { Button, Notice, type NoticeProps } from '@/components/verre';
import { Composer } from '@/components/verre/discussions/composer';
import { DiscussionHeader, type HistoryRow } from '@/components/verre/discussions/header';
import {
  LeonCard,
  panelSource,
  SourcesAside,
  UserBubble,
} from '@/components/verre/discussions/messages';
import { useSourcePanel } from '@/components/verre/discussions/preview';
import { isDesktop } from '@/components/verre/shell/rail';
import { shortBriefQuestion } from '@/lib/brief';
import { type CitationView, DISCUSSION_TIMEOUT_MS, replyParts } from '@/lib/discussion-events';
import { citingSentences } from '@/lib/source-marks';
import { cn } from '@/lib/verre';
import { ActionCard } from './action-card';
import type { ToolActivity } from './message-segments';
import { questionNotWritten, type ReplyProgress, readReply, retryQuestion } from './read-reply';

// Une discussion : ses messages, la réponse de Leon en flux (ce qu'il cherche et lit, puis son texte), la saisie
// d'une nouvelle question et l'aperçu des passages cités. La route garde la question et la réponse : la page
// n'écrit rien elle-même. Une page qu'on quitte ne coupe pas la réponse en cours : le serveur la finit et la garde.
// Revenu sur la page pendant qu'il répond, on attend cette réponse-là (« en-cours ») au lieu d'en demander une autre.

export type ThreadMessage = DiscussionMessageView;

type Reply =
  | { status: 'repos' }
  | ({ status: 'flux' } & ReplyProgress)
  // Leon répond déjà dans cette discussion (ou le flux s'est coupé, `coupee`) : la page relit la discussion
  // jusqu'à ce que cette réponse y soit.
  | { status: 'attente'; message: string; coupee: boolean }
  // Cette réponse est arrivée, mais la question envoyée pendant qu'elle courait n'a pas été écrite.
  | { status: 'non-envoyee' }
  // `retry` : la question que « Réessayer » renvoie (retryQuestion), ou null.
  | { status: 'indisponible'; questionGardee: boolean; retry: string | null }
  | { status: 'occupe'; retry: string | null }
  | { status: 'plafond' }
  | { status: 'session' }
  | { status: 'origine' }
  | { status: 'sans-modele' };

// Pendant une réponse commencée plus tôt : une relecture toutes les 2 s, pas plus longtemps que le serveur ne la
// laisse courir.
const WAIT_POLL_MS = 2000;
const WAIT_MAX_MS = DISCUSSION_TIMEOUT_MS + 10_000;

// La colonne des sources, ouverte ou fermée : ce navigateur s'en souvient.
const SOURCES_KEY = 'leon-sources';

// Avant le premier évènement : pas de libellé inventé, seulement l'indicateur d'attente.
const THINKING: Reply = { status: 'flux', text: '', citations: [], activity: null };

/** Le texte lu aux lecteurs d'écran une fois la réponse finie : sans les renvois ni les marques du Markdown. */
const spoken = (text: string) => text.replace(/\s?\[\d+\]|\*\*|`|^#+\s+/gm, '');

export function DiscussionThread({
  discussionId,
  title,
  history,
  initialMessages,
  modelAvailable,
  appOrigin,
}: {
  discussionId: string;
  title: string;
  /** Les discussions de la personne, pour « Historique ». */
  history: HistoryRow[];
  initialMessages: ThreadMessage[];
  modelAvailable: boolean;
  // L'adresse réglée pour Leon (BETTER_AUTH_URL) : la seule d'où la route accepte une question.
  appOrigin: string;
}) {
  const t = useTranslations('thread');
  const discussionsT = useTranslations('discussions');
  const viewT = useTranslations('discussionView');
  const activityLabel = (activity: ToolActivity | null) =>
    activity && viewT(`activity.${activity}`);
  // Ce que le lecteur d'écran annonce d'une réponse arrivée : sans les renvois, ses phrases fixes traduites.
  const spokenReply = (content: string) => {
    const { main, fixed, limit } = replyParts(content);
    return [fixed ? viewT(fixed) : spoken(main), limit ? viewT('limitNote') : '']
      .filter(Boolean)
      .join(' ');
  };
  const RESUMING = t('resuming');
  // Une discussion ouverte depuis la barre ou la page Discussions arrive avec sa question seule : Leon y répond
  // tout de suite.
  const [first] = initialMessages;
  const autoStart = modelAvailable && initialMessages.length === 1 && first?.role === 'user';
  const [messages, setMessages] = useState(initialMessages);
  const [reply, setReply] = useState<Reply>(
    !modelAvailable ? { status: 'sans-modele' } : autoStart ? THINKING : { status: 'repos' },
  );
  const [draft, setDraft] = useState('');
  const [fresh, setFresh] = useState<string | null>(null);
  const [sourcesOpen, setSourcesOpen] = useState(true);
  // relu une fois monté : la colonne se montre tout de suite comme on l'a laissée, sans se refermer sous les yeux
  const [sourcesRead, setSourcesRead] = useState(false);
  const [lit, setLit] = useState<{ id: string; n: number } | null>(null);
  const [focus, setFocus] = useState<string | null>(null);
  const sources = useSourcePanel();
  const router = useRouter();
  const bottom = useRef<HTMLDivElement>(null);
  const started = useRef(false);
  const arrived = useRef(false);
  // La réponse en cours a l'identifiant du message qui la remplacera : la réponse reste le même nœud.
  const replyId = useRef('');
  const busy = reply.status === 'flux' || reply.status === 'attente';
  const last = messages.at(-1);
  const waiting = last?.role === 'user' && reply.status === 'repos';

  function ask(message: string) {
    if (!busy) run(message);
  }

  const retry = (message: string): NoticeProps['action'] => ({
    label: t('retry'),
    icon: RotateCcw,
    onClick: () => ask(message),
  });

  function run(message: string) {
    const previous = messages.at(-1);
    // La question restée sans réponse est reposée telle quelle : le serveur ne la répète pas non plus.
    const repeated = previous?.role === 'user' && previous.content === message;
    const questionId = crypto.randomUUID();
    const answerId = crypto.randomUUID();
    replyId.current = answerId;
    if (!repeated) {
      setMessages((current) => [
        ...current,
        { id: questionId, role: 'user', content: message, citations: [], actions: [] },
      ]);
    }
    setReply(THINKING);
    readReply(discussionId, message, (progress) => setReply({ status: 'flux', ...progress }))
      .then((outcome) => {
        if (outcome.status === 'en-cours' || outcome.status === 'coupee') {
          setReply({ status: 'attente', message, coupee: outcome.status === 'coupee' });
          return;
        }
        if (outcome.status !== 'finie') {
          // Une question nouvelle que le serveur n'a pas écrite quitte la discussion et revient dans la saisie.
          if (!repeated && questionNotWritten(outcome)) {
            setMessages((current) => current.filter((item) => item.id !== questionId));
            setDraft((typed) => (typed.trim() === '' ? message : typed));
          }
          const retry = retryQuestion(outcome, message, { repeated });
          setReply(
            outcome.status === 'indisponible' || outcome.status === 'occupe'
              ? { ...outcome, retry }
              : outcome,
          );
          return;
        }
        const { content, citations, actions } = outcome;
        setMessages((current) => [
          ...current,
          { id: answerId, role: 'assistant', content, citations, actions },
        ]);
        setFresh(answerId);
        setReply({ status: 'repos' });
        // La page gardée par le navigateur (retour arrière) montrera aussi cette réponse.
        router.refresh();
        // L'outil, qui voit la source et le passage cité (le surligneur) : relus sous les droits du lecteur.
        if (citations.length > 0)
          citationDetailsAction(citations.map((c) => c.passageId))
            .then((details) =>
              setMessages((current) =>
                current.map((item) =>
                  item.id !== answerId
                    ? item
                    : {
                        ...item,
                        citations: item.citations.map((c) => ({
                          ...c,
                          ...details[c.passageId.toLowerCase()],
                        })),
                      },
                ),
              ),
            )
            .catch(() => {}); // sans détails, les numéros restent
      })
      .catch(() => setReply({ status: 'indisponible', questionGardee: false, retry: message }));
  }

  // Leon répond déjà dans cette discussion : la page la relit jusqu'à ce que cette réponse y soit, ou que le serveur
  // n'en ait plus en cours (elle a échoué), puis la montre telle qu'elle est. Une question envoyée entre-temps n'a
  // pas été écrite : elle revient dans la saisie. Après un flux coupé, une question absente n'a pas été écrite non
  // plus : elle revient dans la saisie.
  useEffect(() => {
    if (reply.status !== 'attente') return;
    const { message, coupee } = reply;
    const until = Date.now() + WAIT_MAX_MS;
    let stopped = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const check = () => {
      readDiscussionMessagesAction(discussionId)
        .then((read) => {
          if (stopped) return;
          if (read === null) {
            setReply({ status: 'indisponible', questionGardee: false, retry: message });
            return;
          }
          const current = read.messages;
          if (current.at(-1)?.role !== 'assistant' && read.replying && Date.now() < until) {
            timer = setTimeout(check, WAIT_POLL_MS);
            return;
          }
          setMessages(current);
          router.refresh();
          if (current.findLast((item) => item.role === 'user')?.content === message) {
            setReply({ status: 'repos' });
            return;
          }
          setDraft((typed) => (typed.trim() === '' ? message : typed));
          setReply(
            coupee
              ? { status: 'indisponible', questionGardee: false, retry: null }
              : { status: 'non-envoyee' },
          );
        })
        .catch(() => {
          if (!stopped) setReply({ status: 'indisponible', questionGardee: false, retry: message });
        });
    };
    check();
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [reply, discussionId, router]);

  useLayoutEffect(() => {
    try {
      if (localStorage.getItem(SOURCES_KEY) === '0') setSourcesOpen(false);
    } catch {} // stockage refusé : la colonne est ouverte
    setSourcesRead(true);
  }, []);

  // Une question envoyée, une réponse finie : la fin de la discussion vient en vue.
  // biome-ignore lint/correctness/useExhaustiveDependencies: suit le nombre de messages et l'état de la réponse
  useEffect(() => {
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    // à l'arrivée sur la page, la fin est là d'emblée : rien ne défile sous les yeux
    const smooth = arrived.current && !reduced;
    arrived.current = true;
    bottom.current?.scrollIntoView({ block: 'end', behavior: smooth ? 'smooth' : 'auto' });
  }, [messages.length, reply.status]);

  // Une seule fois, même quand React monte la page deux fois (mode développement). La page affichée peut être
  // ancienne (retour arrière du navigateur, rechargement à chaud) : la discussion est relue, et Leon ne répond que
  // si la question y est encore seule. Sinon, la page montre la discussion telle qu'elle est.
  // biome-ignore lint/correctness/useExhaustiveDependencies: au premier affichage seulement
  useEffect(() => {
    if (started.current || !autoStart) return;
    started.current = true;
    readDiscussionMessagesAction(discussionId)
      .then((read) => {
        const current = read?.messages;
        const [question] = current ?? [];
        if (current?.length === 1 && question?.role === 'user') return run(question.content);
        if (current) setMessages(current);
        setReply(
          current
            ? { status: 'repos' }
            : { status: 'indisponible', questionGardee: false, retry: first?.content ?? null },
        );
      })
      .catch(() =>
        setReply({ status: 'indisponible', questionGardee: false, retry: first?.content ?? null }),
      );
  }, []);

  const firstUserId = messages.find((message) => message.role === 'user')?.id;
  const streaming = reply.status === 'flux' || reply.status === 'attente';
  const liveKey = replyId.current || 'reponse-en-cours';
  const freshMessage = fresh ? messages.find((m) => m.id === fresh) : undefined;
  const announce =
    reply.status === 'attente'
      ? RESUMING
      : reply.status === 'flux'
        ? (activityLabel(reply.activity) ?? '')
        : freshMessage
          ? spokenReply(freshMessage.content)
          : '';

  // La question qui n'a pas été écrite est revenue dans la saisie : pas de « Réessayer », on la renvoie.
  let notice: { text: string; action?: NoticeProps['action']; warning?: boolean } | null = null;
  if (reply.status === 'indisponible')
    notice = {
      text: reply.questionGardee
        ? t('answerFailedKept')
        : reply.retry !== null
          ? t('answerFailed')
          : t('answerFailedDraft'),
      action: reply.retry !== null ? retry(reply.retry) : undefined,
    };
  else if (reply.status === 'occupe')
    notice = {
      text: t('tooMany'),
      action: reply.retry !== null ? retry(reply.retry) : undefined,
    };
  else if (reply.status === 'plafond') notice = { text: t('dailyCap') };
  else if (reply.status === 'session')
    notice = {
      text: t('sessionExpired'),
      action: (
        <Button asChild size="xs" icon={LogIn}>
          <Link href="/sign-in">{t('signInAgain')}</Link>
        </Button>
      ),
    };
  else if (reply.status === 'origine')
    notice = {
      text: t('wrongOrigin', { origin: appOrigin }),
      action: (
        <Button asChild size="xs" icon={ExternalLink}>
          <a href={`${appOrigin}/discussions/${encodeURIComponent(discussionId)}`}>
            {t('openAtAddress')}
          </a>
        </Button>
      ),
    };
  else if (reply.status === 'non-envoyee')
    notice = {
      text: t('alreadyReplying'),
    };
  else if (reply.status === 'sans-modele')
    notice = { text: discussionsT('modelUnavailable'), warning: true };
  else if (waiting && last)
    notice = {
      text: t('waitingForReply'),
      action: { label: t('requestReply'), icon: RotateCcw, onClick: () => ask(last.content) },
    };

  // La colonne des sources : celles de la réponse dont on vient d'ouvrir un renvoi, sinon de la dernière réponse
  // sourcée. Ouverte ou fermée, comme on l'a laissée (ce navigateur s'en souvient).
  const answers = messages.filter((m) => m.role === 'assistant' && m.citations.length > 0);
  const shownAnswer = answers.find((m) => m.id === focus) ?? answers.at(-1);
  const toggleSources = () => {
    const next = !sourcesOpen;
    setSourcesOpen(next);
    try {
      localStorage.setItem(SOURCES_KEY, next ? '1' : '0');
    } catch {} // stockage refusé : la colonne reste comme elle est jusqu'au départ de la page
  };
  // Un renvoi cliqué : la colonne s'ouvre sur sa réponse et appuie sa source ; sans colonne (fenêtre étroite),
  // l'original s'ouvre dans le panneau.
  const cite = (messageId: string, content: string) => (c: CitationView) => {
    if (!isDesktop()) return openOriginal(content)(c);
    setFocus(messageId);
    setLit({ id: messageId, n: c.n });
    if (!sourcesOpen) toggleSources();
    requestAnimationFrame(() =>
      document
        .querySelector(`[data-source="${c.n}"]`)
        ?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }),
    );
  };
  // le panneau marque les mots que la réponse a pris à la source, comme la réponse elle-même
  const openOriginal = (content: string) => (c: CitationView) => {
    const { main, fixed } = replyParts(content);
    sources.open({
      ...panelSource(c),
      used: main && !fixed ? citingSentences(main, c.n) : undefined,
    });
  };

  return (
    // Une page pleine (maquette du 02/12) : l'en-tête, le fil qui défile au-dessus du champ, et la colonne des sources
    // à droite, qui s'ouvre et se ferme.
    <div data-page="pleine" className="flex h-full flex-col">
      <DiscussionHeader
        rows={history}
        current={discussionId}
        title={title}
        sources={sourcesOpen}
        onSources={toggleSources}
      />
      <div className="flex min-h-0 flex-1">
        <div className="relative flex min-h-0 min-w-0 flex-1 flex-col">
          <div className="relative min-h-0 flex-1 overflow-y-auto px-12 pt-10 max-shell:px-4 max-shell:pt-6">
            {/* Une question et sa réponse se tiennent (32 px) ; la question suivante prend ses distances (48 px). */}
            <ol
              aria-label={t('messages')}
              aria-busy={busy}
              className="mx-auto grid max-w-[680px] grid-cols-[minmax(0,1fr)] pb-8"
            >
              {messages.map((message, index) => (
                <li
                  key={message.id}
                  className={cn(index > 0 && (message.role === 'user' ? 'mt-12' : 'mt-8'))}
                >
                  {message.role === 'user' ? (
                    <UserBubble
                      content={shortBriefQuestion(message.content) ?? message.content}
                      seeds={message.id === firstUserId ? message.citations : []}
                      onOpen={sources.open}
                      fresh={index === messages.length - 1 && busy}
                    />
                  ) : (
                    <LeonCard
                      content={message.content}
                      citations={message.citations}
                      fresh={message.id === fresh}
                      lit={lit?.id === message.id ? lit.n : null}
                      onLit={(n) => setLit(n === null ? null : { id: message.id, n })}
                      onCite={cite(message.id, message.content)}
                    >
                      {message.actions.length > 0 && (
                        <div className="mt-7 grid gap-3">
                          {message.actions.map((action) => (
                            <ActionCard key={action.id} action={action} />
                          ))}
                        </div>
                      )}
                    </LeonCard>
                  )}
                </li>
              ))}
              {streaming && (
                <li key={liveKey} className="mt-8">
                  <LeonCard
                    content=""
                    citations={[]}
                    live={
                      reply.status === 'attente'
                        ? { activity: RESUMING, text: '' }
                        : { activity: activityLabel(reply.activity), text: reply.text }
                    }
                  />
                </li>
              )}
            </ol>

            <p className="sr-only" role="status" aria-live="polite">
              {announce}
            </p>
            {/* Sous le dernier message : la fin de la discussion vient en vue au-dessus du champ. */}
            <div ref={bottom} />
          </div>

          <Composer
            value={draft}
            setValue={setDraft}
            disabled={reply.status === 'sans-modele'}
            busy={busy}
            onSend={(message) => ask(message)}
            below={
              notice && (
                <Notice
                  tone={notice.warning ? 'warning' : 'neutral'}
                  // présente dès l'arrivée : pas annoncée ; une issue de réponse l'est
                  live={notice.warning ? undefined : waiting ? 'status' : 'alert'}
                  action={notice.action}
                >
                  {notice.text}
                </Notice>
              )
            }
          />
        </div>
        <SourcesAside
          key={sourcesRead ? 'lue' : 'defaut'}
          open={sourcesOpen && !!shownAnswer}
          citations={shownAnswer?.citations ?? []}
          lit={lit && lit.id === shownAnswer?.id ? lit.n : null}
          onLit={(n) => shownAnswer && setLit(n === null ? null : { id: shownAnswer.id, n })}
          onOpen={(c) => shownAnswer && openOriginal(shownAnswer.content)(c)}
        />
      </div>
      {sources.panel}
    </div>
  );
}
