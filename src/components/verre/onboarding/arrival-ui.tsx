'use client';

import { motion } from 'motion/react';
import type { InputHTMLAttributes, ReactNode } from 'react';
import { TextEffect } from '@/components/verre/motion/text-effect';
import type { Department } from '@/lib/onboarding';
import { PROVIDER_FAMILIES } from '@/lib/providers';
import { cn } from '@/lib/verre/cn';

// Les briques de l'arrivée, reprises telles quelles de la maquette du 02/12 (leon-maquettes/onboarding, src/App.tsx) :
// mêmes classes, mêmes durées. Seuls les textes (messages/*.json) et les données changent.

export const EASE = [0.16, 1, 0.3, 1] as const;

/** Les quatre familles de ce que Leon lit, et leur couleur de drapeau (la même dans les deux thèmes). */
export type Kind = 'msg' | 'ticket' | 'doc' | 'client';
export const KIND_COLOR: Record<Kind, string> = {
  msg: '#ff6fb0',
  ticket: '#44d98a',
  doc: '#5aaeff',
  client: '#ffad3d',
};

// Les outils de la maquette gardent sa couleur ; les autres prennent celle de leur famille.
const KIND_OF: Record<string, Kind> = {
  drive: 'doc',
  onedrive: 'doc',
  notion: 'doc',
  confluence: 'doc',
  github: 'ticket',
  gitlab: 'ticket',
  linear: 'ticket',
};
const FAMILY_KIND: Record<string, Kind> = {
  mails: 'msg',
  support: 'msg',
  reunions: 'doc',
  crm: 'client',
  dev: 'ticket',
  projet: 'ticket',
};
export const kindOf = (id: string): Kind =>
  KIND_OF[id] ?? FAMILY_KIND[(PROVIDER_FAMILIES as Record<string, string>)[id] ?? ''] ?? 'doc';

/** Les six rôles de la maquette, et le service gardé en base pour chacun (`@/lib/onboarding`). */
export const ROLES = [
  { id: 'direction', department: 'leadership', kinds: ['client', 'doc', 'msg'] },
  { id: 'commercial', department: 'sales', kinds: ['msg', 'client', 'doc'] },
  { id: 'operations', department: 'operations', kinds: ['msg', 'ticket', 'doc'] },
  { id: 'finance', department: 'operations', kinds: ['doc', 'msg', 'ticket'] },
  { id: 'support', department: 'support', kinds: ['msg', 'doc', 'ticket'] },
  { id: 'tech', department: 'engineering', kinds: ['ticket', 'msg', 'doc'] },
] as const satisfies readonly { id: string; department: Department; kinds: readonly Kind[] }[];
export type RoleId = (typeof ROLES)[number]['id'];

/** Le rôle de la maquette qui montre le mieux un service déjà gardé (« » : aucun). */
export function roleOfDepartment(department: string | null): RoleId | '' {
  switch (department) {
    case 'leadership':
    case 'people':
    case 'legal':
      return 'direction';
    case 'sales':
    case 'marketing':
      return 'commercial';
    case 'operations':
      return 'operations';
    case 'support':
      return 'support';
    case 'engineering':
    case 'product':
    case 'design':
    case 'data':
      return 'tech';
    default:
      return '';
  }
}

export const AVATAR_COLORS = ['#ff6fb0', '#44d98a', '#5aaeff', '#ffad3d'];

export const initials = (s: string) =>
  s
    .replace(/@.*/, '')
    .split(/[\s._-]+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => (w[0] ?? '').toUpperCase())
    .join('') || '?';

export function Logo({ className, draw = false }: { className?: string; draw?: boolean }) {
  const bars = [
    { d: 'M6 9H29', c: '#ff6fb0' },
    { d: 'M7 20H35', c: '#44d98a' },
    { d: 'M9 31H27', c: '#5aaeff' },
  ];
  return (
    <svg viewBox="0 0 40 40" aria-hidden="true" className={cn('size-6 shrink-0', className)}>
      <g transform="rotate(-5 20 20)" fill="none" strokeLinecap="round" strokeWidth="4.5">
        {bars.map((b, i) => (
          <motion.path
            key={b.d}
            d={b.d}
            stroke={b.c}
            initial={draw ? { pathLength: 0, opacity: 0 } : false}
            animate={{ pathLength: 1, opacity: 1 }}
            transition={{ duration: 0.7, delay: 0.15 + i * 0.12, ease: EASE }}
          />
        ))}
      </g>
    </svg>
  );
}

