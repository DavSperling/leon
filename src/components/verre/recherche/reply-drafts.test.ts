import { NextIntlClientProvider } from 'next-intl';
import { createElement, type ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { type Flow, OTHER, startFlow } from '@/lib/draft-questions';
import { type Done, panelMails, quietMails } from '@/lib/reply-drafts';
import type {
  HomeBrouillon,
  HomeDemande,
  HomePreference,
  HomeRelance,
  HomeSansReponse,
} from '@/server/portrait/screen';
import en from '../../../../messages/en.json';
import fr from '../../../../messages/fr.json';
import { MailView, Questions, ReplyDrafts, UndoSend } from './reply-drafts';

// Le widget « Vos mails » de l'Accueil, rendu côté serveur (pas de DOM ici, donc pas de clic) : sa liste, chaque mail
// tel que son panneau le montre, et les questions de Leon dans un état donné. Le panneau lui-même se monte dans un
// portail, que ce rendu ne dessine pas : son contenu se teste par MailView. Passer d'un état à l'autre, et d'un mail à
// l'autre, se teste sans écran (lib/draft-questions.test.ts, lib/reply-drafts.test.ts). Les actions importent Better
// Auth : elles ne sont pas appelées au rendu. Données inventées.
vi.mock('@/app/(app)/settings/actions', () => ({
  answerPreferenceAction: vi.fn(),
  answerQuestionsAction: vi.fn(),
  answerRelanceAction: vi.fn(),
  discardBrouillonAction: vi.fn(),
  prepareReplyAction: vi.fn(),
  sendBrouillonAction: vi.fn(),
  trashMailAction: vi.fn(),
}));
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: vi.fn() }) }));

const id = (n: number) => `${String(n).padStart(8, '0')}-1111-4111-8111-111111111111`;
const DEVIS: HomeDemande = {
  id: id(1),
  from: 'Léa Roy',
  receivedAt: new Date('2026-11-10T09:00:00Z'),
  questions: ['Acceptez-vous le rendez-vous de mardi ?', 'Quel prix lui annoncer ?'],
  choix: [
    ['Oui', 'Non, proposer jeudi'],
    ['1 200 €', '1 500 €', 'Le tarif habituel'],
  ],
  repondue: false,
  relance: false,
  source: { title: 'Devis 2027', url: 'https://mail.google.test/2', kind: 'gmail' },
};
const CONTRAT: HomeDemande = {
  id: id(2),
  from: null,
  receivedAt: new Date('2026-11-09T09:00:00Z'),
  questions: ['Can you sign before Friday?'],
  choix: [['Yes', 'No']],
  repondue: false,
  relance: false,
  source: { title: null, url: null, kind: 'outlook' },
};
// Une préférence d'écriture que Leon a tirée de sa retouche.
const RETOUCHE: HomePreference = {
  id: id(801),
  from: 'Léa Roy',
  receivedAt: new Date('2026-11-13T09:00:00Z'),
  preference: 'Vous terminez vos mails par « Belle journée », jamais par <b>.',
  source: { title: 'Devis 2027', url: 'https://mail.google.test/8', kind: 'gmail' },
};
// Ses réponses envoyées : Leon écrit.
const REPONDUE: HomeDemande = {
  ...DEVIS,
  id: id(3),
  receivedAt: new Date('2026-11-11T09:00:00Z'),
  repondue: true,
};
const PRET: HomeBrouillon = {
  id: id(701),
  from: 'Léa Roy',
  receivedAt: new Date('2026-11-20T08:30:00Z'),
  texte: 'Bonjour Léa,\n\nVoici le devis [à compléter : le montant] <b>.\n\nBien à vous',
  depose: false,
  others: 0,
  relance: false,
  source: { title: 'Devis 2027', url: 'https://mail.google.test/fil/1', kind: 'gmail' },
};
// Complet : déposé aussi dans ses brouillons Gmail.
const DEPOSE: HomeBrouillon = {
  id: id(703),
  from: 'marc@client.test',
  receivedAt: new Date('2026-11-18T08:30:00Z'),
  texte: 'Bonjour Marc,\n\nC’est entendu.',
  depose: true,
  others: 0,
  relance: false,
  source: { title: 'Contrat', url: 'https://mail.google.test/fil/3', kind: 'gmail' },
};
// Son mail à Léa resté sans réponse, envoyé le 14 : la question de relance. À plusieurs, avec deux autres.
const SANS_REPONSE: HomeRelance = {
  relance: true,
  from: 'Léa Roy',
  others: 0,
  receivedAt: new Date('2026-11-14T09:00:00Z'),
  mail: { sourceId: id(9), message: 'message:5d1e' },
  source: { title: 'Devis 2027', url: 'https://mail.google.test/9', kind: 'gmail' },
};
const A_PLUSIEURS: HomeRelance = {
  ...SANS_REPONSE,
  others: 2,
  mail: { ...SANS_REPONSE.mail, sourceId: id(10) },
};
// La relance prête, écrite après son oui.
const RELANCE_PRETE: HomeBrouillon = {
  ...PRET,
  id: id(704),
  receivedAt: SANS_REPONSE.receivedAt,
  texte: 'Bonjour Léa,\n\nAvez-vous pu regarder le devis ?\n\nBien à vous',
  relance: true,
};

