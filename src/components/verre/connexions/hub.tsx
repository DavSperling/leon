'use client';

import { AnimatePresence, motion } from 'motion/react';
import { useTranslations } from 'next-intl';
import { createRef, type RefObject, useEffect, useMemo, useRef, useState } from 'react';
import { ToolLogo } from '@/components/verre';
import { AnimatedBeam, DotPattern, TextEffect } from '@/components/verre/motion';
import { Logo } from '@/components/verre/shell/brand';
import type { ProviderFamily } from '@/lib/providers';
import { cn, useInstant } from '@/lib/verre';
import type { CatalogItem } from '@/server/connectors/catalog';
import { EASE, rise, SPRING } from './bits';

/*
 * Le haut de Connexions, dessin de la maquette du 02/12 : le titre et ce que Leon lit, et à droite les outils branchés
 * sur un arc, qui coulent vers Leon (un trait animé par outil, de la couleur de sa famille ; lent et gris en pause ;
 * aucun trait pour un outil en panne, marqué d'un point rouge). Décoratif : la phrase dit la même chose. Sous 1280 px,
 * l'arc s'efface ; en mouvement réduit, les traits ne coulent pas.
 */

const CX = 590;
const CY = 112;
const MAX = 9;

const FAMILY_COLOR: Record<ProviderFamily, string> = {
  mails: 'var(--f1)',
  reunions: 'var(--f3)',
  projet: 'var(--f3)',
  crm: 'var(--f4)',
  support: 'var(--f2)',
  dev: 'var(--f2)',
};

export type HubTool = { item: CatalogItem; state: 'ok' | 'paused' | 'error' };

export function Hub({ tools, organization }: { tools: HubTool[]; organization: string }) {
  const t = useTranslations('connections');
  const instant = useInstant();
  const box = useRef<HTMLDivElement>(null);
  const core = useRef<HTMLDivElement>(null);
  const shown = tools.slice(0, MAX);
  const ids = shown.map((x) => x.item.id).join(',');
  // une référence par outil, refaite quand la liste change
  const refs = useMemo(
    () =>
      Object.fromEntries(
        ids
          .split(',')
          .filter(Boolean)
          .map((id) => [id, createRef<HTMLDivElement>()]),
      ) as Record<string, RefObject<HTMLDivElement | null>>,
    [ids],
  );
  const sig = shown.map((x) => x.item.id + x.state).join(',');
  // Les traits attendent que les pastilles soient posées : ils se mesurent sur elles.
  const [ready, setReady] = useState(false);
  useEffect(() => {
    const id = setTimeout(() => setReady(true), 700);
    return () => clearTimeout(id);
  }, []);
  const active = tools.filter((x) => x.state === 'ok').length;
  const broken = tools.filter((x) => x.state === 'error').length;
  const n = shown.length;
  // les outils sur un arc à gauche de Leon
  const pos = (i: number) => {
    const a = n === 1 ? 0 : ((-72 + (144 * i) / (n - 1)) * Math.PI) / 180;
    return { left: CX - 400 * Math.cos(a), top: CY + 80 * Math.sin(a) };
  };

  return (
    <motion.div
      {...rise(0)}
      className="relative overflow-hidden rounded-[22px] bg-selected xl:h-[224px]"
    >
      <DotPattern
        width={20}
        height={20}
        className="text-line-strong/70 [mask-image:radial-gradient(500px_circle_at_75%_50%,white,transparent)]"
      />
      <div className="relative px-9 py-10 xl:absolute xl:top-1/2 xl:left-0 xl:-translate-y-1/2 xl:py-0">
        <TextEffect
          as="h1"
          per="word"
          preset="fade-in-blur"
          className="text-[34px] leading-none font-semibold tracking-[-0.03em]"
        >
          {t('title')}
        </TextEffect>
        <motion.p
          initial={{ opacity: 0, y: 4 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.2, duration: 0.45, ease: EASE }}
          className="mt-3 max-w-[22rem] text-[15px] leading-[1.5] text-muted"
        >
          {t('hubReads', { count: active, organization })}
          {broken > 0 && (
            <span className="text-destructive"> {t('hubBroken', { count: broken })}</span>
          )}
        </motion.p>
      </div>

      {n > 0 && (
        <div
          ref={box}
          aria-hidden="true"
          className="absolute inset-y-0 right-0 w-[680px] max-xl:hidden"
        >
          <AnimatePresence>
            {shown.map((x, i) => {
              const p = pos(i);
              return (
                <motion.div
                  key={x.item.id}
                  ref={refs[x.item.id]}
                  initial={{ opacity: 0, scale: 0.5 }}
                  animate={{ opacity: x.state === 'paused' ? 0.55 : 1, scale: 1 }}
                  exit={{ opacity: 0, scale: 0.5 }}
                  style={{ left: p.left - 23, top: p.top - 23 }}
                  transition={{ ...SPRING, delay: 0.2 + i * 0.05 }}
                  className={cn(
                    'absolute z-10 flex size-[46px] items-center justify-center rounded-2xl border bg-white shadow-[0_6px_16px_-8px_rgba(15,15,13,0.25)]',
                    x.state === 'error' ? 'border-destructive' : 'border-line',
                  )}
                >
                  <ToolLogo kind={x.item.id} size={24} />
                  {x.state === 'error' && (
                    <span className="absolute -top-1 -right-1 size-3 rounded-full border-2 border-white bg-destructive" />
                  )}
                </motion.div>
              );
            })}
          </AnimatePresence>
          <div
            ref={core}
            className="absolute z-10 flex size-[72px] items-center justify-center rounded-[22px] bg-ink shadow-[0_20px_40px_-16px_rgba(15,15,13,0.5)]"
            style={{ left: CX - 36, top: CY - 36 }}
          >
            <Logo className="size-9" />
            {!instant && (
              <motion.span
                className="absolute inset-0 rounded-[22px] border-2 border-ink"
                animate={{ scale: [1, 1.4], opacity: [0.3, 0] }}
                transition={{ duration: 2, repeat: Infinity, ease: 'easeOut' }}
              />
            )}
          </div>
          {ready &&
            !instant &&
            shown.map((x, i) =>
              x.state === 'error' ? null : (
                <AnimatedBeam
                  key={`${x.item.id}|${sig}`}
                  containerRef={box}
                  fromRef={refs[x.item.id] as RefObject<HTMLDivElement | null>}
                  toRef={core}
                  pathColor="var(--line-strong)"
                  pathOpacity={0.55}
                  pathWidth={1.5}
                  gradientStartColor={
                    x.state === 'paused' ? 'var(--line-strong)' : FAMILY_COLOR[x.item.family]
                  }
                  gradientStopColor={
                    x.state === 'paused' ? 'var(--line-strong)' : FAMILY_COLOR[x.item.family]
                  }
                  duration={x.state === 'paused' ? 9 : 3.4}
                  delay={i * 0.4}
                  curvature={(pos(i).top - CY) * -0.3}
                />
              ),
            )}
        </div>
      )}
    </motion.div>
  );
}
