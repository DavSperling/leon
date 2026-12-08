import { isValidElement, type ReactElement, type ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Greeting, HomeAsk } from '@/components/verre/recherche/home';
import { ReplyDrafts } from '@/components/verre/recherche/reply-drafts';
import { WeekCalendar } from '@/components/verre/recherche/week-calendar';
import { readWeek } from '@/server/agenda/agenda';
import { readBriefMarks } from '@/server/agenda/briefs';
import { logError } from '@/server/log';
import {
  type HomeBrouillon,
  type HomeDemande,
  type HomeRelance,
  type HomeSansReponse,
  readHomeBrouillons,
  readHomeSansReponse,
} from '@/server/portrait/screen';
import HomePage from './page';

// L'Accueil lit beaucoup de choses ; seule la ligne de l'agent « Brouillons de réponse » se teste ici : à sa place sous
// le bonjour, avec ce que l'Accueil a lu et le prénom du bonjour, et jamais au prix du reste. Les actions importent
// Better Auth : l'Accueil n'est jamais dessiné, seulement bâti. Ce que la ligne reçoit se décide dans readHomeBrouillons
// (screen.db.test.ts) ; qu'elle ne se montre pas sans rien qui attend, dans recherche/reply-drafts.test.ts.
vi.mock('@/app/(app)/actions', () => ({}));
vi.mock('@/app/(app)/discussions/actions', () => ({}));
vi.mock('@/app/(app)/settings/actions', () => ({}));
vi.mock('@/server/auth/session', () => ({
  requireUserContext: vi.fn(async () => ({ userId: 'u1', tenantId: 't1', principals: ['u1'] })),
}));
vi.mock('@/server/auth/onboarding', () => ({ readOnboardingMember: vi.fn(async () => null) }));
vi.mock('@/server/auth/viewer', () => ({
  getViewerProfile: vi.fn(async () => ({ userName: 'Julie Martin' })),
}));
vi.mock('@/server/briefing/about', () => ({ ABOUT_MAX_CHARS: 500 }));
vi.mock('@/server/briefing/about-suggestion', () => ({
  readAboutSuggestion: vi.fn(async () => null),
}));
vi.mock('@/server/briefing/briefings', () => ({ refreshShownBriefing: vi.fn() }));
vi.mock('@/server/briefing/queue', () => ({ enqueueAgendaRefresh: vi.fn() }));
vi.mock('@/server/discussion/citation-sources', () => ({ homeBriefings: vi.fn(async () => []) }));
vi.mock('@/server/agenda/agenda', () => ({
  agendaIsStale: vi.fn(() => false),
  readWeek: vi.fn(async () => null),
}));
vi.mock('@/server/agenda/briefs', () => ({ readBriefMarks: vi.fn(async () => ({})) }));
vi.mock('@/components/discussion/ask-suggestions', () => ({ askSuggestions: vi.fn() }));
vi.mock('@/components/search/run-search', () => ({ runSearch: vi.fn() }));
vi.mock('@/server/env', () => ({ env: {} }));
vi.mock('@/server/llm/get-llm', () => ({ getLlm: vi.fn(() => null) }));
vi.mock('@/server/log', () => ({ logError: vi.fn() }));
vi.mock('@/server/documents/documents', () => ({ listDocuments: vi.fn(async () => []) }));
vi.mock('@/server/connectors/connections', () => ({ listConnections: vi.fn(async () => []) }));
vi.mock('@/server/portrait/fiche', () => ({ readFiche: vi.fn(async () => []) }));
vi.mock('@/server/portrait/screen', () => ({
  readHomeBrouillons: vi.fn(),
  readHomeSansReponse: vi.fn(async () => []),
}));

