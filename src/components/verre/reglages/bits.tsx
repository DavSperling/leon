'use client';

import { AnimatePresence, motion } from 'motion/react';
import { useTranslations } from 'next-intl';
import { type ComponentProps, type ReactNode, useEffect, useState } from 'react';
import { SidePanel, Switch } from '@/components/verre';
import { TextEffect } from '@/components/verre/motion';
import { cn } from '@/lib/verre';

// Les pièces de la maquette du 02/12 (reglages.tsx et ui.tsx du prototype), reprises classe pour classe pour Réglages et
// Administration : le bouton à cinq sortes, la carte qui monte, le titre de carte, le champ libellé, la pastille d'état,
// le choix en segments, le champ qui copie, le panneau de droite, la ligne qu'on corrige sur place. Seules les couleurs
// passent par les jetons du kit, pour les deux thèmes : paper = selected, white = sheet, faint = muted, rouge =
// destructive, text-paper = text-on-ink.

export const EASE = [0.16, 1, 0.3, 1] as const;
export const SPRING = { type: 'spring', stiffness: 420, damping: 34 } as const;

/** L'arrivée d'un bloc : il monte et se précise, l'un après l'autre. */
export const rise = (i: number) => ({
  initial: { opacity: 0, y: 14, filter: 'blur(4px)' },
  animate: { opacity: 1, y: 0, filter: 'blur(0px)' },
  transition: { delay: 0.12 + i * 0.06, duration: 0.55, ease: EASE },
});

export const inputCls =
  'h-10 w-full rounded-xl border border-line bg-sheet px-3.5 text-[14px] text-fg outline-none transition-[border-color,box-shadow] duration-200 placeholder:text-muted focus:border-ink focus:shadow-[0_0_0_4px_rgba(15,15,13,0.06)] disabled:bg-selected disabled:text-muted';

/** Une roue qui tourne : un travail en cours. Décorative, le mot est à côté. */
export function Spinner({ className }: { className?: string }) {
  return (
    <motion.span
      aria-hidden="true"
      className={cn(
        'inline-block size-4 shrink-0 rounded-full border-2 border-current border-t-transparent',
        className,
      )}
      animate={{ rotate: 360 }}
      transition={{ duration: 0.75, repeat: Infinity, ease: 'linear' }}
    />
  );
}

type BtnKind = 'primary' | 'ghost' | 'quiet' | 'danger' | 'danger-ghost';

export function Btn({
  kind = 'ghost',
  busy,
  disabled,
  className,
  children,
  type = 'button',
  ...props
}: { kind?: BtnKind; busy?: boolean; children: ReactNode } & Omit<
  ComponentProps<typeof motion.button>,
  'children'
>) {
  return (
    <motion.button
      type={type}
      whileTap={disabled || busy ? undefined : { scale: 0.97 }}
      disabled={disabled || busy}
      aria-busy={busy || undefined}
      className={cn(
        'flex shrink-0 items-center justify-center gap-2 font-medium transition-[opacity,background-color,border-color] disabled:cursor-not-allowed',
        kind === 'primary' &&
          'h-10 rounded-xl bg-ink px-4 text-[14px] text-on-ink disabled:opacity-30',
        kind === 'danger' &&
          'h-10 rounded-xl bg-destructive px-4 text-[14px] text-on-ink disabled:opacity-30',
        kind === 'ghost' &&
          'h-9 rounded-xl border border-line bg-sheet px-3.5 text-[13px] text-fg hover:border-line-strong disabled:opacity-40',
        kind === 'danger-ghost' &&
          'h-9 rounded-xl border border-destructive/25 px-3.5 text-[13px] text-destructive hover:bg-destructive/5',
        kind === 'quiet' &&
          'h-8 rounded-lg px-2.5 text-[13px] text-muted hover:bg-selected hover:text-fg',
        className,
      )}
      {...props}
    >
      {busy && <Spinner className="size-3.5" />}
      {children}
    </motion.button>
  );
}

