'use client';

import { TriangleAlert, X } from 'lucide-react';
import { motion } from 'motion/react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { useEffect, useId, useRef, useState, useTransition } from 'react';
import { deleteDiscussionAction } from '@/app/(app)/discussions/actions';
import type { ProviderId } from '@/capture/turn';
import { ToolLogo } from '@/components/verre/ui/chips';
import { AlertDialog } from '@/components/verre/ui/dialog';
import { Kbd, useModKey } from '@/components/verre/ui/kbd';
import { Strokes } from '@/components/verre/ui/marks';
import { Tooltip } from '@/components/verre/ui/menu';
import { toast } from '@/components/verre/ui/toast';
import { PROVIDER_LABELS } from '@/lib/providers';
import { cn } from '@/lib/verre/cn';
import { nb } from '@/lib/verre/nb';
import type { ChannelHealth } from '@/server/memory/sources';
import { NAV, type NavItem, sectionOf } from './nav';
import { usePalette } from './palette-context';
import { EASE, EASE_FOLD, LABEL, railOnly, toggleRail, useRailCollapsed } from './rail';
import { AccountMenu, type Viewer } from './workspace-menu';

// La barre latérale est une feuille posée sur le bureau (256 px ; repliée, un rail de 60 px). Toutes ses icônes sont
// centrées sur la même colonne (le milieu du rail) : en repliant, rien ne bouge, les libellés s'effacent.

// Une ligne de la barre : 34 px, 44 sous 861 px (doigt). Reprise par les onglets des Réglages.
export const ROW =
  'group relative flex h-[34px] w-full items-center gap-2.5 rounded-item pr-2 pl-2 text-ui font-medium text-fg transition-colors duration-150 hover:bg-hover active:bg-n-150 max-shell:h-11';
export const ROW_ICON =
  'relative size-[18px] shrink-0 text-icon transition-colors duration-150 group-hover:text-fg';

/** Ce que la barre lit en plus de l'identité : les discussions récentes, les outils à reconnecter, la mémoire en retard. */
export type SidebarData = {
  recents: { id: string; title: string }[];
  reconnect: ProviderId[];
  stale: ChannelHealth[];
};

// Une ligne de la barre, dessin de la maquette du 02/12 : posée sur le bureau, la section ouverte dans une pastille
// (une feuille) qui glisse d'une ligne à l'autre.
const NAV_ROW =
  'group relative flex h-9 w-full items-center gap-3 rounded-xl px-3 text-[14px] font-medium text-muted transition-colors duration-150 hover:text-fg max-shell:h-11';
const NAV_PILL =
  'absolute inset-0 rounded-xl bg-sheet shadow-[0_1px_3px_rgba(15,15,13,0.08)] ring-1 ring-line';

/**
 * Une section de la barre. Connexions porte un point rouge quand des outils sont à reconnecter (son nombre est dit aux
 * lecteurs d'écran) ; repliée, le point passe sur l'icône.
 */
function NavEntry({
  item,
  current,
  onNavigate,
  reconnect = 0,
}: {
  item: NavItem;
  current: NavItem | undefined;
  onNavigate?: () => void;
  reconnect?: number;
}) {
  const t = useTranslations('navigation');
  const shellT = useTranslations('shell');
  const { href, labelKey, icon: Icon } = item;
  const label = t(labelKey);
  const isActive = item === current;
  const flag = href === '/connections' && reconnect > 0 ? reconnect : 0;
  const toReconnect = flag ? shellT('toReconnect', { count: flag }) : '';
  return (
    <li>
      <Tooltip content={flag ? `${label} · ${toReconnect}` : label} side="right">
        <Link
          href={href}
          aria-current={isActive ? 'page' : undefined}
          onClick={onNavigate}
          onPointerMove={railOnly}
          onFocus={railOnly}
          className={cn(NAV_ROW, isActive && 'text-fg')}
        >
          {isActive && (
            <motion.span
              aria-hidden="true"
              layoutId="barre-pastille"
              className={NAV_PILL}
              transition={{ type: 'spring', stiffness: 520, damping: 42 }}
            />
          )}
          <Icon aria-hidden="true" strokeWidth={1.6} className="relative size-[18px] shrink-0" />
          <span className={cn(LABEL, 'relative min-w-0 flex-1 truncate')}>{label}</span>
          {flag > 0 && (
            <>
              <i
                aria-hidden="true"
                className="relative size-2 shrink-0 rounded-full bg-destructive group-data-[rail=replie]/rail:absolute group-data-[rail=replie]/rail:top-1.5 group-data-[rail=replie]/rail:right-1.5"
              />
              <span className="sr-only">{toReconnect}</span>
            </>
          )}
        </Link>
      </Tooltip>
    </li>
  );
}

