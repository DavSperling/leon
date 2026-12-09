'use client';

import { AnimatePresence, motion, useInView } from 'motion/react';
import { useLocale, useTranslations } from 'next-intl';
import { type CSSProperties, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import type { ProviderId } from '@/capture/turn';
import { Logo } from '@/components/verre/shell/brand';
import { cn } from '@/lib/verre/cn';
import { useInstant } from '@/lib/verre/instant';
import { ArrowLink, Container, CtaLink, ToolLogo } from '../parts';
import { type Copy, copyFor, type Scenario } from './copy';
import { Avatar, CheckIcon, EASE, Fictif, Flag, Land } from './marks';

// La suite de l'accueil : le motif de la tempête revient en CSS 3D. Les lignes du point du matin, le brouillon et les
// deux champs du prix se posent comme des feuilles ; les outils sont des feuilles éparses qui se rangent au survol.

/* ------------------------------------------------------------------ */
/* La suite préparée : le point du matin, et l'action prête             */
/* ------------------------------------------------------------------ */

function Morning({
  copy,
  show,
  pick,
  onPick,
}: {
  copy: Copy;
  show: boolean;
  pick: number;
  onPick: (i: number) => void;
}) {
  const { kalia, t } = copy;
  return (
    <div data-ui className="rounded-[22px] bg-card p-5 sm:p-7">
      <div className="flex items-center gap-2.5">
        <Logo className="size-5" />
        <span className="flex-1 text-[14px] font-semibold">{t.morning}</span>
        <Fictif>{t.fictional}</Fictif>
      </div>
      <p className="mt-5 text-[26px] font-semibold tracking-[-0.025em]">{kalia.morning.greeting}</p>
      <ul className="mt-4 flex flex-col gap-2.5">
        {kalia.morning.items.map((it, i) => {
          const on = pick === i;
          return (
            <li key={it.n}>
              <Land show={show} i={i}>
                <button
                  type="button"
                  onClick={() => onPick(i)}
                  aria-pressed={on}
                  className={cn(
                    'group flex w-full items-start gap-3 rounded-[14px] p-4 text-left transition-colors duration-200 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink',
                    on ? 'bg-paper' : 'bg-paper/45 hover:bg-paper',
                  )}
                >
                  <Flag n={it.n} className="mt-0.5" />
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center gap-2 text-[13px] text-muted">
                      <ToolLogo id={it.tool} size={16} />
                      {it.team}
                    </span>
                    <span className="mt-1 block text-pretty text-[16px] leading-[1.45]">
                      {it.text}
                    </span>
                    <span
                      className={cn(
                        'mt-2.5 inline-flex h-9 items-center gap-1.5 rounded-full px-4 text-[14px] font-medium transition-colors',
                        on
                          ? 'bg-ink text-on-ink'
                          : 'bg-card text-fg group-hover:bg-ink group-hover:text-on-ink',
                      )}
                    >
                      {it.act}
                      <span aria-hidden="true">→</span>
                    </span>
                  </span>
                </button>
              </Land>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

/* L'action préparée, comme dans le produit : « Envoyer » ouvre le bandeau, avec trois secondes pour annuler */
function Draft({ copy, sc, show }: { copy: Copy; sc: Scenario; show: boolean }) {
  const { t } = copy;
  const instant = useInstant();
  const a = sc.action;
  const [state, setState] = useState<'draft' | 'sending' | 'sent'>('draft');
  useEffect(() => {
    if (state === 'draft') return;
    const id = setTimeout(
      () => setState(state === 'sending' ? 'sent' : 'draft'),
      state === 'sending' ? 3000 : 2200,
    );
    return () => clearTimeout(id);
  }, [state]);
  return (
    <Land show={show} i={1}>
      <div data-ui className="relative flex flex-col overflow-hidden rounded-[22px] bg-card">
        <div className="flex items-center gap-2.5 px-5 pt-5 pb-1 sm:px-7 sm:pt-7">
          <Logo className="size-5" />
          <span className="min-w-0 flex-1 truncate text-[14px] font-semibold">{a.label}</span>
          <Fictif>{t.fictional}</Fictif>
        </div>
        <div className="flex flex-col p-5 sm:p-7">
          <div className="flex items-center gap-2.5 text-[15px]">
            <Avatar label={a.to} i={3} size={32} />
            <span className="text-muted">{a.send ? t.to : t.for}</span>
            <span className="min-w-0 truncate font-semibold">{a.to}</span>
          </div>
          <p className="mt-5 text-pretty text-[17px] leading-[1.6]">{a.text}</p>
          <div
            className={cn(
              'flex flex-wrap items-center gap-2 pt-7 pb-2 transition-opacity duration-200',
              state !== 'draft' && 'opacity-0',
            )}
            inert={state !== 'draft'}
          >
            <button
              type="button"
              // « Envoyer » laisse 3 secondes pour annuler ; un brief s'ouvre tout de suite
              onClick={() => setState(a.send ? 'sending' : 'sent')}
              className="h-11 rounded-full bg-ink px-6 text-[15px] font-medium text-on-ink transition-[background-color,transform] duration-150 hover:bg-accent-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink active:scale-[.97]"
            >
              {a.button}
            </button>
            <span className="ml-auto text-[14px] text-muted">{a.send ? t.noClick : t.ready}</span>
          </div>
        </div>
        <AnimatePresence>
          {state !== 'draft' && (
            <motion.div
              initial={instant ? { opacity: 0 } : { y: '100%' }}
              animate={{ y: 0, opacity: 1 }}
              exit={instant ? { opacity: 0 } : { y: '100%', transition: { duration: 0.2 } }}
              transition={{ duration: instant ? 0 : 0.35, ease: EASE }}
              className="absolute inset-x-0 bottom-0 bg-ink text-on-ink"
              role="status"
            >
              <div className="flex h-[58px] items-center gap-3 px-5 text-[15px] sm:px-7">
                <CheckIcon className="size-3.5 shrink-0" />
                <span className="min-w-0 flex-1 truncate">
                  {a.send ? t.sent(a.kind, a.to) : t.opened(a.kind, a.to)}
                </span>
                {state === 'sending' && (
                  <button
                    type="button"
                    onClick={() => setState('draft')}
                    className="font-medium underline decoration-on-ink/40 underline-offset-4 transition-colors hover:decoration-on-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-on-ink"
                  >
                    {t.undo}
                  </button>
                )}
              </div>
              {state === 'sending' && (
                <motion.div
                  className="h-[3px] origin-left bg-f1"
                  initial={{ scaleX: 1 }}
                  animate={{ scaleX: 0 }}
                  transition={{ duration: 3, ease: 'linear' }}
                />
              )}
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </Land>
  );
}

export function Suite() {
  const copy = copyFor(useLocale());
  const [pick, setPick] = useState(0);
  const ref = useRef<HTMLDivElement>(null);
  const show = useInView(ref, { once: true, margin: '-140px' });
  const sc = copy.kalia.scenarios[pick] as Scenario;
  return (
    <section className="s-sec overflow-x-clip" aria-labelledby="tempete-suite">
      <Container>
        <div className="s-grid s-head s-rv">
          <h2 id="tempete-suite" className="s-h2">
            {copy.t.next}
          </h2>
          <p className="s-lead">{copy.t.nextLead}</p>
        </div>
        <div
          ref={ref}
          className="mt-12 grid grid-cols-1 gap-5 lg:mt-16 lg:grid-cols-[1.08fr_.92fr] lg:items-start lg:gap-6"
          style={{ perspective: 1200 }}
        >
          <Morning copy={copy} show={show} pick={pick} onPick={setPick} />
          <Draft key={sc.id} copy={copy} sc={sc} show={show} />
        </div>
      </Container>
    </section>
  );
}

/* ------------------------------------------------------------------ */
/* Les outils : des feuilles éparses qui se rangent au survol           */
/* ------------------------------------------------------------------ */

const TOOLS: (readonly [ProviderId, string])[] = [
  ['gmail', 'Gmail'],
  ['outlook', 'Outlook'],
  ['slack', 'Slack'],
  ['teams', 'Teams'],
  ['drive', 'Google Drive'],
  ['onedrive', 'OneDrive'],
  ['hubspot', 'HubSpot'],
  ['notion', 'Notion'],
  ['linear', 'Linear'],
  ['github', 'GitHub'],
  ['fathom', 'Fathom'],
  ['trello', 'Trello'],
  ['whatsapp', 'WhatsApp'],
];
// éparses : centre (% de la zone) et rotation, posées à la main pour se chevaucher un peu ; la dernière est l'agenda
const LOOSE: [number, number, number][] = [
  [16, 20, -12],
  [41, 13, 7],
  [67, 22, -5],
  [88, 12, 14],
  [27, 45, 9],
  [55, 41, -16],
  [80, 47, 6],
  [11, 68, -7],
  [38, 72, 13],
  [63, 66, -9],
  [86, 76, 18],
  [21, 90, 5],
  [50, 90, -13],
  [73, 92, 8],
];

function AgendaIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" className="size-full">
      <rect
        x="3"
        y="4.5"
        width="18"
        height="16.5"
        rx="3"
        fill="#fff"
        stroke="#0f0f0d"
        strokeWidth="1.6"
      />
      <path d="M3 9.5h18" stroke="#0f0f0d" strokeWidth="1.6" />
      <path d="M8 3v3.5M16 3v3.5" stroke="#0f0f0d" strokeWidth="1.6" strokeLinecap="round" />
      <rect x="7" y="12.5" width="4" height="3.5" rx="1" fill="#ff6fb0" />
    </svg>
  );
}

const subscribeNone = () => () => {};
/** Une requête média lue une fois dans le navigateur (le serveur rend la version large, à la souris). */
const useMatch = (q: string) =>
  useSyncExternalStore(
    subscribeNone,
    () => matchMedia(q).matches,
    () => false,
  );

export function Outils() {
  const { t } = copyFor(useLocale());
  const ref = useRef<HTMLDivElement>(null);
  const inView = useInView(ref, { margin: '-160px' });
  const [hover, setHover] = useState(false);
  const touch = useMatch('(hover: none)');
  const small = useMatch('(max-width: 639px)');
  const cols = small ? 3 : 4;
  const tools = [...TOOLS, ['agenda', t.agenda] as const];
  const rows = Math.ceil(tools.length / cols);
  // au doigt, pas de survol : les feuilles se rangent quand la composition arrive à l'écran
  const tidy = hover || (touch && inView);
  return (
    <section className="s-sec" aria-labelledby="tempete-outils">
      <Container className="grid grid-cols-1 items-center gap-10 lg:grid-cols-[.8fr_1.2fr] lg:gap-16">
        <div className="s-rv">
          <h2 id="tempete-outils" className="s-h2">
            {t.tools}
          </h2>
          <p className="s-lead mt-5 max-w-[34em]">{t.toolsLead}</p>
          <ArrowLink href="/connectors" className="mt-6">
            {t.toolsLink}
          </ArrowLink>
        </div>
        <div
          ref={ref}
          onPointerEnter={(e) => e.pointerType === 'mouse' && setHover(true)}
          onPointerLeave={() => setHover(false)}
          className="relative aspect-[4/5] w-full rounded-[28px] bg-paper-2 sm:aspect-[16/11]"
        >
          <ul aria-label={t.toolsLabel} className="absolute inset-[5%]">
            {tools.map(([id, name], i) => {
              const [x0, ly, lr] = LOOSE[i] ?? [50, 50, 0];
              const lx = small ? Math.min(82, Math.max(18, x0)) : x0;
              const col = i % cols;
              const row = Math.floor(i / cols);
              const style: CSSProperties = {
                left: `${tidy ? (100 / cols) * (col + 0.5) : lx}%`,
                top: `${tidy ? (100 / rows) * (row + 0.5) : ly}%`,
                transform: `translate(-50%,-50%) rotate(${tidy ? 0 : lr}deg)`,
                transitionTimingFunction: 'cubic-bezier(.16,1,.3,1)',
                transitionDelay: `${(tidy ? i : tools.length - 1 - i) * 22}ms`,
                zIndex: tidy ? 1 : i % 5,
              };
              return (
                <li
                  key={id}
                  className="absolute w-[31%] transition-[left,top,transform] duration-700 sm:w-[23%]"
                  style={style}
                >
                  <div className="flex aspect-[1.6] flex-col justify-between rounded-[5px] bg-card p-[7%] sm:p-[9%] dark:bg-[var(--s-desk-3)]">
                    <span className="size-[30%] min-h-6 min-w-6">
                      {id === 'agenda' ? (
                        <AgendaIcon />
                      ) : (
                        <ToolLogo id={id} size={40} className="!size-full" />
                      )}
                    </span>
                    <span className="truncate text-[12px] font-medium leading-tight sm:text-[15px]">
                      {name}
                    </span>
                  </div>
                </li>
              );
            })}
          </ul>
        </div>
      </Container>
    </section>
  );
}

/* ------------------------------------------------------------------ */
/* Le prix : deux champs qui se posent et se touchent                    */
/* ------------------------------------------------------------------ */

// le champ rose garde l'encre du thème clair, même en sombre : du texte noir sur le surligneur
const ON_PINK = {
  '--ink': '#0f0f0d',
  '--on-ink': '#ffffff',
  '--accent-hover': '#2b2b27',
  '--text': '#0f0f0d',
} as CSSProperties;

export function Prix() {
  const { t } = copyFor(useLocale());
  const cta = useTranslations('site.cta');
  const ref = useRef<HTMLDivElement>(null);
  const show = useInView(ref, { once: true, margin: '-120px' });
  return (
    <section className="s-sec overflow-x-clip" aria-labelledby="tempete-prix">
      <Container>
        <div
          ref={ref}
          className="grid grid-cols-1 lg:grid-cols-[5fr_7fr]"
          style={{ perspective: 1400 }}
        >
          <Land show={show} className="flex">
            <div
              style={ON_PINK}
              className="flex min-h-[300px] w-full flex-col justify-between gap-10 rounded-t-[28px] bg-f1 p-7 text-fg sm:p-12 lg:min-h-[380px] lg:rounded-l-[28px] lg:rounded-tr-none"
            >
              <div>
                <h2
                  id="tempete-prix"
                  className="text-balance text-[40px] font-semibold leading-[1] tracking-[-0.04em] sm:text-[56px]"
                >
                  {t.pilot}
                </h2>
                <p className="mt-4 max-w-[30ch] text-pretty text-[18px] leading-[1.45]">
                  {t.pilotLead}
                </p>
              </div>
              <div>
                <CtaLink href="/sign-up">{cta('create')}</CtaLink>
              </div>
            </div>
          </Land>
          <Land show={show} i={1} className="flex">
            <div className="flex min-h-[300px] w-full flex-col justify-between gap-10 rounded-b-[28px] bg-paper-2 p-7 sm:p-12 lg:min-h-[380px] lg:rounded-r-[28px] lg:rounded-bl-none">
              <p className="text-[40px] font-semibold leading-[1] tracking-[-0.04em] sm:text-[56px]">
                {t.after}
              </p>
              <div className="flex flex-wrap items-end justify-between gap-x-8 gap-y-4">
                <p className="flex flex-wrap items-end gap-x-4 gap-y-3">
                  <span className="whitespace-nowrap text-[88px] font-semibold leading-[0.82] tracking-[-0.05em] tabular-nums sm:text-[128px]">
                    {t.price}
                  </span>
                  <span className="max-w-[16ch] pb-1 text-[17px] leading-[1.35]">{t.unit}</span>
                </p>
                <ArrowLink href="/pricing">{t.pricing}</ArrowLink>
              </div>
            </div>
          </Land>
        </div>
      </Container>
    </section>
  );
}
