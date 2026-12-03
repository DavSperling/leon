'use client';

import { AnimatePresence, motion } from 'motion/react';
import { useTranslations } from 'next-intl';
import { type ReactNode, useEffect, useState } from 'react';
import { EASE, PageTitle, Segmented } from './bits';

// Les sept groupes : Profil, Sécurité, Assistants (l'ancien onglet « Intégrations », même id), Espace de travail
// (l'ancien onglet « Équipe », même id : Connexions mène à /settings#equipe pour les dépôts d'équipe), Mémoire,
// Partage et Ma fiche.
const TABS = [
  'profil',
  'securite',
  'integrations',
  'equipe',
  'memoire',
  'partage',
  'fiche',
] as const;
type Tab = (typeof TABS)[number];
const LABELS = {
  profil: 'tabProfile',
  securite: 'tabSecurity',
  integrations: 'tabAssistants',
  equipe: 'tabWorkspace',
  memoire: 'tabMemory',
  partage: 'tabSharing',
  fiche: 'tabFiche',
} as const;

// Les ancres des sections (liens de Connexions, de l'onboarding) ouvrent le groupe qui les contient.
const SECTIONS: Record<string, Tab> = {
  membres: 'equipe',
  ordinateurs: 'integrations',
  jetons: 'integrations',
  assistants: 'integrations',
  extension: 'integrations',
  sso: 'equipe',
  managers: 'equipe',
  'depots-equipe': 'equipe',
  // les ancres du prototype, en anglais
  profile: 'profil',
  security: 'securite',
  workspace: 'equipe',
};
export const tabOf = (hash: string): Tab | undefined => {
  const anchor = decodeURIComponent(hash.slice(1));
  return TABS.find((tab) => tab === anchor) ?? SECTIONS[anchor];
};

// Les membres, l'organigramme et les groupes vivent dans l'écran Équipe : leurs anciennes ancres y mènent.
const TEAM_ANCHORS = new Set(['#membres', '#organigramme', '#groupes']);

type Anchored = {
  location: Pick<Location, 'hash' | 'href' | 'replace'>;
  history: Pick<History, 'replaceState'>;
};

/** L'ancre de l'URL ouvre son groupe ; une ancienne ancre d'équipe mène à l'écran Équipe. */
export function followAnchor(win: Anchored, open: (tab: Tab) => void) {
  if (TEAM_ANCHORS.has(win.location.hash)) return win.location.replace('/team');
  const tab = tabOf(win.location.hash);
  if (tab) open(tab);
}

/**
 * Un changement d'ancre (hashchange). Next.js ne le voit pas : après une action serveur (le choix de la langue, un
 * enregistrement) il remettait l'URL qu'il connaissait, et l'ancre contredisait le groupe affiché. Le replaceState
 * (sans état à nous : null) la lui apprend.
 */
export function onAnchorChange(win: Anchored, open: (tab: Tab) => void) {
  win.history.replaceState(null, '', win.location.href);
  followAnchor(win, open);
}

/**
 * Le titre, les sept segments et le groupe choisi, comme la maquette du 02/12 : le groupe arrive en glissant, ses cartes
 * montent l'une après l'autre. Le groupe suit l'ancre de l'URL (/settings#securite) : un lien ou un rechargement ouvre
 * le bon.
 */
export function SettingsTabs({ title, panels }: { title: string; panels: Record<Tab, ReactNode> }) {
  const t = useTranslations('settings');
  const [active, setActive] = useState<Tab>('profil');

  useEffect(() => {
    const changed = () => onAnchorChange(window, setActive);
    followAnchor(window, setActive);
    window.addEventListener('hashchange', changed);
    return () => window.removeEventListener('hashchange', changed);
  }, []);

  const choose = (tab: Tab) => {
    setActive(tab);
    window.history.replaceState(null, '', `#${tab}`);
  };

  return (
    <>
      <PageTitle title={title}>
        {/* sept segments, chacun aussi large qu’à six dans 720 px : « Espace de travail » reste entier */}
        <div className="w-[840px] max-w-full">
          <Segmented
            id="reglages-tab"
            label={t('tabsLabel')}
            value={active}
            onChange={choose}
            options={TABS.map((v) => ({ v, label: t(LABELS[v]) }))}
          />
        </div>
      </PageTitle>

      <AnimatePresence mode="wait">
        <motion.section
          key={active}
          aria-label={t(LABELS[active])}
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -6 }}
          transition={{ duration: 0.28, ease: EASE }}
          className="mt-9"
        >
          {panels[active]}
        </motion.section>
      </AnimatePresence>
    </>
  );
}
