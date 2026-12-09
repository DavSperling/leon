import type { ProviderId } from '@/capture/turn';
import { nb } from '@/lib/verre/nb';

// Les textes de « La tempête », l'accueil du site, en français et en anglais (la langue de la requête, comme
// content.ts). L'exemple est fictif et le dit : Kalia, un éditeur de logiciel de 60 personnes, trois équipes
// (commerce, compta, tech) et un client commun, Maison Vidal.
// Règle : chaque surlignage (hl) est un extrait exact de sa citation (quote), ce que copy.test.ts vérifie.

export type N = 1 | 2 | 3 | 4;
export type Doc = { tool: ProviderId; where: string; quote: string };
export type Source = Doc & { n: N; hl: string };
export type Part = string | { t: string; n: N };
export type Action = {
  label: string;
  to: string;
  text: string;
  button: string;
  /** « Envoyer » ouvre le bandeau des 3 secondes ; sinon, le bouton ne fait qu'ouvrir. */
  send: boolean;
  /** Ce qui part : « Réponse », « Relance »… (le bandeau dit « Réponse envoyée à … »). */
  kind: string;
};
export type Scenario = {
  id: 'ventes' | 'compta' | 'tech';
  team: string;
  who: { name: string; role: string };
  question: string;
  sources: Source[];
  answer: Part[];
  action: Action;
};
export type Kalia = {
  scenarios: Scenario[];
  /** Des documents réels mais hors sujet : le bruit au milieu duquel Leon trouve les bons passages. */
  decoys: Doc[];
  /** Le quotidien d'un éditeur de 60 personnes, écrit sur les autres feuilles de la tempête. */
  noise: Doc[];
  morning: {
    greeting: string;
    items: { n: N; team: string; tool: ProviderId; text: string; act: string }[];
  };
};