/** Une carte blanche qui monte à son tour (`i`). */
export function Card({
  i = 0,
  className,
  children,
  ...props
}: { i?: number; className?: string; children: ReactNode } & Omit<
  ComponentProps<typeof motion.section>,
  'children'
>) {
  return (
    <motion.section
      {...rise(i)}
      className={cn('rounded-2xl border border-line bg-sheet p-5', className)}
      {...props}
    >
      {children}
    </motion.section>
  );
}

/** Le titre d'une carte, avec ce qui se pose à sa droite. */
export function H({
  children,
  right,
  id,
}: {
  children: ReactNode;
  right?: ReactNode;
  id?: string;
}) {
  return (
    <div className="flex min-h-9 items-center justify-between gap-4">
      <h2 id={id} className="text-[15px] font-semibold">
        {children}
      </h2>
      {right}
    </div>
  );
}

/** Un champ et son libellé ; à droite du libellé, une aide discrète, ou une erreur en rouge (`bad`). */
export function Field({
  label,
  hint,
  bad,
  children,
}: {
  label: ReactNode;
  hint?: ReactNode;
  bad?: boolean;
  children: ReactNode;
}) {
  return (
    // biome-ignore lint/a11y/noLabelWithoutControl: le champ est l'enfant du libellé
    <label className="block">
      <span className="mb-1.5 flex items-baseline justify-between gap-3 text-[13px] font-medium">
        {label}
        <AnimatePresence mode="wait">
          {hint && (
            <motion.span
              key={String(bad)}
              role={bad ? 'alert' : undefined}
              initial={{ opacity: 0, y: 3 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0 }}
              className={cn(
                'text-right text-[12px] font-normal',
                bad ? 'text-destructive' : 'text-muted',
              )}
            >
              {hint}
            </motion.span>
          )}
        </AnimatePresence>
      </span>
      {children}
    </label>
  );
}

/** Le code à 6 chiffres d'une application d'authentification. */
export function CodeInput({
  value,
  onChange,
  autoFocus,
}: {
  value: string;
  onChange: (v: string) => void;
  autoFocus?: boolean;
}) {
  return (
    <input
      value={value}
      onChange={(e) => onChange(e.target.value.replace(/\D/g, '').slice(0, 6))}
      inputMode="numeric"
      autoComplete="one-time-code"
      placeholder="000000"
      // biome-ignore lint/a11y/noAutofocus: le seul champ de l'étape, dans un panneau qui vient de s'ouvrir
      autoFocus={autoFocus}
      className={cn(
        inputCls,
        'h-12 text-center font-mono text-[20px] tracking-[0.5em] placeholder:text-line-strong',
      )}
    />
  );
}

export function Check({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 16 16"
      aria-hidden="true"
      className={cn('size-4', className)}
      fill="none"
      stroke="currentColor"
      strokeWidth="2.2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="m3.5 8.5 3 3 6-7" />
    </svg>
  );
}

/** L'état d'une chose, en mots : neutre, en attente, ou bon (avec sa coche). */
export function Pill({
  tone,
  children,
}: {
  tone: 'neutre' | 'attente' | 'ok';
  children: ReactNode;
}) {
  return (
    <motion.span
      key={String(children)}
      initial={{ opacity: 0, scale: 0.9 }}
      animate={{ opacity: 1, scale: 1 }}
      transition={SPRING}
      className={cn(
        'inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[12px] font-medium',
        tone === 'neutre' && 'bg-selected text-muted',
        tone === 'attente' && 'bg-f4/20 text-warning',
        tone === 'ok' && 'bg-f2/20 text-success',
      )}
    >
      {tone === 'ok' && <Check className="size-3" />}
      {children}
    </motion.span>
  );
}

