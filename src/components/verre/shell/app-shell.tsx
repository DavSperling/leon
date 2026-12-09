'use client';

import { usePathname } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { type ReactNode, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { BriefWindow } from '@/components/verre/brief/brief-window';
import { Kbd, useModKey } from '@/components/verre/ui/kbd';
import { Strokes } from '@/components/verre/ui/marks';
import type { RendezVous } from '@/lib/agenda';
import { cn } from '@/lib/verre/cn';
import { ASK_ID, CommandPalette } from './command-palette';
import { MobileMenu, MobileMenuContext } from './mobile-bar';
import { PaletteContext, usePalette } from './palette-context';
import { EASE, EASE_FOLD, isDesktop, toggleRail, useRailCollapsed } from './rail';
import { Sidebar, type SidebarData } from './sidebar';
import type { Viewer } from './workspace-menu';

/** Calque ouvert (barre de commande, feuille, panneau, fenêtre) : il garde le focus et rend lui-même le focus en se fermant. */
const layerOpen = () => !!document.querySelector('[role="dialog"], [role="alertdialog"]');

export type AppShellProps = Viewer &
  SidebarData & {
    children: ReactNode;
    /** Les rendez-vous que la fenêtre du brief propose, en bas à droite de chaque page. */
    briefs?: RendezVous[];
  };

/** Le champ de la barre du haut : il ouvre la barre de commande. */
function AskBar() {
  const t = useTranslations('shell');
  const { openPalette } = usePalette();
  const modKey = useModKey();
  return (
    <button
      type="button"
      id={ASK_ID}
      onClick={openPalette}
      aria-haspopup="dialog"
      aria-keyshortcuts="Meta+K Control+K"
      className="group flex h-[52px] w-[min(720px,100%)] min-w-0 cursor-text items-center gap-3.5 rounded-card border border-line bg-sheet pr-3.5 pl-[18px] text-left text-lead text-muted shadow-sheet transition-[border-color,box-shadow] duration-150 hover:border-line-strong hover:shadow-lift max-shell:h-11 max-shell:flex-1 max-shell:pl-3.5"
    >
      <Strokes />
      <span className="min-w-0 flex-1 truncate">{t('askOrSearch')}</span>
      <span aria-hidden="true" className="inline-flex gap-1 max-shell:hidden">
        <Kbd>{modKey.trim()}</Kbd>
        <Kbd>K</Kbd>
      </span>
    </button>
  );
}

/**
 * Ossature de l'appli : le bureau, la barre latérale posée dessus en feuille (ou, sous 861 px, le bouton du menu), la
 * barre du haut, la page (1348 px au plus) et la barre de commande ⌘K. C'est la fenêtre qui défile. L'entrée des pages
 * est dans src/app/(app)/template.tsx ; les notifications sont montées une fois, dans src/app/layout.tsx.
 */
export function AppShell({
  recents,
  reconnect,
  stale,
  briefs = [],
  children,
  ...viewer
}: AppShellProps) {
  const t = useTranslations('shell');
  const nav = useTranslations('navigation');
  const pathname = usePathname();
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [stuck, setStuck] = useState(false);
  const mainRef = useRef<HTMLElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const shownPath = useRef(pathname);
  const collapsed = useRailCollapsed();
  const side = { recents, reconnect, stale };
  const menu = <MobileMenu {...viewer} {...side} />;

  // ⌘K / Ctrl+K ouvre ou ferme la barre de commande ; là où l'écran a son propre champ, il y va. « [ » replie ou déplie la barre latérale
  // (comme Linear), sauf dans un champ, une fenêtre ou un menu ; ⌘[ reste « page précédente », AltGr et ⌥ (le « [ » des
  // claviers AZERTY) passent.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && !e.altKey && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        // Comme dans la maquette : ⌘K ouvre toujours la barre de commande, sur tous les écrans.
        setPaletteOpen((o) => !o);
      } else if (
        e.key === '[' &&
        !e.repeat &&
        !e.metaKey &&
        !(e.ctrlKey && !e.altKey) &&
        isDesktop()
      ) {
        const t = e.target;
        // la cible peut être le document lui-même (un événement fabriqué) : il n'a pas de closest
        if (
          t instanceof HTMLElement &&
          (t.isContentEditable ||
            t.closest(
              'input, textarea, select, [role="dialog"], [role="alertdialog"], [role="menu"]',
            ))
        )
          return;
        e.preventDefault();
        toggleRail();
      }
    };
    // La barre du haut reste collée : un filet la sépare de la page dès que celle-ci a défilé.
    const onScroll = () => setStuck(window.scrollY > 8); // sous 861 px : la fenêtre défile
    onScroll();
    // une ancre (#jetons) s'arrête sous la barre du haut, pas dessous
    document.documentElement.style.scrollPaddingTop = 'calc(var(--top-h) + 20px)';
    window.addEventListener('keydown', onKey);
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('scroll', onScroll);
      document.documentElement.style.scrollPaddingTop = '';
    };
  }, []);

  // Repli ou dépli : la page prend tout de suite sa largeur finale (une seule remise en page, pas une par image) et suit
  // le bord de la barre, qui glisse ; elle rend la main au flux quand la barre a fini (220 ms). Sans transition (premier
  // rendu), la barre est déjà à sa largeur : rien à faire ; en mouvement réduit, tout est final.
  useLayoutEffect(() => {
    const aside = document.getElementById('barre-laterale');
    const main = mainRef.current;
    const page = wrapRef.current?.firstElementChild; // la page, dans son gabarit (template.tsx)
    if (!aside?.offsetWidth || !main || !(page instanceof HTMLElement)) return; // sous 861 px : pas de barre latérale
    const root = getComputedStyle(document.documentElement);
    const width = (name: string) => parseFloat(root.getPropertyValue(name));
    const delta = aside.getBoundingClientRect().width - width(collapsed ? '--rail-w' : '--side-w');
    if (!delta) return;
    const { paddingLeft, paddingRight } = getComputedStyle(main);
    const final = main.clientWidth + delta - parseFloat(paddingLeft) - parseFloat(paddingRight);
    if (!final) return;
    page.style.width = `${final}px`;
    const release = () => {
      page.style.width = '';
    };
    const timer = setTimeout(release, 240);
    return () => {
      clearTimeout(timer);
      release();
    };
  }, [collapsed]);

  // Changement de page : la fenêtre remonte en haut, et le focus va au contenu (lecteurs d'écran, clavier), sans faire
  // défiler. Comparé au chemin précédent (et pas à un « premier rendu ») : le double effet du mode strict ne vole pas le
  // focus au chargement.
  useEffect(() => {
    if (shownPath.current === pathname) return;
    shownPath.current = pathname;
    window.scrollTo(0, 0);
    mainRef.current?.scrollTo(0, 0);
    // sous un calque, <main> est aria-hidden : la barre de commande ou le menu mobile y mettent le focus en se fermant ;
    // une page qui a déjà posé le curseur chez elle (le champ de l'Accueil) le garde
    if (!layerOpen() && !mainRef.current?.contains(document.activeElement))
      mainRef.current?.focus({ preventScroll: true });
  }, [pathname]);

  const palette = useMemo(() => ({ openPalette: () => setPaletteOpen(true) }), []);

  return (
    <PaletteContext.Provider value={palette}>
      <a
        href="#contenu"
        className="fixed top-3 left-3 z-[100] -translate-y-20 rounded-full bg-ink px-4 py-2 text-ui font-semibold text-on-ink transition-transform focus:translate-y-0"
      >
        {t('skipToContent')}
      </a>
      <Sidebar {...viewer} {...side} className="max-shell:hidden" />
      {/* La page, dessin de la maquette du 02/12 : une carte posée à côté de la barre, qui défile d'elle-même. Sous
          861 px, la fenêtre défile sous une seule barre en haut (56 px) : le menu, puis le champ où l'on demande. */}
      <MobileMenuContext.Provider value={menu}>
        <main
          ref={mainRef}
          id="contenu"
          tabIndex={-1}
          className={cn(
            'group/main outline-none max-shell:min-h-dvh max-shell:overflow-x-clip max-shell:px-[var(--gut)] max-shell:pb-6 max-shell:has-[[data-page=pleine]]:pb-0',
            'shell:fixed shell:top-2 shell:right-2 shell:bottom-2 shell:z-10 shell:overflow-y-auto shell:overscroll-contain shell:rounded-[22px] shell:border shell:border-line shell:bg-sheet shell:shadow-[0_1px_3px_rgba(15,15,13,0.05)] shell:transition-[left]',
            EASE,
            collapsed ? cn('shell:left-[var(--rail-w)]', EASE_FOLD) : 'shell:left-[var(--side-w)]',
          )}
        >
          {/* Un seul endroit où demander par écran : l'Accueil (et les résultats d'une recherche) a son champ, la barre
              y porte son titre ; une discussion (une page « pleine ») a son en-tête, qui prend le menu dans sa ligne,
              et la barre ne s'y montre pas. Une discussion qui charge ou qui échoue garde la barre, et donc le menu. */}
          <div
            className={cn(
              'sticky top-0 z-20 -mx-[var(--gut)] flex gap-2 bg-desk px-[var(--gut)] py-1.5 transition-shadow duration-150 group-has-[[data-page=pleine]]/main:hidden shell:hidden',
              stuck && 'shadow-[0_1px_0_var(--line)]',
            )}
          >
            {menu}
            {pathname === '/' ? (
              <p className="min-w-0 flex-1 self-center truncate pl-1.5 text-[16px] leading-tight font-semibold tracking-[-0.012em] text-fg">
                {nav('home')}
              </p>
            ) : (
              <AskBar />
            )}
          </div>
          {/* Les pages ont la marge de la maquette ; une page « pleine » (data-page="pleine", une discussion) prend
              toute la carte, ou tout l'écran sous 861 px, et défile elle-même. */}
          <div
            ref={wrapRef}
            className="pt-4 pb-[52px] has-[[data-page=pleine]]:h-full has-[[data-page=pleine]]:p-0 shell:px-12 shell:pt-9 shell:pb-12 max-shell:has-[[data-page=pleine]]:h-dvh"
          >
            {children}
          </div>
        </main>
      </MobileMenuContext.Provider>
      <CommandPalette
        open={paletteOpen}
        onOpenChange={setPaletteOpen}
        recents={recents}
        reconnect={reconnect}
      />
      <BriefWindow offers={briefs} />
    </PaletteContext.Provider>
  );
}
