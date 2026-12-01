import { isAbsolute, relative, resolve, sep } from 'node:path';
import { z } from 'zod';
import {
  COMMANDES_AGENTS_MAX,
  COMMANDES_MAX,
  COMMITS_MAX,
  FICHIERS_MAX,
  OUTILS_EN_ERREUR_MAX,
  PRS_MAX,
  PrSchema,
  READ_FIRST_MARK,
  type SessionFacts,
  TACHES_MAX,
  TEXTE_MAX,
} from './api-contract';
import { parseClaudeCodeSession, SUBAGENT_TOOLS } from './claude-code';
import { maskSecrets } from './mask-secrets';
import { isTypedTurn } from './turn';

// Le schéma vit dans le contrat, sans dépendance Node ; réexporté pour les lecteurs des faits.
export { type SessionFacts, SessionFactsSchema } from './api-contract';

type Pr = SessionFacts['prs'][number];
export type Tache = SessionFacts['taches'][number];

// Schéma minimal d'une ligne du fichier de session, comme dans claude-code.ts : les champs inconnus sont
// ignorés, une ligne qui ne le respecte pas est écartée. Repris par les coulisses (session-backstage.ts).
export const LineSchema = z.object({
  type: z.string(),
  uuid: z.string().optional(), // l'identifiant d'un raisonnement (session-backstage.ts)
  timestamp: z.iso.datetime({ offset: true }).optional(),
  gitBranch: z.string().optional(),
  isSidechain: z.boolean().optional(),
  prRepository: z.string().optional(),
  prNumber: z.number().optional(),
  message: z
    .object({
      content: z.union([z.string(), z.array(z.unknown())]),
      stop_reason: z.string().nullish(),
    })
    .optional(),
});
export type Line = z.infer<typeof LineSchema>;
const LineTypeSchema = LineSchema.pick({ type: true });

export const ToolUseSchema = z.object({
  type: z.literal('tool_use'),
  id: z.string(),
  name: z.string(),
  input: z.unknown(),
});
type Call = z.infer<typeof ToolUseSchema>;
export const ToolResultSchema = z.object({
  type: z.literal('tool_result'),
  tool_use_id: z.string(),
  content: z.union([z.string(), z.array(z.unknown())]).optional(),
  is_error: z.boolean().optional(),
});
const TextBlockSchema = z.object({ type: z.literal('text'), text: z.string() });

const BashSchema = z.object({ command: z.string() });
const FILE_TOOLS = new Set(['Write', 'Edit', 'MultiEdit', 'NotebookEdit']);
const FilePathSchema = z.object({
  file_path: z.string().optional(),
  notebook_path: z.string().optional(), // NotebookEdit
});
const TodoWriteSchema = z.object({
  todos: z.array(
    z.object({ content: z.string(), status: z.enum(['pending', 'in_progress', 'completed']) }),
  ),
});
const TaskCreateSchema = z.object({ subject: z.string() });
const TaskUpdateSchema = z.object({
  taskId: z.union([z.string(), z.number()]),
  status: z.enum(['pending', 'in_progress', 'completed', 'deleted']).optional(),
  subject: z.string().optional(),
});
const ETATS = { pending: 'a_faire', in_progress: 'en_cours', completed: 'fait' } as const;
// « Task #3 created successfully: … », le résultat de TaskCreate : l'identifiant que TaskUpdate reprend.
const TASK_ID = /Task #(\d+)/;

// « git -C <dossier> commit » ou « git -c clé=valeur clone » : l'agent travaille souvent par chemin absolu.
// Répétition bornée : « git -C git -C … » ne fait pas relire toute la commande depuis chaque « git ».
const GIT_OPTIONS = String.raw`(?:\s+-[Cc]\s+(?:"[^"]*"|'[^']*'|[^\s"']\S*)){0,4}`;
const GIT_COMMIT = new RegExp(String.raw`\bgit${GIT_OPTIONS}\s+commit\b`);

