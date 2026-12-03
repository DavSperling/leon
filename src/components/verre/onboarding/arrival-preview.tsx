'use client';

import { AnimatePresence, motion } from 'motion/react';
import { useLocale, useTranslations } from 'next-intl';
import { createRef, type RefObject, useEffect, useRef, useState } from 'react';
import { AnimatedBeam } from '@/components/verre/motion/animated-beam';
import { AnimatedList } from '@/components/verre/motion/animated-list';
import { DotPattern } from '@/components/verre/motion/dot-pattern';
import { TextShimmer } from '@/components/verre/motion/text-shimmer';
import { cn } from '@/lib/verre/cn';
import type { ArrivalState } from './arrival';
import {
  Avatar,
  Check,
  EASE,
  initials,
  KIND_COLOR,
  kindOf,
  Logo,
  ROLES,
  ToolLogo,
} from './arrival-ui';
import { typedHost } from './preview';

// L'aperçu à droite des étapes 1 à 4 : une fenêtre de Leon qui se remplit avec les réponses (maquette du 02/12).
// Ce que la personne a saisi y paraît tel quel ; le reste est neutre, et l'en-tête dit que c'est un exemple.

const TABS = ['home', 'home', 'sources', 'team'] as const;
const SITE_PAGES = ['home', 'about', 'work', 'offer', 'contact'] as const;
const firstName = (name: string) => name.trim().split(/\s+/)[0] ?? '';

