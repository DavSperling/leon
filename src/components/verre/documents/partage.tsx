'use client';

import { useTranslations } from 'next-intl';
import { useState } from 'react';
import type { SelectOption } from '@/components/verre';
import { departmentLabelKey } from '@/lib/onboarding';
import { cn } from '@/lib/verre/cn';
import { Segmented } from './look';

// Un groupe tel que la page des documents le reçoit (listGroups) : un service, ou un groupe libre et son nom.
export type GroupOption = { id: string; service: string | null; nom: string | null };

// « Toute l'équipe », « Moi, mes managers et ceux à qui je l’ouvre », puis chaque groupe : les valeurs de PartageSchema
// (documents.ts).
export function usePartageOptions(groups: GroupOption[]): SelectOption[] {
  const t = useTranslations('documents');
  const o = useTranslations('onboarding');
  return [
    { value: 'equipe', label: t('shareTeam') },
    { value: 'moi', label: t('shareMe') },
    ...groups.map((g) => ({
      value: g.id,
      label: g.nom ?? (g.service ? o(departmentLabelKey(g.service)) : t('shareGroup')),
    })),
  ];
}

// Le libellé d'un partage déjà fait ; un groupe que la liste ne connaît plus se dit « Un groupe ».
export function usePartageLabel(groups: GroupOption[]): (partage: string) => string {
  const t = useTranslations('documents');
  const options = usePartageOptions(groups);
  return (partage) => options.find((o) => o.value === partage)?.label ?? t('shareGroup');
}

// Ce qu'écrit la colonne « Visible par » d'une ligne : « Toute l'équipe », « Vous et vos managers », le nom du groupe.
export function usePartageCaption(groups: GroupOption[]): (partage: string) => string {
  const t = useTranslations('documents');
  const label = usePartageLabel(groups);
  return (partage) => (partage === 'moi' ? t('captionMe') : label(partage));
}

type Choice = 'equipe' | 'moi' | 'groupe';
const choiceOf = (partage: string): Choice =>
  partage === 'equipe' || partage === 'moi' ? partage : 'groupe';

/**
 * « Visible par » : les trois segments de la maquette. « Un groupe » ouvre, dessous, les groupes de l'espace (un seul :
 * il est pris tout de suite) ; sans groupe, le segment n'est pas proposé. `disabled` : seul l'auteur change le partage.
 */
export function ShareChoice({
  id,
  value,
  groups,
  onChange,
  disabled,
}: {
  id: string;
  value: string;
  groups: GroupOption[];
  onChange: (partage: string) => void;
  disabled?: boolean;
}) {
  const t = useTranslations('documents');
  const options = usePartageOptions(groups).slice(2);
  // « Un groupe » choisi, le groupe pas encore : les groupes s'affichent, rien n'est enregistré
  const [picking, setPicking] = useState(false);
  const choice = picking ? 'groupe' : choiceOf(value);
  return (
    <>
      <Segmented<Choice>
        id={id}
        label={t('shareWith')}
        value={choice}
        disabled={disabled}
        onChange={(next) => {
          if (next !== 'groupe') {
            setPicking(false);
            onChange(next);
          } else if (options.length === 1 && options[0]) onChange(options[0].value);
          else setPicking(true);
        }}
        options={[
          { v: 'equipe', label: t('shareTeam') },
          { v: 'moi', label: t('shareMe') },
          ...(groups.length > 0 ? [{ v: 'groupe' as const, label: t('shareGroup') }] : []),
        ]}
      />
      {choice === 'groupe' && options.length > 1 && !disabled && (
        <div className="mt-2.5 flex flex-wrap gap-1.5">
          {options.map((g) => {
            const on = g.value === value;
            return (
              <button
                key={g.value}
                type="button"
                aria-pressed={on}
                onClick={() => {
                  setPicking(false);
                  if (!on) onChange(g.value);
                }}
                className={cn(
                  'flex h-8 items-center rounded-full border px-3 text-[13px] font-medium transition-colors',
                  on
                    ? 'border-ink bg-ink text-on-ink'
                    : 'border-line bg-sheet text-muted hover:border-line-strong',
                )}
              >
                {g.label}
              </button>
            );
          })}
        </div>
      )}
    </>
  );
}
