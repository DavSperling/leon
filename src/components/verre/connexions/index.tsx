'use client';

import { motion } from 'motion/react';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { CaptureKind, ProviderId } from '@/capture/turn';
import { Notice, ToolLogo } from '@/components/verre';
import type { OAuthNotice } from '@/lib/connection-form';
import { cn, isInstant, nb } from '@/lib/verre';
import type { CatalogItem } from '@/server/connectors/catalog';
import type { ConnectionView } from '@/server/connectors/connections';
import type { ChannelHealth } from '@/server/memory/stale';
import type { GroupOption } from '../documents/partage';
import { rise } from './bits';
import { Catalogue } from './catalogue';
import { Hub } from './hub';
import { CAPTURE_SETTINGS, connectedTools, toolState } from './model';
import { ReturnNotice } from './return-notice';
import { ToolDialog } from './tool-dialog';

/*
 * Écran Connexions (/connections), dessin de la maquette du 02/12 : en tête le titre et les outils branchés qui coulent
 * vers Leon (hub.tsx), les outils branchés en cartes, ce qu'on peut ajouter en tuiles (les conseillés en tête), puis les
 * captures, en dernier. Un outil s'ouvre dans son panneau : au clic, par `?outil=<id>` (la barre de commande,
 * l'alerte de la barre latérale), ou au retour de l'éditeur (`?branche=` : « branché » ; `?erreur=…&outil=` : le refus
 * dans le panneau). L'adresse est ensuite remise à /connections : un rechargement ne rejoue rien. Un retour qui ne
 * nomme aucun outil reste sous le titre.
 */

const DAY = 86_400_000;

export type ConnexionsProps = {
  catalog: CatalogItem[];
  /** Le nom de l'organisation : « Leon lit 4 outils pour … ». */
  organization: string;
  /** Les outils du service de la personne (vide si on ne le connaît pas), dans l'ordre conseillé. */
  recommended: ProviderId[];
  connections: ConnectionView[];
  viewerId: string;
  canConnect: boolean;
  notice: OAuthNotice | null;
  /** Le retour est un branchement réussi (`?branche=`), pas un message d'erreur de l'éditeur. */
  justConnected?: boolean;
  /** Lien d'accord de l'administrateur de l'outil du retour : il vient du catalogue, jamais de l'adresse. */
  consentUrl: string | null;
  channels: ChannelHealth[];
  /** Les canaux de capture en retard (staleChannels), par type. */
  stale: string[];
  now: Date;
  /** Les groupes de l'organisation, pour dire et choisir qui voit ce qu'une connexion relève. */
  groups: GroupOption[];
  /** `?outil=<id>` : l'outil dont le panneau s'ouvre. */
  openTool?: ProviderId | null;
  /** Propriétaire ou administrateur : GitHub mène au choix des dépôts d'équipe. */
  mayChooseRepos?: boolean;
};