const DEMANDE: HomeDemande = {
  id: '00000001-1111-4111-8111-111111111111',
  from: 'Léa Roy',
  receivedAt: new Date('2026-11-10T09:00:00Z'),
  questions: ['Acceptez-vous le rendez-vous de mardi ?'],
  choix: [['Oui', 'Non, proposer jeudi']],
  repondue: false,
  relance: false,
  source: { title: 'Devis 2027', url: null, kind: 'gmail' },
};
const RELANCE: HomeRelance = {
  relance: true,
  from: 'Inès Garnier',
  others: 0,
  receivedAt: new Date('2026-11-11T09:00:00Z'),
  mail: { sourceId: '00000003-1111-4111-8111-111111111111', message: 'message:18c2f0a' },
  source: { title: 'Partenariat', url: null, kind: 'gmail' },
};
const PRET: HomeBrouillon = {
  id: '00000002-1111-4111-8111-111111111111',
  from: 'Léa Roy',
  receivedAt: new Date('2026-11-09T09:00:00Z'),
  texte: 'Bonjour Léa,\n\nC’est entendu.',
  depose: true,
  others: 0,
  relance: false,
  source: { title: 'Contrat', url: null, kind: 'gmail' },
};

// Les éléments de l'Accueil, dans l'ordre où il les rend (fragments compris), et ceux que sa grille reçoit à placer :
// le titre (`title`), ce qui va dessous (`head`), puis ses widgets (`widgets`), dans leur ordre par défaut.
function flat(node: ReactNode): ReactElement<Record<string, unknown>>[] {
  if (Array.isArray(node)) return node.flatMap(flat);
  if (!isValidElement<Record<string, unknown>>(node)) return [];
  const { children, title, head, widgets } = node.props;
  return [
    node,
    ...flat(children as ReactNode),
    ...flat(title as ReactNode),
    ...flat(head as ReactNode),
    ...flat(Object.values((widgets ?? {}) as Record<string, ReactNode>)),
  ];
}
// `/` sans recherche : la page rend l'Accueil, un composant asynchrone, bâti ici à la main.
async function home() {
  const page = (await HomePage({ searchParams: Promise.resolve({}) })) as ReactElement<object>;
  const Home = page.type as (props: object) => Promise<ReactNode>;
  const elements = flat(await Home(page.props));
  return { elements, types: elements.map((element) => element.type) };
}

beforeEach(() => vi.mocked(logError).mockClear());

