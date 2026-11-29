import { createTranslator } from 'next-intl';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type {
  HomeBrouillon,
  HomeDemande,
  HomePreference,
  HomeRelance,
  HomeSansReponse,
} from '@/server/portrait/screen';
import en from '../../messages/en.json';
import fr from '../../messages/fr.json';
import {
  askingFor,
  CLOSED,
  canTrash,
  confirmsDiscard,
  countsOf,
  isRelance,
  type Panel,
  type PanelAction,
  type PanelMail,
  panelMails,
  panelReducer,
  quietMails,
  rememberSkip,
  SKIP_SEND,
  SKIP_TRASH,
  sendAlwaysAsks,
  sendQuestion,
  shownIndex,
  skipsConfirm,
} from './reply-drafts';

// Le panneau de l'agent « Brouillons de réponse », sans écran : le rendu de test n'a pas de clic. Données inventées.

const id = (n: number) => `${String(n).padStart(8, '0')}-1111-4111-8111-111111111111`;
const at = (day: number) => new Date(`2026-11-${String(day).padStart(2, '0')}T09:00:00Z`);
const source = { title: 'Fil', url: null, kind: 'gmail' };
const demande = (n: number, day: number, repondue = false): HomeDemande => ({
  id: id(n),
  from: `Demande ${n}`,
  receivedAt: at(day),
  questions: ['Mardi ?'],
  choix: [['Oui', 'Non']],
  repondue,
  relance: false,
  source,
});
const preference = (n: number, day: number): HomePreference => ({
  id: id(n),
  from: `Préférence ${n}`,
  receivedAt: at(day),
  preference: 'Vous terminez vos mails par « Belle journée ».',
  source,
});
const pret = (n: number, day: number, depose = false): HomeBrouillon => ({
  id: id(n),
  from: `Prêt ${n}`,
  receivedAt: at(day),
  texte: 'Bonjour,\n\nC’est entendu.',
  depose,
  others: 0,
  relance: false,
  source,
});
// Son mail resté sans réponse, envoyé ce jour-là : la question de relance.
const relance = (n: number, day: number, others = 0): HomeRelance => ({
  relance: true,
  from: `Relance ${n}`,
  others,
  receivedAt: at(day),
  mail: { sourceId: id(n), message: `message:${n}` },
  source,
});

// Ce que le panneau montre : chaque mail par son correspondant et sa sorte.
const seen = (mails: PanelMail[]) => mails.map((one) => `${one.mail.from} ${one.sorte}`);

describe('panelMails : l’ordre du panneau', () => {
  it('ce qui attend un geste d’elle d’abord, puis les brouillons prêts, puis ce que Leon écrit ; les plus récents d’abord dans chaque sorte', () => {
    const mails = panelMails(
      [demande(1, 10, true), demande(2, 12), relance(3, 14), demande(4, 9), demande(5, 16, true)],
      [pret(6, 8), pret(7, 20)],
      {},
    );

    expect(seen(mails)).toEqual([
      'Relance 3 relance',
      'Demande 2 questions',
      'Demande 4 questions',
      'Prêt 7 pret',
      'Prêt 6 pret',
      'Demande 5 ecrit',
      'Demande 1 ecrit',
    ]);
  });

  it('un mail fermé ici s’en va ; des réponses envoyées, un oui à une relance : Leon l’écrit, sur sa ligne', () => {
    const mails = panelMails([demande(1, 10), relance(2, 12), demande(3, 9)], [pret(4, 8)], {
      [`demande-${id(1)}`]: id(1),
      [`relance-${id(2)}`]: id(42),
      [`brouillon-${id(4)}`]: null,
      [`demande-${id(3)}`]: null,
    });

    expect(seen(mails)).toEqual(['Relance 2 ecrit', 'Demande 1 ecrit']);
    // Écarter son oui vise la ligne écrite par son oui, pas son fil.
    expect(mails.map((one) => one.id)).toEqual([id(42), id(1)]);
  });

  it('une demande et le brouillon qui la suit partagent la ligne, pas la clé : un brouillon arrivé ne reste pas fermé avec sa demande', () => {
    const mails = panelMails([], [pret(1, 10)], { [`demande-${id(1)}`]: id(1) });

    expect(mails).toMatchObject([{ key: `brouillon-${id(1)}`, id: id(1), sorte: 'pret' }]);
  });

  it('panneau ouvert, chaque mail garde sa place, même quand l’Accueil relu change sa sorte ; ce qui arrive se range après', () => {
    const order = [`demande-${id(2)}`, `demande-${id(1)}`, `brouillon-${id(3)}`];
    const mails = panelMails(
      // Ses réponses à la demande 2 sont parties : relue, elle est une demande où Leon écrit.
      [demande(2, 12, true), demande(1, 10), demande(5, 20)],
      [pret(3, 8), pret(4, 30)],
      {},
      order,
    );

    expect(seen(mails)).toEqual([
      'Demande 2 ecrit',
      'Demande 1 questions',
      'Prêt 3 pret',
      'Demande 5 questions',
      'Prêt 4 pret',
    ]);
  });
});

