'use client';

import { AnimatePresence, motion } from 'motion/react';
import { useTranslations } from 'next-intl';
import { useEffect, useState } from 'react';
import { cn } from '@/lib/verre';

// Les petites pièces de la maquette du 02/12 que le kit n'a pas : la roue d'un travail en cours, le choix en segments
// (une pastille blanche glisse sous le choix), le champ qui copie. Composées ici, le kit (verre/ui) restant tel quel.

export const EASE = [0.16, 1, 0.3, 1] as const;
export const SPRING = { type: 'spring', stiffness: 420, damping: 34 } as const;

/** L'arrivée d'un bloc : il monte et se précise, l'un après l'autre. */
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
      transition={{ duration: 0.75, repeat: Infinity, ease: 'linear' }}
    />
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
    <div role="group" aria-label={label} className="flex rounded-xl bg-selected p-1">
      {options.map((o) => (
        <button
          key={o.v}
          type="button"
          aria-pressed={value === o.v}
          disabled={disabled}
          onClick={() => onChange(o.v)}
          className={cn(
            'relative min-h-9 min-w-0 flex-1 rounded-lg px-1 py-1 text-[13px] leading-tight font-medium transition-colors disabled:opacity-60',
            value === o.v ? 'text-fg' : 'text-muted hover:text-fg',
          )}
        >
          {value === o.v && (
            <motion.span
              layoutId={id}
              className="absolute inset-0 rounded-lg bg-sheet shadow-[0_1px_3px_rgba(15,15,13,0.1)]"
              transition={SPRING}
            />
          )}
          {/* « Vous, vos managers et ceux à qui vous l'ouvrez » : le segment passe à la ligne plutôt que de couper qui lit */}
          <span className="relative block tracking-[-0.01em] text-balance break-words">
            {o.label}
          </span>
        </button>
      ))}
    </div>
  );
}

/** Un lien à transmettre : il s'ouvre, et le bouton le copie puis dit « Copié ». */
export function CopyField({ value }: { value: string }) {
  const t = useTranslations('common');
  const [done, setDone] = useState(false);
  useEffect(() => {
    if (!done) return;
    const id = setTimeout(() => setDone(false), 1600);
    return () => clearTimeout(id);
  }, [done]);
  return (
    <div className="flex items-center gap-2 rounded-xl border border-line bg-sheet p-1.5 pl-3.5">
      <a
        href={value}
        target="_blank"
        rel="noreferrer"
        className="min-w-0 flex-1 truncate font-mono text-[13px] hover:underline"
      >
        {value}
      </a>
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
