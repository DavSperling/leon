'use client';

import { AnimatePresence, motion } from 'motion/react';
import { useTranslations } from 'next-intl';
import { useState, useTransition } from 'react';
import {
  applyDirectoryImportAction,
  startDirectoryImportAction,
} from '@/app/(app)/settings/actions';
import { ToolLogo, toast } from '@/components/verre';
import {
  EASE,
  Face,
  Label,
  Primary,
  rise,
  Secondary,
  Sheet,
  Spinner,
} from '@/components/verre/documents/look';
import { nb } from '@/lib/verre';
import type { DirectoryProvider, DirectoryState } from '@/server/auth/annuaire';

const ERRORS = {
  droits: 'directoryRights',
  injoignable: 'directoryUnreachable',
  adresse: 'directoryAddress',
  refus: 'directoryRefused',
} as const;
const LOGOS = { google: ['gmail', 'drive'], microsoft: ['outlook', 'teams'] } as const;
const NAMES = { google: 'Google Workspace', microsoft: 'Microsoft 365' } as const;

/**
 * « Importer l'organigramme », au dessin de la maquette : un bouton par annuaire réglé sur le serveur part chez Google
 * ou Microsoft ; au retour (/team?annuaire=…), le même panneau montre les rattachements à changer, puis « Appliquer »
 * les fait tous (le serveur relit l'annuaire et applique l'aperçu entier). Un rattachement fait à la main n'est jamais
 * changé.
 */
export function ImportSheet({
  state,
  open,
  onClose,
}: {
  state: DirectoryState;
  open: boolean;
  onClose: () => void;
}) {
  const t = useTranslations('team');
  const s = useTranslations('settings');
  const [leaving, setLeaving] = useState<DirectoryProvider | null>(null);
  const [pending, startTransition] = useTransition();
  const apply = (provider: DirectoryProvider) =>
    startTransition(async () => {
      const result = await applyDirectoryImportAction(provider).catch(() => null);
      if (result && 'count' in result) {
        toast(s('directoryApplied', { count: result.count }));
        onClose();
      } else toast.error(nb(s(ERRORS[result?.error ?? 'injoignable'])));
    });
  const plan = state.plan;
  const provider = state.provider;
  const changes = plan?.changes ?? [];
  const phase = plan && provider ? 'preview' : leaving ? 'read' : 'pick';

  return (
    <Sheet
      open={open}
      onOpenChange={(next) => !next && onClose()}
      width={500}
      busy={pending}
      title={s('directoryTitle')}
    >
      {state.error && (
        <p role="alert" className="mb-5 text-[14px] leading-[1.5] text-destructive">
          {nb(s(ERRORS[state.error]))}
        </p>
      )}
      <AnimatePresence mode="wait" initial={false}>
        {phase === 'pick' && (
          <motion.div
            key="pick"
            initial={{ opacity: 0, x: -16 }}
            animate={{ opacity: 1, x: 0 }}
            exit={{ opacity: 0, x: -16 }}
            transition={{ duration: 0.25, ease: EASE }}
          >
            <p className="text-[15px] leading-[1.55] text-muted">{nb(t('directoryLead'))}</p>
            <form
              action={startDirectoryImportAction}
              onSubmit={(e) => {
                const via = (e.nativeEvent as SubmitEvent).submitter?.getAttribute('value');
                setLeaving((via as DirectoryProvider | null) ?? 'google');
              }}
              className="mt-6 space-y-2"
            >
              {state.providers.map((id, i) => (
                <motion.button
                  key={id}
                  type="submit"
                  name="provider"
                  value={id}
                  {...rise(i)}
                  whileHover={{ y: -2 }}
                  className="flex w-full items-center gap-4 rounded-2xl border border-line bg-sheet p-4 text-left transition-shadow hover:shadow-[0_18px_36px_-22px_rgba(15,15,13,0.35)]"
                >
                  <span className="flex -space-x-2">
                    {LOGOS[id].map((l) => (
                      <span
                        key={l}
                        className="flex size-10 items-center justify-center rounded-xl border border-line bg-sheet"
                      >
                        <ToolLogo kind={l} size={20} />
                      </span>
                    ))}
                  </span>
                  <span className="flex-1 text-[15px] font-semibold">{NAMES[id]}</span>
                  <span aria-hidden="true" className="text-[13px] text-muted">
                    →
                  </span>
                </motion.button>
              ))}
            </form>
          </motion.div>
        )}

        {phase === 'read' && leaving && (
          <motion.div
            key="read"
            role="status"
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
            className="flex flex-col items-center py-16 text-center"
          >
            <Spinner className="size-6 text-fg" />
            <div className="mt-5 text-[16px] font-semibold">
              {t('directoryReading', { name: NAMES[leaving] })}
            </div>
          </motion.div>
        )}

        {phase === 'preview' && plan && provider && (
          <motion.div
            key="preview"
            initial={{ opacity: 0, x: 16 }}
            animate={{ opacity: 1, x: 0 }}
            transition={{ duration: 0.25, ease: EASE }}
          >
            {changes.length === 0 ? (
              <>
                <p className="text-[15px] leading-[1.55] text-muted">
                  {nb(t('directoryUpToDate', { name: NAMES[provider] }))}
                </p>
                <Primary className="mt-6 h-12 w-full justify-center" onClick={onClose}>
                  {t('close')}
                </Primary>
              </>
            ) : (
              <>
                <Label>{t('changes')}</Label>
                <ul className="overflow-hidden rounded-2xl border border-line bg-sheet">
                  {changes.map((c, i) => (
                    <motion.li
                      key={c.memberId}
                      {...rise(i)}
                      className="flex items-center gap-3 border-b border-line px-4 py-3 last:border-b-0"
                    >
                      <Face name={c.name} size={28} />
                      <span className="min-w-0 flex-1 text-[14px]">
                        <span className="font-semibold">{nb(c.name)}</span>
                        <span className="text-muted">
                          {' → '}
                          {c.managerName
                            ? nb(t('changeUnder', { name: c.managerName }))
                            : t('changeNone')}
                        </span>
                      </span>
                    </motion.li>
                  ))}
                </ul>
                <p className="mt-3 text-[13px] text-muted">
                  {nb(
                    `${t('directoryKeptAlways')} ${s('directoryOutside', { count: plan.outside })}`.trim(),
                  )}
                </p>
                <div className="mt-7 grid grid-cols-2 gap-2">
                  <Secondary className="h-12" disabled={pending} onClick={onClose}>
                    {s('directoryCancel')}
                  </Secondary>
                  <Primary
                    className="h-12 justify-center"
                    loading={pending}
                    onClick={() => apply(provider)}
                  >
                    {s('directoryApply', { count: changes.length })}
                  </Primary>
                </div>
              </>
            )}
          </motion.div>
        )}
      </AnimatePresence>
    </Sheet>
  );
}