describe('countsOf : ce que la ligne de l’Accueil compte', () => {
  it('les mails à compléter (ses questions), les brouillons prêts, et ce que Leon écrit', () => {
    const mails = panelMails(
      [demande(1, 10), demande(2, 11), demande(3, 12, true)],
      [pret(4, 8), pret(5, 9), pret(6, 7)],
      {},
    );

    expect(countsOf(mails)).toEqual({
      toComplete: 2,
      toConfirm: 0,
      toFollowUp: 0,
      ready: 3,
      writing: 1,
    });
    expect(countsOf([])).toEqual({
      toComplete: 0,
      toConfirm: 0,
      toFollowUp: 0,
      ready: 0,
      writing: 0,
    });
  });

  it('les préférences à valider, à part : elles aussi attendent un geste d’elle', () => {
    const mails = panelMails(
      [demande(1, 10), preference(2, 11), preference(3, 12), demande(4, 13, true)],
      [pret(5, 8)],
      {},
    );

    expect(countsOf(mails)).toEqual({
      toComplete: 1,
      toConfirm: 2,
      toFollowUp: 0,
      ready: 1,
      writing: 1,
    });
  });
});

describe('panelMails : une préférence d’écriture proposée', () => {
  it('se range avec ce qui attend un geste d’elle, par date du mail ; « Oui » ou « Non » la ferme', () => {
    const all = [demande(1, 10), preference(2, 12), relance(3, 11), demande(4, 16, true)];
    const mails = panelMails(all, [pret(5, 20)], {});

    expect(seen(mails)).toEqual([
      'Préférence 2 preference',
      'Relance 3 relance',
      'Demande 1 questions',
      'Prêt 5 pret',
      'Demande 4 ecrit',
    ]);
    expect(mails[0]).toMatchObject({ key: `preference-${id(2)}`, id: id(2) });
    expect(confirmsDiscard(mails[0] as PanelMail)).toBe(false);

    const closed = panelReducer(CLOSED, {
      type: 'close',
      mails,
      key: `preference-${id(2)}`,
      id: null,
    });
    expect(seen(panelMails(all, [pret(5, 20)], closed.done))).not.toContain(
      'Préférence 2 preference',
    );
    expect(closed.at).toBe(id(3));
  });
});