/** Les sections, dans l'ordre de la maquette ; les Réglages à part (en bas de la barre), sauf dans la feuille mobile. */
export function NavList({
  onNavigate,
  reconnect = 0,
  settings = true,
}: {
  onNavigate?: () => void;
  reconnect?: number;
  settings?: boolean;
}) {
  // section active calculée ici : sous l'infobulle (Slot de Radix), une className en fonction serait changée en texte
  const current = sectionOf(usePathname());
  return (
    <ul className="grid grid-cols-[minmax(0,1fr)] gap-0.5">
      {NAV.filter((n) => settings || n.href !== '/settings').map((item) => (
        <NavEntry
          key={item.href}
          item={item}
          current={current}
          onNavigate={onNavigate}
          reconnect={reconnect}
        />
      ))}
    </ul>
  );
}

/** Les Réglages, seuls en bas de la barre. */
function SettingsEntry() {
  const current = sectionOf(usePathname());
  const item = NAV.find((n) => n.href === '/settings');
  if (!item) return null;
  return (
    <ul className="grid grid-cols-[minmax(0,1fr)]">
      <NavEntry item={item} current={current} />
    </ul>
  );
}

/**
 * « Récentes » : les cinq dernières discussions de la personne, celle qui est ouverte marquée. Chaque ligne a ses trois
 * points (au survol, au clavier, toujours au doigt) : « Supprimer », confirmé, pour de bon. Supprimer la discussion
 * ouverte mène à une nouvelle discussion. Sans discussion, rien ne s'affiche.
 */
