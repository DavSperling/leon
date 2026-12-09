'use client';

import {
  motion,
  useAnimationFrame,
  useMotionValue,
  useMotionValueEvent,
  useScroll,
  useTransform,
} from 'motion/react';
import { useLocale, useTranslations } from 'next-intl';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Logo } from '@/components/verre/shell/brand';
import { cn } from '@/lib/verre/cn';
import { useInstant } from '@/lib/verre/instant';
import { useTheme } from '@/lib/verre/theme';
import { Container, CtaLink, ToolLogo } from '../parts';
import { copyFor, type N, type Scenario } from './copy';
import { Avatar, EASE, Fictif, Flag, Hl, NB, SPRING } from './marks';
import { Guard, Poster, Scene, useMedia } from './stage';

// L'accueil, « La tempête » : tout ce que l'équipe de Kalia a écrit tourbillonne en milliers de feuilles autour du
// titre (vraie 3D, scene.tsx, chargée à part et jamais rendue par le serveur). Au défilement, la tempête se calme en
// un champ immense et ordonné : Leon a tout relu. La question s'écrit, un surligneur rose balaie le champ, les
// sources se lèvent et se rangent devant vous, la réponse s'écrit avec ses drapeaux. Puis toutes les feuilles
// s'envolent et dessinent le logo de Leon : trois traits de surligneur. Les pastilles des équipes rejouent la preuve.

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
/** La hauteur de l'en-tête du site (--s-nav-h, site.css) : la scène se fixe juste dessous. */
const NAV = 72;

// le déroulé, en fraction de la hauteur de l'histoire épinglée
const T = {
  hero: [0.035, 0.085],
  calm: [0.05, 0.27],
  read: [0.19, 0.25],
  proof: [0.3, 0.54],
  out: [0.62, 0.67],
  logo: [0.66, 0.88],
  end: [0.84, 0.9],
} as const;
// sans animation : des coupes, pas de trajets, et une histoire plus courte
const TR = {
  hero: [0.16, 0.2],
  calm: [0.2, 0.2],
  read: [0.2, 0.24],
  proof: [0.24, 0.25],
  out: [0.6, 0.64],
  logo: [0.64, 0.65],
  end: [0.64, 0.68],
} as const;
const REPLAY = 5600; // ms : la preuve rejouée par une pastille
// la preuve, en fraction de son avancement (comme dans scene.tsx)
const TYPE_END = 0.15;
const CARD = 0.66;
const WORDS = [0.68, 0.96] as const;

/* ------------------------------------------------------------------ */
/* La preuve, côté page : les équipes, la question, la réponse          */
/* ------------------------------------------------------------------ */

function Pills({
  scenarios,
  scenario,
  pick,
  reduce,
  label,
}: {
  scenarios: Scenario[];
  scenario: number;
  pick: (i: number) => void;
  reduce: boolean;
  label: string;
}) {
  return (
    <fieldset
      aria-label={label}
      className="flex h-12 w-fit items-center gap-1 rounded-full bg-ink p-1"
    >
      {scenarios.map((s, i) => {
        const on = i === scenario;
        return (
          <button
            key={s.id}
            type="button"
            aria-pressed={on}
            onClick={() => pick(i)}
            className={cn(
              // la zone de toucher prend toute la hauteur du groupe (48 px), le dessin reste à 40
              'relative flex h-10 items-center rounded-full px-4 text-[15px] font-medium transition-colors before:absolute before:inset-x-0 before:-inset-y-1 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-f1 sm:px-5',
              on ? 'text-ink' : 'text-paper/75 hover:text-paper',
            )}
          >
            {on && (
              <motion.span
                layoutId="tempete-pill"
                transition={reduce ? { duration: 0 } : SPRING}
                className="absolute inset-0 rounded-full bg-paper"
              />
            )}
            <span className="relative">{s.team}</span>
          </button>
        );
      })}
    </fieldset>
  );
}