describe('panelMails : son mail resté sans réponse, et la relance qui suit', () => {
  it('la question de relance est un geste d’elle : avec les autres demandes, avant les brouillons prêts, par date du mail', () => {
    const mails = panelMails(
      [demande(1, 10), relance(2, 12), demande(4, 16, true)],
      [pret(5, 20)],
      {},
    );

    expect(seen(mails)).toEqual([
      'Relance 2 relance',
      'Demande 1 questions',
      'Prêt 5 pret',
      'Demande 4 ecrit',
    ]);
    // Sa clé, et son fil pour identifiant : elle n'a pas de ligne avant son oui.
    expect(mails[0]).toMatchObject({ key: `relance-${id(2)}`, id: id(2) });
    expect(isRelance(mails[0] as PanelMail)).toBe(true);
    expect(mails.filter(isRelance)).toHaveLength(1);
  });

  it('« Oui » : Leon l’écrit sur la ligne de son oui, à sa place ; « Non » : elle s’en va', () => {
    const all = [relance(1, 10), relance(2, 9)];
    const mails = panelMails(all, [], { [`relance-${id(1)}`]: id(42), [`relance-${id(2)}`]: null });

    expect(seen(mails)).toEqual(['Relance 1 ecrit']);
    expect(mails[0]).toMatchObject({ id: id(42), sorte: 'ecrit' });
    expect(isRelance(mails[0] as PanelMail)).toBe(true);
  });

  it('ses questions, la relance où Leon écrit, la relance prête : des mails de relance, comptés avec les autres', () => {
    const mails = panelMails(
      [
        { ...demande(1, 10), relance: true },
        { ...demande(2, 11, true), relance: true },
        relance(3, 12, 2),
        relance(4, 13),
        demande(5, 14),
      ],
      [{ ...pret(6, 8), relance: true }, pret(7, 9)],
      {},
    );

    expect(mails.map((one) => [one.mail.from, isRelance(one)])).toEqual([
      ['Demande 5', false],
      ['Relance 4', true],
      ['Relance 3', true],
      ['Demande 1', true],
      ['Prêt 7', false],
      ['Prêt 6', true],
      ['Demande 2', true],
    ]);
    // Les relances à décider à part ; ses questions sont des mails à compléter.
    expect(countsOf(mails)).toEqual({
      toComplete: 2,
      toConfirm: 0,
      toFollowUp: 2,
      ready: 2,
      writing: 1,
    });
  });
});

describe('confirmsDiscard : « Écarter » demande d’abord', () => {
  it('pour un brouillon déposé dans Gmail seulement', () => {
    const mails = panelMails(
      [demande(1, 10), relance(2, 11), demande(3, 12, true)],
      [pret(4, 8, true), pret(5, 9)],
      {},
    );

    expect(mails.map((one) => [one.mail.from, confirmsDiscard(one)])).toEqual([
      ['Relance 2', false],
      ['Demande 1', false],
      ['Prêt 5', false],
      ['Prêt 4', true],
      ['Demande 3', false],
    ]);
  });
});

describe('sendQuestion : la question avant « Envoyer »', () => {
  // La question telle que la confirmation la pose, dans une langue.
  const asked = (mail: PanelMail, locale: 'fr' | 'en') => {
    const t = createTranslator({
      locale,
      messages: locale === 'fr' ? fr : en,
      namespace: 'draftQuestions.sendDraft',
    });
    const { key, values } = sendQuestion(mail);
    return t(key, values);
  };
  const [ready] = panelMails([], [{ ...pret(1, 10, true), from: 'Léa Roy' }], {});
  const relance = (others: number) => {
    const [mail] = panelMails(
      [],
      [{ ...pret(2, 10, true), from: 'Léa Roy', relance: true, others }],
      {},
    );
    if (!mail) throw new Error('aucun mail');
    return mail;
  };

  it('« Ne plus me demander » ne vaut pas pour une relance à plusieurs : elle demande toujours', () => {
    expect(sendAlwaysAsks(relance(3))).toBe(true);
    expect(sendAlwaysAsks(relance(1))).toBe(true);
    expect(sendAlwaysAsks(relance(0))).toBe(false);
    expect(ready && sendAlwaysAsks(ready)).toBe(false);
  });

  it('une relance nomme son premier destinataire, puis compte les autres, en « à » et en copie', () => {
    expect(asked(relance(0), 'fr')).toBe('Envoyer cette relance à Léa Roy ?');
    expect(asked(relance(1), 'fr')).toBe('Envoyer cette relance à Léa Roy et 1 autre personne ?');
    expect(asked(relance(3), 'fr')).toBe('Envoyer cette relance à Léa Roy et 3 autres personnes ?');
    expect(asked(relance(0), 'en')).toBe('Send this follow-up to Léa Roy?');
    expect(asked(relance(1), 'en')).toBe('Send this follow-up to Léa Roy and 1 other person?');
    expect(asked(relance(3), 'en')).toBe('Send this follow-up to Léa Roy and 3 other people?');
  });

  it('une réponse, comme avant : son correspondant, ou personne sans son nom', () => {
    if (!ready) throw new Error('aucun mail');
    expect(asked(ready, 'fr')).toBe('Envoyer cette réponse à Léa Roy ?');
    expect(asked(ready, 'en')).toBe('Send this reply to Léa Roy?');
    const [anonymous] = panelMails([], [{ ...pret(1, 10, true), from: null }], {});
    if (!anonymous) throw new Error('aucun mail');
    expect(asked(anonymous, 'fr')).toBe('Envoyer cette réponse ?');
    expect(asked(anonymous, 'en')).toBe('Send this reply?');
  });

  it('« Relance envoyée. », « Réponse envoyée. » : les mots qui suivent l’envoi', () => {
    expect([fr, en].map((one) => one.draftQuestions.sendDraft.doneRelance)).toEqual([
      'Relance envoyée.',
      'Follow-up sent.',
    ]);
    expect([fr, en].map((one) => one.draftQuestions.sendDraft.done)).toEqual([
      'Réponse envoyée.',
      'Reply sent.',
    ]);
  });
});