export function Recents({
  recents,
  onNavigate,
  className,
}: {
  recents: SidebarData['recents'];
  onNavigate?: () => void;
  className?: string;
}) {
  const t = useTranslations('shell');
  const pathname = usePathname();
  const router = useRouter();
  const labelId = useId();
  // la discussion visée reste nommée pendant que la fenêtre se referme
  const [asked, setAsked] = useState<SidebarData['recents'][number] | null>(null);
  const [asking, setAsking] = useState(false);
  const [deleting, startDeleting] = useTransition();
  const listRef = useRef<HTMLUListElement>(null);
  // Après une suppression, le focus restait sur les trois points de la ligne partie : il va à la ligne qui prend sa
  // place, sinon à « Nouvelle discussion » de la même barre (latérale ou feuille mobile). La liste relue arrive souvent
  // avant que la confirmation ne se referme : on attend qu'elle soit partie (elle rendrait le focus aux trois points
  // disparus, donc à <body>), et la cible n'est oubliée qu'une fois le focus posé.
  const refocus = useRef<{ at: number; scope: Element | null } | null>(null);
  useEffect(() => {
    if (!refocus.current || (asked && recents.some((d) => d.id === asked.id))) return;
    let frame = 0;
    const place = () => {
      const target = refocus.current;
      if (!target) return;
      if (document.querySelector('[role="alertdialog"]')) {
        frame = requestAnimationFrame(place);
        return;
      }
      refocus.current = null;
      // une autre page a pris le focus (la discussion ouverte supprimée mène à une nouvelle)
      const at = document.activeElement;
      if (at && at !== document.body && at.id !== 'contenu') return;
      const rows = listRef.current?.querySelectorAll<HTMLElement>(':scope > li > a');
      (
        rows?.[target.at] ?? target.scope?.querySelector<HTMLElement>('a[href="/discussions"]')
      )?.focus();
    };
    place();
    return () => cancelAnimationFrame(frame);
  }, [recents, asked]);
  if (recents.length === 0) return null;

  const remove = (id: string) =>
    startDeleting(async () => {
      // On quitte d'abord la discussion ouverte : relue après sa suppression, sa page serait « introuvable ».
      if (pathname === `/discussions/${id}`) {
        onNavigate?.();
        router.push('/discussions');
      }
      refocus.current = {
        at: recents.findIndex((d) => d.id === id),
        scope: listRef.current?.closest('aside, [role="dialog"]') ?? null,
      };
      // L'action revalide : le layout relit la liste, la ligne part d'elle-même.
      const { ok } = await deleteDiscussionAction(id);
      if (!ok) {
        refocus.current = null;
        toast.error(t('deleteDiscussionFailed'));
      }
    });

  return (
    <div className={cn('min-h-0 overflow-hidden', className)} aria-busy={deleting || undefined}>
      <p id={labelId} className="mt-7 mb-1.5 px-3 text-[12px] leading-[1.4] font-medium text-icon">
        {t('recent')}
      </p>
      <ul
        ref={listRef}
        aria-labelledby={labelId}
        className="grid grid-cols-[minmax(0,1fr)] gap-0.5"
      >
        {recents.map((d) => {
          const open = pathname === `/discussions/${d.id}`;
          return (
            <li key={d.id} className="group/rec relative">
              <Link
                href={`/discussions/${d.id}`}
                aria-current={open ? 'true' : undefined}
                // un titre coupé se lit en entier au survol
                title={d.title}
                onClick={onNavigate}
                // au repos, le titre prend toute la ligne ; la croix prend sa place au survol, au clavier, et
                // toujours au doigt
                className={cn(
                  'flex items-center rounded-lg py-1.5 pr-3 pl-3 text-[14px] text-muted transition-colors duration-150 group-focus-within/rec:pr-8 group-hover/rec:pr-8 hover:bg-hover hover:text-fg max-shell:h-11 max-shell:pr-12 shell:[@media(hover:none)]:pr-8',
                  open && 'bg-hover text-fg',
                )}
              >
                <span className="truncate">{d.title}</span>
              </Link>
              <button
                type="button"
                aria-label={nb(t('deleteDiscussionNamed', { title: d.title }))}
                onClick={() => {
                  setAsked(d);
                  setAsking(true);
                }}
                className="absolute top-1/2 right-1 grid size-6 -translate-y-1/2 place-items-center rounded-md text-icon opacity-0 transition-[opacity,background-color,color] duration-150 group-hover/rec:opacity-100 hover:bg-sheet hover:text-destructive focus-visible:opacity-100 max-shell:right-0 max-shell:size-11 max-shell:opacity-100 [@media(hover:none)]:opacity-100"
              >
                <X aria-hidden="true" strokeWidth={1.8} className="size-3.5" />
              </button>
            </li>
          );
        })}
      </ul>
      <AlertDialog
        open={asking}
        onOpenChange={setAsking}
        title={t('deleteDiscussionTitle', { title: asked?.title ?? '' })}
        description={t('deleteDiscussionText')}
        confirmLabel={t('delete')}
        cancelLabel={t('cancel')}
        onConfirm={() => asked && remove(asked.id)}
      />
    </div>
  );
}

const ALERT =
  'flex h-9 w-full items-center gap-3 rounded-xl px-3 text-[13px] font-medium transition-colors duration-150 max-shell:h-11';

/**
 * La barre ne dit quelque chose que si quelque chose ne va pas. Un outil que la personne doit reconnecter : une ligne
 * rouge qui ouvre cet outil sur Connexions ; plusieurs : « N outils à reconnecter », vers Connexions. Un canal de capture en retard (staleChannels) :
 * une ligne qui mène aux Réglages, où se branchent les captures ; repliée, son icône reste, avec son infobulle.
 */
