import {
  Compass,
  DoorOpen,
  GitPullRequest,
  Handshake,
  Headset,
  KanbanSquare,
  type LucideIcon,
} from 'lucide-react';
import { useLocale } from 'next-intl';
import type { ProviderId } from '@/capture/turn';
import {
  FAMILY_LABELS,
  FAMILY_LABELS_EN,
  PROVIDER_FAMILIES,
  PROVIDER_FAMILIES_ORDER,
  PROVIDER_LABELS,
  type ProviderFamily,
} from '@/lib/providers';

// Textes du site public. Règles de marque (docs/etudes/founder-pme-2026-10/brand.md et marketing.md) : précis, franc,
// posé ; vouvoiement, phrases courtes, ni point d'exclamation ni émoji ; aucun témoignage ni logo client inventé, aucun
// nom d'assistant concurrent, aucune promesse que le code ne tient pas (RGPD, « 15 minutes », heures gagnées…).
// Les exemples (ACME, Julie, Thomas…) sont fictifs et montrés comme tels.

export const NAV_LINKS = [
  { href: '/product', label: 'Produit' },
  { href: '/use-cases', label: 'Cas d’usage' },
  { href: '/connectors', label: 'Connecteurs' },
  { href: '/security', label: 'Sécurité' },
  { href: '/pricing', label: 'Tarifs' },
  { href: '/documentation', label: 'Documentation' },
] as const;

export const TAGLINES = {
  hero: 'Ce qui a été promis à vos clients, retrouvé avec sa source.',
  source: 'La source, ou rien.',
  depart: 'Quand quelqu’un part, ce qu’il a promis reste.',
  dit: 'Ce qui a été dit reste dit.',
  pitch:
    'Ce qui a été dit et promis à vos clients, retrouvé avec sa source. Et quand on ne sait pas, on vous le dit.',
} as const;

// ---------- Outils ----------

/** La documentation (une constante : les liens écrits en dur vers /documentation sont comptés par un test). */
export const DOCS_HREF = '/documentation';

export const TOOL_COUNT = Object.keys(PROVIDER_LABELS).length;

export type ToolGroup = { family: ProviderFamily; label: string; tools: ProviderId[] };

/** Les 46 outils branchables, par famille, dans l'ordre de l'écran Connexions. */
const groupsOf = (labels: Record<ProviderFamily, string>): ToolGroup[] =>
  PROVIDER_FAMILIES_ORDER.map((family) => ({
    family,
    label: labels[family],
    tools: (Object.keys(PROVIDER_FAMILIES) as ProviderId[]).filter(
      (id) => PROVIDER_FAMILIES[id] === family,
    ),
  }));

export const TOOL_GROUPS = groupsOf(FAMILY_LABELS);

export const ALL_TOOLS = TOOL_GROUPS.flatMap((g) => g.tools);

export const toolLabel = (id: ProviderId): string => PROVIDER_LABELS[id];

// ---------- Démos (données fictives, rendues comme l'écran Recherche) ----------

export type DemoSource = {
  tool: ProviderId;
  kind: string;
  title: string;
  author: string;
  date: string;
  /** Passage cité : les mots entre ** sont surlignés, comme les passages de la recherche. */
  excerpt: string;
  /** Privé à la personne qui l'a branché (une boîte mail) : le tampon « Pas partagé ». */
  private?: boolean;
};

export type Demo = {
  id: string;
  /** Son onglet dans la démo du haut de l'accueil. */
  tab: string;
  /** Ce qu'on tape dans la barre. */
  query: string;
  /** Réponse de Leon ; « [n] » renvoie à la n-ième source ; les mots entre ** viennent de la source (surlignés). */
  answer: string;
  sources: DemoSource[];
  /** Aucune source ne répond : Leon le dit. */
  unknown?: boolean;
};

export const DEMOS: Demo[] = [
  {
    id: 'promesse',
    tab: 'Une promesse client',
    query: 'qu’a-t-on promis à ACME sur la V2 ?',
    answer:
      'Au point mensuel du 3 oct., Julie s’est engagée sur une livraison de la V2 le **15 nov.** [1]. Le devis signé reprend cette date, mais exclut la **reprise des données** [2]. Le ticket de reprise est toujours ouvert [3].',
    sources: [
      {
        tool: 'granola',
        kind: 'Réunion',
        title: 'Point mensuel ACME',
        author: 'Julie Martin',
        date: '3 oct. 2026',
        excerpt:
          '« On peut **s’engager sur le 15 novembre** pour la V2, hors reprise de l’historique. »',
      },
      {
        tool: 'hubspot',
        kind: 'Note',
        title: 'Devis V2 signé',
        author: 'Karim Benali',
        date: '7 oct. 2026',
        excerpt:
          'Livraison au **15/11/2026**. La **reprise des données** fait l’objet d’un devis à part.',
      },
      {
        tool: 'linear',
        kind: 'Ticket',
        title: 'ACME : reprise des données',
        author: 'Sophie Laurent',
        date: '21 oct. 2026',
        excerpt: 'En attente du **fichier d’export** côté client. Statut : à faire.',
      },
    ],
  },
  {
    id: 'bug',
    tab: 'Un bug connu',
    query: 'ce bug d’export PDF est-il connu ?',
    answer:
      'Oui. Trois clients l’ont signalé depuis lundi [1]. L’équipe l’a reproduit sur les factures de **plus de 50 lignes** [2], et le correctif est en revue [3].',
    sources: [
      {
        tool: 'intercom',
        kind: 'Conversation',
        title: 'Export PDF vide',
        author: 'Support',
        date: '20 oct. 2026',
        excerpt: 'Le client reçoit un **PDF vide** quand il exporte la facture d’octobre.',
      },
      {
        tool: 'linear',
        kind: 'Ticket',
        title: 'Export PDF : page blanche au-delà de 50 lignes',
        author: 'Thomas Girard',
        date: '21 oct. 2026',
        excerpt: 'Reproduit : **au-delà de 50 lignes**, le rendu s’arrête sans erreur.',
      },
      {
        tool: 'github',
        kind: 'PR',
        title: 'fix(export) : pagination du rendu PDF',
        author: 'Thomas Girard',
        date: '22 oct. 2026',
        excerpt: 'Découpe le rendu **par page** au lieu d’un seul bloc. Revue demandée.',
      },
    ],
  },
  {
    id: 'depart',
    tab: 'Un départ',
    query: 'que suivait Thomas avant son départ ?',
    answer:
      'Thomas suivait deux sujets ouverts : la **refonte du tableau de bord** de Nordia, à livrer fin novembre [1], et le **devis ajusté** de Verlant, promis pour la semaine dernière [2]. Ses notes de passation et ses **sujets en cours** sont dans Notion [3].',
    sources: [
      {
        tool: 'asana',
        kind: 'Tâche',
        title: 'Nordia : refonte du tableau de bord',
        author: 'Thomas Girard',
        date: '14 oct. 2026',
        excerpt: 'Échéance **28 nov.** Maquettes validées par le client le 9 oct.',
      },
      {
        tool: 'fireflies',
        kind: 'Réunion',
        title: 'Verlant : point devis',
        author: 'Thomas Girard',
        date: '10 oct. 2026',
        excerpt: '« Je vous **renvoie le devis ajusté** d’ici la fin de la semaine prochaine. »',
      },
      {
        tool: 'notion',
        kind: 'Page',
        title: 'Passation : comptes de Thomas',
        author: 'Thomas Girard',
        date: '17 oct. 2026',
        excerpt: 'Contacts, accès et **sujets en cours**, compte par compte.',
      },
    ],
  },
  {
    id: 'inconnu',
    tab: 'Sans source',
    query: 'quel tarif a-t-on accordé à Verlant en 2024 ?',
    answer:
      'Je ne sais pas. Aucune source gardée ne parle d’un tarif accordé à Verlant en 2024. Le **premier devis** retrouvé date de mars 2025 [1].',
    unknown: true,
    sources: [
      {
        tool: 'pipedrive',
        kind: 'Note',
        title: 'Verlant : premier devis',
        author: 'Karim Benali',
        date: '12 mars 2025',
        excerpt: 'Premier devis envoyé, **tarif standard**, sans remise.',
      },
    ],
  },
];

// ---------- Équipes (cas d'usage) ----------