// Ce qui fait entrer du texte d'ailleurs dans la session (D17) : le web, le MCP, le réseau. On échoue fermé : hors Bash,
// tout outil absent de cette liste d'outils locaux de Claude Code rend la session externe (WebFetch, WebSearch,
// Workflow, tout mcp__* hors des outils locaux de Leon, tout nom inconnu). Aucune commande `leon` n'est une commande
// réseau (D36). Un appel Agent ou Task se juge sur les échanges de son sous-agent, par la même règle (T63 :
// isExternalSubagent) ; sans eux, il rend la session externe. Un appel Workflow, sur ceux des agents de son run
// (décision d'Amos du 23/11 : readWorkflowAgent).
const LOCAL_TOOLS = new Set([
  'Read',
  'Write',
  'Edit',
  'MultiEdit',
  'NotebookEdit',
  'Glob',
  'Grep',
  'LS',
  'TodoWrite',
  // Le plan, le récapitulatif et les chapitres de l'app de bureau : l'app n'y répond que par ses propres messages
  // (décision d'Amos du 23/11, D36). Noms exacts : tout autre mcp__ccd_* reste externe.
  'mcp__ccd_turn__update_plan',
  'mcp__ccd_turn__wrap_up',
  'mcp__ccd_session__mark_chapter',
  'TaskCreate',
  'TaskUpdate',
  'TaskList',
  'TaskGet',
  'TaskOutput',
  'TaskStop',
  'ExitPlanMode',
  'EnterPlanMode',
  'KillShell',
  'BashOutput',
  // Des accusés courts, sans texte d'ailleurs (décision d'Amos du 23/11, D36). SendMessage n'en est pas : la réponse
  // d'une autre session entre en tour injecté (T43) sans que rien ne juge ce qu'elle a lu.
  'SubagentHandback',
  'SendUserFile',
  'ToolSearch',
  'Skill',
  'AskUserQuestion', // la réponse est celle de l'utilisateur
  'StructuredOutput', // un agent de workflow y rend son propre résultat au script
]);
const WORKFLOW_TOOL = 'Workflow';
// Le serveur MCP de Leon, sous le nom que pose son installation (#121 : `claude mcp add … leon`, `codex mcp add leon`),
// et ceux de ses outils qui ne rendent que la mémoire de l'auteur (D36, A14) : ils ne rendent pas la session externe
// quand la CLI a reconnu le serveur à l'URL de sa configuration (leon-mcp.ts). `search`, `fetch` et `briefing` rendent
// des sources de connecteurs : ils comptent. Chaque outil se compare à son nom complet exact, jamais à un suffixe.
export const LEON_MCP_SERVER = 'leon';
export const LEON_LOCAL_TOOLS: readonly string[] = [
  'threads',
  'thread',
  'versions',
  'lessons',
  'remember',
];
const LEON_CLAUDE_TOOLS = new Set(
  LEON_LOCAL_TOOLS.map((tool) => `mcp__${LEON_MCP_SERVER}__${tool}`),
);
// Dans Bash, un nom réseau en position de commande : au début, ou après « ; », « & », « | », « ( » (donc « $( »),
// un retour à la ligne ou un accent grave, les préfixes NOM=valeur et quelques mots de lancement sautés. Pas
// n'importe où : « https » est dans toute URL, « ssh » dans « src/ssh-keys.ts ».
// Tout gh est externe (il lit du texte de tiers : PR, tickets, recherche), sauf ce qui n'écrit que le nôtre,
// reconnu après les options -R/--repo ; une forme non reconnue compte comme externe.
// shortcut: git fetch et git pull restent locaux (trop courants, et leur texte vient de l'équipe) ; un lanceur à
// arguments (« timeout 5 curl », « xargs -n1 curl »), un réseau par un interpréteur (« python -c urllib… ») ou un nom
// coupé par des guillemets (« cu""rl », « $'curl' ») passe : les compter si une session externe s'y glisse.
const COMMAND_END = String.raw`(?=[\s;&|)\x60]|$)`;
const GH_LOCAL = String.raw`(?:\s+(?:-R|--repo)(?:\s+|=)\S+){0,2}\s+(?:pr\s+(?:create|edit|merge|checkout)|auth\s+status)${COMMAND_END}`;
// Le nom réseau peut être écrit « "curl" », « 'curl' », « \curl » ou « /usr/bin/curl » : le shell lance le même
// programme. Le guillemet fermant suit le nom (\k<q>) : « "curl is cool" » n'est pas curl. Un segment de chemin ne
// contient pas « / » : chaque « / » n'a qu'une place, la relecture reste linéaire.
const NAME_PREFIX = String.raw`(?:\\|(?<q>["']))?(?:[^\s"'\\/;&|()\x60]*/)*`;
// La valeur sans guillemets s'arrête aux séparateurs : sinon, chaque « ; » ou « & » relirait la suite (quadratique).
// Pour la même raison, les blancs après un début de commande s'arrêtent au retour à la ligne, qui en est un autre.
const EXTERNAL_COMMAND = new RegExp(
  String.raw`(?:^|[;&|(\n\x60])[^\S\n]*(?:(?:[A-Za-z_]\w*=(?:"[^"]*"|'[^']*'|[^\s"';&|()\x60]*)|sudo|env|exec|command|nohup|time|xargs|if|then|do|else|!|\{)\s+){0,8}${NAME_PREFIX}` +
    String.raw`(?:(?:curl|wget|ssh|sshpass|scp|sftp|rsync|nc|ncat|telnet|https?|xh|aria2c)\k<q>|npm\k<q>\s+(?:view|info|show|v)|pnpm\k<q>\s+view|pip\k<q>\s+download|git\k<q>${GIT_OPTIONS}\s+clone|gh\k<q>(?!${GH_LOCAL}))${COMMAND_END}`,
);
// « [branche 1a2b3c4] message », la ligne qu'écrit git commit.
const COMMIT_LINE = /^\[[^\]\n]* ([0-9a-f]{7,40})\]/gm;
const GH_PR_CREATE = /\bgh\s+pr\s+create\b/;
const PR_URL = /https:\/\/github\.com\/([\w.-]+\/[\w.-]+)\/pull\/(\d+)/g;

