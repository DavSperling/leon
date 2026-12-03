'use client';

import { AnimatePresence, motion } from 'motion/react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useLocale, useTranslations } from 'next-intl';
import { useEffect, useState } from 'react';
import { websitePagesAction } from '@/app/(onboarding)/welcome/actions';
import { BorderBeam } from '@/components/verre/motion/border-beam';
import { confetti } from '@/components/verre/motion/confetti';
import { DotPattern } from '@/components/verre/motion/dot-pattern';
import { ShimmerButton } from '@/components/verre/motion/shimmer-button';
import { TextEffect } from '@/components/verre/motion/text-effect';
import { TextShimmer } from '@/components/verre/motion/text-shimmer';
import { cn } from '@/lib/verre/cn';
import { useInstant } from '@/lib/verre/instant';
import { useArrival } from './arrival';
import { Check, EASE, Logo, listOf, ROLES, segments, ToolLogo } from './arrival-ui';

// La lecture du site se redemande toutes les 1,5 s, 30 s au plus ; deux réponses identiques après une page : c'est lu.
const POLL_MS = 1500;
const POLLS_MAX = 20;

/**
 * La fin de l'arrivée (/welcome/ready) : « Leon prépare votre espace » (les cinq tâches de la maquette, dites avec ce
 * que la personne a donné), puis « Tout est prêt ». À droite, sa première question : celles de son rôle, et ce que
 * Leon lit déjà (les pages du site au fur et à mesure de leur lecture, les outils branchés). Sous le mouvement réduit,
 * directement « Tout est prêt ».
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
  const instant = useInstant();
  const [ready, setReady] = useState(false);
  const [read, setRead] = useState(pages);
  const [settled, setSettled] = useState(!website || pages.length >= 8);

  // Les pages du site arrivent pendant que la lecture se fait (website/worker.ts).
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
        setRead((current) => [...current, ...next.filter((path) => !current.includes(path))]);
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

  return (
    <AnimatePresence mode="wait">
      <motion.div
        key={ready || instant ? 'ready' : 'prep'}
        initial={{ opacity: 0, filter: 'blur(10px)' }}
        animate={{ opacity: 1, filter: 'blur(0px)' }}
        exit={{ opacity: 0, filter: 'blur(10px)', scale: 0.99 }}
        transition={{ duration: 0.5, ease: EASE }}
        className="absolute inset-0 max-lg:relative max-lg:inset-auto"
      >
        {ready || instant ? (
          <Ready reading={reading} website={website} pages={read} settled={settled} />
        ) : (
          <Preparing reading={reading} website={website} onDone={() => setReady(true)} />
        )}
      </motion.div>
    </AnimatePresence>
  );
}

function Preparing({
  reading,
  website,
  onDone,
}: {
  reading: { id: string; label: string }[];
  website: string | null;
  onDone: () => void;
}) {
  const t = useTranslations('onboarding.arrival.prep');
  const locale = useLocale();
  const { s } = useArrival();
  const names = reading.map((tool) => tool.label);
  const tasks = [
    t('space', { name: s.company.trim() }),
    website ? t('site', { site: website }) : t('sheet'),
    names.length
      ? t('tools', { tools: listOf(names, locale, (first, n) => t('more', { first, n })) })
      : t('toolsNone'),
    s.people.length ? t('invites', { count: s.people.length }) : t('team'),
    t('morning'),
  ];
  const [done, setDone] = useState(0);
  useEffect(() => {
    if (done < tasks.length) {
      const timer = setTimeout(() => setDone((d) => d + 1), 950);
      return () => clearTimeout(timer);
    }
    const timer = setTimeout(onDone, 900);
    return () => clearTimeout(timer);
  }, [done, tasks.length, onDone]);

  return (
    <div className="relative flex h-full items-center justify-center max-lg:min-h-[calc(100dvh-4rem)]">
      <DotPattern
        width={22}
        height={22}
        className="text-line-strong/70 [mask-image:radial-gradient(480px_circle_at_50%_50%,white,transparent)]"
      />
      <div className="relative w-[460px] max-w-[calc(100vw-32px)]">
        <div className="relative mx-auto flex size-[88px] items-center justify-center rounded-[26px] bg-[#0f0f0d]">
          <Logo draw className="size-12" />
          <BorderBeam
            size={70}
            duration={2.4}
            colorFrom="#ff6fb0"
            colorTo="#5aaeff"
            borderWidth={2}
          />
        </div>
        <TextShimmer
          as="h1"
          duration={2}
          className="mt-8 w-full text-center text-[32px] font-semibold tracking-[-0.025em] [--base-color:var(--ink)] [--base-gradient-color:var(--line-strong)]"
        >
          {t('title')}
        </TextShimmer>
        <ol className="mt-8 rounded-3xl border border-line bg-card p-2" aria-live="polite">
          {tasks.map((task, i) => {
            const state = i < done ? 'done' : i === done ? 'now' : 'wait';
            return (
              <motion.li
                key={task}
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: state === 'wait' ? 0.45 : 1, y: 0 }}
                transition={{ delay: i * 0.06, duration: 0.4 }}
                className="flex h-12 items-center gap-3.5 rounded-2xl px-4"
              >
                <span className="relative flex size-6 items-center justify-center">
                  {state === 'done' ? (
                    <motion.span
                      initial={{ scale: 0 }}
                      animate={{ scale: 1 }}
                      transition={{ type: 'spring', stiffness: 500, damping: 26 }}
                      className="flex size-6 items-center justify-center rounded-full bg-ink text-paper"
                    >
                      <Check />
                    </motion.span>
                  ) : state === 'now' ? (
                    <motion.span
                      className="size-5 rounded-full border-2 border-line border-t-ink"
                      animate={{ rotate: 360 }}
                      transition={{ duration: 0.8, repeat: Infinity, ease: 'linear' }}
                    />
                  ) : (
                    <span className="size-2 rounded-full bg-line-strong" />
                  )}
                </span>
                <span
                  className={cn(
                    'text-[15px]',
                    state === 'done'
                      ? 'text-ink'
                      : state === 'now'
                        ? 'font-medium text-ink'
                        : 'text-muted',
                  )}
                >
                  {task}
                </span>
              </motion.li>
            );
          })}
        </ol>
        <div className="mx-auto mt-5 h-1 w-full overflow-hidden rounded-full bg-line">
          <motion.div
            className="h-full rounded-full bg-ink"
            animate={{ width: `${(done / tasks.length) * 100}%` }}
            transition={{ duration: 0.6, ease: EASE }}
          />
        </div>
      </div>
    </div>
  );
}

function Ready({
  reading,
  website,
  pages,
  settled,
}: {
  reading: { id: string; label: string }[];
  website: string | null;
  pages: string[];
  settled: boolean;
}) {
  const t = useTranslations('onboarding.arrival.ready');
  const tAsks = useTranslations('onboarding.asks');
  const tWelcome = useTranslations('welcome');
  const locale = useLocale();
  const router = useRouter();
  const { s } = useArrival();
  const first = s.name.trim().split(/\s+/)[0] ?? '';

  useEffect(() => {
    const timer = setTimeout(
      () =>
        confetti({
          particleCount: 110,
          spread: 75,
          startVelocity: 38,
          origin: { x: 0.27, y: 0.6 },
          colors: ['#ff6fb0', '#44d98a', '#5aaeff', '#ffad3d', '#ffd48f'],
        }),
      450,
    );
    return () => clearTimeout(timer);
  }, []);

  // Les trois questions à essayer de l'Accueil (askSuggestions) : celles du rôle choisi, puis ce qui a bougé.
  const department = ROLES.find((r) => r.id === s.role)?.department;
  const asks = department
    ? [tAsks(`${department}.one`), tAsks(`${department}.two`), tWelcome('askRecent')]
    : [tWelcome('askFallback.one'), tWelcome('askFallback.two'), tWelcome('askRecent')];
  const ask = (q: string) => `/?q=${encodeURIComponent(q)}`;

  // Ce que Leon répond déjà : ce qu'il lit, dit en une phrase, le site ou les outils surlignés.
  const names = reading.map((tool) => tool.label);
  const answer = website
    ? segments((v) => t('answerSite', { site: v }), website, 'rgba(255,212,143,.9)')
    : names.length
      ? segments(
          (v) => t('answerTools', { tools: v }),
          listOf(names, locale, (f, n) => t('more', { first: f, n })),
          'rgba(255,212,143,.9)',
        )
      : segments((v) => t('answerNone', { connect: v }), t('connect'), 'rgba(255,173,61,.45)');
  let w = 0;

  return (
    <div className="grid h-full grid-cols-[minmax(0,5fr)_minmax(0,7fr)] gap-4 p-4 pt-0 max-lg:grid-cols-1">
      <div className="flex flex-col justify-center pr-10 pl-16 max-lg:px-2 max-lg:py-10">
        <motion.div
          initial={{ scale: 0.5, opacity: 0 }}
          animate={{ scale: 1, opacity: 1 }}
          transition={{ type: 'spring', stiffness: 300, damping: 22 }}
        >
          <span className="flex size-14 items-center justify-center rounded-full bg-f2/25 text-[#1c8a52]">
            <Check className="size-6" />
          </span>
        </motion.div>
        <TextEffect
          as="h1"
          per="word"
          preset="fade-in-blur"
          delay={0.15}
          className="mt-7 text-[56px] font-semibold leading-[0.98] tracking-[-0.035em] max-sm:text-[40px]"
        >
          {first ? t('title', { name: first }) : t('titleNoName')}
        </TextEffect>
        <motion.p
          initial={{ opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.5, duration: 0.5, ease: EASE }}
          className="mt-5 max-w-[28rem] text-[18px] leading-[1.5] text-muted"
        >
          {t('lead')}
        </motion.p>
        <motion.div
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.7, duration: 0.5, ease: EASE }}
          className="mt-10 flex items-center gap-5"
        >
          <ShimmerButton
            onClick={() => router.push('/')}
            background="var(--ink)"
            shimmerColor="#ffd48f"
            className="h-14 px-8 text-[17px] font-medium text-paper"
          >
            {t('open')}
          </ShimmerButton>
          {names.length === 0 && (
            <Link
              href="/connections"
              className="text-[15px] font-medium text-muted underline decoration-line-strong underline-offset-4 hover:text-ink"
            >
              {t('connect')}
            </Link>
          )}
        </motion.div>
      </div>

      <section
        aria-label={t('panel')}
        className="relative overflow-hidden rounded-[28px] bg-paper-2 max-lg:min-h-[560px]"
      >
        <DotPattern
          width={22}
          height={22}
          className="text-line-strong/80 [mask-image:radial-gradient(640px_circle_at_50%_40%,white,transparent)]"
        />
        <span className="absolute top-6 left-7 text-[12px] font-medium text-faint">
          {t('panel')}
        </span>
        <motion.div
          initial={{ opacity: 0, y: 30, scale: 0.98 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          transition={{ duration: 0.8, ease: EASE, delay: 0.2 }}
          className="absolute top-1/2 left-1/2 w-[82%] -translate-x-1/2 -translate-y-1/2 max-lg:w-[92%]"
        >
          <div className="relative rounded-[22px] border border-line bg-card p-7 shadow-[0_40px_90px_-40px_rgba(15,15,13,0.35)]">
            <BorderBeam
              size={120}
              duration={7}
              colorFrom="#ffad3d"
              colorTo="#ff6fb0"
              borderWidth={1.5}
            />
            <motion.div
              initial={{ opacity: 0, x: 12 }}
              animate={{ opacity: 1, x: 0 }}
              transition={{ delay: 0.7, duration: 0.5, ease: EASE }}
              className="ml-auto w-fit"
            >
              <Link
                href={ask(asks[0] ?? '')}
                className="block rounded-2xl rounded-br-md bg-paper px-4 py-2.5 text-[16px] font-medium hover:bg-paper-2"
              >
                {asks[0]}
              </Link>
            </motion.div>

            <div className="mt-6 flex gap-3.5">
              <span className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-xl bg-[#0f0f0d]">
                <Logo className="size-5" />
              </span>
              <p className="text-[18px] leading-[1.6]">
                {answer.map((seg, si) => (
                  <span key={seg.t}>
                    {si > 0 && !/^[,.:;]/.test(seg.t) && ' '}
                    <span
                      className={seg.hl ? 'ob-hl' : undefined}
                      style={seg.hl ? { ['--hl' as string]: seg.hl } : undefined}
                    >
                      {seg.t.split(' ').map((word, wi) => {
                        const d = 1.2 + w++ * 0.035;
                        return (
                          <motion.span
                            // biome-ignore lint/suspicious/noArrayIndexKey: les mots d'une phrase fixe, dans l'ordre
                            key={wi}
                            initial={{ opacity: 0, filter: 'blur(6px)' }}
                            animate={{ opacity: 1, filter: 'blur(0px)' }}
                            transition={{ delay: d, duration: 0.35 }}
                          >
                            {(wi > 0 ? ' ' : '') + word}
                          </motion.span>
                        );
                      })}
                    </span>
                  </span>
                ))}
              </p>
            </div>

            {(pages.length > 0 || reading.length > 0 || (website && !settled)) && (
              <motion.ul
                aria-label={t('sources')}
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: 2.8, duration: 0.5, ease: EASE }}
                className="mt-6 flex flex-wrap gap-2 pl-[46px]"
              >
                <AnimatePresence initial={false}>
                  {pages.map((path) => (
                    <motion.li
                      key={path}
                      initial={{ opacity: 0, scale: 0.9 }}
                      animate={{ opacity: 1, scale: 1 }}
                      className="flex items-center gap-2 rounded-full border border-line bg-sheet py-1.5 pr-3.5 pl-2 text-[13px] font-medium"
                    >
                      <span className="size-2 rounded-full bg-f3" />
                      {website}
                      {path === '/' ? '' : path}
                    </motion.li>
                  ))}
                </AnimatePresence>
                {reading.map((tool) => (
                  <li
                    key={tool.id}
                    className="flex items-center gap-2 rounded-full border border-line bg-sheet py-1.5 pr-3.5 pl-2 text-[13px] font-medium"
                  >
                    <ToolLogo id={tool.id} className="size-4" />
                    {tool.label}
                  </li>
                ))}
                {website && !settled && pages.length === 0 && (
                  <li className="flex items-center py-1.5 text-[13px] font-medium">
                    <TextShimmer as="span" duration={1.8}>
                      {t('reading', { site: website })}
                    </TextShimmer>
                  </li>
                )}
              </motion.ul>
            )}
          </div>

          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={{ delay: 3.3, duration: 0.6 }}
            className="mt-5 flex flex-wrap items-center gap-2 pl-2 text-[14px] text-muted"
          >
            {t('tryAlso')}
            {asks.slice(1).map((q) => (
              <Link
                key={q}
                href={ask(q)}
                className="rounded-full border border-line bg-card px-3 py-1.5 text-ink hover:border-line-strong"
              >
                {q}
              </Link>
            ))}
          </motion.div>
        </motion.div>
      </section>
    </div>
  );
}
