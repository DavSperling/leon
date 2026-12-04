'use client';

import { Check } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { DropdownMenu as RMenu } from 'radix-ui';
import { type ComponentProps, type FormEvent, forwardRef, useState } from 'react';
import { Button, Input, Popover, PopoverContent, PopoverTrigger } from '@/components/verre';
import { cn } from '@/lib/verre/cn';
import { searchHref, withFilter } from './url-state';

// Les menus de filtre. Choisir une entrée réécrit la requête (`outil:github` en tête) et relance la recherche :
// les adresses sont calculées par le serveur (search-filters.tsx), le menu ne fait que s'y rendre. La puce dit ce qui
// est choisi (« Tous les outils » tant que rien ne l'est) et passe à l'encre quand un filtre est posé.

export type FilterOption = { label: string; active: boolean; href: string };
export type FilterMenuName = 'outil' | 'type' | 'periode';

// Le panneau d'un menu, comme dans la maquette : une feuille arrondie, des lignes de 36 px.
const PANEL =
  'layer-pop z-[60] w-[220px] max-h-[min(420px,var(--radix-dropdown-menu-content-available-height))] overflow-y-auto overscroll-contain rounded-2xl border border-line bg-menu p-1.5 text-fg shadow-[0_20px_40px_-18px_rgba(15,15,13,0.4)] outline-none';
const ROW =
  'flex w-full cursor-pointer items-center gap-2 rounded-xl px-3 py-2 text-left text-[14px] outline-none select-none data-[highlighted]:bg-selected focus-visible:bg-selected max-shell:min-h-11';

/** La puce d'un filtre : son choix ou « tous », et le chevron du menu. */
const FilterPill = forwardRef<HTMLButtonElement, ComponentProps<'button'> & { on: boolean }>(
  function FilterPill({ on, className, children, ...props }, ref) {
    return (
      <button
        ref={ref}
        type="button"
        className={cn(
          'flex h-9 max-w-[240px] shrink-0 items-center gap-1.5 rounded-full border px-3.5 text-[13px] font-medium whitespace-nowrap transition-[border-color,background-color,color] duration-150 max-shell:h-11',
          on
            ? 'border-fg bg-ink text-on-ink'
            : 'border-line bg-sheet text-muted hover:border-line-strong data-[state=open]:border-line-strong',
          className,
        )}
        {...props}
      >
        <span className="min-w-0 truncate">{children}</span>
        <svg
          aria-hidden="true"
          viewBox="0 0 16 16"
          className="size-3 shrink-0"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
        >
          <path d="m4.5 6.5 3.5 3.5 3.5-3.5" />
        </svg>
      </button>
    );
  },
);

export function FilterMenu({
  name,
  label,
  all,
  allHref,
  options,
}: {
  name: FilterMenuName;
  /** « Outil », « Type », « Période » : le nom du menu pour le lecteur d'écran. */
  label: string;
  /** « Tous les outils » : la première entrée, et la puce tant que rien n'est choisi. */
  all: string;
  /** La recherche sans les filtres de ce menu. */
  allHref: string;
  options: FilterOption[];
}) {
  const t = useTranslations('filters');
  const router = useRouter();
  const chosen = options.filter((option) => option.active);
  const shown = chosen[0]
    ? `${chosen[0].label}${chosen.length > 1 ? ` +${chosen.length - 1}` : ''}`
    : all;
  const row = (key: string, text: string, checked: boolean, href: string) => (
    <RMenu.CheckboxItem
      key={key}
      checked={checked}
      onSelect={() => router.push(href)}
      className={cn(ROW, checked && 'font-semibold')}
    >
      <span className="min-w-0 flex-1 truncate">{text}</span>
      <RMenu.ItemIndicator>
        <Check aria-hidden="true" strokeWidth={2} className="size-3.5" />
      </RMenu.ItemIndicator>
    </RMenu.CheckboxItem>
  );
  return (
    <RMenu.Root>
      <RMenu.Trigger asChild>
        <FilterPill on={chosen.length > 0} aria-label={`${label} : ${shown}`}>
          {shown}
        </FilterPill>
      </RMenu.Trigger>
      <RMenu.Portal>
        <RMenu.Content
          sideOffset={6}
          align="start"
          collisionPadding={12}
          aria-label={t(name === 'outil' ? 'byTool' : name === 'type' ? 'byType' : 'byDate')}
          className={PANEL}
        >
          {row('', all, chosen.length === 0, allHref)}
          {options.map((option) => row(option.label, option.label, option.active, option.href))}
        </RMenu.Content>
      </RMenu.Portal>
    </RMenu.Root>
  );
}

// « Tout le monde » : un nom ou une adresse, que la recherche rapproche des membres de l'équipe. Une saisie dans une
// petite fenêtre, et non une liste : on ne liste pas l'équipe ici.
export function FilterPerson({
  query,
  locale,
  names,
  allHref,
}: {
  query: string;
  locale: string;
  /** Les personnes déjà dans la requête (`de:julie`). */
  names: string[];
  /** La recherche sans elles. */
  allHref: string;
}) {
  const t = useTranslations('filters');
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [value, setValue] = useState('');
  const shown = names[0] ? `${names[0]}${names.length > 1 ? ` +${names.length - 1}` : ''}` : null;

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const q = withFilter(query, locale === 'en' ? 'from' : 'de', value);
    setOpen(false);
    setValue('');
    if (q !== query) router.push(searchHref({ q }));
  }

  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) setValue('');
      }}
    >
      <PopoverTrigger asChild>
        <FilterPill on={shown !== null} aria-label={`${t('person')} : ${shown ?? t('everyone')}`}>
          {shown ?? t('everyone')}
        </FilterPill>
      </PopoverTrigger>
      <PopoverContent
        sideOffset={6}
        className="w-[260px] rounded-2xl border-line p-2 shadow-[0_20px_40px_-18px_rgba(15,15,13,0.4)]"
      >
        <form onSubmit={submit} className="grid gap-2">
          <label htmlFor="filtre-personne" className="sr-only">
            {t('personNameEmail')}
          </label>
          <Input
            id="filtre-personne"
            value={value}
            onChange={(event) => setValue(event.target.value)}
            maxLength={100}
            placeholder={t('nameOrEmail')}
            autoComplete="off"
            className="h-9 rounded-xl text-[14px]"
          />
          <div className="flex gap-1.5">
            {shown !== null && (
              <Button
                variant="ghost"
                size="sm"
                className="mr-auto"
                onClick={() => {
                  setOpen(false);
                  router.push(allHref);
                }}
              >
                {t('everyone')}
              </Button>
            )}
            <Button type="submit" size="sm" className="ml-auto">
              {t('add')}
            </Button>
          </div>
        </form>
      </PopoverContent>
    </Popover>
  );
}
