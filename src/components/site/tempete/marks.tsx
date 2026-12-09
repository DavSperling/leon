'use client';

import { motion } from 'motion/react';
import type { CSSProperties, ReactNode } from 'react';
import { cn } from '@/lib/verre/cn';
import { useInstant } from '@/lib/verre/instant';

// Les marques de la tempête, partagées par l'accueil et les autres pages : les couleurs des sources (un mot surligné,
// son drapeau et sa feuille ont la même couleur), le drapeau numéroté, le surligneur qui se trace, la feuille qui se
// pose, l'avatar et « Exemple fictif ».

export const TONE = {
  1: { solid: '#ff6fb0', soft: 'rgba(255,111,176,.34)' },
  2: { solid: '#44d98a', soft: 'rgba(68,217,138,.36)' },
  3: { solid: '#5aaeff', soft: 'rgba(90,174,255,.34)' },
  4: { solid: '#ffad3d', soft: 'rgba(255,173,61,.4)' },
} as const;
export type Tone = keyof typeof TONE;

export const EASE = [0.16, 1, 0.3, 1] as const;
export const SPRING = { type: 'spring', stiffness: 420, damping: 34 } as const;
export const NB = ' ';

/** Le drapeau : le renvoi numéroté, à la couleur de sa source (son chiffre reste à l'encre, même en sombre). */
export function Flag({
  n,
  tone = n as Tone,
  className,
  style,
}: {
  n: number | string;
  tone?: Tone;
  className?: string;
  style?: CSSProperties;
}) {
  return (
    <span
      className={cn(
        'inline-flex h-[19px] w-[25px] shrink-0 items-center justify-center rounded-[3px] pr-[5px] align-middle text-[11px] font-semibold leading-none text-[#0f0f0d] tabular-nums',
        className,
      )}
      style={{
        background: TONE[tone].solid,
        clipPath: 'polygon(0 0,100% 0,78% 50%,100% 100%,0 100%)',
        ...style,
      }}
    >
      {n}
    </span>
  );
}

/** Un passage surligné à la couleur de sa source ; « on » le trace de gauche à droite. */
export function Hl({
  tone,
  on = true,
  delay = 0,
  children,
}: {
  tone: Tone;
  on?: boolean;
  delay?: number;
  children: ReactNode;
}) {
  const c = TONE[tone].soft;
  return (
    <motion.span
      initial={false}
      animate={{ backgroundSize: on ? '100% 100%' : '0% 100%' }}
      transition={{ duration: 0.55, delay, ease: EASE }}
      style={{
        // le trait de surligneur : une bande de couleur unie sous la moitié basse des lettres (arrêts nets, pas de fondu)
        backgroundImage: `linear-gradient(transparent 50%, ${c} 50%, ${c} 94%, transparent 94%)`, // taste-skill-ignore
        backgroundRepeat: 'no-repeat',
        WebkitBoxDecorationBreak: 'clone',
        boxDecorationBreak: 'clone',
        padding: '0 .08em',
      }}
    >
      {children}
    </motion.span>
  );
}

/** Une feuille qui tombe, bascule et se pose à plat. Sans animation, elle est posée d'emblée. */
export function Land({
  children,
  show,
  i = 0,
  className,
}: {
  children: ReactNode;
  show: boolean;
  i?: number;
  className?: string;
}) {
  const instant = useInstant();
  return (
    <motion.div
      initial={
        instant
          ? false
          : { opacity: 0, rotateX: -52, rotateZ: [-3.5, 2.5, -2][i % 3], y: -48, z: 80 }
      }
      animate={show || instant ? { opacity: 1, rotateX: 0, rotateZ: 0, y: 0, z: 0 } : undefined}
      transition={{
        type: 'spring',
        stiffness: 160,
        damping: 21,
        mass: 0.9,
        delay: 0.14 * i,
        opacity: { duration: 0.25, delay: 0.14 * i },
      }}
      style={{ transformPerspective: 1000, transformOrigin: '50% 0%' }}
      className={className}
    >
      {children}
    </motion.div>
  );
}

const AVATAR = ['#ff6fb0', '#44d98a', '#5aaeff', '#ffad3d'];
const initials = (s: string) =>
  s
    .split(/[\s._-]+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase())
    .join('');

/** Les initiales d'une personne de l'exemple, sur une pastille de couleur. Décoratif. */
export function Avatar({ label, i, size = 32 }: { label: string; i: number; size?: number }) {
  return (
    <span
      aria-hidden="true"
      className="inline-flex shrink-0 items-center justify-center rounded-full font-semibold text-[#0f0f0d]"
      style={{
        width: size,
        height: size,
        fontSize: size * 0.38,
        background: AVATAR[i % AVATAR.length],
      }}
    >
      {initials(label)}
    </span>
  );
}

export const Fictif = ({ children, className }: { children: ReactNode; className?: string }) => (
  <span className={cn('text-[12px] font-medium text-muted', className)}>{children}</span>
);

export function CheckIcon({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 16 16"
      aria-hidden="true"
      className={cn('size-3', className)}
      fill="none"
      stroke="currentColor"
      strokeWidth="2.2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M3.5 8.5l3 3 6-7" />
    </svg>
  );
}
