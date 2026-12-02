'use client';

import { AnimatePresence, motion } from 'motion/react';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { useState, useTransition } from 'react';
import {
  dismissAboutSuggestionAction,
  saveAboutSuggestionAction,
} from '@/app/(app)/discussions/actions';
import type { ProviderId } from '@/capture/turn';
import { Notice, ToolLogo } from '@/components/verre';
import { PROVIDER_LABELS } from '@/lib/providers';
import { nb } from '@/lib/verre/nb';
import { Btn } from './look';

/**
 * Le widget « À propos de vous » (la maquette) : ce que Leon a compris du rôle de la personne (onboarding, lot 5), dans
 * un champ qu'elle corrige sur place, les outils d'où il le tire, « Enregistrer » et « Plus tard ». Enregistré : son
 * texte, et « Modifier dans mon profil ». « Plus tard » ferme la proposition, et la page relue ne montre plus le widget.
 * `max` vient du serveur (about.ts).
 */
export function AboutWidget({
  text,
  kinds,
  max,
}: {
  text: string;
  kinds: ProviderId[];
  max: number;
}) {
  const t = useTranslations('aboutSuggestion');
  const [value, setValue] = useState(text);
  const [error, setError] = useState<'tooLong' | 'empty' | 'failed' | null>(null);
  const [saved, setSaved] = useState(false);
  const [saving, startSaving] = useTransition();
  const [dismissing, startDismissing] = useTransition();

  const save = () => {
    if (saving || dismissing) return;
    setError(null);
    startSaving(async () => {
      const result = await saveAboutSuggestionAction(value);
      if ('error' in result) setError(result.error);
      else setSaved(true);
    });
  };

  return (
    <AnimatePresence mode="wait" initial={false}>
      {saved ? (
        <motion.div key="enregistre" initial={{ opacity: 0 }} animate={{ opacity: 1 }}>
          <p className="text-ui leading-[1.5] whitespace-pre-wrap text-muted">{value}</p>
          <p role="status" className="sr-only">
            {t('saved')}
          </p>
          <Link
            href="/settings#profil"
            className="mt-3 inline-block text-label font-medium text-fg underline decoration-line-strong underline-offset-4 hover:decoration-fg"
          >
            {t('edit')}
          </Link>
        </motion.div>
      ) : (
        <motion.form
          key="proposition"
          exit={{ opacity: 0 }}
          onSubmit={(event) => {
            event.preventDefault();
            save();
          }}
        >
          <textarea
            aria-label={t('label')}
            value={value}
            onChange={(event) => setValue(event.target.value)}
            maxLength={max}
            rows={4}
            className="w-full resize-none rounded-xl border border-line bg-desk/50 p-3 text-ui leading-[1.5] text-fg outline-none focus:border-fg focus:bg-sheet"
          />
          {kinds.length > 0 && (
            <div className="mt-1.5 flex items-center gap-1.5 text-[12px] text-muted">
              {nb(t('basedOn'))}
              <ul className="flex items-center gap-1.5">
                {kinds.map((kind) => (
                  <li key={kind} title={PROVIDER_LABELS[kind]}>
                    <ToolLogo kind={kind} size={12} />
                    <span className="sr-only">{PROVIDER_LABELS[kind]}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
          {error && (
            <Notice tone="error" live="alert" className="mt-3">
              {error === 'tooLong' ? t('tooLong', { max }) : t('failed')}
            </Notice>
          )}
          <div className="mt-3 flex gap-2">
            <Btn
              type="submit"
              tone="ink"
              className="h-9 px-3.5 text-label"
              disabled={dismissing || value.trim() === ''}
              loading={saving}
            >
              {t('save')}
            </Btn>
            <Btn
              tone="quiet"
              className="h-9 text-label"
              disabled={saving}
              loading={dismissing}
              onClick={() => startDismissing(() => dismissAboutSuggestionAction())}
            >
              {t('notNow')}
            </Btn>
          </div>
        </motion.form>
      )}
    </AnimatePresence>
  );
}
