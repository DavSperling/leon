'use client';

import { X } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { useTranslations } from 'next-intl';
import { Dialog as RDialog } from 'radix-ui';
import { type ComponentProps, type ReactNode, useEffect, useRef, useState } from 'react';
import { TextEffect } from '@/components/verre/motion';
import { Avatar } from '@/components/verre/ui/avatar';
import { useReturnFocus } from '@/components/verre/ui/dialog';
import { cn } from '@/lib/verre/cn';

// Les pièces de la maquette du 02/12 (leon-maquettes/onboarding, screens2.tsx et ui.tsx) dont se servent Documents et
// Équipe : le titre de page, le panneau qui glisse depuis la droite, les segments, les boutons, les lignes de faits, la
// zone rouge. Reprises des lots Accueil et Agents (look.tsx, bits.tsx), avec les jetons de Leon (les deux thèmes) ; le
// kit (ui/*) garde son propre dessin.

export const EASE = [0.16, 1, 0.3, 1] as const;
export const SPRING = { type: 'spring', stiffness: 420, damping: 34 } as const;

/** L'entrée d'un bloc : il monte et se défloute, l'un après l'autre. */
export const rise = (i: number) => ({
  initial: { opacity: 0, y: 14, filter: 'blur(4px)' },
  animate: { opacity: 1, y: 0, filter: 'blur(0px)' },
  transition: { delay: 0.12 + i * 0.06, duration: 0.55, ease: EASE },
});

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
      transition={{ duration: 0.75, repeat: Number.POSITIVE_INFINITY, ease: 'linear' }}
    />
  );
}