export type Team = {
  slug: string;
  label: string;
  icon: LucideIcon;
  /** Une ligne, pour les cartes et le menu. */
  pitch: string;
  headline: string;
  lead: string;
  /** Questions qu'on tape dans la barre ; celles en code sont des filtres réels de la recherche. */
  questions: string[];
  /** Ce qui change, en trois points. */
  gains: Array<{ title: string; text: string }>;
  demo: Demo;
  tools: ProviderId[];
};

export const TEAMS: Team[] = [
  {
    slug: 'leadership',
    label: 'Direction',
    icon: Compass,
    pitch: 'Savoir ce qui a été dit et promis, sans refaire l’enquête.',
    headline: 'Ce qui a été promis à vos clients, retrouvé avec sa source.',
    lead: 'Une réunion d’il y a trois mois, un devis, un échange de mails. Quand un client conteste, Leon retrouve la trace et la cite. Quand rien ne répond, il le dit.',
    questions: [
      'qu’a-t-on promis à ce client en réunion le mois dernier ?',
      'le client dit que ce n’était pas dans le périmètre : qu’a-t-on écrit ?',
      'que suivait le chef de projet qui vient de partir ?',
      'type:réunion depuis:7j',
    ],
    gains: [
      {
        title: 'Une réponse citée',
        text: 'Chaque phrase renvoie à sa source : la réunion, la note, le mail. On ouvre l’original d’un clic.',
      },
      {
        title: 'Les départs ne coûtent plus la mémoire',
        text: 'Ce qu’une personne a écrit dans les outils partagés de l’équipe reste interrogeable après son départ.',
      },
      {
        title: 'Le brut, pas un résumé',
        text: 'Leon garde chaque élément tel quel. Il ne réécrit pas l’histoire, il la retrouve.',
      },
    ],
    demo: DEMOS[0] as Demo,
    tools: ['hubspot', 'outlook', 'granola', 'notion', 'asana', 'fathom'],
  },
  {
    slug: 'sales',
    label: 'Ventes',
    icon: Handshake,
    pitch: 'Arriver au rendez-vous en sachant tout ce qui a été dit.',
    headline: 'Arriver au rendez-vous en sachant tout ce qui a été dit.',
    lead: 'Notes de CRM, enregistrements d’appels, mails : avant chaque rendez-vous, l’historique du client tient en une recherche, au lieu de trois outils à fouiller.',
    questions: [
      'où en est la négociation avec ACME ?',
      'qu’a demandé ce prospect lors du dernier appel ?',
      '"renouvellement du contrat"',
      'de:karim depuis:3m',
    ],
    gains: [
      {
        title: 'Tout l’historique d’un compte',
        text: 'CRM, réunions enregistrées et mails, dans une seule liste de résultats, les plus utiles d’abord.',
      },
      {
        title: 'Les mots exacts',
        text: 'Une phrase entre guillemets retrouve l’endroit précis où elle a été écrite ou dite.',
      },
      {
        title: 'Rien à ressaisir',
        text: 'Leon relève les outils toutes les 15 minutes. Personne ne remplit de fiche pour lui.',
      },
    ],
    demo: DEMOS[0] as Demo,
    tools: ['hubspot', 'pipedrive', 'attio', 'folk', 'close', 'gong', 'leexi', 'fathom', 'outlook'],
  },
  {
    slug: 'support',
    label: 'Support client',
    icon: Headset,
    pitch: 'Savoir si un bug est connu, avec le ticket à l’appui.',
    headline: 'Ce bug est-il connu ? La réponse, avec le ticket.',
    lead: 'Conversations de support, tickets de l’équipe produit, correctifs en revue : Leon relie ce que le client écrit à ce que l’équipe sait déjà.',
    questions: [
      'ce bug d’export est-il connu ?',
      'que lui a-t-on répondu la dernière fois ?',
      'le correctif est-il livré ?',
      'type:ticket depuis:7j',
    ],
    gains: [
      {
        title: 'Le support et le produit, ensemble',
        text: 'Une conversation client et le ticket qui la règle remontent dans la même recherche.',
      },
      {
        title: 'Une réponse cohérente',
        text: 'Ce que l’équipe a déjà répondu se retrouve avant de répondre à nouveau.',
      },
      {
        title: 'Le lien vers l’original',
        text: 'Chaque résultat s’ouvre dans l’outil d’où il vient, là où on agit.',
      },
    ],
    demo: DEMOS[1] as Demo,
    tools: [
      'intercom',
      'zendesk',
      'front',
      'crisp',
      'helpscout',
      'freshdesk',
      'plain',
      'missive',
      'linear',
      'jira',
    ],
  },
  {
    slug: 'product-engineering',
    label: 'Produit et tech',
    icon: GitPullRequest,
    pitch: 'La PR, ses revues, le ticket et la discussion autour.',
    headline: 'La PR, ses revues, le ticket, et la discussion autour.',
    lead: 'Leon garde l’histoire autour du code : pourquoi un choix a été fait, qui l’a relu, ce qui reste ouvert. Votre assistant de code l’interroge par MCP, et le point du matin l’attend au démarrage.',
    questions: [
      'la PR qui a touché au jeton de rafraîchissement',
      'outil:github type:ticket',
      'pourquoi a-t-on abandonné la file Redis ?',
      'avant:2026-10-01 "migration"',
    ],
    gains: [
      {
        title: 'Le pourquoi, pas seulement le quoi',
        text: 'Revues, tickets et réunions de conception remontent avec la PR qu’ils expliquent.',
      },
      {
        title: 'Dans votre assistant',
        text: 'Le serveur MCP de Leon donne à votre assistant de code la mémoire de l’équipe, avec les mêmes droits que vous.',
      },
      {
        title: 'Le point du matin',
        text: 'Ce que vous avez fait, ce qui a bougé, ce qui reste ouvert : 250 mots, prêts au démarrage.',
      },
    ],
    demo: DEMOS[1] as Demo,
    tools: [
      'github',
      'gitlab',
      'linear',
      'jira',
      'sentry',
      'notion',
      'confluence',
      'shortcut',
      'plane',
    ],
  },
  {
    slug: 'projects',
    label: 'Chefs de projet',
    icon: KanbanSquare,
    pitch: 'Des passations qui ne dépendent plus de la mémoire d’une personne.',
    headline: 'Quand quelqu’un part, ce qu’il a promis reste.',
    lead: 'Agences, ESN, cabinets : les engagements vivent dans les réunions et les tâches. Leon les garde, et une passation ne dépend plus de la mémoire d’une seule personne.',
    questions: [
      'que suivait Thomas avant son départ ?',
      'quelles décisions ont été prises sur le lot 2 ?',
      'qu’est-ce que le client a validé ?',
      'type:réunion depuis:7j',
    ],
    gains: [
      {
        title: 'Les réunions retrouvées',
        text: 'Les transcriptions de vos outils de réunion sont gardées et cherchées comme le reste.',
      },
      {
        title: 'Les engagements tenus',
        text: 'Ce qui a été promis en réunion se retrouve à côté de la tâche qui le suit.',
      },
      {
        title: 'Une discussion par sujet',
        text: 'Ouvrez une discussion sur un projet : Leon cherche dans toutes les sources et répond en les citant.',
      },
    ],
    demo: DEMOS[2] as Demo,
    tools: [
      'asana',
      'clickup',
      'monday',
      'basecamp',
      'trello',
      'airtable',
      'miro',
      'granola',
      'fireflies',
      'tldv',
      'claap',
      'circleback',
    ],
  },
  {
    slug: 'onboarding',
    label: 'Arrivées',
    icon: DoorOpen,
    pitch: 'Les nouveaux trouvent seuls ce que l’équipe sait déjà.',
    headline: 'Un nouveau venu trouve seul ce que l’équipe sait déjà.',
    lead: 'Les premières semaines, on pose les questions que tout le monde a oubliées. Leon y répond avec les sources de l’équipe, sans mobiliser un collègue à chaque fois.',
    questions: [
      'comment déploie-t-on en production ?',
      'qui s’occupe du compte ACME ?',
      'pourquoi ce client a-t-il un tarif particulier ?',
      'budget depuis:3m',
    ],
    gains: [
      {
        title: 'Un livret d’accueil qu’on interroge',
        text: 'Pages, tickets et réunions passées répondent aux questions des premiers jours.',
      },
      {
        title: 'Le contexte d’un compte',
        text: 'Qui suit quel client, ce qui a été dit, ce qui est en cours : avant le premier rendez-vous.',
      },
      {
        title: 'Des règles de confidentialité claires',
        text: 'Par défaut, ce que lisent les outils branchés est partagé avec l’équipe, sauf une boîte mail, Google Drive, OneDrive et Slack ; Teams garde ses droits : une conversation ou un canal est visible de ses membres. Les discussions de chacun avec Leon restent à lui ; ses conversations d’IA, ses sessions de code et ses notes peuvent être lues par lui, par ceux à qui il les ouvre et, sur le site de Leon, par ses managers en remontant.',
      },
    ],
    demo: DEMOS[2] as Demo,
    tools: ['notion', 'confluence', 'github', 'linear', 'hubspot', 'outlook'],
  },
];