// Un mail en hébreu mêlé de français, comme l'accueil le reçoit : le début de son texte, ses questions dans sa langue.
const HEBREU: HomeDemande = {
  id: id(4),
  from: 'יעל כהן',
  receivedAt: new Date('2026-11-12T09:00:00Z'),
  questions: ['האם המחיר כולל את החשמל?'],
  choix: [['כן', 'לא']],
  repondue: false,
  relance: false,
  source: {
    title: 'הצעת מחיר – devis bureau',
    url: 'https://mail.google.test/4',
    kind: 'gmail',
    mailText: 'שלום דוד,\n\nקיבלת את ההצעה?\n\nMerci de confirmer.',
    extrait: 'שלום דוד, קיבלת את ההצעה? Merci de confirmer.',
  },
};
const HEBREU_PRET: HomeBrouillon = {
  ...PRET,
  id: id(705),
  from: HEBREU.from,
  texte: 'שלום יעל,\n\nכן, המחיר כולל הכול.\n\nBien à vous',
  source: HEBREU.source,
};

// Des mails que Leon a jugés sans réponse à donner : un remerciement, un mail en hébreu, un fil Outlook sans texte lu.
const MERCI: HomeSansReponse = {
  id: id(901),
  from: 'Sophie Garnier',
  receivedAt: new Date('2026-11-21T09:00:00Z'),
  relance: false,
  source: {
    title: 'Merci pour la visite',
    url: 'https://mail.google.test/21',
    kind: 'gmail',
    mailText: 'Bonjour Julie,\n\nMerci pour la visite.',
    extrait: 'Bonjour Julie, Merci pour la visite.',
  },
};
const TODA: HomeSansReponse = {
  ...MERCI,
  id: id(902),
  from: 'אבי מזרחי',
  receivedAt: new Date('2026-11-20T09:00:00Z'),
  source: { ...HEBREU.source, title: 'תודה על הפגישה' },
};
const INFO: HomeSansReponse = {
  ...MERCI,
  id: id(903),
  from: null,
  receivedAt: new Date('2026-11-19T09:00:00Z'),
  source: { title: null, url: null, kind: 'outlook' },
};

const within = (children: ReactNode, locale: 'en' | 'fr') =>
  renderToStaticMarkup(
    createElement(NextIntlClientProvider, {
      locale,
      messages: locale === 'en' ? en : fr,
      children,
    }),
  );