function Ask({
  sc,
  i,
  typed,
  found,
  t,
}: {
  sc: Scenario;
  i: number;
  typed: number;
  found: boolean;
  t: ReturnType<typeof copyFor>['t'];
}) {
  const done = typed >= sc.question.length;
  return (
    <div
      data-ui
      className="flex min-h-[52px] w-full items-center gap-3 rounded-2xl border border-ink bg-card py-2 pr-4 pl-2.5"
    >
      <Avatar label={sc.who.name} i={i} size={30} />
      <p className="min-w-0 flex-1 text-[15px] font-medium leading-snug sm:text-[16px]">
        <span className="sr-only">
          {sc.who.name}, {sc.who.role} :{' '}
        </span>
        {sc.question.slice(0, typed)}
        {!done && (
          <span
            aria-hidden="true"
            className="ml-px inline-block h-[17px] w-[2px] translate-y-[3px] bg-ink"
          />
        )}
      </p>
      <span className="hidden shrink-0 text-[13px] text-muted sm:inline">
        {found ? t.sources(sc.sources.length) : done ? t.reading : ''}
      </span>
    </div>
  );
}

type Item = { w: string } | { t: string; n: N; tail: string };
// les mots de la réponse ; la ponctuation qui suit un drapeau reste collée à lui
function items(sc: Scenario) {
  const out: Item[] = [];
  for (const part of sc.answer) {
    if (typeof part !== 'string') {
      out.push({ t: part.t, n: part.n, tail: '' });
      continue;
    }
    let rest = part;
    const last = out[out.length - 1];
    const m = rest.match(/^[.,;:!?…)]+/);
    if (last && 'n' in last && m) {
      last.tail = m[0];
      rest = rest.slice(m[0].length);
    }
    for (const w of rest.split(/(?<= )/)) if (w) out.push({ w });
  }
  return out;
}

/* La réponse s'écrit au fil de la preuve ; chaque passage cité est surligné, suivi de son drapeau, et avance sa feuille */
function Answer({
  sc,
  words,
  active,
  pick,
  reduce,
  t,
}: {
  sc: Scenario;
  words: number;
  active: N | null;
  pick: (n: N | null) => void;
  reduce: boolean;
  t: ReturnType<typeof copyFor>['t'];
}) {
  const shown = (at: number) => reduce || at < words;
  return (
    <div data-ui className="rounded-[20px] border border-line bg-card p-4 sm:p-5">
      <div className="flex items-center gap-2.5">
        <span className="flex size-7 items-center justify-center rounded-lg bg-ink">
          <Logo className="size-4" />
        </span>
        <span className="flex-1 text-[14px] font-semibold">{t.answer}</span>
        <Fictif>{t.fictional}</Fictif>
      </div>
      <p className="mt-3 text-pretty text-[15px] leading-[1.6] sm:text-[17px]">
        {items(sc).map((part, at) => {
          const key = `${at}`;
          if ('w' in part)
            return (
              <span
                key={key}
                className={cn(
                  'transition-opacity duration-300',
                  shown(at) ? 'opacity-100' : 'opacity-0',
                )}
              >
                {part.w}
              </span>
            );
          const { n } = part;
          const src = sc.sources.find((s) => s.n === n);
          return (
            // biome-ignore lint/a11y/useSemanticElements: un passage de texte qui montre sa source ; un vrai bouton casserait la phrase
            <span
              key={key}
              role="button"
              tabIndex={shown(at) ? 0 : -1}
              onPointerEnter={(e) => e.pointerType !== 'touch' && pick(n)}
              onPointerLeave={(e) => e.pointerType !== 'touch' && pick(null)}
              onClick={() => pick(active === n ? null : n)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  pick(active === n ? null : n);
                }
              }}
              onFocus={() => pick(n)}
              onBlur={() => pick(null)}
              className={cn(
                'cursor-default rounded-[3px] transition-opacity duration-300 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink',
                shown(at) ? (active && active !== n ? 'opacity-40' : 'opacity-100') : 'opacity-0',
              )}
            >
              <Hl tone={n} on={shown(at)} delay={reduce ? 0 : 0.15}>
                {part.t}
              </Hl>
              <span className="whitespace-nowrap">
                {NB}
                <Flag n={n} />
                {src && <span className="sr-only">{` (${t.cite(n)}${NB}: ${src.where})`}</span>}
                {part.tail}
              </span>
            </span>
          );
        })}
      </p>
    </div>
  );
}

