// Le rappel à chaque message (T49 du plan de la mémoire à disposition ; C8, D26) et la mémoire au premier message
// (usage `extraits`) : à chaque message de la personne, le crochet demande au serveur la ligne de clés des fils qui
// touchent ce message (la route `rappel`, C8) ; au premier message d'au moins six mots d'une session, il demande aussi
// les passages de la mémoire de ce dépôt les plus proches de ce message (la route `extraits`). Il imprime la ligne, puis
// le bloc, ou rien.
// - `askReminder` est le cœur commun : Claude Code (la commande `leon reminder` ci-dessous) comme Cursor, Codex et
//   Antigravity (`leon crochet <outil> prompt`, briefing.ts) l'appellent. Sans l'usage `rappel` dans l'accord de l'outil, rien ne part.
// - `askExcerpts`, Claude Code seul pour l'instant : sans les usages `extraits` et `lecture`, rien ne part. Elle part en
//   même temps que le rappel. Le témoin de la session (temoins.ts, clé `<session>:extraits`, à part de celui de
//   `leon read-first`) n'est posé que sur une réponse du serveur, même vide : sans réponse, le message suivant redemande.
//   Ceux de plus de 7 jours sont effacés ensuite (purgeOldTemoins).
// - Ce qui quitte le poste, pour les deux demandes : le message masqué (maskSecrets), puis coupé, au serveur de Leon :
//   à 2 000 caractères pour le rappel, à 300 pour les extraits (QUERY_MAX_CHARS, le plafond de toute recherche : le
//   début d'un message dit la tâche, sa suite noie la recherche, annexe 15). Il le masque de nouveau et ne le stocke ni
//   ne le journalise ; pour les extraits, il l'envoie au fournisseur qui calcule les vecteurs de recherche, et ne
//   cherche qu'avec ce vecteur. Un signal de 1,5 s couvre le
//   rappel, un de 3,5 s les extraits (un vecteur et une recherche prennent environ 1 s) : un serveur lent, absent ou
//   ancien (404, 400) donne un texte vide, jamais une erreur, et le message de la personne passe toujours.
// - Claude Code : le crochet UserPromptSubmit (5 s) écrit sur l'entrée standard un JSON qui porte `prompt`, `session_id`
//   et `cwd` (doc officielle des crochets, https://code.claude.com/docs/en/hooks), et sa sortie standard va au contexte
//   du modèle : seuls la ligne et le bloc y passent, les messages vont sur la sortie d'erreur. Le code de sortie vaut
//   toujours 0. Au pire, 1 s d'entrée + 3 s de git (projectKeyFor, currentBranch) + 3,5 s de réseau + le démarrage de
//   Node.
// shortcut: un git qui met 3 s à répondre (disque réseau), ou un git lent suivi d'extraits lents, font dépasser les 5 s
// du crochet, et Claude Code envoie le message sans rappel après 5 s d'attente ; un délai global pour toute la
// commande, si le cas se présente.
// shortcut: une entrée de plus de 64 Kio (un message collé énorme) est lue vide (readHookStdin) : pas de rappel pour ce
// message-là, à lever si le cas se présente.
import { z } from 'zod';
import {
  API_PATHS,
  ContextRequestSchema,
  RAPPEL_MESSAGE_MAX,
  type RappelRequest,
  RappelResponseSchema,
} from '../capture/api-contract';
import { maskSecrets } from '../capture/mask-secrets';
import type { CodeSessionKind } from '../capture/turn';
import { QUERY_MAX_CHARS } from '../lib/search-limits';
import { BRIEFING_STDIN_TIMEOUT_MS, briefingDirectory, currentBranch } from './briefing';
import { isOtherToolHook, readHookStdin } from './capture-session';
import { type FactsConsent, factsConsent } from './consent';
import { resolveServerEnv, type ServerEnv } from './env';
import { type GitRunner, projectKeyFor } from './project-key';
import { hasTemoin, purgeOldTemoins, writeTemoin } from './temoins';

export const REMINDER_TIMEOUT_MS = 1500;
export const EXTRAITS_TIMEOUT_MS = 3500;
// Un « oui » ou un « continue » n'a pas de sens à chercher : le bloc attend un vrai premier message.
export const EXTRAITS_MOTS_MIN = 6;
// Claude Code coupe la sortie d'un crochet à 10 000 caractères, et n'en donne alors qu'un aperçu au modèle. Le bloc
// en fait 8 000 au plus (extraits.ts) ; une ligne de rappel qui cite deux fils à beaucoup de PR peut prendre le reste
// (mesure du 11/12 : 9 428 caractères rendus en tout pour un passage).
export const HOOK_OUTPUT_MAX_CHARS = 10_000;

export type ReminderArgs = {
  fetch: typeof fetch;
  server: ServerEnv;
  // L'accord de l'outil : sans l'usage de la demande (`rappel`, ou `extraits` et `lecture`), rien ne part.
  consent: FactsConsent | null;
  outil: CodeSessionKind;
  projet: string;
  branche: string | null;
  session: string;
  message: string;
};

