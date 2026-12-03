import { NextIntlClientProvider } from 'next-intl';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import type { MemoryLesson, MemoryNote, MemoryThread } from '@/server/memory/memory-section';
import type { Proposal } from '@/server/memory/proposals';
import en from '../../../../messages/en.json';
import fr from '../../../../messages/fr.json';
import { ALL_REPOS, MemorySection, outcomeOf, projectOf } from './memoire';

// Les actions importent Better Auth : seul le dessin de la section se teste ici, et les décisions pures qu'elle prend.
vi.mock('@/app/(app)/settings/actions', () => ({
  acceptProposalAction: vi.fn(),
  rejectProposalAction: vi.fn(),
  setDreamOnAction: vi.fn(),
  writeLessonAction: vi.fn(),
  correctLessonAction: vi.fn(),
  retireLessonAction: vi.fn(),
  restoreMemoryVersionAction: vi.fn(),
  readMemoryVersionAction: vi.fn(),
  setNotesOpenAction: vi.fn(),
}));
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: vi.fn() }) }));

const DAY = new Date('2026-11-10T09:00:00Z');
const version = (n: number, over: Partial<MemoryThread['versions'][number]> = {}) => ({
  n,
  creeLe: DAY,
  ecritPar: 'modele' as const,
  motif: 'rangement' as const,
  ...over,
});
const THREAD: MemoryThread = {
  id: '11111111-1111-4111-8111-111111111111',
  titre: 'Refonte du rappel',
  projet: 'github.com/acme/app',
  absorbe: false,
  clos: false,
  n: 2,
  versions: [version(1), version(2, { ecritPar: 'humain', motif: 'restauration' })],
};
const MERGED: MemoryThread = {
  ...THREAD,
  id: '22222222-2222-4222-8222-222222222222',
  titre: 'Ancien fil',
  absorbe: true,
  n: 0,
  versions: [],
};
const LESSON: MemoryLesson = {
  id: '33333333-3333-4333-8333-333333333333',
  projet: null,
  texte: 'Lancer pnpm test:db avant de pousser.',
  n: 2,
  accepteeLe: DAY,
  versions: [version(1, { ecritPar: 'humain', motif: 'acceptation' }), version(2)],
};

const NOTE: MemoryNote = {
  id: '44444444-4444-4444-8444-444444444444',
  titre: 'Le cache tombe le lundi matin.',
  outil: 'Claude Code',
  projet: 'github.com/acme/app',
  creeLe: DAY,
  n: 2,
  versions: [
    version(1, { ecritPar: 'agent', motif: 'note' }),
    version(2, { ecritPar: 'agent', motif: 'note' }),
  ],
};
const WEB_NOTE: MemoryNote = {
  ...NOTE,
  id: '55555555-5555-4555-8555-555555555555',
  titre: 'Relire le plan.',
  outil: 'claude-ai',
  projet: null,
  n: 1,
  versions: [version(1, { ecritPar: 'agent', motif: 'note' })],
};

type Props = Parameters<typeof MemorySection>[0];
const render = (props: Partial<Props> = {}, locale: 'en' | 'fr' = 'en') =>
  renderToStaticMarkup(
    createElement(NextIntlClientProvider, {
      locale,
      messages: locale === 'en' ? en : fr,
      // biome-ignore lint/correctness/noChildrenProp: createElement(Fournisseur, props, enfant) ne type pas ses enfants
      children: createElement(MemorySection, {
        recent: true,
        max: 300,
        data: {
          threads: [THREAD, MERGED],
          lessons: [LESSON],
          notes: [NOTE, WEB_NOTE],
          repos: ['github.com/acme/app'],
          notesOpen: true,
          proposals: [],
          dreamOn: true,
        },
        ...props,
      }),
    }),
  );
const base = () => ({
  threads: [THREAD, MERGED],
  lessons: [LESSON],
  notes: [NOTE, WEB_NOTE],
  repos: ['github.com/acme/app'],
  notesOpen: true,
  proposals: [] as Proposal[],
  dreamOn: true,
});
const text = (html: string) => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
describe('outcomeOf : ce que la section fait d’une réponse des actions', () => {
  it('un succès ne rend aucune erreur', () => {
    expect(outcomeOf({ ok: true })).toEqual({ kind: 'ok' });
  });

  it('« reconnexion » demande la reconnexion, sans erreur ni rechargement', () => {
    expect(outcomeOf({ error: 'reconnexion' })).toEqual({ kind: 'reconnect' });
  });

  it('« modifiée entre-temps » est une erreur claire, et la liste se recharge', () => {
    expect(outcomeOf({ error: 'modifiee' })).toEqual({
      kind: 'error',
      message: 'errorModified',
      reload: true,
    });
  });

  it('introuvable recharge aussi ; invalide et le reste ne rechargent pas', () => {
    expect(outcomeOf({ error: 'introuvable' })).toEqual({
      kind: 'error',
      message: 'errorNotFound',
      reload: true,
    });
    expect(outcomeOf({ error: 'invalide' })).toEqual({
      kind: 'error',
      message: 'errorInvalid',
      reload: false,
    });
    expect(outcomeOf({ error: 'autre' })).toEqual({
      kind: 'error',
      message: 'errorFailed',
      reload: false,
    });
  });
});

