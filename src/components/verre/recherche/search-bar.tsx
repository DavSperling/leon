'use client';

import { X } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { useRouter } from 'next/navigation';
import { useLocale, useTranslations } from 'next-intl';
import { type FormEvent, useEffect, useRef, useState, useTransition } from 'react';
import { SYNTAX, SYNTAX_EN } from '@/components/search/examples';
import { SEARCH_INPUT_ID, searchHref } from '@/components/search/url-state';
import { IconButton } from '@/components/verre';
import { Logo } from '@/components/verre/shell/brand';
import { QUERY_MAX_CHARS } from '@/lib/search-limits';
import { nb, useMinWidth } from '@/lib/verre';

/** Le champ qui a le focus attend une saisie : « / » ne doit pas l'interrompre. */
const typing = (el: EventTarget | null) =>
  el instanceof HTMLElement &&
  (el.isContentEditable ||
    /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName) ||
    el.getAttribute('role') === 'combobox');

/**
 * Le champ de la page des résultats (la seule place où chercher sur cet écran : la barre du haut n'y est pas), signé du
 * logo de Leon : il garde les mots qu'on vient d'y écrire. « Syntaxe de recherche » déplie l'aide des filtres dessous. Un
 * formulaire ordinaire (`/?q=…`) ; sans JavaScript, il marche encore. Avec, la recherche se fait sans recharger la page.
 * « / » y ramène le curseur depuis n'importe où dans la page.
 */
export function SearchBar({ query }: { query: string }) {
  const router = useRouter();
  const t = useTranslations('search');
  const welcome = useTranslations('welcome');
  const locale = useLocale();
  const [syntax, setSyntax] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const form = useRef<HTMLFormElement>(null);
  const [value, setValue] = useState(query);
  const [pending, startTransition] = useTransition();
  const roomy = useMinWidth(form, 480); // barre étroite : un indicatif court, jamais coupé au milieu d'un mot

  // L'adresse change sans que la barre soit remontée (puce de filtre, « précédent ») : la saisie suit.
  useEffect(() => setValue(query), [query]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== '/' || e.metaKey || e.ctrlKey || e.altKey || e.defaultPrevented) return;
      if (typing(e.target) || document.querySelector('[role="dialog"]')) return;
      e.preventDefault();
      input.current?.focus();
      input.current?.select();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    startTransition(() => router.push(searchHref({ q: value })));
  };

  return (
    <search aria-label={t('memoryLabel')} className="block max-w-[820px]">
      <form
        ref={form}
        action="/"
        onSubmit={submit}
        className="flex h-14 items-center gap-3 rounded-2xl border border-fg bg-sheet px-5 shadow-[0_10px_30px_-18px_rgba(15,15,13,0.3)] max-sm:gap-2.5 max-sm:px-4"
      >
        <label htmlFor={SEARCH_INPUT_ID} className="sr-only">
          {t('searchEverything')}
        </label>
        <Logo className="size-5" />
        <input
          ref={input}
          id={SEARCH_INPUT_ID}
          // le champ de l'écran : ⌘K y vient (app-shell.tsx)
          data-ask=""
          name="q"
          type="text"
          value={value}
          onChange={(e) => setValue(e.target.value)}
          maxLength={QUERY_MAX_CHARS}
          placeholder={roomy ? `${t('searchEverything')}…` : t('placeholder')}
          autoComplete="off"
          spellCheck={false}
          enterKeyHint="search"
          aria-keyshortcuts="/ Meta+K Control+K"
          aria-busy={pending || undefined}
          className="h-full min-w-0 flex-1 bg-transparent text-[16px] text-ellipsis text-fg outline-none placeholder:text-icon focus-visible:outline-none"
        />
        {value !== '' && (
          <IconButton
            icon={X}
            label={t('clear')}
            size="sm"
            tooltip={false}
            onClick={() => {
              setValue('');
              input.current?.focus();
            }}
            className="text-icon"
          />
        )}
        {/* Entrée envoie ; le bouton reste pour le formulaire sans JavaScript */}
        <button type="submit" className="sr-only">
          {t('submit')}
        </button>
        <button
          type="button"
          aria-expanded={syntax}
          aria-controls="syntaxe-recherche"
          onClick={() => setSyntax(!syntax)}
          className="shrink-0 rounded-sm text-[13px] font-medium whitespace-nowrap text-muted underline decoration-line-strong underline-offset-4 transition-colors hover:text-fg max-sm:hidden"
        >
          {welcome('syntax')}
        </button>
      </form>
      <AnimatePresence initial={false}>
        {syntax && (
          <motion.div
            id="syntaxe-recherche"
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: 'auto' }}
            exit={{ opacity: 0, height: 0 }}
            transition={{ duration: 0.25, ease: [0.16, 1, 0.3, 1] }}
            className="overflow-hidden"
          >
            <dl className="mt-3 grid grid-cols-2 gap-x-6 gap-y-1.5 rounded-2xl bg-selected p-4 font-mono text-[13px] max-sm:grid-cols-1">
              {(locale === 'en' ? SYNTAX_EN : SYNTAX).map((s) => (
                <div key={s.code}>
                  <dt className="inline text-fg">{s.code}</dt>{' '}
                  <dd className="inline font-sans text-muted">{nb(s.text)}</dd>
                </div>
              ))}
            </dl>
          </motion.div>
        )}
      </AnimatePresence>
    </search>
  );
}
