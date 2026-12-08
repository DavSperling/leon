'use client';

import { ArrowUpRight, RotateCcw } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useLocale, useTranslations } from 'next-intl';
import { useEffect, useState } from 'react';
import { prepareBriefAction } from '@/app/(app)/brief-actions';
import { readDiscussionMessagesAction } from '@/app/(app)/discussions/actions';
import type { ToolActivity } from '@/components/discussion/message-segments';
import { type ReplyProgress, readReply } from '@/components/discussion/read-reply';
import { Button, EmptyState, Notice, SidePanel, Skeleton, ToolLogo } from '@/components/verre';
import { LeonCard, type Live } from '@/components/verre/discussions/messages';
import type { RendezVous } from '@/lib/agenda';
import { briefKey, whenLabel } from '@/lib/brief';
import { type CitationView, DISCUSSION_TIMEOUT_MS } from '@/lib/discussion-events';
import { PROVIDER_LABELS } from '@/lib/providers';
import { cn } from '@/lib/verre';
import { answerBrief, type BriefDeps, type BriefRun, runBrief } from './brief-run';

// La grande fenêtre d'un brief, ouverte par « Voir » (la fenêtre en bas à droite) ou depuis « Cette semaine » : la
// première réponse de la discussion du brief et ses sources, comme Discussions. « Continuer la discussion » y mène ;
// « Refaire » en commence une nouvelle, liée au rendez-vous (l'ancienne reste dans les discussions).

/** Préparer, pour la fenêtre et la grande fenêtre : l'action, la route des discussions, une pause. */
export const BRIEF_DEPS: BriefDeps = {
  prepare: prepareBriefAction,
  read: readReply,
  wait: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
};

// Une réponse commencée ailleurs : relue toutes les 2 s, pas plus longtemps que le serveur ne la laisse courir.
const POLL_MS = 2000;
const WAIT_MAX_MS = DISCUSSION_TIMEOUT_MS + 10_000;

type View =
  | { kind: 'loading' }
  | { kind: 'ready'; content: string; citations: CitationView[] }
  | { kind: 'waiting'; question: string | null }
  | { kind: 'failed'; question: string | null }
  | { kind: 'gone' }
  | { kind: 'error' }
  | { kind: 'live'; live: Live };

async function readBrief(discussionId: string): Promise<View> {
  const found = await readDiscussionMessagesAction(discussionId).catch(() => undefined);
  if (found === undefined) return { kind: 'error' };
  if (found === null) return { kind: 'gone' };
  const answer = found.messages.find((m) => m.role === 'assistant');
  if (answer) return { kind: 'ready', content: answer.content, citations: answer.citations };
  const question = found.messages.find((m) => m.role === 'user')?.content ?? null;
  return found.replying ? { kind: 'waiting', question } : { kind: 'failed', question };
}

const toolName = (kind: string) =>
  Object.hasOwn(PROVIDER_LABELS, kind)
    ? PROVIDER_LABELS[kind as keyof typeof PROVIDER_LABELS]
    : kind;

