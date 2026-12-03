'use client';

import { AnimatePresence, motion } from 'motion/react';
import { useTranslations } from 'next-intl';
import { useOptimistic, useTransition } from 'react';
import { setManagersSeeAllAction } from '@/app/(app)/settings/actions';
import { toast } from '@/components/verre';
import { nb } from '@/lib/verre';
import { BigSwitch, Card } from './bits';

/**
 * La carte « Managers », pour un propriétaire ou un administrateur : les managers lisent-ils le privé des gens sous eux
 * (0057). Oui par défaut ; il s'applique tout de suite. Allumé, la phrase de la loi s'ouvre dessous : Leon ne prévient
 * pas les employés à la place de l'entreprise.
 */
export function ManagersCard({ on }: { on: boolean }) {
  const t = useTranslations('settings');
  const r = useTranslations('reglages');
  // l'interrupteur suit le clic tout de suite ; un refus le remet comme la page le relit
  const [shown, setShown] = useOptimistic(on);
  const [, startTransition] = useTransition();
  const toggle = (next: boolean) =>
    startTransition(async () => {
      setShown(next);
      try {
        const { ok } = await setManagersSeeAllAction(next);
        if (ok) toast.success(r('saved'));
        else toast.error(t('managersFailed'));
      } catch {
        toast.error(t('managersFailed'));
      }
    });

  return (
    <Card i={2} id="managers" className="scroll-mt-6">
      <div className="flex items-start justify-between gap-4">
        <div id="managers-titre" className="text-[15px] leading-[1.4] font-semibold">
          {t('managersToggle')}
        </div>
        <BigSwitch
          checked={shown}
          onCheckedChange={toggle}
          aria-labelledby="managers-titre"
          aria-describedby={shown ? 'managers-loi' : undefined}
        />
      </div>
      <AnimatePresence>
        {shown && (
          <motion.div
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: 'auto' }}
            exit={{ opacity: 0, height: 0 }}
            className="overflow-hidden text-[13px] leading-[1.5] text-warning"
          >
            <span id="managers-loi" className="mt-3 block rounded-xl bg-mark-bg/40 p-3">
              {nb(t('managersLaw'))}
            </span>
          </motion.div>
        )}
      </AnimatePresence>
    </Card>
  );
}