// Les outils dont la sous-commande dit le geste (« git commit », « pnpm vitest »).
const WITH_SUBCOMMAND = new Set([
  'git',
  'gh',
  'pnpm',
  'npm',
  'npx',
  'yarn',
  'bun',
  'cargo',
  'go',
  'make',
  'docker',
  'kubectl',
  'node',
  'python',
  'vitest',
  'tsc',
  'biome',
]);
const SUBCOMMAND = /^[a-z][a-z0-9:_-]{0,30}$/;
// Un exécutable qui n'a pas cette forme (« "mysql -pX" », « (A=X », « $'…' ») n'est gardé que par ce texte fixe.
const EXECUTABLE = /^[A-Za-z0-9._+-]{1,40}$/;
const HIDDEN_COMMAND = '[commande]';
const ASSIGNMENT = /^[A-Za-z_][A-Za-z0-9_]*=/;
// Ce qui ne coupe pas un mot : une chaîne entre guillemets (dans « $'…' », « \' » ne la ferme pas), un échappement
// (« my\ pass »).
const QUOTED = String.raw`\$'(?:[^'\\]|\\[\s\S])*'|"(?:[^"\\]|\\[\s\S])*"|'[^']*'|\\[\s\S]`;
const QUOTED_PARTS = new RegExp(QUOTED, 'g');
// Un mot de la commande, où le masque, qui contient une espace, ne coupe pas non plus.
const WORD = new RegExp(String.raw`(?:\[secret masqué\]|${QUOTED}|\S)+`, 'g');