export function ToolLogo({ id, className }: { id: string; className?: string }) {
  // codex n'existe qu'en png ; claude.ai reprend la marque de Claude Code
  const src =
    id === 'codex' ? '/logos/codex.png' : `/logos/${id === 'claude' ? 'claude-code' : id}.svg`;
  return (
    // biome-ignore lint/performance/noImgElement: petit SVG statique, rien à optimiser
    <img src={src} alt="" className={cn('size-5 object-contain', className)} draggable={false} />
  );
}

export function Kbd({ children, dark }: { children: ReactNode; dark?: boolean }) {
  return (
    <kbd
      className={cn(
        'inline-flex h-5 min-w-5 items-center justify-center rounded-md px-1 font-sans text-[11px] font-medium',
        dark ? 'bg-paper/15 text-paper/80' : 'border border-line bg-card text-faint',
      )}
    >
      {children}
    </kbd>
  );
}

export function Avatar({ label, i, size = 32 }: { label: string; i: number; size?: number }) {
  return (
    <span
      aria-hidden="true"
      className="inline-flex shrink-0 items-center justify-center rounded-full font-semibold text-flag-ink"
      style={{
        width: size,
        height: size,
        fontSize: size * 0.38,
        background: AVATAR_COLORS[i % AVATAR_COLORS.length],
      }}
    >
      {initials(label)}
    </span>
  );
}

export function Check({ className }: { className?: string }) {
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

export const INPUT =
  'h-14 w-full rounded-2xl border border-line bg-card px-5 text-[18px] text-ink outline-none transition-[border-color,box-shadow] duration-200 placeholder:text-line-strong focus:border-ink focus:shadow-[0_0_0_4px_rgba(15,15,13,0.06)] aria-invalid:border-destructive read-only:text-muted';

/** Un champ de la maquette ; `error` se lit sous le champ et le marque invalide. */
export function Field({
  label,
  hint,
  error,
  ...props
}: { label: string; hint?: string; error?: string } & InputHTMLAttributes<HTMLInputElement>) {
  return (
    <label className="block">
      <span className="mb-2 flex items-baseline justify-between text-[14px] font-medium text-ink">
        {label}
        {hint && <span className="text-[13px] font-normal text-faint">{hint}</span>}
      </span>
      <input {...props} aria-invalid={error ? true : undefined} className={INPUT} />
      {error && (
        <span role="alert" className="mt-2 block text-[13px] font-medium text-destructive">
          {error}
        </span>
      )}
    </label>
  );
}

/** La question à gauche : son titre mot à mot, sa phrase, puis ce qu'on y répond. */
export function Question({
  title,
  sub,
  children,
}: {
  title: string;
  sub: ReactNode;
  children: ReactNode;
}) {
  return (
    <div>
      <TextEffect
        as="h1"
        per="word"
        preset="fade-in-blur"
        speedReveal={1.6}
        className="text-[44px] font-semibold leading-[1.02] tracking-[-0.03em]"
      >
        {title}
      </TextEffect>
      <motion.p
        initial={{ opacity: 0, y: 6 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ delay: 0.25, duration: 0.5, ease: EASE }}
        className="mt-4 max-w-[30rem] text-[17px] leading-[1.5] text-muted"
      >
        {sub}
      </motion.p>
      <motion.div
        initial={{ opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ delay: 0.35, duration: 0.55, ease: EASE }}
        className="mt-9"
      >
        {children}
      </motion.div>
    </div>
  );
}

/** « a, b et c » ; au-delà de trois, « a, b et N autres » (`more` reçoit les deux premiers et le reste). */
export function listOf(xs: string[], locale: string, more: (first: string, n: number) => string) {
  if (xs.length > 3) return more(xs.slice(0, 2).join(', '), xs.length - 2);
  return new Intl.ListFormat(locale).format(xs);
}

/** Un texte en morceaux, dont un surligné : la valeur `hl` posée dans le message `text`. */
export function segments(
  text: (value: string) => string,
  value: string,
  hl: string,
): { t: string; hl?: string }[] {
  const [before = '', after = ''] = text('\u0001').split('\u0001');
  return [{ t: before.trim() }, { t: value, hl }, { t: after.trim() }].filter(
    (seg) => seg.t !== '',
  );
}