const FR_KALIA: Kalia = {
  scenarios: [
    {
      id: 'ventes',
      team: 'Commerce',
      who: { name: 'Camille Roux', role: 'commerciale' },
      question: 'Qu’a-t-on promis à Maison Vidal pour le renouvellement ?',
      sources: [
        {
          n: 1,
          tool: 'fathom',
          where: 'Appel Maison Vidal · 12 nov.',
          quote: 'On peut faire 10 % si la signature arrive avant le 15 décembre.',
          hl: '10 % si la signature arrive avant le 15 décembre',
        },
        {
          n: 2,
          tool: 'hubspot',
          where: 'Maison Vidal · renouvellement',
          quote: 'Contrat annuel de 24 000 €, échéance le 31 décembre.',
          hl: '24 000 €',
        },
        {
          n: 3,
          tool: 'gmail',
          where: 'Julien Vidal · hier',
          quote: 'Nous attendons l’export comptable avant de signer.',
          hl: 'l’export comptable avant de signer',
        },
        {
          n: 4,
          tool: 'linear',
          where: 'KAL-482 · terminé',
          quote: 'Export comptable livré à tous les clients mardi.',
          hl: 'livré à tous les clients mardi',
        },
      ],
      answer: [
        'Vous avez promis ',
        { t: '10 % de remise', n: 1 },
        ' si Maison Vidal signe avant le 15 décembre, sur ',
        { t: '24 000 € par an', n: 2 },
        '. Julien attend ',
        { t: 'l’export comptable', n: 3 },
        ' : il est ',
        { t: 'livré depuis mardi', n: 4 },
        '.',
      ],
      action: {
        label: 'Brouillon de réponse',
        to: 'Julien Vidal',
        text: 'Bonjour Julien, l’export comptable est disponible depuis mardi. Comme convenu, la remise de 10 % tient jusqu’au 15 décembre. Je vous envoie le contrat ? Camille',
        button: 'Envoyer',
        send: true,
        kind: 'Réponse',
      },
    },
    {
      id: 'compta',
      team: 'Compta',
      who: { name: 'Inès Garnier', role: 'comptable' },
      question: 'Le virement de Maison Vidal est-il complet ?',
      sources: [
        {
          n: 1,
          tool: 'gmail',
          where: 'Avis de virement · ce matin',
          quote: 'Virement reçu de Maison Vidal : 1 204,00 €.',
          hl: '1 204,00 €',
        },
        {
          n: 2,
          tool: 'drive',
          where: 'Facture F-2611 · Drive',
          quote: 'Total à payer : 1 240,00 €.',
          hl: '1 240,00 €',
        },
        {
          n: 3,
          tool: 'slack',
          where: '#compta · lundi',
          quote: 'Maison Vidal règle toujours en un seul virement.',
          hl: 'en un seul virement',
        },
      ],
      answer: [
        'Non : ',
        { t: '1 204 € reçus', n: 1 },
        ' pour une facture de ',
        { t: '1 240 €', n: 2 },
        '. Il manque 36 €, et Maison Vidal règle ',
        { t: 'en un seul virement', n: 3 },
        ' : il faut leur demander le reste.',
      ],
      action: {
        label: 'Relance préparée',
        to: 'Comptabilité Maison Vidal',
        text: 'Bonjour, nous avons reçu 1 204 € pour la facture F-2611, d’un montant de 1 240 €. Pourriez-vous virer les 36 € restants ? Merci, Inès',
        button: 'Envoyer',
        send: true,
        kind: 'Relance',
      },
    },
    {
      id: 'tech',
      team: 'Tech',
      who: { name: 'Hugo Lambert', role: 'directeur technique' },
      question: 'Pourquoi a-t-on retiré l’export CSV ?',
      sources: [
        {
          n: 1,
          tool: 'slack',
          where: '#produit · 3 mars',
          quote: 'Les clients veulent un export direct vers leur logiciel comptable.',
          hl: 'un export direct vers leur logiciel comptable',
        },
        {
          n: 2,
          tool: 'notion',
          where: 'Spécification · Export v2',
          quote: 'Le CSV casse les accents chez 4 clients sur 10.',
          hl: 'casse les accents chez 4 clients sur 10',
        },
        {
          n: 3,
          tool: 'github',
          where: 'PR #212 · fusionnée le 18 mars',
          quote: 'Retire l’export CSV. L’API d’export reste disponible.',
          hl: 'L’API d’export reste disponible',
        },
      ],
      answer: [
        'Les clients voulaient ',
        { t: 'un export direct vers leur logiciel comptable', n: 1 },
        ', et le CSV ',
        { t: 'cassait les accents chez 4 clients sur 10', n: 2 },
        '. Il a été retiré le 18 mars, mais ',
        { t: 'l’API d’export reste', n: 3 },
        '.',
      ],
      action: {
        label: 'Brief pour la revue produit de 15 h',
        to: 'Hugo Lambert',
        text: 'Le CSV est retiré depuis le 18 mars et l’API d’export reste. Maison Vidal attendait l’export comptable direct : il est livré depuis mardi.',
        button: 'Ouvrir le brief',
        send: false,
        kind: 'Brief',
      },
    },
  ],
  decoys: [
    {
      tool: 'outlook',
      where: 'RH · congés',
      quote: 'Merci de poser vos congés de Noël avant vendredi.',
    },
    {
      tool: 'teams',
      where: 'Point hebdo · compte rendu',
      quote: 'Démo client jeudi à 10 h, salle 2.',
    },
    {
      tool: 'gmail',
      where: 'Newsletter Retail Hebdo',
      quote: 'Les dix tendances du commerce en 2027.',
    },
    {
      tool: 'linear',
      where: 'KAL-501 · en cours',
      quote: 'Le filtre par magasin ignore les dates.',
    },
    { tool: 'slack', where: '#général · Léa', quote: 'Qui vient à la soirée de vendredi ?' },
    {
      tool: 'hubspot',
      where: 'Studio Nord · nouveau contact',
      quote: 'Demande de démo reçue depuis le site.',
    },
    {
      tool: 'notion',
      where: 'Arrivée d’un salarié',
      quote: 'Les accès sont créés la veille de l’arrivée.',
    },
    {
      tool: 'drive',
      where: 'Budget 2027 · brouillon',
      quote: 'Version 3, à relire par la direction.',
    },
    { tool: 'github', where: 'PR #219 · en revue', quote: 'Corrige l’affichage des remises.' },
    {
      tool: 'fathom',
      where: 'Entretien d’embauche · lundi',
      quote: 'Profil solide, à revoir en équipe.',
    },
    {
      tool: 'outlook',
      where: 'Studio Pixel · devis',
      quote: 'Notre devis pour la refonte de la page tarifs.',
    },
    {
      tool: 'teams',
      where: 'Canal Support',
      quote: 'Trois tickets ouverts sur la synchronisation.',
    },
  ],
  noise: [
    {
      tool: 'gmail',
      where: 'Studio Nord · devis',
      quote: 'Avez-vous pu relire notre proposition de lundi ?',
    },
    { tool: 'slack', where: '#commerce · Lucas', quote: 'La démo Lumen passe à jeudi 14 h.' },
    {
      tool: 'linear',
      where: 'KAL-517 · à faire',
      quote: 'Ajouter le tri par date sur les factures.',
    },
    {
      tool: 'hubspot',
      where: 'Lumen · relance',
      quote: 'Rappeler Sophie après la réunion budget.',
    },
    { tool: 'drive', where: 'Facture F-2604', quote: 'Total à payer : 860,00 €.' },
    {
      tool: 'outlook',
      where: 'Comité de direction',
      quote: 'Ordre du jour : budget 2027 et recrutements.',
    },
    { tool: 'teams', where: 'Équipe support', quote: 'Lumen signale un doublon dans l’export.' },
    { tool: 'github', where: 'PR #224 · en revue', quote: 'Accélère le calcul des remises.' },
    {
      tool: 'fathom',
      where: 'Appel Lumen · 2 déc.',
      quote: 'Ils comparent avec deux autres éditeurs.',
    },
    {
      tool: 'notion',
      where: 'Notes de frais',
      quote: 'Justificatifs à déposer avant le 5 du mois.',
    },
    {
      tool: 'trello',
      where: 'Salon Retail Tech',
      quote: 'Réserver le stand avant le 20 décembre.',
    },
    { tool: 'whatsapp', where: 'Julien Vidal', quote: 'Je vous rappelle demain matin.' },
    {
      tool: 'gmail',
      where: 'Relevé bancaire · novembre',
      quote: 'Trois virements restent à rapprocher.',
    },
    { tool: 'slack', where: '#tech · Hugo', quote: 'La mise en production est prévue à 18 h.' },
    { tool: 'linear', where: 'KAL-523 · en cours', quote: 'Le tableau de bord met 4 s à charger.' },
    {
      tool: 'hubspot',
      where: 'Atelier Brun · nouveau',
      quote: 'Demande de démo depuis la page tarifs.',
    },
    { tool: 'drive', where: 'Contrat cadre · Lumen', quote: 'Version signée, à classer.' },
    { tool: 'outlook', where: 'Paie · décembre', quote: 'Les variables de paie partent le 18.' },
    {
      tool: 'teams',
      where: 'Point commerce · lundi',
      quote: 'Trois renouvellements à signer ce mois-ci.',
    },
    { tool: 'github', where: 'Issue #88', quote: 'Le webhook de paiement répond trop tard.' },
    {
      tool: 'fathom',
      where: 'Entretien · développeuse',
      quote: 'Très bon niveau sur l’API, à revoir mardi.',
    },
    {
      tool: 'notion',
      where: 'Arrivée commerciale',
      quote: 'Lire les trois derniers comptes rendus clients.',
    },
    {
      tool: 'trello',
      where: 'Refonte de l’aide',
      quote: 'Captures à refaire après la version 4.2.',
    },
    {
      tool: 'gmail',
      where: 'Expert-comptable',
      quote: 'Merci d’envoyer les factures fournisseurs.',
    },
    { tool: 'slack', where: '#général · Nina', quote: 'Les nouveaux écrans arrivent lundi.' },
    {
      tool: 'linear',
      where: 'KAL-530 · à faire',
      quote: 'Afficher la TVA sur chaque ligne de devis.',
    },
    { tool: 'hubspot', where: 'Maison Vidal · note', quote: 'Préfère être appelé le matin.' },
    { tool: 'drive', where: 'Budget salons 2027', quote: 'Trois salons retenus, à valider.' },
    {
      tool: 'outlook',
      where: 'Lumen · facture',
      quote: 'Pouvez-vous ajouter notre numéro de commande ?',
    },
    { tool: 'teams', where: 'Canal produit', quote: 'Le filtre par magasin plaît aux clients.' },
    { tool: 'github', where: 'PR #231 · fusionnée', quote: 'Ajoute la pagination aux exports.' },
    {
      tool: 'fathom',
      where: 'Appel Atelier Brun',
      quote: 'Besoin d’un accès pour cinq personnes.',
    },
    {
      tool: 'notion',
      where: 'Feuille de route',
      quote: 'Priorité : la synchronisation comptable.',
    },
    { tool: 'whatsapp', where: 'Lucas · commerce', quote: 'Je suis chez le client, je rappelle.' },
    { tool: 'gmail', where: 'URSSAF · échéance', quote: 'Prochaine échéance le 15 janvier.' },
    { tool: 'slack', where: '#support · Emma', quote: 'Ticket 4581 résolu, client prévenu.' },
    { tool: 'linear', where: 'KAL-536 · terminé', quote: 'Corrige l’arrondi des remises.' },
    { tool: 'hubspot', where: 'Studio Pixel · devis', quote: 'Envoyé le 3 déc., sans réponse.' },
    { tool: 'drive', where: 'Facture F-2609', quote: 'Échéance au 30 décembre.' },
    {
      tool: 'outlook',
      where: 'Séminaire d’équipe',
      quote: 'Le lieu est confirmé pour le 23 janvier.',
    },
    { tool: 'teams', where: 'Réunion compta', quote: 'Clôture mensuelle avancée au 28.' },
    {
      tool: 'trello',
      where: 'Recrutement produit',
      quote: 'Trois candidats en deuxième entretien.',
    },
  ],
  morning: {
    greeting: 'Bonjour Claire.',
    items: [
      {
        n: 1,
        team: 'Commerce',
        tool: 'gmail',
        text: 'Julien Vidal attend le contrat : la remise de 10 % tient jusqu’au 15.',
        act: 'Relire le brouillon',
      },
      {
        n: 2,
        team: 'Compta',
        tool: 'drive',
        text: 'Le virement de Maison Vidal est incomplet : il manque 36 €.',
        act: 'Voir la relance',
      },
      {
        n: 3,
        team: 'Tech',
        tool: 'linear',
        text: 'L’export comptable est livré à tous les clients depuis mardi.',
        act: 'Lire le résumé',
      },
    ],
  },
};