/** Un choix parmi quelques-uns, en segments ; `id` nomme la pastille qui glisse (unique dans la page). */
export function Segmented<T extends string>({
  id,
  label,
  value,
  options,
  onChange,
  disabled,
}: {
  id: string;
  label: string;
  value: T | null;
  options: readonly { v: T; label: string }[];
  onChange: (v: T) => void;
  disabled?: boolean;
}) {
  return (
    // biome-ignore lint/a11y/useSemanticElements: un groupe de boutons bascule, pas un formulaire (fieldset)
    <div role="group" aria-label={label} className="flex rounded-xl bg-selected p-1">
      {options.map((o) => (
        <button
          key={o.v}
          type="button"
          aria-pressed={value === o.v}
          disabled={disabled}
          onClick={() => onChange(o.v)}
          className={cn(
            'relative h-9 min-w-0 flex-1 rounded-lg text-[13px] font-medium disabled:cursor-not-allowed',
            value === o.v ? 'text-fg' : 'text-muted',
          )}
        >
          {value === o.v && (
            <motion.span
              layoutId={id}
              className="absolute inset-0 rounded-lg bg-sheet shadow-[0_1px_3px_rgba(15,15,13,0.1)]"
              transition={SPRING}
            />
          )}
          <span className="relative block truncate px-1">{o.label}</span>
        </button>
      ))}
    </div>
  );
}

/** Une valeur à copier : le bouton dit « Copié » un instant. */
export function CopyField({ value, mono = true }: { value: string; mono?: boolean }) {
  const t = useTranslations('common');
  const [done, setDone] = useState(false);
  useEffect(() => {
    if (!done) return;
    const id = setTimeout(() => setDone(false), 1600);
    return () => clearTimeout(id);
  }, [done]);
  return (
    <div className="flex items-center gap-2 rounded-xl border border-line bg-sheet p-1.5 pl-3.5">
      <code
        title={value}
        className={cn('min-w-0 flex-1 truncate text-[13px]', mono ? 'font-mono' : 'font-sans')}
      >
        {value}
      </code>
      <button
        type="button"
        onClick={() =>
          navigator.clipboard?.writeText(value).then(
            () => setDone(true),
            () => {},
          )
        }
        className="relative h-8 w-[84px] shrink-0 overflow-hidden rounded-lg bg-ink text-[13px] font-medium text-on-ink"
      >
        <AnimatePresence mode="wait" initial={false}>
          <motion.span
            key={String(done)}
            initial={{ y: 12, opacity: 0 }}
            animate={{ y: 0, opacity: 1 }}
            exit={{ y: -12, opacity: 0 }}
            transition={{ duration: 0.18 }}
            className="absolute inset-0 flex items-center justify-center"
          >
            {done ? t('copied') : t('copy')}
          </motion.span>
        </AnimatePresence>
      </button>
      <span className="sr-only" aria-live="polite">
        {done ? t('copied') : ''}
      </span>
    </div>
  );
}

/** L'interrupteur de la maquette (h-6 w-11, pastille de 20 px), sur celui du kit (clavier, lecteur d'écran). */
export function BigSwitch(props: ComponentProps<typeof Switch>) {
  return (
    <Switch
      {...props}
      className={cn(
        'h-6 w-11 [&>span]:size-5 [&[data-state=checked]>span]:translate-x-[22px]',
        props.className,
      )}
    />
  );
}

const WIDTHS = {
  480: 'w-[min(480px,calc(100vw-2*var(--inset)))]',
  520: 'w-[min(520px,calc(100vw-2*var(--inset)))]',
} as const;

/**
 * Le panneau de droite de la maquette : celui du kit (focus, Échap, verrou), à la largeur de la maquette, arrondi de
 * 22 px, sans pied quand le corps porte ses boutons.
 */
export function Sheet({
  width = 480,
  foot,
  className,
  ...props
}: Omit<ComponentProps<typeof SidePanel>, 'foot'> & { width?: 480 | 520; foot?: ReactNode }) {
  return (
    <SidePanel
      {...props}
      foot={foot}
      className={cn(
        'rounded-[22px] [&_header_h2]:text-[19px]',
        WIDTHS[width],
        !foot && '[&_.panel-foot]:hidden',
        className,
      )}
    />
  );
}

