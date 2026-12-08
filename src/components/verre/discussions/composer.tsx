'use client';

import { ArrowUp } from 'lucide-react';
import { useTranslations } from 'next-intl';
import type { ComponentProps, FormEvent, KeyboardEvent, ReactNode, Ref } from 'react';
import { Kbd, Textarea } from '@/components/verre';
import { DISCUSSION_MESSAGE_MAX_CHARS } from '@/lib/discussion-events';
import { cn } from '@/lib/verre';

// Le champ où l'on demande à Leon (maquette du 02/12) : une barre de 56 px aux coins de 16 px, le champ qui grandit avec
// le texte, et à droite « Demander » : la touche ↵ sous le grand champ d'une nouvelle discussion ; au pied d'une
// discussion (maquette du 08/12), une barre plus fine de 52 px et un rond d'envoi qui se voit même vide. Entrée envoie, Maj + Entrée passe à la ligne, jamais pendant la composition d'un
// caractère accentué.

/** Entrée envoie (sauf Maj + Entrée, et pendant une composition IME). */
export const sendsOnEnter = (event: KeyboardEvent<HTMLTextAreaElement>) =>
  event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing;

type ComposerBoxProps = Omit<ComponentProps<'textarea'>, 'ref'> & {
  id: string;
  label: string;
  /** Une nouvelle discussion : la touche ↵ au lieu du rond d'encre. */
  big?: boolean;
  /** Leon répond : le bouton le dit et ne fait rien (aria-disabled garde le focus). */
  busy?: boolean;
  /** Rien à envoyer : le bouton est désactivé. */
  empty?: boolean;
  textareaRef?: Ref<HTMLTextAreaElement>;
  /** À gauche du bouton : le compteur, près de la limite. */
  aside?: ReactNode;
};

export function ComposerBox({
  id,
  label,
  big,
  busy,
  empty,
  disabled,
  textareaRef,
  aside,
  className,
  ...field
}: ComposerBoxProps) {
  const t = useTranslations('discussions');
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: toute la barre mène au champ, qui porte seul le rôle et le focus
    <div
      // un clic sur la barre, à côté des mots, met le curseur dans le champ
      onMouseDown={(event) => {
        if (disabled || (event.target as HTMLElement).closest('textarea, button, a')) return;
        event.preventDefault();
        event.currentTarget.querySelector('textarea')?.focus();
      }}
      className={cn(
        'flex cursor-text items-end gap-3 border border-line bg-sheet transition-[border-color] duration-150 focus-within:border-fg',
        big
          ? 'min-h-14 rounded-2xl py-3 pr-3 pl-5 shadow-[0_10px_30px_-18px_rgba(15,15,13,0.3)]'
          : 'min-h-[52px] rounded-[22px] py-2 pr-2 pl-[18px] shadow-[var(--sh-2)]',
        disabled && 'cursor-default',
        className,
      )}
    >
      <label htmlFor={id} className="sr-only">
        {label}
      </label>
      <Textarea
        ref={textareaRef}
        id={id}
        // le champ de l'écran : ⌘K y vient (app-shell.tsx)
        data-ask=""
        aria-keyshortcuts="Meta+K Control+K"
        rows={1}
        autoGrow
        maxRows={8}
        maxLength={DISCUSSION_MESSAGE_MAX_CHARS}
        disabled={disabled}
        className={cn(
          // le focus se lit sur la barre entière (son bord s'encre) : pas de second cadre autour des mots
          'min-h-8 flex-1 self-stretch rounded-none border-0 bg-transparent px-0 py-1 text-[16px] leading-6 text-fg shadow-none outline-none placeholder:text-icon hover:border-0 focus-visible:shadow-none focus-visible:ring-0 focus-visible:outline-none disabled:opacity-70',
          // une ligne se tient au milieu du rond d'envoi (36 px, 44 px sur un téléphone)
          !big && 'py-1.5 max-shell:py-2.5',
        )}
        {...field}
      />
      {aside}
      <button
        type="submit"
        aria-label={busy ? t('busy') : t('ask')}
        title={t('ask')}
        aria-disabled={busy || undefined}
        disabled={disabled || (!busy && empty)}
        className={cn(
          'grid shrink-0 place-items-center transition-[background-color,color,opacity,scale] duration-150 active:scale-95 disabled:active:scale-100 aria-disabled:opacity-60',
          big
            ? 'h-8 rounded-lg px-1 text-muted hover:text-fg disabled:opacity-60'
            : 'size-9 rounded-full bg-ink text-on-ink hover:bg-accent-hover disabled:bg-selected disabled:text-icon max-shell:size-11',
        )}
      >
        {big ? <Kbd>↵</Kbd> : <ArrowUp aria-hidden="true" strokeWidth={2} className="size-4" />}
      </button>
    </div>
  );
}

/**
 * Le champ au pied d'une discussion, sous le fil qui défile : ce qui s'y dit (un refus, une réponse qui n'a pas pu venir) est
 * posé dessous, dans le même bloc collé, pour rester toujours visible.
 */
export function Composer({
  value,
  setValue,
  disabled,
  busy,
  onSend,
  below,
}: {
  value: string;
  setValue: (value: string) => void;
  disabled: boolean;
  busy: boolean;
  onSend: (message: string) => void;
  below?: ReactNode;
}) {
  const t = useTranslations('discussions');
  const empty = value.trim() === '';

  function submit(event?: FormEvent<HTMLFormElement>) {
    event?.preventDefault();
    if (disabled || busy || empty) return;
    onSend(value.trim());
    setValue('');
  }

  return (
    <div className="shrink-0 px-12 pt-3 pb-[max(24px,env(safe-area-inset-bottom))] max-shell:px-4 max-shell:pb-[max(12px,env(safe-area-inset-bottom))]">
      <div className="mx-auto max-w-[680px]">
        <form onSubmit={submit}>
          <ComposerBox
            id="question-discussion"
            label={t('composerLabel')}
            value={value}
            onChange={(event) => setValue(event.target.value)}
            onKeyDown={(event) => {
              if (sendsOnEnter(event)) {
                event.preventDefault();
                submit();
              }
            }}
            disabled={disabled}
            busy={busy}
            empty={empty}
            placeholder={disabled ? t('disabledPlaceholder') : t('newQuestionPlaceholder')}
          />
        </form>
        {below && <div className="mt-2.5">{below}</div>}
      </div>
    </div>
  );
}