export const teamBySlug = (slug: string, teams: Team[]): Team | undefined =>
  teams.find((t) => t.slug === slug);

// ---------- Situations (cas d'usage concrets, docs/etudes/cas-usage-2026-10) ----------
// Seulement ce que le code fait déjà : les cas « en partie » de l'étude n'entrent pas ici.

export type Situation = {
  id: string;
  /** L'équipe dont la page montre aussi la situation. */
  team: Team['slug'];
  who: string;
  moment: string;
  title: string;
  /** Ce qu'on tape ou ce qu'on demande. */
  question: string;
  does: string;
  gain: string;
  tools: ProviderId[];
  /** Ce que Leon lit en plus des outils, sans logo (conversations d'IA, sessions de code). */
  alsoReads?: string;
};

export const SITUATIONS: Situation[] = [
  {
    id: 'reprendre',
    team: 'product-engineering',
    who: 'Développeuse, éditeur SaaS de 25 personnes',
    moment: 'Lundi, 9 h',
    title: 'Reprendre là où on s’était arrêté',
    question: 'où en étais-je sur le dépôt facturation ?',
    does: 'Vendredi, elle a laissé une migration à moitié faite. À l’ouverture de la session, le point du matin du dépôt l’attend dans son assistant de code : ce qu’elle a fait, la revue arrivée depuis, l’issue rouverte, ce qui reste ouvert.',
    gain: 'Elle et son assistant repartent du bon endroit, sans rouvrir trois onglets.',
    tools: ['github'],
    alsoReads: 'Ses sessions de code',
  },
  {
    id: 'deja-essaye',
    team: 'product-engineering',
    who: 'Développeur, startup de 12 personnes',
    moment: 'Avant de réécrire un module',
    title: 'Vérifier ce que l’équipe a déjà tranché',
    question: 'a-t-on déjà essayé de générer les PDF côté navigateur ?',
    does: 'Il demande à son assistant de code de vérifier dans Leon, par MCP. Leon retrouve la PR fermée en mars, la revue qui explique l’abandon (des accents mal rendus) et la décision notée dans Notion.',
    gain: 'L’assistant ne refait pas un chemin déjà payé, ou dit ce qui a changé depuis.',
    tools: ['github', 'linear', 'notion'],
  },
  {
    id: 'conversation-ia',
    team: 'product-engineering',
    who: 'Chef de produit, PME de 40 personnes',
    moment: 'Refaire une analyse d’il y a un mois',
    title: 'Retrouver ce qu’on a trouvé avec son assistant d’IA',
    question: 'la requête de rétention par cohorte sans les comptes de test',
    does: 'En septembre, il a mis au point la requête avec son assistant d’IA, pièges compris. La conversation, captée par l’extension, se retrouve en une recherche, à côté du ticket qui demandait la courbe. Seuls lui, ceux à qui il l’ouvre et, sur le site de Leon, ses managers peuvent la lire.',
    gain: 'La version finale, pas le premier essai qui était faux, avec le raisonnement autour.',
    tools: ['linear'],
    alsoReads: 'Ses conversations d’IA',
  },
  {
    id: 'astreinte',
    team: 'product-engineering',
    who: 'Développeuse d’astreinte, SaaS de 30 personnes',
    moment: '22 h, une erreur sur un module inconnu',
    title: 'Savoir si l’incident est déjà arrivé',
    question: 'cette erreur d’import est-elle déjà arrivée ?',
    does: 'Leon retrouve l’issue Sentry de mars, la PR qui l’avait corrigée, le ticket d’incident et le post-mortem. Le lendemain, une discussion en tire le brouillon du nouveau post-mortem.',
    gain: 'Elle applique le contournement connu au lieu de réveiller l’auteur du module.',
    tools: ['sentry', 'github', 'linear', 'notion'],
  },
  {
    id: 'renouvellement',
    team: 'sales',
    who: 'Responsable succès client, SaaS de 70 personnes',
    moment: '30 jours avant un renouvellement',
    title: 'Tout ce qui a coincé chez ce client',
    question: 'qu’est-ce qui s’est mal passé chez Nordia depuis un an ?',
    does: 'Il a repris le compte en juin. Leon croise les conversations de support, les bugs liés au client, les appels enregistrés et les notes du CRM, puis dit ce qui est corrigé, avec la date, et ce qui ne l’est pas.',
    gain: 'Il découvre les problèmes du client avant le rendez-vous, pas pendant.',
    tools: ['intercom', 'linear', 'fathom', 'hubspot'],
  },
];

// ---------- Ce que fait Leon (page Produit) ----------

export type Pillar = { id: string; kicker: string; title: string; text: string; points: string[] };

export const PILLARS: Pillar[] = [
  {
    id: 'capte',
    kicker: 'Capter',
    title: 'Il se branche sur vos outils et sur vos assistants d’IA.',
    text: `${TOOL_COUNT} outils branchables, par une clé ou un bouton de connexion, relevés toutes les 15 minutes. Les conversations avec vos assistants d’IA arrivent par l’extension du navigateur et par votre assistant de code.`,
    points: [
      'Relève toutes les 15 minutes, sans webhook',
      'Extension : consentement, un interrupteur par site, jamais en navigation privée',
      'Assistant de code : chaque session envoyée à sa fin',
    ],
  },
  {
    id: 'garde',
    kicker: 'Garder',
    title: 'Le brut, tel quel, et qui peut le voir.',
    text: 'Leon ne résume pas et ne tient pas de fiches. Il garde chaque élément tel qu’il a été écrit, avec un lien vers l’original, et masque les secrets reconnaissables avant de les stocker.',
    points: [
      'Chaque résultat s’ouvre dans son outil d’origine',
      'Discussions privées ; conversations d’IA, sessions et notes que leur auteur, ceux à qui il les ouvre et, sur le site de Leon, ses managers peuvent lire',
      'Clés d’API, jetons et mots de passe de .env masqués avant stockage',
    ],
  },
  {
    id: 'retrouve',
    kicker: 'Retrouver',
    title: 'Une recherche, toutes les sources, la réponse en tête.',
    text: 'Plein texte et sens, fusionnés, toujours après le filtre des droits. Une réponse rédigée arrive au-dessus des résultats, chaque phrase renvoyant à sa source.',
    points: [
      'Filtres écrits dans la barre : de:, outil:, type:, depuis:, avant:',
      'Les mots exacts entre guillemets',
      'Fautes de frappe tolérées dans les titres',
    ],
  },
  {
    id: 'discute',
    kicker: 'Discuter',
    title: 'Une discussion qui cite, ou qui dit « je ne sais pas ».',
    text: 'Leon cherche, lit et recoupe avant de répondre. Chaque affirmation porte sa source. Sans source, il le dit au lieu d’inventer.',
    points: [
      'Discussions privées, supprimables',
      'Le point du matin : fait, bougé, ouvert',
      'Interrogeable depuis votre assistant par MCP',
    ],
  },
];

// La syntaxe réelle de la barre de recherche (src/components/search/examples.ts).
export const SYNTAX = [
  { code: 'de:julie', text: 'ce qu’une personne a écrit' },
  { code: 'outil:github', text: 'un seul outil' },
  { code: 'type:réunion', text: 'ticket, page, mail, réunion, conversation…' },
  { code: 'depuis:7j', text: 'les 7 derniers jours, semaines ou mois' },
  { code: 'avant:2026-10-01', text: 'avant une date' },
  { code: '"phrase exacte"', text: 'les mots tels quels' },
] as const;