export function BriefPanel({
  rendezVous,
  discussionId,
  open,
  onOpenChange,
}: {
  rendezVous: RendezVous;
  discussionId: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const t = useTranslations('brief');
  const viewT = useTranslations('discussionView');
  const locale = useLocale();
  const router = useRouter();
  // La discussion montrée : celle du rendez-vous, puis celle que « Refaire » a commencée.
  const [shown, setShown] = useState(discussionId);
  const [view, setView] = useState<View>({ kind: 'loading' });
  const [reload, setReload] = useState(0);
  const [working, setWorking] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [lit, setLit] = useState<number | null>(null);

  useEffect(() => setShown(discussionId), [discussionId]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: `reload` relit la même discussion
  useEffect(() => {
    if (!open) return;
    let stop = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const since = Date.now();
    const load = async () => {
      const next = await readBrief(shown);
      if (stop) return;
      if (next.kind === 'waiting' && Date.now() - since > WAIT_MAX_MS) {
        setView({ kind: 'failed', question: next.question });
        return;
      }
      setView(next);
      if (next.kind === 'waiting') timer = setTimeout(load, POLL_MS);
    };
    // la réponse qui vient de s'écrire reste à l'écran jusqu'à sa relecture
    setView((v) => (v.kind === 'live' ? v : { kind: 'loading' }));
    void load();
    return () => {
      stop = true;
      clearTimeout(timer);
    };
  }, [open, shown, reload]);

  const onProgress = (progress: ReplyProgress) =>
    setView({
      kind: 'live',
      live: {
        activity: progress.activity ? viewT(`activity.${progress.activity as ToolActivity}`) : null,
        text: progress.text,
      },
    });

  async function run(start: () => Promise<BriefRun>) {
    setWorking(true);
    setNotice(null);
    setView({ kind: 'live', live: { activity: null, text: '' } });
    const result = await start().catch(
      (): BriefRun => ({ status: 'echec', reason: 'echec', retry: null }),
    );
    setWorking(false);
    if (result.status === 'pret') setShown(result.discussionId);
    else {
      // rien de neuf à montrer : la relecture remet le brief d'avant, ou la discussion qui n'a pas abouti
      if (result.retry) setShown(result.retry.discussionId);
      setNotice(t(`failure.${result.reason}`));
      setView({ kind: 'loading' });
    }
    setReload((n) => n + 1);
    // le calendrier et les discussions récentes
    router.refresh();
  }

  const redo = () => run(() => runBrief(briefKey(rendezVous), BRIEF_DEPS, onProgress));
  const retry = (question: string) =>
    run(() => answerBrief(shown, question, BRIEF_DEPS, onProgress));

  // « Jeudi 10 décembre, 14 h 30 » : la majuscule s'écrit ici, ::first-letter ne prend pas un texte en ligne
  const when = whenLabel(rendezVous.debut, locale);
  const sub = [
    when.charAt(0).toLocaleUpperCase(locale) + when.slice(1),
    rendezVous.avec && t('with', { names: rendezVous.avec }),
  ]
    .filter(Boolean)
    .join(' · ');

  return (
    <SidePanel
      wide
      open={open}
      onOpenChange={onOpenChange}
      title={rendezVous.titre}
      sub={sub}
      picture={<ToolLogo kind={rendezVous.outil} size={44} />}
      className="w-[min(760px,calc(100vw-2*var(--inset)))] rounded-[22px]"
      foot={
        <>
          <Button asChild variant="primary" size="sm">
            <Link href={`/discussions/${shown}`} onClick={() => onOpenChange(false)}>
              {t('panel.continue')}
            </Link>
          </Button>
          <Button size="sm" icon={RotateCcw} loading={working} onClick={redo}>
            {t('panel.redo')}
          </Button>
          {rendezVous.lien && (
            <Button asChild variant="quiet" size="sm" className="ml-auto">
              <a href={rendezVous.lien} target="_blank" rel="noreferrer">
                {t('panel.open', { tool: toolName(rendezVous.outil) })}
                <ArrowUpRight aria-hidden="true" strokeWidth={1.8} />
              </a>
            </Button>
          )}
        </>
      }
    >
      {notice && (
        <Notice tone="warning" live="status" className="mb-6">
          {notice}
        </Notice>
      )}
      {view.kind === 'loading' && (
        <div role="status" className="flex gap-4">
          <span className="sr-only">{t('panel.loading')}</span>
          <span aria-hidden="true" className="size-9 shrink-0 rounded-xl bg-selected" />
          <div className="grid flex-1 gap-3 pt-2">
            <Skeleton className="h-3 w-11/12" />
            <Skeleton className="h-3 w-4/5" />
            <Skeleton className="h-3 w-2/3" />
          </div>
        </div>
      )}
      {(view.kind === 'waiting' || view.kind === 'live') && (
        <LeonCard
          content=""
          citations={[]}
          live={{
            activity: (view.kind === 'live' && view.live.activity) || t('panel.waiting'),
            text: view.kind === 'live' ? view.live.text : '',
          }}
        />
      )}
      {view.kind === 'ready' && (
        <>
          <LeonCard
            content={view.content}
            citations={view.citations}
            lit={lit}
            onLit={setLit}
            onCite={(c) => {
              if (c.url) window.open(c.url, '_blank', 'noopener,noreferrer');
            }}
          />
          <BriefSources citations={view.citations} lit={lit} onLit={setLit} />
        </>
      )}
      {view.kind === 'failed' && (
        <div className="grid justify-items-start gap-1">
          <p className="text-title font-semibold">{t('failure.echec')}</p>
          {view.question && (
            <Button
              size="sm"
              icon={RotateCcw}
              loading={working}
              className="mt-3"
              onClick={() => view.question && retry(view.question)}
            >
              {t('retry')}
            </Button>
          )}
        </div>
      )}
      {view.kind === 'gone' && <EmptyState bare title={t('panel.gone')} />}
      {view.kind === 'error' && (
        <Notice
          tone="error"
          live="alert"
          action={{ label: t('retry'), onClick: () => setReload((n) => n + 1) }}
        >
          {t('panel.loadFailed')}
        </Notice>
      )}
    </SidePanel>
  );
}

/** Les sources du brief, sous la réponse : son numéro, son outil, son titre ; un lien ouvre l'original. */
function BriefSources({
  citations,
  lit,
  onLit,
}: {
  citations: CitationView[];
  lit: number | null;
  onLit: (n: number | null) => void;
}) {
  const t = useTranslations('brief');
  const viewT = useTranslations('discussionView');
  const agendaT = useTranslations('welcome.agenda');
  if (citations.length === 0) return null;
  return (
    <section aria-labelledby="brief-sources" className="mt-10 border-t border-line pt-6">
      <h3 id="brief-sources" className="mb-2 text-[13px] font-semibold">
        {t('panel.sources')}
      </h3>
      <ol>
        {citations.map((c) => {
          const on = lit === c.n;
          const row = 'flex items-center gap-3 rounded-lg px-2 py-2 -mx-2';
          const inner = (
            <>
              <span
                className={cn(
                  'flex size-[22px] shrink-0 items-center justify-center rounded-md text-[12px] font-semibold tabular-nums transition-colors',
                  on ? 'bg-ink text-on-ink' : 'bg-selected text-muted',
                )}
              >
                {c.n}
              </span>
              {c.kind && <ToolLogo kind={c.kind} size={18} />}
              <span className="min-w-0 flex-1 truncate text-ui font-medium text-fg">
                {c.title?.trim() || viewT('untitled')}
              </span>
              {c.url && (
                <ArrowUpRight
                  aria-hidden="true"
                  strokeWidth={1.8}
                  className="size-3.5 shrink-0 text-icon"
                />
              )}
            </>
          );
          return (
            <li key={c.n} onPointerEnter={() => onLit(c.n)} onPointerLeave={() => onLit(null)}>
              {c.url ? (
                <a
                  href={c.url}
                  target="_blank"
                  rel="noreferrer"
                  onFocus={() => onLit(c.n)}
                  onBlur={() => onLit(null)}
                  className={cn(row, 'transition-colors hover:bg-desk', on && 'bg-desk')}
                >
                  {inner}
                  <span className="sr-only">{agendaT('newTab')}</span>
                </a>
              ) : (
                <div className={cn(row, on && 'bg-desk')}>{inner}</div>
              )}
            </li>
          );
        })}
      </ol>
    </section>
  );
}
