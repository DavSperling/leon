import { NextIntlClientProvider } from 'next-intl';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import type { AgentId } from '@/server/portrait/agents';
import type { AgentState } from '@/server/portrait/propositions';
import type { AgentsScreen } from '@/server/portrait/screen';
import en from '../../../../messages/en.json';
import fr from '../../../../messages/fr.json';
import { Agents } from '.';
import { AgentPreview } from './sheet';

// L'action importe Better Auth : seul le dessin de l'écran se teste ici, pas le panneau (ouvert par un clic).
vi.mock('@/app/(app)/settings/actions', () => ({ answerAgentAction: vi.fn() }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: vi.fn() }) }));

const state = (agent: AgentId, over: Partial<AgentState> = {}): AgentState => ({
  agent,
  oui: null,
  enService: false,
  missing: null,
  ...over,
});

// Un agent dans chaque état : demandé avant sa sortie, actif, à qui il manque sa boîte, prêt à activer, sans réponse.
const DATA: AgentsScreen = {
  etat: 'faite',
  agents: [
    state('suite-reunion', { oui: true }),
    state('brouillon-reponse', { enService: true, oui: true }),
    // en service et allumé par défaut, mais sans boîte branchée
    state('brief-rendez-vous', { enService: true, oui: true, missing: 'boite' }),
    state('relance', { enService: true }),
    state('point-du-jour'),
  ],
};

const render = (data: AgentsScreen | null = DATA, locale: 'en' | 'fr' = 'fr') =>
  renderToStaticMarkup(
    createElement(NextIntlClientProvider, {
      locale,
      messages: locale === 'en' ? en : fr,
      // biome-ignore lint/correctness/noChildrenProp: createElement(Fournisseur, props, enfant) ne type pas ses enfants
      children: createElement(Agents, { data }),
    }),
  );
const card = (html: string, agent: AgentId) =>
  html.match(new RegExp(`<li[^>]*data-agent="${agent}"[\\s\\S]*?</li>`))?.[0] ?? '';

describe('Agents', () => {
  it('met les agents en service en tête, puis les autres, dans l’ordre du catalogue, et finit par « Vos propres agents »', () => {
    const html = render();
    const order = [...html.matchAll(/data-agent="([^"]+)"/g)].map((match) => match[1]);

    expect(order).toEqual([
      'brouillon-reponse',
      'brief-rendez-vous',
      'relance',
      'suite-reunion',
      'point-du-jour',
    ]);
    expect(html).toContain('Vos propres agents');
    expect(render(DATA, 'en')).toContain('They work for you, from what Leon knows.');
  });

  it('donne à chacun son geste : l’interrupteur, « Bientôt » et « Le recevoir dès sa sortie », ou ce qui manque', () => {
    const html = render();

    expect(card(html, 'brouillon-reponse')).toMatch(/role="switch"[^>]*aria-checked="true"/);
    expect(card(html, 'relance')).toMatch(/role="switch"[^>]*aria-checked="false"/);
    expect(card(html, 'relance')).toContain('Après cinq jours sans réponse');
    expect(card(html, 'point-du-jour')).toContain('Bientôt');
    expect(card(html, 'point-du-jour')).toContain('Le recevoir dès sa sortie');
    expect(card(html, 'suite-reunion')).toMatch(/aria-pressed="true"[^>]*>Demandé/);
    // Sa boîte manque : le bouton mène à Connexions, sans interrupteur.
    expect(card(html, 'brief-rendez-vous')).toContain('href="/connections"');
    expect(card(html, 'brief-rendez-vous')).not.toContain('role="switch"');
  });

  it('montre ce que fait chaque agent par sa feuille : surligneur, heure entière, espaces du français', () => {
    const sheet = (agent: AgentId, card = true) =>
      renderToStaticMarkup(
        createElement(NextIntlClientProvider, {
          locale: 'fr',
          messages: fr,
          // biome-ignore lint/correctness/noChildrenProp: createElement(Fournisseur, props, enfant) ne type pas ses enfants
          children: createElement(AgentPreview, { agent, card }),
        }),
      );

    expect(sheet('brouillon-reponse')).toMatch(/>je vous confirme jeudi à 10\sh<\/span>/);
    expect(sheet('brouillon-reponse')).toContain('Envoyer');
    // Dans le panneau : l'exemple est dit fictif, sans le pied.
    expect(sheet('brouillon-reponse', false)).toContain('exemple fictif');
    expect(sheet('brouillon-reponse', false)).not.toContain('Envoyer');
    expect(sheet('point-du-jour')).toContain('9\u00a0h\u00a000');
    expect(sheet('brief-rendez-vous')).toContain('Le dossier\u202f: devis');
  });

  it('sans boîte mail, mène à Connexions ; sans lecture, le dit', () => {
    const html = render({ ...DATA, etat: 'sans-boite' });

    expect(html).toContain('Vos agents partent de votre boîte mail.');
    expect(html).toContain('href="/connections"');
    expect(render(null)).toContain('Les agents n’ont pas pu se lire. Rechargez la page.');
    expect(render(null)).not.toContain('data-agent');
  });
});
