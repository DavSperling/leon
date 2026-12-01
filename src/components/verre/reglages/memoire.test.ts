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
const text = (html: string) => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
// La ligne de l'historique de la version n d'un fil ou d'une leçon, reconnue à son panneau.
const versionRow = (html: string, id: string, n: number) =>
  text(html.split('<li').find((part) => part.includes(`id="version-${id}-${n}"`)) ?? '');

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
  it('montre les leçons : texte, dépôt, date, et le compte des caractères du champ', () => {
    const html = render();
    expect(text(html)).toContain('Lancer pnpm test:db avant de pousser.');
    expect(text(html)).toContain('All my repositories');
    expect(text(html)).toContain('0 / 300');
    expect(html).toContain('dateTime="2026-11-10T09:00:00.000Z"');
  });

  it('chaque champ a son libellé relié, et le choix du dépôt part de « tous mes dépôts »', () => {
    const html = render();
    expect(html).toMatch(/<label for="([^"]+)"[^>]*>New lesson<\/label>/);
    expect(html).toMatch(/<label for="([^"]+)"[^>]*>Repository<\/label>/);
    expect(html).toContain('maxLength="300"');
  });

  it('montre les fils, absorbés compris, avec leur historique à ouvrir', () => {
    const html = render();
    expect(text(html)).toContain('Refonte du rappel');
    expect(text(html)).toContain('Ancien fil');
    expect(text(html)).toContain('Merged into another thread');
    expect(text(html)).toContain('acme/app');
    expect(html).toContain('aria-expanded="false"');
  });

  it('sans connexion récente : « Reconnectez-vous » et le lien de retour, ni champ d’écriture, ni « Corriger »', () => {
    const html = render({ recent: false });
    expect(text(html)).toContain('Sign in again to write');
    expect(html).toContain('href="/sign-in?retour=memoire"');
    expect(html).not.toContain('New lesson');
    expect(text(html)).not.toContain('Edit');
    // retirer reste possible (D37)
    expect(text(html)).toContain('Remove');
  });

  it('avec une connexion récente, pas de message de reconnexion, « Corriger » et « Retirer » sont là', () => {
    const html = render();
    expect(html).not.toContain('retour=memoire');
    expect(text(html)).toContain('Edit');
    expect(text(html)).toContain('Remove');
  });

  it('relie « Corriger », « Retirer » et « Historique » au texte de leur leçon, ou au titre de leur fil', () => {
    const html = render();
    expect(html).toContain(`id="texte-${LESSON.id}"`);
    expect(html.split(`aria-describedby="texte-${LESSON.id}"`).length - 1).toBe(3);
    expect(html).toContain(`id="titre-${THREAD.id}"`);
    expect(html).toContain(`aria-describedby="titre-${THREAD.id}"`);
  });

  it('« Remettre cette version » sur une version ancienne, jamais sur la dernière', () => {
    const html = render();
    expect(versionRow(html, THREAD.id, 1)).toContain('Put this version back');
    expect(versionRow(html, THREAD.id, 2)).toContain('(latest)');
    expect(versionRow(html, THREAD.id, 2)).not.toContain('Put this version back');
    expect(versionRow(html, LESSON.id, 1)).toContain('Put this version back');
    expect(versionRow(html, LESSON.id, 2)).not.toContain('Put this version back');
  });

  it('la dernière version d’un fil illisible : « Remettre » sur toutes les versions montrées, aucune n’est « dernière »', () => {
    const html = render({
      data: {
        threads: [{ ...THREAD, n: 3 }],
        lessons: [],
        notes: [],
        repos: [],
        notesOpen: true,
        proposals: [],
        dreamOn: true,
      },
    });
    expect(versionRow(html, THREAD.id, 1)).toContain('Put this version back');
    expect(versionRow(html, THREAD.id, 2)).toContain('Put this version back');
    expect(versionRow(html, THREAD.id, 2)).not.toContain('(latest)');
  });

  it('sans connexion récente, aucun « Remettre cette version », même pour un fil d’une seule version lisible', () => {
    const html = render({
      recent: false,
      data: {
        threads: [{ ...THREAD, n: 3, versions: [version(1)] }],
        lessons: [LESSON],
        notes: [],
        notesOpen: true,
        proposals: [],
        dreamOn: true,
        repos: [],
      },
    });
    expect(text(html)).not.toContain('Put this version back');
    // « Reconnectez-vous » : une fois pour les leçons, une fois pour le fil, qui a une version à remettre.
    expect(html.split('href="/sign-in?retour=memoire"').length - 1).toBe(2);
    // Celui des fils ne parle que de remettre une version, pas de retirer une leçon.
    expect(text(html)).toContain('Sign in again to put back a version.');
    expect(text(html).split('You can still remove a lesson.').length - 1).toBe(1);
  });

  it('sans leçon, fil ni note : trois états vides', () => {
    const html = render({
      data: {
        threads: [],
        lessons: [],
        notes: [],
        repos: [],
        notesOpen: true,
        proposals: [],
        dreamOn: true,
      },
    });
    expect(text(html)).toContain('No lesson yet.');
    expect(text(html)).toContain('No work thread yet.');
    expect(text(html)).toContain('No agent note yet.');
  });

  it('montre les notes de l’agent après les fils : début du texte, outil, dépôt s’il y en a un, date', () => {
    const html = render();
    const notes = text(html.slice(html.indexOf('Agent notes')));
    expect(html.indexOf('Work threads')).toBeLessThan(html.indexOf('Agent notes'));
    expect(notes).toContain('Le cache tombe le lundi matin.');
    expect(notes).toContain('Claude Code');
    expect(notes).toContain('acme/app');
    expect(notes).toContain('Written');
    expect(notes).toContain('Relire le plan.');
    expect(notes).toContain('claude-ai');
    expect(html).toContain('dateTime="2026-11-10T09:00:00.000Z"');
    // une note sans dépôt n'en montre pas : le seul « acme/app » de la partie est celui de la première
    expect(notes.split('acme/app').length - 1).toBe(1);
  });

  it('relie « Historique » au début du texte de sa note, et « Remettre » : jamais sur la dernière version', () => {
    const html = render();
    expect(html).toContain(`id="note-${NOTE.id}"`);
    expect(html).toContain(`aria-describedby="note-${NOTE.id}"`);
    expect(versionRow(html, NOTE.id, 1)).toContain('Put this version back');
    expect(versionRow(html, NOTE.id, 1)).toContain('An agent');
    expect(versionRow(html, NOTE.id, 2)).toContain('(latest)');
    expect(versionRow(html, NOTE.id, 2)).not.toContain('Put this version back');
    expect(versionRow(html, WEB_NOTE.id, 1)).not.toContain('Put this version back');
  });

  it('sans connexion récente : aucun « Remettre » pour une note, et un avis qui ne parle que de remettre une version', () => {
    const html = render({
      recent: false,
      data: {
        threads: [],
        lessons: [],
        notes: [NOTE],
        repos: [],
        notesOpen: true,
        proposals: [],
        dreamOn: true,
      },
    });
    expect(text(html)).not.toContain('Put this version back');
    const notes = text(html.slice(html.indexOf('Agent notes')));
    expect(notes).toContain('Sign in again to put back a version.');
    expect(notes).not.toContain('remove a lesson');
    expect(html).toContain('href="/sign-in?retour=memoire"');
  });

  it('sans connexion récente, une note sans version à remettre ne demande pas de reconnexion', () => {
    const html = render({
      recent: false,
      data: {
        threads: [],
        lessons: [],
        notes: [WEB_NOTE],
        repos: [],
        notesOpen: true,
        proposals: [],
        dreamOn: true,
      },
    });
    const notes = text(html.slice(html.indexOf('Agent notes')));
    expect(notes).not.toContain('Sign in again');
  });

  it('une lecture en échec : une erreur annoncée, ni liste ni champ', () => {
    const html = render({ data: null });
    expect(html).toContain('role="alert"');
    expect(text(html)).toContain('Couldn’t load your memory');
    expect(html).not.toContain('<textarea');
  });

  it('se dessine en français avec les mêmes clés', () => {
    const html = render({}, 'fr');
    expect(text(html)).toContain('Leçons');
    expect(text(html)).toContain('Fils de travail');
    expect(text(html)).toContain('Tous mes dépôts');
    expect(text(html)).toContain('Notes de l’agent');
    expect(text(html)).toContain('Écrite le');
  });
});