const render = (
  demandes: Array<HomeDemande | HomePreference | HomeRelance>,
  prets: HomeBrouillon[] = [],
  locale: 'en' | 'fr' = 'fr',
  sansReponse: HomeSansReponse[] = [],
) => within(createElement(ReplyDrafts, { demandes, prets, sansReponse, max: 1000 }), locale);
const GESTURES = {
  max: 1000,
  onAnswers: () => {},
  onRelance: () => {},
  onPreference: () => {},
  onDiscard: () => {},
  onRefresh: () => {},
  onPrepare: () => {},
};
// Un mail du panneau, tel qu'il s'y montre (sans le préchargement du logo de son outil, que React pose devant).
const mailView = (
  one: HomeDemande | HomePreference | HomeRelance | HomeBrouillon,
  locale: 'en' | 'fr' = 'fr',
  over: {
    done?: Done;
    failed?: boolean;
    send?: boolean;
    trash?: boolean;
    known?: string[];
    // « Envoyer » cliqué : le panneau montre « Appuyez ici pour annuler » à la place des boutons.
    undo?: boolean;
  } = {},
) => {
  const [mail] = panelMails(
    'texte' in one ? [] : [one],
    'texte' in one ? [one] : [],
    over.done ?? {},
  );
  if (!mail) throw new Error('aucun mail');
  return within(
    createElement(MailView, {
      ...GESTURES,
      mail,
      place: 'place',
      failed: over.failed,
      onSendDraft: over.send ? () => {} : undefined,
      onTrash: over.trash ? () => {} : undefined,
      known: over.known,
      confirm: over.undo
        ? createElement(UndoSend, { onUndo: () => {}, onSend: () => {} })
        : undefined,
    }),
    locale,
  ).replace(/^(<link [^>]*>)+/, '');
};
// Un mail jugé sans réponse à donner, tel que son panneau le montre.
const quietView = (one: HomeSansReponse, locale: 'en' | 'fr' = 'fr', trash = true) => {
  const [mail] = quietMails([one], {});
  if (!mail) throw new Error('aucun mail');
  return within(
    createElement(MailView, {
      ...GESTURES,
      mail,
      place: 'place',
      onTrash: trash ? () => {} : undefined,
    }),
    locale,
  ).replace(/^(<link [^>]*>)+/, '');
};
// Les questions d'une demande, dans l'état `flow`.
const PANEL = 'panneau';
const questions = (flow: Flow, demande = DEVIS, locale: 'en' | 'fr' = 'fr') =>
  within(
    createElement(Questions, {
      id: PANEL,
      words: 'mots',
      demande,
      flow,
      dispatch: () => {},
      max: 1000,
      onSend: () => {},
      onDiscard: () => {},
    }),
    locale,
  );