export function Check({ className }: { className?: string }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 16 16"
      className={cn('size-3 shrink-0', className)}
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

/** Une personne à la taille de la maquette (22 à 48 px) : l'avatar du kit, dont les tailles s'arrêtent à cinq. */
export function Face({ name, size }: { name: string; size: number }) {
  return (
    <span
      aria-hidden="true"
      style={{ width: size, height: size, fontSize: Math.round(size * 0.38) }}
      className="inline-flex shrink-0"
    >
      <Avatar name={name} className="size-full text-[length:inherit]" />
    </span>
  );
}

/** Le titre de la page, qui arrive mot à mot, et ce qui se tient à sa droite. */
export function PageTitle({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-4">
      <TextEffect
        as="h1"
        per="word"
        preset="fade-in-blur"
        speedReveal={1.6}
        className="text-[34px] leading-none font-semibold tracking-[-0.03em]"
      >
        {title}
      </TextEffect>
      {children}
    </div>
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
  options: { v: T; label: string }[];
  onChange: (v: T) => void;
  disabled?: boolean;
}) {
  return (
    // biome-ignore lint/a11y/useSemanticElements: un groupe de boutons bascule, pas un formulaire (fieldset)
    <div
      role="group"
      aria-label={label}
      className={cn('flex rounded-xl bg-selected p-1', disabled && 'opacity-60')}
    >
      {options.map((o) => (
        <button
          key={o.v}
          type="button"
          aria-pressed={value === o.v}
          disabled={disabled}
          onClick={() => value !== o.v && onChange(o.v)}
          className={cn(
            'relative h-9 min-w-0 flex-1 rounded-lg px-0.5 text-[13px] font-medium transition-colors disabled:cursor-not-allowed',
            value === o.v ? 'text-fg' : 'text-muted enabled:hover:text-fg',
          )}
        >
          {value === o.v && (
            <motion.span
              layoutId={id}
              className="absolute inset-0 rounded-lg bg-sheet shadow-[0_1px_3px_rgba(15,15,13,0.1)]"
              transition={SPRING}
            />
          )}
          <span className="relative block truncate tracking-[-0.01em]">{o.label}</span>
        </button>
      ))}
    </div>
  );
}

/** Un lien à transmettre : le champ se sélectionne, et le bouton le copie puis dit « Copié ». */
export function CopyField({ value, id, label }: { value: string; id?: string; label: string }) {
  const t = useTranslations('common');
  const [done, setDone] = useState(false);
  useEffect(() => {
    if (!done) return;
    const timer = setTimeout(() => setDone(false), 1600);
    return () => clearTimeout(timer);
  }, [done]);
  return (
    <div className="flex items-center gap-2 rounded-xl border border-line bg-sheet p-1.5 pl-3.5">
      <input
        id={id}
        readOnly
        value={value}
        aria-label={label}
        onFocus={(e) => e.currentTarget.select()}
        className="min-w-0 flex-1 truncate bg-transparent font-mono text-[13px] outline-none"
      />
      <button
        type="button"
        onClick={() => {
          navigator.clipboard?.writeText(value).then(
            () => setDone(true),
            () => {},
          );
        }}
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
            {done ? t('copiedShort') : t('copy')}
          </motion.span>
        </AnimatePresence>
      </button>
      <span className="sr-only" aria-live="polite">
        {done ? t('copiedShort') : ''}
      </span>
    </div>
  );
}

/**
 * Le panneau de la maquette : il glisse depuis la droite, au-dessus de toute la page, en carte arrondie. Une feuille
 * modale (Radix) : Échap et un clic dehors la ferment, le focus revient à ce qui l'a ouverte, et va à l'ouverture sur
 * `data-autofocus` s'il y en a un. `locked` : rien ne la ferme que ses propres boutons (un lien montré une seule fois, un
 * envoi en cours). `busy` fige le corps (inert).
 */
export function Sheet({
  open,
  onOpenChange,
  title,
  sub,
  picture,
  width = 460,
  locked,
  busy,
  children,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: ReactNode;
  sub?: ReactNode;
  picture?: ReactNode;
  width?: number;
  locked?: boolean;
  busy?: boolean;
  children: ReactNode;
}) {
  const t = useTranslations('common');
  const content = useRef<HTMLDivElement>(null);
  const focus = useReturnFocus({
    onOpenAutoFocus: (event) => {
      const first = content.current?.querySelector<HTMLElement>('[data-autofocus]');
      if (!first) return;
      event.preventDefault();
      first.focus({ preventScroll: true });
    },
  });
  return (
    <RDialog.Root open={open} onOpenChange={(next) => (next || !locked) && onOpenChange(next)}>
      <AnimatePresence>
        {open && (
          <RDialog.Portal forceMount>
            <RDialog.Overlay asChild forceMount>
              <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                className="fixed inset-0 z-40 bg-scrim backdrop-blur-[2px]"
              />
            </RDialog.Overlay>
            <RDialog.Content asChild forceMount aria-describedby={undefined} {...focus}>
              <motion.div
                ref={content}
                aria-busy={busy || undefined}
                initial={{ x: width + 60, opacity: 0.6 }}
                animate={{ x: 0, opacity: 1 }}
                exit={{ x: width + 60, opacity: 0.6 }}
                transition={{ type: 'spring', stiffness: 340, damping: 36 }}
                style={{ width: `min(${width}px, calc(100vw - 16px))` }}
                className="fixed inset-y-2 right-2 z-50 flex flex-col overflow-hidden rounded-[22px] border border-line bg-menu text-fg shadow-[0_30px_80px_-20px_rgba(15,15,13,0.45)] outline-none"
              >
                <div className="flex items-center gap-3.5 border-b border-line px-6 py-5">
                  {picture}
                  <div className="min-w-0 flex-1">
                    <RDialog.Title
                      dir="auto"
                      className="truncate text-left text-[19px] font-semibold tracking-[-0.01em]"
                    >
                      {title}
                    </RDialog.Title>
                    {sub && <div className="truncate text-[13px] text-muted">{sub}</div>}
                  </div>
                  {!locked && (
                    <RDialog.Close
                      aria-label={t('close')}
                      className="flex size-9 shrink-0 items-center justify-center rounded-full text-muted transition-colors hover:bg-selected hover:text-fg"
                    >
                      <X aria-hidden="true" className="size-4" strokeWidth={1.8} />
                    </RDialog.Close>
                  )}
                </div>
                <div
                  data-panel-body=""
                  inert={busy || undefined}
                  className="min-h-0 flex-1 overflow-y-auto px-6 py-6"
                >
                  {children}
                </div>
              </motion.div>
            </RDialog.Content>
          </RDialog.Portal>
        )}
      </AnimatePresence>
    </RDialog.Root>
  );
}

/** La recherche de la maquette : 260 px, « Effacer » quand elle a du texte, Échap la vide. */
export function Search({
  label,
  value,
  onChange,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
}) {
  const t = useTranslations('common');
  return (
    <div className="flex h-10 w-[260px] items-center gap-2 rounded-xl border border-line bg-sheet pr-1.5 pl-3.5 focus-within:border-fg max-sm:w-full">
      <input
        type="search"
        aria-label={label}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => e.key === 'Escape' && onChange('')}
        placeholder={label}
        className="min-w-0 flex-1 bg-transparent text-[14px] outline-none placeholder:text-muted [&::-webkit-search-cancel-button]:hidden"
      />
      {value && (
        <button
          type="button"
          onClick={() => onChange('')}
          className="h-7 rounded-lg px-2 text-[12px] font-medium text-muted hover:bg-selected hover:text-fg"
        >
          {t('clear')}
        </button>
      )}
    </div>
  );
}

type ButtonProps = ComponentProps<'button'> & { loading?: boolean };

