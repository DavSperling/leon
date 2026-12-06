import { NextIntlClientProvider } from 'next-intl';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { AdminStats } from '@/server/admin/stats';
import fr from '../../../../messages/fr.json';
import { AdminDashboard, goalLeft, timeFigure } from '.';

const day = (jour: string, n: number) => ({
  jour,
  inscriptions: n,
  connexions: n * 2,
  questions: n * 3,
  cout: n / 10,
});
const stats: AdminStats = {
  utilisateurs: { total: 1240, nouveaux7: 12, nouveaux30: 48, deuxFacteurs: 31 },
  actifs: { jour: 40, semaine: 210, mois: 600 },
  organisations: { total: 90, nouvelles30: 6, membresMoyen: 7, actives30: 55 },
  connexions: {
    total: 9000,
    semaine: 700,
    mois: 2800,
    tempsMoyen: 600,
    tempsMedian: 420,
    tempsTotal30: 90000,
  },
  questions: { total: 5000, semaine: 300, mois: 1100, discussions: 800, recherches30: 400 },
  couts: {
    total: 812.5,
    mois: 120.25,
    semaine: 30,
    appels30: 4000,
    nonChiffres30: 3,
    tokensEntree30: 2_500_000,
    tokensSortie30: 400_000,
    parModele: [{ nom: 'haiku', cout: 80, appels: 3000 }],
    parEtape: [{ nom: 'discussion', cout: 60, appels: 1000 }],
  },
  parJour: [day('2026-11-10', 2), day('2026-11-11', 5)],
  connecteurs: [],
  listeOrganisations: [
    {
      nom: 'Atelier',
      creeLe: '2026-10-01',
      membres: 4,
      questions: 50,
      questions30: 12,
      connecteurs: 2,
      derniereActivite: null,
    },
  ],
  derniersInscrits: [],
};

const render = (requests: Parameters<typeof AdminDashboard>[0]['requests'] = []) =>
  renderToStaticMarkup(
    createElement(NextIntlClientProvider, {
      locale: 'fr',
      messages: fr,
      // biome-ignore lint/correctness/noChildrenProp: createElement(Fournisseur, props, enfant) ne type pas ses enfants
      children: createElement(AdminDashboard, {
        stats,
        pilots: ['Atelier', 'Dupont SA'],
        requests,
        approve: async () => {},
        now: new Date('2026-11-12T08:00:00Z'),
      }),
    }),
  );
const text = (html: string) => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');

// Le tableau des admins de Leon : en français, le dessin de la maquette du 02/12.
describe('AdminDashboard', () => {
  const html = render();

  it('garde les huit chiffres, le graphique, les coûts et les listes, en français', () => {
    expect(html).toContain('<h1');
    for (const label of [
      'Utilisateurs',
      'Actifs (7 j)',
      'Organisations',
      'Connexions',
      'Questions (30 j)',
      'Dépensé en API (30 j)',
      'Coût par question',
      'Temps par connexion',
      'Questions par jour',
      'Coût des API par étape',
      'Où va l’argent',
      'Connecteurs branchés',
      'Derniers inscrits',
    ])
      expect(text(html)).toContain(label.replace('’', "'").replace("'", '&#x27;'));
    // l'objectif des pilotes, puis les quatre séries par jour du relevé
    expect(html.match(/role="img"/g)).toHaveLength(5);
    for (const series of [
      'Questions par jour',
      'Inscriptions par jour',
      'Connexions par jour',
      'Coût des API par jour',
    ])
      expect(text(html)).toContain(series);
    expect(text(html)).toContain('Discussions');
    expect(text(html)).toContain('60,00 $');
    expect(text(html)).toContain('Aucun connecteur branché.');
    expect(text(html)).toContain('Atelier');
    expect(text(html)).toContain('jamais');
  });

  it('garde les détails du relevé : 2FA, tokens, appels non chiffrés, colonnes de questions', () => {
    const shown = text(html);
    expect(shown).toContain('31 comptes avec la 2FA');
    expect(shown).toContain('2,5 M tokens lus');
    expect(shown).toContain('3 appels à un modèle sans tarif connu ne sont pas chiffrés.');
    expect(shown).toContain('Questions (30 j)');
    expect(shown).toMatch(/Atelier 4 12 50 2/);
    expect(shown).toContain('+12 en 7 jours');
  });

  it('montre l’objectif des pilotes : le compte, l’échéance et leurs noms', () => {
    const shown = text(html);
    expect(shown).toContain('Objectif : 10 pilotes d&#x27;ici dimanche 13 décembre');
    expect(shown).toContain('sur 10');
    expect(html).toContain('aria-label="2 pilotes sur 10"');
    expect(shown).toContain('Atelier · Dupont SA');
    expect(shown).toContain('Encore 31 jours');
  });

  it('sans demande, pas de section « En attente d’accord »', () => {
    expect(text(html)).not.toContain('En attente');
  });

  it('une demande : son nom, son e-mail, et « Accepter » qui envoie son identifiant', () => {
    const page = render([
      {
        id: 'u1',
        name: 'Marc Roussel',
        email: 'marc@example.test',
        requestedAt: new Date('2026-11-12T07:00:00Z'),
      },
    ]);
    expect(text(page)).toContain('En attente d&#x27;accord');
    expect(text(page)).toContain('Marc Roussel');
    expect(text(page)).toContain('marc@example.test');
    expect(page).toContain('name="userId" value="u1"');
    expect(page).toMatch(/<button type="submit"[^>]*>(<[^>]+>)*Accepter/);
  });
});

describe('goalLeft', () => {
  it('compte les jours jusqu’au dimanche 13 décembre au soir, heure de Paris', () => {
    expect(goalLeft(3, new Date('2026-12-05T21:00:00Z'))).toBe('Encore 8 jours');
    expect(goalLeft(3, new Date('2026-12-12T21:00:00Z'))).toBe('Encore 1 jour');
    expect(goalLeft(3, new Date('2026-12-13T10:00:00Z'))).toBe('Dernier jour');
    expect(goalLeft(3, new Date('2026-12-14T08:00:00Z'))).toBe('Échéance passée');
    expect(goalLeft(10, new Date('2026-12-05T21:00:00Z'))).toBe('Objectif atteint');
  });
});

describe('timeFigure', () => {
  it('lit le temps en secondes, minutes ou heures', () => {
    expect(timeFigure(42)).toEqual({ value: 42, dec: 1, unit: ' s' });
    expect(timeFigure(420)).toEqual({ value: 7, dec: 0, unit: ' min' });
    expect(timeFigure(5400)).toEqual({ value: 1.5, dec: 1, unit: ' h' });
  });
});