// Le texte de l'écran, espaces fines et insécables ramenées à une espace.
const text = (html: string) =>
  html
    .replace(/<[^>]+>/g, ' ')
    .replace(/&#x27;/g, "'")
    .replace(/[\s  ]+/g, ' ')
    .trim();
const count = (html: string, needle: string) => html.split(needle).length - 1;
// Les libellés des boutons, dans l'ordre (ce qu'ils disent, sans leurs icônes).
const buttons = (html: string) =>
  [...html.matchAll(/<button [^>]*>(.*?)<\/button>/g)].map((match) => text(match[1] ?? ''));
// Les choix d'une question, dans l'ordre : enfoncés ou non.
const pressed = (html: string) =>
  [...html.matchAll(/<button [^>]*aria-pressed="(true|false)"[^>]*min-h-11/g)].map(
    (match) => match[1] === 'true',
  );
// Les pastilles des lignes de la liste, dans l'ordre.
const pills = (html: string) =>
  [...html.matchAll(/<li [^>]*>.*?<span class="shrink-0 rounded-full[^"]*">([^<]+)<\/span>/g)].map(
    (match) => match[1],
  );

describe('ReplyDrafts : le widget « Vos mails » de l’Accueil', () => {
  it('rien ne l’attend : une phrase, sans bouton', () => {
    const html = render([]);

    expect(text(html)).toBe('Rien ne vous attend pour l’instant.');
    expect(count(html, '<button')).toBe(0);
  });

  it('une ligne par mail, dans l’ordre du panneau, chacune avec sa pastille ; chacune ouvre le panneau, « Tout traiter » aussi', () => {
    const html = render([DEVIS, CONTRAT, SANS_REPONSE, REPONDUE, RETOUCHE], [PRET]);

    expect(pills(html)).toEqual([
      'Relance à décider',
      'Préférence à valider',
      'Une question pour vous',
      'Une question pour vous',
      'Brouillon prêt',
      'En cours d’écriture',
    ]);
    expect(count(html, '<li ')).toBe(6);
    expect(count(html, 'aria-haspopup="dialog"')).toBe(7);
    expect(buttons(html)).toContain('Tout traiter');
    // Pas de compteur ni de date sur la ligne : le détail est dans le panneau.
    expect(text(html)).not.toMatch(/\d+ (mails?|brouillons?)/);
  });

  it('ses boîtes : « Toutes les boîtes » choisie, puis chaque outil présent, une fois', () => {
    const html = render([DEVIS, CONTRAT, REPONDUE], [PRET]);
    const boxes = [
      ...html.matchAll(/<button type="button" aria-pressed="(true|false)"[^>]*>(.*?)<\/button>/g),
    ].map((match) => [text(match[2] ?? ''), match[1]]);

    expect(boxes).toEqual([
      ['Toutes les boîtes', 'true'],
      ['Gmail', 'false'],
      ['Outlook', 'false'],
    ]);
  });

  it('le nom est isolé de ce qui l’entoure, et l’objet prend son sens d’après ses lettres', () => {
    const html = render([HEBREU]);

    expect(html).toContain('<bdi');
    expect(html).toContain(`>${HEBREU.from}</bdi>`);
    expect(html).toMatch(/<span dir="auto"[^>]*>הצעת מחיר – devis bureau<\/span>/);
  });

  it('en anglais, les mêmes mots', () => {
    const html = render([DEVIS], [PRET], 'en');

    for (const one of ['All inboxes', 'Go through them all', 'A question for you', 'Draft ready'])
      expect(text(html), one).toContain(one);
    expect(text(render([], [], 'en'))).toBe('Nothing is waiting for you right now.');
  });
});

describe('ReplyDrafts : ses mails que Leon a jugés sans réponse à donner', () => {
  it('sous la liste, une phrase les compte, et « Les voir » ouvre leur panneau ; la liste ne les montre pas', () => {
    const html = render([DEVIS], [], 'fr', [MERCI, TODA]);

    expect(text(html)).toContain('2 mails n’attendent pas votre réponse Les voir');
    expect(html).not.toContain('Merci pour la visite');
    expect(buttons(html)).toContain('2 mails n’attendent pas votre réponse Les voir');
  });

  it('au singulier ; sans aucun, rien ; quand rien d’autre ne l’attend, la phrase reste', () => {
    expect(text(render([DEVIS], [], 'fr', [MERCI]))).toContain(
      'Un mail n’attend pas votre réponse Le voir',
    );
    expect(text(render([DEVIS]))).not.toContain('votre réponse');
    expect(text(render([], [], 'fr', [MERCI]))).toContain('Un mail n’attend pas votre réponse');
  });

  it('en anglais, les mêmes mots', () => {
    expect(text(render([DEVIS], [], 'en', [MERCI]))).toContain(
      'One email needs no reply from you See it',
    );
  });
});

describe('MailView : un mail du panneau', () => {
  it('sa pastille prend le focus à l’ouverture et rappelle sa place, le correspondant et le fil', () => {
    const html = mailView(DEVIS);

    expect(html).toMatch(
      new RegExp(
        `<span id="${'demande-' + DEVIS.id}" tabindex="-1" data-autofocus="" aria-describedby="place"`,
      ),
    );
    expect(text(html)).toMatch(/^Une question pour vous · Léa Roy · Devis 2027/);
  });

  it('en échec, il le dit', () => {
    expect(text(mailView(DEVIS, 'fr', { failed: true }))).toContain(
      'Une erreur est survenue. Réessayez.',
    );
    expect(text(mailView(DEVIS))).not.toContain('Une erreur est survenue');
  });

  it('des questions : la première tout de suite, sa place, ses choix, « Autre… », puis « Suivant » et « Écarter »', () => {
    const html = mailView(DEVIS);

    expect(text(html)).toContain(
      'Question 1 sur 2 Acceptez-vous le rendez-vous de mardi ? Oui Non, proposer jeudi Autre…',
    );
    expect(pressed(html)).toEqual([false, false, false]);
    expect(buttons(html).slice(-2)).toEqual(['Suivant', 'Écarter']);
    // Le fil s'ouvre dans son outil, dans un nouvel onglet.
    expect(html).toMatch(/<a href="https:\/\/mail.google.test\/2" target="_blank"/);
  });

  it('un brouillon prêt : son texte, modifiable sur place, « Copier » et « Écarter » ; sans dépôt, pas d’« Envoyer »', () => {
    const html = mailView(PRET);

    expect(text(html)).toContain('Votre brouillon · modifiable Bonjour Léa,');
    expect(html).toMatch(/role="textbox" aria-multiline="true" aria-labelledby="[^"]+-brouillon"/);
    expect(html).toContain('contentEditable="plaintext-only"');
    expect(html).toContain('Voici le devis [à compléter : le montant] &lt;b&gt;.');
    expect(buttons(html)).toEqual(['Copier', 'Écarter']);
  });

  it('« Ce que Leon sait déjà » : avant ses questions, pas sur un brouillon prêt, rien sans rien à dire', () => {
    const known = ['Signer « Bien à vous ».'];

    expect(text(mailView(DEVIS, 'fr', { known }))).toContain(
      'Ce que Leon sait déjà Signer « Bien à vous ».',
    );
    expect(text(mailView(PRET, 'fr', { known }))).not.toContain('Ce que Leon sait déjà');
    expect(text(mailView(DEVIS))).not.toContain('Ce que Leon sait déjà');
  });

  it('un brouillon déposé dans Gmail s’envoie ou s’ouvre dans Gmail', () => {
    const html = mailView(DEPOSE, 'fr', { send: true });

    expect(text(html)).toContain('Votre brouillon · modifiable');
    expect(buttons(html)).toEqual(['Envoyer', 'Copier', 'Écarter']);
    expect(count(text(html), 'Ouvrir dans Gmail')).toBe(2);
  });

  it('« Envoyer » cliqué : « Appuyez ici pour annuler » à sa place, avec son délai ; le texte est figé, rien à cocher', () => {
    const html = mailView(DEPOSE, 'fr', { send: true, undo: true });

    expect(buttons(html)).toEqual(['Appuyez ici pour annuler Le mail part dans 3 secondes.']);
    expect(html).toContain('contentEditable="false"');
    expect(html).toContain('aria-readonly="true"');
    expect(html).not.toContain('type="checkbox"');
    // la barre du temps qui reste se voit, mais ne se lit pas : son délai est dit en mots
    expect(html).toMatch(/<span aria-hidden="true"[^>]*origin-left/);
    expect(buttons(mailView(DEPOSE, 'en', { send: true, undo: true }))).toEqual([
      'Press here to cancel The email will be sent in 3 seconds.',
    ]);
  });

  it('une réponse que Leon écrit : la phrase qui le dit, une fois, « Actualiser » et « Écarter » ; plus de question', () => {
    const html = mailView(REPONDUE);

    expect(count(text(html), 'J’écris votre réponse.')).toBe(1);
    expect(buttons(html)).toEqual(['Actualiser', 'Écarter']);
    expect(text(html)).not.toContain('Question');
  });

  it('un mail reçu se supprime d’ici : « Supprimer le mail » ; jamais son propre mail ni une préférence', () => {
    expect(buttons(mailView(DEVIS, 'fr', { trash: true }))).toContain('Supprimer le mail');
    expect(buttons(mailView(PRET, 'fr', { trash: true }))).toContain('Supprimer le mail');
    expect(buttons(mailView(SANS_REPONSE, 'fr', { trash: true }))).not.toContain(
      'Supprimer le mail',
    );
    expect(buttons(mailView(RETOUCHE, 'fr', { trash: true }))).not.toContain('Supprimer le mail');
  });

  it('une préférence d’écriture : Leon dit la retouche remarquée, la préférence telle quelle, « Oui, en tenir compte » et « Non »', () => {
    const html = mailView(RETOUCHE);

    expect(text(html)).toContain(
      'J’ai remarqué une retouche sur ma réponse à Léa Roy. Dois-je en tenir compte pour vos prochains brouillons ?',
    );
    expect(html).toContain('Vous terminez vos mails par « Belle journée », jamais par &lt;b&gt;.');
    expect(buttons(html)).toEqual(['Oui, en tenir compte', 'Non']);
  });

  it('sans nom de correspondant ni titre de fil, des mots à la place ; en anglais', () => {
    const html = mailView(CONTRAT, 'en');

    expect(text(html)).toMatch(/^A question for you · Your correspondent · Untitled/);
    expect(text(html)).toContain('Question 1 of 1 Can you sign before Friday? Yes No Other…');
    expect(buttons(html).slice(-2)).toEqual(['Next', 'Dismiss']);
  });
});

describe('MailView : ce qui vient d’un mail se lit dans son sens, l’hébreu de droite à gauche', () => {
  it('le mail lu se déplie par « Voir le mail » ; la question et ses choix prennent leur sens d’après leurs lettres', () => {
    const html = mailView(HEBREU);

    expect(text(html)).toContain('Voir le mail');
    expect(html).toMatch(/<p [^>]*dir="auto"[^>]*>האם המחיר כולל את החשמל\?<\/p>/);
    expect(html).toMatch(/<button [^>]*dir="auto"[^>]*>כן<\/button>/);
  });

  it('un brouillon de plusieurs paragraphes : chacun dans son sens', () => {
    const html = mailView(HEBREU_PRET);

    expect(html).toContain('[unicode-bidi:plaintext]');
    expect(html).toContain('שלום יעל,');
  });
});

describe('MailView : un mail jugé sans réponse à donner', () => {
  it('déplié : le début du mail, puis Leon, ses indications, « Préparer une réponse », « Retirer de l’accueil » et « Supprimer le mail »', () => {
    const html = quietView(MERCI);

    expect(text(html)).toMatch(/^Sans réponse attendue · Sophie Garnier · Merci pour la visite/);
    expect(text(html)).toContain('Masquer le mail');
    expect(text(html)).toContain(
      "Bonjour Julie, Merci pour la visite. Ouvrir dans Gmail (s'ouvre dans un nouvel onglet) Ce mail n’attend pas de réponse de votre part.",
    );
    expect(html).toMatch(
      /<input [^>]*placeholder="Indications pour une réponse \(facultatif\)"[^>]*maxLength="1000"/,
    );
    expect(buttons(html)).toEqual([
      'Masquer le mail',
      'Supprimer le mail',
      'Préparer une réponse',
      'Retirer de l’accueil',
    ]);
  });

  it('sans ce geste, pas de « Supprimer le mail » ; sans texte lu, ni extrait ni « Voir le mail »', () => {
    const html = quietView(INFO, 'fr', false);

    expect(text(html)).toBe(
      'Sans réponse attendue · Votre correspondant · Sans titre Ce mail n’attend pas de réponse de votre part. Préparer une réponse Retirer de l’accueil',
    );
  });

  it('en anglais, les mêmes mots', () => {
    const html = quietView(TODA, 'en');

    for (const one of [
      'No reply needed',
      'This email doesn’t need a reply from you.',
      'Remove from Home',
    ])
      expect(text(html), one).toContain(one);
  });
});

describe('MailView : son mail resté sans réponse, et la relance', () => {
  it('la question, ses indications, « Préparer la relance » et « Non merci »', () => {
    const html = mailView(SANS_REPONSE);

    expect(text(html)).toContain(
      'Votre mail à Léa Roy est resté sans réponse. Voulez-vous une relance ?',
    );
    expect(html).toMatch(
      /<input [^>]*placeholder="Indications pour Leon \(facultatif\)"[^>]*maxLength="1000"/,
    );
    expect(buttons(html)).toEqual(['Préparer la relance', 'Non merci']);
  });

  it('avec plusieurs destinataires, le premier et le nombre des autres ; en anglais', () => {
    expect(text(mailView(A_PLUSIEURS, 'en'))).toContain(
      'Your email to Léa Roy and 2 other people has had no reply. Do you want a follow-up? Prepare the follow-up No thanks',
    );
  });

  it('la relance prête : comme un brouillon, sous « Votre relance »', () => {
    const html = mailView(RELANCE_PRETE, 'fr', { send: true });

    expect(text(html)).toContain(
      'Votre relance · modifiable Bonjour Léa, Avez-vous pu regarder le devis ?',
    );
  });
});

describe('Questions : une question à la fois, puis le récapitulatif', () => {
  const START = startFlow(DEVIS.choix);

  it('un choix retenu est le seul enfoncé', () => {
    const html = questions({ ...START, picks: [{ choice: 1, text: '' }, START.picks[1] as never] });

    expect(pressed(html)).toEqual([false, true, false]);
    expect(html).not.toContain('<input');
  });

  it('« Autre… » retenu ouvre un texte libre, nommé et borné, avec ce qu’elle a déjà écrit, et « OK »', () => {
    const html = questions({
      ...START,
      picks: [{ choice: OTHER, text: 'Plutôt mercredi.' }, START.picks[1] as never],
    });

    expect(pressed(html)).toEqual([false, false, true]);
    expect(html).toMatch(
      /<input [^>]*aria-label="Votre réponse"[^>]*maxLength="1000"[^>]*value="Plutôt mercredi\."/,
    );
    expect(buttons(html)).toContain('OK');
  });

  it('la question suivante : sa place, ses choix, « Précédent » et « Suivant »', () => {
    const html = questions({ ...START, step: 1 });

    expect(text(html)).toContain('Question 2 sur 2 Quel prix lui annoncer ?');
    expect(text(html)).toContain('1 200 € 1 500 € Le tarif habituel Autre…');
    expect(text(html)).not.toContain('Acceptez-vous');
    expect(pressed(html)).toEqual([false, false, false, false]);
    expect(buttons(html).slice(-3)).toEqual(['Précédent', 'Suivant', 'Écarter']);
  });

  it('après la dernière, « Vos réponses » : chaque question avec sa réponse, à modifier, puis « Envoyer mes réponses »', () => {
    const html = questions({
      step: 2,
      picks: [
        { choice: 1, text: '' },
        { choice: OTHER, text: 'Mille euros,\nhors taxes.' },
      ],
    });

    expect(html).toMatch(new RegExp(`id="${PANEL}-etape"[^>]*tabindex="-1"`));
    expect(text(html)).toContain(
      'Vos réponses Acceptez-vous le rendez-vous de mardi ? Non, proposer jeudi Modifier Quel prix lui annoncer ? Mille euros, hors taxes. Modifier',
    );
    expect(html).not.toMatch(/<input|<textarea/);
    expect(buttons(html)).toEqual([
      'Modifier',
      'Modifier',
      'Envoyer mes réponses',
      'Précédent',
      'Écarter',
    ]);
  });

  it('une question passée, ou « Autre » laissé vide, se lit « Sans réponse » au récapitulatif', () => {
    const html = questions({
      step: 2,
      picks: [
        { choice: null, text: '' },
        { choice: OTHER, text: '  ' },
      ],
    });

    expect(count(text(html), 'Sans réponse')).toBe(2);
  });

  it('une demande posée avant les choix : la question et son texte libre, sans choix', () => {
    const old = { ...DEVIS, choix: [[], []] };
    const html = questions(startFlow(old.choix), old);

    expect(text(html)).toContain('Question 1 sur 2 Acceptez-vous le rendez-vous de mardi ?');
    expect(pressed(html)).toEqual([]);
    expect(text(html)).not.toContain('Autre');
    expect(html).toMatch(/<input [^>]*aria-label="Votre réponse"[^>]*maxLength="1000"/);
  });

  it('en anglais, les mêmes mots', () => {
    const recap = text(questions({ step: 1, picks: [{ choice: null, text: '' }] }, CONTRAT, 'en'));

    for (const one of ['Your answers', 'No answer', 'Change', 'Previous', 'Send my answers'])
      expect(recap, one).toContain(one);
    expect(questions({ step: 0, picks: [{ choice: OTHER, text: '' }] }, CONTRAT, 'en')).toContain(
      'aria-label="Your answer"',
    );
  });
});
