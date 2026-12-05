import { NextIntlClientProvider } from 'next-intl';
import { createElement, type ReactElement, type ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { CatalogItem } from '@/server/connectors/catalog';
import type { ConnectionView } from '@/server/connectors/connections';
import en from '../../../../messages/en.json';
import { Catalogue } from './catalogue';

// Le bureau de Connexions rendu côté serveur : une carte par outil branché (un nom, une légende, son état), une tuile
// par outil libre, « Reconnecter » quand la personne peut réparer, et rien qui compte, date ou décrit sur un rectangle.
const h = createElement as unknown as (type: unknown, props?: object | null) => ReactElement;
const html = (node: ReactNode) =>
  renderToStaticMarkup(h(NextIntlClientProvider, { locale: 'en', messages: en, children: node }));

const tool = (id: string, family: string, over: Partial<CatalogItem> = {}) =>
  ({
    id,
    label: id[0]?.toUpperCase() + id.slice(1),
    family,
    available: true,
    privateRaw: false,
    oauthReady: true,
    keyAccepted: true,
    ...over,
  }) as CatalogItem;
const CATALOG = [
  tool('github', 'dev'),
  tool('linear', 'dev'),
  tool('intercom', 'support', { oauthReady: false }),
  tool('gmail', 'mails', { privateRaw: true }),
  tool('slack', 'mails', { privateRaw: true }),
  tool('jira', 'projet', { available: false }),
];
const conn = (provider: string, over: Partial<ConnectionView> = {}) =>
  ({
    id: `${provider}-1`,
    provider,
    label: 'acme',
    config: { authMode: 'key' },
    status: 'active',
    nextSyncAt: new Date(),
    lastSyncAt: new Date(),
    itemsSynced: 1842,
    createdBy: { id: 'me', name: 'Julie' },
    isCreator: true,
    canManage: true,
    creatorLeft: false,
    partage: null,
    ...over,
  }) as unknown as ConnectionView;

const render = (conns: ConnectionView[], canConnect = true, recommended: string[] = []) =>
  html(
    h(Catalogue, {
      catalog: CATALOG,
      recommended,
      conns,
      viewerId: 'me',
      canConnect,
      groups: [],
      onOpen: () => {},
    }),
  );

// une carte branchée (118 px) ou une tuile (96 px), avec ce qu'elle contient
const cardsOf = (out: string) =>
  out.match(/<button[^>]*data-outil="[^"]*"[^>]*h-\[118px\][\s\S]*?<\/button>/g) ?? [];
const tilesOf = (out: string) =>
  out.match(/<button[^>]*data-outil="[^"]*"[^>]*h-\[104px\][\s\S]*?<\/button>/g) ?? [];

describe('Connexions : le bureau', () => {
  const conns = [
    conn('gmail'),
    conn('intercom', { status: 'error', nextSyncAt: null, lastError: 'Intercom rejected the key' }),
    conn('linear', { status: 'error', nextSyncAt: null }),
    conn('github', { creatorLeft: true, isCreator: false, createdBy: { id: 'x', name: 'Ana' } }),
  ];
  const out = render(conns);
  const cards = cardsOf(out);

  it('une carte par outil branché, les problèmes d’abord ; une tuile par outil libre ; « Bientôt » n’est pas un bouton', () => {
    expect(cards).toHaveLength(4);
    // en panne d'abord (dans l'ordre du catalogue), puis le reste
    expect(cards.map((c) => /aria-label="(\w+ \w+)/.exec(c)?.[1])).toEqual([
      'Manage Github',
      'Reconnect Linear',
      'Reconnect Intercom',
      'Manage Gmail',
    ]);
    expect(tilesOf(out)).toHaveLength(1);
    expect(out).toContain('aria-label="Connect Slack"');
    expect(out).toMatch(/<div class="[^"]*h-\[104px\][^"]*"[^>]*>[\s\S]*Coming soon[\s\S]*Jira/);
    expect(out).not.toMatch(/<button[^>]*>(?:(?!<\/button>)[\s\S])*Jira/);
  });

  it('« Reconnecter » sur chaque carte que la personne peut réparer, un point rouge sur les autres pannes', () => {
    expect(cards[1]).toContain('>Reconnect</span>');
    expect(cards[2]).toContain('>Reconnect</span>');
    expect(cards[0]).not.toContain('>Reconnect</span>');
    expect(cards[0]).toContain('bg-destructive');
    expect(cards[3]).not.toContain('>Reconnect</span>');
  });

  it('la légende dit qui voit, ou ce qui ne va pas ; jamais un compte, une date ni la raison', () => {
    expect(cards[3]).toContain('You, your managers and the people you open it to');
    expect(cards[0]).toContain('Stopped');
    expect(cards[0]).toContain('border-destructive-line');
    const words = cards.join('').replace(/<[^>]*>/g, ' ');
    expect(words).not.toMatch(/\d|rejected|ago|items/i);
  });

  it('sans clé de chiffrement sur le serveur, aucune carte ne propose de reconnecter', () => {
    expect(render(conns, false)).not.toContain('>Reconnect</span>');
  });

  it('les conseillés ouvrent « Ajouter un outil », marqués « Conseillé »', () => {
    const tiles = tilesOf(render([conn('gmail')], true, ['slack']));
    expect(tiles[0]).toContain('aria-label="Connect Slack"');
    expect(tiles[0]).toContain('>Recommended</span>');
    expect(tiles.slice(1).join('')).not.toContain('Recommended');
  });

  it('sans outil branché : une phrase, et chaque outil libre une seule fois en tuile', () => {
    const out = render([], true, ['slack']);
    expect(out).toContain('No tool connected yet');
    expect(cardsOf(out)).toHaveLength(0);
    expect(out.match(/aria-label="Connect Slack"/g)).toHaveLength(1);
    expect(out).toContain('aria-label="Connect Gmail"');
  });

  it('l’état se dessine : un point vert qui bat sur une carte saine, gris en pause, rouge en panne', () => {
    const cards = cardsOf(
      render([
        conn('gmail'),
        conn('slack', { status: 'paused' }),
        conn('linear', { status: 'error' }),
      ]),
    );
    const card = (name: string) => cards.find((c) => c.includes(name)) ?? '';
    expect(card('Gmail')).toContain('animate-ping');
    expect(card('Gmail')).toContain('Active');
    expect(card('Slack')).not.toContain('animate-ping');
    expect(card('Slack')).toContain('Paused');
    expect(card('Linear')).not.toContain('animate-ping');
    expect(card('Linear')).toContain('bg-destructive');
  });

  it('une connexion toute neuve, pas encore relevée, dit « Reading… » ; passé dix minutes, elle dit qui voit', () => {
    const now = new Date('2026-11-12T10:00:00Z');
    const at = (minutes: number) =>
      html(
        h(Catalogue, {
          catalog: CATALOG,
          recommended: [],
          conns: [
            conn('gmail', {
              lastSyncAt: null,
              createdAt: new Date(now.getTime() - minutes * 60_000),
            }),
          ],
          viewerId: 'me',
          canConnect: true,
          groups: [],
          now,
          fresh: new Set(['gmail']),
          onOpen: () => {},
        }),
      );
    expect(at(1)).toContain('>Reading…</span>');
    // le trait qui fait le tour d'une carte toute neuve, et « Tout neuf »
    expect(at(1)).toContain('--border-beam-width');
    expect(at(1)).toContain('Brand new');
    expect(at(30)).not.toContain('Reading…');
    expect(at(30)).toContain('You, your managers and the people you open it to');
  });
});