export function Alerts({
  reconnect,
  stale,
  onNavigate,
}: Pick<SidebarData, 'reconnect' | 'stale'> & { onNavigate?: () => void }) {
  const t = useTranslations('shell');
  const tool = reconnect[0];
  const late =
    stale.length > 0 ? `${t('memoryLate')} · ${stale.map((c) => c.kindLabel).join(', ')}` : null;
  if (!tool && !late) return null;
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-0.5 pb-1">
      {tool && (
        <Link
          href={reconnect.length > 1 ? '/connections' : `/connections?outil=${tool}`}
          onClick={onNavigate}
          className="mb-2 flex w-full items-center gap-2.5 rounded-xl bg-destructive-soft px-3 py-2.5 text-[13px] font-medium text-destructive transition-colors duration-150 hover:bg-destructive-soft/70 group-data-[rail=replie]/rail:hidden max-shell:h-11"
        >
          {reconnect.length > 1 ? (
            <i aria-hidden="true" className="mx-1 size-2 shrink-0 rounded-full bg-destructive" />
          ) : (
            <ToolLogo kind={tool} size={16} className="shrink-0" />
          )}
          <span className="truncate">
            {reconnect.length > 1
              ? t('toolsNeedReconnecting', { count: reconnect.length })
              : t('needsReconnecting', { tool: PROVIDER_LABELS[tool] })}
          </span>
        </Link>
      )}
      {late && (
        <Tooltip content={late} side="right">
          <Link
            href="/settings"
            onClick={onNavigate}
            onPointerMove={railOnly}
            onFocus={railOnly}
            className={cn(ALERT, 'text-fg-2 hover:bg-hover hover:text-fg')}
          >
            <TriangleAlert
              aria-hidden="true"
              strokeWidth={1.6}
              className="size-[18px] shrink-0 text-warning"
            />
            <span className={cn(LABEL, 'truncate')}>{late}</span>
          </Link>
        </Tooltip>
      )}
    </div>
  );
}

export type SidebarProps = Viewer & SidebarData & { className?: string };

/** Les initiales de l'espace, dans sa tuile d'encre : « Atelier Lebrun » → « AL ». */
export const initials = (name: string): string =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase() ?? '')
    .join('');

/**
 * La barre latérale, dessin de la maquette du 02/12 : posée sur le bureau, à côté de la page (une carte). En haut,
 * l'espace et le bouton de repli ; « Demander à Leon » (la barre de commande ⌘K) ; les sections ; les discussions
 * récentes ; en bas, ce qui ne va pas, les Réglages et la personne.
 */