describe('l’Accueil : la ligne de l’agent « Brouillons de réponse »', () => {
  // Ce que la ligne reçoit de l'Accueil.
  const received = (elements: ReactElement<Record<string, unknown>>[]) => {
    const props = elements.find((element) => element.type === ReplyDrafts)?.props;
    return props && { demandes: props.demandes, prets: props.prets, max: props.max };
  };

  it('le widget « Vos mails » suit le bonjour et le champ, avec ce que l’Accueil a lu et la borne d’une réponse', async () => {
    vi.mocked(readHomeBrouillons).mockResolvedValue({ demandes: [DEMANDE], prets: [] });

    const { elements, types } = await home();

    expect(types.indexOf(Greeting)).toBeGreaterThanOrEqual(0);
    expect(types.indexOf(HomeAsk)).toBeGreaterThan(types.indexOf(Greeting));
    expect(types.indexOf(ReplyDrafts)).toBeGreaterThan(types.indexOf(HomeAsk));
    expect(elements.find((element) => element.type === Greeting)?.props.name).toBe('Julie');
    expect(received(elements)).toEqual({
      demandes: [DEMANDE],
      prets: [],
      max: 1000,
    });
    expect(readHomeBrouillons).toHaveBeenCalledWith({
      userId: 'u1',
      tenantId: 't1',
      principals: ['u1'],
    });
  });

  it('les demandes où Leon écrit, sa relance à décider et les brouillons prêts lui arrivent tous, tels que lus', async () => {
    const repondue = { ...DEMANDE, repondue: true };
    vi.mocked(readHomeBrouillons).mockResolvedValue({
      demandes: [RELANCE, repondue],
      prets: [PRET],
    });

    const { elements } = await home();

    expect(received(elements)).toEqual({
      demandes: [RELANCE, repondue],
      prets: [PRET],
      max: 1000,
    });
  });

  it('sans rien qui attend, elle reste montée, sans rien à montrer : son panneau ouvert ne disparaît pas avec le dernier mail', async () => {
    vi.mocked(readHomeBrouillons).mockResolvedValue({ demandes: [], prets: [] });

    const { elements, types } = await home();

    expect(received(elements)).toMatchObject({ demandes: [], prets: [] });
    expect(types).toContain(HomeAsk);
  });

  it('ses mails jugés sans réponse à donner lui arrivent à part, tels que lus ; leur lecture en panne n’emporte pas la pile', async () => {
    const merci: HomeSansReponse = {
      id: '00000901-1111-4111-8111-111111111111',
      from: 'Sophie Garnier',
      receivedAt: new Date('2026-11-21T09:00:00Z'),
      relance: false,
      source: { title: 'Merci pour la visite', url: null, kind: 'gmail' },
    };
    vi.mocked(readHomeBrouillons).mockResolvedValue({ demandes: [DEMANDE], prets: [] });
    vi.mocked(readHomeSansReponse).mockResolvedValueOnce([merci]);
    const sansReponse = (elements: ReactElement<Record<string, unknown>>[]) =>
      elements.find((element) => element.type === ReplyDrafts)?.props.sansReponse;

    expect(sansReponse((await home()).elements)).toEqual([merci]);
    expect(readHomeSansReponse).toHaveBeenCalledWith({
      userId: 'u1',
      tenantId: 't1',
      principals: ['u1'],
    });

    vi.mocked(readHomeSansReponse).mockRejectedValueOnce(new Error('base injoignable'));
    const { elements } = await home();
    expect(sansReponse(elements)).toEqual([]);
    expect(received(elements)).toMatchObject({ demandes: [DEMANDE] });
    expect(vi.mocked(logError).mock.calls.map((call) => call[0])).toEqual(['accueil.sans-reponse']);
  });

  it('la lecture échoue : l’Accueil tient, la ligne n’a rien à montrer, et la panne est notée', async () => {
    vi.mocked(readHomeBrouillons).mockRejectedValue(new Error('base injoignable'));

    const { elements, types } = await home();

    expect(received(elements)).toMatchObject({ demandes: [], prets: [] });
    expect(types).toContain(Greeting);
    expect(types).toContain(HomeAsk);
    expect(vi.mocked(logError).mock.calls.map((call) => call[0])).toEqual(['accueil.brouillons']);
  });
});

describe('l’Accueil : la marque du brief de chaque rendez-vous de la semaine', () => {
  const rdv = {
    titre: 'Visite du chantier',
    debut: '2026-12-10T14:30',
    fin: null,
    avec: null,
    sourceId: 's1',
    outil: 'outlook',
    lien: null,
  };
  const briefs = (elements: ReactElement<Record<string, unknown>>[]) =>
    elements.find((element) => element.type === WeekCalendar)?.props.briefs;

  beforeEach(() => {
    vi.mocked(readHomeBrouillons).mockResolvedValue({ demandes: [], prets: [] });
    vi.mocked(readWeek).mockResolvedValue({
      days: ['2026-12-10'],
      rendezVous: [rdv],
      preparedAt: null,
    });
  });

  it('le calendrier reçoit l’état du brief de ses rendez-vous, lu par leur clé', async () => {
    const mark = { discussionId: '00000004-1111-4111-8111-111111111111', etat: 'pret' as const };
    vi.mocked(readBriefMarks).mockResolvedValueOnce({ 's1|2026-12-10T14:30': mark });

    expect(briefs((await home()).elements)).toEqual({ 's1|2026-12-10T14:30': mark });
    expect(readBriefMarks).toHaveBeenCalledWith(expect.objectContaining({ userId: 'u1' }), [
      's1|2026-12-10T14:30',
    ]);
  });

  it('leur lecture en panne : le calendrier sans marque, et la panne est notée', async () => {
    vi.mocked(readBriefMarks).mockRejectedValueOnce(new Error('base injoignable'));

    expect(briefs((await home()).elements)).toEqual({});
    expect(vi.mocked(logError).mock.calls.map((call) => call[0])).toEqual(['accueil.briefs']);
  });
});