/** Le titre de la page, mot à mot, et ce qui se pose à sa droite. */
export function PageTitle({
  title,
  sub,
  children,
}: {
  title: string;
  sub?: string;
  children?: ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-6">
      <div>
        <TextEffect
          as="h1"
          per="word"
          preset="fade-in-blur"
          speedReveal={1.6}
          className="text-[34px] leading-none font-semibold tracking-[-0.03em]"
        >
          {title}
        </TextEffect>
        {sub && (
          <motion.p
            initial={{ opacity: 0, y: 4 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.15, duration: 0.45, ease: EASE }}
            className="mt-3 text-[15px] text-muted"
          >
            {sub}
          </motion.p>
        )}
      </div>
      {children}
    </div>
  );
}

/**
 * Une ligne qu'on corrige sur place ou qu'on retire. Les actions passent par-dessus la fin du texte au survol (et au
 * focus), pour que le texte garde toute la largeur. `textId` nomme le texte : chaque bouton se lit avec lui.
 */
export function Line({
  textId,
  children,
  editor,
  actions,
  below,
}: {
  textId: string;
  children: ReactNode;
  /** Le formulaire de correction, à la place du texte. */
  editor?: ReactNode;
  actions?: ReactNode;
  below?: ReactNode;
}) {
  return (
    <motion.li
      layout="position"
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, x: 24, transition: { duration: 0.2 } }}
      className="group relative border-b border-line px-5 py-3 last:border-b-0"
    >
      {editor ?? (
        <div className="flex items-start gap-4">
          <div
            id={textId}
            className="min-w-0 flex-1 pt-1 text-[14px] leading-[1.5] [overflow-wrap:anywhere]"
          >
            {children}
          </div>
          {actions && (
            <div className="absolute top-2 right-3 flex gap-0.5 bg-[linear-gradient(to_right,transparent,var(--glass)_28px)] pl-9 opacity-0 transition-opacity duration-200 group-hover:opacity-100 focus-within:opacity-100 max-md:static max-md:bg-none max-md:pl-0 max-md:opacity-100">
              {actions}
            </div>
          )}
        </div>
      )}
      {below}
    </motion.li>
  );
}

/** La correction d'une ligne : un champ, Enregistrer, Annuler (Entrée enregistre, Échap annule). */
export function LineEditor({
  value,
  onChange,
  onSave,
  onCancel,
  busy,
  maxLength,
  label,
}: {
  value: string;
  onChange: (v: string) => void;
  onSave: () => void;
  onCancel: () => void;
  busy?: boolean;
  maxLength?: number;
  label: string;
}) {
  const t = useTranslations('reglages');
  return (
    <div className="flex items-center gap-2 max-sm:flex-wrap">
      <input
        // biome-ignore lint/a11y/noAutofocus: la correction s'ouvre sur un clic, le curseur y va
        autoFocus
        aria-label={label}
        value={value}
        maxLength={maxLength}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            onSave();
          }
          if (e.key === 'Escape') onCancel();
        }}
        className={inputCls}
      />
      <Btn kind="primary" busy={busy} disabled={!value.trim()} onClick={onSave}>
        {t('save')}
      </Btn>
      <Btn kind="quiet" onClick={onCancel}>
        {t('cancel')}
      </Btn>
    </div>
  );
}

/** Une clé : un jeton personnel. */
export function KeyGlyph({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      aria-hidden="true"
      className={cn('size-5', className)}
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <circle cx="8" cy="15" r="4" />
      <path d="m11 12 8-8M16 7l2.5 2.5M14 9l2 2" />
    </svg>
  );
}

/** Un portable : un ordinateur connecté. */
export function LaptopGlyph({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      aria-hidden="true"
      className={cn('size-5', className)}
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <rect x="4.5" y="5" width="15" height="10.5" rx="1.5" />
      <path d="M2.5 19h19" />
    </svg>
  );
}

/** Le logo d'une application qui n'est pas une source (Claude, Codex, Cursor), depuis public/logos. */
export function AppLogo({ src, className }: { src: string; className?: string }) {
  return (
    // biome-ignore lint/performance/noImgElement: petit logo statique, rien à optimiser
    <img src={src} alt="" aria-hidden="true" className={cn('size-5 object-contain', className)} />
  );
}