export function ArrivalPreview({ step, s }: { step: number; s: ArrivalState }) {
  const t = useTranslations('onboarding.arrival.preview');
  const tab = TABS[step - 1];
  const company = s.company.trim();
  return (
    <div className="relative h-full overflow-hidden rounded-[28px] bg-paper-2 max-lg:hidden">
      <DotPattern
        width={22}
        height={22}
        className="text-line-strong/80 [mask-image:radial-gradient(640px_circle_at_50%_30%,white,transparent)]"
      />
      <span className="absolute top-6 left-7 flex items-center gap-2 text-[12px] font-medium text-faint">
        <span className="size-1.5 rounded-full bg-f2" />
        {t('live')}
      </span>

      <motion.div
        aria-hidden="true"
        initial={{ opacity: 0, y: 40, scale: 0.98 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        transition={{ duration: 0.9, ease: EASE, delay: 0.15 }}
        className="absolute inset-x-[6%] top-[11%] bottom-[-6%] flex flex-col overflow-hidden rounded-[20px] border border-line bg-card shadow-[0_40px_90px_-40px_rgba(15,15,13,0.35),0_2px_6px_rgba(15,15,13,0.04)]"
      >
        {/* barre du haut */}
        <div className="flex h-14 shrink-0 items-center gap-6 border-b border-line px-5">
          <div className="flex min-w-0 items-center gap-2.5">
            <motion.span
              layout
              className="flex size-7 shrink-0 items-center justify-center rounded-lg bg-ink text-[12px] font-semibold text-paper"
            >
              {initials(company || t('company'))}
            </motion.span>
            <span
              className={cn('truncate text-[15px] font-semibold', !company && 'text-line-strong')}
            >
              {company || t('company')}
            </span>
          </div>
          <nav className="flex items-center gap-1 text-[13px] font-medium">
            {(['home', 'sources', 'team'] as const).map((id) => (
              <span
                key={id}
                className={cn('relative px-3 py-1.5', id === tab ? 'text-ink' : 'text-faint')}
              >
                {id === tab && (
                  <motion.span
                    layoutId="tab"
                    className="absolute inset-0 rounded-full bg-paper"
                    transition={{ type: 'spring', stiffness: 400, damping: 34 }}
                  />
                )}
                <span className="relative">{t(`tabs.${id}`)}</span>
              </span>
            ))}
          </nav>
          <div className="ml-auto">
            {s.name.trim() ? (
              <Avatar label={s.name} i={2} size={28} />
            ) : (
              <span className="block size-7 rounded-full bg-paper" />
            )}
          </div>
        </div>

        <div className="relative min-h-0 flex-1">
          <AnimatePresence mode="wait">
            <motion.div
              key={step}
              initial={{ opacity: 0, y: 14, filter: 'blur(6px)' }}
              animate={{ opacity: 1, y: 0, filter: 'blur(0px)' }}
              exit={{ opacity: 0, y: -10, filter: 'blur(6px)' }}
              transition={{ duration: 0.45, ease: EASE }}
              className="absolute inset-0"
            >
              {step === 1 && <SiteReading s={s} />}
              {step === 2 && <MorningPoint s={s} />}
              {step === 3 && <Hub s={s} />}
              {step === 4 && <Team s={s} />}
            </motion.div>
          </AnimatePresence>
        </div>
      </motion.div>
    </div>
  );
}

function SiteReading({ s }: { s: ArrivalState }) {
  const t = useTranslations('onboarding.arrival.preview');
  const host = typedHost(s.site);
  const company = s.company.trim();
  return (
    <div className="flex h-full flex-col px-9 pt-8">
      <div className="text-[13px] font-medium text-faint">{t('yourSpace')}</div>
      <div
        className={cn(
          'mt-1 text-[34px] font-semibold tracking-[-0.025em]',
          !company && 'text-line-strong',
        )}
      >
        {company || t('company')}
        <motion.span
          animate={{ opacity: [1, 0, 1] }}
          transition={{ duration: 1.1, repeat: Infinity }}
          className="ml-1 inline-block h-[30px] w-[2px] translate-y-[3px] bg-ink"
        />
      </div>

      <div className="mt-7 flex items-center gap-3 border-t border-line pt-6">
        {host ? (
          <>
            <Logo className="size-5" />
            <TextShimmer
              duration={1.8}
              className="text-[15px] font-medium [--base-color:var(--muted)] [--base-gradient-color:var(--ink)]"
            >
              {t('reading', { site: host })}
            </TextShimmer>
          </>
        ) : (
          <span className="text-[15px] text-faint">{t('siteHint')}</span>
        )}
      </div>

      <div className="relative mt-5 min-h-0 flex-1 overflow-hidden">
        {host ? (
          <AnimatedList delay={850} className="items-stretch gap-2.5">
            {SITE_PAGES.map((id) => (
              <div
                key={id}
                className="flex items-center gap-4 rounded-2xl border border-line bg-sheet px-4 py-3.5"
              >
                <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-f2/25 text-[#1c8a52]">
                  <Check />
                </span>
                <div className="w-28 shrink-0">
                  <div className="text-[14px] font-semibold">{t(`pages.${id}.page`)}</div>
                  <div className="text-[12px] text-faint">{t(`pages.${id}.path`)}</div>
                </div>
                <div className="truncate text-[15px] text-ink">
                  <span className="ob-hl" style={{ ['--hl' as string]: 'rgba(90,174,255,.35)' }}>
                    {t(`pages.${id}.quote`)}
                  </span>
                </div>
              </div>
            ))}
          </AnimatedList>
        ) : (
          <div className="space-y-2.5">
            {[0, 1, 2, 3].map((i) => (
              <div
                key={i}
                className="flex h-[60px] items-center gap-4 rounded-2xl border border-dashed border-line px-4"
              >
                <span className="size-6 rounded-full bg-paper" />
                <span className="h-2.5 w-20 rounded-full bg-paper" />
                <span className="h-2.5 rounded-full bg-paper" style={{ width: `${40 - i * 6}%` }} />
              </div>
            ))}
          </div>
        )}
        <div className="pointer-events-none absolute inset-x-0 bottom-0 h-20 bg-gradient-to-t from-card to-transparent" />
      </div>
    </div>
  );
}

function MorningPoint({ s }: { s: ArrivalState }) {
  const t = useTranslations('onboarding.arrival');
  const locale = useLocale();
  const role = ROLES.find((r) => r.id === s.role);
  const first = firstName(s.name);
  // Le jour d'aujourd'hui, à la manière de la maquette (« Mercredi 2 décembre »).
  const [today] = useState(() =>
    new Intl.DateTimeFormat(locale, { weekday: 'long', day: 'numeric', month: 'long' }).format(
      new Date(),
    ),
  );
  return (
    <div className="flex h-full flex-col px-9 pt-8">
      <div className="text-[13px] font-medium text-faint first-letter:uppercase">{today}</div>
      <div className="mt-1 text-[34px] font-semibold tracking-[-0.025em]">
        {t('preview.hello')}{' '}
        <span className={cn(!first && 'text-line-strong')}>{first || t('preview.name')}</span>
        <span className="text-faint">.</span>
      </div>
      <div className="mt-7 flex items-center justify-between border-t border-line pt-6">
        <span className="text-[15px] font-semibold">{t('preview.morning')}</span>
        <AnimatePresence mode="wait">
          <motion.span
            key={role?.id ?? 'none'}
            initial={{ opacity: 0, y: 4 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -4 }}
            className="rounded-full bg-paper px-3 py-1 text-[12px] font-medium text-muted"
          >
            {role ? t(`roles.${role.id}`) : t('preview.chooseRole')}
          </motion.span>
        </AnimatePresence>
      </div>
      <div className="mt-4">
        <AnimatePresence mode="popLayout">
          {([0, 1, 2] as const).map((i) => (
            <motion.div
              key={`${role?.id ?? 'x'}-${i}`}
              initial={{ opacity: 0, x: 18, filter: 'blur(4px)' }}
              animate={{ opacity: 1, x: 0, filter: 'blur(0px)' }}
              exit={{ opacity: 0, x: -12, filter: 'blur(4px)' }}
              transition={{ duration: 0.45, delay: i * 0.08, ease: EASE }}
              className="flex items-center gap-4 border-b border-line py-4 last:border-b-0"
            >
              <span
                className="h-9 w-1 shrink-0 rounded-full"
                style={{ background: role ? KIND_COLOR[role.kinds[i]] : 'var(--line)' }}
              />
              {role ? (
                <>
                  <span className="flex-1 text-[16px] leading-snug">
                    {t(`lines.${role.id}.${i}.text`)}
                  </span>
                  <span className="shrink-0 rounded-full border border-line-strong px-3.5 py-1.5 text-[13px] font-medium">
                    {t(`lines.${role.id}.${i}.act`)}
                  </span>
                </>
              ) : (
                <span
                  className="h-2.5 flex-1 rounded-full bg-paper"
                  style={{ maxWidth: `${70 - i * 12}%` }}
                />
              )}
            </motion.div>
          ))}
        </AnimatePresence>
      </div>
    </div>
  );
}

function Hub({ s }: { s: ArrivalState }) {
  const t = useTranslations('onboarding.arrival.preview');
  const box = useRef<HTMLDivElement>(null);
  const core = useRef<HTMLDivElement>(null);
  const feed = useRef<HTMLDivElement>(null);
  // Une référence par outil, créée à sa première apparition.
  const refs = useRef(new Map<string, RefObject<HTMLDivElement | null>>());
  const refOf = (id: string) => {
    let ref = refs.current.get(id);
    if (!ref) {
      ref = createRef<HTMLDivElement>();
      refs.current.set(id, ref);
    }
    return ref;
  };
  const chosen = s.tools;
  const shown = chosen.slice(0, 6);
  const sig = shown.map((tool) => tool.id).join(',');
  // les faisceaux attendent que la fenêtre ait fini d'entrer, sinon ils partent d'une position fausse
  const [ready, setReady] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setReady(true), 650);
    return () => clearTimeout(timer);
  }, []);

  return (
    <div ref={box} className="relative h-full">
      {/* colonne des outils */}
      <div className="absolute top-0 bottom-0 left-9 flex w-12 flex-col items-center justify-center gap-3">
        <AnimatePresence>
          {shown.map((tool) => (
            <motion.div
              key={tool.id}
              ref={refOf(tool.id)}
              initial={{ opacity: 0, scale: 0.6 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.6 }}
              transition={{ type: 'spring', stiffness: 420, damping: 30 }}
              className="z-10 flex size-12 items-center justify-center rounded-2xl border border-line bg-white shadow-[0_4px_14px_-6px_rgba(15,15,13,0.18)]"
            >
              <ToolLogo id={tool.id} className="size-6" />
            </motion.div>
          ))}
        </AnimatePresence>
        {chosen.length > 6 && (
          <span className="text-[12px] font-medium text-faint">+{chosen.length - 6}</span>
        )}
      </div>

      {/* Leon au centre */}
      <div className="absolute top-1/2 left-[34%] z-10 -translate-x-1/2 -translate-y-1/2">
        <div
          ref={core}
          className="relative flex size-[76px] items-center justify-center rounded-[22px] bg-[#0f0f0d] shadow-[0_20px_40px_-16px_rgba(15,15,13,0.5)]"
        >
          <Logo className="size-10" />
          {chosen.length > 0 && (
            <motion.span
              className="absolute inset-0 rounded-[22px] border-2 border-ink"
              animate={{ scale: [1, 1.35], opacity: [0.35, 0] }}
              transition={{ duration: 1.8, repeat: Infinity, ease: 'easeOut' }}
            />
          )}
        </div>
      </div>

      {/* ce que Leon retient */}
      <div className="absolute top-7 right-7 bottom-0 w-[50%]">
        <div
          ref={feed}
          className="mb-3 inline-flex items-center gap-2 rounded-full border border-line bg-sheet px-3 py-1.5 text-[12px] font-medium"
        >
          <span className="size-1.5 rounded-full bg-f2" />
          {t('keeps')}
        </div>
        {chosen.length ? (
          <AnimatedList delay={900} className="items-stretch gap-2">
            {chosen.map((tool) => (
              <div
                key={tool.id}
                className="flex items-center gap-3 rounded-xl border border-line bg-sheet px-3.5 py-3"
              >
                <ToolLogo id={tool.id} className="size-[18px]" />
                <span className="min-w-0 flex-1 truncate text-[14px]">
                  {t('sample', { tool: tool.name, what: t(`samples.${kindOf(tool.id)}`) })}
                </span>
                <span
                  className="size-2 shrink-0 rounded-full"
                  style={{ background: KIND_COLOR[kindOf(tool.id)] }}
                />
              </div>
            ))}
          </AnimatedList>
        ) : (
          <p className="mt-2 max-w-[16rem] text-[14px] leading-relaxed text-faint">
            {t('keepsEmpty')}
          </p>
        )}
        <div className="pointer-events-none absolute inset-x-0 bottom-0 h-24 bg-gradient-to-t from-card to-transparent" />
      </div>

      {ready &&
        shown.map((tool, i) => (
          <AnimatedBeam
            key={`${tool.id}|${sig}`}
            containerRef={box}
            fromRef={refOf(tool.id)}
            toRef={core}
            curvature={(i - (shown.length - 1) / 2) * -18}
            pathColor="#c6c6be"
            pathOpacity={0.5}
            pathWidth={1.5}
            gradientStartColor={KIND_COLOR[kindOf(tool.id)]}
            gradientStopColor={KIND_COLOR[kindOf(tool.id)]}
            duration={3.2}
            delay={i * 0.35}
          />
        ))}
      {ready && chosen.length > 0 && (
        <AnimatedBeam
          key={`out|${sig}`}
          containerRef={box}
          fromRef={core}
          toRef={feed}
          curvature={40}
          pathColor="#c6c6be"
          pathOpacity={0.5}
          pathWidth={1.5}
          gradientStartColor="var(--ink)"
          gradientStopColor="#ffad3d"
          duration={3.2}
          delay={0.6}
        />
      )}
    </div>
  );
}