/** Le bouton d'encre. En cours : il garde le focus, avale le clic, et une roue le dit. */
export function Primary({ loading, className, children, onClick, ...props }: ButtonProps) {
  return (
    <button
      type="button"
      aria-busy={loading || undefined}
      onClick={loading ? (e) => e.preventDefault() : onClick}
      className={cn(
        'flex h-10 shrink-0 items-center gap-2 rounded-xl bg-ink px-4 text-[14px] font-medium whitespace-nowrap text-on-ink transition-transform active:scale-[0.97] disabled:opacity-40 aria-busy:cursor-progress',
        className,
      )}
      {...props}
    >
      {loading && <Spinner className="size-3" />}
      {children}
    </button>
  );
}

export function Secondary({ loading, className, children, onClick, ...props }: ButtonProps) {
  return (
    <button
      type="button"
      aria-busy={loading || undefined}
      onClick={loading ? (e) => e.preventDefault() : onClick}
      className={cn(
        'flex h-10 items-center justify-center gap-2 rounded-xl border border-line bg-sheet px-4 text-[14px] font-medium whitespace-nowrap hover:border-line-strong disabled:opacity-50 aria-busy:cursor-progress',
        className,
      )}
      {...props}
    >
      {loading && <Spinner className="size-3" />}
      {children}
    </button>
  );
}

/** Des faits, en lignes : le nom à gauche, la valeur à droite. */
export function Rows({ rows }: { rows: [string, ReactNode][] }) {
  return (
    <dl className="divide-y divide-line rounded-2xl border border-line bg-sheet">
      {rows.map(([k, v]) => (
        <div
          key={k}
          className="flex min-h-12 items-center justify-between gap-4 px-4 py-2 text-[14px]"
        >
          <dt className="shrink-0 text-muted">{k}</dt>
          <dd className="min-w-0 truncate text-right font-medium">{v}</dd>
        </div>
      ))}
    </dl>
  );
}

export function Label({ children, id }: { children: ReactNode; id?: string }) {
  return (
    <div id={id} className="mb-2.5 text-[13px] font-semibold">
      {children}
    </div>
  );
}

/** Un geste définitif : un lien rouge, puis une question avec « Garder » et le oui. */
export function DangerZone({
  label,
  text,
  yes,
  onYes,
  busy,
  className,
}: {
  label: string;
  text: string;
  yes: string;
  onYes: () => void;
  busy?: boolean;
  className?: string;
}) {
  const t = useTranslations('team');
  const [ask, setAsk] = useState(false);
  return (
    <div className={cn('mt-8', className)}>
      <AnimatePresence mode="wait" initial={false}>
        {ask ? (
          <motion.div
            key="ask"
            ref={(el) => el?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })}
            role="group"
            aria-label={label}
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.2 }}
            className="rounded-2xl border border-destructive-line bg-destructive-soft p-4"
          >
            <p className="text-[14px] leading-[1.5]">{text}</p>
            <div className="mt-3 flex justify-end gap-2">
              <button
                type="button"
                // biome-ignore lint/a11y/noAutofocus: la question vient de paraître, le retour prend le focus
                autoFocus
                disabled={busy}
                onClick={() => setAsk(false)}
                className="h-9 rounded-xl border border-line bg-sheet px-3.5 text-[13px] font-medium hover:border-line-strong"
              >
                {t('keep')}
              </button>
              <button
                type="button"
                aria-busy={busy || undefined}
                onClick={busy ? undefined : onYes}
                className="flex h-9 items-center gap-2 rounded-xl bg-destructive px-3.5 text-[13px] font-medium text-on-ink-danger aria-busy:cursor-progress"
              >
                {busy && <Spinner className="size-3" />}
                {yes}
              </button>
            </div>
          </motion.div>
        ) : (
          <motion.button
            key="btn"
            type="button"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={() => setAsk(true)}
            className="text-[14px] font-medium text-destructive hover:underline"
          >
            {label}
          </motion.button>
        )}
      </AnimatePresence>
    </div>
  );
}

/** L'interrupteur de la maquette : une pastille qui glisse. */
export function Switch({
  on,
  onChange,
  label,
  describedBy,
  disabled,
}: {
  on: boolean;
  onChange: () => void;
  label: string;
  describedBy?: string;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label={label}
      aria-describedby={describedBy}
      disabled={disabled}
      onClick={onChange}
      className={cn(
        'relative h-6 w-11 shrink-0 rounded-full transition-colors duration-300 disabled:opacity-60',
        on ? 'bg-ink' : 'bg-line-strong',
      )}
    >
      <motion.span
        layout
        transition={SPRING}
        className={cn(
          'absolute top-0.5 size-5 rounded-full bg-white shadow',
          on ? 'right-0.5' : 'left-0.5',
        )}
      />
    </button>
  );
}