/* Sans 3D : les sources, en papier, à droite de la réponse */
function PaperSources({ sc }: { sc: Scenario }) {
  return (
    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
      {sc.sources.map((s) => {
        const at = s.quote.indexOf(s.hl);
        return (
          <div key={s.n} className="rounded-[6px] bg-card p-4">
            <p className="flex items-center gap-2 text-[13px] text-muted">
              <ToolLogo id={s.tool} size={16} />
              <span className="min-w-0 flex-1 truncate">{s.where}</span>
              <Flag n={s.n} />
            </p>
            <p className="mt-2 text-[15px] leading-[1.45]">
              {s.quote.slice(0, at)}
              <Hl tone={s.n}>{s.hl}</Hl>
              {s.quote.slice(at + s.hl.length)}
            </p>
          </div>
        );
      })}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* L'histoire épinglée : la scène et ses textes                         */
/* ------------------------------------------------------------------ */

export function Story() {
  const locale = useLocale();
  const { kalia, t } = copyFor(locale);
  const cta = useTranslations('site.cta');
  const { theme } = useTheme();
  const reduce = useInstant();
  const narrow = useMedia('(max-width: 1023px)');
  const phone = useMedia('(max-width: 639px)');
  const TL = reduce ? TR : T;
  const story = useRef<HTMLElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const hero = useRef<HTMLDivElement>(null);
  const { scrollYProgress } = useScroll({ target: story, offset: [`start ${NAV}px`, 'end end'] });

  // l'avancement amorti (la 3D et les textes suivent la même valeur), et l'avancement de la preuve
  const progress = useMotionValue(0);
  const proof = useMotionValue(0);
  const replay = useRef({ on: false, t0: 0, done: false });
  const [scenario, setScenario] = useState(0);
  const [active, setActive] = useState<N | null>(null);
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);
  const [running, setRunning] = useState(true);
  const pointer = useRef({ x: 0, y: 0, on: false });
  const eye = useRef({ x: -0.4, y: 0.05 });

  useAnimationFrame((time, delta) => {
    const target = scrollYProgress.get();
    const cur = progress.get();
    if (cur !== target)
      progress.set(
        reduce || Math.abs(target - cur) < 1e-4
          ? target
          : cur + (target - cur) * (1 - Math.exp((-5.5 * Math.min(delta, 64)) / 1000)),
      );
    const P = progress.get();
    const scrub = reduce
      ? P >= TL.proof[0]
        ? 1
        : 0
      : clamp01((P - TL.proof[0]) / (TL.proof[1] - TL.proof[0]));
    const r = replay.current;
    if (scrub <= 0) r.done = false;
    let s = r.done ? 1 : scrub;
    if (r.on) {
      const v = (time - r.t0) / REPLAY;
      if (v >= 1) {
        r.on = false;
        r.done = true;
      } else s = v;
    }
    if (proof.get() !== s) proof.set(s);
  });

  // la 3D ne se dessine que lorsque l'histoire est à l'écran
  useEffect(() => {
    const el = story.current;
    if (!el) return;
    const io = new IntersectionObserver(([e]) => setRunning(!!e?.isIntersecting), {
      rootMargin: '120px 0px',
    });
    io.observe(el);
    return () => io.disconnect();
  }, []);

  // le centre du titre, à l'écran : l'œil de la tempête
  useLayoutEffect(() => {
    const s = stage.current;
    const h = hero.current;
    if (!s || !h) return;
    const measure = () => {
      const a = s.getBoundingClientRect();
      const b = h.getBoundingClientRect();
      if (!a.width || !a.height) return;
      eye.current.x = ((b.left + b.width / 2 - a.left) / a.width) * 2 - 1;
      eye.current.y = 1 - ((b.top + b.height / 2 - a.top) / a.height) * 2;
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(s);
    return () => ro.disconnect();
  }, []);

  // les textes suivent l'avancement
  const heroO = useTransform(progress, [TL.hero[0], TL.hero[1]], [1, 0]);
  const heroY = useTransform(progress, [TL.hero[0], TL.hero[1]], reduce ? [0, 0] : [0, -56]);
  const readO = useTransform(
    progress,
    [TL.read[0], TL.read[1], TL.out[0], TL.out[1]],
    [0, 1, 1, 0],
  );
  const readY = useTransform(progress, [TL.read[0], TL.read[1]], reduce ? [0, 0] : [24, 0]);
  const endO = useTransform(progress, [TL.end[0], TL.end[1]], [0, 1]);
  const endY = useTransform(progress, [TL.end[0], TL.end[1]], reduce ? [0, 0] : [24, 0]);
  const askO = useTransform(proof, [0, 0.03], [0, 1]);
  const [chapter, setChapter] = useState(0);
  const [typed, setTyped] = useState(0);
  const [words, setWords] = useState(0);
  const [s, setS] = useState(0);
  const sc = kalia.scenarios[scenario] as Scenario;
  const total = items(sc).length;
  useMotionValueEvent(progress, 'change', (P) => {
    const c = P < TL.hero[1] ? 0 : P < TL.out[1] ? 1 : 2;
    if (c !== chapter) setChapter(c);
  });
  useMotionValueEvent(proof, 'change', (v) => {
    setTyped(Math.round(clamp01(v / TYPE_END) * sc.question.length));
    setWords(Math.ceil(clamp01((v - WORDS[0]) / (WORDS[1] - WORDS[0])) * total));
    setS(v >= 0.999 ? 1 : v > CARD ? 0.75 : v > 0 ? 0.25 : 0);
  });

  const pick = (i: number) => {
    setActive(null);
    setScenario(i);
    if (reduce) return;
    replay.current = { on: true, t0: performance.now(), done: false };
  };
  const card = s >= 0.75 || reduce;
  const [h1a, h1b, h1mark, h1c] = t.h1;

  return (
    <section
      ref={story}
      aria-labelledby="tempete-titre"
      // la hauteur fait la durée de l'histoire ; sans animation, elle est plus courte
      className="relative mt-[var(--s-nav-h)] h-[660svh] sm:h-[720svh] motion-reduce:h-[340svh] [[data-motion=off]_&]:h-[340svh]"
    >
      <div
        ref={stage}
        className="sticky top-[var(--s-nav-h)] h-[calc(100svh-var(--s-nav-h))] overflow-hidden"
        onPointerMove={(e) => {
          const r = e.currentTarget.getBoundingClientRect();
          pointer.current.x = ((e.clientX - r.left) / r.width) * 2 - 1;
          pointer.current.y = 1 - ((e.clientY - r.top) / r.height) * 2;
          pointer.current.on = e.pointerType === 'mouse';
        }}
        onPointerLeave={() => {
          pointer.current.on = false;
        }}
      >
        <Poster hide={ready && !failed} sc={sc} />
        <div
          aria-hidden="true"
          className={cn(
            'absolute inset-0 transition-opacity duration-1000',
            ready && !failed ? 'opacity-100' : 'opacity-0',
          )}
        >
          {!failed && (
            <Guard onFail={() => setFailed(true)}>
              <Scene
                key={`${phone ? 'p' : narrow ? 'n' : 'w'}-${theme}-${locale}`}
                progress={progress}
                proof={proof}
                scenario={scenario}
                active={active}
                onActive={setActive}
                count={phone ? 500 : narrow ? 1100 : 2400}
                narrow={narrow}
                reduce={reduce}
                running={running}
                pointer={pointer}
                eye={eye}
                calm={TL.calm}
                out={TL.out}
                logo={TL.logo}
                onReady={() => setReady(true)}
                kalia={kalia}
                dark={theme === 'dark'}
              />
            </Guard>
          )}
        </div>

        {/* le haut : le titre dans l'œil de la tempête */}
        <div className="pointer-events-none absolute inset-0 flex items-start pt-[13svh] lg:items-center lg:pt-0">
          <Container>
            <motion.div
              ref={hero}
              style={{ opacity: heroO, y: heroY }}
              className="mx-auto max-w-[620px] text-center lg:mx-0 lg:text-left"
            >
              <motion.h1
                id="tempete-titre"
                initial={reduce ? false : { opacity: 0, y: 18 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.8, ease: EASE }}
                className={cn(
                  'text-balance text-[46px] font-semibold leading-[0.98] tracking-[-0.04em] sm:text-[68px] lg:text-[clamp(72px,6.4vw,98px)]',
                  chapter === 0 && 'pointer-events-auto',
                )}
              >
                {h1a}
                <br />
                {h1b}
                <Hl tone={1} delay={reduce ? 0 : 0.7}>
                  {h1mark}
                </Hl>
                {h1c}
              </motion.h1>
              <motion.p
                initial={reduce ? false : { opacity: 0, y: 12 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.7, delay: 0.15, ease: EASE }}
                className={cn(
                  'mx-auto mt-6 max-w-[34rem] text-pretty text-[17px] leading-[1.55] sm:text-[19px] lg:mx-0',
                  chapter === 0 && 'pointer-events-auto',
                )}
              >
                {t.lead}
              </motion.p>
              <motion.div
                initial={reduce ? false : { opacity: 0, y: 12 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.7, delay: 0.25, ease: EASE }}
                className="pointer-events-auto mt-8 flex flex-wrap items-center justify-center gap-3 lg:justify-start"
                inert={chapter !== 0}
              >
                <CtaLink href="/sign-up">{cta('create')}</CtaLink>
                {/* plein, pour rester lisible quand une feuille passe derrière */}
                <CtaLink href="/product" variant="secondary" className="bg-[var(--s-ground)]">
                  {t.how}
                </CtaLink>
              </motion.div>
            </motion.div>
          </Container>
        </div>

        {/* la preuve : Leon a tout relu ; la question, la réponse, les équipes */}
        <div className="pointer-events-none absolute inset-0" inert={chapter !== 1}>
          <Container className="flex h-full flex-col justify-between pt-4 pb-20 lg:justify-start lg:pt-[17svh] lg:pb-0">
            <motion.div
              style={{ opacity: readO, y: readY }}
              className="flex flex-col gap-3 lg:w-[min(480px,42%)] lg:gap-0"
            >
              <h2 className="text-balance text-[28px] font-semibold leading-[1.02] tracking-[-0.035em] sm:text-[44px] lg:text-[54px]">
                {t.read}
              </h2>
              <motion.div
                style={{ opacity: askO }}
                className="flex flex-col gap-3 lg:mt-5 lg:gap-0"
              >
                <p className="hidden text-pretty text-[17px] leading-[1.55] lg:block">
                  {t.readLead}
                </p>
                <div className="pointer-events-auto lg:mt-6">
                  <Pills
                    scenarios={kalia.scenarios}
                    scenario={scenario}
                    pick={pick}
                    reduce={reduce}
                    label={t.replay}
                  />
                </div>
                <div className="lg:mt-4">
                  <Ask sc={sc} i={scenario} typed={reduce ? 999 : typed} found={card} t={t} />
                </div>
                <div
                  className={cn(
                    'pointer-events-auto hidden transition-[opacity,transform] duration-500 lg:mt-4 lg:block',
                    card ? 'opacity-100' : 'translate-y-3 opacity-0',
                  )}
                >
                  <Answer
                    key={sc.id}
                    sc={sc}
                    words={words}
                    active={active}
                    pick={setActive}
                    reduce={reduce}
                    t={t}
                  />
                </div>
              </motion.div>
            </motion.div>
            {failed && (
              <motion.div
                style={{ opacity: readO }}
                className="pointer-events-auto my-4 lg:absolute lg:top-1/2 lg:right-[max(32px,calc(50%-620px))] lg:my-0 lg:w-[46%] lg:-translate-y-1/2"
              >
                <PaperSources sc={sc} />
              </motion.div>
            )}
            <motion.div style={{ opacity: readO }} className="pointer-events-auto lg:hidden">
              <div
                className={cn(
                  'transition-[opacity,transform] duration-500',
                  card ? 'opacity-100' : 'translate-y-3 opacity-0',
                )}
              >
                <Answer
                  key={sc.id}
                  sc={sc}
                  words={words}
                  active={active}
                  pick={setActive}
                  reduce={reduce}
                  t={t}
                />
              </div>
            </motion.div>
          </Container>
        </div>
        {/* la preuve et ses sources, pour les lecteurs d'écran, quel que soit le défilement (la 3D est décorative) */}
        <div className="sr-only">
          <p>
            {t.srAsk(sc.who.name, sc.question)} {t.srAnswer}{' '}
            {sc.answer
              .map((part) => (typeof part === 'string' ? part : `${part.t} (${t.cite(part.n)})`))
              .join('')}
          </p>
          <ul>
            {sc.sources.map((x) => (
              <li key={x.n}>
                {t.srSource(x.n, x.where)} {x.quote}
              </li>
            ))}
          </ul>
        </div>

        {/* la fin de l'histoire : le logo, dessiné par les feuilles */}
        <div className="pointer-events-none absolute inset-x-0 bottom-[13svh] lg:bottom-[12svh]">
          <Container>
            <motion.p
              style={{ opacity: endO, y: endY }}
              className="mx-auto max-w-[30ch] text-balance text-center text-[22px] font-medium leading-[1.25] tracking-[-0.02em] sm:text-[30px]"
            >
              {t.end}
            </motion.p>
          </Container>
        </div>
      </div>
    </section>
  );
}
