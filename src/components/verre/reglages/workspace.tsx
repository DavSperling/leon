'use client';

import { AnimatePresence, motion } from 'motion/react';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import type { ReactNode } from 'react';
import { Avatar } from '@/components/verre';
import type { SsoSetup } from '@/server/auth/sso';
import type { DepotEquipe } from '@/server/connectors/github/depots-equipe';
import { Card, H, rise } from './bits';
import { DepotsCard } from './depots-equipe';
import { ManagersCard } from './managers';
import { SsoCard } from './sso';

const MotionLink = motion.create(Link);

/**
 * L'onglet Espace de travail, dessin de la maquette du 02/12 : à gauche le SSO d'entreprise ; à droite les
 * propriétaires, l'interrupteur des managers et les dépôts d'équipe ; puis le lien vers l'écran Équipe (membres,
 * organigramme) et, pour le propriétaire, la suppression de l'organisation (`children`). Le SSO, les managers et les
 * dépôts ne se montrent qu'à un propriétaire ou un administrateur (`admin`).
 */
export function WorkspaceSettings({
  owners,
  admin,
  sso,
  managersSeeAll,
  depots,
  children,
}: {
  owners: { name: string; image?: string | null; self: boolean }[];
  admin: boolean;
  sso: SsoSetup | null;
  managersSeeAll: boolean;
  depots: { depots: DepotEquipe[]; githubBranche: boolean };
  children?: ReactNode;
}) {
  const t = useTranslations('reglages');

  const side = (
    <div className="space-y-4">
      <Card i={1}>
        <H id="proprietaires">{t('owners')}</H>
        <ul aria-labelledby="proprietaires" className="mt-2">
          <AnimatePresence initial={false}>
            {owners.map((o) => (
              <motion.li
                key={o.name}
                layout
                initial={{ opacity: 0, height: 0 }}
                animate={{ opacity: 1, height: 'auto' }}
                exit={{ opacity: 0, height: 0 }}
                className="flex items-center gap-3 py-2"
              >
                <Avatar name={o.name} src={o.image} className="size-[30px] text-[11px]" />
                <span className="flex-1 text-[14px] font-medium">{o.name}</span>
                {o.self && <span className="text-[12px] text-muted">{t('you')}</span>}
              </motion.li>
            ))}
          </AnimatePresence>
        </ul>
      </Card>
      {admin && <ManagersCard on={managersSeeAll} />}
      {admin && <DepotsCard {...depots} />}
    </div>
  );

  return (
    <>
      {admin ? (
        <div className="grid grid-cols-[minmax(0,1fr)_400px] items-start gap-4 max-lg:grid-cols-1">
          <SsoCard setup={sso} />
          {side}
        </div>
      ) : (
        <div className="max-w-[400px]">{side}</div>
      )}

      <div>
        <MotionLink
          {...rise(4)}
          href="/team"
          className="mt-6 inline-block text-[13px] text-muted hover:text-fg"
        >
          {t('teamLinkLead')}{' '}
          <span className="font-medium text-fg underline decoration-line-strong underline-offset-4">
            {t('teamLink')}
          </span>
        </MotionLink>
      </div>

      {children}
    </>
  );
}