const EN_KALIA: Kalia = {
  scenarios: [
    {
      id: 'ventes',
      team: 'Sales',
      who: { name: 'Camille Roux', role: 'account executive' },
      question: 'What did we promise Maison Vidal for the renewal?',
      sources: [
        {
          n: 1,
          tool: 'fathom',
          where: 'Maison Vidal call · Nov 12',
          quote: 'We can do 10% if the contract is signed before December 15.',
          hl: '10% if the contract is signed before December 15',
        },
        {
          n: 2,
          tool: 'hubspot',
          where: 'Maison Vidal · renewal',
          quote: 'Annual contract of €24,000, renewing on December 31.',
          hl: '€24,000',
        },
        {
          n: 3,
          tool: 'gmail',
          where: 'Julien Vidal · yesterday',
          quote: 'We are waiting for the accounting export before we sign.',
          hl: 'the accounting export before we sign',
        },
        {
          n: 4,
          tool: 'linear',
          where: 'KAL-482 · done',
          quote: 'Accounting export shipped to all customers on Tuesday.',
          hl: 'shipped to all customers on Tuesday',
        },
      ],
      answer: [
        'You promised ',
        { t: 'a 10% discount', n: 1 },
        ' if Maison Vidal signs before December 15, on ',
        { t: '€24,000 a year', n: 2 },
        '. Julien is waiting for ',
        { t: 'the accounting export', n: 3 },
        ': it ',
        { t: 'shipped on Tuesday', n: 4 },
        '.',
      ],
      action: {
        label: 'Draft reply',
        to: 'Julien Vidal',
        text: 'Hi Julien, the accounting export has been available since Tuesday. As agreed, the 10% discount holds until December 15. Shall I send you the contract? Camille',
        button: 'Send',
        send: true,
        kind: 'Reply',
      },
    },
    {
      id: 'compta',
      team: 'Finance',
      who: { name: 'Inès Garnier', role: 'accountant' },
      question: 'Did Maison Vidal pay the full amount?',
      sources: [
        {
          n: 1,
          tool: 'gmail',
          where: 'Payment notice · this morning',
          quote: 'Transfer received from Maison Vidal: €1,204.00.',
          hl: '€1,204.00',
        },
        {
          n: 2,
          tool: 'drive',
          where: 'Invoice F-2611 · Drive',
          quote: 'Total due: €1,240.00.',
          hl: '€1,240.00',
        },
        {
          n: 3,
          tool: 'slack',
          where: '#finance · Monday',
          quote: 'Maison Vidal always pays in a single transfer.',
          hl: 'in a single transfer',
        },
      ],
      answer: [
        'No: ',
        { t: '€1,204 received', n: 1 },
        ' for an invoice of ',
        { t: '€1,240', n: 2 },
        '. €36 is missing, and Maison Vidal pays ',
        { t: 'in a single transfer', n: 3 },
        ': ask them for the rest.',
      ],
      action: {
        label: 'Follow-up ready',
        to: 'Maison Vidal accounts',
        text: 'Hello, we received €1,204 for invoice F-2611, which totals €1,240. Could you transfer the remaining €36? Thank you, Inès',
        button: 'Send',
        send: true,
        kind: 'Follow-up',
      },
    },
    {
      id: 'tech',
      team: 'Tech',
      who: { name: 'Hugo Lambert', role: 'CTO' },
      question: 'Why did we remove the CSV export?',
      sources: [
        {
          n: 1,
          tool: 'slack',
          where: '#product · Mar 3',
          quote: 'Customers want a direct export to their accounting software.',
          hl: 'a direct export to their accounting software',
        },
        {
          n: 2,
          tool: 'notion',
          where: 'Spec · Export v2',
          quote: 'The CSV breaks accents for 4 customers out of 10.',
          hl: 'breaks accents for 4 customers out of 10',
        },
        {
          n: 3,
          tool: 'github',
          where: 'PR #212 · merged Mar 18',
          quote: 'Removes the CSV export. The export API stays available.',
          hl: 'The export API stays available',
        },
      ],
      answer: [
        'Customers wanted ',
        { t: 'a direct export to their accounting software', n: 1 },
        ', and the CSV ',
        { t: 'broke accents for 4 customers out of 10', n: 2 },
        '. It was removed on March 18, but ',
        { t: 'the export API stays', n: 3 },
        '.',
      ],
      action: {
        label: 'Brief for the 3 pm product review',
        to: 'Hugo Lambert',
        text: 'The CSV has been gone since March 18 and the export API stays. Maison Vidal was waiting for the direct accounting export: it has been live since Tuesday.',
        button: 'Open the brief',
        send: false,
        kind: 'Brief',
      },
    },
  ],
  decoys: [
    {
      tool: 'outlook',
      where: 'HR · holidays',
      quote: 'Please book your Christmas leave before Friday.',
    },
    {
      tool: 'teams',
      where: 'Weekly meeting · notes',
      quote: 'Client demo Thursday at 10 am, room 2.',
    },
    { tool: 'gmail', where: 'Retail Weekly newsletter', quote: 'Ten retail trends for 2027.' },
    { tool: 'linear', where: 'KAL-501 · in progress', quote: 'The store filter ignores dates.' },
    { tool: 'slack', where: '#general · Léa', quote: 'Who is coming to the party on Friday?' },
    {
      tool: 'hubspot',
      where: 'Studio Nord · new contact',
      quote: 'Demo request received from the website.',
    },
    {
      tool: 'notion',
      where: 'Employee onboarding',
      quote: 'Accounts are created the day before arrival.',
    },
    { tool: 'drive', where: '2027 budget · draft', quote: 'Version 3, for management review.' },
    { tool: 'github', where: 'PR #219 · in review', quote: 'Fixes how discounts are displayed.' },
    {
      tool: 'fathom',
      where: 'Job interview · Monday',
      quote: 'Strong profile, to discuss as a team.',
    },
    {
      tool: 'outlook',
      where: 'Studio Pixel · quote',
      quote: 'Our quote for the pricing page redesign.',
    },
    { tool: 'teams', where: 'Support channel', quote: 'Three open tickets about syncing.' },
  ],
  noise: [
    {
      tool: 'gmail',
      where: 'Studio Nord · quote',
      quote: 'Did you get a chance to review Monday’s proposal?',
    },
    { tool: 'slack', where: '#sales · Lucas', quote: 'The Lumen demo moves to Thursday 2 pm.' },
    { tool: 'linear', where: 'KAL-517 · to do', quote: 'Add sorting by date on invoices.' },
    {
      tool: 'hubspot',
      where: 'Lumen · follow-up',
      quote: 'Call Sophie back after the budget meeting.',
    },
    { tool: 'drive', where: 'Invoice F-2604', quote: 'Total due: €860.00.' },
    { tool: 'outlook', where: 'Leadership meeting', quote: 'Agenda: 2027 budget and hiring.' },
    { tool: 'teams', where: 'Support team', quote: 'Lumen reports a duplicate in the export.' },
    { tool: 'github', where: 'PR #224 · in review', quote: 'Speeds up the discount calculation.' },
    {
      tool: 'fathom',
      where: 'Lumen call · Dec 2',
      quote: 'They are comparing us with two other vendors.',
    },
    {
      tool: 'notion',
      where: 'Expense reports',
      quote: 'Receipts are due before the 5th of the month.',
    },
    {
      tool: 'trello',
      where: 'Retail Tech trade show',
      quote: 'Book the booth before December 20.',
    },
    { tool: 'whatsapp', where: 'Julien Vidal', quote: 'I will call you back tomorrow morning.' },
    {
      tool: 'gmail',
      where: 'Bank statement · November',
      quote: 'Three transfers still need reconciling.',
    },
    { tool: 'slack', where: '#tech · Hugo', quote: 'The release is planned for 6 pm.' },
    { tool: 'linear', where: 'KAL-523 · in progress', quote: 'The dashboard takes 4 s to load.' },
    { tool: 'hubspot', where: 'Atelier Brun · new', quote: 'Demo request from the pricing page.' },
    { tool: 'drive', where: 'Master agreement · Lumen', quote: 'Signed version, to file.' },
    { tool: 'outlook', where: 'Payroll · December', quote: 'Payroll inputs go out on the 18th.' },
    { tool: 'teams', where: 'Sales meeting · Monday', quote: 'Three renewals to sign this month.' },
    { tool: 'github', where: 'Issue #88', quote: 'The payment webhook responds too late.' },
    {
      tool: 'fathom',
      where: 'Interview · developer',
      quote: 'Very strong on the API, second round Tuesday.',
    },
    {
      tool: 'notion',
      where: 'Sales onboarding',
      quote: 'Read the last three client meeting notes.',
    },
    {
      tool: 'trello',
      where: 'Help center redesign',
      quote: 'Redo the screenshots after version 4.2.',
    },
    { tool: 'gmail', where: 'Accountant', quote: 'Please send the supplier invoices.' },
    { tool: 'slack', where: '#general · Nina', quote: 'The new screens land on Monday.' },
    { tool: 'linear', where: 'KAL-530 · to do', quote: 'Show VAT on every quote line.' },
    { tool: 'hubspot', where: 'Maison Vidal · note', quote: 'Prefers calls in the morning.' },
    {
      tool: 'drive',
      where: '2027 trade show budget',
      quote: 'Three shows shortlisted, to approve.',
    },
    {
      tool: 'outlook',
      where: 'Lumen · invoice',
      quote: 'Could you add our purchase order number?',
    },
    { tool: 'teams', where: 'Product channel', quote: 'Customers like the store filter.' },
    { tool: 'github', where: 'PR #231 · merged', quote: 'Adds pagination to exports.' },
    { tool: 'fathom', where: 'Atelier Brun call', quote: 'They need access for five people.' },
    { tool: 'notion', where: 'Roadmap', quote: 'Priority: the accounting sync.' },
    { tool: 'whatsapp', where: 'Lucas · sales', quote: 'At the client’s, will call back.' },
    { tool: 'gmail', where: 'Payroll tax · due date', quote: 'Next payment due January 15.' },
    { tool: 'slack', where: '#support · Emma', quote: 'Ticket 4581 solved, customer notified.' },
    { tool: 'linear', where: 'KAL-536 · done', quote: 'Fixes the rounding of discounts.' },
    { tool: 'hubspot', where: 'Studio Pixel · quote', quote: 'Sent Dec 3, no reply yet.' },
    { tool: 'drive', where: 'Invoice F-2609', quote: 'Due on December 30.' },
    { tool: 'outlook', where: 'Team offsite', quote: 'Venue confirmed for January 23.' },
    { tool: 'teams', where: 'Finance meeting', quote: 'Month-end close moved up to the 28th.' },
    { tool: 'trello', where: 'Product hiring', quote: 'Three candidates in second interviews.' },
  ],
  morning: {
    greeting: 'Good morning, Claire.',
    items: [
      {
        n: 1,
        team: 'Sales',
        tool: 'gmail',
        text: 'Julien Vidal is waiting for the contract: the 10% discount holds until the 15th.',
        act: 'Review the draft',
      },
      {
        n: 2,
        team: 'Finance',
        tool: 'drive',
        text: 'Maison Vidal’s transfer is short: €36 is missing.',
        act: 'See the follow-up',
      },
      {
        n: 3,
        team: 'Tech',
        tool: 'linear',
        text: 'The accounting export has been live for all customers since Tuesday.',
        act: 'Read the summary',
      },
    ],
  },
};