/** Le point du matin, tel que le rédige Leon (briefing-prompt.ts) : trois parties, 250 mots au plus. Exemple fictif. */
export const BRIEFING = [
  {
    title: 'Ce que vous avez fait',
    items: [
      { text: 'Relu et fusionné la PR de pagination de l’export PDF.', n: 1 },
      { text: 'Répondu à ACME sur le calendrier de la V2.', n: 2 },
    ],
  },
  {
    title: 'Ce qui a bougé',
    items: [
      { text: 'Sophie a ouvert le ticket de reprise des données ACME.', n: 3 },
      { text: 'Deux nouvelles conversations de support citent l’export.', n: 4 },
    ],
  },
  {
    title: 'Ce qui reste ouvert',
    items: [{ text: 'Le devis ajusté pour Verlant, promis la semaine dernière.', n: 1 }],
  },
] as const;

// ---------- Sécurité : ce qui est vrai dans le code, et ce qui ne l'est pas encore ----------

export const SECURITY_FACTS = [
  {
    title: 'Les données de chaque entreprise isolées par ligne',
    text: 'Par la sécurité par ligne de Postgres, dans une seule base, et vérifiée par des tests automatiques.',
  },
  {
    title: 'Des clés chiffrées en AES-256-GCM',
    text: 'Les clés d’API et les jetons de connexion des outils, chacun lié à sa ligne de la base.',
  },
  {
    title: 'Les droits vérifiés avant tout classement',
    text: 'Dans la recherche, dans la discussion et pour votre propre assistant. Chaque source qu’un assistant ouvre en entier est notée.',
  },
  {
    title: 'Des secrets masqués avant stockage',
    text: 'Préfixes de clés connus, clés privées, en-têtes d’autorisation, lignes de .env. Un secret écrit en toutes lettres peut encore passer.',
  },
  {
    title: 'Une extension qui demande d’abord',
    text: 'Un consentement, un interrupteur par site, une pause. Jamais de pièce jointe, rien en navigation privée.',
  },
] as const;

/** Ce que Leon ne fait pas encore : on le dit (voix « franc »). */
export const NOT_YET = [
  { title: 'SOC 2 et ISO 27001', text: 'Leon n’a aucune des deux certifications à ce jour.' },
  {
    title: 'Les droits de chaque outil, repris tels quels',
    text: 'Pour l’instant, ce que lit une connexion est visible par défaut de toute l’équipe, sauf une boîte mail (Outlook, Gmail), Google Drive, OneDrive / SharePoint et Slack, qui peuvent être lus par qui les branche, par ceux à qui il les ouvre et, sur le site de Leon, par ses managers en remontant. Teams est le premier outil dont Leon reprend les droits : une conversation, un canal ou une réunion est visible des collègues qui en sont membres.',
  },
  { title: 'L’export des données', text: 'Pas encore d’export des données d’un espace.' },
] as const;

// ---------- Tarifs (proposition de docs/etudes/founder-pme-2026-10/pricing.md, pas encore arrêtée) ----------

export const PLANS = [
  {
    id: 'pilote',
    name: 'Pilote',
    price: 'Gratuit',
    unit: 'pour une équipe',
    text: 'Une équipe qui essaie Leon sur ses vrais outils.',
    billing: 'Aucune : le pilote est gratuit.',
  },
  {
    id: 'equipe',
    name: 'Équipe',
    price: '25 €',
    unit: 'HT par utilisateur actif et par mois',
    text: 'Toute l’entreprise, sans limite de taille.',
    billing: 'Pas encore en place : le prix est une proposition. Sans engagement.',
  },
  {
    id: 'dediee',
    name: 'Dédiée',
    price: 'Sur devis',
    unit: 'selon vos besoins',
    text: 'Les entreprises qui veulent leur propre instance.',
    billing: 'Sur devis.',
  },
] as const;

export const FAQ = [
  {
    q: 'Faut-il changer d’outils ?',
    a: `Non, s’ils sont parmi les ${TOOL_COUNT} connecteurs : Leon s’y branche par une clé d’API ou un bouton de connexion, et relève ce qui change toutes les 15 minutes.`,
  },
  {
    q: 'Qui voit quoi ?',
    a: 'Par défaut, ce que lit une connexion est visible de toute l’équipe, comme dans un outil partagé, sauf une boîte mail (Outlook, Gmail), Google Drive, OneDrive / SharePoint et Slack, qui peuvent être lus par qui les branche, par ceux à qui il les ouvre et, sur le site de Leon, par ses managers en remontant. Teams garde ses droits : une conversation, un canal ou une réunion est visible des collègues qui en sont membres, même s’ils n’ont pas branché Teams, et, sur le site de Leon, de leurs managers en remontant ; un canal standard d’une équipe publique, de toute l’équipe. Les conversations captées avec vos assistants d’IA, vos sessions de code et vos notes peuvent être lues par vous, par ceux à qui vous les ouvrez et, sur le site de Leon, par vos managers en remontant ; vos discussions avec Leon, par vous seul. Un propriétaire ou un administrateur choisit le manager de chacun : un administrateur peut donc se nommer manager de quelqu’un, ou placer un invité sous lui, et lire alors ce que cette personne ne partage pas.',
  },
  {
    q: 'Et quand Leon ne sait pas ?',
    a: 'Il le dit. Chaque affirmation d’une réponse renvoie à sa source ; sans source, la réponse est « je ne sais pas », pas une supposition.',
  },
  {
    q: 'Leon résume-t-il nos documents ?',
    a: 'Non. Il garde le brut, tel qu’il a été écrit, et l’indexe pour le retrouver. Les réponses citent ce brut, avec un lien vers l’original.',
  },
  {
    q: 'Peut-on l’interroger depuis un assistant d’IA ?',
    a: 'Oui, par MCP : collez l’adresse dans votre assistant, autorisez-le dans Leon, et révoquez-le dans les réglages. L’assistant voit ce que vous voyez, rien de plus.',
  },
  {
    q: 'Qu’est-ce qu’un utilisateur actif ?',
    a: 'Une personne qui s’est servie de Leon dans le mois. Un compte resté inactif ne serait pas compté, quand la facturation sera en place.',
  },
] as const;

// ---------- English ----------
// Le même site en anglais : une réécriture, pas une traduction mot à mot, avec les mêmes faits. Les filtres sont les
// alias anglais que la recherche lit (from:, tool:, type:meeting, since:7d, before:). Exemples tout aussi fictifs.

/** Le type d'une table française `as const`, chaînes élargies : même forme, même nombre d'entrées. */
// ---------- Les droits (accueil, règle 3) : la même question, deux personnes ----------

/** Julie a branché sa boîte mail (privée) ; Sophie non : sa réponse ne contient jamais le mail. */
export const RIGHTS: Demo[] = [
  {
    id: 'julie',
    tab: 'Julie',
    query: 'ACME a-t-il accepté la nouvelle date de reprise ?',
    answer:
      'Oui. Dana a confirmé le **2 déc.** par mail ce matin [1]. Le ticket de reprise a été déplacé au **2 déc.** [2].',
    sources: [
      {
        tool: 'gmail',
        kind: 'Mail',
        title: 'Re: calendrier de la V2',
        author: 'Dana Whitfield',
        date: '27 oct.',
        excerpt:
          'Bonjour Julie, c’est bon pour nous : on part sur le **2 décembre** pour la reprise.',
        private: true,
      },
      {
        tool: 'linear',
        kind: 'Ticket',
        title: 'ACME : reprise des données',
        author: 'Sophie Laurent',
        date: '27 oct.',
        excerpt: 'Échéance déplacée au **2 déc.**, en attente du fichier d’export du client.',
      },
    ],
  },
  {
    id: 'sophie',
    tab: 'Sophie',
    query: 'ACME a-t-il accepté la nouvelle date de reprise ?',
    answer:
      'Le ticket de reprise a été déplacé au **2 déc.** [1]. Aucune source ne dit qu’ACME a accepté cette date.',
    sources: [
      {
        tool: 'linear',
        kind: 'Ticket',
        title: 'ACME : reprise des données',
        author: 'Sophie Laurent',
        date: '27 oct.',
        excerpt: 'Échéance déplacée au **2 déc.**, en attente du fichier d’export du client.',
      },
    ],
  },
];