describe('panelReducer : mail par mail', () => {
  const DEMANDES = [demande(1, 20), relance(2, 19), demande(3, 18)];
  const PRETS = [pret(4, 17, true)];
  // Le panneau ouvert, puis des gestes ; ce qu'il montre ensuite : le mail, sa place et le total.
  const replay = (actions: Array<(mails: PanelMail[]) => PanelAction>) => {
    let panel: Panel = panelReducer(CLOSED, {
      type: 'open',
      keys: panelMails(DEMANDES, PRETS, {}).map((one) => one.key),
    });
    for (const action of actions)
      panel = panelReducer(panel, action(panelMails(DEMANDES, PRETS, panel.done, panel.order)));
    const mails = panelMails(DEMANDES, PRETS, panel.done, panel.order);
    const index = shownIndex(mails, panel.at);
    return {
      panel,
      mails,
      shown: mails[index] ? `${mails[index].mail.from} ${index + 1}/${mails.length}` : 'rien',
    };
  };
  const close =
    (n: number, id: string | null = null) =>
    (mails: PanelMail[]): PanelAction => ({
      type: 'close',
      mails,
      key: mails[n]?.key ?? '',
      id,
    });
  const show =
    (n: number) =>
    (mails: PanelMail[]): PanelAction => ({
      type: 'show',
      id: mails[n]?.id ?? '',
    });

  it('s’ouvre sur le premier mail ; « Mail suivant » et « Mail précédent » vont et viennent', () => {
    expect(replay([]).shown).toBe('Demande 1 1/4');
    expect(replay([show(1)]).shown).toBe('Relance 2 2/4');
    expect(replay([show(3), show(2)]).shown).toBe('Demande 3 3/4');
  });

  it('ses réponses envoyées : le mail reste à sa place, Leon l’écrit, et le panneau passe au suivant', () => {
    const { mails, shown } = replay([close(0, id(1))]);

    expect(shown).toBe('Relance 2 2/4');
    expect(seen(mails)[0]).toBe('Demande 1 ecrit');
  });

  it('son oui à une relance, avec la ligne de son oui : pareil, et « Écarter » visera cette ligne', () => {
    const { mails, shown } = replay([show(1), close(1, id(42))]);

    expect(shown).toBe('Demande 3 3/4');
    expect(mails[1]).toMatchObject({ sorte: 'ecrit', id: id(42) });
  });

  it('« Non », « Écarter », ou un mail qui n’est plus ouvert : il s’en va, et le suivant prend sa place', () => {
    const { mails, shown } = replay([show(1), close(1)]);

    expect(shown).toBe('Demande 3 2/3');
    expect(seen(mails)).not.toContain('Relance 2 relance');
  });

  it('au dernier mail : parti, le panneau montre celui d’avant ; écrit par Leon, il reste sur lui, qui le dit', () => {
    expect(replay([show(3), close(3)]).shown).toBe('Demande 3 3/3');
    expect(replay([show(2), close(2, id(3)), show(3), close(3)]).shown).toBe('Demande 3 3/3');
    const last = replay([show(3), close(3), close(2, id(3))]);
    expect(last.shown).toBe('Demande 3 3/3');
    expect(seen(last.mails)[2]).toBe('Demande 3 ecrit');
  });

  it('plus rien : « C’est tout pour l’instant », et la ligne de l’Accueil n’a plus rien à compter', () => {
    const { panel, mails, shown } = replay([close(0), close(0), close(0), close(0)]);

    expect(shown).toBe('rien');
    expect(panel.at).toBeNull();
    expect(countsOf(mails)).toEqual({
      toComplete: 0,
      toConfirm: 0,
      toFollowUp: 0,
      ready: 0,
      writing: 0,
    });
  });

  it('rouvert, le panneau reprend au premier mail, ce que Leon écrit rangé à la fin', () => {
    const before = replay([close(0, id(1)), close(1)]);
    const panel = panelReducer(before.panel, {
      type: 'open',
      keys: panelMails(DEMANDES, PRETS, before.panel.done).map((one) => one.key),
    });
    const mails = panelMails(DEMANDES, PRETS, panel.done, panel.order);

    expect(seen(mails)).toEqual(['Demande 3 questions', 'Prêt 4 pret', 'Demande 1 ecrit']);
    expect(shownIndex(mails, panel.at)).toBe(0);
  });

  it('un brouillon arrivé pendant qu’elle regarde sa demande : le panneau le suit, par sa ligne', () => {
    const mails = panelMails([], [pret(1, 20), pret(2, 21)], {});

    expect(shownIndex(mails, id(1))).toBe(1);
    expect(shownIndex(mails, 'disparu')).toBe(0);
  });
});