const FR_TEXT = {
  h1: ['Votre équipe', 'a ', 'tout', ' écrit.'],
  lead: 'Mails, tickets, factures, messages : Leon relit ce que votre équipe a écrit, répond avec la source exacte et prépare la suite.',
  how: 'Voir comment ça marche',
  read: 'Leon a tout relu.',
  readLead:
    'Une question, et il répond avec la source exacte : chaque passage cité porte son drapeau. Choisissez une équipe pour rejouer la scène.',
  replay: 'Rejouer avec une autre équipe',
  sources: (n: number) => `${n} sources`,
  reading: 'Leon relit…',
  answer: 'Réponse de Leon',
  fictional: 'Exemple fictif',
  srAsk: (name: string, q: string) => `Exemple : ${name} demande : « ${q} »`,
  srAnswer: 'Réponse de Leon :',
  srSource: (n: number, where: string) => `Source ${n}, ${where} :`,
  cite: (n: number) => `source ${n}`,
  end: 'Tout ce que votre équipe a écrit, enfin à sa place.',
  next: 'La suite est déjà prête.',
  nextLead:
    'Chaque matin, le point de ce qui vous attend, et pour chaque ligne le travail déjà préparé : un brouillon, une relance, un brief. Rien ne part sans votre clic, et « Envoyer » vous laisse 3 secondes pour annuler.',
  morning: 'Point du matin',
  to: 'À',
  for: 'Pour',
  noClick: 'Rien ne part sans votre clic',
  ready: 'Prêt avant la revue',
  sent: (kind: string, to: string) => `${kind} envoyée à ${to}`,
  opened: (kind: string, to: string) => `${kind} ouvert pour ${to}`,
  undo: 'Annuler',
  tools: 'Leon relit les outils de votre équipe.',
  toolsLead:
    'Gmail, Outlook, Slack, Teams, Google Drive, OneDrive, HubSpot, Notion, Linear, GitHub, Fathom, Trello, WhatsApp et l’agenda. Vous les branchez un par un, Leon relit ce qu’ils contiennent.',
  toolsLink: 'Voir les connecteurs',
  toolsLabel: 'Les outils que Leon relit',
  agenda: 'L’agenda',
  pilot: 'Un pilote gratuit,',
  pilotLead: 'Aucune facturation pendant le pilote.',
  after: 'puis',
  price: '25 €',
  unit: 'HT par utilisateur actif et par mois.',
  pricing: 'Voir les tarifs',
  closeTitle: 'Commencez par une question.',
  closeMark: 'une question',
  closeText:
    'Branchez un premier outil et posez votre question. Leon répond avec la source exacte, et rien ne part sans votre clic.',
};