function Team({ s }: { s: ArrivalState }) {
  const t = useTranslations('onboarding.arrival');
  const me = s.name.trim() || t('preview.name');
  const role = s.role ? t(`roles.${s.role}`) : t('roles.direction');
  return (
    <div className="flex h-full flex-col px-9 pt-8">
      <div className="text-[13px] font-medium text-faint">
        {s.company.trim() || t('preview.company')}
      </div>
      <div className="mt-1 flex items-baseline gap-3 text-[34px] font-semibold tracking-[-0.025em]">
        {t('preview.team')}
        <motion.span
          key={s.people.length}
          initial={{ y: 8, opacity: 0 }}
          animate={{ y: 0, opacity: 1 }}
          className="text-faint"
        >
          {s.people.length + 1}
        </motion.span>
      </div>
      <div className="mt-6 border-t border-line">
        <Row label={me} sub={t('preview.you', { role })} i={2} pill={t('preview.admin')} />
        <AnimatePresence initial={false}>
          {s.people.map((p, i) => (
            <motion.div
              key={p.name}
              initial={{ opacity: 0, height: 0 }}
              animate={{ opacity: 1, height: 'auto' }}
              exit={{ opacity: 0, height: 0 }}
              transition={{ duration: 0.4, ease: EASE }}
              className="overflow-hidden"
            >
              <Row label={p.name} sub={p.sub} i={i + 3} pill={t('preview.invited')} fresh />
            </motion.div>
          ))}
        </AnimatePresence>
      </div>
      {s.people.length === 0 && (
        <div className="mt-2 flex h-[68px] items-center gap-4 rounded-2xl border border-dashed border-line px-4 text-[14px] text-faint">
          <span className="flex size-9 items-center justify-center rounded-full border border-dashed border-line-strong">
            +
          </span>
          {t('preview.teamEmpty')}
        </div>
      )}
      <p className="mt-auto mb-16 max-w-[26rem] text-[14px] leading-relaxed text-muted">
        {t('preview.teamRule')}
      </p>
    </div>
  );
}

function Row({
  label,
  sub,
  i,
  pill,
  fresh,
}: {
  label: string;
  sub: string;
  i: number;
  pill: string;
  fresh?: boolean;
}) {
  return (
    <div className="flex items-center gap-3.5 border-b border-line py-3.5">
      <Avatar label={label} i={i} size={36} />
      <div className="min-w-0 flex-1">
        <div className="truncate text-[15px] font-semibold">{label}</div>
        <div className="truncate text-[13px] text-faint">{sub}</div>
      </div>
      <span
        className={cn(
          'rounded-full px-3 py-1 text-[12px] font-medium',
          fresh ? 'bg-f2/20 text-[#1c7a49] dark:text-success' : 'bg-paper text-muted',
        )}
      >
        {pill}
      </span>
    </div>
  );
}
