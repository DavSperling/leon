'use client';

import { AnimatePresence, motion } from 'motion/react';
import { useTranslations } from 'next-intl';
import { type ReactNode, useRef, useState } from 'react';
import type { ProviderId } from '@/capture/turn';
import { ToolLogo } from '@/components/verre';
import { BorderBeam } from '@/components/verre/motion';
import { canReconnect } from '@/lib/connection-form';
import { PROVIDER_FAMILIES_ORDER, type ProviderFamily } from '@/lib/providers';
import { cn, nb } from '@/lib/verre';
import type { CatalogItem } from '@/server/connectors/catalog';
import type { ConnectionView } from '@/server/connectors/connections';
import { type GroupOption, usePartageLabel } from '../documents/partage';
import { EASE, rise, SPRING } from './bits';
import { cardOf, connectedTools, matchTool, recommendedToConnect, scopeOf } from './model';

/*
 * Le bureau de Connexions, dessin de la maquette du 02/12 : « Branchés » (une carte par outil : son logo, son état en
 * haut à droite, son nom et qui le voit ; une panne se dit en rouge, « Reconnecter » quand la personne peut la réparer),
 * puis « Ajouter un outil » (la recherche, les familles en segments, une tuile par outil libre, les conseillés pour le
 * poste en tête, marqués « Conseillé »). Ni compteur, ni date, ni description : le reste est dans le panneau de l'outil.
 */

// Une connexion toute neuve qui n'a pas encore été relevée : « Lecture… ». Au-delà, la relève est en retard, pas en cours.
const FIRST_READ_MS = 10 * 60_000;
const CARD =
  'group relative flex min-h-[118px] flex-col rounded-2xl border bg-sheet p-4 text-left transition-[box-shadow,border-color] hover:shadow-[0_14px_30px_-20px_rgba(15,15,13,0.35)]';
const TILE =
  'relative flex h-[104px] flex-col items-center justify-center gap-2.5 rounded-2xl border border-line bg-sheet pt-3 text-[13px] font-medium';
// Le badge garde sa bande en haut de la tuile : le logo commence sous lui, quelle que soit la largeur.
const BADGE =
  'absolute top-1.5 left-1.5 rounded-full px-2 py-[3px] text-[10px] leading-none font-semibold';

/** Le logo d'une carte, sur sa pastille blanche (dans les deux thèmes : les logos sont dessinés pour elle). */
const Well = ({ id }: { id: string }) => (
  <span className="flex size-10 items-center justify-center rounded-xl border border-line bg-white">
    <ToolLogo kind={id} size={22} />
  </span>
);

/** Le point d'état et son mot, en haut à droite d'une carte : vert qui bat (actif), gris (en pause). */
function StateDot({ tone, children }: { tone: 'ok' | 'paused' | 'error'; children?: ReactNode }) {
  return (
    <span className="flex items-center gap-1.5 text-[12px] font-medium text-muted">
      <span className="relative flex size-2">
        {tone === 'ok' && (
          <span className="absolute inset-0 animate-ping rounded-full bg-f2 opacity-60 motion-reduce:hidden" />
        )}
        <span
          className={cn(
            'relative size-2 rounded-full',
            tone === 'ok' ? 'bg-f2' : tone === 'paused' ? 'bg-line-strong' : 'bg-destructive',
          )}
        />
      </span>
      {children}
    </span>
  );
}