type Text = typeof FR_TEXT;

const EN_TEXT: Text = {
  h1: ['Your team', 'wrote it ', 'all', '.'],
  lead: 'Emails, tickets, invoices, messages: Leon reads what your team wrote, answers with the exact source and prepares the next step.',
  how: 'See how it works',
  read: 'Leon read it all.',
  readLead:
    'Ask a question and the answer comes with its exact source: every quoted passage carries its flag. Pick a team to replay the scene.',
  replay: 'Replay with another team',
  sources: (n: number) => `${n} sources`,
  reading: 'Leon is reading…',
  answer: 'Leon’s answer',
  fictional: 'Fictional example',
  srAsk: (name: string, q: string) => `Example: ${name} asks: “${q}”`,
  srAnswer: 'Leon’s answer:',
  srSource: (n: number, where: string) => `Source ${n}, ${where}:`,
  cite: (n: number) => `source ${n}`,
  end: 'Everything your team wrote, finally in its place.',
  next: 'Your next move is ready.',
  nextLead:
    'Every morning, a briefing of what is waiting for you, with the work already prepared for each line: a draft, a follow-up, a brief. Nothing goes out without your click, and “Send” gives you 3 seconds to undo.',
  morning: 'Morning briefing',
  to: 'To',
  for: 'For',
  noClick: 'Nothing goes out without your click',
  ready: 'Ready before the review',
  sent: (kind: string, to: string) => `${kind} sent to ${to}`,
  opened: (kind: string, to: string) => `${kind} opened for ${to}`,
  undo: 'Undo',
  tools: 'Leon reads your team’s tools.',
  toolsLead:
    'Gmail, Outlook, Slack, Teams, Google Drive, OneDrive, HubSpot, Notion, Linear, GitHub, Fathom, Trello, WhatsApp and the calendar. You connect them one by one, and Leon reads what they hold.',
  toolsLink: 'See the connectors',
  toolsLabel: 'The tools Leon reads',
  agenda: 'Calendar',
  pilot: 'A free pilot,',
  pilotLead: 'No billing during the pilot.',
  after: 'then',
  price: '€25',
  unit: 'per active user per month, excl. VAT.',
  pricing: 'See pricing',
  closeTitle: 'Start with a question.',
  closeMark: 'a question',
  closeText:
    'Connect a first tool and ask your question. Leon answers with the exact source, and nothing goes out without your click.',
};