// Le texte rendu par une route du message, ou null quoi qu'il arrive à la demande (refus, serveur ancien, délai).
async function askServer(
  args: ReminderArgs,
  usages: RappelRequest['usages'],
  path: string,
  timeoutMs: number,
  messageMax: number,
): Promise<string | null> {
  const body: RappelRequest = {
    projet: args.projet,
    branche: args.branche,
    session: args.session,
    // Masqué en entier, puis coupé : coupé d'abord, un secret à cheval sur la borne serait trop court pour son motif
    // et partirait en morceau. Le serveur refuse (400) un message de plus de 2 000 caractères.
    message: maskSecrets(args.message).slice(0, messageMax),
    outil: args.outil,
    usages,
  };
  try {
    const response = await args.fetch(new URL(path, args.server.url), {
      method: 'POST',
      headers: { Authorization: `Bearer ${args.server.token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!response.ok) return null;
    const parsed = RappelResponseSchema.safeParse(await response.json());
    return parsed.success ? parsed.data.texte : null;
  } catch {
    return null;
  }
}

// La ligne de rappel de ce message, ou une chaîne vide : sans l'usage, sans message, ou quoi qu'il arrive à la demande.
export async function askReminder(args: ReminderArgs): Promise<string> {
  const { consent, message } = args;
  if (!consent?.usages.includes('rappel') || message === '') return '';
  return (
    (await askServer(
      args,
      consent.usages,
      API_PATHS.rappel,
      REMINDER_TIMEOUT_MS,
      RAPPEL_MESSAGE_MAX,
    )) ?? ''
  );
}

// Le bloc de la mémoire au premier message. `answered` : le serveur a répondu (200 et un corps lisible), même vide.
export async function askExcerpts(
  args: ReminderArgs,
): Promise<{ answered: boolean; texte: string }> {
  const { consent, message } = args;
  const usages = consent?.usages ?? [];
  if (!usages.includes('extraits') || !usages.includes('lecture') || message === '') {
    return { answered: false, texte: '' };
  }
  const texte = await askServer(
    args,
    usages,
    API_PATHS.extraits,
    EXTRAITS_TIMEOUT_MS,
    QUERY_MAX_CHARS,
  );
  return texte === null ? { answered: false, texte: '' } : { answered: true, texte };
}

const HookPromptSchema = z.object({
  prompt: z.string().min(1),
  session_id: ContextRequestSchema.shape.session,
});

export type ReminderCommandDeps = {
  stdin: Parameters<typeof readHookStdin>[0];
  env: Record<string, string | undefined>;
  cwd: string;
  home: string;
  git: GitRunner;
  fetch: typeof fetch;
  out: (text: string) => void;
  err: (text: string) => void;
};

// La commande `leon reminder`, pour le crochet UserPromptSubmit de Claude Code. Lancée par un autre outil (Cursor, Codex :
// isOtherToolHook), elle n'écrit rien. L'accord retiré, ou sans `rappel` ni la paire `extraits` et `lecture`, elle ne
// lit ni git ni le réseau ; de même quand seuls les extraits sont acceptés et que la session les a déjà eus.
export async function runReminder(deps: ReminderCommandDeps): Promise<0> {
  try {
    const stdin = await readHookStdin(deps.stdin, { timeoutMs: BRIEFING_STDIN_TIMEOUT_MS });
    if (isOtherToolHook(stdin, deps.env, deps.home)) return 0;
    // L'accord retiré (version 0) donne null, comme un accord absent.
    const consent = await factsConsent(deps.home, 'claude_code');
    const usages = consent?.usages ?? [];
    const rappel = usages.includes('rappel');
    const extraits = usages.includes('extraits') && usages.includes('lecture');
    if (!rappel && !extraits) return 0;
    let json: unknown = null;
    try {
      json = JSON.parse(stdin);
    } catch {
      // Entrée vide (lancée à la main) ou illisible : pas de message.
    }
    const input = HookPromptSchema.safeParse(json);
    if (!input.success) return 0;
    const temoin = `${input.data.session_id}:extraits`;
    const wantsExcerpts =
      extraits &&
      input.data.prompt.trim().split(/\s+/).length >= EXTRAITS_MOTS_MIN &&
      !(await hasTemoin(deps.home, 'claude_code', temoin));
    if (!rappel && !wantsExcerpts) return 0;
    const server = await resolveServerEnv(deps.env, deps.home);
    const directory = briefingDirectory(stdin, deps.env, deps.cwd);
    const [projet, branche] = await Promise.all([
      projectKeyFor(directory, deps.git),
      currentBranch(directory, deps.git),
    ]);
    const args: ReminderArgs = {
      fetch: deps.fetch,
      server,
      consent,
      outil: 'claude_code',
      projet,
      branche,
      session: input.data.session_id,
      message: input.data.prompt,
    };
    const [line, excerpts] = await Promise.all([
      rappel ? askReminder(args) : '',
      wantsExcerpts ? askExcerpts(args) : { answered: false, texte: '' },
    ]);
    if (excerpts.answered) await writeTemoin(deps.home, 'claude_code', temoin);
    const both = [line, excerpts.texte].filter((part) => part !== '').join('\n');
    // Trop long pour le crochet, le tout serait remplacé par un aperçu : la ligne cède, le bloc reste entier.
    const text = both.length > HOOK_OUTPUT_MAX_CHARS ? excerpts.texte : both;
    if (text !== '') deps.out(text);
    // Les témoins de plus de 7 jours, comme `leon read-first` : le rattrapage ne tourne pas sur un poste qui n'a que
    // Claude Code. Un échec ne change rien à la sortie.
    if (excerpts.answered) await purgeOldTemoins(deps.home, new Date()).catch(() => {});
  } catch (error) {
    // Messages fixes (resolveServerEnv) : ils ne recopient ni le jeton, ni une adresse, ni le message.
    deps.err(`Leon: ${error instanceof Error ? error.message : 'reminder unavailable.'}`);
  }
  return 0;
}