describe('projectOf : le dépôt choisi pour une leçon', () => {
  it('« tous mes dépôts » est null, un dépôt est lui-même', () => {
    expect(projectOf(ALL_REPOS)).toBeNull();
    expect(projectOf('github.com/acme/app')).toBe('github.com/acme/app');
  });
});

describe('MemorySection', () => {
  it('montre les leçons de « tous mes dépôts », avec le choix du dépôt', () => {
    const html = render();
    expect(text(html)).toContain('Lancer pnpm test:db avant de pousser.');
    expect(html).toContain('role="group" aria-label="Repository"');
    expect(html).toMatch(/aria-pressed="true"[^>]*>.*?All my repositories/s);
    expect(text(html)).toContain('All my repositories');
    expect(text(html)).toContain('New lesson');
  });

  it('relie « Edit », « Remove » et « History » au texte de leur leçon', () => {
    const html = render();
    const id = `texte-${LESSON.id}`;
    expect(html).toContain(`id="${id}"`);
    for (const label of ['Edit', 'Remove', 'History'])
      expect(html).toMatch(new RegExp(`<button[^>]*aria-describedby="${id}"[^>]*>${label}<`));
  });

  it('montre les fils, absorbés compris, avec leur dépôt et leur historique à ouvrir', () => {
    const html = render();
    expect(text(html)).toContain('Refonte du rappel');
    expect(text(html)).toContain('Ancien fil');
    expect(text(html)).toContain('Merged into another thread');
    expect(text(html)).toContain('acme/app');
    expect(html).toMatch(
      new RegExp(`<button[^>]*aria-expanded="false"[^>]*aria-describedby="titre-${THREAD.id}"`),
    );
  });

  it('sans connexion récente : le lien de reconnexion, ni « New lesson » ni « Edit », « Remove » reste', () => {
    const html = render({ recent: false });
    expect(html).toContain('href="/sign-in?retour=memoire"');
    expect(text(html)).toContain('Sign in again to write, edit or put back a version.');
    expect(text(html)).not.toContain('New lesson');
    expect(html).not.toMatch(/>Edit</);
    expect(html).toMatch(/>Remove</);
  });

  it('avec une connexion récente, pas de message de reconnexion', () => {
    expect(render()).not.toContain('/sign-in?retour=memoire');
  });

  it('montre les notes de l’agent : texte, outil, date, et leur interrupteur', () => {
    const html = render();
    expect(text(html)).toContain('Le cache tombe le lundi matin.');
    expect(text(html)).toContain('Claude Code');
    expect(text(html)).toContain('Agent notes');
    expect(html).toMatch(
      /<button[^>]*role="switch"[^>]*aria-checked="true"[^>]*aria-describedby="notes-remember"/,
    );
    expect(render({ data: { ...base(), notesOpen: false } })).toMatch(
      /<button[^>]*role="switch"[^>]*aria-checked="false"[^>]*aria-describedby="notes-remember"/,
    );
  });

  it('sans leçon, fil, note ni suggestion : quatre états vides', () => {
    const html = render({
      data: { ...base(), threads: [], lessons: [], notes: [], proposals: [] },
    });
    for (const empty of [
      'No lessons for this repository',
      'No threads yet',
      'No notes yet',
      'Nothing to review',
    ])
      expect(text(html)).toContain(empty);
  });

  it('une lecture en échec : une erreur annoncée, ni liste ni champ', () => {
    const html = render({ data: null });
    expect(html).toContain('role="alert"');
    expect(html).not.toContain('<li');
    expect(html).not.toContain('<input');
  });

  it('se dessine en français avec les mêmes clés', () => {
    const html = text(render({}, 'fr'));
    expect(html).toContain('Leçons');
    expect(html).toContain('Tous mes dépôts');
    expect(html).toContain('Fils de travail');
    expect(html).toContain('Notes de l’agent');
    expect(html).toContain('Suggestions de la nuit');
  });
});

