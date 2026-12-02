'use client';

import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { useEffect, useRef, useState } from 'react';
import { websitePagesAction } from '@/app/(onboarding)/welcome/actions';
import { Button } from '@/components/verre/ui/button';
import { cn } from '@/lib/verre/cn';
import { useInstant } from '@/lib/verre/instant';
import { nb } from '@/lib/verre/nb';
import { Converge, SEND_MS } from './converge';
import { siteItem } from './preview';

// La première feuille part quand les traits sont tracés, les suivantes à 180 ms d'écart.
const FIRST_SEND = 900;
const SEND_GAP = 180;
// La lecture du site se redemande toutes les 1,5 s, 30 s au plus ; deux réponses identiques après une page : c'est lu.
const POLL_MS = 1500;
const POLLS_MAX = 20;

/** Une page du site et le moment de son départ, compté depuis l'apparition de sa feuille. */
type Sent = { path: string; delay: number };

/**
 * L'écran de fin de l'onboarding : une feuille au centre optique de la fenêtre. En tête, sur une bande de bureau, ce
 * que Leon lit déjà : chaque outil branché, un trait jusqu'à son point, tracé une fois. Le site donné à l'étape 1
 * (`website`) : ses pages déjà rangées (`pages`) partent l'une après l'autre le long de son trait jusqu'au point, et
 * se posent dessous ; tant que la lecture se fait, l'écran redemande où elle en est. Quand la dernière est arrivée,
 * « C'est prêt » se surligne en vert. Sans outil ni site, le logo se trace seul et un second bouton mène à Connexions.
 */
export function DoneStep({
  reading = [],
  website = null,
  pages = [],
}: {
  reading?: { id: string; label: string }[];
  website?: string | null;
  pages?: string[];
}) {
  const t = useTranslations('onboarding.done');
  const instant = useInstant();
  const empty = reading.length === 0;
  const [sent, setSent] = useState<Sent[]>(() =>
    pages.map((path, k) => ({ path, delay: FIRST_SEND + k * SEND_GAP })),
  );
  // Le départ de la dernière feuille, compté depuis l'arrivée sur l'écran : les suivantes partent après elle.
  const lastSend = useRef(pages.length > 0 ? FIRST_SEND + (pages.length - 1) * SEND_GAP : 0);
  const born = useRef(0);
  const [settled, setSettled] = useState(!website || pages.length >= 8);
  const [lit, setLit] = useState(false);

  useEffect(() => {
    born.current = performance.now();
  }, []);

  useEffect(() => {
    if (settled) return;
    let stopped = false;
    let timer = 0;
    let polls = 0;
    let last = pages.length;
    let still = 0;
    const poll = async () => {
      const next = await websitePagesAction().catch(() => null);
      if (stopped) return;
      polls += 1;
      if (next) {
        setSent((current) => {
          const fresh = next.filter((path) => !current.some((page) => page.path === path));
          if (fresh.length === 0) return current;
          const now = performance.now() - born.current;
          const from = Math.max(now, lastSend.current + SEND_GAP);
          lastSend.current = from + (fresh.length - 1) * SEND_GAP;
          return [
            ...current,
            ...fresh.map((path, k) => ({ path, delay: from - now + k * SEND_GAP })),
          ];
        });
        still = next.length === last ? still + 1 : 0;
        last = next.length;
      }
      if ((last > 0 && still >= 2) || last >= 8 || polls >= POLLS_MAX) setSettled(true);
      else timer = window.setTimeout(poll, POLL_MS);
    };
    timer = window.setTimeout(poll, POLL_MS);
    return () => {
      stopped = true;
      window.clearTimeout(timer);
    };
  }, [settled, pages.length]);

  // « C'est prêt » se surligne quand la dernière feuille est arrivée (tout de suite, sans animation).
  useEffect(() => {
    if (!settled) return;
    const arrived = sent.length > 0 ? lastSend.current + SEND_MS : FIRST_SEND - 260;
    const wait = instant ? 0 : Math.max(0, arrived + 120 - (performance.now() - born.current));
    const timer = window.setTimeout(() => setLit(true), wait);
    return () => window.clearTimeout(timer);
  }, [settled, sent.length, instant]);

  return (
    <div className="door-sheet mx-auto mt-[max(3vh,calc(50dvh-320px))] w-full max-w-[560px] overflow-hidden rounded-card border border-line bg-sheet shadow-lift">
      <div className="grid place-items-center border-b border-line bg-desk px-8 py-8 max-[599px]:px-5 max-[599px]:py-6">
        <Converge
          className="ob-conv--done"
          items={[
            ...(website
              ? [
                  {
                    ...siteItem(true),
                    pages: sent.map((page) => ({ key: page.path, at: page.delay })),
                  },
                ]
              : []),
            ...reading.map((tool) => ({ id: tool.id, on: true })),
          ]}
          drawn
        />
      </div>
      <div className="door-stagger grid justify-items-start gap-4 p-8 max-[599px]:px-5 max-[599px]:py-6">
        <h1 className="text-h1 font-semibold tracking-[-0.02em] text-fg">
          <span className={cn('mark', lit && 'is-on')}>{t('title')}</span>
        </h1>
        {/* Avec un site et aucun outil, la phrase du site remplace « rien n'est branché » : Leon lit déjà quelque chose. */}
        {(!empty || !website) && (
          <p className="text-title text-pretty text-muted">{nb(t(empty ? 'leadEmpty' : 'lead'))}</p>
        )}
        {website && (
          <div className="grid min-w-0 gap-2.5">
            <p className="text-title text-pretty text-muted">
              {nb(t('website', { site: website }))}
            </p>
            {sent.length > 0 && (
              <ul aria-label={t('pagesLabel', { site: website })} className="ob-pages">
                {sent.map((page, k) => (
                  <li
                    key={page.path}
                    className={`c${(k % 4) + 1}`}
                    style={{ animationDelay: `${page.delay + SEND_MS - 120}ms` }}
                  >
                    <span>{page.path}</span>
                  </li>
                ))}
              </ul>
            )}
            <p role="status" className="min-h-5 text-label text-muted">
              {lit && sent.length > 0 ? (
                t('pagesRead', { count: sent.length })
              ) : !settled && sent.length === 0 ? (
                <span className="mark is-working">{t('readingSite', { site: website })}</span>
              ) : null}
            </p>
          </div>
        )}
        {!empty && (
          <ul aria-label={t('sources')} className="sr-only">
            {reading.map((tool) => (
              <li key={tool.id}>{tool.label}</li>
            ))}
          </ul>
        )}
        <div className="mt-1 flex flex-wrap items-center gap-2">
          <Button asChild variant="primary" className="h-10">
            <Link href="/discussions">{t('openChat')}</Link>
          </Button>
          {empty && (
            <Button asChild variant="quiet">
              <Link href="/connections">{t('connect')}</Link>
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}