/** Ce que Leon lit de chaque outil (d'après l'aide de chaque catalogue de connecteur, côté serveur). */
export const READS: Record<ProviderId, string> = {
  gmail: 'Les fils de mails. Promotions, Réseaux sociaux, brouillons et spam sont laissés de côté.',
  outlook:
    'La boîte de réception, les éléments envoyés et l’agenda. Votre admin Microsoft accepte Leon une fois pour l’entreprise.',
  teams:
    'Les messages des canaux de vos équipes, privés et partagés compris, dès qu’ils arrivent. Votre admin Microsoft accepte Leon une fois pour l’entreprise.',
  teamschats:
    'Vos conversations Teams, dès qu’un message arrive, et les transcriptions des réunions Teams de votre agenda. Votre admin Microsoft accepte Leon une fois pour l’entreprise.',
  slack:
    'Les messages des canaux que votre compte Slack peut voir. Jamais les messages privés ni les conversations de groupe.',
  whatsapp:
    'Les conversations de votre numéro WhatsApp Business avec vos clients, dès qu’un message arrive, et jusqu’à 6 mois d’historique de l’appli WhatsApp Business. Jamais un WhatsApp personnel.',
  drive:
    'Documents, présentations et feuilles Google, fichiers PDF, Word, Excel, PowerPoint et texte.',
  onedrive:
    'Votre OneDrive et les bibliothèques des sites SharePoint que vous pouvez ouvrir : fichiers PDF, Word, Excel, PowerPoint et texte.',
  granola: 'Les réunions : la transcription, ou le résumé quand il n’y en a pas.',
  fathom:
    'Les réunions que le titulaire de la clé a enregistrées ou reçues en partage, dès qu’elles sont prêtes et sans réglage : la transcription, le résumé et les actions à mener.',
  fireflies: 'Les réunions transcrites auxquelles le titulaire de la clé a accès.',
  tldv: 'Les réunions auxquelles le titulaire de la clé a assisté, avec leur transcription.',
  circleback: 'Les réunions du titulaire de la clé, pas celles qu’on lui a seulement partagées.',
  claap: 'Les enregistrements, réunions et captures que la clé peut voir, avec leur transcription.',
  leexi: 'Les appels, avec ce qu’a dit chaque interlocuteur.',
  gong: 'Les appels, avec leurs participants et leur transcription.',
  notion: 'Les pages, bloc par bloc, et leurs commentaires non résolus.',
  jira: 'Les tickets et leurs commentaires.',
  confluence: 'Les pages et leurs commentaires de bas de page.',
  asana: 'Les tâches, avec leur description et leurs commentaires.',
  clickup: 'Les tâches, fermées comprises, et leurs commentaires.',
  trello: 'Les cartes de vos tableaux ouverts, avec leurs commentaires.',
  monday: 'Les éléments et leurs mises à jour, sur les tableaux que vous voyez.',
  shortcut: 'Les stories et leurs commentaires.',
  plane: 'Les éléments de travail et leurs commentaires. Archivés et brouillons sont ignorés.',
  airtable: 'Les enregistrements, avec leur texte et leurs commentaires.',
  basecamp: 'Les messages, documents et commentaires.',
  miro: 'Le texte de vos tableaux : notes, formes, cartes, cadres et documents. Jamais les images.',
  productboard: 'Les notes. Les notes archivées sont ignorées.',
  github:
    'Issues et pull requests, avec commentaires et revues, dans les dépôts d’équipe choisis par un admin.',
  gitlab:
    'Issues et merge requests de 20 projets au plus : vos plus actifs (un clic) ou ceux que vous indiquez (clé d’API).',
  linear: 'Les tickets et leurs commentaires.',
  sentry: 'Les issues. Ni les traces d’appel ni les données d’événement.',
  hubspot:
    'Notes, appels, réunions et mails, avec l’entreprise, la transaction ou le contact liés.',
  attio: 'Les notes et les fils de commentaires.',
  folk: 'Les notes publiques sur les contacts et les entreprises. Les notes privées ne sont pas lues.',
  pipedrive: 'Les notes et activités que voit votre compte.',
  close: 'Notes, appels avec leur transcription, mails, SMS et messages WhatsApp de vos prospects.',
  intercom: 'Les conversations, avec leurs messages et leurs notes internes.',
  zendesk: 'Les tickets et leurs commentaires, notes internes comprises.',
  freshdesk: 'Les tickets, avec leurs réponses et leurs notes internes.',
  helpscout: 'Les conversations.',
  front:
    'Les conversations, avec leurs messages et commentaires. Les boîtes personnelles seulement si le jeton les couvre et si leur titulaire l’accepte.',
  plain: 'Les fils et leurs messages.',
  crisp: 'Les conversations du site, avec leurs messages et leurs notes internes.',
  missive:
    'Les conversations d’équipe, avec leurs messages et commentaires. Pas vos mails personnels.',
};

type Twin<T> = T extends string ? string : { readonly [K in keyof T]: Twin<T[K]> };

const NAV_LINKS_EN: Twin<typeof NAV_LINKS> = [
  { href: '/product', label: 'Product' },
  { href: '/use-cases', label: 'Use cases' },
  { href: '/connectors', label: 'Connectors' },
  { href: '/security', label: 'Security' },
  { href: '/pricing', label: 'Pricing' },
  { href: '/documentation', label: 'Documentation' },
];

const TAGLINES_EN: Twin<typeof TAGLINES> = {
  hero: 'Know exactly what you promised. Source included.',
  source: 'Every answer, cited.',
  depart: 'People leave. Their commitments stay on record.',
  dit: 'Everything your team said, on record.',
  pitch: 'Every client commitment, found with its source. When the record is silent, Leon says so.',
};

const DEMOS_EN: Demo[] = [
  {
    id: 'promesse',
    tab: 'A client commitment',
    query: 'what did we promise ACME for V2?',
    answer:
      'At the Oct 3 monthly check-in, Julie committed to delivering V2 on **Nov 15** [1]. The signed quote confirms the date but excludes the **data migration** [2], and the migration ticket is still open [3].',
    sources: [
      {
        tool: 'granola',
        kind: 'Meeting',
        title: 'ACME monthly check-in',
        author: 'Julie Martin',
        date: 'Oct 3, 2026',
        excerpt: '“We can **commit to November 15** for V2, history migration excluded.”',
      },
      {
        tool: 'hubspot',
        kind: 'Note',
        title: 'Signed V2 quote',
        author: 'Karim Benali',
        date: 'Oct 7, 2026',
        excerpt: 'Delivery on **11/15/2026**. The **data migration** is quoted separately.',
      },
      {
        tool: 'linear',
        kind: 'Ticket',
        title: 'ACME: data migration',
        author: 'Sophie Laurent',
        date: 'Oct 21, 2026',
        excerpt: 'Blocked on the client’s **export file**. Status: Todo.',
      },
    ],
  },
  {
    id: 'bug',
    tab: 'A known bug',
    query: 'is this PDF export bug already known?',
    answer:
      'Yes. Three customers have reported it since Monday [1]. Engineering reproduced it **past 50 lines** [2], and the fix is in review [3].',
    sources: [
      {
        tool: 'intercom',
        kind: 'Conversation',
        title: 'Empty PDF export',
        author: 'Support',
        date: 'Oct 20, 2026',
        excerpt: 'The customer gets a **blank PDF** when exporting the October invoice.',
      },
      {
        tool: 'linear',
        kind: 'Ticket',
        title: 'PDF export: blank page past 50 lines',
        author: 'Thomas Girard',
        date: 'Oct 21, 2026',
        excerpt: 'Reproduced: **past 50 lines**, rendering stops without an error.',
      },
      {
        tool: 'github',
        kind: 'PR',
        title: 'fix(export): paginate PDF rendering',
        author: 'Thomas Girard',
        date: 'Oct 22, 2026',
        excerpt: 'Renders **page by page** instead of in one pass. Review requested.',
      },
    ],
  },
  {
    id: 'depart',
    tab: 'A departure',
    query: 'what was Thomas working on before he left?',
    answer:
      'Thomas left two open items: the **Nordia dashboard redesign**, due at the end of November [1], and the **revised quote** for Verlant, promised for last week [2]. His handover notes and **open items** are in Notion [3].',
    sources: [
      {
        tool: 'asana',
        kind: 'Task',
        title: 'Nordia: dashboard redesign',
        author: 'Thomas Girard',
        date: 'Oct 14, 2026',
        excerpt: 'Due **Nov 28**. Mockups approved by the client on Oct 9.',
      },
      {
        tool: 'fireflies',
        kind: 'Meeting',
        title: 'Verlant: quote review',
        author: 'Thomas Girard',
        date: 'Oct 10, 2026',
        excerpt: '“I’ll **send you the revised quote** by the end of next week.”',
      },
      {
        tool: 'notion',
        kind: 'Page',
        title: 'Handover: Thomas’s accounts',
        author: 'Thomas Girard',
        date: 'Oct 17, 2026',
        excerpt: 'Contacts, access and **open items**, account by account.',
      },
    ],
  },
  {
    id: 'inconnu',
    tab: 'No source',
    query: 'what price did we give Verlant in 2024?',
    answer:
      'I don’t know. No source on record mentions a price agreed with Verlant in 2024. The **first quote** on record dates from March 2025 [1].',
    unknown: true,
    sources: [
      {
        tool: 'pipedrive',
        kind: 'Note',
        title: 'Verlant: first quote',
        author: 'Karim Benali',
        date: 'Mar 12, 2025',
        excerpt: 'First quote sent at **list price**, no discount.',
      },
    ],
  },
];

