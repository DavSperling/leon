import { NextIntlClientProvider } from 'next-intl';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import type { Groupe } from '@/server/auth/groupes';
import type { MemberRow } from '@/server/auth/members';
import type { PartageRow } from '@/server/memory/partages';
import fr from '../../../../messages/fr.json';
import { familyChoices, peopleChoices, SharingSection } from './partage';

// Les actions importent Better Auth : seul le dessin de l'onglet se teste ici, et ce qu'il propose d'ouvrir.
vi.mock('@/app/(app)/settings/actions', () => ({
  openShareAction: vi.fn(),
  closeShareAction: vi.fn(),
}));

const DAY = new Date('2026-11-30T09:00:00Z');
const PROJET = 'github.com/acme/leon';
const member = (over: Partial<MemberRow>): MemberRow => ({
  id: 'm-amos',
  userId: '11111111-1111-4111-8111-111111111111',
  name: 'Amos',
  email: 'amos@acme.test',
  role: 'owner',
  former: false,
  department: null,
  job: null,
  seniority: null,
  self: true,
  managerId: null,
  ...over,
});
const AMOS = member({});
const DAVID = member({
  id: 'm-david',
  userId: '22222222-2222-4222-8222-222222222222',
  name: 'David',
  email: 'david@acme.test',
  role: 'member',
  self: false,
});
const ZOE = member({
  id: 'm-zoe',
  userId: '33333333-3333-4333-8333-333333333333',
  name: 'Zoé',
  former: true,
  self: false,
});
const PRODUIT: Groupe = {
  id: '44444444-4444-4444-8444-444444444444',
  service: null,
  nom: 'Produit',
  membres: [DAVID.id],
};
const CODE: PartageRow = {
  cleId: '55555555-5555-4555-8555-555555555555',
  famille: 'code',
  projet: PROJET,
  destinataire: DAVID.userId,
  creeLe: DAY,
};

type Props = Parameters<typeof SharingSection>[0];
const render = (props: Props) =>
  renderToStaticMarkup(
    createElement(NextIntlClientProvider, {
      locale: 'fr',
      messages: fr,
      // biome-ignore lint/correctness/noChildrenProp: createElement(Fournisseur, props, enfant) ne type pas ses enfants
      children: createElement(SharingSection, props),
    }),
  );
const text = (html: string) => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');

describe('SharingSection', () => {
  it('liste ce qui est ouvert, à qui, avec « Refermer » et ce que le destinataire a lu', () => {
    const html = render({
      data: {
        partages: [CODE],
        lectures: {
          [DAVID.userId]: [
            { lecteur: DAVID.userId, at: DAY, titre: 'Session du paiement', kind: 'claude_code' },
          ],
        },
        repos: [PROJET],
      },
      members: [AMOS, DAVID],
      groups: [],
    });
    for (const expected of [
      fr.settings.sharingIntro,
      'Mes fils de code · github.com/acme/leon',
      'David',
      'Refermer',
      'Dernières lectures de David',
      'Session du paiement',
      'Ouvrir autre chose',
    ])
      expect(text(html)).toContain(expected);
    // « Refermer » nomme ce qu'il referme, pour un lecteur d'écran
    expect(html).toContain(
      'aria-label="Refermer · Mes fils de code · github.com/acme/leon · David"',
    );
  });

  // Les chiffres tabulaires de la police élargissent la ponctuation et les chiffres (« 2 déc . 2026 , 22 : 03 ») : la date
  // d'une lecture s'écrit comme celle de l'aperçu d'une source, sans eux.
  it('écrit la date d’une lecture avec les chiffres de la police, pas les chiffres tabulaires', () => {
    const html = render({
      data: {
        partages: [CODE],
        lectures: {
          [DAVID.userId]: [
            { lecteur: DAVID.userId, at: DAY, titre: 'Session', kind: 'claude_code' },
          ],
        },
        repos: [PROJET],
      },
      members: [AMOS, DAVID],
      groups: [],
    });
    const time = html.match(/<time[^>]*>/)?.[0];

    expect(time).toBeDefined();
    expect(time).not.toContain('tabular-nums');
  });

  it('un groupe : son nom, et les lectures de ses membres, tous partages confondus, avec leur nom', () => {
    const html = text(
      render({
        data: {
          partages: [
            { ...CODE, famille: 'reunions', projet: null, destinataire: PRODUIT.id },
            { ...CODE, famille: 'documents', projet: null, destinataire: ZOE.userId },
          ],
          lectures: {
            [PRODUIT.id]: [{ lecteur: DAVID.userId, at: DAY, titre: null, kind: 'granola' }],
          },
          repos: [],
        },
        members: [AMOS, DAVID, ZOE],
        groups: [PRODUIT],
      }),
    );
    expect(html).toContain('Mes outils · Réunions');
    expect(html).toContain('Produit');
    expect(html).toContain('Dernières lectures des membres de Produit, tous partages confondus');
    // sans titre, l'outil ; le lecteur nommé
    expect(html).toContain('David · Granola');
    // un ancien membre garde sa ligne (on peut la refermer), et rien de lu
    expect(html).toContain('Mes documents');
    expect(html).toContain('Zoé');
    expect(html).toContain(fr.settings.sharingReadEmpty);
  });

  it('rien d’ouvert : un titre court, la phrase vide en description, et « Ouvrir autre chose »', () => {
    const html = render({
      data: { partages: [], lectures: {}, repos: [] },
      members: [AMOS],
      groups: [],
    });
    expect(html).toMatch(/<h3[^>]*>Rien n’est ouvert<\/h3>/);
    expect(html).not.toMatch(new RegExp(`<h3[^>]*>${fr.settings.sharingEmpty}`));
    expect(text(html)).toContain(fr.settings.sharingEmpty);
    expect(text(html)).toContain(fr.settings.sharingOpen);
  });

  it('le partage illisible : le message, pas une liste vide', () => {
    const html = text(render({ data: null, members: [AMOS], groups: [] }));
    expect(html).toContain(fr.settings.sharingUnavailable);
    expect(html).not.toContain(fr.settings.sharingEmpty);
    expect(html).not.toContain(fr.settings.sharingOpen);
  });
});

// L'écran ne propose que ce que l'auteur peut ouvrir.
describe('ce que « Ouvrir autre chose » propose', () => {
  it('les familles dans leur ordre, le code seulement avec un dépôt GitHub, jamais Teams', () => {
    expect(familyChoices([PROJET])).toEqual([
      'code',
      'conversations',
      'documents',
      'dev',
      'reunions',
      'projet',
      'crm',
      'support',
      'mails',
    ]);
    expect(familyChoices([])).not.toContain('code');
    expect(familyChoices([PROJET])).not.toContain('teams');
    expect(familyChoices([PROJET])).not.toContain('teamschats');
  });

  it('les personnes : ni soi-même, ni un ancien membre', () => {
    expect(peopleChoices([AMOS, DAVID, ZOE])).toEqual([DAVID]);
  });
});