export function Catalogue({
  catalog,
  recommended,
  conns,
  viewerId,
  canConnect,
  groups,
  now,
  fresh,
  onOpen,
}: {
  catalog: CatalogItem[];
  /** Les outils du service de la personne : ceux qu'il lui reste à brancher ouvrent « Ajouter un outil ». */
  recommended: ProviderId[];
  conns: ConnectionView[];
  viewerId: string;
  canConnect: boolean;
  groups: GroupOption[];
  /** L'heure de la page : une connexion toute neuve, pas encore relevée, dit « Lecture… ». */
  now?: Date;
  /** Les outils branchés depuis que la page est ouverte : un trait fait le tour de leur carte, « Tout neuf ». */
  fresh?: ReadonlySet<ProviderId>;
  onOpen: (id: ProviderId) => void;
}) {
  const t = useTranslations('connections');
  const scopeLabel = usePartageLabel(groups);
  // Une famille à la fois ; null : toutes. Se combine avec les lettres du champ. Le filtre ne touche que les tuiles.
  const [family, setFamily] = useState<ProviderFamily | null>(null);
  const [query, setQuery] = useState('');
  const search = useRef<HTMLInputElement>(null);
  const families = PROVIDER_FAMILIES_ORDER.filter((id) => catalog.some((p) => p.family === id));
  const match = (p: CatalogItem) => matchTool(p, family, query, t(`family.${p.family}`));
  const filtering = Boolean(query.trim()) || family !== null;

  const connected = connectedTools(catalog, conns);
  // Un outil qui a déjà sa carte (même celle d'un collègue, en panne) ne se propose pas une seconde fois : son panneau
  // offre « Brancher un autre compte ».
  const advised = recommendedToConnect(catalog, conns, recommended).filter(
    (p) => !connected.some((c) => c.id === p.id),
  );
  // les conseillés d'abord, puis le reste du catalogue ; le filtre les traite tous pareil
  const all = [
    ...advised,
    ...catalog.filter(
      (p) => !conns.some((c) => c.provider === p.id) && !advised.some((a) => a.id === p.id),
    ),
  ];
  const free = all.filter(match);
  // des lettres qui ne trouvent qu'un outil déjà branché : on le dit, et on y mène
  const known = filtering && free.length === 0 ? connected.filter(match) : [];

  const cards = connected.map((p, i) => {
    const mine = conns.filter((c) => c.provider === p.id);
    const card = cardOf(mine, viewerId);
    if (!card) return null;
    const { conn } = card;
    const fixable = card.reconnect && canConnect && (!canReconnect(conn) || p.oauthReady);
    const scope = scopeOf(conn, p.privateRaw, p.memberAccess);
    const error = card.caption !== 'scope' && card.caption !== 'paused';
    const paused = card.caption === 'paused';
    const isFresh = fresh?.has(p.id) ?? false;
    const reading =
      card.caption === 'scope' &&
      conn.status === 'active' &&
      !conn.lastSyncAt &&
      now !== undefined &&
      now.getTime() - conn.createdAt.getTime() < FIRST_READ_MS;
    const caption = error
      ? t(card.caption === 'stopped' ? 'statusStopped' : (card.caption as 'disconnected'))
      : reading
        ? t('firstRead')
        : scope === 'equipe'
          ? t('team')
          : scope === 'membres'
            ? t('members')
            : scope === 'moi'
              ? conn.isCreator
                ? t('onlyYou')
                : t('onlyName', { name: conn.createdBy.name })
              : scopeLabel(scope);
    return (
      <motion.button
        key={p.id}
        type="button"
        layout
        {...rise(3 + i)}
        exit={{ opacity: 0, scale: 0.9 }}
        data-outil={p.id}
        aria-label={`${t(fixable ? 'reconnectTool' : 'manageTool', { provider: p.label })}. ${caption}`}
        onClick={() => onOpen(p.id)}
        className={cn(CARD, error ? 'border-destructive-line' : 'border-line')}
      >
        {isFresh && (
          <BorderBeam
            size={80}
            duration={4}
            colorFrom="var(--f2)"
            colorTo="var(--f3)"
            borderWidth={1.5}
          />
        )}
        <span className="flex items-start justify-between">
          <Well id={p.id} />
          {fixable ? (
            <span className="rounded-full bg-destructive px-2.5 py-1 text-[12px] font-medium text-on-ink">
              {t('reconnect')}
            </span>
          ) : error ? (
            <StateDot tone="error" />
          ) : (
            <StateDot tone={paused ? 'paused' : 'ok'}>
              {isFresh ? t('fresh') : t(paused ? 'statusPaused' : 'statusActive')}
            </StateDot>
          )}
        </span>
        <span className="mt-auto block min-w-0">
          <span className="block truncate text-[15px] font-semibold">{p.label}</span>
          {/* une légende longue (« Vous, vos managers et ceux à qui vous l'ouvrez ») : deux lignes au plus, entière au survol */}
          <span
            title={caption}
            className={cn(
              'line-clamp-2 text-[12px]',
              error ? 'font-medium text-destructive' : 'text-muted',
            )}
          >
            {nb(caption)}
          </span>
        </span>
      </motion.button>
    );
  });

  const tile = (p: CatalogItem) =>
    p.available ? (
      <motion.button
        key={p.id}
        type="button"
        layout
        initial={{ opacity: 0, scale: 0.92 }}
        animate={{ opacity: 1, scale: 1 }}
        exit={{ opacity: 0, scale: 0.92 }}
        transition={{ duration: 0.3, ease: EASE }}
        whileTap={{ scale: 0.96 }}
        data-outil={p.id}
        aria-label={t('connectTool', { provider: p.label })}
        onClick={() => onOpen(p.id)}
        className={cn(
          TILE,
          'transition-[border-color,box-shadow] hover:border-line-strong hover:shadow-[0_10px_24px_-18px_rgba(15,15,13,0.35)]',
        )}
      >
        {!filtering && advised.includes(p) && (
          <span className={cn(BADGE, 'bg-mark-bg text-mark-ink')}>{t('recommended')}</span>
        )}
        <ToolLogo kind={p.id} size={28} />
        <span className="max-w-full truncate px-2">{p.label}</span>
      </motion.button>
    ) : (
      // Un outil sans connecteur : une tuile qui n'est pas un contrôle, « Bientôt ».
      <motion.div
        key={p.id}
        layout
        initial={{ opacity: 0, scale: 0.92 }}
        animate={{ opacity: 1, scale: 1 }}
        exit={{ opacity: 0, scale: 0.92 }}
        transition={{ duration: 0.3, ease: EASE }}
        className={cn(TILE, 'text-muted')}
      >
        <span className={cn(BADGE, 'bg-selected text-muted')}>{t('soon')}</span>
        <span className="opacity-50">
          <ToolLogo kind={p.id} size={28} />
        </span>
        <span className="max-w-full truncate px-2">{p.label}</span>
      </motion.div>
    );

  const clear = () => {
    setQuery('');
    setFamily(null);
    search.current?.focus();
  };

  return (
    <>
      <motion.h2 {...rise(2)} className="mt-10 text-[17px] font-semibold">
        {t('connected')}
      </motion.h2>
      {connected.length > 0 ? (
        <div className="mt-4 grid grid-cols-4 gap-3 max-lg:grid-cols-3 max-md:grid-cols-2">
          <AnimatePresence mode="popLayout">{cards}</AnimatePresence>
        </div>
      ) : (
        <p className="mt-3 text-[15px] text-muted">
          {t('noneConnected')}. {t('pickFirst')}
        </p>
      )}

      <motion.div
        {...rise(4)}
        className="mt-12 flex flex-wrap items-center justify-between gap-x-6 gap-y-3"
      >
        <h2 className="text-[17px] font-semibold">{t('toConnect')}</h2>
        <input
          ref={search}
          type="search"
          aria-label={t('filter')}
          placeholder={t('filter')}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Escape' && query) {
              e.preventDefault();
              setQuery('');
            }
          }}
          className="h-10 w-[280px] max-w-full rounded-xl border border-line bg-sheet px-3.5 text-[14px] outline-none placeholder:text-muted focus:border-ink"
        />
      </motion.div>
      <motion.div
        {...rise(5)}
        role="group"
        aria-label={t('families')}
        className="mt-4 flex w-fit max-w-full flex-wrap gap-1 rounded-2xl bg-selected p-1"
      >
        {[null, ...families].map((id) => {
          const on = family === id;
          return (
            <button
              key={id ?? 'all'}
              type="button"
              aria-pressed={on}
              // un second clic sur la famille choisie revient à tous les outils
              onClick={() => setFamily(on ? null : id)}
              className={cn(
                'relative h-8 rounded-xl px-3.5 text-[13px] font-medium transition-colors',
                on ? 'text-fg' : 'text-muted hover:text-fg',
              )}
            >
              {on && (
                <motion.span
                  layoutId="family-pill"
                  className="absolute inset-0 rounded-xl bg-sheet shadow-[0_1px_3px_rgba(15,15,13,0.1)]"
                  transition={SPRING}
                />
              )}
              <span className="relative">{id ? t(`family.${id}`) : t('all')}</span>
            </button>
          );
        })}
      </motion.div>
      <p className="sr-only" aria-live="polite">
        {filtering
          ? known.length
            ? known.map((p) => t('alreadyConnected', { provider: p.label })).join(' ')
            : t('count', { count: free.length })
          : ''}
      </p>
      {free.length + known.length > 0 && (
        <motion.div
          layout
          className="mt-4 grid grid-cols-6 gap-2.5 max-lg:grid-cols-4 max-sm:grid-cols-3"
        >
          <AnimatePresence mode="popLayout">
            {free.map(tile)}
            {known.map((p) => (
              <motion.button
                key={p.id}
                type="button"
                layout
                initial={{ opacity: 0, scale: 0.92 }}
                animate={{ opacity: 1, scale: 1 }}
                transition={{ duration: 0.3, ease: EASE }}
                aria-label={t('manageTool', { provider: p.label })}
                onClick={() => onOpen(p.id)}
                className={cn(TILE, 'hover:border-line-strong')}
              >
                <span className={cn(BADGE, 'bg-selected text-muted')}>{t('alreadyHere')}</span>
                <ToolLogo kind={p.id} size={28} />
                <span className="max-w-full truncate px-2">{p.label}</span>
              </motion.button>
            ))}
          </AnimatePresence>
        </motion.div>
      )}
      {filtering && free.length === 0 && known.length === 0 && (
        <p className="mt-6 text-[15px] text-muted">
          {query.trim()
            ? t('noMatchQuery', {
                query: query.trim(),
                scope: family ? t('inFamily', { family: t(`family.${family}`) }) : '',
              })
            : t('noFamily', { family: family ? t(`family.${family}`) : '' })}{' '}
          <button
            type="button"
            onClick={clear}
            className="font-medium text-fg underline underline-offset-4"
          >
            {t('clearFilters')}
          </button>
        </p>
      )}
    </>
  );
}