// La typographie française sur toutes les chaînes : espaces fines (nb) et milliers ou unités insécables.
const frType = (s: string) =>
  nb(s)
    .replace(/(\d) (?=\d{3}\b)/g, '$1 ')
    .replace(/(\d) €/g, '$1 €');
function deep<T>(v: T, f: (s: string) => string): T {
  if (typeof v === 'string') return f(v) as T;
  if (typeof v === 'function')
    return ((...a: unknown[]) => f((v as (...a: unknown[]) => string)(...a))) as T;
  if (Array.isArray(v)) return v.map((x) => deep(x, f)) as T;
  if (v && typeof v === 'object')
    return Object.fromEntries(
      Object.entries(v).map(([k, x]) => [k, k === 'tool' || k === 'id' ? x : deep(x, f)]),
    ) as T;
  return v;
}

export type Copy = { kalia: Kalia; t: Text };
export const COPY: Record<'fr' | 'en', Copy> = {
  fr: deep({ kalia: FR_KALIA, t: FR_TEXT }, frType),
  en: { kalia: EN_KALIA, t: EN_TEXT },
};

/** La langue de la requête, comme contentFor (content.ts) : le français, sinon l'anglais. */
export const copyFor = (locale: string): Copy => (locale === 'fr' ? COPY.fr : COPY.en);