export function Sidebar({ recents, reconnect, stale, className, ...viewer }: SidebarProps) {
  const t = useTranslations('shell');
  const collapsed = useRailCollapsed();
  const { openPalette } = usePalette();
  const modKey = useModKey();
  const toggleLabel = collapsed ? t('expandSidebar') : t('collapseSidebar');
  // Repliée, la barre s'ouvre en grand au survol de la souris, par-dessus la page (qui ne bouge pas), et se referme
  // quand la souris sort. Un court délai : traverser le bord en passant ne l'ouvre pas.
  const [peek, setPeek] = useState(false);
  const peekTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  // Menu du compte ouvert, la barre ne bouge plus. Il bloque la souris hors de lui (la barre la croyait sortie et se
  // repliait), et React le compte dans la barre : replié sous la souris, il la rouvrait, et ainsi sans fin.
  const [menuOpen, setMenuOpen] = useState(false);
  const folded = collapsed && !peek;
  useEffect(() => {
    if (!collapsed) setPeek(false);
    return () => clearTimeout(peekTimer.current);
  }, [collapsed]);

  return (
    <aside
      id="barre-laterale"
      aria-label={t('sidebar')}
      data-rail={folded ? 'replie' : 'deplie'}
      onPointerEnter={(e) => {
        if (collapsed && !menuOpen && e.pointerType === 'mouse')
          peekTimer.current = setTimeout(() => setPeek(true), 120);
      }}
      onPointerLeave={() => {
        clearTimeout(peekTimer.current);
        if (!menuOpen) setPeek(false);
      }}
      className={cn(
        'group/rail fixed inset-y-0 left-0 z-30 flex flex-col overflow-hidden bg-desk px-3 pt-4 pb-3 transition-[width,box-shadow]',
        EASE,
        folded ? cn('w-[var(--rail-w)]', EASE_FOLD) : 'w-[var(--side-w)]',
        peek &&
          'z-40 rounded-r-[22px] border-r border-line shadow-[0_30px_60px_-20px_rgba(15,15,13,0.35)]',
        className,
      )}
    >
      {/* Dépliée : l'espace à gauche, le bouton au bout. Repliée : la tuile seule, et le bouton dessous. */}
      <div className="flex shrink-0 items-center gap-1 group-data-[rail=replie]/rail:flex-col">
        <div className="flex min-w-0 flex-1 items-center gap-2.5 py-2 pl-2.5 group-data-[rail=replie]/rail:flex-none group-data-[rail=replie]/rail:px-2">
          <span
            aria-hidden="true"
            className="grid size-7 shrink-0 place-items-center rounded-lg bg-ink text-[12px] font-semibold text-on-ink"
          >
            {initials(viewer.organizationName)}
          </span>
          <span
            className={cn(
              LABEL,
              'min-w-0 flex-1 truncate text-[15px] font-semibold text-fg group-data-[rail=replie]/rail:hidden',
            )}
          >
            {viewer.organizationName}
          </span>
        </div>
        <Tooltip
          content={
            <span className="flex items-center gap-2">
              {toggleLabel}
              <Kbd>[</Kbd>
            </span>
          }
          side="right"
        >
          <button
            type="button"
            onClick={toggleRail}
            aria-label={toggleLabel}
            aria-expanded={!collapsed}
            aria-controls="barre-laterale"
            aria-keyshortcuts="["
            className="grid size-9 shrink-0 place-items-center rounded-xl text-icon transition-colors duration-150 hover:bg-hover hover:text-fg active:bg-n-150"
          >
            <svg
              aria-hidden="true"
              viewBox="0 0 24 24"
              className="size-[18px]"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.7"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <rect x="3.5" y="4.5" width="17" height="15" rx="3" />
              <path d="M9.5 4.5v15" />
              <path d={collapsed ? 'm13.5 10 2 2-2 2' : 'm15.5 10-2 2 2 2'} />
            </svg>
          </button>
        </Tooltip>
      </div>
      <Tooltip content={t('askLeonButton')} side="right">
        <button
          type="button"
          onClick={openPalette}
          aria-label={t('askLeonButton')}
          onPointerMove={railOnly}
          onFocus={railOnly}
          aria-haspopup="dialog"
          aria-keyshortcuts="Meta+K Control+K"
          className="mt-3 flex h-10 shrink-0 items-center gap-2.5 rounded-xl border border-line bg-sheet px-3 text-[14px] text-icon shadow-[0_1px_2px_rgba(15,15,13,0.04)] transition-colors duration-150 hover:border-line-strong hover:text-muted group-data-[rail=replie]/rail:justify-center group-data-[rail=replie]/rail:px-0"
        >
          <Strokes className="size-4 shrink-0" />
          <span
            className={cn(
              LABEL,
              'min-w-0 flex-1 truncate text-left group-data-[rail=replie]/rail:hidden',
            )}
          >
            {t('askLeonButton')}
          </span>
          <Kbd aria-hidden="true" className="group-data-[rail=replie]/rail:hidden">
            {`${modKey.trim()}K`}
          </Kbd>
        </button>
      </Tooltip>
      <nav aria-label={t('primaryNavigation')} className="mt-4 shrink-0">
        <NavList reconnect={reconnect.length} settings={false} />
      </nav>
      <Recents recents={recents} className="group-data-[rail=replie]/rail:hidden" />
      <div className="mt-auto flex shrink-0 flex-col gap-0.5 pt-3">
        <Alerts reconnect={reconnect} stale={stale} />
        <SettingsEntry />
        <AccountMenu
          {...viewer}
          onOpenChange={(open) => {
            clearTimeout(peekTimer.current);
            setMenuOpen(open);
            // refermé, la souris est le plus souvent ailleurs : la barre se replie (survolée, elle se rouvre au premier geste)
            if (!open) setPeek(false);
          }}
        />
      </div>
    </aside>
  );
}
