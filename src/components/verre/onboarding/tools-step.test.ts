import { NextIntlClientProvider } from 'next-intl';
import { createElement, type ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import en from '../../../../messages/en.json';
import fr from '../../../../messages/fr.json';
import { type ArrivalNav, useArrival, useArrivalNav } from './arrival';
import { toolStates } from './tools-model';
import { ToolsStep, type ToolsStepProps } from './tools-step';

// Le composant client importe les actions de Connexions et de l'onboarding, donc Better Auth : seul le dessin de
// l'étape se teste ici. Le panneau d'un outil est remplacé par un repère : l'outil qu'il montre, et s'il est ouvert.
vi.mock('@/components/verre/connexions/tool-dialog', async () => {
  const { createElement } = await import('react');
  return {
    ToolDialog: ({ entry, open }: { entry: { id: string } | null; open: boolean }) =>
      createElement('div', { 'data-dialog': entry?.id ?? '', 'data-open': String(open) }),
  };
});
vi.mock('@/app/(onboarding)/welcome/actions', () => ({ chooseToolsAction: vi.fn() }));
const push = vi.fn();
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: vi.fn(), push }) }));
// Le cadre de l'arrivée : l'étape lui passe le bas de la colonne (`useArrivalNav`) et l'aperçu (`set`).
vi.mock('./arrival', () => ({ useArrival: vi.fn(), useArrivalNav: vi.fn() }));
const set = vi.fn();
const nav = () => vi.mocked(useArrivalNav).mock.lastCall?.[0] as ArrivalNav;

const COMMAND = 'curl -fsSL https://leon.example/install | sh';
const INSTRUCTIONS = `Install Leon: ${COMMAND}`;
const CARD = 'Your coding tools';

// Proposé : branchable en un clic. Linear et Slack ne le sont pas sur ce serveur.
const item = (id: string, family: string, ready: boolean) =>
  ({
    id,
    label: id,
    family,
    available: true,
    triedForReal: ready,
    oauthReady: ready,
    privateRaw: id === 'gmail',
  }) as never;
const CATALOG = [
  item('github', 'dev', true),
  item('gmail', 'mails', true),
  item('linear', 'projet', false),
  item('slack', 'mails', false),
];
const mine = (provider: string) =>
  ({
    provider,
    status: 'active',
    createdBy: { id: 'u1', name: 'Ana' },
    isCreator: true,
    creatorLeft: false,
  }) as never;

const step = (over: Partial<ToolsStepProps> & { recommended?: string[]; conns?: never[] } = {}) => {
  const { recommended = [], conns = [], ...props } = over;
  return createElement(ToolsStep, {
    states: toolStates(CATALOG, conns, recommended as never),
    viewerId: 'u1',
    now: new Date('2026-11-03T10:00:00Z'),
    canConnect: true,
    consentUrl: null,
    nextHref: '/welcome/teammates',
    steps: ['about', 'tools', 'teammates'],
    notice: null,
    connecting: false,
    chosen: null,
    codeCommand: null,
    codeInstructions: null,
    ...props,
  });
};

// React 19 remonte les <link rel="preload"> des images en tête du document : ils ne disent rien de l'ordre de l'écran.
const render = (element: ReactElement, locale: 'en' | 'fr' = 'en') =>
  renderToStaticMarkup(
    createElement(NextIntlClientProvider, {
      locale,
      messages: locale === 'en' ? en : fr,
      // biome-ignore lint/correctness/noChildrenProp: createElement(Fournisseur, props, enfant) ne type pas ses enfants
      children: element,
    }),
  ).replaceAll(/<link rel="preload"[^>]*>/g, '');

// La tuile d'un outil dans la grille du choix : un bouton qui dit s'il est coché.
const tile = (html: string, id: string) =>
  html.match(
    new RegExp(
      `<button[^>]*aria-pressed="(true|false)"[^>]*>(?:(?!</button>).)*?/logos/${id}\\.svg`,
    ),
  )?.[0] ?? null;

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(useArrival).mockReturnValue({ set } as never);
});

