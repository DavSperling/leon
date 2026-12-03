'use client';

import { X } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { useTranslations } from 'next-intl';
import { Dialog as RDialog } from 'radix-ui';
import { type ComponentProps, type ReactNode, useRef } from 'react';
import { Logo } from '@/components/verre/shell/brand';
import { useReturnFocus } from '@/components/verre/ui/dialog';
import { cn } from '@/lib/verre/cn';

// Les pièces de l'Accueil refait d'après la maquette du 02/12 (leon-maquettes/onboarding, accueil.tsx et ui.tsx) : ses
// boutons, son panneau qui glisse depuis la droite, ses choix. Le kit (ui/*) garde son propre dessin ; ces pièces ne
// servent qu'ici, au dessin de la maquette, avec les jetons de Leon (les deux thèmes).

export const EASE = [0.16, 1, 0.3, 1] as const;
export const SPRING = { type: 'spring', stiffness: 420, damping: 34 } as const;

/** L'entrée d'un bloc : il monte et se défloute, l'un après l'autre. */
export const rise = (i: number) => ({
  initial: { opacity: 0, y: 14, filter: 'blur(4px)' },
  animate: { opacity: 1, y: 0, filter: 'blur(0px)' },
  transition: { delay: 0.12 + i * 0.06, duration: 0.55, ease: EASE },
});

const TONES = {
  ink: 'h-10 rounded-xl bg-ink px-4 text-ui font-medium text-on-ink hover:bg-accent-hover',
  line: 'h-10 rounded-xl border border-line bg-sheet px-3.5 text-ui font-medium text-fg hover:border-line-strong',
  quiet: 'h-10 rounded-xl px-3 text-ui font-medium text-muted hover:bg-desk hover:text-fg',
  danger: 'h-10 rounded-xl px-3 text-ui font-medium text-destructive hover:bg-destructive-soft',
} as const;

/** Un bouton de la maquette. En cours : il garde le focus, avale le clic, et une roue le dit. */
export function Btn({
  tone = 'line',
  loading,
  className,
  children,
  onClick,
  type = 'button',
  ...props
}: ComponentProps<'button'> & { tone?: keyof typeof TONES; loading?: boolean }) {
  return (
    <button
      type={type}
      aria-busy={loading || undefined}
      onClick={loading ? (event) => event.preventDefault() : onClick}
      className={cn(
        'inline-flex shrink-0 items-center justify-center gap-2 whitespace-nowrap transition-colors duration-150 disabled:pointer-events-none disabled:opacity-50 aria-busy:cursor-progress',
        TONES[tone],
        className,
      )}
      {...props}
    >
      {loading && <Spinner className="size-3" />}
      {children}
    </button>
  );
}

export function Spinner({ className }: { className?: string }) {
  return (
    <motion.span
      aria-hidden="true"
      className={cn(
        'inline-block size-4 rounded-full border-2 border-current border-t-transparent',
        className,
      )}
      animate={{ rotate: 360 }}
      transition={{ duration: 0.75, repeat: Number.POSITIVE_INFINITY, ease: 'linear' }}
    />
  );
}

/** La marque de Leon dans une pastille d'encre (elle reste d'encre dans le thème sombre). */
export function LeonMark({ className, logo = 'size-4' }: { className?: string; logo?: string }) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        'flex shrink-0 items-center justify-center bg-flag-ink dark:border dark:border-line-strong',
        className,
      )}
    >
      <Logo className={logo} />
    </span>
  );
}

/** Leon parle : sa marque, puis sa phrase. */
export function LeonSays({ children, id }: { children: ReactNode; id?: string }) {
  return (
    <div className="flex gap-3">
      <motion.span
        initial={{ scale: 0.6, opacity: 0 }}
        animate={{ scale: 1, opacity: 1 }}
        transition={SPRING}
      >
        <LeonMark className="size-8 rounded-xl" />
      </motion.span>
      <p
        id={id}
        dir="auto"
        className="pt-1 text-[16px] leading-[1.5] font-medium text-fg [overflow-wrap:anywhere]"
      >
        {children}
      </p>
    </div>
  );
}

/** Un choix : une tuile bouton ; la choisie prend l'encre. */
export function Choice({
  on,
  className,
  ...props
}: ComponentProps<typeof motion.button> & { on?: boolean }) {
  return (
    <motion.button
      type="button"
      whileTap={{ scale: 0.97 }}
      aria-pressed={on}
      className={cn(
        'min-h-11 rounded-xl border px-4 py-2 text-ui font-medium transition-colors [overflow-wrap:anywhere] disabled:opacity-50 aria-busy:cursor-progress',
        on ? 'border-ink bg-ink text-on-ink' : 'border-line bg-sheet text-fg hover:border-fg',
        className,
      )}
      {...props}
    />
  );
}

/** Un champ d'une ligne, à la façon de la maquette ; son nom est porté par `aria-label`. */
export const FIELD =
  'h-11 w-full min-w-0 rounded-xl border border-line bg-sheet px-3.5 text-ui text-fg outline-none placeholder:text-muted focus:border-fg';

/**
 * Le panneau de la maquette : il glisse depuis la droite, au-dessus de toute la page, en carte arrondie. Une feuille
 * modale (Radix) : Échap et un clic dehors la ferment, le focus revient à ce qui l'a ouverte. À l'ouverture, le focus
 * va à `data-autofocus` s'il y en a un. `busy` fige le corps (inert) pendant qu'un geste travaille.
 */
export function Sheet({
  open,
  onOpenChange,
  title,
  sub,
  picture,
  width = 460,
  busy,
  big,
  children,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: ReactNode;
  sub?: ReactNode;
  picture?: ReactNode;
  width?: number;
  busy?: boolean;
  /** Le titre en 19 px (le nom d'un panneau) ; sinon 18 px (l'objet d'un mail). */
  big?: boolean;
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
    <RDialog.Root open={open} onOpenChange={onOpenChange}>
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
                      className={cn(
                        'truncate text-left font-semibold tracking-[-0.01em]',
                        big ? 'text-[19px]' : 'text-[18px]',
                      )}
                    >
                      {title}
                    </RDialog.Title>
                    {sub && (
                      <div className="flex min-w-0 items-center gap-1.5 text-label text-muted">
                        {sub}
                      </div>
                    )}
                  </div>
                  <RDialog.Close
                    aria-label={t('close')}
                    className="flex size-9 shrink-0 items-center justify-center rounded-full text-muted transition-colors hover:bg-desk hover:text-fg"
                  >
                    <X aria-hidden="true" className="size-4" strokeWidth={1.8} />
                  </RDialog.Close>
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