const TEAMS_EN: Team[] = [
  {
    slug: 'leadership',
    label: 'Leadership',
    icon: Compass,
    pitch: 'Every commitment made to a client, with the source to back it.',
    headline: 'Know exactly what you promised. Source included.',
    lead: 'A meeting three months ago, a signed quote, an email thread. When a client disputes scope, Leon retrieves the record and cites it. When there is no record, it says so.',
    questions: [
      'what did we promise this client in last month’s meeting?',
      'the client says it was out of scope: what did we write?',
      'what was the project manager who just left working on?',
      'type:meeting since:7d',
    ],
    gains: [
      {
        title: 'Cited answers',
        text: 'Every sentence links to the meeting, note or email it comes from. One click opens the original.',
      },
      {
        title: 'Departures without data loss',
        text: 'Anything a person wrote in the team’s shared tools stays searchable after they leave.',
      },
      {
        title: 'The original wording',
        text: 'Leon stores every item verbatim, so you quote what was actually said.',
      },
    ],
    demo: DEMOS_EN[0] as Demo,
    tools: ['hubspot', 'outlook', 'granola', 'notion', 'asana', 'fathom'],
  },
  {
    slug: 'sales',
    label: 'Sales',
    icon: Handshake,
    pitch: 'Walk into every meeting with the full account history.',
    headline: 'Walk into every meeting with the full account history.',
    lead: 'CRM notes, call recordings, email. Before each meeting, the account history is one search away instead of spread across three tools.',
    questions: [
      'where are we in the ACME negotiation?',
      'what did this prospect ask on the last call?',
      '"contract renewal"',
      'from:karim since:3mo',
    ],
    gains: [
      {
        title: 'One view of the account',
        text: 'CRM records, call transcripts and email in a single ranked result list.',
      },
      {
        title: 'Exact wording',
        text: 'Put a phrase in quotes to find exactly where it was written or said.',
      },
      {
        title: 'Synced every 15 minutes',
        text: 'Leon pulls from your tools on its own. Nobody updates a record for it.',
      },
    ],
    demo: DEMOS_EN[0] as Demo,
    tools: ['hubspot', 'pipedrive', 'attio', 'folk', 'close', 'gong', 'leexi', 'fathom', 'outlook'],
  },
  {
    slug: 'support',
    label: 'Customer support',
    icon: Headset,
    pitch: 'Know whether a bug is already known, with the ticket to prove it.',
    headline: 'Known bug or new one? The answer comes with the ticket.',
    lead: 'Support conversations, engineering tickets, fixes in review. Leon links what a customer reports to what the team already knows.',
    questions: [
      'is this export bug already known?',
      'what did we tell them last time?',
      'has the fix shipped?',
      'type:ticket since:7d',
    ],
    gains: [
      {
        title: 'Support and engineering in one search',
        text: 'The customer conversation and the ticket that fixes it come back in the same results.',
      },
      {
        title: 'Consistent replies',
        text: 'See what the team already told the customer before you reply again.',
      },
      {
        title: 'Deep links to the source',
        text: 'Every result opens in its original tool, where you can act on it.',
      },
    ],
    demo: DEMOS_EN[1] as Demo,
    tools: [
      'intercom',
      'zendesk',
      'front',
      'crisp',
      'helpscout',
      'freshdesk',
      'plain',
      'missive',
      'linear',
      'jira',
    ],
  },
  {
    slug: 'product-engineering',
    label: 'Product and engineering',
    icon: GitPullRequest,
    pitch: 'The PR, its reviews, the ticket and the discussion behind it.',
    headline: 'The PR, its reviews, the ticket, and the discussion behind it.',
    lead: 'Leon indexes the history around your code: why a decision was made, who reviewed it, what is still open. Your coding assistant queries it over MCP and opens each session with the morning briefing.',
    questions: [
      'the PR that changed the refresh token',
      'tool:github type:ticket',
      'why did we drop the Redis queue?',
      'before:2026-10-01 "migration"',
    ],
    gains: [
      {
        title: 'The why behind every change',
        text: 'Reviews, tickets and design meetings surface next to the PR they explain.',
      },
      {
        title: 'Native to your assistant',
        text: 'Leon’s MCP server gives your coding assistant the team’s history, scoped to your permissions.',
      },
      {
        title: 'The morning briefing',
        text: 'What you did, what changed, what is still open: 250 words, ready when your session starts.',
      },
    ],
    demo: DEMOS_EN[1] as Demo,
    tools: [
      'github',
      'gitlab',
      'linear',
      'jira',
      'sentry',
      'notion',
      'confluence',
      'shortcut',
      'plane',
    ],
  },
  {
    slug: 'projects',
    label: 'Project managers',
    icon: KanbanSquare,
    pitch: 'Handovers that don’t depend on one person’s memory.',
    headline: 'People leave. Their commitments stay on record.',
    lead: 'Agencies, IT services firms, consultancies: commitments are made in meetings and tracked in tasks. Leon indexes both, so a handover no longer depends on what one person remembers.',
    questions: [
      'what was Thomas working on before he left?',
      'what was decided about phase 2?',
      'what did the client sign off on?',
      'type:meeting since:7d',
    ],
    gains: [
      {
        title: 'Searchable meetings',
        text: 'Transcripts from your meeting recorders are indexed and searched like everything else.',
      },
      {
        title: 'Commitments tracked',
        text: 'A promise made in a meeting surfaces next to the task that tracks it.',
      },
      {
        title: 'One chat per project',
        text: 'Open a chat about a project: Leon searches every source and answers with citations.',
      },
    ],
    demo: DEMOS_EN[2] as Demo,
    tools: [
      'asana',
      'clickup',
      'monday',
      'basecamp',
      'trello',
      'airtable',
      'miro',
      'granola',
      'fireflies',
      'tldv',
      'claap',
      'circleback',
    ],
  },
  {
    slug: 'onboarding',
    label: 'New hires',
    icon: DoorOpen,
    pitch: 'New hires get up to speed without interrupting the team.',
    headline: 'New hires get up to speed without interrupting the team.',
    lead: 'In the first weeks, new people ask the questions everyone else stopped asking. Leon answers them from the team’s own sources, without pulling a colleague off their work.',
    questions: [
      'how do we deploy to production?',
      'who handles the ACME account?',
      'why does this client have special pricing?',
      'budget since:3mo',
    ],
    gains: [
      {
        title: 'A handbook that answers back',
        text: 'Docs, tickets and past meetings answer the first-week questions.',
      },
      {
        title: 'Account context up front',
        text: 'Who owns which client, what was said, what is in progress: before the first meeting.',
      },
      {
        title: 'Clear privacy rules',
        text: 'By default, content from connections is visible to the team, except email, Google Drive, OneDrive and Slack; Teams keeps its own permissions: a chat or channel is visible to its members. Each person’s chats with Leon stay theirs; their AI conversations, coding sessions and notes can be read by them, by the people they open them to and, on the Leon website, by the managers above them.',
      },
    ],
    demo: DEMOS_EN[2] as Demo,
    tools: ['notion', 'confluence', 'github', 'linear', 'hubspot', 'outlook'],
  },
];