describe('ToolsStep : le choix', () => {
  it('ne propose que les outils prêts, les conseillés déjà cochés', () => {
    const html = render(step({ recommended: ['gmail', 'linear'] }));

    expect(tile(html, 'gmail')).toContain('aria-pressed="true"');
    expect(tile(html, 'github')).toContain('aria-pressed="false"');
    expect(html).not.toContain('/logos/linear.svg');
    expect(html).not.toContain('/logos/slack.svg');
  });

  it('avec des outils à brancher, « Continuer » (vers la file) plutôt que « Passer »', () => {
    render(step({ recommended: ['github', 'gmail'] }));

    expect(nav()).toMatchObject({ label: 'Continue', canNext: true, pending: false });
    expect(nav().back).toBeUndefined();
  });

  it('reprend le choix gardé plutôt que les conseils', () => {
    const html = render(step({ recommended: ['gmail'], chosen: ['github'] }));

    expect(tile(html, 'github')).toContain('aria-pressed="true"');
    expect(tile(html, 'gmail')).toContain('aria-pressed="false"');
  });

  it('un outil déjà branché est coché d’office ; rien à brancher : « Passer » mène à la suite', () => {
    const html = render(step({ conns: [mine('github')], chosen: [] }));

    expect(tile(html, 'github')).toContain('aria-disabled="true"');
    expect(nav().label).toBe('Skip');
    nav().next();
    expect(push).toHaveBeenCalledWith('/welcome/teammates');
  });
});

describe('ToolsStep : la file « Branchez-les un par un »', () => {
  it('une ligne par outil, la pastille d’encre sur le premier à brancher, le panneau fermé', () => {
    const html = render(step({ connecting: true, chosen: ['github', 'gmail'] }));

    expect(html).toContain('Connected: 0 of 2');
    expect(html).toMatch(/aria-label="Connect github" class="[^"]*bg-ink/);
    expect(html).not.toMatch(/aria-label="Connect gmail" class="[^"]*bg-ink/);
    expect(html).toContain('data-open="false"');
    expect(nav()).toMatchObject({ label: 'Later', back: '/welcome/tools' });
  });

  it('un outil branché est coché et la progression avance ; le suivant prend l’encre', () => {
    const html = render(
      step({ connecting: true, chosen: ['github', 'gmail'], conns: [mine('github')] }),
    );

    expect(html).toContain('Connected: 1 of 2');
    expect(html).toMatch(/aria-label="Connect gmail" class="[^"]*bg-ink/);
    expect(html).not.toContain('aria-label="Connect github"');
  });

  it('au retour d’un échec, le panneau de l’outil concerné est ouvert', () => {
    const notice = { tone: 'error', text: 'Connexion à Gmail annulée.', tool: 'gmail' } as const;
    const html = render(
      step({
        connecting: true,
        chosen: ['github', 'gmail'],
        notice: { ...notice, adminConsent: false },
      }),
    );

    expect(html).toContain('data-dialog="gmail" data-open="true"');
  });

  it('tout branché : le bravo et « Continuer »', () => {
    const html = render(
      step({ connecting: true, chosen: ['gmail'], conns: [mine('github'), mine('gmail')] }),
    );

    expect(html).toContain('Everything is connected');
    expect(nav().label).toBe('Continue');
    nav().next();
    expect(push).toHaveBeenCalledWith('/welcome/teammates');
  });

  it('sans rien dans la file (choix perdu), on revient au choix', () => {
    const html = render(step({ connecting: true, chosen: [] }));

    expect(html).not.toContain('Connected: 0');
    expect(tile(html, 'gmail')).not.toBeNull();
  });

  it('se lit en français', () => {
    const html = render(step({ connecting: true, chosen: ['gmail'] }), 'fr');

    expect(html).toContain('Branchés : 0 sur 1');
    expect(nav().label).toBe('Plus tard');
  });
});

describe('ToolsStep : Vos outils de code', () => {
  const withCode = (codeCommand: string | null, connecting = true) =>
    step({
      connecting,
      chosen: ['gmail'],
      codeCommand,
      codeInstructions: codeCommand && INSTRUCTIONS,
    });

  it('vient après la file', () => {
    const html = render(withCode(COMMAND));

    expect(html).toContain(COMMAND);
    expect(html.indexOf(CARD)).toBeGreaterThan(html.indexOf('/logos/gmail.svg'));
  });

  it('ne s’affiche pas sans commande : l’adresse du serveur est refusée, rien de faux à copier', () => {
    expect(render(withCode(null))).not.toContain(CARD);
  });

  it('ne s’affiche pas pendant le choix, que la maquette garde à la grille seule', () => {
    expect(render(withCode(COMMAND, false))).not.toContain(CARD);
  });

  it('se lit en français', () => {
    expect(render(withCode(COMMAND), 'fr')).toContain('Vos outils de code');
  });
});
