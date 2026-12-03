'use client';

import { motion } from 'motion/react';
import type { ReactNode } from 'react';
import { Logo } from '@/components/verre/shell/brand';
import { EASE, SPRING } from './messages';

// Le milieu d'une nouvelle discussion (maquette du 02/12) : le logo sur sa tuile d'encre, la question en titre ; le champ
// et les questions à essayer montent ensuite, l'un après l'autre.

/** Monte en se précisant (flou, puis net), à son rang dans la page. */
export function Rise({
  i,
  className,
  children,
}: {
  i: number;
  className?: string;
  children: ReactNode;
}) {
  return (
    <motion.div
      initial={{ opacity: 0, y: 14, filter: 'blur(4px)' }}
      animate={{ opacity: 1, y: 0, filter: 'blur(0px)' }}
      transition={{ delay: 0.12 + i * 0.06, duration: 0.55, ease: EASE }}
      className={className}
    >
      {children}
    </motion.div>
  );
}

export function NewThreadIntro({ title }: { title: string }) {
  return (
    <>
      <motion.span
        aria-hidden="true"
        initial={{ scale: 0.6, opacity: 0 }}
        animate={{ scale: 1, opacity: 1 }}
        transition={SPRING}
        className="flex size-12 items-center justify-center rounded-2xl bg-ink"
      >
        <Logo className="size-6" />
      </motion.span>
      <Rise i={1}>
        <h2 className="mt-5 text-center text-[26px] font-semibold tracking-[-0.02em] text-balance text-fg">
          {title}
        </h2>
      </Rise>
    </>
  );
}