// Un préfixe NOM=valeur dont on ne sait pas où finit la valeur : un guillemet resté ouvert ou un antislash final (que
// WORD a pris un à un), une substitution « $( » ou « ` ». Le mot qui le suit peut être un morceau du secret.
const unclosed = (word: string) =>
  /\$\(|`/.test(word) || /["'\\]/.test(word.replace(QUOTED_PARTS, ''));

// Une commande qui en enchaîne plusieurs (D39 amendé le 27/11) : son statut n'est pas celui de la commande que garde
// reduceCommand. Prudente, dans le doute vrai : un guillemet resté ouvert, un saut de ligne, « ; », un « | » hors de la
// redirection « >| », un « & » hors des redirections (« 2>&1 », « <&3 », « &> »). Une chaîne retirée laisse une lettre :
// « a >"x"& b » ne devient pas la redirection « >& ».
// shortcut: une substitution sans opérateur (« $(a) », « <(a) ») n'est pas une suite ; la compter si une commande faite
// d'une seule substitution, dont le statut est le sien, gêne le rêve.
const CHAIN = /[\n;]|(?<!>)\||(?<![<>])&(?!>)/;
type Commande = { texte: string; erreur: boolean; suite: boolean };
export function isChainedCommand(command: string): boolean {
  const text = command.replaceAll('\u0000', '').trim();
  // QUOTED ne connaît ni le commentaire (son « ' » ou son « \ » final mangerait le saut de ligne) ni « $$' ».
  if ((text.includes('\n') && /(?:^|\s)#/.test(text)) || text.includes("$$'")) return true;
  const rest = text.replace(QUOTED_PARTS, 'x');
  return /["']/.test(rest) || CHAIN.test(rest);
}

function parseLine(raw: string): Line | null {
  let json: unknown;
  try {
    json = JSON.parse(raw);
  } catch {
    return null;
  }
  const parsed = LineSchema.safeParse(json);
  return parsed.success ? parsed.data : null;
}

function resultText(content: string | unknown[] | undefined): string {
  if (content === undefined || typeof content === 'string') return content ?? '';
  return content
    .flatMap((block) => {
      const parsed = TextBlockSchema.safeParse(block);
      return parsed.success ? [parsed.data.text] : [];
    })
    .join('\n');
}

// Une commande ne garde que son exécutable, et sa sous-commande pour les outils listés : jamais ses autres
// arguments, où passent des mots de passe que maskSecrets ne reconnaît pas (« mysql -pX », « curl -u a:X »).
// shortcut: seule la première commande d'une suite (« cd x && pnpm test ») est gardée, découper aux opérateurs
// le jour où le bloc de démarrage en a besoin.
export function reduceCommand(command: string): string {
  const text = command.replaceAll('\u0000', '');
  // Les préfixes NOM=valeur se sautent sur la commande brute : masquée, « PGPASSWORD=my\ S3cret » perdrait
  // l'échappement dans le masque, et « S3cret » deviendrait l'exécutable.
  let start = text.length;
  for (const word of text.matchAll(WORD)) {
    if (!ASSIGNMENT.test(word[0])) {
      start = word.index;
      break;
    }
    if (unclosed(word[0])) return HIDDEN_COMMAND;
  }
  const words: string[] = [];
  for (const [word] of maskSecrets(text.slice(start)).matchAll(WORD)) {
    words.push(word);
    if (words.length === 2) break;
  }
  const [path = '', argument = ''] = words;
  const executable = path.split('/').at(-1) ?? '';
  if (executable === '') return '';
  if (!EXECUTABLE.test(executable)) return HIDDEN_COMMAND;
  const kept =
    WITH_SUBCOMMAND.has(executable) && SUBCOMMAND.test(argument)
      ? `${executable} ${argument}`
      : executable;
  return factText(kept, TEXTE_MAX);
}

// À la réception (record-facts.ts), une seconde barrière : une commande qui n'a pas la forme que rend reduceCommand
// (une CLI plus ancienne, ou qui réduit mal) ne garde que le texte fixe. Un second mot n'est gardé que pour un
// exécutable de la liste fermée : « mysql motdepasse » devient [commande].
export function recheckCommand(texte: string): string {
  const [executable = '', subcommand, ...rest] = texte.split(' ');
  const reduced =
    EXECUTABLE.test(executable) &&
    rest.length === 0 &&
    (subcommand === undefined || (WITH_SUBCOMMAND.has(executable) && SUBCOMMAND.test(subcommand)));
  return reduced ? factText(texte, TEXTE_MAX) : HIDDEN_COMMAND;
}

const HIDDEN_TOOL = '[outil]';
const MCP_SERVER = /^[A-Za-z0-9._-]{1,56}$/;
// Le nom d'un outil appelé (C10 amendé le 12/11) : un outil MCP ne garde que son serveur, `mcp:<serveur>`, jamais son
// nom ; tout autre nom n'est gardé que s'il a la forme d'un exécutable. `mcp__` est testé avant EXECUTABLE, qu'un
// « mcp__linear » passerait. Rejouée à la réception (record-backstage.ts) : un nom déjà réduit reste tel quel.
export function reduceToolName(name: string): string {
  if (name.startsWith('mcp__')) {
    const rest = name.slice('mcp__'.length);
    const end = rest.indexOf('__');
    const server = rest.slice(0, end);
    return end > 0 && rest.length > end + 2 && MCP_SERVER.test(server)
      ? `mcp:${server}`
      : HIDDEN_TOOL;
  }
  if (name.startsWith('mcp:'))
    return MCP_SERVER.test(name.slice('mcp:'.length)) ? name : HIDDEN_TOOL;
  return EXECUTABLE.test(name) ? name : HIDDEN_TOOL;
}

// Le texte d'un fait, masqué puis coupé. Un jsonb refuse le caractère nul et la moitié d'emoji qu'une coupe
// peut laisser : un seul fait qui en porte ferait échouer l'écriture de tous ceux de la session, à chaque
// rattrapage. Le caractère nul part avant maskSecrets, pour ne pas recoller un secret qu'il coupait. Repassé à la
// réception (record-facts.ts) : le masque peut allonger le texte, la borne est réappliquée après.
export function factText(text: string, max = Number.POSITIVE_INFINITY): string {
  return maskSecrets(text.replaceAll('\u0000', '')).slice(0, max).toWellFormed();
}

// Un worktree rangé dans le clone (`.claude/worktrees/<nom>/`, le flux de CLAUDE.md) : ses fichiers sont ceux du dépôt.
const CLONE_WORKTREE = /^\.claude[\\/]worktrees[\\/][^\\/]+[\\/]/;

// Le dossier personnel, une variable (« ~/x », « $HOME/x », « %USERPROFILE%\x »), un guillemet ou un blanc en tête
// (« "/Users/x" », « '/Users/x' », « /Users/x » précédé d'une espace) : rien ne les développe ni ne les retire ici, ils
// passeraient pour relatifs au dépôt. Un « $ » au milieu reste (une route « app/routes/$id.tsx »).
export const HOME_OR_VARIABLE = /^[\s~$"']|%[A-Za-z_][A-Za-z0-9_]*%/;

// Relatif au dépôt, ou null s'il en sort (« ../leon-autre/x.ts », un autre disque, « ~/x ») ou s'il n'y a pas de dépôt.
export function repoRelativePath(path: string, root: string | null): string | null {
  if (root === null || HOME_OR_VARIABLE.test(path)) return null;
  const relativePath = relative(root, resolve(root, path));
  const outside =
    relativePath === '' ||
    relativePath === '..' ||
    relativePath.startsWith(`..${sep}`) ||
    isAbsolute(relativePath);
  return outside ? null : relativePath.replace(CLONE_WORKTREE, '');
}

// Une commande de shell qui fait entrer du texte d'ailleurs (D17), sur la commande entière, avant la coupe : « cd x &&
// curl … » compte. Commune aux lecteurs des outils de code (codex.ts).
export const isExternalCommand = (command: string): boolean => EXTERNAL_COMMAND.test(command);

function isExternalCall({ name, input }: Call, leonMcp: boolean): boolean {
  if (name !== 'Bash') return !LOCAL_TOOLS.has(name) && !(leonMcp && LEON_CLAUDE_TOOLS.has(name));
  const bash = BashSchema.safeParse(input);
  return bash.success && isExternalCommand(bash.data.command);
}

// Les échanges des sous-agents d'une session : `id` du bloc tool_use de l'appel Agent ou Task → contenu du fichier
// `.jsonl` de son sous-agent (annexe 08, chargés par la CLI : subagents.ts).
export type Subagents = ReadonlyMap<string, string>;
// Les appels Workflow d'une session dont le run ne la rend pas externe, par l'`id` de leur bloc tool_use (jugés par la
// CLI à la lecture, agent par agent, avec readWorkflowAgent : loadWorkflowRuns).
export type Workflows = ReadonlySet<string>;

// La règle du rapport final (T63, annexe 08) : un sous-agent a rendu son rapport quand la dernière ligne de
// conversation de son fichier est un message assistant fini par end_turn. Reprise par les coulisses.
export const isFinalReport = (line: Line): boolean =>
  line.type === 'assistant' && line.message?.stop_reason === 'end_turn';

// `visited` : les appels Agent ou Task déjà jugés. Un appel revu (le même bloc sur deux lignes) n'apporte rien de plus :
// s'il était externe, la session l'est déjà.
function isExternalAnyCall(
  call: Call,
  leonMcp: boolean,
  subagents: Subagents | undefined,
  visited: Set<string>,
): boolean {
  if (!SUBAGENT_TOOLS.has(call.name)) return isExternalCall(call, leonMcp);
  if (visited.has(call.id)) return false;
  visited.add(call.id);
  const content = subagents?.get(call.id);
  return content === undefined || isExternalSubagent(content, leonMcp, subagents, visited);
}

// Un sous-agent rend la session externe si l'un de ses appels l'est, par la même règle, ou si l'on ne sait pas tout ce
// qu'il a fait (échec fermé) : une ligne qui n'est pas du JSON, une ligne sans type ou une ligne de conversation hors de
// la forme connue, ou pas de rapport final (la dernière ligne de conversation n'est pas un message assistant fini par
// end_turn : coupé, ou encore en cours). Une ligne d'un autre type se saute, quelle que soit sa forme. Toutes ses lignes
// portent isSidechain. `report` faux, pour un agent de workflow, le rapport final n'est pas demandé
// (readWorkflowAgent). Avec `sink`, la même traversée fait aussi le relevé de l'agent, et va alors jusqu'au bout du
// fichier : un appel externe ne l'arrête plus.
function isExternalSubagent(
  content: string,
  leonMcp: boolean,
  subagents: Subagents | undefined,
  visited: Set<string>,
  report = true,
  sink?: AgentSink,
): boolean {
  let finished = false;
  let external = false;
  for (const raw of content.split('\n')) {
    if (raw.trim() === '') continue;
    let json: unknown;
    try {
      json = JSON.parse(raw);
    } catch {
      // pas du JSON : `json` reste indéfini, donc sans type
    }
    const kind = LineTypeSchema.safeParse(json);
    const conversation =
      kind.success && (kind.data.type === 'user' || kind.data.type === 'assistant');
    if (kind.success && !conversation && !sink) continue;
    const parsed = LineSchema.safeParse(json);
    if (!parsed.success) {
      if (kind.success && !conversation) continue;
      // Pas du JSON, sans type, ou ligne de conversation hors de la forme connue : échec fermé.
      if (!sink) return true;
      external = true;
      continue;
    }
    const line = parsed.data;
    if (sink) sink.debut ??= line.timestamp ?? null;
    if (!conversation) continue;
    finished = isFinalReport(line);
    const blocks = Array.isArray(line.message?.content) ? line.message.content : [];
    for (const block of blocks) {
      const call = ToolUseSchema.safeParse(block);
      if (call.success) {
        sink?.calls.set(call.data.id, call.data);
        if (!external && isExternalAnyCall(call.data, leonMcp, subagents, visited)) {
          if (!sink) return true;
          external = true;
        }
      }
      if (sink) recordResultBlock(sink.record, block, sink.calls, null);
    }
  }
  return external || (report && !finished);
}

// Ce que les appels d'outils d'une session apprennent, avant les bornes de C1 (buildFacts). Commun aux lecteurs des
// outils de code : chacun lit son format, et passe ici ses commandes, ses fichiers et ses tâches.
export type FactsRecord = {
  created: Pr[];
  commits: Set<string>;
  files: Set<string>;
  commands: Commande[];
  tasks: Map<string, Tache>;
  toolErrors: Map<string, number>; // nom réduit (reduceToolName) → nombre d'échecs
};

export const newFactsRecord = (): FactsRecord => ({
  created: [],
  commits: new Set(),
  files: new Set(),
  commands: [],
  tasks: new Map(),
  toolErrors: new Map(),
});

// Le nom rangé d'un outil en erreur : réduit (reduceToolName, qui ne masque rien), et caché comme un nom hors forme
// s'il a celle d'un secret. Rejouable : la réception le repasse (cleanFacts) et retrouve le même nom.
export function errorToolName(name: string): string {
  const reduced = reduceToolName(name);
  return factText(reduced) === reduced ? reduced : HIDDEN_TOOL;
}

// Un outil qui n'est pas une commande a échoué : son nom rangé, jamais son message.
export function recordToolError(record: FactsRecord, name: string): void {
  const outil = errorToolName(name);
  record.toolErrors.set(outil, (record.toolErrors.get(outil) ?? 0) + 1);
}

// Une commande de shell et ce qu'elle a écrit : la commande réduite (reduceCommand), les SHA d'un `git commit`, les PR
// d'un `gh pr create` réussi.
export function recordCommand(
  record: FactsRecord,
  command: string,
  output: string,
  error: boolean,
): void {
  const texte = reduceCommand(command);
  if (texte !== '')
    record.commands.push({ texte, erreur: error, suite: isChainedCommand(command) });
  recordCommits(record, command, output);
  // En erreur, gh pr create n'a rien créé : il rend l'URL de la PR qui existe déjà.
  // shortcut: « gh pr create && x » où x échoue perd la PR ici (la ligne pr-link la garde pour le dépôt
  // courant), reconnaître le message « already exists » si une PR d'un autre dépôt manque.
  if (!error && GH_PR_CREATE.test(command)) {
    for (const [, repo, numero] of output.matchAll(PR_URL)) {
      const pr = PrSchema.safeParse({ repo, numero: Number(numero), par: 'gh-pr-create' });
      if (pr.success) record.created.push(pr.data);
    }
  }
}

// Les SHA d'un `git commit` : « git commit && git push » peut échouer, ou être coupé, après le commit, la sortie compte
// malgré l'erreur.
function recordCommits(record: FactsRecord, command: string, output: string): void {
  if (!GIT_COMMIT.test(command)) return;
  for (const [, sha] of output.matchAll(COMMIT_LINE)) if (sha) record.commits.add(sha);
}

// Un fichier écrit par la session, gardé s'il est dans le dépôt (repoRelativePath).
export function recordFile(record: FactsRecord, path: string, root: string | null): void {
  const kept = repoRelativePath(path, root);
  if (kept !== null) record.files.add(kept);
}

// Toute la liste des tâches, réécrite d'un coup (TodoWrite de Claude Code, update_plan de Codex).
export function replaceTasks(record: FactsRecord, tasks: Tache[]): void {
  record.tasks.clear();
  for (const [index, task] of tasks.entries()) record.tasks.set(`todo:${index}`, task);
}

// Le début du résultat que Claude Code (2.1.326) écrit quand la personne refuse ou interrompt un appel : l'appel n'a pas
// tourné, ou on ne sait pas comment il a fini, donc ni échec ni réussite (décision d'Amos du 29/11). « Commence par » :
// une vraie sortie en échec qui cite la phrase au milieu (les tests de Leon) reste un échec. Un sous-agent, un agent de
// workflow ou un coéquipier refusé lit « … The tool use was rejected … » ; le refus sans la personne (une règle, pas
// de fenêtre d'accord : « … It requires approval … ») reste un échec.
const REFUS = [
  "The user doesn't want to proceed with this tool use.",
  "The user doesn't want to take this action right now.",
  '[Request interrupted by user',
  'Permission for this tool use was denied. The tool use was rejected',
  'The user did not allow this read outside the working directories',
];
// Un Bash coupé en cours de route : « Exit code N » d'abord, puis la marque, puis sa sortie.
const EXIT_CODE = /^Exit code -?\d+\n/;
const refused = (output: string) => {
  const text = output.trimStart().replace(EXIT_CODE, '');
  return REFUS.some((mark) => text.startsWith(mark));
};

// Ce que le résultat d'un appel d'outil de Claude Code apprend sur la session.
function recordResult(
  record: FactsRecord,
  { name, input }: Call,
  output: string,
  error: boolean,
  root: string | null,
): void {
  const refus = error && refused(output);
  if (name === 'Bash') {
    const bash = BashSchema.safeParse(input);
    // Refusée, la commande n'est pas relevée ; coupée en cours de route, elle a pu commiter avant la coupure.
    if (bash.success && refus) recordCommits(record, bash.data.command, output);
    else if (bash.success) recordCommand(record, bash.data.command, output, error);
    return;
  }
  if (refus) return;
  // Les autres outils n'ont rien changé s'ils ont échoué. L'arrêt de la lecture obligée n'est pas un échec (D40).
  if (error) {
    if (!(FILE_TOOLS.has(name) && output.includes(READ_FIRST_MARK))) recordToolError(record, name);
    return;
  }
  if (FILE_TOOLS.has(name)) {
    const file = FilePathSchema.safeParse(input);
    const path = file.success ? (file.data.file_path ?? file.data.notebook_path) : undefined;
    if (path !== undefined) recordFile(record, path, root);
  }
  // TodoWrite réécrit toute la liste ; TaskCreate et TaskUpdate la modifient tâche par tâche.
  const todo = name === 'TodoWrite' ? TodoWriteSchema.safeParse(input) : null;
  if (todo?.success) {
    replaceTasks(
      record,
      todo.data.todos.map(({ content, status }) => ({ texte: content, etat: ETATS[status] })),
    );
  }
  const created = name === 'TaskCreate' ? TaskCreateSchema.safeParse(input) : null;
  if (created?.success) {
    const id = TASK_ID.exec(output)?.[1];
    if (id) record.tasks.set(id, { texte: created.data.subject, etat: 'a_faire' });
  }
  const update = name === 'TaskUpdate' ? TaskUpdateSchema.safeParse(input) : null;
  const task = update?.success ? record.tasks.get(String(update.data.taskId)) : undefined;
  if (update?.success && task) {
    const { taskId, status, subject } = update.data;
    if (status === 'deleted') record.tasks.delete(String(taskId));
    else {
      record.tasks.set(String(taskId), {
        texte: subject ?? task.texte,
        etat: status ? ETATS[status] : task.etat,
      });
    }
  }
}

// Les blocs d'outils ne se lisent que sur les messages `user` et `assistant` : les lignes `api-request-blob` en
// recopient (annexe 08), et chaque copie compterait une seconde fois la commande, l'erreur et la PR.
const messageBlocks = (line: Line): unknown[] =>
  (line.type === 'user' || line.type === 'assistant') && Array.isArray(line.message?.content)
    ? line.message.content
    : [];

// Un bloc tool_result relevé avec son appel ; rend vrai pour un résultat en erreur.
function recordResultBlock(
  record: FactsRecord,
  block: unknown,
  calls: ReadonlyMap<string, Call>,
  root: string | null,
): boolean {
  const result = ToolResultSchema.safeParse(block);
  if (!result.success) return false;
  const error = result.data.is_error === true;
  const call = calls.get(result.data.tool_use_id);
  if (call) recordResult(record, call, resultText(result.data.content), error, root);
  return error; // un refus de la personne compte ici : seul le relevé l'écarte (recordResult)
}

// Ce que les faits gardent d'un sous-agent ou d'un agent de workflow (T58, décision d'Amos du 27/11) : ses commandes
// réduites et ses outils en erreur, jamais ses fichiers, ses tâches, ses commits ni ses PR.
export type AgentActions = {
  debut: string | null; // l'heure de sa première ligne horodatée
  commandes: Commande[];
  outils: ReadonlyMap<string, number>;
};
export const COMMANDES_PAR_AGENT = 20;

// Ce que la traversée d'un fichier d'agent relève en plus de le juger (isExternalSubagent), par la mécanique de la tête
// sur un relevé neuf : ses appels, ses commandes et ses outils en erreur, et l'heure de sa première ligne horodatée.
type AgentSink = { record: FactsRecord; calls: Map<string, Call>; debut: string | null };

// Un agent d'un run de workflow (décision d'Amos du 23/11), lu une seule fois : un run pèse des dizaines de Mo, et le
// crochet de fin n'a que 15 s. `external` suit la règle de isExternalSubagent sans le rapport final : il compte par ses
// appels, fini ou non. Le run est lancé en tâche de fond, son texte n'entre dans la session qu'à sa notification de fin,
// et `externe`, une fois vrai, le reste (record-facts.ts) : exiger le rapport au crochet qui suit son lancement rendrait
// externes toutes ces sessions. `actions` : son relevé pour `commandes_agents`, entier même s'il est externe.
export function readWorkflowAgent(
  content: string,
  leonMcp: boolean,
  subagents?: Subagents,
): { external: boolean; actions: AgentActions } {
  const sink: AgentSink = { record: newFactsRecord(), calls: new Map(), debut: null };
  const external = isExternalSubagent(content, leonMcp, subagents, new Set(), false, sink);
  const commandes = sink.record.commands.slice(-COMMANDES_PAR_AGENT);
  return { external, actions: { debut: sink.debut, commandes, outils: sink.record.toolErrors } };
}

// Le relevé seul d'un fichier d'agent, par la même traversée : celui d'un sous-agent, que isExternalAnyCall a déjà jugé.
export const extractAgentActions = (content: string): AgentActions =>
  readWorkflowAgent(content, false).actions;

// Les commandes des agents d'une session et les outils en erreur, tête comprise. Les agents se rangent par leur première
// heure (sans heure, en dernier, dans l'ordre reçu), gardent chacun leurs 20 dernières commandes, puis les 100 dernières
// entrées restent : celles des plus récents, numérotés de 1 à k. Les outils : les 20 plus fréquents, à égalité par nom.
export function buildAgentCommands(
  agents: readonly AgentActions[],
  head: ReadonlyMap<string, number>,
): Pick<SessionFacts, 'commandes_agents' | 'outils_en_erreur'> {
  // Une heure absente ou illisible passe en dernier ; sort est stable, l'ordre reçu départage.
  const time = ({ debut }: AgentActions) => {
    const instant = Date.parse(debut ?? '');
    return Number.isNaN(instant) ? Number.POSITIVE_INFINITY : instant;
  };
  const entries = agents
    .filter((agent) => agent.commandes.length > 0)
    .sort((a, b) => {
      const [x, y] = [time(a), time(b)];
      return x === y ? 0 : x - y;
    })
    .flatMap((agent, index) =>
      agent.commandes.slice(-COMMANDES_PAR_AGENT).map((command) => ({ index, command })),
    )
    .slice(-COMMANDES_AGENTS_MAX);
  const first = entries[0]?.index ?? 0;
  const commandes = entries.map(({ index, command }) => ({ agent: index - first + 1, ...command }));

  const counts = new Map(head);
  for (const { outils } of agents) {
    for (const [outil, nombre] of outils) counts.set(outil, (counts.get(outil) ?? 0) + nombre);
  }
  const outils = [...counts]
    .sort(([a, x], [b, y]) => y - x || (a < b ? -1 : a > b ? 1 : 0))
    .slice(0, OUTILS_EN_ERREUR_MAX)
    .map(([outil, nombre]) => ({ outil, nombre }));
  // Un champ vide est absent : ni liste vide ni clé nulle.
  return {
    ...(outils.length > 0 && { outils_en_erreur: outils }),
    ...(commandes.length > 0 && { commandes_agents: commandes }),
  };
}

// Les gestes d'une session Claude Code, à partir de son JSONL. `root` est la racine du dépôt (chemin absolu) :
// les fichiers écrits ailleurs sont retirés ; null, hors de tout dépôt, aucun fichier. Les sous-agents
// (`isSidechain`) ne sont pas la session. `leonMcp` : le serveur `leon` de la configuration de Claude Code est celui de
// la connexion (leon-mcp.ts) ; faux, tout outil MCP compte. `subagents` : les échanges des sous-agents (T63), qui
// décident de `externe` ; un appel Agent ou Task absent de la table rend la session externe ; chacun est relevé une fois
// pour `commandes_agents` (extractAgentActions). `workflows` : les appels Workflow dont le run est local ; tout autre
// appel Workflow rend la session externe, comme celui d'un sous-agent (isExternalCall). `workflowAgents` : les relevés
// des agents de ses runs, faits par la CLI à la lecture (loadWorkflowRuns).
export function extractClaudeCodeFacts(
  content: string,
  root: string | null,
  leonMcp = false,
  subagents?: Subagents,
  workflows?: Workflows,
  workflowAgents: readonly AgentActions[] = [],
): SessionFacts {
  const visited = new Set<string>();
  const calls = new Map<string, Call>();
  const links: Pr[] = [];
  const record = newFactsRecord();
  let branch: string | null = null;
  let errors = 0;
  let external = false;
  let start: string | null = null;
  let end: string | null = null;

  for (const raw of content.split('\n')) {
    const line = parseLine(raw);
    if (!line || line.isSidechain) continue;
    if (line.timestamp) {
      start ??= line.timestamp;
      end = line.timestamp;
    }
    if (line.gitBranch) branch = line.gitBranch;
    if (line.type === 'pr-link') {
      const pr = PrSchema.safeParse({
        repo: line.prRepository,
        numero: line.prNumber,
        par: 'pr-link',
      });
      if (pr.success) links.push(pr.data);
    }
    for (const block of messageBlocks(line)) {
      const call = ToolUseSchema.safeParse(block);
      if (call.success) {
        calls.set(call.data.id, call.data);
        external ||=
          call.data.name === WORKFLOW_TOOL
            ? !workflows?.has(call.data.id)
            : isExternalAnyCall(call.data, leonMcp, subagents, visited);
      }
      if (recordResultBlock(record, block, calls, root)) errors++;
    }
  }

  return buildFacts(record, {
    links,
    branch,
    errors,
    external,
    echanges: parseClaudeCodeSession(content)?.turns.filter(isTypedTurn).length ?? 0,
    start,
    end,
    // shortcut: un sous-agent est lu ici une seconde fois, après son jugement (isExternalAnyCall) ; réunir les deux
    // lectures, comme pour un agent de workflow, si ses fichiers pèsent au crochet de fin.
    agents: [...(subagents?.values() ?? [])].map(extractAgentActions).concat(workflowAgents),
  });
}

// Les faits d'une session (C1), bornés, à partir de ce que son lecteur a relevé. `links` : les PR que l'outil écrit
// lui-même (pr-link de Claude Code), avant celles de gh pr create. `agents` : les relevés de ses sous-agents et agents de
// workflow (buildAgentCommands).
export function buildFacts(
  record: FactsRecord,
  session: {
    links: Pr[];
    branch: string | null;
    errors: number;
    external: boolean;
    echanges: number;
    start: string | null;
    end: string | null;
    agents?: readonly AgentActions[];
  },
): SessionFacts {
  // Les lignes pr-link d'abord, puis les URL de gh pr create : une PR n'y figure qu'une fois, et garde
  // « gh-pr-create » quand la session l'a créée (Claude Code écrit aussi sa ligne pr-link).
  const prs = new Map<string, Pr>();
  for (const pr of [...session.links, ...record.created]) {
    const key = `${pr.repo.toLowerCase()}#${pr.numero}`;
    if (!prs.has(key) || pr.par === 'gh-pr-create') prs.set(key, pr);
  }
  // Ce qui reste à faire passe avant ce qui est fait : la borne coupe d'abord ce qui est fait.
  const tasks = [...record.tasks.values()];
  const ordered = [
    ...tasks.filter((task) => task.etat !== 'fait'),
    ...tasks.filter((task) => task.etat === 'fait'),
  ];
  const { branch } = session;
  return {
    branche: branch === null || branch === 'HEAD' ? null : factText(branch),
    prs: [...prs.values()].slice(0, PRS_MAX),
    commits: [...record.commits].slice(-COMMITS_MAX),
    fichiers: [...record.files].slice(-FICHIERS_MAX).map((file) => factText(file)),
    commandes: record.commands.slice(-COMMANDES_MAX),
    taches: ordered
      .slice(0, TACHES_MAX)
      .map((task) => ({ texte: factText(task.texte, TEXTE_MAX), etat: task.etat })),
    erreurs: session.errors,
    ...buildAgentCommands(session.agents ?? [], record.toolErrors),
    externe: session.external,
    echanges: session.echanges,
    debut: session.start,
    fin: session.end,
  };
}