export function Connexions({
  catalog,
  organization,
  recommended,
  connections,
  viewerId,
  canConnect,
  notice,
  justConnected = false,
  consentUrl,
  channels,
  stale,
  now,
  groups,
  openTool = null,
  mayChooseRepos = false,
}: ConnexionsProps) {
  const t = useTranslations('connections');
  const [open, setOpen] = useState(false);
  const [shownId, setShownId] = useState<ProviderId | null>(null);
  const [session, setSession] = useState(0);
  // le retour de l'éditeur, gardé ici : l'adresse est remise à zéro juste après l'avoir lu
  const [panelNotice, setPanelNotice] = useState<{
    notice: OAuthNotice | null;
    done: boolean;
  }>({ notice: null, done: false });
  const [banner] = useState(notice && !notice.tool ? notice : null);
  // Ce qui était branché à l'ouverture de la page : un outil branché depuis (ou au retour de l'éditeur) est « tout neuf ».
  const atFirst = useRef(new Set(connections.map((c) => c.provider)));

  const show = useCallback(
    (id: ProviderId, from: { notice: OAuthNotice | null; done: boolean }) => {
      setPanelNotice(from);
      setSession((s) => s + 1);
      setShownId(id);
      setOpen(true);
    },
    [],
  );
  const onOpen = useCallback((id: ProviderId) => show(id, { notice: null, done: false }), [show]);

  const target = notice?.tool ?? openTool;
  const known = target && catalog.some((p) => p.id === target) ? target : null;
  // biome-ignore lint/correctness/useExhaustiveDependencies: rejoué quand l'adresse change (?outil=, retour de l'éditeur), pas à chaque rendu
  useEffect(() => {
    if (known) show(known, { notice: notice?.tool === known ? notice : null, done: justConnected });
    if (notice || openTool) window.history.replaceState(null, '', '/connections');
  }, [known, notice?.text, openTool]);

  // Le panneau fermé sans pouvoir rendre le focus (la tuile est devenue une carte) : la carte de l'outil, sinon la recherche.
  const onCloseAutoFocus = (e: Event) => {
    e.preventDefault();
    const el =
      document.querySelector<HTMLElement>(`[data-outil="${shownId}"]`) ??
      document.querySelector<HTMLElement>('input[type="search"]');
    el?.focus({ preventScroll: true });
    el?.scrollIntoView({ block: 'center', behavior: isInstant() ? 'auto' : 'smooth' });
  };

  // Les canaux de capture déjà utilisés : la santé de ce que Leon capte des assistants. Un retard se dit ; un canal
  // jamais utilisé se règle dans Réglages (son lien y mène aussi).
  const captures = channels.filter(
    (c): c is ChannelHealth & { kind: CaptureKind } =>
      c.kind in CAPTURE_SETTINGS && c.lastCaptureAt !== null,
  );

  const fresh = new Set(
    connections.map((c) => c.provider).filter((id) => !atFirst.current.has(id)),
  );
  if (justConnected && known) fresh.add(known);
  const hub = connectedTools(catalog, connections).map((item) => ({
    item,
    state: toolState(connections.filter((c) => c.provider === item.id)),
  }));
  return (
    <>
      <Hub tools={hub} organization={organization} />
      <ReturnNotice notice={banner} consentUrl={null} className="mt-6 mb-0" />
      {!canConnect && (
        <Notice tone="warning" className="mt-6">
          {nb(t('serverSetup'))} <code>openssl rand -base64 32</code>
          {t('serverSetupEnd')}
        </Notice>
      )}
      <Catalogue
        catalog={catalog}
        recommended={recommended}
        conns={connections}
        viewerId={viewerId}
        canConnect={canConnect}
        groups={groups}
        now={now}
        fresh={fresh}
        onOpen={onOpen}
      />
      {captures.length > 0 && (
        <section aria-labelledby="captures">
          <motion.h2 {...rise(6)} id="captures" className="mt-12 text-[17px] font-semibold">
            {t('captures')}
          </motion.h2>
          <ul className="mt-4 grid grid-cols-4 gap-3 max-lg:grid-cols-3 max-md:grid-cols-2">
            {captures.map((c) => {
              const late = stale.includes(c.kind) && c.lastCaptureAt;
              return (
                <li key={c.kind}>
                  <Link
                    href={CAPTURE_SETTINGS[c.kind]}
                    className={cn(
                      'flex h-[118px] flex-col rounded-2xl border bg-sheet p-4 transition-shadow hover:shadow-[0_14px_30px_-20px_rgba(15,15,13,0.35)]',
                      late ? 'border-destructive-line' : 'border-line',
                    )}
                  >
                    <span className="flex size-10 items-center justify-center rounded-xl border border-line bg-white">
                      <ToolLogo kind={c.kind} size={22} />
                    </span>
                    <span className="mt-auto block truncate text-[15px] font-semibold">
                      {c.kindLabel}
                    </span>
                    {late && (
                      <span className="block truncate text-[12px] font-medium text-destructive">
                        {t('captureSince', {
                          days: Math.floor((now.getTime() - late.getTime()) / DAY),
                        })}
                      </span>
                    )}
                  </Link>
                </li>
              );
            })}
          </ul>
        </section>
      )}
      <ToolDialog
        entry={catalog.find((p) => p.id === shownId) ?? null}
        open={open}
        onOpenChange={setOpen}
        onCloseAutoFocus={onCloseAutoFocus}
        conns={connections.filter((c) => c.provider === shownId)}
        viewerId={viewerId}
        now={now}
        canConnect={canConnect}
        session={session}
        groups={groups}
        notice={panelNotice.notice}
        consentUrl={consentUrl}
        justConnected={panelNotice.done}
        mayChooseRepos={mayChooseRepos}
      />
    </>
  );
}