describe('askingFor : la confirmation ouverte suit son mail', () => {
  const [paul, lea] = panelMails([], [pret(1, 20, true), pret(2, 21, true)], {});

  it('vaut pour le mail qui l’a demandée, et pour lui seul', () => {
    const asking = { type: 'discard' as const, key: lea?.key ?? '' };

    expect(askingFor(asking, lea)).toBe('discard');
    // Un autre mail montré (un clic dans la liste, un accueil relu) : la question se ferme, rien ne tombe sur lui.
    expect(askingFor(asking, paul)).toBe(false);
    expect(askingFor(asking, undefined)).toBe(false);
    expect(askingFor(null, lea)).toBe(false);
  });
});

describe('canTrash : « Supprimer » ne se propose que pour un mail reçu, relevé par Gmail ou Outlook', () => {
  it('ses questions, la réponse que Leon écrit, le brouillon prêt, un fil Outlook : oui', () => {
    const mails = panelMails([demande(1, 10), demande(2, 9, true)], [pret(3, 8)], {});
    const outlook = panelMails(
      [{ ...demande(4, 7), source: { ...source, kind: 'outlook' } }],
      [],
      {},
    );

    expect(mails.map((one) => [one.sorte, canTrash(one)])).toEqual([
      ['questions', true],
      ['pret', true],
      ['ecrit', true],
    ]);
    expect(outlook.map(canTrash)).toEqual([true]);
  });

  it('son propre mail (une relance, à chaque étape), une préférence, un fil d’un autre outil : non', () => {
    const slack = { ...source, kind: 'slack' };
    const mails = panelMails(
      [
        relance(1, 12),
        preference(2, 11),
        { ...demande(3, 10), relance: true },
        { ...demande(4, 9), source: slack },
      ],
      [{ ...pret(5, 8), relance: true }],
      {},
    );

    expect(mails.map(canTrash)).toEqual([false, false, false, false, false]);
  });
});