describe('les suggestions du rêve', () => {
  const PROJET = 'github.com/acme/app';
  const session = (id: string, over: Partial<Proposal['preuves'][number]> = {}) => ({
    id,
    outil: 'claude_code',
    date: DAY,
    branche: 'amos/essai',
    externe: false,
    extrait: null,
    ...over,
  });
  const ADD: Proposal = {
    id: '66666666-6666-4666-8666-666666666666',
    regle: 'echec_repete',
    action: 'ajouter',
    projet: PROJET,
    texte: '`pnpm test` failed in 4 of 9 sessions: …',
    cle: 'pnpm test',
    sessionsTouchees: 4,
    sessionsPeriode: 9,
    creeLe: DAY,
    preuves: [
      session('a1111111-1111-4111-8111-111111111111'),
      session('a2222222-2222-4222-8222-222222222222', { externe: true, outil: 'codex' }),
    ],
  };
  // Le texte d'ADD finit par « … » (le remède est à écrire) ; celui-ci est fini.
  const DONE: Proposal = {
    ...ADD,
    texte: '`pnpm test` failed in 4 of 9 sessions: run it outside the sandbox.',
  };
  const REMOVE: Proposal = {
    ...ADD,
    id: '77777777-7777-4777-8777-777777777777',
    regle: 'lecon_sans_preuve',
    action: 'retirer',
    projet: null,
    texte: 'All the evidence for this lesson is old: still useful?',
    cle: null,
    sessionsTouchees: null,
    sessionsPeriode: null,
    preuves: [session('a3333333-3333-4333-8333-333333333333')],
  };
  const CLOSE: Proposal = {
    ...REMOVE,
    id: '88888888-8888-4888-8888-888888888888',
    regle: 'fil_dormant',
    action: 'clore',
    texte: 'No session on this thread for 14 days: close it?',
  };
  const FROM_NOTES: Proposal = {
    ...ADD,
    id: '99999999-9999-4999-8999-999999999999',
    regle: 'notes_recurrentes',
    texte: '',
    cle: null,
    sessionsTouchees: null,
    sessionsPeriode: null,
    preuves: [
      session('a4444444-4444-4444-8444-444444444444', {
        outil: 'mcp_remember',
        branche: null,
        extrait: 'Le cache tombe le lundi matin.',
      }),
    ],
  };
  const data = (proposals: Proposal[], over: Partial<Props['data'] & object> = {}) => ({
    threads: [],
    lessons: [],
    notes: [],
    repos: [],
    notesOpen: true,
    dreamOn: true,
    proposals,
    ...over,
  });
  // Les boutons de la page : leur nom et leurs attributs.
  const buttons = (html: string) =>
    [...html.matchAll(/<button\b([^>]*)>(.*?)<\/button>/gs)].map((match) => ({
      attrs: match[1] ?? '',
      label: text(match[2] ?? '').trim(),
    }));
  const dreamSwitch = (html: string) =>
    /<button[^>]*role="switch"[^>]*aria-describedby="dream-hint"[^>]*>/.exec(html)?.[0] ?? '';

  const html = (proposals: Proposal[], over: Partial<Props> = {}, locale: 'en' | 'fr' = 'en') =>
    render({ data: data(proposals), ...over }, locale);

  it('montre l’action, le dépôt et la fréquence ; les preuves restent fermées', () => {
    const page = html([DONE]);
    expect(text(page)).toContain('Add a lesson · app · 4 sessions out of 9');
    expect(page).toMatch(/<button[^>]*aria-expanded="false"[^>]*>Evidence/);
    expect(page).not.toContain('External session');
  });

  it('chaque bouton est relié à l’en-tête de sa suggestion', () => {
    const page = html([REMOVE]);
    const head = `proposition-${REMOVE.id}`;
    for (const label of ['Reject', 'Accept'])
      expect(buttons(page).find((b) => b.label === label)?.attrs).toContain(
        `aria-describedby="${head}"`,
      );
  });

  it('un ajout inachevé (« … ») s’ouvre en champ, « Accept » coupé et une ligne d’aide', () => {
    const page = html([ADD]);
    expect(page).toContain('<textarea');
    expect(text(page)).toContain('Finish the lesson before adding it');
    expect(buttons(page).find((b) => b.label === 'Accept')?.attrs).toContain('disabled=""');
    expect(text(html([ADD], {}, 'fr'))).toContain('Accepter');
  });

  it('un ajout fini se lit tel quel, « Accept » actif ; une note vide coupe « Accept »', () => {
    const done = html([DONE]);
    expect(done).not.toContain('<textarea');
    expect(buttons(done).find((b) => b.label === 'Accept')?.attrs).not.toContain('disabled=""');
    const notes = html([FROM_NOTES]);
    expect(notes).toContain('<textarea');
    expect(buttons(notes).find((b) => b.label === 'Accept')?.attrs).toContain('disabled=""');
  });

  it('sans connexion récente : plus d’« Accept » pour un ajout, un avis ; rejeter, retirer et clore restent', () => {
    const page = html([DONE, REMOVE, CLOSE], { recent: false });
    expect(text(page)).toContain('Sign in again to add a lesson from a suggestion.');
    expect(buttons(page).filter((b) => b.label === 'Accept')).toHaveLength(2);
    expect(buttons(page).filter((b) => b.label === 'Reject')).toHaveLength(3);
    expect(text(html([REMOVE], { recent: false }))).not.toContain('Sign in again to add a lesson');
  });

  it('l’interrupteur du rêve suit le réglage ; coupé et sans suggestion, l’état vide le dit', () => {
    expect(dreamSwitch(html([]))).toContain('aria-checked="true"');
    const off = render({ data: data([], { dreamOn: false }) });
    expect(dreamSwitch(off)).toContain('aria-checked="false"');
    expect(text(off)).toContain('The nightly search is off.');
  });

  it('un fil clos porte la mention « Closed »', () => {
    const page = render({ data: data([], { threads: [{ ...THREAD, clos: true }] }) });
    expect(text(page)).toContain('Closed');
  });
});
