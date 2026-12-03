import { describe, expect, it } from 'vitest';
import { productionSources, readText } from './files';

// Depuis le partage de la mémoire (0109, décision d'Amos du 01/12), ce qui dit qui lit une conversation, une session,
// une note, un document, un mail ou un fichier nomme aussi ceux à qui l'auteur l'ouvre ; ce qui dit ce que listent
// les lectures des fils nomme ceux qu'un coéquipier a ouverts. Les anciennes phrases ne reviennent nulle part : ni
// dans le code, ni dans les messages, ni dans l'écran d'accord de l'extension. Les espaces sont regroupées (un texte
// JSX se coupe sur plusieurs lignes).
const OLD = [
  // CLI : les phrases d'accord, leurs copies, l'aide de `leon note` et de `leon threads`
  'the session can be read by you and, on the Leon website',
  'Each session can be read by you and, on the Leon website',
  'Each conversation can be read by you and, on the Leon website',
  'The summary can be read like the session: by you and, on the Leon website',
  'and the provider writes that state. It stays private to you.',
  'The note can be read like your sessions (by you and, on the Leon website',
  'can be read like it: by you and, on the Leon website',
  'the summary of your work threads on this repository (keys only:',
  'The agent can read your work threads on this repository, their summaries',
  'The agent can read your threads, their summaries',
  'on this repository and an instruction to read the thread of the task',
  'the current branch first thread [id]',
  'the current branch first; <code>thread</code>',
  "the current branch's first: id, title",
  // Pas 'by the user and, on the Leon website, by the managers above them' : la description de remember le garde,
  // une note du MCP n'a pas de dépôt et ne s'ouvre jamais.
  'La note peut être lue comme vos sessions (par vous et, sur le site de Leon',
  'peut être lu comme elle : par vous et, sur le site de Leon',
  'le sommaire de vos fils de travail sur ce dépôt (des clés seulement',
  'L’agent peut lire vos fils de travail sur ce dépôt, leurs résumés',
  'L’agent peut lire vos fils, leurs résumés',
  'sur ce dépôt et une consigne de lire le fil de la tâche',
  'celui de la branche courante d’abord ; <code>thread</code>',
  // Les documents, les connexions, la barre de commande, l'aperçu, l'onboarding, les groupes
  'Can be read by you and, on the Leon website',
  'as can its author and, on the Leon website',
  'as can their author and, on the Leon website',
  'Peut être lu par vous et, sur le site de Leon',
  'Peuvent être lus par vous et, sur le site de Leon',
  'ainsi que son auteur et, sur le site de Leon',
  'ainsi que leur auteur et, sur le site de Leon',
  '"You and your managers"',
  '"Vous et vos managers"',
  '"{name} and their managers"',
  '"{name} et ses managers"',
  '{for you and your managers}',
  '{ni pour vous ni pour vos managers}',
  '{pour vous et vos managers}',
  'only be visible to their author and their managers, or',
  'que de leur auteur et de ses managers, ou',
  'can be read only by whoever connected it and, on the Leon website',
  'que par qui l’a branché et, sur le site de Leon',
  // Les fiches des connecteurs privés
  'like a conversation, by you and, on the Leon website',
  'comme une conversation, par vous et, sur le site de Leon',
  'The text can be read by you and, on the Leon website',
  'Le texte peut être lu par vous et, sur le site de Leon',
  // Le site
  'Only you and, on the Leon website, the managers above you can read it',
  'in search results or in answers. An owner',
  'Vous pouvez le lire et, sur le site de Leon, vos managers en remontant aussi',
  'ni dans une réponse. Un propriétaire',
  'Drive and AI conversations can be read by you and, on the Leon website',
  'conversations d’IA peuvent être lus par vous et, sur le site de Leon',
  'AI assistants, which can be read by you and, on the Leon website',
  'qui peuvent être lues par vous et, sur le site de Leon',
  'it can be read by its author and, on the Leon website',
  'il peut être lu par la personne qui l’a écrit et, sur le site',
  'AI conversations that can be read only by their author and the managers above them',
  'conversations que vous et vos managers pouvez lire',
  'keeps AI conversations to their author and the managers above them',
  'laisse vos conversations d’IA à vous et à vos managers',
  'can be read by whoever connects them and, on the Leon website',
  'peuvent être lus par qui les branche et, sur le site de Leon',
  'Can be read by the author and their managers',
  'Conversations que leur auteur et ses managers peuvent lire',
  'shared with the team or with you and your managers.',
  'ou de vous et de vos managers.',
  'can be read by them and, on the Leon website',
  'ses notes peuvent être lues par lui et, sur le site de Leon',
  'notes can be read by their author and, on the Leon website',
  'vos notes peuvent être lues par vous et, sur le site de Leon',
  'Only he and, on the Leon website, his managers can read it.',
  'Seuls lui et, sur le site de Leon, ses managers peuvent la lire.',
  'notes that can be read by their author and, on the Leon website',
  'notes que leur auteur et, sur le site de Leon, ses managers peuvent lire',
  // La politique de confidentialité
  'your colleagues do not see it in search results or in answers. On the Leon',
  'visible only to you and, on the Leon website, to the managers above you',
  'Your Outlook mail and calendar are private to you in Leon. Teams',
  'unless they share the connection with their team, and, on the Leon website',
  // L'écran d'accord de l'extension
  'The conversation can be read by you and, on the Leon website',
  'La conversation peut être lue par vous et, sur le site de Leon',
  'To answer your questions in Leon, and on the Leon website',
  'Pour répondre à vos questions dans Leon, et sur le site',
];

const flat = (text: string) => text.replace(/\s+/g, ' ');
const SOURCES = [
  ...productionSources('src/**/*.{ts,tsx}'),
  ...['messages/en.json', 'messages/fr.json', 'extension/entrypoints/options/index.html'].map(
    (path) => ({ path, text: readText(path) }),
  ),
].map(({ path, text }) => ({ path, text: flat(text) }));

describe('qui lit : les phrases d’avant le partage de la mémoire', () => {
  it.each(OLD)('« %s » ne revient nulle part', (old) => {
    expect(SOURCES.filter(({ text }) => text.includes(old)).map(({ path }) => path)).toEqual([]);
  });
});