// T65 (C16) : l'interrupteur du réglage `noter` du compte, en tête des notes ; il suit `notesOpen`.
describe('l’interrupteur des notes', () => {
  const switchTag = (html: string) =>
    /<button[^>]*role="switch"[^>]*aria-describedby="notes-remember"[^>]*>/.exec(html)?.[0] ?? '';

  it.each([
    ['en', en],
    ['fr', fr],
  ] as const)('ouvert : coché, avec son libellé et son texte (%s)', (locale, messages) => {
    const html = render({}, locale);

    expect(switchTag(html)).toContain('aria-checked="true"');
    const notes = text(html.slice(html.indexOf(messages.memory.notesTitle)));
    expect(notes).toContain(messages.memory.notesToggle);
    expect(notes).toContain(messages.memory.notesToggleHint);
  });

  it('coupé : décoché', () => {
    const html = render({
      data: {
        threads: [],
        lessons: [],
        notes: [],
        repos: [],
        notesOpen: false,
        proposals: [],
        dreamOn: true,
      },
    });

    expect(switchTag(html)).toContain('aria-checked="false"');
  });
});

// T61 : les suggestions du rêve, en tête de la section, et son interrupteur.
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

  it('montre l’action en clair, le dépôt, la fréquence, le texte modifiable avec son compteur', () => {
    const html = render({ data: data([ADD, REMOVE, CLOSE]) });
    const all = text(html);

    expect(all).toContain('Add a lesson');
    expect(all).toContain('Remove a lesson');
    expect(all).toContain('Close a thread');
    expect(all).toContain('acme/app');
    expect(all).toContain('4 sessions out of 9');
    // un texte à modifier pour l'ajout, avec son étiquette et son compteur ; une simple phrase pour les autres
    expect(html).toMatch(/<label for="([^"]+)"[^>]*>Lesson to add<\/label>/);
    expect(html).toContain('maxLength="300"');
    expect(all).toContain('Lesson to add 40 / 300 `pnpm test` failed in 4 of 9 sessions: …');
    expect(all).toContain('No session on this thread for 14 days: close it?');
    expect(html.split('Lesson to add').length - 1).toBe(1);
  });

  it('chaque bouton dit sur quoi il agit : il est relié à l’en-tête de sa suggestion', () => {
    const html = render({ data: data([ADD, CLOSE]) });
    const mine = buttons(html).filter((button) => button.attrs.includes(`proposition-${CLOSE.id}`));

    expect(mine.map((button) => button.label)).toEqual([
      'Close the thread',
      'Reject',
      'Show evidence',
    ]);
    expect(html).toContain(`id="proposition-${CLOSE.id}"`);
    expect(buttons(html).map((button) => button.label)).toContain('Add the lesson');
    expect(buttons(html).filter((button) => button.label === 'Show evidence')).toHaveLength(2);
  });

  it('les preuves : outil, date, branche, clé réduite, et « External session » pour une session externe', () => {
    const html = render({ data: data([ADD]) });
    const proofs = text(html.slice(html.indexOf('aria-label="Evidence"')));

    expect(proofs).toContain('Claude Code');
    expect(proofs).toContain('Codex');
    expect(proofs).toContain('Branch amos/essai');
    expect(proofs).toContain('pnpm test');
    expect(html).toContain('dateTime="2026-11-10T09:00:00.000Z"');
    expect(proofs.split('External session').length - 1).toBe(1);
  });

  it('une note : « Written by the agent » et ses 200 premiers caractères ; le texte est vide, Ajouter est inactif', () => {
    const html = render({ data: data([FROM_NOTES]) });

    expect(text(html)).toContain('Written by the agent');
    expect(text(html)).toContain('Le cache tombe le lundi matin.');
    expect(text(html)).not.toContain('External session');
    const add = buttons(html).find((button) => button.label === 'Add the lesson');
    expect(add?.attrs).toContain('disabled=""');
  });

  it('un texte fini rend « Ajouter » actif, sans ligne d’aide', () => {
    const html = render({ data: data([DONE]) });

    expect(buttons(html).find((button) => button.label === 'Add the lesson')?.attrs).not.toContain(
      'disabled=""',
    );
    expect(html).not.toContain(`proposition-texte-${DONE.id}-note`);
    expect(text(html)).not.toContain(en.memory.proposalUnfinished);
  });

  it.each([
    ['en', en],
    ['fr', fr],
  ] as const)(
    'un texte qui finit par « … » : « Ajouter » est coupé et une ligne d’aide le dit (%s)',
    (locale, messages) => {
      const html = render({ data: data([ADD]) }, locale);
      const add = buttons(html).find((button) => button.attrs.includes(`proposition-${ADD.id}`));

      expect(add?.attrs).toContain('disabled=""');
      // reliée au bouton, avec l'id du titre déjà cité
      expect(add?.attrs).toContain(
        `aria-describedby="proposition-${ADD.id} proposition-texte-${ADD.id}-note"`,
      );
      expect(html).toMatch(new RegExp(`<p[^>]*id="proposition-texte-${ADD.id}-note"`));
      expect(text(html)).toContain(messages.memory.proposalUnfinished);
    },
  );

  it('des espaces après « … » : toujours coupé ; retirer, clore et un texte vide ne changent pas', () => {
    const spaced = render({ data: data([{ ...ADD, texte: 'Avant de pousser : …  ' }]) });
    expect(buttons(spaced).find((button) => button.label === 'Add the lesson')?.attrs).toContain(
      'disabled=""',
    );
    expect(text(spaced)).toContain(en.memory.proposalUnfinished);

    const html = render({
      data: data([
        { ...REMOVE, texte: 'Still useful: …' },
        { ...CLOSE, texte: 'Close it: …' },
        FROM_NOTES,
      ]),
    });
    const labels = (label: string) => buttons(html).filter((button) => button.label === label);
    expect(labels('Remove the lesson')[0]?.attrs).not.toContain('disabled=""');
    expect(labels('Close the thread')[0]?.attrs).not.toContain('disabled=""');
    // une note : le texte est vide, « Ajouter » est coupé, mais la ligne d'aide n'a pas lieu d'être
    expect(labels('Add the lesson')[0]?.attrs).toContain('disabled=""');
    expect(html).not.toMatch(/id="proposition-texte-[^"]*-note"/);
    expect(text(html)).not.toContain(en.memory.proposalUnfinished);
  });

  it('sans suggestion : un état vide qui dit pourquoi', () => {
    const html = render({ data: data([]) });

    expect(text(html)).toContain('No suggestion yet.');
    expect(text(html)).toContain('about two weeks');
  });

  it('rêve coupé et sans suggestion : l’état vide nomme l’interrupteur', () => {
    const html = render({ data: data([], { dreamOn: false }) });

    expect(text(html)).toContain('The nightly search is off.');
    expect(text(html)).not.toContain('about two weeks');
  });

  it('sans connexion récente : plus d’« Ajouter la leçon », un avis ; rejeter, retirer et clore restent', () => {
    const html = render({ recent: false, data: data([ADD, REMOVE, CLOSE]) });
    const labels = buttons(html).map((button) => button.label);

    expect(labels).not.toContain('Add the lesson');
    expect(labels).toContain('Remove the lesson');
    expect(labels).toContain('Close the thread');
    expect(labels.filter((label) => label === 'Reject')).toHaveLength(3);
    expect(text(html)).toContain('Sign in again to add a lesson from a suggestion.');
    expect(html).toContain('href="/sign-in?retour=memoire"');
  });

  it('sans connexion récente et sans ajout à décider, pas d’avis de reconnexion', () => {
    const html = render({ recent: false, data: data([REMOVE]) });

    expect(text(html)).not.toContain('Sign in again to add a lesson from a suggestion.');
  });

  it('un fil clos porte la mention « Closed » dans la liste des fils', () => {
    const html = render({ data: data([], { threads: [{ ...THREAD, clos: true }] }) });

    expect(text(html)).toContain('Closed');
  });

  it.each([
    ['en', en],
    ['fr', fr],
  ] as const)(
    'l’interrupteur du rêve, allumé ou coupé, avec sa phrase (%s)',
    (locale, messages) => {
      const on = render({ data: data([]) }, locale);
      const off = render({ data: data([], { dreamOn: false }) }, locale);

      expect(dreamSwitch(on)).toContain('aria-checked="true"');
      expect(dreamSwitch(off)).toContain('aria-checked="false"');
      expect(text(on)).toContain(messages.memory.dreamToggle);
      expect(text(on)).toContain(messages.memory.dreamToggleHint);
    },
  );

  it('se dessine en français avec les mêmes clés', () => {
    const html = render({ data: data([ADD, FROM_NOTES]) }, 'fr');

    expect(text(html)).toContain('Suggestions de la nuit');
    expect(text(html)).toContain('Ajouter une leçon');
    expect(text(html)).toContain('4 sessions sur 9');
    expect(text(html)).toContain('Session externe');
    expect(text(html)).toContain('Écrit par l’agent');
    expect(text(html)).toContain('Rejeter');
    expect(text(html)).toContain('Leçon à ajouter');
  });
});