const SITUATIONS_EN: Situation[] = [
  {
    id: 'reprendre',
    team: 'product-engineering',
    who: 'Developer, 25-person SaaS company',
    moment: 'Monday, 9 a.m.',
    title: 'Resume where you left off',
    question: 'where was I on the billing repo?',
    does: 'She left a migration half done on Friday. When her session starts, the repo’s morning briefing is already in her coding assistant: what she did, the review that came in since, the reopened issue, what is still open.',
    gain: 'She and her assistant start from the right place, without reopening three tabs.',
    tools: ['github'],
    alsoReads: 'Her coding sessions',
  },
  {
    id: 'deja-essaye',
    team: 'product-engineering',
    who: 'Developer, 12-person startup',
    moment: 'Before rewriting a module',
    title: 'Check what the team already decided',
    question: 'have we already tried generating PDFs in the browser?',
    does: 'He has his coding assistant query Leon over MCP. Leon returns the PR closed in March, the review explaining why it was dropped (broken rendering of accented characters) and the decision record in Notion.',
    gain: 'The assistant doesn’t repeat a dead end the team already paid for, or it flags what has changed since.',
    tools: ['github', 'linear', 'notion'],
  },
  {
    id: 'conversation-ia',
    team: 'product-engineering',
    who: 'Product manager, 40-person company',
    moment: 'Rerunning an analysis from last month',
    title: 'Retrieve what you worked out with your AI assistant',
    question: 'the cohort retention query without the test accounts',
    does: 'In September he built the query with his AI assistant, edge cases included. The conversation, captured by the extension, comes back in one search next to the ticket that requested the chart. Only he, the people he opens it to and, on the Leon website, his managers can read it.',
    gain: 'The final, corrected query, with the reasoning that led to it.',
    tools: ['linear'],
    alsoReads: 'His AI conversations',
  },
  {
    id: 'astreinte',
    team: 'product-engineering',
    who: 'On-call developer, 30-person SaaS company',
    moment: '10 p.m., an error in an unfamiliar module',
    title: 'Find out whether the incident has happened before',
    question: 'has this import error happened before?',
    does: 'Leon returns the Sentry issue from March, the PR that fixed it, the incident ticket and the postmortem. The next day, a chat turns them into a first draft of the new postmortem.',
    gain: 'She applies the known workaround instead of paging the module’s author.',
    tools: ['sentry', 'github', 'linear', 'notion'],
  },
  {
    id: 'renouvellement',
    team: 'sales',
    who: 'Customer success manager, 70-person SaaS company',
    moment: '30 days before a renewal',
    title: 'Everything that went wrong with this account',
    question: 'what went wrong with Nordia over the past year?',
    does: 'He inherited the account in June. Leon cross-references support conversations, bugs linked to the client, recorded calls and CRM notes, then reports what is fixed, with dates, and what is not.',
    gain: 'He walks into the renewal meeting already knowing every complaint on record.',
    tools: ['intercom', 'linear', 'fathom', 'hubspot'],
  },
];

const PILLARS_EN: Pillar[] = [
  {
    id: 'capte',
    kicker: 'Capture',
    title: 'Connects to your tools and AI assistants.',
    text: `${TOOL_COUNT} connectors over OAuth or an API key, synced incrementally every 15 minutes. AI conversations arrive through the browser extension and a coding-assistant hook.`,
    points: [
      'Polls each tool every 15 minutes; nothing to set up on the vendor side',
      'Extension: explicit consent, per-site toggle, paused in private windows',
      'Coding assistant: each session captured when it ends',
    ],
  },
  {
    id: 'garde',
    kicker: 'Store',
    title: 'Stores the originals, with access rules attached.',
    text: 'Leon stores each item verbatim, with a link to the original. Recognizable secrets are redacted before anything is stored.',
    points: [
      'Every result opens in its source tool',
      'Private chats; AI conversations, sessions and notes that can be read by their author, by the people they open them to and, on the Leon website, by their managers',
      'API keys, tokens and .env secrets redacted before storage',
    ],
  },
  {
    id: 'retrouve',
    kicker: 'Search',
    title: 'Hybrid search across every source, with the answer on top.',
    text: 'Postgres full-text and vector search run side by side and are merged with reciprocal rank fusion, always after the permission filter. A generated answer sits above the results, every sentence cited.',
    points: [
      'Inline filters: from:, tool:, type:, since:, before:',
      'Exact-phrase matching in quotes',
      'Typo-tolerant title matching',
    ],
  },
  {
    id: 'discute',
    kicker: 'Chat',
    title: 'Chat that cites its sources, or says it doesn’t know.',
    text: 'Leon searches, reads and cross-checks sources before it answers. Every claim is cited. When the sources fall short, it says so instead of guessing.',
    points: [
      'Private chats you can delete',
      'Morning briefing: done, changed, still open',
      'Available to any MCP client',
    ],
  },
];

const SYNTAX_EN: Twin<typeof SYNTAX> = [
  { code: 'from:julie', text: 'written by one person' },
  { code: 'tool:github', text: 'one connector only' },
  { code: 'type:meeting', text: 'ticket, page, email, meeting, conversation…' },
  { code: 'since:7d', text: 'last 7 days; also weeks or months' },
  { code: 'before:2026-10-01', text: 'before a date' },
  { code: '"exact phrase"', text: 'exact match' },
];

const BRIEFING_EN: Twin<typeof BRIEFING> = [
  {
    title: 'What you did',
    items: [
      { text: 'Reviewed and merged the PDF export pagination PR.', n: 1 },
      { text: 'Replied to ACME about the V2 timeline.', n: 2 },
    ],
  },
  {
    title: 'What changed',
    items: [
      { text: 'Sophie opened the ACME data migration ticket.', n: 3 },
      { text: 'Two new support conversations mention the export bug.', n: 4 },
    ],
  },
  {
    title: 'Still open',
    items: [{ text: 'The revised Verlant quote, promised last week.', n: 1 }],
  },
];

const SECURITY_FACTS_EN: Twin<typeof SECURITY_FACTS> = [
  {
    title: 'Each company’s data isolated with row-level security',
    text: 'Enforced by Postgres itself, in a single database, and covered by automated tests.',
  },
  {
    title: 'Credentials encrypted with AES-256-GCM',
    text: 'API keys and OAuth tokens, each bound to its database row.',
  },
  {
    title: 'Permissions checked before anything is ranked',
    text: 'In search, in chat and for your own assistant. Every source an assistant opens in full is logged.',
  },
  {
    title: 'Secrets masked before storage',
    text: 'Known key prefixes, private keys, authorization headers, .env lines. A secret written in plain prose can still slip through.',
  },
  {
    title: 'A browser extension that asks first',
    text: 'Consent, a switch per site, a pause button. No attachments, nothing in private windows.',
  },
];

const NOT_YET_EN: Twin<typeof NOT_YET> = [
  { title: 'SOC 2 and ISO 27001', text: 'Leon holds neither certification today.' },
  {
    title: 'Mirroring each tool’s own permissions',
    text: 'For now a connection’s content is shared with the whole team by default, except email (Outlook, Gmail), Google Drive, OneDrive / SharePoint and Slack, which can be read by whoever connects them, by the people they open them to and, on the Leon website, by the managers above them. Teams is the first tool whose permissions Leon carries over: a chat, channel or meeting is visible to the colleagues who are members of it.',
  },
  { title: 'Data export', text: 'No export of a workspace’s data yet.' },
];

const PLANS_EN: Twin<typeof PLANS> = [
  {
    id: 'pilote',
    name: 'Pilot',
    price: 'Free',
    unit: 'for one team',
    text: 'One team, trying Leon on its real tools.',
    billing: 'None. The pilot is free.',
  },
  {
    id: 'equipe',
    name: 'Team',
    price: '€25',
    unit: 'per active user per month, excl. VAT',
    text: 'The whole company. No team size limit.',
    billing: 'Not in place yet: the price is a proposal. No commitment.',
  },
  {
    id: 'dediee',
    name: 'Dedicated',
    price: 'Custom',
    unit: 'quoted to your requirements',
    text: 'Companies that need their own instance.',
    billing: 'By quote.',
  },
];