describe('quietMails : ses mails que Leon a jugés sans réponse à donner', () => {
  const sans = (n: number, day: number, kind = 'gmail'): HomeSansReponse => ({
    id: id(n),
    from: `Sans réponse ${n}`,
    receivedAt: at(day),
    relance: false,
    source: { ...source, kind },
  });

  it('chacun sous sa clé, dans l’ordre où l’Accueil les a lus ; ni une relance, ni un mail de la pile', () => {
    const mails = quietMails([sans(2, 12), sans(3, 11), sans(1, 10)], {});

    expect(seen(mails)).toEqual([
      'Sans réponse 2 sansReponse',
      'Sans réponse 3 sansReponse',
      'Sans réponse 1 sansReponse',
    ]);
    expect(mails.map((one) => [one.key, one.id])).toEqual([
      [`sans-reponse-${id(2)}`, id(2)],
      [`sans-reponse-${id(3)}`, id(3)],
      [`sans-reponse-${id(1)}`, id(1)],
    ]);
    expect(mails.some(isRelance)).toBe(false);
    // La pile « À vous » ne les compte pas : ils n'attendent rien d'elle.
    expect(countsOf(mails)).toEqual({
      toComplete: 0,
      toConfirm: 0,
      toFollowUp: 0,
      ready: 0,
      writing: 0,
    });
  });

  it('un geste le fait partir : supprimé, ou sa réponse demandée (Leon l’écrit dans la pile)', () => {
    const all = [sans(2, 12), sans(3, 11), sans(1, 10)];
    const mails = quietMails(all, {});
    // « Supprimer » sur le premier montré : il s'en va, le suivant prend sa place.
    const after = panelReducer(
      { ...CLOSED, at: id(2) },
      { type: 'close', mails, key: `sans-reponse-${id(2)}`, id: null },
    );

    expect(after.at).toBe(id(3));
    expect(seen(quietMails(all, after.done))).toEqual([
      'Sans réponse 3 sansReponse',
      'Sans réponse 1 sansReponse',
    ]);
    // Une clé de la pile ne les ferme pas.
    expect(quietMails(all, { [`demande-${id(1)}`]: null })).toHaveLength(3);
  });

  it('« Supprimer le mail » : pour un mail relevé par Gmail ou par Outlook, pas par un autre outil', () => {
    const [gmail] = quietMails([sans(1, 10)], {});
    const [outlook] = quietMails([sans(2, 10, 'outlook')], {});
    const [slack] = quietMails([sans(3, 10, 'slack')], {});

    expect(gmail && canTrash(gmail)).toBe(true);
    expect(outlook && canTrash(outlook)).toBe(true);
    expect(slack && canTrash(slack)).toBe(false);
  });
});

describe('« Ne plus me demander » : retenu dans ce navigateur, geste par geste', () => {
  afterEach(() => vi.unstubAllGlobals());
  // Le stockage d'un navigateur, réduit à ce que le panneau en lit et y écrit.
  const storage = () => {
    const kept = new Map<string, string>();
    return {
      getItem: (key: string) => kept.get(key) ?? null,
      setItem: (key: string, value: string) => void kept.set(key, value),
    };
  };

  it('demande tant que rien n’est retenu, puis plus, pour ce geste seulement', () => {
    vi.stubGlobal('localStorage', storage());

    expect(skipsConfirm(SKIP_TRASH)).toBe(false);
    rememberSkip(SKIP_TRASH);

    expect(skipsConfirm(SKIP_TRASH)).toBe(true);
    // « Supprimer le mail » sans redemander ne vaut pas pour « Envoyer », qui garde sa question.
    expect(skipsConfirm(SKIP_SEND)).toBe(false);
  });

  it('garde la clé d’avant pour « Envoyer » : un choix déjà fait dans ce navigateur reste retenu', () => {
    expect(SKIP_SEND).toBe('leon-envoyer-sans-demander');
    expect(SKIP_TRASH).not.toBe(SKIP_SEND);
  });

  it('un navigateur sans stockage, ou qui le refuse, demande toujours, sans lever', () => {
    vi.stubGlobal('localStorage', undefined);
    expect(() => rememberSkip(SKIP_TRASH)).not.toThrow();
    expect(skipsConfirm(SKIP_TRASH)).toBe(false);

    const refuse = () => {
      throw new Error('stockage refusé');
    };
    vi.stubGlobal('localStorage', { getItem: refuse, setItem: refuse });
    expect(() => rememberSkip(SKIP_TRASH)).not.toThrow();
    expect(skipsConfirm(SKIP_TRASH)).toBe(false);
  });
});