const FAQ_EN: Twin<typeof FAQ> = [
  {
    q: 'Do we need to switch tools?',
    a: `No, as long as they are among the ${TOOL_COUNT} supported connectors. Leon connects over OAuth or an API key and syncs changes every 15 minutes.`,
  },
  {
    q: 'Who can see what?',
    a: 'By default, content from a connection is shared with the whole team, as in a shared tool, except email (Outlook, Gmail), Google Drive, OneDrive / SharePoint and Slack, which can be read by whoever connects them, by the people they open them to and, on the Leon website, by the managers above them. Teams keeps its own permissions: a chat, channel or meeting is visible to the colleagues who are members of it, even if they haven’t connected Teams, and, on the Leon website, to the managers above them; a standard channel of a public team, to the whole team. AI assistant conversations, coding sessions and notes can be read by you, by the people you open them to and, on the Leon website, by the managers above you; your chats with Leon, by you alone. An owner or an admin chooses each person’s manager: an admin can therefore make themselves someone’s manager, or place someone they invite under them, and then read what that person doesn’t share.',
  },
  {
    q: 'What happens when Leon doesn’t know?',
    a: 'It says so. Every claim in an answer is cited. Without a source, the answer is “I don’t know.”',
  },
  {
    q: 'Does Leon summarize our documents?',
    a: 'No. It stores the original text verbatim and indexes it for search. Each claim in an answer cites that text, with a link to the original.',
  },
  {
    q: 'Can our AI assistant query Leon?',
    a: 'Yes, over MCP: paste the address into your assistant, authorize it in Leon, and revoke it in Settings. The assistant is limited to what you can see.',
  },
  {
    q: 'What counts as an active user?',
    a: 'Anyone who used Leon during the month. Inactive accounts would not be counted, once billing is in place.',
  },
];

// ---------- Choix de la langue ----------

const RIGHTS_EN: Demo[] = [
  {
    id: 'julie',
    tab: 'Julie',
    query: 'Did ACME accept the new migration date?',
    answer:
      'Yes. Dana confirmed **Dec 2** by email this morning [1]. The migration ticket was moved to **Dec 2** [2].',
    sources: [
      {
        tool: 'gmail',
        kind: 'Email',
        title: 'Re: V2 timeline',
        author: 'Dana Whitfield',
        date: 'Oct 27',
        excerpt: 'Hi Julie, that works for us: let’s go with **December 2** for the migration.',
        private: true,
      },
      {
        tool: 'linear',
        kind: 'Ticket',
        title: 'ACME: data migration',
        author: 'Sophie Laurent',
        date: 'Oct 27',
        excerpt: 'Due date moved to **Dec 2**, waiting on the client’s export file.',
      },
    ],
  },
  {
    id: 'sophie',
    tab: 'Sophie',
    query: 'Did ACME accept the new migration date?',
    answer:
      'The migration ticket was moved to **Dec 2** [1]. Nothing on record says ACME accepted it.',
    sources: [
      {
        tool: 'linear',
        kind: 'Ticket',
        title: 'ACME: data migration',
        author: 'Sophie Laurent',
        date: 'Oct 27',
        excerpt: 'Due date moved to **Dec 2**, waiting on the client’s export file.',
      },
    ],
  },
];

const READS_EN: Record<ProviderId, string> = {
  gmail: 'Email threads. Promotions, Social, drafts and spam are left out.',
  outlook:
    'Inbox, sent items and calendar. Your Microsoft admin approves Leon once for the company.',
  teams:
    'Messages from the channels of your teams, private and shared ones included, as they arrive. Your Microsoft admin approves Leon once for the company.',
  teamschats:
    'Your Teams chats, as messages arrive, and the transcripts of the Teams meetings in your calendar. Your Microsoft admin approves Leon once for the company.',
  slack:
    'Messages from the channels your Slack account can see. Never direct messages or group chats.',
  whatsapp:
    'The conversations of your WhatsApp Business number with your customers, as messages arrive, and up to 6 months of history from the WhatsApp Business app. Never a personal WhatsApp.',
  drive:
    'Google documents, presentations and spreadsheets, PDF, Word, Excel, PowerPoint and text files.',
  onedrive:
    'Your OneDrive and the document libraries of the SharePoint sites you can open: PDF, Word, Excel, PowerPoint and text files.',
  granola: 'Meetings: the transcript, or the summary when there is none.',
  fathom:
    'Meetings the key’s owner recorded or was shared, as soon as they’re ready and with no setup: the transcript, the summary and the action items.',
  fireflies: 'Transcribed meetings the key’s owner has access to.',
  tldv: 'Meetings the key’s owner attended, with their transcript.',
  circleback: 'Meetings of the key’s owner, not those only shared with them.',
  claap: 'The recordings, meetings and captures the key can see, with their transcript.',
  leexi: 'Calls, with what each speaker said.',
  gong: 'Calls, with their participants and transcript.',
  notion: 'Pages, block by block, and their unresolved comments.',
  jira: 'Issues and their comments.',
  confluence: 'Pages and their footer comments.',
  asana: 'Tasks, with their description and comments.',
  clickup: 'Tasks, closed ones included, and their comments.',
  trello: 'Cards on your open boards, with their comments.',
  monday: 'Items and their updates, on the boards you see.',
  shortcut: 'Stories and their comments.',
  plane: 'Work items and their comments. Archived items and drafts are skipped.',
  airtable: 'Records, with their text and comments.',
  basecamp: 'Messages, documents and comments.',
  miro: 'The text on your boards: sticky notes, shapes, cards, frames and documents. Never images.',
  productboard: 'Notes. Archived notes are skipped.',
  github:
    'Issues and pull requests, with comments and reviews, in the team repositories an admin chose.',
  gitlab:
    'Issues and merge requests of up to 20 projects: your most active ones (one click) or the ones you list (API key).',
  linear: 'Issues and their comments.',
  sentry: 'Issues. Neither stack traces nor event data.',
  hubspot:
    'Notes, calls, meetings and emails, with the company, deal or contact they are linked to.',
  attio: 'Notes and comment threads.',
  folk: 'Public notes on contacts and companies. Private notes are not read.',
  pipedrive: 'The notes and activities your account sees.',
  close: 'Notes, calls with their transcripts, emails, SMS and WhatsApp messages of your leads.',
  intercom: 'Conversations, with their messages and internal notes.',
  zendesk: 'Tickets and their comments, internal notes included.',
  freshdesk: 'Tickets, with their replies and internal notes.',
  helpscout: 'Conversations.',
  front:
    'Conversations, with their messages and comments. Personal inboxes only if the token covers them and their owner allows it.',
  plain: 'Threads and their messages.',
  crisp: 'The website’s conversations, with their messages and internal notes.',
  missive: 'Team conversations, with their messages and comments. Not your personal email.',
};

export type SiteContent = {
  navLinks: Twin<typeof NAV_LINKS>;
  taglines: Twin<typeof TAGLINES>;
  familyLabels: Record<ProviderFamily, string>;
  toolGroups: ToolGroup[];
  demos: Demo[];
  teams: Team[];
  situations: Situation[];
  pillars: Pillar[];
  syntax: Twin<typeof SYNTAX>;
  briefing: Twin<typeof BRIEFING>;
  securityFacts: Twin<typeof SECURITY_FACTS>;
  notYet: Twin<typeof NOT_YET>;
  plans: Twin<typeof PLANS>;
  faq: Twin<typeof FAQ>;
  rights: Demo[];
  reads: Record<ProviderId, string>;
};

export const CONTENT_FR: SiteContent = {
  navLinks: NAV_LINKS,
  taglines: TAGLINES,
  familyLabels: FAMILY_LABELS,
  toolGroups: TOOL_GROUPS,
  demos: DEMOS,
  teams: TEAMS,
  situations: SITUATIONS,
  pillars: PILLARS,
  syntax: SYNTAX,
  briefing: BRIEFING,
  securityFacts: SECURITY_FACTS,
  notYet: NOT_YET,
  plans: PLANS,
  faq: FAQ,
  rights: RIGHTS,
  reads: READS,
};

export const CONTENT_EN: SiteContent = {
  navLinks: NAV_LINKS_EN,
  taglines: TAGLINES_EN,
  familyLabels: FAMILY_LABELS_EN,
  toolGroups: groupsOf(FAMILY_LABELS_EN),
  demos: DEMOS_EN,
  teams: TEAMS_EN,
  situations: SITUATIONS_EN,
  pillars: PILLARS_EN,
  syntax: SYNTAX_EN,
  briefing: BRIEFING_EN,
  securityFacts: SECURITY_FACTS_EN,
  notYet: NOT_YET_EN,
  plans: PLANS_EN,
  faq: FAQ_EN,
  rights: RIGHTS_EN,
  reads: READS_EN,
};

/** Les textes du site dans une langue : le français pour « fr », l'anglais sinon (la langue par défaut). */
export const contentFor = (locale: string): SiteContent =>
  locale === 'fr' ? CONTENT_FR : CONTENT_EN;

/** Les textes du site dans la langue de la requête (cookie leon-locale), côté serveur comme côté client. */
export const useSiteContent = (): SiteContent => contentFor(useLocale());
