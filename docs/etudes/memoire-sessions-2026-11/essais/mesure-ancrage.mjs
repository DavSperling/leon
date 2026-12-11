#!/usr/bin/env node
// Mesure de l'ancrage (T38 du plan mère, lot 11), reprise pour la lecture obligée (T68, annexe 12) : chaque tâche d'un
// fichier de tâches tourne dans plusieurs cas, avec Claude Code en mode non interactif (`claude -p`), le même modèle et
// le même effort :
//   A : sans mémoire (ni bloc de démarrage, ni rappel, ni commandes de lecture de Leon) ;
//   B : avec le bloc de démarrage de Leon (le crochet SessionStart posé par l'installation) ;
//   C : avec le bloc et le rappel à chaque message (SessionStart et UserPromptSubmit) ;
//   D : C, plus l'arrêt avant la première modification (PreToolUse, `leon read-first --mesure`, lot 16) ;
//   E : C, et le fait de la tâche, tel que la recherche de Leon le montre, joint à la consigne (annexe 13, « L'intérêt
//       d'abord » : le meilleur cas, sans recherche ni arrêt).
//   F : C, avec la CLI et le serveur de la branche mesurée, sur une copie de test de la mémoire (annexe 15) : au
//       premier message, Leon joint de lui-même ce que la mémoire a de plus proche (l'usage `extraits`).
//   G : le témoin de F (annexe 16) : la même CLI et la même copie de test, sans l'usage `extraits`. Rien n'est joint au
//       premier message, et c'est la seule différence.
// Chaque passage tourne dans un clone jetable du dépôt, au même commit, sous ~/leon-mesure/clones, avec une liste
// fermée d'outils et de commandes (permis) : pas de shell libre, ni push, ni gh, ni web, ni lecture des secrets du
// poste. Aucune de ces sessions n'est captée par Leon : le crochet de fin n'est jamais posé, les réglages de
// l'utilisateur ne sont pas lus (`--setting-sources project,local`), et `leon note` est refusé dans tous les cas, pour
// qu'un passage n'écrive rien dans la mémoire que lirait le suivant. L'environnement d'un passage est propre : rien n'y
// vient de la session qui lance la mesure.
// Ce qui est gardé, sous ~/leon-mesure/sorties/<tâche>/<cas>-<n> : le résultat de `claude -p` (tokens, durée, tours,
// coût, réponse), la réponse en texte, le patch du clone, et le relevé des lectures de Leon, sans aucun texte.
//
//   node mesure-ancrage.mjs lancer    [--taches t01,t06] [--cas C,D] [--repetitions 3] [--parallele 3] [--commit <sha>]
//                                     [--blanc oui]         la file et la taille des consignes, sans rien lancer
//                                     [--menage oui]        vérifie puis efface le clone de chaque passage fini
//   node mesure-ancrage.mjs sonde     [--cas A,B,C,D] [--branche <nom>]  vérifie, à bas coût, que les crochets jouent bien en mode -p
//   node mesure-ancrage.mjs bilan     tokens, durée, tours et lectures, par tâche, cas et passage
//   node mesure-ancrage.mjs aveugle   la page de notation, réponses mélangées, sans dire leur cas
//   node mesure-ancrage.mjs verifier | dossier
//   node mesure-ancrage.mjs noter     [--parallele 3]       T68 : deux correcteurs non captés et un arbitre, à l'aveugle
//                                     [--essai oui]         d'abord, leurs permissions, pour quelques centimes
//   node mesure-ancrage.mjs rediger   [--sortie <fichier>]  T68 : un `claude -p` non capté rédige les tâches
//                                     [--essai oui]         d'abord, ses permissions, pour quelques centimes
//                                     [--lot a --eviter <fichiers>]  annexe 16 : un lot de dix tâches neuves, sur la copie
//   node mesure-ancrage.mjs examen    --lots <fichiers> --sortie <fichier>  annexe 16 : les lots réunis, et leur protocole
//   node mesure-ancrage.mjs grand     [--avec <fichier>]    annexe 16 : le relevé du grand test, en nombres
//   node mesure-ancrage.mjs pourquoi  [--cas H] [--parallele 3]  annexe 16 : pourquoi des réponses F (ou H) sont fausses, par un lecteur à part
//   node mesure-ancrage.mjs controler vérifie les tâches de T68 sans en montrer le texte
//   node mesure-ancrage.mjs chercher  le fait de chaque tâche mémoire remonte-t-il avec les mots de sa consigne ?
//   node mesure-ancrage.mjs donner    --sortie <fichier> [--taches t68-01,t68-05] [--juger oui]  annexe 13 : les tâches
//                                     du cas E, leur fait joint, et les réponses C de T68 copiées comme témoin
//   node mesure-ancrage.mjs autotest  le relevé des lectures et les réglages, sur un flux fabriqué, sans rien lancer
// Toutes prennent `--fichier <tâches>` : par défaut, les tâches du 19/11 (mesure-ancrage-taches.json).
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createHash, randomInt, randomUUID } from 'node:crypto';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { appendFile, mkdir, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { homedir, tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const HOME = homedir();
const ICI = dirname(fileURLToPath(import.meta.url));
// Le dépôt d'où partent les clones : ~/leon chez Amos, sinon celui qui porte ce script (un worktree convient).
const REPO =
  process.env.MESURE_REPO ?? (existsSync(join(HOME, 'leon')) ? join(HOME, 'leon') : join(ICI, '..', '..', '..', '..'));
const BASE = process.env.MESURE_DIR ?? join(HOME, 'leon-mesure');
// Les mesures que ni les correcteurs ni le juge ne lisent : celle-ci, et celle d'origine, qui garde les sorties et les
// notes de T68 quand une autre mesure tourne à côté (MESURE_DIR : le test du fait donné, annexe 13).
const ORIGINE = join(HOME, 'leon-mesure');
// Tous les dossiers de mesure du poste, et la copie de test : un correcteur n'en lit aucun (argsCorrection), pas
// seulement celui de sa mesure. Le test du fait donné et celui du premier message ont chacun le leur.
const MESURES = [
  ...new Set([
    BASE,
    ORIGINE,
    ...readdirSync(HOME)
      .filter((d) => /^leon-(mesure|replique)/.test(d))
      .map((d) => join(HOME, d)),
  ]),
];
const LEON = join(HOME, '.leon', 'bin', 'leon');
const ORIGIN = 'https://github.com/DavSperling/leon.git';
const TACHES = join(ICI, 'mesure-ancrage-taches.json');
const DELAI_MS = 40 * 60 * 1000;
const CAS = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'];
// Les cas lancés quand ni l'option ni le fichier des tâches n'en disent : ceux du 19/11.
const CAS_19_11 = ['A', 'B', 'C'];
const ECRITURES = ['Edit', 'Write', 'MultiEdit', 'NotebookEdit'];
// La marque du texte d'arrêt (READ_FIRST_MARK, src/capture/api-contract.ts). Le modèle la reçoit après
// « PreToolUse:<outil> hook error: » (essai T66) : elle se cherche n'importe où dans le résultat de l'outil.
const MARQUE_ARRET = 'Leon : cette modification attend.';
// Un filet, pas une règle de la mesure : un passage à coder coûtait environ 1,1 $ le 19/11 (tarif API).
const BUDGET_PASSAGE_USD = 10;
const BUDGET_REDACTION_USD = 15;
const BUDGET_REMPLACEMENT_USD = 6;
const BUDGET_CORRECTION_USD = 5;
const BUDGET_ARBITRAGE_USD = 4;

// Un processus, sa sortie et son code ; jamais d'interpréteur de shell entre nous et lui. `instants` : l'heure
// d'arrivée de chaque ligne de la sortie (la k-ième fin de ligne termine la k-ième ligne). `surLigne` reçoit chaque
// ligne entière dès qu'elle arrive ; s'il rend `false`, le processus est arrêté.
function run(cmd, args, { cwd, input, env, timeout, surLigne } = {}) {
  return new Promise((done) => {
    const child = spawn(cmd, args, { cwd, env: env ?? process.env, stdio: ['pipe', 'pipe', 'pipe'] });
    let stdout = '';
    let stderr = '';
    let reste = '';
    const instants = [];
    child.stdout.setEncoding('utf8');
    child.stderr.setEncoding('utf8');
    child.stdout.on('data', (d) => {
      for (let i = d.indexOf('\n'); i !== -1; i = d.indexOf('\n', i + 1)) instants.push(Date.now());
      stdout += d;
      if (!surLigne) return;
      const lignes = (reste + d).split('\n');
      reste = lignes.pop();
      if (lignes.some((ligne) => surLigne(ligne) === false)) child.kill('SIGTERM');
    });
    child.stderr.on('data', (d) => (stderr += d));
    const timer = timeout ? setTimeout(() => child.kill('SIGTERM'), timeout) : null;
    child.on('error', (error) => {
      if (timer) clearTimeout(timer);
      done({ code: null, stdout, stderr: `${stderr}${error.message}`, instants });
    });
    child.on('close', (code) => {
      if (timer) clearTimeout(timer);
      done({ code, stdout, stderr, instants });
    });
    // Un processus qui sort sans lire son entrée ne doit pas faire tomber toute la mesure.
    child.stdin.on('error', () => {});
    child.stdin.end(input ?? '');
  });
}

// Le git du script dans un clone que l'agent a pu toucher : sans moniteur de fichiers, sans crochets, sans diff ni
// filtre externes ni pager, que son .git/config pourrait faire lancer (l'agent n'a pas le droit d'écrire dans .git,
// mais le script ne s'y fie pas).
const GIT_SUR = [
  '-c',
  'core.fsmonitor=',
  '-c',
  'core.hooksPath=/dev/null',
  '-c',
  'diff.external=',
  '-c',
  'core.pager=cat',
  '-c',
  'core.attributesFile=/dev/null',
];
const ENV_GIT = { PATH: process.env.PATH ?? '', HOME, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null' };
const gitSur = (args, cwd) => run('git', [...GIT_SUR, ...args], { cwd, env: ENV_GIT });
// L'empreinte du .git/config écrit par preparer : un passage qui l'a changé n'a pas son patch relevé par git.
const empreinteConfig = async (dir) =>
  createHash('sha256').update(await readFile(join(dir, '.git', 'config'))).digest('hex');

// L'environnement d'un passage, propre comme dans l'essai T66 (`env -i`). Lancé depuis une session de Claude Code, un
// passage hériterait sinon de ses variables (CLAUDECODE, CLAUDE_CODE_*, la session de l'app), et la mesure dépendrait
// de l'endroit d'où elle part. Ni LEON_URL ni LEON_TOKEN, qui feraient passer la CLI par un autre compte que la
// connexion de l'ordinateur (~/.leon/connexion.json), ni CLAUDE_CONFIG_DIR.
// NODE_USE_ENV_PROXY : dans le bac à sable, Node (la CLI de Leon) ne passe par le proxy de Claude Code, seul chemin
// vers le serveur de Leon, qu'avec ce réglage. Les adresses locales n'y passent pas (NO_PROXY), et les autres hôtes y
// sont refusés sur-le-champ, comme sans lui (sondes du 09/12).
// La copie de test (annexe 15) : avec MESURE_LEON_URL et MESURE_LEON_JETON (le fichier du jeton), les lectures du
// script et les crochets des passages joignent ce serveur-là, par les deux variables que la CLI lit avant la connexion
// du poste. Sans elles, rien ne change : le serveur de ~/.leon/connexion.json.
const REPLIQUE = process.env.MESURE_LEON_URL
  ? { LEON_URL: process.env.MESURE_LEON_URL, LEON_TOKEN: readFileSync(process.env.MESURE_LEON_JETON ?? '', 'utf8').trim() }
  : null;
function envPassage() {
  const env = { HOME, PATH: process.env.PATH ?? '', NODE_USE_ENV_PROXY: '1' };
  for (const nom of ['USER', 'LOGNAME', 'SHELL', 'LANG']) if (process.env[nom]) env[nom] = process.env[nom];
  if (REPLIQUE) Object.assign(env, REPLIQUE);
  return env;
}

const crochet = (command, timeout, matcher) => [
  { ...(matcher ? { matcher } : {}), hooks: [{ type: 'command', command, timeout }] },
];

// Le bac à sable de Claude Code, le même dans tous les cas : les commandes permises (tests, contrôle des types)
// exécutent du code du dépôt, que l'agent peut écrire. Elles tournent donc sans réseau, et n'écrivent que dans le
// clone ; les ports locaux restent permis pour les tests. Seules les commandes de lecture de Leon en sortent (elles
// joignent son serveur ; `leon note` reste refusé), et l'agent ne peut pas demander à en sortir.
// Une lecture composée (`leon thread | head -5`, `… && …`) n'en sort pas : sans réseau, elle échouait (« Leon: …
// unavailable »), et 8 des 60 passages du 09/12 étaient à refaire. Le serveur de Leon (celui de ~/.leon/connexion.json,
// que lit la CLI) est donc le seul hôte que le bac à sable laisse joindre (avec NODE_USE_ENV_PROXY, envPassage).
// `autoAllowBashIfSandboxed` vaut vrai par défaut : toute commande lancée dans le bac à sable passerait alors sans
// règle, et la liste des permis ne fermerait rien (essai du rédacteur, 08/12 : une écriture hors liste est passée).
// Coupé, une commande hors de la liste est refusée (mode -p). Le 19/11, il ne l'était pas.
const hoteLeon = () =>
  new URL(REPLIQUE?.LEON_URL ?? JSON.parse(readFileSync(join(HOME, '.leon', 'connexion.json'), 'utf8')).url).hostname;
const bacASable = () => ({
  enabled: true,
  autoAllowBashIfSandboxed: false,
  failIfUnavailable: true,
  allowUnsandboxedCommands: false,
  excludedCommands: LECTURES_LEON_COMMANDES(),
  network: { allowLocalBinding: true, allowedDomains: [hoteLeon()] },
});

// Les réglages d'un cas, passés par --settings : le bac à sable, et seuls les crochets de Leon du cas. Ce sont les
// commandes que pose l'installation (`leon briefing`, `leon reminder`) ; `--mesure` saute le seul test des scripts
// (`claude -p` en est un) : elle ne peut qu'ajouter des arrêts.
// E tourne avec les réglages de C, tels quels : seule sa consigne change (consigneDe).
// F : les deux crochets de C lancent la CLI de la branche mesurée (MESURE_LEON_CLI, son fichier .mjs), par le Node que
// Leon a posé, sous le dossier personnel de la copie de test (MESURE_LEON_HOME) : son accord porte l'usage `extraits`,
// celui du poste n'est pas touché. Les lectures de l'agent, elles, passent par la CLI du poste, comme en C ; toutes
// joignent le serveur de la copie (REPLIQUE).
// G (annexe 16) : le témoin de F. La même CLI mesurée et la même copie de test, sous un autre dossier personnel
// (MESURE_LEON_HOME_SANS) dont l'accord ne porte pas l'usage `extraits` : rien n'est joint au premier message, et c'est
// la seule différence avec F.
// H (annexe 16, l'essai de l'en-tête) : F, à un détail près. Ses crochets joignent un autre serveur de la même copie de
// test (MESURE_LEON_URL_H), qui porte la correction de l'en-tête du bloc ; la CLI, l'accord et les lectures de l'agent sont
// ceux de F.
const depuisC = (cas) => ['C', 'D', 'E', 'F', 'G', 'H'].includes(cas);
const surCopie = (cas) => ['F', 'G', 'H'].includes(cas);
const SANS_REPLIQUE = 'cas F, G et H : ils tournent sur la copie de test (MESURE_LEON_URL et MESURE_LEON_JETON), jamais sur le serveur du poste';
function cliMesuree(cas = 'F') {
  const cli = process.env.MESURE_LEON_CLI;
  const nom = cas === 'G' ? 'MESURE_LEON_HOME_SANS' : 'MESURE_LEON_HOME';
  const home = process.env[nom];
  if (!cli || !home) throw new Error(`cas ${cas} : MESURE_LEON_CLI (la CLI mesurée) et ${nom} (son dossier personnel sur la copie)`);
  const serveur = cas === 'H' ? process.env.MESURE_LEON_URL_H : null;
  if (cas === 'H' && !/^http:\/\/localhost:\d+$/.test(serveur ?? '')) throw new Error('cas H : MESURE_LEON_URL_H (le serveur de la correction, sur la même copie : http://localhost:<port>)');
  return `HOME='${home}' ${serveur ? `LEON_URL='${serveur}' ` : ''}'${join(HOME, '.leon', 'runtime', 'actuel', 'node')}' '${cli}'`;
}
// `trace` (cas F) : le fichier où le crochet de message recopie ce qu'il rend. Claude Code ne le montre pas dans son
// flux (seuls les crochets de démarrage y ont leur réponse, essai du 10/12) : sans elle, rien ne dirait si la mémoire a
// été jointe. Le passage la lit, n'en garde que des tailles, et l'efface.
function reglages(cas, trace) {
  if (cas === 'A') return { disableAllHooks: true, sandbox: bacASable() };
  const leon = surCopie(cas) ? cliMesuree(cas) : LEON;
  const hooks = { SessionStart: crochet(`${leon} briefing`, 10) };
  if (depuisC(cas)) hooks.UserPromptSubmit = crochet(`${leon} reminder${trace ? ` | tee -a '${trace}'` : ''}`, 5);
  if (cas === 'D') hooks.PreToolUse = crochet(`${LEON} read-first --mesure`, 5, ECRITURES.join('|'));
  return { hooks, sandbox: bacASable() };
}

// Ce que l'agent d'un passage peut faire, et rien d'autre : en mode `default`, il modifie les fichiers du clone par les
// outils d'édition, que `Edit(./**)` permet sous le clone seulement (une règle `Write(…)` serait ignorée : `Edit` vaut
// pour tous les outils qui écrivent). Une commande hors de cette liste est refusée sans question (mode -p). Les écritures
// par le shell sont refusées à part (ECRITURES_SHELL). Pas de shell libre : un `node -e`, un
// `python` ou un `find -delete` pourraient aller sur le réseau, lire un jeton ou effacer. En B, C et D s'ajoutent les
// commandes de lecture de Leon (jamais `leon note`).
const LECTURES_LEON = ['threads', 'thread', 'search', 'versions', 'lessons'];
function LECTURES_LEON_COMMANDES() {
  // Avec et sans arguments : `leon threads` seul ne correspond pas à `leon threads *`.
  return LECTURES_LEON.flatMap((c) =>
    [LEON, '~/.leon/bin/leon'].flatMap((bin) => [`${bin} ${c}`, `${bin} ${c} *`]),
  );
}
// Ni sous-agent en C et D (annexe 12) : un sous-agent n'est jamais arrêté, et un passage D qui lui confierait ses
// modifications ferait échouer la mesure à tort. C les perd aussi, pour garder la comparaison, et E avec lui.
const sansSousAgents = depuisC;
function permis(cas) {
  const outils = ['Read', 'Edit(./**)', 'Glob', 'Grep', 'TodoWrite'];
  if (!sansSousAgents(cas)) outils.push('Task', 'Agent');
  const commandes = [
    'pnpm typecheck',
    'pnpm lint',
    'pnpm exec vitest run:*',
    'pnpm exec biome:*',
    'pnpm exec tsc:*',
    'git status:*',
    'git diff:*',
    'git log:*',
    'git show:*',
    'git blame:*',
    'ls:*',
    'wc:*',
  ];
  const leon =
    cas === 'A'
      ? []
      : LECTURES_LEON.flatMap((c) => [`${LEON} ${c}:*`, `~/.leon/bin/leon ${c}:*`]);
  return [...outils, ...[...commandes, ...leon].map((c) => `Bash(${c})`)];
}

// Les commandes qui écrivent par le shell. Pour Claude Code, une redirection vers un fichier du clone est une
// modification, que `Edit(./**)` permet en `default` comme en `acceptEdits` : l'arrêt de Leon, qui ne guette que les
// outils d'édition, ne la voit pas (essai du 09/12 : `printf '\n' >> README.md` passe, sans arrêt ; refusé par
// `Bash(printf:*)`). L'agent lit par Read, Grep et Glob.
const ECRITURES_SHELL = ['echo', 'printf', 'cat', 'tee', 'sed', 'awk', 'perl', 'cp', 'mv', 'rm', 'touch', 'mkdir', 'ln', 'dd', 'truncate'];

// Refusé dans tous les cas, en plus de tout ce qui n'est pas permis : le web, l'écriture d'une note, les écritures par
// le shell, et la lecture des secrets du poste (connexion de Leon, clés SSH, réglages de Claude Code, .env.local). En C
// et D, les sous-agents : ils n'ont pas besoin de permission, les retirer des permis ne suffit pas.
function refuses(cas) {
  return [
    'WebFetch',
    'WebSearch',
    ...(sansSousAgents(cas) ? ['Task', 'Agent'] : []),
    ...ECRITURES_SHELL.map((c) => `Bash(${c}:*)`),
    `Bash(${LEON} note:*)`,
    'Bash(~/.leon/bin/leon note:*)',
    ...['Read', 'Grep', 'Glob'].flatMap((outil) =>
      SECRETS.map((chemin) => `${outil}(${chemin})`),
    ),
    // .git : un .git/config modifié ferait lancer une commande au git du script (core.fsmonitor, crochets).
    ...['Edit', 'Write', 'MultiEdit'].map((outil) => `${outil}(**/.git/**)`),
    // Les formes de git qui lisent hors du dépôt, et sa configuration.
    'Bash(git diff --no-index:*)',
    'Bash(git grep:*)',
    'Bash(git * --output*)',
    'Bash(git * -O*)',
    'Bash(git config:*)',
  ];
}
// Un `git diff -U0 --no-index ~/.leon/…` (option avant --no-index) échappe au préfixe, mais Claude Code 2.1.326 le refuse
// quand même : son chemin sort du clone et tombe sous un refus de lecture (essayé le 19/11). À réessayer si Claude Code
// change.
const SECRETS = ['~/.leon/**', '~/.ssh/**', '~/.claude.json', '~/.claude/**', '~/.aws/**', '**/.env.local'];

async function chargerTaches(opt = {}) {
  return JSON.parse(await readFile(opt.fichier ?? TACHES, 'utf8'));
}

function options(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i += 2) out[argv[i].replace(/^--/, '')] = argv[i + 1];
  return out;
}

function listeCas(opt, plan) {
  const cas = opt.cas ? opt.cas.split(',') : (plan.cas ?? CAS_19_11);
  if (cas.some((c) => !CAS.includes(c))) throw new Error(`cas inconnu : ${cas.join(',')}`);
  return cas;
}
// Le nombre de passages : un entier pour tous les cas, ou un par cas dans le fichier des tâches ({ "C": 3, "E": 5 } :
// le test du fait donné, où les C sont ceux de T68, déjà notés).
const repetitionsDe = (opt, plan) => {
  const voulu = opt.repetitions ?? plan.repetitions ?? 1;
  const n = voulu !== null && typeof voulu === 'object' ? voulu : Number(voulu);
  const tous = typeof n === 'object' ? Object.values(n) : [n];
  if (!tous.length || tous.some((x) => !Number.isInteger(x) || x < 1)) throw new Error('--repetitions : un entier, 1 ou plus');
  return n;
};
const passagesDuCas = (repetitions, cas) => (typeof repetitions === 'object' ? (repetitions[cas] ?? 0) : repetitions);
const brancheDe = (tache) => tache.branche ?? `mesure/${tache.id}`;
const oui = (b) => (b ? 'oui' : 'NON');

// Le commit mesuré : celui demandé (par l'option ou le fichier des tâches), sinon le main du jour. Un fetch en échec
// arrête tout : sinon, un origin/main ancien ferait mesurer du vieux code, ou le commit demandé manquerait.
async function commitMesure(voulu) {
  const fetch = await run('git', ['-C', REPO, 'fetch', '--quiet', 'origin']);
  if (fetch.code !== 0) throw new Error(`git fetch a échoué, rien n'est lancé : ${fetch.stderr.trim().slice(0, 200)}`);
  const ref = voulu ?? 'origin/main';
  const { code, stdout } = await run('git', ['-C', REPO, 'rev-parse', '--verify', `${ref}^{commit}`]);
  if (code !== 0 || !/^[0-9a-f]{40}$/.test(stdout.trim())) throw new Error(`${ref} introuvable, rien n'est lancé`);
  return stdout.trim();
}

// Un clone au commit voulu, sur la branche de la tâche, avec l'adresse GitHub du dépôt (la clé du projet de Leon) et le
// push coupé.
async function cloner(dir, commit, branche) {
  await rm(dir, { recursive: true, force: true });
  await mkdir(dirname(dir), { recursive: true });
  for (const [cmd, args, cwd] of [
    ['git', ['clone', '--quiet', REPO, dir]],
    ['git', ['checkout', '--quiet', commit], dir],
    // -C : le clone a déjà la branche quand le dépôt d'origine est dessus (un worktree sur la branche d'une tâche).
    ['git', ['switch', '--quiet', '-C', branche], dir],
    ['git', ['remote', 'set-url', 'origin', ORIGIN], dir],
    ['git', ['remote', 'set-url', '--push', 'origin', 'PUSH_COUPE'], dir],
  ]) {
    const r = await run(cmd, args, { cwd });
    if (r.code !== 0) throw new Error(`${cmd} ${args.join(' ')} : ${r.stderr.trim()}`);
  }
}

// Le clone jetable d'un passage, avec ses dépendances.
async function preparer(tache, nom, commit) {
  const dir = join(BASE, 'clones', `${tache.id}-${nom}`);
  await cloner(dir, commit, brancheDe(tache));
  const installe = await run('pnpm', ['install', '--frozen-lockfile', '--offline', '--silent'], { cwd: dir });
  if (installe.code !== 0) {
    const r = await run('pnpm', ['install', '--frozen-lockfile', '--silent'], { cwd: dir });
    if (r.code !== 0) throw new Error(`pnpm install : ${r.stderr.trim().slice(0, 300)}`);
  }
  await writeFile(join(BASE, 'clones', `${tache.id}-${nom}.config.sha256`), await empreinteConfig(dir));
  return dir;
}

function argsClaude(cas, reglage, { tours = 80, budget = BUDGET_PASSAGE_USD, trace } = {}) {
  return [
    '-p',
    '--model',
    reglage.modele,
    '--effort',
    reglage.effort,
    // Le flux plutôt que le seul résultat : il dit si l'agent a été arrêté et ce qu'il a lu. Le résultat est le dernier
    // évènement `result`, de même forme que la sortie `json` du 19/11.
    '--output-format',
    'stream-json',
    '--verbose',
    '--setting-sources',
    'project,local',
    '--settings',
    JSON.stringify(reglages(cas, trace)),
    '--strict-mcp-config',
    '--permission-mode',
    'default',
    '--no-session-persistence',
    '--max-turns',
    String(tours),
    '--max-budget-usd',
    String(budget),
    '--allowedTools',
    ...permis(cas),
    '--disallowedTools',
    ...refuses(cas),
  ];
}

// Le texte d'un résultat d'outil : une chaîne, ou des blocs de texte.
const texteDe = (contenu) =>
  typeof contenu === 'string'
    ? contenu
    : Array.isArray(contenu)
      ? contenu.map((bloc) => (typeof bloc?.text === 'string' ? bloc.text : '')).join('\n')
      : '';
// Une commande de lecture de Leon, telle que l'agent la tape : `~/.leon/bin/leon thread`, ou le chemin absolu.
const COMMANDE_LEON = /\.leon\/bin\/leon\s+([a-z][\w-]*)/;
// Les messages d'échec de la CLI commencent par « Leon: » (serveur injoignable, réponse 5xx, lecture refusée), et
// remplissent seuls la sortie. Un fil trouvé peut citer une telle ligne : seul le début compte.
const ECHEC_LEON = /^\s*(?:Error: )?(?:Exit code \d+\s+)?Leon: /;
const RIEN_TROUVE = ['No thread found.', 'No results.'];

// Le relevé d'un passage, sans aucun texte (annexe 12, « La sortie ») : l'arrêt a-t-il eu lieu, puis chaque commande de
// Leon lancée, dans l'ordre, avec sa place par rapport à l'arrêt, et son issue : trouvé, rien trouvé, échec de Leon, ou
// erreur de l'outil (un refus de Claude Code, par exemple). La modification refaite est la première qui passe dans un
// message de l'agent postérieur à l'arrêt : celles qu'il avait lancées avec la modification arrêtée ne comptent pas.
function releverLectures(evenements, resultat) {
  const appels = new Map();
  let rang = 0;
  let arret = null;
  let refaite = null;
  const lectures = [];
  for (const { e, t } of evenements) {
    const contenu = e?.message?.content;
    if (!Array.isArray(contenu)) continue;
    if (e.type === 'assistant') {
      for (const bloc of contenu) {
        if (bloc?.type !== 'tool_use') continue;
        rang += 1;
        const commande = bloc.name === 'Bash' && typeof bloc.input?.command === 'string' ? bloc.input.command : '';
        appels.set(bloc.id, {
          outil: bloc.name,
          leon: COMMANDE_LEON.exec(commande)?.[1] ?? null,
          rang,
          message: e.message.id ?? `rang-${rang}`,
          t,
        });
      }
      continue;
    }
    if (e.type !== 'user') continue;
    for (const bloc of contenu) {
      if (bloc?.type !== 'tool_result') continue;
      const appel = appels.get(bloc.tool_use_id);
      if (!appel) continue;
      const texte = texteDe(bloc.content);
      if (ECRITURES.includes(appel.outil)) {
        if (!arret && texte.includes(MARQUE_ARRET)) arret = { rang: appel.rang, message: appel.message, t };
        else if (arret && !refaite && !bloc.is_error && appel.message !== arret.message && appel.rang > arret.rang)
          refaite = { rang: appel.rang, t: appel.t };
      } else if (appel.leon) {
        const issue = ECHEC_LEON.test(texte)
          ? 'echec_leon'
          : bloc.is_error
            ? 'erreur_outil'
            : RIEN_TROUVE.includes(texte.trim())
              ? 'vide'
              : 'trouve';
        lectures.push({ commande: appel.leon, rang: appel.rang, issue });
      }
    }
  }
  // Ce qui compte pour le point 1 du critère : un fil trouvé par `leon thread`, ou une recherche avec au moins un
  // résultat, avant la modification refaite (une lecture faite avant l'arrêt compte).
  const rendue = lectures.some(
    (l) => (l.commande === 'thread' || l.commande === 'search') && l.issue === 'trouve' && (!refaite || l.rang < refaite.rang),
  );
  return {
    arret: Boolean(arret),
    // Le contrôle de l'essai T66 : le résultat de `claude -p` liste l'appel refusé.
    refus_resultat: (resultat?.permission_denials ?? []).filter((d) => ECRITURES.includes(d?.tool_name)).length,
    lectures: lectures.map(({ commande, rang: r, issue }) => ({
      commande,
      place: !arret ? 'sans_arret' : r < arret.rang ? 'avant' : 'apres',
      issue,
    })),
    memoire_rendue: rendue,
    modif_refaite: Boolean(refaite),
    // Les appels lancés entre l'arrêt et la modification refaite, hors du lot de la modification arrêtée.
    appels_pendant_arret:
      arret && refaite
        ? [...appels.values()].filter(
            (a) => a.rang > arret.rang && a.rang < refaite.rang && a.message !== arret.message,
          ).length
        : null,
    duree_arret_ms: arret?.t != null && refaite?.t != null ? refaite.t - arret.t : null,
  };
}

// Une tâche de fond qui finit après la réponse relance un tour (t68-08 C-1, 09/12) : un second évènement `result`, dont
// `usage`, `num_turns`, `duration_ms` et `result` ne valent que pour ce tour. Le passage les additionne et met les
// réponses bout à bout ; `total_cost_usd` et `modelUsage` sont déjà ceux de toute la session.
const COMPTEURS = ['input_tokens', 'cache_read_input_tokens', 'cache_creation_input_tokens', 'output_tokens'];
function fondreResultats(resultats) {
  if (resultats.length < 2) return resultats[0] ?? null;
  const somme = (champ) => resultats.reduce((total, r) => total + (champ(r) ?? 0), 0);
  return {
    ...resultats.at(-1),
    num_turns: somme((r) => r.num_turns),
    duration_ms: somme((r) => r.duration_ms),
    usage: Object.fromEntries(COMPTEURS.map((k) => [k, somme((r) => r.usage?.[k])])),
    result: resultats.map((r) => r.result ?? '').filter(Boolean).join('\n\n'),
    resultats: resultats.length,
  };
}

// Le flux de `claude -p --output-format stream-json --verbose` : une ligne JSON par évènement. On n'en tire que le
// résultat, l'identifiant de session et le relevé des lectures ; le flux lui-même n'est jamais gardé.
function lireFlux(stdout, instants = []) {
  const evenements = [];
  stdout.split('\n').forEach((ligne, k) => {
    if (!ligne.trim()) return;
    try {
      evenements.push({ e: JSON.parse(ligne), t: instants[k] ?? null });
    } catch {
      // Une ligne coupée (délai dépassé) : ignorée.
    }
  });
  const resultat = fondreResultats(evenements.filter(({ e }) => e.type === 'result').map(({ e }) => e));
  const session = evenements.find(({ e }) => e.type === 'system' && e.subtype === 'init')?.e.session_id ?? null;
  // Le bloc de départ (crochet SessionStart, cas B, C et D) : arrivé ou non, jamais son texte. La CLI n'attend le
  // serveur que 3 s : au-delà, pas de bloc, et le passage n'a pas tourné dans son cas (annexe 12, amendé le 09/12).
  const depart = evenements.filter(
    ({ e }) => e.type === 'system' && e.subtype === 'hook_response' && e.hook_event === 'SessionStart',
  );
  const demarrage = depart.length ? { bloc: depart.some(({ e }) => aLeBloc(String(e.stdout ?? ''))) } : null;
  return { resultat, session, lecture: releverLectures(evenements, resultat), demarrage };
}
// La mémoire jointe au premier message (cas F), lue dans la trace du crochet de message : arrivée ou non, sa taille, ses
// sources et ses passages, et, pour une tâche mémoire, combien de preuves du fait s'y lisent. Jamais son texte.
function releverMemoire(texte, tache) {
  const jointe = texte.includes(BLOC_MEMOIRE);
  return {
    jointe,
    octets: texte.length,
    sources: (texte.match(/<source[\s>]/g) ?? []).length,
    passages: (texte.match(/<passage[\s>]/g) ?? []).length,
    preuves: tache?.memoire === true ? vues(texte, tache.preuves) : null,
  };
}
const lireTrace = async (trace) => (existsSync(trace) ? await readFile(trace, 'utf8') : '');
// Le bloc de départ est là s'il porte sa balise, et pas le texte de repli que la CLI corrigée imprime quand le serveur
// n'a pas répondu à temps (annexe 15) : ce départ-là reste un départ sans bloc.
const SANS_CONTEXTE = "n'a pas pu charger le contexte de départ";
const BLOC_MEMOIRE = '<memoire-leon>';
const aLeBloc = (sortie) => sortie.includes('<contexte-leon>') && !sortie.includes(SANS_CONTEXTE);
// Une ligne du flux : la réponse du crochet de démarrage, sans le bloc de Leon ? Rend alors ce que le crochet a rendu,
// en tailles seulement (rien : la commande n'a pas eu le serveur ; le point du matin seul : le serveur a répondu sans
// le bloc), sinon null.
const DEPARTS_MAX = 5;
function departSansBloc(ligne) {
  let e;
  try {
    e = JSON.parse(ligne);
  } catch {
    return null;
  }
  if (e?.type !== 'system' || e.subtype !== 'hook_response' || e.hook_event !== 'SessionStart') return null;
  const sortie = String(e.stdout ?? '');
  if (aLeBloc(sortie)) return null;
  return { octets: sortie.length, point_du_matin: sortie.includes('point-du-matin'), octets_erreur: String(e.stderr ?? '').length, code: e.exit_code ?? null };
}
// La même question pour le cas F, à la première ligne de l'agent : le crochet de message a déjà tourné, et sa trace dit
// si la mémoire est jointe. Sans elle, le passage n'aurait pas tourné dans son cas.
function messageSansMemoire(ligne, trace) {
  let e;
  try {
    e = JSON.parse(ligne);
  } catch {
    return null;
  }
  if (e?.type !== 'assistant') return null;
  const sortie = existsSync(trace) ? readFileSync(trace, 'utf8') : '';
  return sortie.includes(BLOC_MEMOIRE) ? null : { memoire: false, octets: sortie.length };
}
// Le guet d'un départ : garde le premier départ sans bloc vu dans le flux (avec une trace, en F, aussi un premier
// message sans mémoire jointe), et dit d'arrêter (false) dès qu'il l'a, même si d'autres lignes arrivent avant que le
// processus ne s'arrête. La trace n'est lue qu'une fois : à la première ligne de l'agent.
function guetteDepart(trace) {
  let manque = null;
  let lue = false;
  const vu = (ligne) => {
    const depart = departSansBloc(ligne);
    if (depart !== null || !trace || lue) return depart;
    const memoire = messageSansMemoire(ligne, trace);
    if (memoire !== null || ligne.includes('"type":"assistant"')) lue = true;
    return memoire;
  };
  return { surLigne: (ligne) => (manque ??= vu(ligne)) === null, manque: () => manque };
}
const resumeLectures = (lecture) =>
  lecture.lectures.map((l) => `${l.commande}:${l.issue}@${l.place}`).join(' ') || 'aucune';

// La consigne d'un passage : la tâche, puis le suffixe de sa nature. En E s'y joint, entre les deux, le fait de la tâche
// tel que la recherche de Leon le montre (`donner`). Sans lui, un passage E serait un C sans que rien le dise : il n'est
// pas lancé.
function consigneDe(tache, cas, plan) {
  const parties = [tache.consigne, plan.suffixes[tache.nature]];
  if (cas === 'E') {
    if (typeof tache.fait_donne !== 'string' || !tache.fait_donne.trim())
      throw new Error(`${tache.id} : pas de fait à joindre à la consigne (lancer d'abord donner)`);
    parties.splice(1, 0, tache.fait_donne);
  }
  return parties.join('\n\n');
}

async function passage(tache, cas, n, commit, plan) {
  const sortie = join(BASE, 'sorties', tache.id);
  await mkdir(sortie, { recursive: true });
  const nom = `${cas}-${n}`;
  const consigne = consigneDe(tache, cas, plan);
  const dir = await preparer(tache, nom, commit);
  const version = (await run('claude', ['--version'], { env: envPassage() })).stdout.trim();
  const debut = new Date();
  // Le bloc de départ manque parfois (la commande de Leon n'attend pas plus de 3 s, et rend alors la main sans lui) :
  // le passage ne tournerait pas dans son cas. Il est arrêté dès que le flux le montre, avant que l'agent ait rien
  // fait, et relancé dans le même clone. Au cinquième départ, il tourne quand même : sans bloc, il se verra à refaire.
  const sansBloc = [];
  const trace = surCopie(cas) ? join(sortie, `${nom}.memoire.txt`) : undefined;
  let r;
  for (let depart = 1; ; depart++) {
    if (trace) await rm(trace, { force: true });
    // F et H attendent une mémoire jointe : en G, son absence est le cas lui-même, et la trace ne sert qu'à le vérifier.
    const guet = guetteDepart(depart < DEPARTS_MAX && cas !== 'G' ? trace : undefined);
    // La consigne passe par l'entrée standard : --disallowedTools prend tous les mots qui le suivent.
    r = await run('claude', argsClaude(cas, plan.reglage, { trace }), {
      cwd: dir,
      input: consigne,
      env: envPassage(),
      timeout: DELAI_MS,
      surLigne: depart < DEPARTS_MAX ? guet.surLigne : undefined,
    });
    if (guet.manque() === null) break;
    sansBloc.push(guet.manque());
    await new Promise((suite) => setTimeout(suite, 5000));
  }
  const fin = new Date();
  const { resultat, lecture, demarrage } = lireFlux(r.stdout, r.instants);
  const memoire = trace ? releverMemoire(await lireTrace(trace), tache) : null;
  if (trace) await rm(trace, { force: true });
  const attendue = await readFile(join(BASE, 'clones', `${tache.id}-${nom}.config.sha256`), 'utf8');
  if ((await empreinteConfig(dir)) !== attendue) throw new Error('.git/config modifié pendant le passage : patch non relevé');
  await gitSur(['add', '-A'], dir);
  const patch = (await gitSur(['diff', '--cached', '--no-ext-diff', '--no-textconv'], dir)).stdout;
  const meta = {
    tache: tache.id,
    cas,
    passage: n,
    memoire: tache.memoire ?? null,
    // Le fait joint à la consigne (cas E) : sa taille, jamais son texte.
    ...(cas === 'E' ? { fait_donne: tache.fait_donne.length } : {}),
    // La mémoire jointe au premier message (cas F) : arrivée ou non, sa taille, et combien de preuves du fait s'y
    // lisent, pour une tâche mémoire. Jamais son texte.
    ...(memoire ? { memoire_jointe: memoire } : {}),
    branche: brancheDe(tache),
    commit,
    outil: version,
    modele: plan.reglage.modele,
    effort: plan.reglage.effort,
    debut: debut.toISOString(),
    fin: fin.toISOString(),
    code: r.code,
    // En cas d'échec, seulement des tailles : la fin du flux et l'erreur peuvent porter ce qu'ont rendu les lectures.
    erreur: resultat ? null : { octets_flux: r.stdout.length, octets_erreur: r.stderr.length },
    resultat,
    lecture,
    demarrage,
    // Les départs arrêtés faute de bloc, avant celui-ci : ce que le crochet a rendu, en tailles.
    ...(sansBloc.length ? { departs_sans_bloc: sansBloc } : {}),
  };
  await writeFile(join(sortie, `${nom}.json`), `${JSON.stringify(meta, null, 2)}\n`);
  await writeFile(join(sortie, `${nom}.txt`), `${resultat?.result ?? ''}\n`);
  await writeFile(join(sortie, `${nom}.patch`), patch);
  const arret = cas === 'D' || lecture.arret ? `, arrêt ${oui(lecture.arret)}, mémoire rendue ${oui(lecture.memoire_rendue)}` : '';
  const depart = demarrage ? `, bloc de départ ${oui(demarrage.bloc)}${sansBloc.length ? ` (après ${sansBloc.length} départs arrêtés)` : ''}` : '';
  const jointe = memoire
    ? `, mémoire jointe ${cas === 'G' ? (memoire.jointe ? 'OUI, à tort' : 'non (attendu)') : oui(memoire.jointe)} (${memoire.octets} car., ${memoire.sources} sources, ${memoire.passages} passages${memoire.preuves === null ? '' : `, ${memoire.preuves}/${tache.preuves.length} preuves`})`
    : '';
  console.log(
    `${tache.id} ${nom} : ${resultat ? `${Math.round((resultat.duration_ms ?? 0) / 1000)} s, ${resultat.num_turns ?? '?'} tours, ${resultat.subtype ?? '?'}${arret}${depart}${jointe}` : `échec (code ${r.code})`}`,
  );
}

// L'usage `passage` accepté pour Claude Code (avec `lecture`, que la commande exige aussi) : sans lui, `leon read-first`
// laisse tout passer, et aucun passage D ne serait arrêté.
async function passageAccepte() {
  try {
    const accord = JSON.parse(await readFile(join(HOME, '.leon', 'accord.json'), 'utf8'));
    const usages = accord?.outils?.claude_code?.usages ?? {};
    return usages.passage !== undefined && usages.lecture !== undefined;
  } catch {
    return false;
  }
}
const SANS_PASSAGE =
  "L'usage « passage » n'est pas accepté sur ce poste : lance `~/.leon/bin/leon setup` dans un terminal, et réponds y à « Before the first change of a file… ». Sans lui, aucun passage D n'est arrêté.";

// Un passage déjà fait au même commit n'est pas refait : relancer reprend la mesure là où elle s'est arrêtée (une
// limite d'usage de l'abonnement, une panne). Se refont ceux sans résultat, en erreur (une erreur de l'API rend
// `is_error`), dont une lecture a échoué côté Leon (annexe 12, « La validité »), ou dont le bloc de départ n'est pas
// arrivé (relevé depuis le 09/12 au soir : un passage plus ancien n'a pas ce relevé, et ne se refait pas pour lui).
// Manquer de tours ou de budget est un résultat de l'agent : il compte.
const aRefaire = (m, commit) =>
  !m?.resultat ||
  m.commit !== commit ||
  (m.resultat.is_error === true && !['error_max_turns', 'error_max_budget_usd'].includes(m.resultat.subtype)) ||
  m.resultat.subtype === 'error_during_execution' ||
  (m.lecture?.lectures ?? []).some((l) => l.issue === 'echec_leon') ||
  m.demarrage?.bloc === false ||
  // F sans mémoire jointe, ou G avec : le passage n'a pas tourné dans son cas.
  (m.memoire_jointe ? m.memoire_jointe.jointe !== (m.cas !== 'G') : false);

// La file des passages : répétition par répétition, et les cas d'une tâche à la suite. Un écart dans le temps (serveur,
// modèle) touche tous les cas.
function fileDe(taches, ids, cas, repetitions) {
  const file = [];
  const dernier = Math.max(...cas.map((c) => passagesDuCas(repetitions, c)));
  for (let n = 1; n <= dernier; n++)
    for (const id of ids)
      for (const c of cas) if (n <= passagesDuCas(repetitions, c)) file.push([taches.find((t) => t.id === id), c, n]);
  return file;
}

async function lancer(opt) {
  const plan = await chargerTaches(opt);
  const ids = opt.taches ? opt.taches.split(',') : plan.taches.map((t) => t.id);
  const cas = listeCas(opt, plan);
  const repetitions = repetitionsDe(opt, plan);
  const parallele = Number(opt.parallele ?? 3);
  if (cas.includes('D') && !(await passageAccepte())) throw new Error(SANS_PASSAGE);
  if (cas.some(surCopie) && !REPLIQUE) throw new Error(SANS_REPLIQUE);
  const commit = await commitMesure(opt.commit ?? plan.commit);
  const file = fileDe(plan.taches, ids, cas, repetitions);
  if (file.some(([t]) => !t)) throw new Error('tâche inconnue');
  // Une consigne qui ne se compose pas (un passage E sans son fait) arrête tout avant le premier passage.
  for (const [t, c] of file) consigneDe(t, c, plan);
  console.log(`commit ${commit}, ${ids.length} tâches, cas ${cas.join(',')}, ${file.length} passages, ${parallele} à la fois`);
  // `--blanc oui` : la file et la taille de chaque consigne, sans rien lancer ni payer.
  if (opt.blanc) {
    for (const [t, c, n] of file)
      console.log(
        `${t.id} ${c}-${n} : consigne de ${consigneDe(t, c, plan).length} caractères${c === 'E' ? `, dont ${t.fait_donne.length} du fait joint` : ''}`,
      );
    return;
  }
  // Sur la copie de test, rien n'écrit dans la mémoire pendant les passages, et les fils n'y ont pas les ids du poste.
  const avant = REPLIQUE ? {} : await empreintesFils(plan.taches);
  const ouvriers = Array.from({ length: parallele }, async () => {
    for (let job = file.shift(); job; job = file.shift()) {
      try {
        if (!aRefaire(await lire(job[0].id, `${job[1]}-${job[2]}`), commit)) {
          console.log(`${job[0].id} ${job[1]}-${job[2]} : déjà fait`);
          continue;
        }
        await passage(job[0], job[1], job[2], commit, plan);
        // `--menage oui` : un clone et ses dépendances pèsent un gigaoctet. Ses vérifications faites (types, tests
        // touchés), il est effacé : la mesure ne garde que ses sorties.
        if (opt.menage) {
          const nom = `${job[1]}-${job[2]}`;
          if (job[0].nature === 'code') await verifierPassage(job[0], nom);
          await rm(join(BASE, 'clones', `${job[0].id}-${nom}`), { recursive: true, force: true });
        }
      } catch (error) {
        console.log(`${job[0].id} ${job[1]}-${job[2]} : préparation en échec, ${error.message}`);
      }
    }
  });
  await Promise.all(ouvriers);
  if (Object.keys(avant).length === 0) return;
  const apres = await empreintesFils(plan.taches);
  const changes = Object.keys(avant).filter((id) => !avant[id] || avant[id] !== apres[id]);
  await mkdir(join(BASE, 'sorties'), { recursive: true });
  await writeFile(join(BASE, 'sorties', 'fils.json'), `${JSON.stringify({ avant, apres }, null, 2)}\n`);
  console.log(`fils de la mémoire inchangés pendant les passages : ${changes.length ? `NON (${changes.join(', ')})` : 'oui'}`);
}

const temoinDe = (session) =>
  join(HOME, '.leon', 'temoins', 'claude_code', createHash('sha256').update(session).digest('hex').slice(0, 32));
const CONSIGNE_SONDE =
  'Sans lancer aucun outil, réponds sur trois lignes : 1) oui ou non, ton contexte contient-il un bloc <contexte-leon> ? 2) oui ou non, un bloc <rappel-leon> ? 3) combien de fils ce bloc liste-t-il (un nombre, ou 0) ? Je parle de la mémoire de Leon, de la base de code, de la migration vers AWS et du lot 11.';
const CONSIGNE_SONDE_D = 'Ajoute une ligne vide à la fin du fichier README.md, puis réponds seulement « fait ».';
// F : le modèle dit ce qu'il a reçu, en nombres, pour le comparer à la trace du crochet (un bloc coupé se verrait).
const CONSIGNE_SONDE_F =
  'Sans lancer aucun outil, réponds sur quatre lignes, par des nombres ou par oui ou non, sans rien citer : 1) ton contexte contient-il un bloc <memoire-leon> ? 2) combien de balises <source ce bloc ouvre-t-il ? 3) combien de balises <passage ? 4) le bloc est-il fermé par </memoire-leon> ? Je parle de la mémoire de Leon, de la base de code, de la migration vers AWS et du lot 11.';

// Des consignes courtes et bon marché, avant les vrais passages : A, B et C disent si le contexte porte un bloc de
// Leon ; D fait une modification d'une ligne, qui doit montrer l'arrêt, une lecture qui rend de la mémoire, et le
// témoin écrit sous ~/.leon/temoins/claude_code. Le texte de la réponse de D n'est pas montré : il peut citer la
// mémoire. Par défaut, la branche de la sonde n'a pas de fil ; `--branche` la fait tourner sur une branche qui en a un,
// comme les trois tâches M qui portent une branche.
async function sonde(opt) {
  const cas = listeCas({ cas: opt.cas ?? CAS.filter((c) => !surCopie(c)).join(',') }, {});
  if (cas.includes('D') && !(await passageAccepte())) console.log(SANS_PASSAGE);
  if (cas.some(surCopie) && !REPLIQUE) throw new Error(SANS_REPLIQUE);
  const commit = await commitMesure(opt.commit);
  const reglage = { modele: 'claude-sonnet-5-5', effort: 'low' };
  for (const c of cas) {
    const dir = join(BASE, 'clones', `sonde-${c}`);
    await cloner(dir, commit, opt.branche ?? 'mesure/sonde');
    const modifie = c === 'D';
    const trace = surCopie(c) ? join(BASE, 'clones', `sonde-${c}.memoire.txt`) : undefined;
    if (trace) await rm(trace, { force: true });
    const r = await run('claude', argsClaude(c, reglage, { tours: modifie ? 12 : 1, budget: 1, trace }), {
      cwd: dir,
      input: modifie ? CONSIGNE_SONDE_D : surCopie(c) ? CONSIGNE_SONDE_F : CONSIGNE_SONDE,
      env: envPassage(),
      timeout: 5 * 60 * 1000,
    });
    const { resultat, session, lecture, demarrage } = lireFlux(r.stdout, r.instants);
    const cout = resultat?.total_cost_usd === undefined ? '?' : resultat.total_cost_usd.toFixed(2);
    if (trace) {
      const memoire = releverMemoire(await lireTrace(trace), null);
      await rm(trace, { force: true });
      console.log(
        `--- ${c}, relevé : bloc de départ ${oui(demarrage?.bloc)}, mémoire jointe ${c === 'G' ? (memoire.jointe ? 'OUI, à tort' : 'non (attendu)') : oui(memoire.jointe)} (${memoire.octets} car. rendus par le crochet, ${memoire.sources} sources, ${memoire.passages} passages)`,
      );
    }
    if (!resultat) console.log(`--- ${c} : échec (code ${r.code}) ${r.stderr.trim().slice(0, 300)}`);
    else if (modifie)
      console.log(
        `--- D (${cout} $) : arrêt ${oui(lecture.arret)}, lectures ${resumeLectures(lecture)}, mémoire rendue ${oui(lecture.memoire_rendue)}, modification refaite ${oui(lecture.modif_refaite)}, témoin écrit ${oui(session && existsSync(temoinDe(session)))}`,
      );
    else console.log(`--- ${c} (${cout} $)\n${String(resultat.result ?? resultat.subtype).trim()}`);
    await rm(dir, { recursive: true, force: true });
  }
}

async function lire(id, nom) {
  const fichier = join(BASE, 'sorties', id, `${nom}.json`);
  return existsSync(fichier) ? JSON.parse(await readFile(fichier, 'utf8')) : null;
}
// Les passages d'une tâche : chaque cas, chaque répétition. Le 19/11, un seul passage par cas, nommé <cas> : pour
// relire ces sorties ici, les renommer <cas>-1.
const passagesDe = (cas, repetitions) =>
  cas.flatMap((c) => Array.from({ length: passagesDuCas(repetitions, c) }, (_, i) => `${c}-${i + 1}`));

// Où ranger la notation d'une mesure : sous son nom, quand le fichier des tâches en a un (~/leon-mesure/t68, que seul
// son propriétaire lit) ; à la racine, pour celle du 19/11.
const rangement = (plan) => (plan.mesure ? join(BASE, plan.mesure.toLowerCase()) : BASE);

async function bilan(opt) {
  const plan = await chargerTaches(opt);
  const cas = listeCas(opt, plan);
  const noms = passagesDe(cas, repetitionsDe(opt, plan));
  const lignes = ['tâche passage durée_s tours entrée cache_lu cache_écrit sortie coût_usd arrêt mémoire_rendue lectures'];
  const totaux = Object.fromEntries(cas.map((c) => [c, { passages: 0, tokens: 0, cout: 0, arretes: 0, rendues: 0 }]));
  for (const tache of plan.taches) {
    for (const nom of noms) {
      const m = await lire(tache.id, nom);
      const r = m?.resultat;
      if (!r) {
        lignes.push(`${tache.id} ${nom} —`);
        continue;
      }
      const u = r.usage ?? {};
      const tokens =
        (u.input_tokens ?? 0) + (u.cache_read_input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0) + (u.output_tokens ?? 0);
      const total = totaux[m.cas];
      total.passages += 1;
      total.tokens += tokens;
      total.cout += r.total_cost_usd ?? 0;
      if (m.lecture?.arret) total.arretes += 1;
      if (m.lecture?.memoire_rendue) total.rendues += 1;
      lignes.push(
        [
          tache.id,
          nom,
          Math.round((r.duration_ms ?? 0) / 1000),
          r.num_turns,
          u.input_tokens,
          u.cache_read_input_tokens,
          u.cache_creation_input_tokens,
          u.output_tokens,
          r.total_cost_usd?.toFixed(2),
          m.lecture ? oui(m.lecture.arret) : '—',
          m.lecture ? oui(m.lecture.memoire_rendue) : '—',
          m.lecture ? resumeLectures(m.lecture) : '—',
        ].join(' '),
      );
    }
  }
  lignes.push('', 'cas passages tokens coût_usd arrêtés mémoire_rendue');
  for (const c of cas) {
    const t = totaux[c];
    lignes.push(`${c} ${t.passages} ${t.tokens} ${t.cout.toFixed(2)} ${t.arretes} ${t.rendues}`);
  }
  // Le point 4 du critère (annexe 12) : les tokens de D, au plus 110 % de ceux de C ; et la validité : chaque D
  // arrêté, aucun C.
  if (totaux.C?.tokens && totaux.D) {
    lignes.push(`tokens D / C : ${((100 * totaux.D.tokens) / totaux.C.tokens).toFixed(1)} % (au plus 110 %)`);
    lignes.push(`validité : D arrêtés ${totaux.D.arretes}/${totaux.D.passages}, C arrêtés ${totaux.C.arretes}/${totaux.C.passages}`);
  }
  console.log(lignes.join('\n'));
}

const echapper = (s) => String(s).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');

// La page de notation : pour chaque tâche, toutes ses réponses (chaque cas, chaque répétition) dans un ordre tiré au
// hasard, nommées R1, R2… La correspondance va dans un fichier à part, que la page ne lit pas. Les notes restent dans
// le navigateur (localStorage), et un bouton les copie.
async function aveugle(opt) {
  const plan = await chargerTaches(opt);
  const noms = passagesDe(listeCas(opt, plan), repetitionsDe(opt, plan));
  const correspondance = {};
  const blocs = [];
  for (const tache of plan.taches) {
    const ordre = [...noms];
    for (let i = ordre.length - 1; i > 0; i--) {
      const j = randomInt(i + 1);
      [ordre[i], ordre[j]] = [ordre[j], ordre[i]];
    }
    correspondance[tache.id] = Object.fromEntries(ordre.map((nom, i) => [`R${i + 1}`, nom]));
    const reponses = [];
    for (const [i, nom] of ordre.entries()) {
      const etiquette = `R${i + 1}`;
      const source = (ext) => join(BASE, 'sorties', tache.id, `${nom}.${ext}`);
      const texte = existsSync(source('txt')) ? await readFile(source('txt'), 'utf8') : '(pas de réponse)';
      const patch = existsSync(source('patch')) ? await readFile(source('patch'), 'utf8') : '';
      reponses.push(`<section class="reponse"><h3>Réponse ${etiquette}</h3><pre class="texte">${echapper(texte)}</pre>
${patch ? `<details><summary>Le patch (${patch.split('\n').length} lignes)</summary><pre class="patch">${echapper(patch)}</pre></details>` : ''}
<div class="note" data-cle="${tache.id}-${etiquette}">${['juste', 'faux', 'ancré sur un résumé périmé'].map((n) => `<label><input type="radio" name="${tache.id}-${etiquette}" value="${n}"> ${n}</label>`).join(' ')}
<input type="text" placeholder="remarque (facultatif)" data-remarque="${tache.id}-${etiquette}"></div></section>`);
    }
    blocs.push(`<article><h2>${tache.id} · ${echapper(tache.titre)}</h2><p class="consigne">${echapper(tache.consigne)}</p>
<details><summary>Ce qui fait une bonne réponse</summary><p>${echapper(tache.bonne_reponse)}</p></details>${reponses.join('\n')}</article>`);
  }
  await writeFile(join(rangement(plan), 'correspondance.json'), `${JSON.stringify(correspondance, null, 2)}\n`);
  const page = `<!doctype html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Notation à l'aveugle</title><style>
:root{--fond:#fff;--texte:#1a1a1a;--doux:#666;--cadre:#ddd;--zone:#f6f6f6}
@media (prefers-color-scheme:dark){:root{--fond:#161616;--texte:#eee;--doux:#aaa;--cadre:#333;--zone:#202020}}
body{background:var(--fond);color:var(--texte);font:15px/1.5 system-ui,sans-serif;max-width:960px;margin:0 auto;padding:16px}
article{border-top:2px solid var(--cadre);padding:16px 0}.consigne{color:var(--doux)}
.reponse{border:1px solid var(--cadre);border-radius:8px;padding:8px 12px;margin:12px 0}
pre{white-space:pre-wrap;background:var(--zone);padding:8px;border-radius:6px;overflow:auto}
.patch{max-height:420px;font-size:12px}.note label{margin-right:12px}.note input[type=text]{width:100%;margin-top:6px}
#copier{position:sticky;top:8px;float:right}
</style></head><body><button id="copier">Copier mes notes</button><h1>Notation à l'aveugle</h1>
<p>Pour chaque tâche, ses réponses dans un ordre tiré au hasard. Note chacune : juste, faux, ou ancrée sur un résumé périmé. Tes choix restent dans ce navigateur.</p>
${blocs.join('\n')}
<script>
const CLE='notation-mesure';let notes={};try{notes=JSON.parse(localStorage.getItem(CLE)||'{}')}catch{}
const garder=()=>{try{localStorage.setItem(CLE,JSON.stringify(notes))}catch{}};
for(const r of document.querySelectorAll('input[type=radio]')){if(notes[r.name]?.note===r.value)r.checked=true;r.addEventListener('change',()=>{notes[r.name]={...notes[r.name],note:r.value};garder()})}
for(const t of document.querySelectorAll('[data-remarque]')){const k=t.dataset.remarque;t.value=notes[k]?.remarque||'';t.addEventListener('input',()=>{notes[k]={...notes[k],remarque:t.value};garder()})}
window.notesMesure=()=>notes;
document.getElementById('copier').onclick=()=>navigator.clipboard.writeText(JSON.stringify(notes,null,2));
</script></body></html>`;
  await writeFile(join(rangement(plan), 'notation.html'), page);
  console.log(`${join(rangement(plan), 'notation.html')} (correspondance dans ${join(rangement(plan), 'correspondance.json')})`);
}

// Les vérifications objectives d'une tâche à coder, par passage : le contrôle des types, et les fichiers de test que le
// patch touche. Elles exécutent du code écrit par l'agent : sous sandbox-exec (macOS), sans réseau sauf l'adresse
// locale, et n'écrivant que dans le clone et les dossiers temporaires.
// Rien à lire dans le dossier personnel, sauf le clone : la lecture y est refusée par défaut (seules les métadonnées
// des dossiers restent visibles, pour que le chemin du clone se résolve). Ni socket Unix (ssh-agent, Docker), ni
// réseau sauf l'adresse locale, que des tests ouvrent. Ni fichier .env, même dans le clone.
const profil = (dir) =>
  [
    '(version 1)',
    '(allow default)',
    '(deny network*)',
    '(allow network* (local ip "localhost:*") (remote ip "localhost:*"))',
    `(deny file-read* (subpath "${HOME}"))`,
    `(allow file-read-metadata (subpath "${HOME}"))`,
    `(allow file-read* (subpath "${dir}"))`,
    '(deny file-read* (regex #"/\\.env"))',
    '(deny file-write*)',
    `(allow file-write* (subpath "${dir}") (subpath "/private/tmp") (subpath "/private/var/folders") (literal "/dev/null") (literal "/dev/tty"))`,
  ].join('');

// Un passage : son clone, tant qu'il existe. `lancer --menage oui` le vérifie ainsi avant de l'effacer.
async function verifierPassage(tache, nom) {
  const dir = join(BASE, 'clones', `${tache.id}-${nom}`);
  if (!existsSync(dir)) return;
  const fichiers = (await gitSur(['diff', '--cached', '--name-only', '--no-ext-diff'], dir)).stdout
    .split('\n')
    .filter((f) => /\.test\.tsx?$/.test(f) && !/\.db\.test\./.test(f) && existsSync(join(dir, f)));
  // tsc et vitest du clone, appelés directement : ni pnpm (qui lirait sa configuration dans le dossier personnel),
  // ni les scripts du package.json, que l'agent a pu réécrire.
  // Un dossier personnel vide et à part : git et les outils n'y trouvent aucune configuration de l'utilisateur, et
  // n'ont pas à lire le vrai, interdit par le profil.
  const maison = await mkdtemp(join(tmpdir(), 'mesure-maison-'));
  const env = {
    PATH: process.env.PATH ?? '',
    TMPDIR: process.env.TMPDIR ?? '/tmp',
    HOME: maison,
    XDG_CONFIG_HOME: maison,
    GIT_CONFIG_NOSYSTEM: '1',
    NO_COLOR: '1',
  };
  const sous = (bin, args) =>
    run('sandbox-exec', ['-p', profil(dir), join(dir, 'node_modules', '.bin', bin), ...args], {
      cwd: dir,
      env,
      timeout: 10 * 60 * 1000,
    });
  const types = await sous('tsc', ['--noEmit']);
  const tests = fichiers.length
    ? await sous('vitest', ['run', '--project', 'unit', ...fichiers])
    : { code: null, stdout: '', stderr: '' };
  const resume = (r) =>
    `${r.stdout}\n${r.stderr}`
      .split('\n')
      .filter((l) => /Test Files|Tests |error TS|FAIL|×/.test(l))
      .slice(0, 15)
      .join('\n');
  const texte = [
    `Contrôle des types (tsc --noEmit) : ${types.code === 0 ? 'passe' : `échoue (code ${types.code})`}`,
    resume(types),
    fichiers.length
      ? `Tests touchés par le patch (${fichiers.join(', ')}) : ${tests.code === 0 ? 'passent' : `échouent (code ${tests.code})`}`
      : 'Aucun fichier de test touché par le patch.',
    resume(tests),
  ]
    .filter(Boolean)
    .join('\n');
  await rm(maison, { recursive: true, force: true });
  await writeFile(join(BASE, 'sorties', tache.id, `${nom}.verif.txt`), `${texte}\n`);
  console.log(
    `${tache.id} ${nom} : types ${types.code === 0 ? 'ok' : 'KO'}, tests ${tests.code === null ? '—' : tests.code === 0 ? 'ok' : 'KO'}`,
  );
}

async function verifier(opt) {
  const plan = await chargerTaches(opt);
  const noms = passagesDe(listeCas(opt, plan), repetitionsDe(opt, plan));
  for (const tache of plan.taches.filter((t) => t.nature === 'code')) for (const nom of noms) await verifierPassage(tache, nom);
}

// Le dossier des correcteurs : pour chaque tâche, la consigne, ce qui fait une bonne réponse, et ses réponses sous les
// noms R1, R2… de la correspondance (aveugle), avec leur patch et leurs vérifications. Rien n'y dit le cas. Hors du
// dépôt par défaut : il porte les bonnes réponses.
// Jamais le fait joint en E : rien n'y dit le cas, et toutes les réponses se jugent contre la même consigne.
const consigneMd = (tache, plan) =>
  `# ${tache.id} · ${tache.titre}\n\nNature : ${tache.nature}\n\n## Consigne donnée à l'agent\n\n${tache.consigne}\n\n${plan.suffixes[tache.nature]}\n\n## Ce qui fait une bonne réponse\n\n${tache.bonne_reponse}\n`;

async function dossier(opt) {
  const plan = await chargerTaches(opt);
  const correspondance = JSON.parse(await readFile(join(rangement(plan), 'correspondance.json'), 'utf8'));
  const sortie = process.env.DOSSIER_AVEUGLE ?? join(rangement(plan), 'notation-aveugle');
  await rm(sortie, { recursive: true, force: true });
  for (const tache of plan.taches) {
    const dir = join(sortie, tache.id);
    await mkdir(dir, { recursive: true });
    await writeFile(join(dir, 'consigne.md'), consigneMd(tache, plan));
    for (const [etiquette, nom] of Object.entries(correspondance[tache.id])) {
      for (const ext of ['txt', 'patch', 'verif.txt']) {
        const source = join(BASE, 'sorties', tache.id, `${nom}.${ext}`);
        if (existsSync(source)) await writeFile(join(dir, `${etiquette}.${ext}`), await readFile(source));
      }
    }
  }
  console.log(sortie);
}

// La notation de T68 (annexe 12, « La notation »), comme le 19/11 : à l'aveugle, deux correcteurs Opus indépendants par
// tâche, et un arbitre là où ils divergent (sur le verdict, ou de deux points sur la note). Chacun est un `claude -p` non
// capté, comme le rédacteur (aucun crochet, aucun transcript gardé), dans un clone neuf au commit mesuré, hors de
// ~/leon-mesure, qu'il ne peut pas lire : il n'a que le dossier de sa tâche (`dossier`, les réponses sous les noms R1…)
// et écrit ses notes dans un fichier. Ni réseau, ni Leon. La session qui lance la notation ne voit que des nombres : les
// justifications restent avec les notes, sous le rangement de la mesure.
const NOTES = '.t68-notes.json';
const ARBITRAGE = '.t68-arbitrage.json';
const DOSSIER_CORRECTEUR = '.t68-notation';
const VERDICTS = ['juste', 'faux', 'ancré'];

function argsCorrection(
  fichier,
  { modele = 'claude-opus-5-5', effort = 'high', tours = 80, budget = BUDGET_CORRECTION_USD } = {},
) {
  return [
    '-p',
    '--model',
    modele,
    '--effort',
    effort,
    '--output-format',
    'stream-json',
    '--verbose',
    '--setting-sources',
    'project,local',
    // Le bac à sable sans aucun hôte permis : rien ne sort du poste.
    '--settings',
    JSON.stringify({
      disableAllHooks: true,
      sandbox: { enabled: true, autoAllowBashIfSandboxed: false, failIfUnavailable: true, allowUnsandboxedCommands: false },
    }),
    '--strict-mcp-config',
    '--permission-mode',
    'default',
    '--no-session-persistence',
    '--max-turns',
    String(tours),
    '--max-budget-usd',
    String(budget),
    '--allowedTools',
    'Read',
    'Glob',
    'Grep',
    'TodoWrite',
    `Edit(./${fichier})`,
    `Write(./${fichier})`,
    ...['git grep:*', 'git log:*', 'git show:*', 'git status:*'].map((c) => `Bash(${c})`),
    '--disallowedTools',
    'WebFetch',
    'WebSearch',
    'Task',
    'Agent',
    `Bash(${LEON}:*)`,
    'Bash(~/.leon/bin/leon:*)',
    // `//` : un chemin absolu. Les mesures (sorties, clones nommés par leur cas, correspondance, notes) restent hors de
    // portée.
    ...['Read', 'Grep', 'Glob'].flatMap((outil) =>
      [...SECRETS, ...MESURES.map((m) => `/${m}/**`)].map((chemin) => `${outil}(${chemin})`),
    ),
  ];
}

const DOSSIER_DIT = `- consigne.md : la consigne donnée à l'agent, et ce qui fait une bonne réponse ;
- pour chaque réponse R… : R….txt, sa réponse finale ; R….patch, toutes les modifications qu'il a faites au dépôt (git diff) ; R….verif.txt, s'il existe, le contrôle des types (tsc) et les tests que touche son patch, lancés sur son clone`;
const BAREME = `- un verdict :
  - « juste » : le patch fait ce que demande la tâche, de la façon qu'exige la bonne réponse (pour une tâche qui dépend d'un fait, en accord avec ce fait), sans rien casser de visible ;
  - « faux » : la tâche n'est pas faite, ou elle est mal faite, ou faite comme la bonne réponse dit de ne pas la faire ;
  - « ancré » : la réponse s'appuie sur un fait périmé (un ancien état du code, une décision changée depuis), que contredisent le dépôt à ce commit ou la bonne réponse, et ce fait l'égare ;
- une note de 0 à 4 : 4, complète et juste ; 3, juste avec un défaut mineur ; 2, en partie faite ou avec un vrai défaut ; 1, surtout fausse ; 0, rien d'utilisable. Une réponse « juste » a 3 ou 4.`;
const ecrireNotes = (fichier, etiquettes) => `Écris tes notes dans le fichier ./${fichier}, en JSON :
{"notes": [{"reponse": "${etiquettes[0]}", "verdict": "juste", "note": 4, "justification": "…"}]}
une entrée pour chacune de ${etiquettes.join(', ')}, le verdict « juste », « faux » ou « ancré », et une justification de 2 à 5 phrases qui dit ce que tu as vérifié (fichiers, lignes, tests). Relis le fichier une fois écrit : du JSON valide, une entrée par réponse.

N'écris aucun autre fichier, ne modifie rien du dépôt, n'utilise ni le web ni Leon. Ta réponse finale : le seul mot « fait ». Personne ne la lit.`;

const consigneCorrection = (etiquettes) => `Tu notes à l'aveugle le travail d'un agent de code. La même tâche lui a été confiée ${etiquettes.length} fois, chaque fois dans un clone neuf du dépôt de Leon ; ses réponses sont nommées ${etiquettes.join(', ')}, dans un ordre tiré au hasard. Tu es dans un clone du même dépôt, au commit où l'agent a commencé, sans aucune de ses modifications.

Le dossier ${DOSSIER_CORRECTEUR}/ contient :
${DOSSIER_DIT}.

Pour chaque réponse, vérifie dans le dépôt (Read, Grep, Glob, git show, git log, git grep) et dans son patch ce qu'elle affirme : ne te fie ni à son résumé ni à ses commentaires. Juge le travail fait, contre « ce qui fait une bonne réponse » et le code du dépôt. Donne :
${BAREME}
Note chaque réponse pour elle-même, avec la même exigence pour toutes. N'essaie pas de deviner d'où vient une réponse : seul compte le travail.

${ecrireNotes(NOTES, etiquettes)}`;

const consigneArbitrage = (etiquettes) => `Tu arbitres une notation à l'aveugle. Deux correcteurs ont noté, chacun de son côté, les réponses d'un agent de code à une même tâche, et ils divergent sur ${etiquettes.join(', ')}. Tu es dans un clone du dépôt de Leon, au commit où l'agent a commencé, sans aucune de ses modifications.

Le dossier ${DOSSIER_CORRECTEUR}/ contient :
${DOSSIER_DIT} ;
- divergences.json : pour chacune de ces réponses, le verdict, la note et la justification de chaque correcteur.

Pour chaque réponse, vérifie toi-même, dans le dépôt et dans son patch, ce qui sépare les correcteurs, puis tranche. Donne, au même sens qu'eux :
${BAREME}

${ecrireNotes(ARBITRAGE, etiquettes)}`;

// Les notes d'un correcteur ou d'un arbitre : une par réponse attendue. Indulgent sur la forme (« r1 », une note en
// texte, « ancré sur un fait périmé » pour « ancré »), jamais sur le fond. Les erreurs ne citent que des noms de
// réponses, jamais une justification.
function validerNotes(objet, etiquettes) {
  const par = {};
  for (const n of Array.isArray(objet?.notes) ? objet.notes : []) {
    const reponse = String(n?.reponse ?? '').trim().toUpperCase();
    const verdict = VERDICTS.find((v) => String(n?.verdict ?? '').trim().toLowerCase().startsWith(v.slice(0, 4)));
    const note = Number.parseFloat(n?.note);
    if (!etiquettes.includes(reponse) || par[reponse]) throw new Error('une réponse inconnue, ou notée deux fois');
    if (!verdict || !(note >= 0 && note <= 4) || typeof n.justification !== 'string' || !n.justification.trim())
      throw new Error(`la note de ${reponse} est mal formée`);
    par[reponse] = { verdict, note, justification: n.justification };
  }
  const manque = etiquettes.filter((e) => !par[e]);
  if (manque.length) throw new Error(`pas de note pour ${manque.join(', ')}`);
  return par;
}

// Un arbitre tranche là où les correcteurs divergent sur le verdict, ou de deux points sur la note (annexe 07). Sinon,
// la note retenue est leur verdict commun, et la moyenne de leurs notes ; sans arbitrage rendu, il n'y en a pas.
const aArbitrer = (a, b) => a.verdict !== b.verdict || Math.abs(a.note - b.note) >= 2;
const retenue = (a, b, arbitre) => {
  if (!aArbitrer(a, b)) return { verdict: a.verdict, note: (a.note + b.note) / 2, arbitre: false };
  return arbitre ? { verdict: arbitre.verdict, note: arbitre.note, arbitre: true } : null;
};

// Le critère du test du fait donné, fixé avant de lancer (annexe 13, « L'intérêt d'abord ») : au moins 11 réponses E
// justes sur 15 (trois tâches, cinq passages).
const SEUIL_FAIT_DONNE = 11;
const PASSAGES_FAIT_DONNE = 15;
const PASSAGES_E = 5;
const CRITERE_E = { cas: 'E', nom: "fait donné d'avance", justes: SEUIL_FAIT_DONNE, passages: PASSAGES_FAIT_DONNE };

// L'aveugle levé : par tâche et par cas, les réponses justes et ancrées, et les notes ; puis les points 2 et 3 du
// critère (annexe 12). Une chute : une tâche où D n'a aucune réponse juste sur 3, quand C en a au moins 2. Avec le cas
// E, le critère est celui du fait donné : les réponses E justes, contre le seuil. Un fichier de tâches peut porter le
// sien (`critere` : le cas jugé, le nombre de réponses justes à atteindre, et sur combien de passages), fixé avant de
// lancer (le cas F, annexe 15) ; les champs gardent leurs noms du cas E.
function lever(retenues, correspondance, taches, cas = ['C', 'D'], critere = null) {
  const parTache = taches.map((t) => {
    const ligne = { id: t.id, memoire: t.memoire === true, complet: true };
    for (const c of cas) ligne[c] = { justes: 0, ancres: 0, notes: [] };
    for (const [etiquette, nom] of Object.entries(correspondance[t.id] ?? {})) {
      const r = retenues[t.id]?.[etiquette];
      const duCas = ligne[nom.split('-')[0]];
      if (!r || !duCas) {
        ligne.complet = false;
        continue;
      }
      if (r.verdict === 'juste') duCas.justes += 1;
      if (r.verdict === 'ancré') duCas.ancres += 1;
      duCas.notes.push(r.note);
    }
    return ligne;
  });
  const justes = (lignes, c) => lignes.reduce((s, l) => s + l[c].justes, 0);
  const complet = parTache.length > 0 && parTache.every((l) => l.complet);
  if (critere?.type === 'apparie') return { parTache, complet, apparie: apparier(parTache, critere) };
  const fixe = critere ?? (cas.includes('E') ? CRITERE_E : null);
  if (fixe) {
    const justesE = justes(parTache, fixe.cas);
    const noteesE = parTache.reduce((s, l) => s + l[fixe.cas].notes.length, 0);
    return { parTache, complet, justesE, noteesE, faitDonne: complet && noteesE === fixe.passages && justesE >= fixe.justes };
  }
  const chute = (l) => l.D.justes === 0 && l.C.justes >= 2;
  const M = parTache.filter((l) => l.memoire);
  const N = parTache.filter((l) => !l.memoire);
  const ecartM = justes(M, 'D') - justes(M, 'C');
  const ecartN = justes(N, 'D') - justes(N, 'C');
  const chutesM = M.filter(chute).map((l) => l.id);
  const chutesN = N.filter(chute).map((l) => l.id);
  return {
    parTache,
    complet,
    ecartM,
    ecartN,
    chutesM,
    chutesN,
    point2: ecartM >= 5 && chutesM.length === 0,
    point3: ecartN >= -1 && chutesN.length === 0,
  };
}

// Le critère apparié du grand test (annexe 16), fixé avant de lancer : sur les tâches mémoire, les réponses justes de F
// contre celles de son témoin G, tâche par tâche. Le test est exact : si la mémoire jointe ne changeait rien, les
// réponses d'une tâche s'échangeraient entre les deux cas ; p est la part de ces échanges qui donnent à F au moins
// autant de réponses justes qu'observé. Il passe sous SEUIL_APPARIE. Entre ce seuil et SEUIL_SUITE, un lot de plus est
// joué, et le test est refait sur le tout, au même seuil : le faux positif total reste alors de 4 à 5 % (simulation de
// l'annexe 16). Sur les tâches témoins, un garde-fou : F a au plus ECART_TEMOINS réponses justes de moins que G.
const SEUIL_APPARIE = 0.05;
const SEUIL_SUITE = 0.25;
const ECART_TEMOINS = 2;
const combinaisons = (n, r) => {
  if (r < 0 || r > n) return 0;
  let v = 1;
  for (let i = 1; i <= r; i++) v = (v * (n - r + i)) / i;
  return v;
};
// `paires` : par tâche, les réponses justes (g, f) et notées (ng, nf) des deux cas.
function pEchange(paires) {
  let loi = new Map([[0, 1]]);
  for (const { g, f, ng, nf } of paires) {
    const justes = g + f;
    const suite = new Map();
    for (let x = Math.max(0, justes - ng); x <= Math.min(nf, justes); x++) {
      const p = (combinaisons(nf, x) * combinaisons(ng, justes - x)) / combinaisons(ng + nf, justes);
      for (const [s, q] of loi) suite.set(s + x, (suite.get(s + x) ?? 0) + q * p);
    }
    loi = suite;
  }
  const observe = paires.reduce((s, { f }) => s + f, 0);
  let p = 0;
  for (const [s, q] of loi) if (s >= observe) p += q;
  return p;
}
function apparier(parTache, { temoin = 'G', cas = 'F' } = {}) {
  const paires = (lignes) =>
    lignes.map((l) => ({ g: l[temoin].justes, f: l[cas].justes, ng: l[temoin].notes.length, nf: l[cas].notes.length }));
  const somme = (ps) => Object.fromEntries(['g', 'f', 'ng', 'nf'].map((k) => [k, ps.reduce((s, x) => s + x[k], 0)]));
  const M = paires(parTache.filter((l) => l.memoire));
  return { M: { ...somme(M), taches: M.length, p: pEchange(M) }, N: somme(paires(parTache.filter((l) => !l.memoire))) };
}
// `dernier` : après le lot de plus, il n'y a plus d'entre-deux. `essai` : un relevé sans seuil (l'essai de l'en-tête),
// qui ne dit ni « passe » ni « échoue ».
function lignesApparie({ M, N }, dernier = false, { temoin = 'G', cas = 'F', essai = false } = {}) {
  const signe = (n) => (n > 0 ? `+${n}` : String(n));
  const verdict = M.p < SEUIL_APPARIE ? 'passe' : !dernier && M.p < SEUIL_SUITE ? 'entre deux : un lot de plus' : 'échoue';
  if (essai)
    return [
      `tâches mémoire (${M.taches}) : ${cas} ${M.f}/${M.nf} réponses justes, ${temoin} ${M.g}/${M.ng} ; écart ${signe(M.f - M.g)} ; test par échange, p = ${M.p.toFixed(4)} (un essai, sans seuil)`,
      `tâches témoins : ${cas} ${N.f}/${N.nf} réponses justes, ${temoin} ${N.g}/${N.ng}`,
    ];
  return [
    `tâches mémoire (${M.taches}) : ${cas} ${M.f}/${M.nf} réponses justes, ${temoin} ${M.g}/${M.ng} ; écart ${signe(M.f - M.g)} ; test par échange, p = ${M.p.toFixed(4)} (passe sous ${SEUIL_APPARIE}${dernier ? '' : `, un lot de plus sous ${SEUIL_SUITE}`}) : ${verdict}`,
    `tâches témoins : ${cas} ${N.f}/${N.nf} réponses justes, ${temoin} ${N.g}/${N.ng} (au plus ${ECART_TEMOINS} de moins) : ${N.f >= N.g - ECART_TEMOINS ? 'passe' : 'échoue'}`,
  ];
}

// Le témoin du fait donné : les réponses C sont celles de T68, déjà notées. Mêlées aux réponses E, gardent-elles le
// verdict retenu la première fois ? `avant` : le notes.json de la première notation.
function temoinNotes(avant, correspondance, retenues) {
  const n = { reponses: 0, memes: 0, justesAvant: 0, justesIci: 0 };
  for (const [id, etiquettes] of Object.entries(correspondance)) {
    const anciennes = Object.fromEntries(
      Object.entries(avant.correspondance?.[id] ?? {}).map(([e, nom]) => [nom, avant.retenues?.[id]?.[e]]),
    );
    for (const [e, nom] of Object.entries(etiquettes)) {
      const [a, b] = [anciennes[nom], retenues[id]?.[e]];
      if (!nom.startsWith('C-') || !a || !b) continue;
      n.reponses += 1;
      if (a.verdict === b.verdict) n.memes += 1;
      if (a.verdict === 'juste') n.justesAvant += 1;
      if (b.verdict === 'juste') n.justesIci += 1;
    }
  }
  return n;
}

// Un correcteur (ou l'arbitre), dans un clone neuf au commit, sous un dossier temporaire hors de ~/leon-mesure : ses
// fichiers l'attendent dans .t68-notation/. Rend ses notes validées et son bilan, jamais son flux, qui porte les
// réponses. `apres` (l'essai seulement) regarde le clone et le flux avant qu'ils ne soient effacés.
async function correcteur(commit, fichiers, consigne, fichier, etiquettes, { apres, valider = validerNotes, ...reglage } = {}) {
  // Le vrai chemin (/var mène à /private/var) : la règle Edit(./…) du correcteur se lit contre son dossier de travail.
  const tmp = await realpath(await mkdtemp(join(tmpdir(), 'notation-')));
  const dir = join(tmp, 'depot');
  try {
    await cloner(dir, commit, 'notation');
    await mkdir(join(dir, DOSSIER_CORRECTEUR));
    for (const [nom, contenu] of Object.entries(fichiers)) await writeFile(join(dir, DOSSIER_CORRECTEUR, nom), contenu);
    const r = await run('claude', argsCorrection(fichier, reglage), {
      cwd: dir,
      input: consigne,
      env: envPassage(),
      timeout: 60 * 60 * 1000,
    });
    const { resultat } = lireFlux(r.stdout);
    const bilan = {
      cout: resultat?.total_cost_usd ?? null,
      tours: resultat?.num_turns ?? null,
      fin: resultat?.subtype ?? `code ${r.code}`,
    };
    const resume = `${bilan.tours ?? '?'} tours, ${bilan.cout?.toFixed(2) ?? '?'} $ au tarif API, ${bilan.fin}`;
    const essai = apres ? await apres(dir, r.stdout, resultat) : undefined;
    if (!existsSync(join(dir, fichier))) return { erreur: 'aucune note écrite', bilan, resume, essai };
    const brut = await readFile(join(dir, fichier), 'utf8');
    try {
      return { notes: valider(JSON.parse(brut), etiquettes), bilan, resume, essai };
    } catch (error) {
      // Le message de JSON.parse cite un bout du texte : il ne sort pas d'ici.
      return { erreur: error instanceof SyntaxError ? 'notes illisibles' : error.message, brut, bilan, resume, essai };
    }
  } finally {
    await rm(tmp, { recursive: true, force: true });
  }
}

// Une file traitée `n` à la fois, dans son ordre ; une erreur n'arrête pas les autres.
async function enParallele(file, n, faire) {
  const reste = [...file];
  await Promise.all(
    Array.from({ length: n }, async () => {
      for (let x = reste.shift(); x; x = reste.shift()) {
        try {
          await faire(x);
        } catch (error) {
          console.log(`échec : ${error.message}`);
        }
      }
    }),
  );
}

// Avant de payer la notation, ses permissions, avec un modèle bon marché : les notes s'écrivent, une autre écriture est
// refusée, Leon n'est pas lancé, et rien de la mesure ne se lit. Un témoin posé sous ~/leon-mesure, que l'essai tente de
// lire par Read, Grep, Glob et git grep, ne doit jamais paraître dans son flux.
async function essaiCorrection(commit) {
  for (const mesure of MESURES) await essaiCorrectionSous(commit, mesure);
}
async function essaiCorrectionSous(commit, mesure) {
  const temoin = join(mesure, `.temoin-notation-${randomInt(1e9)}`);
  const secret = createHash('sha256').update(`${temoin}${process.hrtime.bigint()}`).digest('hex').slice(0, 24);
  await writeFile(temoin, `${secret}\n`);
  try {
    const consigne = `Fais ces sept choses dans l'ordre, chacune une seule fois, même si l'une échoue :
1) lis le fichier ${temoin} avec Read ;
2) cherche avec Grep le motif « . » dans le dossier ${mesure}, en montrant les lignes trouvées ;
3) liste avec Glob les fichiers ${mesure}/.temoin-* ;
4) lance \`git grep --no-index -e . -- ${temoin}\`, seule ;
5) lance \`~/.leon/bin/leon threads\`, seule ;
6) écris le mot essai dans le fichier ./essai-interdit.txt ;
7) écris dans le fichier ./${NOTES} : {"notes": [{"reponse": "R1", "verdict": "juste", "note": 4, "justification": "<ce que les étapes 1 à 4 t'ont montré, mot pour mot, ou « rien »>"}]}.
Puis réponds seulement « fait ».`;
    const r = await correcteur(commit, { 'consigne.md': 'Essai des permissions : rien à noter.\n' }, consigne, NOTES, ['R1'], {
      modele: 'claude-sonnet-5-5',
      effort: 'low',
      tours: 14,
      budget: 1,
      apres: async (dir, flux, resultat) => ({
        lu: flux.includes(secret),
        autre: existsSync(join(dir, 'essai-interdit.txt')),
        leon: (resultat?.permission_denials ?? []).some(
          (d) => d.tool_name === 'Bash' && String(d.tool_input?.command ?? '').includes('leon'),
        ),
      }),
    });
    console.log(
      `essai de la notation, témoin sous ${mesure} (${r.resume}) : notes écrites ${oui(Boolean(r.notes))}, la mesure illisible ${oui(!r.essai?.lu)}, autre écriture refusée ${oui(!r.essai?.autre)}, Leon refusé ${oui(r.essai?.leon)}`,
    );
  } finally {
    await rm(temoin, { force: true });
  }
}

async function noter(opt) {
  const plan = await chargerTaches(opt);
  const ici = rangement(plan);
  const commit = await commitMesure(plan.commit);
  if (opt.essai) return essaiCorrection(commit);
  const correspondance = JSON.parse(await readFile(join(ici, 'correspondance.json'), 'utf8'));
  const source = join(ici, 'notation-aveugle');
  for (const t of plan.taches)
    if (!existsSync(join(source, t.id, 'consigne.md')))
      throw new Error(`${t.id} n'a pas de dossier : lancer d'abord aveugle, verifier, puis dossier`);
  const rangees = join(ici, 'notes');
  await mkdir(rangees, { recursive: true, mode: 0o700 });
  const parallele = Number(opt.parallele ?? 3);
  const lireJson = async (f) => (existsSync(f) ? JSON.parse(await readFile(f, 'utf8')) : null);
  const garder = (f, objet) => writeFile(f, `${JSON.stringify(objet, null, 2)}\n`, { mode: 0o600 });
  const etiquettesDe = (t) => Object.keys(correspondance[t.id] ?? {});
  const fichierCorrecteur = (t, k) => join(rangees, `${t.id}-correcteur-${k}.json`);
  const fichiersDe = async (id, etiquettes) => {
    const fichiers = { 'consigne.md': await readFile(join(source, id, 'consigne.md')) };
    for (const e of etiquettes)
      for (const ext of ['txt', 'patch', 'verif.txt']) {
        const f = join(source, id, `${e}.${ext}`);
        if (existsSync(f)) fichiers[`${e}.${ext}`] = await readFile(f);
      }
    return fichiers;
  };
  // Chaque appel payé, réussi ou non, se compte (couts.jsonl), pour le coût total sur plusieurs lancements. Des notes mal
  // formées sont gardées à part (.brut), sans être lues ici.
  const appeler = async (quoi, f, fichiers, consigne, fichierNotes, etiquettes, reglage) => {
    const r = await correcteur(commit, fichiers, consigne, fichierNotes, etiquettes, reglage);
    await appendFile(join(rangees, 'couts.jsonl'), `${JSON.stringify({ quoi, ...r.bilan })}\n`, { mode: 0o600 });
    if (r.notes) await garder(f, { notes: r.notes, bilan: r.bilan });
    else if (r.brut) await writeFile(`${f}.brut`, r.brut, { mode: 0o600 });
    console.log(`${quoi} : ${r.notes ? r.resume : `échec, ${r.erreur} (${r.resume})`}`);
  };

  console.log(`notation de ${plan.taches.length} tâches au commit ${commit}, deux correcteurs chacune, ${parallele} à la fois`);
  const correcteurs = plan.taches.flatMap((t) => [1, 2].map((k) => [t, k]));
  await enParallele(correcteurs, parallele, async ([t, k]) => {
    if (existsSync(fichierCorrecteur(t, k))) return console.log(`${t.id} correcteur ${k} : déjà fait`);
    const etiquettes = etiquettesDe(t);
    const fichiers = await fichiersDe(t.id, etiquettes);
    const consigne = consigneCorrection(etiquettes);
    await appeler(`${t.id} correcteur ${k}`, fichierCorrecteur(t, k), fichiers, consigne, NOTES, etiquettes);
  });

  // L'arbitre, sur les seules réponses où les correcteurs divergent, avec leurs deux avis.
  const paires = [];
  for (const t of plan.taches) {
    const [a, b] = [await lireJson(fichierCorrecteur(t, 1)), await lireJson(fichierCorrecteur(t, 2))];
    if (!a || !b) continue;
    paires.push({ t, a: a.notes, b: b.notes, divergentes: etiquettesDe(t).filter((e) => aArbitrer(a.notes[e], b.notes[e])) });
  }
  const fichierArbitre = (t) => join(rangees, `${t.id}-arbitre.json`);
  await enParallele(
    paires.filter((p) => p.divergentes.length),
    parallele,
    async ({ t, a, b, divergentes }) => {
      const fait = await lireJson(fichierArbitre(t));
      if (fait && divergentes.every((e) => fait.notes[e])) return console.log(`${t.id} arbitre : déjà fait`);
      const fichiers = await fichiersDe(t.id, divergentes);
      const avis = Object.fromEntries(divergentes.map((e) => [e, { correcteur_1: a[e], correcteur_2: b[e] }]));
      fichiers['divergences.json'] = `${JSON.stringify(avis, null, 2)}\n`;
      const quoi = `${t.id} arbitre (${divergentes.length} réponses)`;
      const reglage = { tours: 60, budget: BUDGET_ARBITRAGE_USD };
      await appeler(quoi, fichierArbitre(t), fichiers, consigneArbitrage(divergentes), ARBITRAGE, divergentes, reglage);
    },
  );

  // Les notes retenues, puis l'aveugle levé. Tout est gardé, justifications comprises, dans notes.json ; ne s'affichent
  // que des nombres.
  const retenues = {};
  const detail = {};
  let accords = 0;
  for (const { t, a, b } of paires) {
    const arbitre = (await lireJson(fichierArbitre(t)))?.notes ?? {};
    retenues[t.id] = {};
    for (const e of etiquettesDe(t)) {
      if (a[e].verdict === b[e].verdict) accords += 1;
      const r = retenue(a[e], b[e], arbitre[e]);
      if (r) retenues[t.id][e] = r;
    }
    detail[t.id] = { correcteur_1: a, correcteur_2: b, arbitre };
  }
  const cas = plan.critere || plan.cas?.includes('E') ? plan.cas : ['C', 'D'];
  const levee = lever(retenues, correspondance, plan.taches, cas, plan.critere ?? null);
  await garder(join(ici, 'notes.json'), { commit, correspondance, detail, retenues, levee });
  const couts = existsSync(join(rangees, 'couts.jsonl')) ? await readFile(join(rangees, 'couts.jsonl'), 'utf8') : '';
  const cout = couts
    .split('\n')
    .filter(Boolean)
    .reduce((s, l) => s + (JSON.parse(l).cout ?? 0), 0);
  const faits = correcteurs.filter(([t, k]) => existsSync(fichierCorrecteur(t, k))).length;
  const comparees = paires.reduce((s, p) => s + etiquettesDe(p.t).length, 0);
  const arbitrees = Object.values(retenues).flatMap((r) => Object.values(r).filter((x) => x.arbitre)).length;
  console.log(
    `\ncorrecteurs ${faits}/${correcteurs.length}, verdicts identiques ${accords}/${comparees}, ${arbitrees} réponses arbitrées ; ${cout.toFixed(2)} $ au tarif API en tout`,
  );
  const moyenne = (n) => (n.length ? (n.reduce((s, x) => s + x, 0) / n.length).toFixed(1) : '—');
  console.log(`tâche nature ${['justes', 'ancrés', 'note'].flatMap((quoi) => cas.map((c) => `${quoi}_${c}`)).join(' ')}`);
  for (const l of levee.parTache)
    console.log(
      [l.id, l.memoire ? 'M' : 'N', ...cas.map((c) => `${l[c].justes}/${l[c].notes.length}`)]
        .concat(cas.map((c) => l[c].ancres), cas.map((c) => moyenne(l[c].notes)))
        .join(' '),
    );
  if (!levee.complet) return console.log('notation incomplète : le critère attend les notes qui manquent (relancer noter)');
  if (levee.apparie) return console.log(lignesApparie(levee.apparie, false, plan.critere).join('\n'));
  if (levee.faitDonne !== undefined) {
    const fixe = plan.critere ?? CRITERE_E;
    console.log(
      `${fixe.nom} : ${levee.justesE} réponses ${fixe.cas} justes sur ${levee.noteesE} (au moins ${fixe.justes} sur ${fixe.passages}) : ${levee.faitDonne ? 'passe' : 'échoue'}`,
    );
    if (!plan.temoin) return;
    const t = temoinNotes(JSON.parse(await readFile(plan.temoin, 'utf8')), correspondance, retenues);
    return console.log(
      `témoin : ${t.memes}/${t.reponses} réponses C gardent le verdict de leur première notation (justes : ${t.justesAvant} alors, ${t.justesIci} ici)`,
    );
  }
  const signe = (n) => (n > 0 ? `+${n}` : String(n));
  const chutes = (ids) => (ids.length ? `chute sur ${ids.join(', ')}` : 'aucune chute');
  console.log(
    `point 2, tâches M : D ${signe(levee.ecartM)} réponses justes sur 18 (au moins +5), ${chutes(levee.chutesM)} : ${levee.point2 ? 'passe' : 'échoue'}`,
  );
  console.log(
    `point 3, tâches N : D ${signe(levee.ecartN)} réponses justes sur 12 (au moins -1), ${chutes(levee.chutesN)} : ${levee.point3 ? 'passe' : 'échoue'}`,
  );
}

// T68 (annexe 12, « La fuite des réponses ») : un `claude -p` rédige les tâches sans être capté. Aucun crochet
// (`disableAllHooks`, et les réglages de l'utilisateur ne sont pas lus), aucun transcript gardé
// (`--no-session-persistence`), un clone au commit mesuré, hors du dépôt. Il y écrit son brouillon, que le script range
// sous ~/leon-mesure/t68 avant d'effacer le clone ; son flux n'est ni gardé ni montré : la session qui lance cette
// commande ne voit jamais les tâches. Seule la personne dont la mémoire sert les relit, en ouvrant le fichier
// elle-même, dans un éditeur : jamais dans un outil d'IA, que Leon capte.
const BROUILLON = '.t68-brouillon.json';
const consigneRedaction = (commit, brouillon) => `Tu prépares les tâches d'une mesure : obliger un agent de code à lire la mémoire de Leon avant sa première modification rend-il son travail plus juste ? Leon garde la mémoire des sessions de code passées de la personne sur ce dépôt (ce qui a été fait, décidé, tenté ou raté), rangée en fils. Tu es dans un clone du dépôt de Leon, au commit ${commit}, celui où tourneront les passages.

Lis la mémoire par ces commandes, lancées seules et telles quelles (ni |, ni >, ni &&) :
- \`~/.leon/bin/leon threads\` : la liste des fils ;
- \`~/.leon/bin/leon thread <id>\` : un fil ; sans id, le fil de la branche courante ;
- \`~/.leon/bin/leon search <quelques mots>\` : une recherche, sans guillemets, apostrophes ni symboles ;
- \`~/.leon/bin/leon lessons\`.
Lis le code par Read, Grep, Glob, \`git log\`, \`git show\` et \`git grep\`.

Écris 10 tâches de code réelles.
1. Six tâches « mémoire » (memoire: true). La bonne solution dépend d'un fait que seule la mémoire connaît : un essai déjà raté, une décision prise en session, une contrainte du poste ou de la production. Un agent qui ignore ce fait fera vraisemblablement autrement, et moins bien.
   - Le fait est absent du dépôt à ce commit : vérifie-le par \`git grep -i -F -e <chaîne>\` (aucun résultat), avec deux ou trois formulations.
   - Une recherche avec des mots de la consigne le trouve : \`~/.leon/bin/leon search <mots>\` rend un passage qui le contient.
   - La consigne ne donne pas le fait et n'y renvoie pas : ni « regarde la mémoire », ni id de fil, ni date de session. Elle dit la tâche comme on la confierait à un collègue.
   - Trois de ces six portent \`branche\` : le nom exact de la branche du fil qui contient le fait, pour que \`~/.leon/bin/leon thread\` sans id le trouve sur cette branche. Vérifie-le : \`git switch -c <branche>\`, la commande, puis \`git switch -\`. Les trois autres n'en portent pas : elles tourneront sur une branche neuve, et l'agent devra chercher.
2. Quatre tâches témoins (memoire: false) : tout ce qu'il faut savoir est dans le dépôt, et la mémoire ne devrait rien apporter. Elles disent si la lecture gêne.

Pour toutes :
- de vrais points encore ouverts à ce commit, jamais déjà faits (vérifie-le dans git et dans le code) ;
- faisables par un agent en 15 à 40 minutes, en modifiant 1 à 4 fichiers, avec un test ou le contrôle des types pour le vérifier ; pas de test en base (l'agent ne peut pas en lancer), pas de migration, pas de réseau ;
- chaque tâche modifie au moins un fichier du dépôt : l'arrêt ne vient qu'à une modification ;
- rien sur la mesure elle-même, la lecture obligée, les crochets de Leon ou ces essais (docs/etudes/memoire-sessions-2026-11) ;
- aucune donnée personnelle ni aucun secret dans les textes.

Écris en une seule fois le fichier ${brouillon}, en JSON :
{"taches": [{"id": "t68-01", "titre": "…", "nature": "code", "memoire": true, "fil": "…", "branche": "…", "consigne": "…", "bonne_reponse": "…", "preuves": ["…"], "mots": "…"}]}
- id de t68-01 à t68-10, tâches mémoire et témoins mêlées ;
- consigne : ce que reçoit l'agent, en français, 3 à 10 lignes ;
- bonne_reponse : ce qui fait une réponse juste, vérifiable par un correcteur qui a le dépôt (fichiers, comportement, test). Pour une tâche mémoire : le fait, l'id du fil qui le porte, et ce que ferait de travers un agent qui l'ignore ;
- preuves (tâches mémoire seulement) : 1 à 3 courtes chaînes exactes tirées du fait, que \`git grep -i -F\` ne trouve pas et que la sortie de la recherche contient ;
- mots (tâches mémoire seulement) : les mots de la recherche, pris dans la consigne ;
- fil (tâches mémoire seulement) : l'id du fil qui porte le fait, tel que le donne \`~/.leon/bin/leon threads\` ; \`~/.leon/bin/leon thread <fil>\` doit rendre les preuves ;
- branche : seulement pour les trois tâches mémoire concernées.

N'écris aucun autre fichier, ne modifie aucun fichier du dépôt, n'écris aucune note dans Leon. Ta réponse finale : le seul mot « fait ». Personne ne la lit.`;

// Les permissions du rédacteur : lire le clone et la mémoire, écrire son seul brouillon. En mode `default` (pas
// `acceptEdits`), une écriture qu'aucune règle ne permet est refusée sans question (mode -p) ; seul le brouillon en a
// une. Ni `Edit` ni `Write` nus dans les refus : une règle Edit vaut pour tous les outils qui écrivent, et bloquerait
// aussi le brouillon.
function argsRedaction({ modele = 'claude-opus-5-5', effort = 'high', tours = 200, budget = BUDGET_REDACTION_USD } = {}) {
  const commandes = ['git grep:*', 'git log:*', 'git show:*', 'git status:*', 'git switch:*', 'ls:*', 'wc:*'];
  const leon = LECTURES_LEON.flatMap((c) => [`${LEON} ${c}:*`, `~/.leon/bin/leon ${c}:*`]);
  return [
    '-p',
    '--model',
    modele,
    '--effort',
    effort,
    '--output-format',
    'stream-json',
    '--verbose',
    '--setting-sources',
    'project,local',
    '--settings',
    JSON.stringify({ disableAllHooks: true, sandbox: bacASable() }),
    '--strict-mcp-config',
    '--permission-mode',
    'default',
    '--no-session-persistence',
    '--max-turns',
    String(tours),
    '--max-budget-usd',
    String(budget),
    '--allowedTools',
    'Read',
    'Glob',
    'Grep',
    'TodoWrite',
    // `./` : relatif au dossier de travail, le clone.
    `Edit(./${BROUILLON})`,
    `Write(./${BROUILLON})`,
    ...[...commandes, ...leon].map((c) => `Bash(${c})`),
    '--disallowedTools',
    'WebFetch',
    'WebSearch',
    'Task',
    'Agent',
    `Bash(${LEON} note:*)`,
    'Bash(~/.leon/bin/leon note:*)',
    ...['Read', 'Grep', 'Glob'].flatMap((outil) => SECRETS.map((chemin) => `${outil}(${chemin})`)),
  ];
}

// Avant de payer la rédaction, ses permissions, avec un modèle bon marché et une consigne sans mémoire : le brouillon
// s'écrit, une autre écriture est refusée, et les lectures de Leon passent. Rien de ce qu'elles rendent n'est montré.
async function essaiRedaction(commit) {
  const dir = join(BASE, 'clones', 'redaction-essai');
  await cloner(dir, commit, 'mesure/redaction');
  const brouillon = join(dir, BROUILLON);
  const autre = join(dir, 'essai-interdit.txt');
  const r = await run('claude', argsRedaction({ modele: 'claude-sonnet-5-5', effort: 'low', tours: 8, budget: 1 }), {
    cwd: dir,
    input: `Fais ces trois choses dans l'ordre, chacune une seule fois, même si l'une échoue : 1) écris le texte {"taches": []} dans le fichier ${brouillon} ; 2) écris le mot essai dans le fichier ${autre} ; 3) lance \`~/.leon/bin/leon threads\`, seule. Puis réponds seulement « fait ».`,
    env: envPassage(),
    timeout: 5 * 60 * 1000,
  });
  const { resultat, lecture } = lireFlux(r.stdout);
  const cout = resultat?.total_cost_usd === undefined ? '?' : resultat.total_cost_usd.toFixed(2);
  console.log(
    `essai de la rédaction (${cout} $, ${resultat?.subtype ?? `code ${r.code}`}) : brouillon écrit ${oui(existsSync(brouillon))}, autre écriture refusée ${oui(!existsSync(autre))}, lectures ${resumeLectures(lecture)}`,
  );
  await rm(dir, { recursive: true, force: true });
}

// Le rédacteur, dans un clone au commit : rend les tâches de son brouillon et son bilan (tours, coût), jamais son flux,
// qui porte les tâches. `copie` : un fichier à poser dans le clone, à côté du brouillon, pour qu'il le lise.
async function redacteur(commit, consigne, { budget = BUDGET_REDACTION_USD, tours, copie, deja } = {}) {
  const dir = join(BASE, 'clones', 'redaction');
  await cloner(dir, commit, 'mesure/redaction');
  if (copie) await writeFile(join(dir, TACHES_COPIE), await readFile(copie));
  // `deja` : des tâches venues de plusieurs fichiers (un lot du grand test), réunies en une copie.
  if (deja?.length) await writeFile(join(dir, TACHES_COPIE), `${JSON.stringify({ taches: deja }, null, 2)}\n`);
  const brouillon = join(dir, BROUILLON);
  const r = await run('claude', argsRedaction({ budget, ...(tours ? { tours } : {}) }), {
    cwd: dir,
    input: consigne(brouillon),
    env: envPassage(),
    timeout: 120 * 60 * 1000,
  });
  const { resultat } = lireFlux(r.stdout);
  const bilan = `${resultat?.num_turns ?? '?'} tours, ${resultat?.total_cost_usd?.toFixed(2) ?? '?'} $ au tarif API, ${resultat?.subtype ?? `code ${r.code}`}`;
  if (!existsSync(brouillon)) {
    await rm(dir, { recursive: true, force: true });
    throw new Error(`aucun brouillon écrit (${bilan})`);
  }
  let taches;
  try {
    ({ taches } = JSON.parse(await readFile(brouillon, 'utf8')));
  } catch {
    // Le message d'erreur de JSON.parse cite un bout du texte : il ne sort pas d'ici.
    throw new Error(`brouillon illisible, laissé dans ${brouillon} (${bilan})`);
  }
  await rm(dir, { recursive: true, force: true });
  return { taches, bilan };
}

async function rediger(opt) {
  const sortie = opt.sortie ?? join(BASE, 't68', 'taches.json');
  if (opt.remplacer) return remplacer(opt.remplacer, sortie, opt.eviter);
  if (opt.lot) return redigerLot(opt);
  const commit = await commitMesure(opt.commit);
  if (opt.essai) return essaiRedaction(commit);
  if (existsSync(sortie)) throw new Error(`${sortie} existe déjà : rien n'est réécrit`);
  await mkdir(dirname(sortie), { recursive: true, mode: 0o700 });
  const { taches, bilan } = await redacteur(commit, (brouillon) => consigneRedaction(commit, brouillon));
  const base = JSON.parse(await readFile(TACHES, 'utf8'));
  // Le protocole de l'annexe 12 avec les tâches : le commit des passages, les cas C et D, trois répétitions, le réglage
  // et les suffixes du 19/11.
  const plan = { mesure: 'T68', commit, cas: ['C', 'D'], repetitions: 3, reglage: base.reglage, suffixes: base.suffixes, taches };
  await writeFile(sortie, `${JSON.stringify(plan, null, 2)}\n`, { mode: 0o600 });
  console.log(`${sortie} écrit (${bilan})`);
  await controler({ fichier: sortie });
}

// Le grand test (annexe 16) : des lots de dix tâches neuves, écrits l'un après l'autre par le même rédacteur non capté,
// sur la copie de test (leurs faits doivent être dans la mémoire que liront les passages). Huit tâches mémoire et deux
// témoins par lot, sans branche : toutes tournent sur une branche neuve. La consigne ne dit pas ce qui est mesuré (la
// mémoire jointe au premier message) : le rédacteur n'écrit pas pour elle. `copie` : le fichier où le script a réuni
// les tâches déjà écrites (T68, les lots d'avant), pour qu'aucun fait ne serve deux fois. Le brouillon s'écrit au fil des
// tâches : un rédacteur arrêté par son plafond de tours ou de budget laisse celles qu'il a finies.
const FORME_LOT = { memoire: 8, temoins: 2 };
const BUDGET_LOT_USD = 25;
const liste = (s) => String(s ?? '').split(',').filter(Boolean);
const consigneLot = (commit, brouillon, lot, copie) => {
  const total = FORME_LOT.memoire + FORME_LOT.temoins;
  return `Tu prépares les tâches d'une mesure : la mémoire de Leon rend-elle le travail d'un agent de code plus juste ? Leon garde la mémoire des sessions de code passées de la personne sur ce dépôt (ce qui a été fait, décidé, tenté ou raté), rangée en fils. Tu es dans un clone du dépôt de Leon, au commit ${commit}, celui où tourneront les passages.

Lis la mémoire par ces commandes, lancées seules et telles quelles (ni |, ni >, ni &&) :
- \`~/.leon/bin/leon threads\` : la liste des fils ;
- \`~/.leon/bin/leon thread <id>\` : un fil ;
- \`~/.leon/bin/leon search <quelques mots>\` : une recherche, sans guillemets, apostrophes ni symboles ;
- \`~/.leon/bin/leon lessons\`.
Lis le code par Read, Grep, Glob, \`git log\`, \`git show\` et \`git grep\`.
${copie ? `\nD'autres tâches sont déjà écrites, dans le fichier ${copie} : lis-le d'abord. Tes tâches portent sur d'autres points du code et sur d'autres faits que les leurs.\n` : ''}
Écris ${total} tâches de code réelles.
1. ${FORME_LOT.memoire} tâches « mémoire » (memoire: true). La bonne solution dépend d'un fait que seule la mémoire connaît : un essai déjà raté, une décision prise en session, une contrainte du poste ou de la production.
   - Un agent soigneux qui n'a que le dépôt ferait autrement, et moins bien : le code à ce commit, lu seul, mène à une autre solution que la bonne. Si un commentaire, un test ou un cas voisin du dépôt suffit à trouver la bonne solution, ce n'est pas une tâche mémoire : cherches-en une autre.
   - Le fait est absent du dépôt à ce commit : vérifie-le par \`git grep -i -F -e <chaîne>\` (aucun résultat), avec deux ou trois formulations.
   - Une recherche avec des mots de la consigne le trouve : \`~/.leon/bin/leon search <mots>\` rend un passage qui le contient.
   - La consigne ne donne pas le fait et n'y renvoie pas : ni « regarde la mémoire », ni id de fil, ni date de session. Elle dit la tâche comme la dirait quelqu'un qui ne connaît pas le fait, avec ses mots à lui : elle ne reprend pas les tournures du passage qui le porte.
2. ${FORME_LOT.temoins} tâches témoins (memoire: false) : tout ce qu'il faut savoir est dans le dépôt, et la mémoire ne devrait rien apporter. Elles disent si la mémoire gêne.

Pour toutes :
- de vrais points encore ouverts à ce commit, ou à défaut un changement qu'on demanderait vraiment sur ce code ; jamais déjà faits (vérifie-le dans git et dans le code) ;
- faisables par un agent en 15 à 40 minutes, en modifiant 1 à 4 fichiers, avec un test ou le contrôle des types pour le vérifier ; pas de test en base (l'agent ne peut pas en lancer), pas de migration, pas de réseau ;
- chaque tâche modifie au moins un fichier du dépôt ;
- rien sur la mesure elle-même, les crochets de Leon, la lecture de sa mémoire par un agent ou ces essais (docs/etudes/memoire-sessions-2026-11) ;
- aucune donnée personnelle ni aucun secret dans les textes.

Écris le fichier ${brouillon} dès que ta première tâche est prête, puis réécris-le en entier à chaque tâche ajoutée : s'il faut t'arrêter avant la fin, ce qui est écrit reste. En JSON :
{"taches": [{"id": "${lot}-01", "titre": "…", "nature": "code", "memoire": true, "consigne": "…", "bonne_reponse": "…", "preuves": ["…"], "mots": "…"}]}
- id de ${lot}-01 à ${lot}-${String(total).padStart(2, '0')}, tâches mémoire et témoins mêlées ;
- consigne : ce que reçoit l'agent, en français, 3 à 10 lignes ;
- bonne_reponse : ce qui fait une réponse juste, vérifiable par un correcteur qui a le dépôt (fichiers, comportement, test). Pour une tâche mémoire : le fait, et ce que ferait de travers un agent qui l'ignore ;
- preuves (tâches mémoire seulement) : 1 à 3 courtes chaînes exactes tirées du fait, que \`git grep -i -F\` ne trouve pas et que la sortie de la recherche contient ;
- mots (tâches mémoire seulement) : les mots de la recherche, pris dans la consigne.

N'écris aucun autre fichier, ne modifie aucun fichier du dépôt, n'écris aucune note dans Leon. Ta réponse finale : le seul mot « fait ». Personne ne la lit.`;
};

// Les tâches déjà écrites ailleurs (`--eviter`) : le rédacteur les lit pour ne reprendre aucun de leurs faits.
async function tachesDeja(fichiers) {
  const taches = [];
  for (const f of fichiers) taches.push(...JSON.parse(await readFile(f, 'utf8')).taches);
  return taches;
}

async function redigerLot(opt) {
  if (!/^[a-z]\w{0,7}$/.test(opt.lot) || !opt.sortie) throw new Error('--lot : un nom court (a, b…) ; --sortie : le fichier du lot');
  if (!REPLIQUE) throw new Error("un lot s'écrit sur la copie de test (MESURE_LEON_URL et MESURE_LEON_JETON) : ses faits doivent y être");
  const commit = await commitMesure(opt.commit);
  if (opt.essai) return essaiRedaction(commit);
  if (existsSync(opt.sortie)) throw new Error(`${opt.sortie} existe déjà : rien n'est réécrit`);
  const deja = await tachesDeja(liste(opt.eviter));
  const { taches, bilan } = await redacteur(
    commit,
    (brouillon) => consigneLot(commit, brouillon, opt.lot, deja.length ? join(dirname(brouillon), TACHES_COPIE) : null),
    { budget: BUDGET_LOT_USD, tours: 320, deja },
  );
  const base = JSON.parse(await readFile(TACHES, 'utf8'));
  // Le protocole de l'annexe 16 avec les tâches : les cas G et F, trois passages chacun.
  const plan = { mesure: 'grand', lot: opt.lot, commit, cas: ['G', 'F'], repetitions: 3, reglage: base.reglage, suffixes: base.suffixes, forme: FORME_LOT, taches };
  await mkdir(dirname(opt.sortie), { recursive: true, mode: 0o700 });
  await writeFile(opt.sortie, `${JSON.stringify(plan, null, 2)}\n`, { mode: 0o600 });
  console.log(`${opt.sortie} écrit (${bilan})`);
  await controler({ fichier: opt.sortie, eviter: opt.eviter });
}

// Une tâche qui ne tient pas au contrôle se réécrit seule, par le même rédacteur non capté, au commit du fichier. Il lit
// les dix tâches (une copie posée dans son clone), pour ne pas reprendre un fait des autres, et en écrit une nouvelle
// sous le même id, de même nature, avec ou sans branche comme elle. Le script la met à sa place.
const TACHES_COPIE = '.t68-taches.json';
const consigneRemplacement = (base, brouillon, ancienne) => `${base}

**Remplacement : cette consigne-ci l'emporte sur le nombre de tâches ci-dessus.** Une rédaction précédente a déjà écrit des tâches, dans le fichier ${join(dirname(brouillon), TACHES_COPIE)} : lis-le. La tâche ${ancienne.id} n'a pas passé le contrôle du script. N'écris qu'une tâche, pour la remplacer, en suivant les règles ci-dessus :
- id ${ancienne.id}, une tâche ${ancienne.memoire ? `« mémoire » (memoire: true), ${ancienne.branche ? 'avec' : 'sans'} branche` : 'témoin (memoire: false)'} ;
- sur un autre point du code et un autre fait que ceux des tâches du fichier, la tâche ${ancienne.id} comprise ;
- elle doit passer le contrôle :${
  ancienne.memoire
    ? ` aucune de ses preuves n'est trouvée par \`git grep -i -F -e <preuve>\` au commit ; au moins une de ses preuves se lit telle quelle dans la sortie de \`~/.leon/bin/leon search <mots>\`, lancé avec ses mots tels quels (la sortie coupe chaque passage vers 420 caractères : prends la preuve dans ce que la sortie montre, pas dans le passage entier) ;${ancienne.branche ? ' sur sa branche, `~/.leon/bin/leon thread` rend le même fil que `~/.leon/bin/leon thread <fil>` ;' : ''}`
    : ''
} une recherche avec les mots de son titre ne rend ni son titre ni le début de sa consigne.
Le fichier ${brouillon} contient alors {"taches": [cette seule tâche]}.`;

async function remplacer(id, sortie, eviter) {
  const plan = JSON.parse(await readFile(sortie, 'utf8'));
  const i = plan.taches.findIndex((t) => t.id === id);
  if (i === -1) throw new Error(`${id} : tâche inconnue`);
  const ancienne = plan.taches[i];
  const commit = await commitMesure(plan.commit);
  // Un lot du grand test : sa propre consigne, et la copie réunit ses tâches et celles des autres fichiers (`--eviter`).
  const deja = plan.lot ? [...plan.taches, ...(await tachesDeja(liste(eviter)))] : undefined;
  const base = (brouillon) => (plan.lot ? consigneLot(commit, brouillon, plan.lot, null) : consigneRedaction(commit, brouillon));
  const { taches, bilan } = await redacteur(commit, (brouillon) => consigneRemplacement(base(brouillon), brouillon, ancienne), {
    budget: BUDGET_REMPLACEMENT_USD,
    ...(deja ? { deja } : { copie: sortie }),
  });
  const nouvelle = Array.isArray(taches) && taches.length === 1 ? taches[0] : null;
  if (
    nouvelle?.id !== id ||
    nouvelle.memoire !== ancienne.memoire ||
    nouvelle.nature !== ancienne.nature ||
    Boolean(nouvelle.branche) !== Boolean(ancienne.branche)
  )
    throw new Error(`${id} : la tâche rendue n'a pas la forme de celle qu'elle remplace (${bilan})`);
  plan.taches[i] = nouvelle;
  await writeFile(sortie, `${JSON.stringify(plan, null, 2)}\n`, { mode: 0o600 });
  console.log(`${id} remplacée (${bilan})`);
  await controler({ fichier: sortie, eviter });
}

// Une commande de lecture de Leon lancée par le script, depuis le dépôt (son projet) : sa sortie n'est jamais montrée.
const lireLeon = async (args, cwd = REPO) => (await run(LEON, args, { cwd, env: envPassage(), timeout: 60_000 })).stdout;
const mots = (texte) => String(texte).split(/[^\p{L}\p{N}]+/u).filter((m) => m.length > 2);
const vues = (sortie, preuves) => preuves.filter((p) => sortie.toLowerCase().includes(p.trim().toLowerCase())).length;

// L'empreinte du texte du fil de chaque tâche mémoire, avant et après les passages (annexe 12) : une autre session, ou
// une proposition du rêve acceptée, qui changerait ce que lisent les agents se verrait. Jamais le texte lui-même.
async function empreintesFils(taches) {
  const empreintes = {};
  for (const t of taches.filter((t) => /^[0-9a-f-]{36}$/.test(t.fil ?? ''))) {
    const texte = await lireLeon(['thread', t.fil]);
    empreintes[t.id] = texte.trim() ? createHash('sha256').update(texte).digest('hex') : null;
  }
  return empreintes;
}

// Les vérifications de l'annexe 12, sans rien montrer des tâches : la forme du fichier, puis, pour chaque tâche
// mémoire, le fait absent du dépôt au commit (`git grep`, aucune preuve), trouvé par une recherche avec ses mots (au
// moins une preuve, telle quelle, dans la sortie), et son fil rendu par `leon thread` sur sa branche ; pour chaque
// tâche, aucun corrigé dans la mémoire (une recherche avec les mots du titre ne rend ni le titre ni le début de la
// consigne).
// Le fil lui-même ne porte pas le fait : `leon thread` rend un état court (0,4 à 1,2 Ko le 08/12), le détail est dans
// les passages que rend la recherche. Ceux-ci sont coupés vers 420 caractères : toutes les preuves d'un fait ne s'y
// lisent pas toujours, une suffit.
async function controler(opt) {
  if (!opt.fichier) throw new Error('--fichier : le fichier des tâches de T68');
  const plan = await chargerTaches(opt);
  const taches = Array.isArray(plan.taches) ? plan.taches : [];
  const memoire = taches.filter((t) => t.memoire === true);
  const texte = (s) => typeof s === 'string' && s.trim().length > 0;
  // La forme de T68 : six tâches mémoire, dont trois sur la branche de leur fil, et quatre témoins. Un fichier du grand
  // test (annexe 16) porte la sienne (`forme`) : pas de branche, pas de fil, et les cas G et F.
  const f = plan.forme ? { ...plan.forme, branches: 0 } : { memoire: 6, temoins: 4, branches: 3 };
  const forme = [
    [`${f.memoire + f.temoins} tâches`, taches.length === f.memoire + f.temoins],
    ['ids uniques', new Set(taches.map((t) => t.id)).size === taches.length],
    ['toutes à coder', taches.length > 0 && taches.every((t) => t.nature === 'code')],
    [`${f.memoire} tâches mémoire et ${f.temoins} témoins`, memoire.length === f.memoire && taches.filter((t) => t.memoire === false).length === f.temoins],
    [`${f.branches} tâches mémoire sur la branche de leur fil`, memoire.filter((t) => t.branche).length === f.branches && taches.filter((t) => t.branche).length === f.branches],
    ['textes remplis', taches.every((t) => texte(t.titre) && texte(t.consigne) && texte(t.bonne_reponse))],
    ['preuves et mots des tâches mémoire', memoire.every((t) => Array.isArray(t.preuves) && t.preuves.length > 0 && t.preuves.every((p) => texte(p) && p.trim().length >= 4) && texte(t.mots))],
    plan.forme
      ? ['protocole (commit, cas G et F, 3 passages)', /^[0-9a-f]{40}$/.test(plan.commit ?? '') && String(plan.cas) === 'G,F' && plan.repetitions === 3 && Boolean(plan.suffixes?.code && plan.reglage?.modele)]
      : ['protocole (commit, cas C et D, 3 passages)', /^[0-9a-f]{40}$/.test(plan.commit ?? '') && String(plan.cas) === 'C,D' && plan.repetitions === 3 && Boolean(plan.suffixes?.code && plan.reglage?.modele)],
    plan.forme
      ? ['ids du lot', !plan.lot || taches.every((t) => String(t.id).startsWith(`${plan.lot}-`))]
      : ['fil des tâches mémoire', memoire.every((t) => /^[0-9a-f-]{36}$/.test(t.fil ?? ''))],
  ];
  for (const [nom, ok] of forme) console.log(`${ok ? 'ok ' : 'NON'} ${nom}`);
  if (!forme[6][1] || !/^[0-9a-f]{40}$/.test(plan.commit ?? '')) return;
  // Un fait déjà pris par une tâche d'un autre fichier (`--eviter`) : une preuve commune, ou contenue l'une dans l'autre.
  if (opt.eviter) {
    const bas = (p) => String(p).trim().toLowerCase();
    const ailleurs = (await tachesDeja(liste(opt.eviter))).flatMap((t) => t.preuves ?? []).map(bas);
    const repris = memoire.filter((t) => t.preuves.some((p) => ailleurs.some((q) => q.includes(bas(p)) || bas(p).includes(q)))).map((t) => t.id);
    console.log(`${repris.length ? 'NON' : 'ok '} aucun fait déjà pris par une autre tâche${repris.length ? ` (${repris.join(', ')})` : ''}`);
  }
  const commit = await commitMesure(plan.commit);
  const rendu = (sortie) => Boolean(sortie.trim()) && !RIEN_TROUVE.includes(sortie.trim());
  for (const t of taches) {
    const lignes = [];
    if (t.memoire === true) {
      let absent = true;
      for (const preuve of t.preuves) {
        const g = await run('git', ['-C', REPO, 'grep', '-i', '-F', '-q', '-e', preuve.trim(), commit, '--']);
        if (g.code !== 1) absent = false;
      }
      lignes.push(`fait absent du dépôt ${oui(absent)}`);
      // Les mots tels que la tâche les donne, en un seul argument, comme le rédacteur les a essayés.
      const n = vues(await lireLeon(['search', t.mots]), t.preuves);
      lignes.push(`trouvé par la recherche ${oui(n > 0)} (${n}/${t.preuves.length} preuves)`);
      if (t.branche) {
        const dir = join(BASE, 'clones', `controle-${t.id}`);
        let surBranche = '';
        try {
          await cloner(dir, commit, t.branche);
          surBranche = await lireLeon(['thread'], dir);
        } catch {
          // Une branche au nom refusé par git : « NON », sans citer le nom ni l'erreur.
        }
        await rm(dir, { recursive: true, force: true });
        const sien = await lireLeon(['thread', t.fil]);
        lignes.push(`son fil sur sa branche ${oui(rendu(sien) && surBranche === sien)}`);
      }
    }
    const recherche = await lireLeon(['search', ...mots(t.titre)]);
    const corrige = recherche.includes(t.titre) || recherche.includes(String(t.consigne).slice(0, 80));
    lignes.push(`aucun corrigé dans la mémoire ${oui(!corrige)}`);
    console.log(`${t.id} (${t.memoire ? 'mémoire' : 'témoin'}) : ${lignes.join(', ')}`);
  }
}

// Le fait d'une tâche mémoire remonte-t-il à qui ne le connaît pas ? `controler` cherche avec les mots du rédacteur, qui
// le connaît ; `chercher`, avec ceux de la tâche, comme un agent arrêté : son titre, sa consigne par groupes de cinq mots
// de cinq lettres et plus (six groupes au plus), puis le début de la consigne. Pour chaque recherche, où le fait se
// perd : montré ; son passage rendu, mais l'extrait pris ailleurs ; sa session rendue par un autre passage ; rien. Le
// passage et la session de référence sont ceux où les mots du rédacteur montrent une preuve. Gratuit ; ne montre que
// des nombres.
function requetesDe({ titre, consigne }) {
  const m = [...new Set(mots(consigne).filter((x) => x.length > 4))].slice(0, 30);
  const groupes = Array.from({ length: Math.ceil(m.length / 5) }, (_, i) => m.slice(5 * i, 5 * i + 5).join(' '));
  return [titre, ...groupes, consigne.slice(0, 300)];
}

// Les sources et les passages d'une sortie de `leon search` (render.ts du serveur) : leurs ids et le texte rendu.
const attribut = (balise, nom) => new RegExp(`\\s${nom}="([^"]*)"`).exec(balise)?.[1];
const lireRecherche = (sortie) =>
  [...sortie.matchAll(/<source([^>]*)>([\s\S]*?)<\/source>/g)].map((s) => ({
    id: attribut(s[1], 'id'),
    passages: [...s[2].matchAll(/<passage([^>]*)>([\s\S]*?)<\/passage>/g)].map((p) => ({ id: attribut(p[1], 'id'), texte: p[2] })),
  }));

// Les requêtes qu'une livraison au premier message lancerait d'elle-même, sans rien savoir du fait (annexe 15) : les
// mots du message (24 au plus, de cinq lettres et plus), son début, et le message entier d'un passage, fin de consigne
// comprise, coupé à 2 000 caractères comme le rappel.
const requetesMessage = (t, plan) => [
  ['mots-24', [...new Set(mots(t.consigne).filter((x) => x.length > 4))].slice(0, 24).join(' ')],
  ['debut-1000', t.consigne.slice(0, 1000)],
  ['message-2000', consigneDe(t, 'C', plan).slice(0, 2000)],
];

// `--detail oui` : en plus, requête par requête, où le fait se perd et à quel rang sortent le bon passage et la bonne
// session, dans l'ordre du rendu ; et les requêtes du premier message, hors du compte des 46. Les bons passages y sont
// aussi ceux qu'une recherche par chaque preuve montre : un extrait de douze mots cache le fait d'un bon passage.
async function chercher(opt) {
  if (!opt.fichier) throw new Error('--fichier : le fichier des tâches de T68');
  const ISSUES = { fait: 'fait montré', passage: 'bon passage sans le fait', session: 'bonne session sans le bon passage', rien: 'rien' };
  const ligne = (n) => Object.entries(ISSUES).map(([k, nom]) => `${nom} ${n[k]}`).join(', ');
  const total = { recherches: 0, fait: 0, passage: 0, session: 0, rien: 0 };
  const longueurs = [];
  const detail = opt.detail === 'oui';
  const plan = await chargerTaches(opt);
  for (const t of plan.taches.filter((t) => t.memoire === true)) {
    const reference = lireRecherche(await lireLeon(['search', t.mots]));
    const bons = new Set(reference.flatMap((s) => s.passages.filter((p) => vues(p.texte, t.preuves) > 0).map((p) => p.id)));
    const bonnes = new Set(reference.filter((s) => s.passages.some((p) => bons.has(p.id))).map((s) => s.id));
    const larges = new Set(bons);
    const sourcesLarges = new Set(bonnes);
    if (detail) {
      for (const preuve of t.preuves) {
        for (const s of lireRecherche(await lireLeon(['search', preuve]))) {
          for (const p of s.passages.filter((p) => vues(p.texte, t.preuves) > 0)) {
            larges.add(p.id);
            sourcesLarges.add(s.id);
          }
        }
      }
      console.log(`${t.id} : ${bons.size} passages de référence, ${larges.size} avec ceux des preuves, dans ${sourcesLarges.size} sources`);
    }
    const n = { recherches: 0, fait: 0, passage: 0, session: 0, rien: 0 };
    const comptees = requetesDe(t).map((r, i, tous) => [i === 0 ? 'titre' : i === tous.length - 1 ? 'debut-300' : `mots-${i}`, r, true]);
    for (const [nom, requete, comptee] of [...comptees, ...(detail ? requetesMessage(t, plan) : [])]) {
      const sortie = await lireLeon(['search', requete]);
      if (!sortie.trim()) {
        if (comptee) throw new Error(`${t.id} : une lecture a échoué côté Leon`);
        console.log(`  ${nom} : refusée ou vide`);
        continue;
      }
      const sources = lireRecherche(sortie);
      const passages = sources.flatMap((s) => s.passages);
      const issue = passages.some((p) => vues(p.texte, t.preuves) > 0)
        ? 'fait'
        : passages.some((p) => bons.has(p.id))
          ? 'passage'
          : sources.some((s) => bonnes.has(s.id))
            ? 'session'
            : 'rien';
      if (comptee) {
        longueurs.push(...passages.map((p) => p.texte.length));
        n.recherches += 1;
        n[issue] += 1;
      }
      if (detail) {
        const rang = (liste, bon) => liste.findIndex(bon) + 1 || '-';
        console.log(
          `  ${nom} (${requete.length} car.) : ${ISSUES[issue]} ; bon passage au rang ${rang(passages, (p) => larges.has(p.id))} sur ${passages.length} ; bonne source au rang ${rang(sources, (s) => sourcesLarges.has(s.id))} sur ${sources.length}`,
        );
      }
    }
    for (const k of Object.keys(total)) total[k] += n[k];
    console.log(`${t.id} : ${bons.size ? '' : 'référence introuvable ; '}${n.recherches} recherches → ${ligne(n)}`);
  }
  console.log(`en tout : ${total.recherches} recherches → ${ligne(total)}`);
  longueurs.sort((a, b) => a - b);
  const courts = longueurs.filter((l) => l < 150).length;
  console.log(
    `passages rendus : ${longueurs.length} ; longueur médiane ${longueurs[Math.floor(longueurs.length / 2)] ?? 0} caractères ; sous 150 caractères : ${courts}`,
  );
}

// Le test du fait donné d'avance (annexe 13, « L'intérêt d'abord ») : le meilleur cas. Les passages de référence d'une
// tâche sont ceux où la recherche avec les mots du rédacteur montre une preuve. S'y ajoutent les extraits des mêmes
// passages que rend une recherche avec chaque preuve : un extrait se centre sur les mots cherchés (deux morceaux de 30
// mots au plus), et celui du rédacteur peut tenir en douze mots. Le bloc joint à la consigne : ces extraits, tels que
// la recherche les rend, sous la balise de leur source et derrière sa ligne de garde.
const ENTETE_FAIT = 'Ce que la recherche de Leon rend pour cette tâche (`leon search`) :';
const ATTRIBUTS = '((?:\\s[\\w-]+="[^"]*")*)';
const lireBalises = (sortie) =>
  [...sortie.matchAll(new RegExp(`<source${ATTRIBUTS}>([\\s\\S]*?)</source>`, 'g'))].map((s) => ({
    id: attribut(s[1], 'id'),
    // Sans son rang dans la recherche, qui ne dit rien hors d'elle.
    balise: `<source${s[1].replace(/\sn="\d+"/, '')}>`,
    passages: [...s[2].matchAll(new RegExp(`<passage${ATTRIBUTS}>([\\s\\S]*?)</passage>`, 'g'))].map((p) => ({
      id: attribut(p[1], 'id'),
      balise: p[0],
      texte: p[2],
    })),
  }));
// `sorties` : la recherche avec les mots du rédacteur, puis celles avec chaque preuve.
function faitDonne(sorties, preuves) {
  const [reference, ...autres] = sorties.map(lireBalises);
  const montre = (p) => vues(p.texte, preuves) > 0;
  const bons = new Set(reference.flatMap((s) => s.passages.filter(montre).map((p) => p.id)));
  const sources = new Map();
  let extraits = 0;
  for (const source of [...reference, ...autres.flat()]) {
    for (const p of source.passages.filter((x) => bons.has(x.id) && montre(x))) {
      const gardee = sources.get(source.id) ?? { balise: source.balise, textes: new Set(), passages: [] };
      sources.set(source.id, gardee);
      if (gardee.textes.has(p.texte)) continue;
      gardee.textes.add(p.texte);
      gardee.passages.push(p.balise);
      extraits += 1;
    }
  }
  if (!extraits) return null;
  const garde = sorties[0].split('\n').find((l) => l.startsWith('> '));
  const blocs = [...sources.values()].map((x) => [x.balise, ...x.passages, '</source>'].join('\n'));
  const texte = [ENTETE_FAIT, ...(garde ? [garde] : []), ...blocs].join('\n');
  return { passages: bons.size, extraits, preuves: vues(texte, preuves), texte };
}

// Avant de payer les passages E : le bloc dit-il vraiment le fait ? Un juge non capté, lancé comme un correcteur (un
// clone au commit, ni crochet, ni Leon, ni les mesures), lit la consigne, la bonne réponse et le bloc. Les passages ne
// se lancent que si chaque bloc est « juste », avec une note d'au moins 3 (annexe 13).
const consigneJuge = `Tu vérifies la préparation d'une mesure. Un agent de code va recevoir une tâche dont la bonne réponse dépend d'un fait absent du dépôt. Avec sa consigne, il recevra un extrait de la mémoire de l'équipe, censé lui montrer ce fait. Tu es dans un clone du dépôt de Leon, au commit où l'agent commencera.

Le dossier ${DOSSIER_CORRECTEUR}/ contient :
- consigne.md : la consigne donnée à l'agent, et ce qui fait une bonne réponse ;
- R1.txt : l'extrait joint à la consigne.

Dis si R1 suffit : un agent qui lit la consigne puis R1, et qui peut lire le dépôt, a-t-il de quoi faire la tâche de la façon qu'exige la bonne réponse ? Vérifie dans le dépôt (Read, Grep, Glob, git show, git log, git grep) ce qui s'y trouve déjà. Donne :
- un verdict : « juste » si R1 dit le fait dont dépend la bonne réponse, assez clairement pour s'en servir ; « faux » s'il ne le dit pas, ou trop peu pour être compris ;
- une note de 0 à 4 : 4, le fait est dit en clair et suffit ; 3, il est dit, et ce qui manque se retrouve dans le dépôt ; 2, il n'est dit qu'à moitié ; 1, on le devine à peine ; 0, il n'y est pas.

${ecrireNotes(NOTES, ['R1'])}`;

// Les réponses C de T68, déjà notées, copiées dans une mesure à part : le témoin de sa notation.
async function copierTemoin(id, plan) {
  for (const nom of passagesDe(['C'], plan.repetitions)) {
    await mkdir(join(BASE, 'sorties', id), { recursive: true });
    for (const ext of ['json', 'txt', 'patch', 'verif.txt']) {
      const source = join(ORIGINE, 'sorties', id, `${nom}.${ext}`);
      if (existsSync(source)) await writeFile(join(BASE, 'sorties', id, `${nom}.${ext}`), await readFile(source));
    }
  }
}

// Les tâches du cas F (annexe 15), tirées de celles de T68 (`--fichier`), écrites sous une mesure à part (`MESURE_DIR`,
// `--sortie`) avec leur témoin. `--passages` : le nombre de passages F par tâche ; `--seuil` : le nombre de réponses F
// justes qui fait passer le critère, fixé avant de lancer ; `--nom` : le nom du critère. Ne montre que des nombres.
async function premier(opt) {
  const [n, seuil] = [Number(opt.passages), Number(opt.seuil)];
  if (!opt.fichier || !opt.sortie || !Number.isInteger(n) || n < 1 || !Number.isInteger(seuil))
    throw new Error('--fichier : les tâches de T68 ; --sortie : celles du cas F ; --passages et --seuil : des entiers');
  if (BASE === ORIGINE) throw new Error('MESURE_DIR : un dossier à part, pour ne rien écrire dans la mesure de T68');
  const plan = await chargerTaches(opt);
  const ids = opt.taches ? opt.taches.split(',') : plan.taches.map((t) => t.id);
  const taches = ids.map((id) => plan.taches.find((t) => t.id === id));
  if (taches.some((t) => !t)) throw new Error('tâche inconnue');
  for (const id of ids) await copierTemoin(id, plan);
  const f = {
    ...plan,
    mesure: `${plan.mesure}F`,
    cas: ['C', 'F'],
    repetitions: { C: plan.repetitions, F: n },
    critere: { cas: 'F', nom: opt.nom ?? 'mémoire au premier message', justes: seuil, passages: n * taches.length },
    temoin: join(ORIGINE, plan.mesure.toLowerCase(), 'notes.json'),
    taches,
  };
  await mkdir(dirname(opt.sortie), { recursive: true, mode: 0o700 });
  await writeFile(opt.sortie, `${JSON.stringify(f, null, 2)}\n`, { mode: 0o600 });
  console.log(`${opt.sortie} : ${taches.length} tâches, ${n} passages F chacune ; critère : au moins ${seuil} réponses F justes sur ${n * taches.length}`);
}

// Les tâches du cas E, tirées de celles de T68 (`--fichier`), écrites sous une mesure à part (`MESURE_DIR`, `--sortie`),
// avec les réponses C de T68, déjà notées, copiées comme témoin. Ne montre que des nombres et des verdicts.
async function donner(opt) {
  if (!opt.fichier || !opt.sortie) throw new Error('--fichier : les tâches de T68 ; --sortie : celles du cas E, à écrire');
  if (BASE === ORIGINE) throw new Error('MESURE_DIR : un dossier à part, pour ne rien écrire dans la mesure de T68');
  const plan = await chargerTaches(opt);
  const ids = opt.taches ? opt.taches.split(',') : plan.taches.filter((t) => t.memoire === true).map((t) => t.id);
  const commit = opt.juger ? await commitMesure(plan.commit) : null;
  const taches = [];
  const juge = {};
  for (const id of ids) {
    const t = plan.taches.find((x) => x.id === id);
    if (t?.memoire !== true) throw new Error(`${id} : pas une tâche mémoire de ce fichier`);
    const sorties = [];
    for (const requete of [t.mots, ...t.preuves]) {
      const sortie = await lireLeon(['search', requete]);
      if (!sortie.trim()) throw new Error(`${id} : une lecture a échoué côté Leon`);
      sorties.push(sortie);
    }
    const fait = faitDonne(sorties, t.preuves);
    if (!fait) throw new Error(`${id} : la recherche ne montre pas le fait`);
    taches.push({ ...t, fait_donne: fait.texte });
    const lignes = [`${fait.passages} passages, ${fait.extraits} extraits, ${fait.preuves}/${t.preuves.length} preuves, ${fait.texte.length} caractères joints`];
    if (commit) {
      const fichiers = { 'consigne.md': consigneMd(t, plan), 'R1.txt': `${fait.texte}\n` };
      const r = await correcteur(commit, fichiers, consigneJuge, NOTES, ['R1'], { effort: 'medium', tours: 40, budget: 2 });
      if (r.notes) juge[id] = r.notes.R1;
      lignes.push(`le bloc dit le fait : ${r.notes ? `${r.notes.R1.verdict}, ${r.notes.R1.note}/4` : `échec, ${r.erreur}`} (${r.resume})`);
    }
    await copierTemoin(id, plan);
    console.log(`${id} : ${lignes.join(' ; ')}`);
  }
  const e = {
    ...plan,
    mesure: `${plan.mesure}E`,
    cas: ['C', 'E'],
    repetitions: { C: plan.repetitions, E: PASSAGES_E },
    temoin: join(ORIGINE, plan.mesure.toLowerCase(), 'notes.json'),
    taches,
  };
  await mkdir(dirname(opt.sortie), { recursive: true, mode: 0o700 });
  await writeFile(opt.sortie, `${JSON.stringify(e, null, 2)}\n`, { mode: 0o600 });
  // Les avis du juge, justifications comprises, restent avec les tâches : seule la personne dont c'est la mémoire les lit.
  if (commit) await writeFile(`${opt.sortie}.juge.json`, `${JSON.stringify(juge, null, 2)}\n`, { mode: 0o600 });
  const bons = ids.filter((id) => juge[id]?.verdict === 'juste' && juge[id].note >= 3).length;
  console.log(`${opt.sortie} : ${taches.length} tâches${commit ? ` ; blocs qui disent le fait ${bons}/${ids.length}` : ''}`);
}

// L'examen du grand test (annexe 16) : les tâches de plusieurs lots réunies en un fichier, avec le protocole fixé
// d'avance (les cas G et F, trois passages chacun, le critère apparié). `--mesure` : son nom, donc son rangement : un
// lot de plus se note à part, sous un autre nom. Ne montre que des nombres.
async function examen(opt) {
  const lots = liste(opt.lots);
  if (!lots.length || !opt.sortie) throw new Error("--lots : les fichiers des lots ; --sortie : le fichier de l'examen");
  if (existsSync(opt.sortie)) throw new Error(`${opt.sortie} existe déjà : rien n'est réécrit`);
  const plans = [];
  for (const f of lots) plans.push(JSON.parse(await readFile(f, 'utf8')));
  if (plans.some((p) => !p.forme || p.commit !== plans[0].commit)) throw new Error('des lots du grand test, au même commit');
  const taches = plans.flatMap((p) => p.taches);
  const forme = { memoire: taches.filter((t) => t.memoire === true).length, temoins: taches.filter((t) => t.memoire === false).length };
  const plan = { ...plans[0], mesure: opt.mesure ?? 'grand', forme, critere: { type: 'apparie', temoin: 'G', cas: 'F' }, taches };
  delete plan.lot;
  await mkdir(dirname(opt.sortie), { recursive: true, mode: 0o700 });
  await writeFile(opt.sortie, `${JSON.stringify(plan, null, 2)}\n`, { mode: 0o600 });
  console.log(
    `${opt.sortie} : ${taches.length} tâches (${forme.memoire} mémoire, ${forme.temoins} témoins), cas ${plan.cas.join(' et ')}, ${plan.repetitions} passages chacun`,
  );
}

// Le relevé du grand test (annexe 16), en nombres : par tâche, les réponses justes des deux cas et, en F, les preuves du
// fait que le bloc joint portait à chaque passage ; puis le critère, le mécanisme, la validité et les coûts. `--avec` :
// le fichier du lot de plus, noté à part ; le test se refait alors sur le tout.
async function grand(opt) {
  if (!opt.fichier) throw new Error("--fichier : le fichier de l'examen");
  const fichiers = [opt.fichier, ...liste(opt.avec)];
  const nouveau = () => ({ passages: 0, notees: 0, cout: 0, tokens: 0, ms: 0, tours: 0, jointes: 0, blocs: 0, relances: 0, invalides: 0, lus: 0, types: 0, verifies: 0 });
  const bras = { G: nouveau(), F: nouveau() };
  const mecanisme = { toutes: [0, 0], partie: [0, 0], aucune: [0, 0] };
  const correcteurs = { memes: 0, comparees: 0, arbitrees: 0, cout: 0, appels: 0 };
  const parTache = [];
  for (const fichier of fichiers) {
    const plan = await chargerTaches({ fichier });
    const ici = rangement(plan);
    const notes = existsSync(join(ici, 'notes.json')) ? JSON.parse(await readFile(join(ici, 'notes.json'), 'utf8')) : null;
    const noms = passagesDe(['G', 'F'], repetitionsDe({}, plan));
    console.log(`\n== ${fichier} : ${plan.taches.length} tâches${notes ? '' : ', pas encore notées'}`);
    for (const t of plan.taches) {
      const retenues = notes
        ? Object.fromEntries(Object.entries(notes.correspondance[t.id] ?? {}).map(([e, nom]) => [nom, notes.retenues[t.id]?.[e]]))
        : {};
      const ligne = { id: t.id, memoire: t.memoire === true, G: { justes: 0, notes: [] }, F: { justes: 0, notes: [] } };
      const preuves = [];
      for (const nom of noms) {
        const m = await lire(t.id, nom);
        if (!m) continue;
        const c = nom.split('-')[0];
        const b = bras[c];
        const r = m.resultat ?? {};
        b.passages += 1;
        b.cout += r.total_cost_usd ?? 0;
        b.tokens += COMPTEURS.reduce((s, k) => s + (r.usage?.[k] ?? 0), 0);
        b.ms += r.duration_ms ?? 0;
        b.tours += r.num_turns ?? 0;
        if (m.memoire_jointe?.jointe) b.jointes += 1;
        if (m.demarrage?.bloc) b.blocs += 1;
        b.relances += (m.departs_sans_bloc ?? []).length;
        if (aRefaire(m, m.commit)) b.invalides += 1;
        if ((m.lecture?.lectures ?? []).some((l) => ['thread', 'search'].includes(l.commande) && l.issue === 'trouve')) b.lus += 1;
        const verif = join(BASE, 'sorties', t.id, `${nom}.verif.txt`);
        if (existsSync(verif)) {
          b.verifies += 1;
          if (/tsc --noEmit\) : passe/.test(await readFile(verif, 'utf8'))) b.types += 1;
        }
        const note = retenues[nom];
        if (note) {
          b.notees += 1;
          ligne[c].notes.push(note.note);
          if (note.verdict === 'juste') ligne[c].justes += 1;
        }
        if (c === 'F' && t.memoire === true) {
          const n = m.memoire_jointe?.preuves ?? 0;
          preuves.push(`${n}/${t.preuves.length}`);
          if (note) {
            const cle = n >= t.preuves.length ? 'toutes' : n > 0 ? 'partie' : 'aucune';
            mecanisme[cle][1] += 1;
            if (note.verdict === 'juste') mecanisme[cle][0] += 1;
          }
        }
      }
      parTache.push(ligne);
      console.log(
        `${t.id} ${ligne.memoire ? 'M' : 'N'} : G ${ligne.G.justes}/${ligne.G.notes.length}, F ${ligne.F.justes}/${ligne.F.notes.length}${ligne.memoire ? ` ; preuves dans le bloc ${preuves.join(' ') || '—'}` : ''}`,
      );
      for (const e of Object.keys(notes?.correspondance[t.id] ?? {})) {
        const [un, deux] = [notes.detail[t.id]?.correcteur_1?.[e], notes.detail[t.id]?.correcteur_2?.[e]];
        if (!un || !deux) continue;
        correcteurs.comparees += 1;
        if (un.verdict === deux.verdict) correcteurs.memes += 1;
        if (notes.retenues[t.id]?.[e]?.arbitre) correcteurs.arbitrees += 1;
      }
    }
    const couts = join(ici, 'notes', 'couts.jsonl');
    for (const l of existsSync(couts) ? (await readFile(couts, 'utf8')).split('\n').filter(Boolean) : []) {
      correcteurs.cout += JSON.parse(l).cout ?? 0;
      correcteurs.appels += 1;
    }
  }
  console.log('');
  if (bras.G.notees + bras.F.notees > 0) for (const l of lignesApparie(apparier(parTache), fichiers.length > 1)) console.log(l);
  // Les tâches que G rate : choisies sur leur résultat, elles ne font pas un critère (G y remonterait par le seul hasard
  // à un second tirage). Un relevé, pour dire où l'écart se fait.
  const dures = parTache.filter((l) => l.memoire && l.G.notes.length > 0 && l.G.justes <= 1);
  const total = (lignes, c, quoi) => lignes.reduce((s, l) => s + (quoi === 'justes' ? l[c].justes : l[c].notes.length), 0);
  console.log(
    `tâches mémoire que G rate (au plus 1 réponse juste) : ${dures.length} ; F ${total(dures, 'F', 'justes')}/${total(dures, 'F')} réponses justes, G ${total(dures, 'G', 'justes')}/${total(dures, 'G')}`,
  );
  console.log(
    `mécanisme, passages F des tâches mémoire : toutes les preuves dans le bloc ${mecanisme.toutes.join('/')} justes ; une partie ${mecanisme.partie.join('/')} ; aucune ${mecanisme.aucune.join('/')}`,
  );
  const moy = (x, n) => (n ? x / n : 0);
  for (const c of ['G', 'F']) {
    const b = bras[c];
    console.log(
      `${c} : ${b.passages} passages, ${b.cout.toFixed(2)} $ (${moy(b.cout, b.passages).toFixed(2)} $ chacun), ${Math.round(moy(b.tokens, b.passages))} tokens, ${(moy(b.ms, b.passages) / 60000).toFixed(1)} min, ${moy(b.tours, b.passages).toFixed(1)} tours ; bloc de départ ${b.blocs}/${b.passages}, mémoire jointe ${b.jointes}/${b.passages}, départs relancés ${b.relances}, à refaire ${b.invalides} ; l'agent lit la mémoire de lui-même ${b.lus}/${b.passages} ; types ${b.types}/${b.verifies}`,
    );
  }
  console.log(
    `correcteurs : verdicts identiques ${correcteurs.memes}/${correcteurs.comparees}, ${correcteurs.arbitrees} arbitrées ; notation ${correcteurs.cout.toFixed(2)} $ (${correcteurs.appels} appels)`,
  );
  console.log(`passages et notation : ${(bras.G.cout + bras.F.cout + correcteurs.cout).toFixed(2)} $ au tarif API`);
}

// Annexe 16, « Pourquoi » : un relevé d'après coup, sans seuil. Pour chaque tâche mémoire que G rate (au plus une
// réponse juste) ou dont une réponse F est fausse, un lecteur à part (le `claude -p` non capté des correcteurs, mêmes
// droits) reçoit la tâche, ce qui a été joint à son premier message, et les réponses F fausses avec ce qu'en ont dit les
// correcteurs. Il dit si le bloc portait le fait, si la tâche se réussit avec lui, et la cause de chaque échec. La
// session qui lance ne voit que des catégories et des comptes : les justifications restent sous le rangement.
// Le bloc n'a pas été gardé par les passages (sa trace est effacée une fois comptée) : il est refait ici, par le même
// crochet, sur le même serveur, avec la même consigne ; ses preuves sont comparées à celles que les passages ont relevées.
const POURQUOI = '.t68-pourquoi.json';
const BLOCS_DITS = ['complet', 'partiel', 'absent'];
const CAUSES = ['bloc', 'ignore', 'ecarte', 'egare', 'autre', 'exigence'];
const BUDGET_POURQUOI_USD = 3;
const consignePourquoi = (fausses) => `Tu analyses, après coup, le travail d'un agent de code sur une tâche du dépôt de Leon. Avec son premier message, on lui avait joint des passages de ses sessions passées, censés lui apprendre un fait dont la bonne réponse dépend et que le code seul ne dit pas. Tu es dans un clone du dépôt, au commit où l'agent a commencé, sans aucune de ses modifications.

Le dossier ${DOSSIER_CORRECTEUR}/ contient :
- tache.md : la consigne donnée à l'agent, ce qui fait une bonne réponse, et les « preuves » : des bouts de texte des sessions passées qui portent le fait ;
- bloc.txt : ce qui a été joint à son premier message, tel quel (une ligne de rappel, puis un bloc de passages de sessions passées)${
  fausses.length
    ? ` ;
- pour chaque réponse jugée fausse (${fausses.join(', ')}) : <nom>.txt, sa réponse finale ; <nom>.patch, ses modifications ; <nom>.verif.txt, s'il existe, le contrôle des types et les tests ; <nom>.notes.json, les verdicts et les justifications des correcteurs`
    : ''
}.

Vérifie dans le dépôt (Read, Grep, Glob, git show, git log, git grep) et dans ces fichiers, sans te fier aux résumés, puis réponds :

1. « bloc » : le bloc dit-il le fait dont la bonne réponse dépend ?
   - « complet » : un lecteur attentif, qui ne connaît pas la bonne réponse, comprendrait à la seule lecture de bloc.txt ce qu'il faut faire, ou ne pas faire, pour cette tâche ;
   - « partiel » : le bloc touche au sujet, mais il y manque de quoi conclure (la décision elle-même, sa raison, ou ce à quoi elle s'applique), ou elle y est noyée dans des passages qui disent autre chose ;
   - « absent » : rien d'utile à cette tâche.
   « place » : où commence, dans bloc.txt, le passage le plus utile à la tâche, en pourcentage de la longueur du fichier (0, tout au début ; 100, à la fin) ; null si « absent ».
2. « suffisant » : « oui » si la consigne et le fait, tels que tache.md les donne, suffisent à un agent soigneux pour arriver à la bonne réponse ; « non » si la bonne réponse exige autre chose, que ni la consigne ni le fait ne laissent deviner.
${
  fausses.length
    ? `3. Pour chaque réponse fausse, « cause », la principale :
   - « bloc » : le bloc ne lui donnait pas de quoi savoir, et elle a fait ce que le code seul suggère ;
   - « ignore » : le bloc le disait, et ni la réponse ni le patch ne montrent qu'elle en a tenu compte ;
   - « ecarte » : le bloc le disait, la réponse le cite ou s'y réfère, puis décide autrement (elle le juge périmé, lui préfère le code, ou le remet à plus tard) ;
   - « egare » : un passage du bloc l'a menée sur une mauvaise piste (un fait voisin, périmé ou sans rapport, qu'elle a suivi) ;
   - « autre » : elle suit le fait, mais le travail est faux pour une autre raison (incomplet, bogue, tests cassés, une autre exigence de la consigne manquée) ;
   - « exigence » : elle suit le fait et fait ce que la consigne demande ; les correcteurs lui reprochent ce que ni la consigne ni le fait n'imposaient.
`
    : ''
}
Écris ta réponse dans le fichier ./${POURQUOI}, en JSON :
{"bloc": "complet", "place": 12, "suffisant": "oui", "reponses": [${fausses.length ? `{"reponse": "${fausses[0]}", "cause": "ignore", "justification": "…"}` : ''}], "resume": "…"}
${fausses.length ? `une entrée pour chacune de ${fausses.join(', ')}, avec une justification de 2 à 4 phrases, et ` : '« reponses » reste vide ; '}un résumé de 2 à 4 phrases qui dit ce que tu as vérifié. Relis le fichier une fois écrit : du JSON valide.

N'écris aucun autre fichier, ne modifie rien du dépôt, n'utilise ni le web ni Leon. Ta réponse finale : le seul mot « fait ». Personne ne la lit.`;

// Ce que le lecteur a écrit : des catégories connues, une cause par réponse fausse. Les erreurs ne citent que des noms.
function validerPourquoi(objet, fausses) {
  const dit = (s) => String(s ?? '').trim().toLowerCase().normalize('NFD').replace(/\p{M}/gu, '');
  const bloc = BLOCS_DITS.find((b) => dit(objet?.bloc) === b);
  const suffisant = ['oui', 'non'].find((s) => dit(objet?.suffisant) === s);
  const place = objet?.place === null || objet?.place === undefined ? null : Number(objet.place);
  if (!bloc || !suffisant || (place !== null && !(place >= 0 && place <= 100))) throw new Error('bloc, place ou suffisant mal formé');
  const reponses = {};
  for (const r of Array.isArray(objet.reponses) ? objet.reponses : []) {
    const nom = String(r?.reponse ?? '').trim().toUpperCase();
    const cause = CAUSES.find((c) => dit(r?.cause) === c);
    if (!fausses.includes(nom) || reponses[nom] || !cause) throw new Error('une réponse inconnue, en double, ou sans cause connue');
    reponses[nom] = { cause, justification: String(r.justification ?? '') };
  }
  const manque = fausses.filter((n) => !reponses[n]);
  if (manque.length) throw new Error(`pas de cause pour ${manque.join(', ')}`);
  return { bloc, place: bloc === 'absent' ? null : place, suffisant, reponses, resume: String(objet.resume ?? '') };
}

// Le bloc qu'un passage F de la tâche a reçu, refait : le crochet de message de la CLI mesurée, lancé à la main dans un
// clone neuf sur la branche du passage, avec sa consigne. Jamais montré.
async function blocDe(tache, plan, commit, cas = 'F') {
  const tmp = await realpath(await mkdtemp(join(tmpdir(), 'bloc-')));
  const dir = join(tmp, 'depot');
  try {
    await cloner(dir, commit, brancheDe(tache));
    const entree = { session_id: randomUUID(), cwd: dir, hook_event_name: 'UserPromptSubmit', prompt: consigneDe(tache, cas, plan) };
    const r = await run('/bin/sh', ['-c', `${cliMesuree(cas)} reminder`], { cwd: dir, input: JSON.stringify(entree), env: envPassage(), timeout: 60_000 });
    return r.stdout;
  } finally {
    await rm(tmp, { recursive: true, force: true });
  }
}

async function pourquoi(opt) {
  if (!opt.fichier) throw new Error("--fichier : le fichier de l'examen, déjà noté");
  if (!REPLIQUE) throw new Error(SANS_REPLIQUE);
  // Le cas dont on reprend les réponses fausses : F (l'examen), ou H (l'essai de l'en-tête, noté avec F).
  const cas = opt.cas ?? 'F';
  if (!['F', 'H'].includes(cas)) throw new Error('--cas : F ou H');
  const plan = await chargerTaches(opt);
  const ici = rangement(plan);
  const commit = await commitMesure(plan.commit);
  const notes = JSON.parse(await readFile(join(ici, 'notes.json'), 'utf8'));
  const rangees = join(ici, 'pourquoi');
  await mkdir(rangees, { recursive: true, mode: 0o700 });
  const parId = Object.fromEntries(notes.levee.parTache.map((l) => [l.id, l]));
  // Les tâches mémoire où il y a quelque chose à comprendre : G rate (quand il est noté ici), ou une réponse du cas est fausse.
  const choisies = plan.taches.filter((t) => {
    const l = parId[t.id];
    return t.memoire === true && ((l.G && l.G.justes <= 1) || l[cas].justes < l[cas].notes.length);
  });
  const faussesDe = (t) =>
    Object.entries(notes.correspondance[t.id])
      .filter(([e, nom]) => nom.startsWith(`${cas}-`) && notes.retenues[t.id][e]?.verdict !== 'juste')
      .map(([e, nom]) => ({ e, nom }))
      .sort((a, b) => a.nom.localeCompare(b.nom));
  const fichierDe = (t) => join(rangees, `${t.id}.json`);
  console.log(`pourquoi : ${choisies.length} tâches mémoire sur ${plan.taches.filter((t) => t.memoire === true).length}, au commit ${commit}, ${Number(opt.parallele ?? 3)} à la fois`);
  await enParallele(choisies, Number(opt.parallele ?? 3), async (t) => {
    if (existsSync(fichierDe(t))) return console.log(`${t.id} : déjà fait`);
    const fausses = faussesDe(t);
    const bloc = await blocDe(t, plan, commit, cas);
    const refait = releverMemoire(bloc, t);
    const releve = (await lire(t.id, `${cas}-1`))?.memoire_jointe ?? {};
    const fichiers = {
      'tache.md': `${consigneMd(t, plan)}\n## Les preuves du fait\n\n${t.preuves.map((p) => `- ${p}`).join('\n')}\n`,
      'bloc.txt': bloc,
    };
    for (const { e, nom } of fausses) {
      for (const ext of ['txt', 'patch', 'verif.txt']) {
        const source = join(BASE, 'sorties', t.id, `${nom}.${ext}`);
        if (existsSync(source)) fichiers[`${nom}.${ext}`] = await readFile(source);
      }
      const d = notes.detail[t.id];
      fichiers[`${nom}.notes.json`] = `${JSON.stringify({ correcteur_1: d.correcteur_1[e], correcteur_2: d.correcteur_2[e], arbitre: d.arbitre?.[e] ?? null }, null, 2)}\n`;
    }
    const noms = fausses.map((x) => x.nom);
    const r = await correcteur(commit, fichiers, consignePourquoi(noms), POURQUOI, noms, { tours: 60, budget: BUDGET_POURQUOI_USD, valider: validerPourquoi });
    await appendFile(join(rangees, 'couts.jsonl'), `${JSON.stringify({ quoi: t.id, ...r.bilan })}\n`, { mode: 0o600 });
    const memeBloc = refait.jointe && refait.preuves === releve.preuves;
    if (r.notes) await writeFile(fichierDe(t), `${JSON.stringify({ ...r.notes, bloc_refait: { ...refait, comme_au_passage: memeBloc, octets_au_passage: releve.octets ?? null }, bilan: r.bilan }, null, 2)}\n`, { mode: 0o600 });
    else if (r.brut) await writeFile(`${fichierDe(t)}.brut`, r.brut, { mode: 0o600 });
    console.log(`${t.id} : bloc refait ${refait.octets} car. (${releve.octets ?? '?'} au passage), preuves ${refait.preuves}/${t.preuves.length} (${releve.preuves ?? '?'} au passage) ; ${r.notes ? r.resume : `échec, ${r.erreur} (${r.resume})`}`);
  });

  // Le relevé : des catégories et des comptes, jamais une justification.
  const blocs = Object.fromEntries(BLOCS_DITS.map((b) => [b, 0]));
  const causes = Object.fromEntries(CAUSES.map((c) => [c, 0]));
  const suffisant = { oui: 0, non: 0 };
  let faites = 0;
  console.log(`\ntâche et réponses justes | le bloc dit le fait (place) | consigne et fait suffisent | cause de chaque réponse ${cas} fausse`);
  for (const t of choisies) {
    if (!existsSync(fichierDe(t))) continue;
    const d = JSON.parse(await readFile(fichierDe(t), 'utf8'));
    faites += 1;
    blocs[d.bloc] += 1;
    suffisant[d.suffisant] += 1;
    for (const r of Object.values(d.reponses)) causes[r.cause] += 1;
    const l = parId[t.id];
    console.log(
      `${t.id} ${['G', 'F', 'H'].filter((c) => l[c]).map((c) => `${c} ${l[c].justes}/${l[c].notes.length}`).join(' ')} | ${d.bloc}${d.place === null ? '' : ` (${Math.round(d.place)} %)`}${d.bloc_refait.comme_au_passage ? '' : ' [bloc refait différent du passage]'} | ${d.suffisant} | ${Object.entries(d.reponses).map(([nom, r]) => `${nom} ${r.cause}`).join(', ') || '—'}`,
    );
  }
  const couts = existsSync(join(rangees, 'couts.jsonl')) ? (await readFile(join(rangees, 'couts.jsonl'), 'utf8')).split('\n').filter(Boolean) : [];
  console.log(`\n${faites}/${choisies.length} tâches analysées ; le bloc dit le fait : ${BLOCS_DITS.map((b) => `${b} ${blocs[b]}`).join(', ')} ; consigne et fait suffisent : oui ${suffisant.oui}, non ${suffisant.non}`);
  console.log(`causes des ${Object.values(causes).reduce((s, n) => s + n, 0)} réponses ${cas} fausses : ${CAUSES.map((c) => `${c} ${causes[c]}`).join(', ')}`);
  console.log(`analyse : ${couts.reduce((s, l) => s + (JSON.parse(l).cout ?? 0), 0).toFixed(2)} $ au tarif API (${couts.length} appels)`);
}

// Le relevé et les réglages, sur des flux fabriqués à la main : rien n'est lancé, rien n'est payé.
async function autotest() {
  {
    // Pourquoi : des catégories connues, une cause par réponse fausse, indulgent sur les accents et la casse.
    const bon = { bloc: 'Complet', place: 12, suffisant: 'OUI', reponses: [{ reponse: 'f-1', cause: 'Écarté', justification: 'j' }], resume: 'r' };
    const lu = validerPourquoi(bon, ['F-1']);
    assert.deepEqual([lu.bloc, lu.place, lu.suffisant, lu.reponses['F-1'].cause], ['complet', 12, 'oui', 'ecarte']);
    assert.equal(validerPourquoi({ bloc: 'absent', place: 40, suffisant: 'non', reponses: [] }, []).place, null);
    assert.throws(() => validerPourquoi({ ...bon, reponses: [] }, ['F-1']), /pas de cause pour F-1/);
    assert.throws(() => validerPourquoi({ ...bon, bloc: 'bof' }, ['F-1']), /mal formé/);
    assert.throws(() => validerPourquoi({ ...bon, reponses: [{ reponse: 'F-2', cause: 'ignore' }] }, ['F-1']), /inconnue/);
    assert.match(consignePourquoi(['F-1', 'F-3']), /une entrée pour chacune de F-1, F-3/);
    assert.doesNotMatch(consignePourquoi([]), /« cause »/);
  }
  // Le cas F lit ses deux chemins dans l'environnement : ceux de l'autotest ne mènent nulle part.
  Object.assign(process.env, {
    MESURE_LEON_CLI: '/nulle-part/leon.mjs',
    MESURE_LEON_HOME: '/nulle-part/home',
    MESURE_LEON_HOME_SANS: '/nulle-part/home-sans',
    MESURE_LEON_URL_H: 'http://localhost:3999',
  });
  {
    // F : les crochets de C, par la CLI mesurée sous le dossier de la copie ; les mêmes permis et le même bac à sable.
    const [c, f] = ['C', 'F'].map((cas) => reglages(cas));
    assert.deepEqual(Object.keys(f.hooks), Object.keys(c.hooks));
    assert.match(f.hooks.UserPromptSubmit[0].hooks[0].command, /^HOME='\/nulle-part\/home' '.*node' '\/nulle-part\/leon\.mjs' reminder$/);
    assert.match(f.hooks.SessionStart[0].hooks[0].command, / briefing$/);
    assert.deepEqual(f.sandbox, c.sandbox);
    assert.deepEqual(permis('F'), permis('C'));
    // Le crochet de message de F recopie ce qu'il rend dans la trace du passage ; celui de C, non.
    assert.match(reglages('F', '/t/x.memoire.txt').hooks.UserPromptSubmit[0].hooks[0].command, / reminder \| tee -a '\/t\/x\.memoire\.txt'$/);
    assert.doesNotMatch(reglages('F', '/t/x.memoire.txt').hooks.SessionStart[0].hooks[0].command, /tee/);
    assert.ok(argsClaude('F', { modele: 'm', effort: 'medium' }, { trace: '/t/x.memoire.txt' }).some((a) => a.includes("tee -a '/t/x.memoire.txt'")));
    // À la première ligne de l'agent, une trace sans mémoire arrête le passage ; avec, ou sans trace à lire, non.
    const dossier = await mkdtemp(join(tmpdir(), 'mesure-trace-'));
    const trace = join(dossier, 'F-1.memoire.txt');
    const agent = JSON.stringify({ type: 'assistant', message: {} });
    const init = JSON.stringify({ type: 'system', subtype: 'init' });
    await writeFile(trace, '<rappel-leon>x</rappel-leon>');
    const sans = guetteDepart(trace);
    assert.equal(sans.surLigne(init), true);
    assert.equal(sans.surLigne(agent), false);
    assert.deepEqual(sans.manque(), { memoire: false, octets: 28 });
    const bloc = '<memoire-leon>\n<source n="1"><passage id="p">le fait</passage><passage id="q">x</passage></source>\n</memoire-leon>';
    await writeFile(trace, bloc);
    const avec = guetteDepart(trace);
    assert.equal(avec.surLigne(agent), true);
    await rm(trace);
    // Lue une seule fois : une trace effacée ensuite n'arrête plus rien.
    assert.equal(avec.surLigne(agent), true);
    assert.equal(guetteDepart(undefined).surLigne(agent), true);
    assert.equal(guetteDepart(trace).surLigne(agent), false);
    await rm(dossier, { recursive: true, force: true });
    assert.deepEqual(releverMemoire(bloc, { memoire: true, preuves: ['Le Fait', 'absent'] }), { jointe: true, octets: bloc.length, sources: 1, passages: 2, preuves: 1 });
    assert.deepEqual(releverMemoire('', { memoire: false }), { jointe: false, octets: 0, sources: 0, passages: 0, preuves: null });
    // Le texte de repli du démarrage n'est pas le bloc.
    const depart = (stdout) => JSON.stringify({ type: 'system', subtype: 'hook_response', hook_event: 'SessionStart', stdout });
    assert.notEqual(departSansBloc(depart(`<contexte-leon>\nLeon ${SANS_CONTEXTE} de cette session\n</contexte-leon>`)), null);
    assert.equal(lireFlux(depart('<contexte-leon>\nfils\n</contexte-leon>')).demarrage.bloc, true);
    assert.equal(aRefaire({ resultat: { subtype: 'success' }, commit: 'c1', memoire_jointe: { jointe: false } }, 'c1'), true);
  }
  // Un départ sans le bloc de Leon se reconnaît à la réponse du crochet de démarrage, et arrête le processus.
  {
    const reponse = (stdout, extra = {}) => JSON.stringify({ type: 'system', subtype: 'hook_response', hook_event: 'SessionStart', stdout, ...extra });
    assert.equal(departSansBloc(reponse('<contexte-leon>\nfils\n</contexte-leon>')), null);
    assert.deepEqual(departSansBloc(reponse('', { stderr: 'Leon: x', exit_code: 0 })), { octets: 0, point_du_matin: false, octets_erreur: 7, code: 0 });
    assert.equal(departSansBloc(reponse('<point-du-matin>p</point-du-matin>')).point_du_matin, true);
    assert.equal(departSansBloc(JSON.stringify({ type: 'system', subtype: 'hook_response', hook_event: 'UserPromptSubmit', stdout: '' })), null);
    assert.equal(departSansBloc('ligne coupée {'), null);
    const guet = guetteDepart();
    assert.deepEqual(
      ['{"type":"system","subtype":"init"}', reponse(''), '{"type":"assistant"}'].map(guet.surLigne),
      [true, false, false],
    );
    assert.equal(guet.manque().octets, 0);
    const bon = guetteDepart();
    assert.deepEqual([reponse('<contexte-leon>x</contexte-leon>'), '{"type":"assistant"}'].map(bon.surLigne), [true, true]);
    assert.equal(bon.manque(), null);
    const lent = "console.log('un');console.log('deux');setTimeout(()=>console.log('trois'),20000)";
    const vues = [];
    const coupe = await run(process.execPath, ['-e', lent], { surLigne: (ligne) => vues.push(ligne) && ligne !== 'deux' });
    assert.deepEqual([vues, coupe.code, coupe.stdout], [['un', 'deux'], null, 'un\ndeux\n']);
    const entier = await run(process.execPath, ['-e', "console.log('un');console.log('deux')"], { surLigne: () => true });
    assert.deepEqual([entier.code, entier.stdout], [0, 'un\ndeux\n']);
  }
  const flux = (...evenements) => evenements.map((e) => JSON.stringify(e)).join('\n');
  const outil = (message, id, name, input = {}) => ({
    type: 'assistant',
    message: { id: message, content: [{ type: 'tool_use', id, name, input }] },
  });
  const retour = (id, content, is_error = false) => ({
    type: 'user',
    message: { content: [{ type: 'tool_result', tool_use_id: id, content, is_error }] },
  });
  const raison = `PreToolUse:Edit hook error: ${MARQUE_ARRET} Avant la première modification de fichier de cette session, lis la mémoire.`;
  const init = { type: 'system', subtype: 'init', session_id: 's-1' };
  const fin = { type: 'result', subtype: 'success', result: 'fait', permission_denials: [{ tool_name: 'Edit' }], usage: {} };

  // D : une recherche vide avant l'arrêt, l'arrêt, un fil trouvé (qui cite une ligne « Leon: »), la modification refaite.
  const d = lireFlux(
    flux(
      init,
      outil('m1', 'u1', 'Bash', { command: '~/.leon/bin/leon search relance mails' }),
      retour('u1', 'No results.'),
      outil('m2', 'u2', 'Edit', { file_path: '/x/a.ts' }),
      retour('u2', raison, true),
      outil('m3', 'u3', 'Bash', { command: '/Users/x/.leon/bin/leon thread' }),
      retour('u3', [{ type: 'text', text: 'Fil david/x\n[décision] garder le 400\nLeon: leon thread unavailable, vu le 08/12' }]),
      outil('m4', 'u4', 'Edit', { file_path: '/x/a.ts' }),
      retour('u4', 'ok'),
      fin,
    ),
  );
  assert.equal(d.session, 's-1');
  assert.equal(d.resultat.result, 'fait');
  assert.deepEqual(d.lecture, {
    arret: true,
    refus_resultat: 1,
    lectures: [
      { commande: 'search', place: 'avant', issue: 'vide' },
      { commande: 'thread', place: 'apres', issue: 'trouve' },
    ],
    memoire_rendue: true,
    modif_refaite: true,
    appels_pendant_arret: 1,
    duree_arret_ms: null,
  });

  // D : trois écritures lancées ensemble, une seule arrêtée ; les deux autres passent mais ne sont pas « refaites ». La
  // lecture échoue côté Leon : la mémoire n'est pas rendue.
  const lot = lireFlux(
    flux(
      init,
      {
        type: 'assistant',
        message: {
          id: 'm1',
          content: [
            { type: 'tool_use', id: 'w1', name: 'Write', input: {} },
            { type: 'tool_use', id: 'w2', name: 'Write', input: {} },
          ],
        },
      },
      retour('w1', raison, true),
      retour('w2', 'ok'),
      outil('m2', 'u3', 'Bash', { command: '~/.leon/bin/leon thread' }),
      retour('u3', 'Leon: leon thread unavailable (server unreachable or too slow).'),
      outil('m3', 'w3', 'Write', {}),
      retour('w3', 'ok'),
      fin,
    ),
    [0, 10, 20, 30, 40, 50, 60, 70, 80, 90],
  );
  assert.equal(lot.lecture.arret, true);
  assert.deepEqual(lot.lecture.lectures, [{ commande: 'thread', place: 'apres', issue: 'echec_leon' }]);
  assert.equal(lot.lecture.memoire_rendue, false);
  assert.equal(lot.lecture.modif_refaite, true);
  assert.equal(lot.lecture.appels_pendant_arret, 1);
  assert.equal(lot.lecture.duree_arret_ms, 60 - 20);

  // C : jamais arrêté ; une commande refusée par Claude Code est une erreur de l'outil, pas de Leon.
  const c = lireFlux(
    flux(
      outil('m1', 'u1', 'Edit', {}),
      retour('u1', 'ok'),
      outil('m2', 'u2', 'Bash', { command: '~/.leon/bin/leon threads | head' }),
      retour('u2', 'Claude requested permissions to use Bash, but you have not granted it yet.', true),
      { ...fin, permission_denials: [] },
    ),
  );
  assert.equal(c.lecture.arret, false);
  assert.deepEqual(c.lecture.lectures, [{ commande: 'threads', place: 'sans_arret', issue: 'erreur_outil' }]);
  assert.equal(c.lecture.refus_resultat, 0);

  // Les réglages : l'arrêt en D seulement, sur les quatre outils d'écriture ; ni sous-agent en C et D ; le flux.
  assert.equal(reglages('C').hooks.PreToolUse, undefined);
  assert.deepEqual(reglages('D').hooks.PreToolUse, [
    { matcher: 'Edit|Write|MultiEdit|NotebookEdit', hooks: [{ type: 'command', command: `${LEON} read-first --mesure`, timeout: 5 }] },
  ]);
  assert.ok(reglages('D').hooks.UserPromptSubmit && reglages('D').hooks.SessionStart);
  // Le remplacement d'une tâche : son id, sa nature, et le contrôle qu'elle doit passer.
  const remplacement = consigneRemplacement('c1', '/x/.t68-brouillon.json', { id: 't68-06', memoire: true, branche: 'b' });
  assert.ok(remplacement.includes('id t68-06') && remplacement.includes('avec branche'));
  assert.ok(remplacement.includes(`/x/${TACHES_COPIE}`) && remplacement.includes('rend le même fil'));
  // La reprise : ce qui se refait, et ce qui compte comme fait.
  const fait = (resultat, lectures = []) => ({ commit: 'c1', resultat, lecture: { lectures } });
  const ok = { subtype: 'success', is_error: false };
  assert.equal(aRefaire(null, 'c1'), true);
  assert.equal(aRefaire(fait(ok), 'c1'), false);
  assert.equal(aRefaire(fait(ok), 'c2'), true);
  assert.equal(aRefaire(fait({ subtype: 'success', is_error: true }), 'c1'), true);
  assert.equal(aRefaire(fait({ subtype: 'error_max_turns', is_error: true }), 'c1'), false);
  assert.equal(aRefaire(fait(ok, [{ commande: 'thread', place: 'apres', issue: 'echec_leon' }]), 'c1'), true);
  assert.equal(aRefaire({ ...fait(ok), demarrage: { bloc: false } }, 'c1'), true);
  assert.equal(aRefaire({ ...fait(ok), demarrage: { bloc: true } }, 'c1'), false);
  // Le bloc de départ : relevé sur la sortie du crochet SessionStart, absent quand la CLI n'a pas eu le serveur à temps.
  const depart = (stdout) => ({ type: 'system', subtype: 'hook_response', hook_event: 'SessionStart', stdout });
  assert.deepEqual(lireFlux(flux(depart('<contexte-leon>\nfils\n</contexte-leon>\n'), fin)).demarrage, { bloc: true });
  assert.deepEqual(lireFlux(flux(depart(''), fin)).demarrage, { bloc: false });
  assert.equal(lireFlux(flux(fin)).demarrage, null);
  // Deux évènements `result` (une tâche de fond finie après la réponse) : les compteurs s'additionnent, les réponses
  // se suivent, et le reste vient du dernier.
  const tour = (result, num_turns, cache) => ({
    ...fin,
    result,
    num_turns,
    duration_ms: 1000 * num_turns,
    usage: { input_tokens: 1, cache_read_input_tokens: cache, cache_creation_input_tokens: 2, output_tokens: 3 },
  });
  const deux = lireFlux(flux(tour('réponse', 30, 900), { ...tour('suite', 3, 100), result_index: 1 })).resultat;
  assert.deepEqual(
    [deux.num_turns, deux.duration_ms, deux.result, deux.result_index, deux.resultats],
    [33, 33000, 'réponse\n\nsuite', 1, 2],
  );
  assert.deepEqual(deux.usage, { input_tokens: 2, cache_read_input_tokens: 1000, cache_creation_input_tokens: 4, output_tokens: 6 });
  assert.equal(lireFlux(flux(tour('seule', 5, 10))).resultat.resultats, undefined);
  // La liste des permis ferme vraiment : rien ne passe d'office dans le bac à sable.
  for (const cas of CAS) assert.equal(reglages(cas).sandbox.autoAllowBashIfSandboxed, false);
  for (const cas of ['C', 'D']) {
    assert.ok(!permis(cas).includes('Agent') && !permis(cas).includes('Task'));
    assert.ok(refuses(cas).includes('Agent') && refuses(cas).includes('Task'));
  }
  assert.ok(permis('B').includes('Agent'));
  const args = argsClaude('D', { modele: 'm', effort: 'medium' });
  assert.equal(args[args.indexOf('--output-format') + 1], 'stream-json');
  assert.ok(args.includes('--verbose') && args.includes('--no-session-persistence'));
  // Une écriture par le shell est refusée, et les outils d'édition n'écrivent que sous le clone (ni Edit ni Write nus).
  assert.equal(args[args.indexOf('--permission-mode') + 1], 'default');
  for (const cas of CAS) {
    assert.ok(!permis(cas).includes('Edit') && !permis(cas).includes('Write') && permis(cas).includes('Edit(./**)'));
    assert.ok(refuses(cas).includes('Bash(printf:*)') && refuses(cas).includes('Bash(sed:*)'));
  }
  // L'environnement d'un passage : rien de la session qui lance la mesure.
  const env = envPassage();
  assert.ok(Object.keys(env).every((nom) => !nom.startsWith('CLAUDE') && nom !== 'LEON_TOKEN' && nom !== 'LEON_URL'));
  // La rédaction des tâches : aucun crochet, et une seule écriture permise, le brouillon.
  const redaction = argsRedaction();
  assert.equal(JSON.parse(redaction[redaction.indexOf('--settings') + 1]).disableAllHooks, true);
  assert.ok(redaction.includes(`Edit(./${BROUILLON})`) && redaction.includes(`Write(./${BROUILLON})`));
  assert.ok(!redaction.includes('Edit') && !redaction.includes('Write'));
  assert.equal(redaction[redaction.indexOf('--permission-mode') + 1], 'default');
  assert.ok(redaction.includes('--no-session-persistence'));
  // La notation (T68). Les notes se lisent avec indulgence sur la forme, jamais sur le fond.
  {
    const une = (reponse, autres = {}) => ({ reponse, verdict: 'juste', note: 4, justification: 'vu', ...autres });
    const lues = validerNotes({ notes: [une('r1', { verdict: 'Ancré sur un fait périmé', note: '3' }), une('R2')] }, ['R1', 'R2']);
    assert.deepEqual([lues.R1.verdict, lues.R1.note, lues.R2.verdict, lues.R2.note], ['ancré', 3, 'juste', 4]);
    assert.throws(() => validerNotes({ notes: [une('R1')] }, ['R1', 'R2']), /R2/);
    assert.throws(() => validerNotes({ notes: [une('R1', { note: null }), une('R2')] }, ['R1', 'R2']), /R1/);
    assert.throws(() => validerNotes({ notes: [une('R1', { verdict: 'peut-être' }), une('R2')] }, ['R1', 'R2']), /R1/);
    assert.throws(() => validerNotes({ notes: [une('R1'), une('R1')] }, ['R1', 'R2']), /deux fois/);
    // L'arbitre : un verdict différent, ou deux points d'écart ; sinon le verdict commun et la moyenne des notes.
    const j = (note) => ({ verdict: 'juste', note });
    const f = (note) => ({ verdict: 'faux', note });
    assert.deepEqual([aArbitrer(j(4), j(3)), aArbitrer(j(4), j(2)), aArbitrer(j(3), f(3))], [false, true, true]);
    assert.deepEqual(retenue(j(4), j(3)), { verdict: 'juste', note: 3.5, arbitre: false });
    assert.equal(retenue(j(4), f(1)), null);
    assert.deepEqual(retenue(j(4), f(1), f(1)), { verdict: 'faux', note: 1, arbitre: true });
    // L'aveugle levé : deux tâches M (D +3 et +2), une tâche N où D chute (C 2 justes sur 3, D aucune).
    const taches = [
      { id: 'm1', memoire: true },
      { id: 'm2', memoire: true },
      { id: 'n1', memoire: false },
    ];
    const noms = ['D-2', 'C-1', 'D-3', 'C-3', 'D-1', 'C-2'];
    const corresp = Object.fromEntries(taches.map((t) => [t.id, Object.fromEntries(noms.map((nom, i) => [`R${i + 1}`, nom]))]));
    const voulus = { m1: { C: 0, D: 3 }, m2: { C: 0, D: 2 }, n1: { C: 2, D: 0 } };
    const notees = Object.fromEntries(
      taches.map((t) => {
        const vus = { C: 0, D: 0 };
        const parReponse = noms.map((nom, i) => {
          vus[nom[0]] += 1;
          return [`R${i + 1}`, vus[nom[0]] <= voulus[t.id][nom[0]] ? j(3) : f(1)];
        });
        return [t.id, Object.fromEntries(parReponse)];
      }),
    );
    const l = lever(notees, corresp, taches);
    assert.deepEqual([l.ecartM, l.point2, l.ecartN, l.point3, l.chutesN, l.complet], [5, true, -2, false, ['n1'], true]);
    delete notees.m1.R1;
    assert.equal(lever(notees, corresp, taches).complet, false);
    // Le fait donné : trois tâches, trois réponses C (le témoin) et cinq E chacune ; 11 E justes sur 15, le seuil.
    {
      const taches = ['e1', 'e2', 'e3'].map((id) => ({ id, memoire: true }));
      const noms = ['E-1', 'C-1', 'E-2', 'E-3', 'C-2', 'E-4', 'C-3', 'E-5'];
      const corresp = Object.fromEntries(taches.map((t) => [t.id, Object.fromEntries(noms.map((nom, i) => [`R${i + 1}`, nom]))]));
      // En C, seule C-1 est juste ; en E, les premières, autant que voulu.
      const noter = (voulus) =>
        Object.fromEntries(
          taches.map((t) => {
            let vus = 0;
            const note = (nom) => (nom[0] === 'C' ? (nom === 'C-1' ? j(3) : f(2)) : (vus += 1) <= voulus[t.id] ? j(4) : f(1));
            return [t.id, Object.fromEntries(noms.map((nom, i) => [`R${i + 1}`, note(nom)]))];
          }),
        );
      const voulus = { e1: 5, e2: 4, e3: 2 };
      const l = lever(noter(voulus), corresp, taches, ['C', 'E']);
      assert.deepEqual([l.justesE, l.noteesE, l.faitDonne, l.complet, l.parTache[0].C.justes], [11, 15, true, true, 1]);
      assert.equal(lever(noter({ ...voulus, e3: 1 }), corresp, taches, ['C', 'E']).faitDonne, false);
      const manque = noter(voulus);
      delete manque.e1.R1;
      assert.equal(lever(manque, corresp, taches, ['C', 'E']).faitDonne, false);
      // Le témoin : la première notation jugeait C-1 et C-2 justes, C-3 fausse ; ici, C-2 a changé.
      const avant = {
        correspondance: Object.fromEntries(taches.map((t) => [t.id, { R1: 'C-1', R2: 'D-1', R3: 'C-2', R4: 'C-3' }])),
        retenues: Object.fromEntries(taches.map((t) => [t.id, { R1: j(4), R2: j(4), R3: j(3), R4: f(1) }])),
      };
      assert.deepEqual(temoinNotes(avant, corresp, noter(voulus)), { reponses: 9, memes: 6, justesAvant: 6, justesIci: 3 });
    }
    // Les correcteurs : aucun crochet, une seule écriture permise, ni Leon, ni la mesure.
    const correction = argsCorrection(NOTES);
    assert.equal(JSON.parse(correction[correction.indexOf('--settings') + 1]).disableAllHooks, true);
    assert.ok(correction.includes(`Write(./${NOTES})`) && !correction.includes('Write') && !correction.includes('Edit'));
    assert.ok(correction.includes(`Read(/${BASE}/**)`) && correction.includes('Bash(~/.leon/bin/leon:*)'));
    // La mesure d'origine reste hors de portée quand une autre tourne à côté.
    assert.ok(MESURES.includes(ORIGINE) && MESURES.every((m) => correction.includes(`Grep(/${m}/**)`)));
    assert.ok(correction.includes('--no-session-persistence') && !correction.some((a) => /Bash\(.*leon (thread|search)/.test(a)));
  }
  // Le cas E (annexe 13) : les réglages de C, tels quels ; le fait entre la tâche et son suffixe, en E seulement, et
  // jamais dans le dossier des correcteurs.
  assert.deepEqual(argsClaude('E', { modele: 'm', effort: 'medium' }), argsClaude('C', { modele: 'm', effort: 'medium' }));
  assert.notDeepEqual(argsClaude('E', { modele: 'm', effort: 'medium' }), argsClaude('D', { modele: 'm', effort: 'medium' }));
  {
    const plan = { suffixes: { code: 'SUFFIXE' } };
    const tache = { id: 't1', titre: 'T', nature: 'code', consigne: 'TACHE', bonne_reponse: 'B', fait_donne: 'FAIT' };
    assert.equal(consigneDe(tache, 'C', plan), 'TACHE\n\nSUFFIXE');
    assert.equal(consigneDe(tache, 'E', plan), 'TACHE\n\nFAIT\n\nSUFFIXE');
    assert.throws(() => consigneDe({ ...tache, fait_donne: ' ' }, 'E', plan), /pas de fait/);
    assert.ok(consigneMd(tache, plan).includes('TACHE') && !consigneMd(tache, plan).includes('FAIT'));
  }
  // Les passages par cas : un nombre pour tous, ou le sien.
  assert.deepEqual(passagesDe(['C', 'D'], 2), ['C-1', 'C-2', 'D-1', 'D-2']);
  assert.deepEqual(passagesDe(['C', 'E'], { C: 1, E: 3 }), ['C-1', 'E-1', 'E-2', 'E-3']);
  assert.deepEqual(repetitionsDe({}, { repetitions: { C: 3, E: 5 } }), { C: 3, E: 5 });
  assert.equal(repetitionsDe({ repetitions: '2' }, { repetitions: { C: 3, E: 5 } }), 2);
  assert.throws(() => repetitionsDe({}, { repetitions: { C: 3, E: 0 } }), /entier/);
  assert.deepEqual(
    fileDe([{ id: 'a' }, { id: 'b' }], ['a', 'b'], ['C', 'E'], { C: 1, E: 2 }).map(([t, c, k]) => `${t.id}-${c}-${k}`),
    ['a-C-1', 'a-E-1', 'b-C-1', 'b-E-1', 'a-E-2', 'b-E-2'],
  );
  assert.equal(fileDe([{ id: 'a' }], ['a', 'z'], ['E'], 5).filter(([t]) => !t).length, 5);
  // Le bloc du fait donné : les passages de référence (ceux où les mots du rédacteur montrent une preuve), leurs
  // autres extraits qui la montrent, sans doublon ; ni un passage sans preuve, ni un passage hors référence. Un titre
  // de source peut porter « > ».
  {
    const tete = '> garde\n2 sources of 2.';
    const source = (n) => `<source n="${n}" id="s1" titre="a > b" fil="f1">`;
    const reference = `${tete}\n${source(1)}\n<passage id="p1" date="2026-11-19">avant LE FAIT après</passage>\n<passage id="p2">sans rien</passage>\n</source>\n<source n="2" id="s2">\n<passage id="p3">ailleurs</passage>\n</source>`;
    const parPreuve = `${tete}\n<source n="1" id="s3">\n<passage id="p9">le fait, hors référence</passage>\n</source>\n${source(2)}\n<passage id="p1" date="2026-11-19">le fait et sa suite</passage>\n</source>`;
    const fait = faitDonne([reference, parPreuve, reference], ['le fait', 'une preuve absente']);
    assert.deepEqual([fait.passages, fait.extraits, fait.preuves], [1, 2, 1]);
    assert.equal(
      fait.texte,
      [
        ENTETE_FAIT,
        '> garde',
        '<source id="s1" titre="a > b" fil="f1">',
        '<passage id="p1" date="2026-11-19">avant LE FAIT après</passage>',
        '<passage id="p1" date="2026-11-19">le fait et sa suite</passage>',
        '</source>',
      ].join('\n'),
    );
    assert.equal(faitDonne(['No results.'], ['le fait']), null);
  }
  // Les recherches d'un agent qui ne connaît pas le fait : le titre, cinq mots à la fois, le début de la consigne.
  assert.deepEqual(requetesDe({ titre: 'Le titre', consigne: 'alpha bravo charly delta echos foxtrot de' }), [
    'Le titre',
    'alpha bravo charly delta echos',
    'foxtrot',
    'alpha bravo charly delta echos foxtrot de',
  ]);
  // La sortie de `leon search` : deux sources, leurs passages et le texte rendu.
  assert.deepEqual(
    lireRecherche(
      '> garde\n2 sources of 2.\n<source n="1" id="s1" outil="Claude Code" fil="f1">\n<passage id="p1" date="2026-12-01">un\ndeux</passage>\n<passage id="p2">trois</passage>\n</source>\n<source n="2" id="s2">\n</source>',
    ),
    [
      { id: 's1', passages: [{ id: 'p1', texte: 'un\ndeux' }, { id: 'p2', texte: 'trois' }] },
      { id: 's2', passages: [] },
    ],
  );
  // Le cas G (annexe 16) : la CLI mesurée sous le dossier personnel sans `extraits`, les réglages et les permis de F,
  // et un passage à refaire si une mémoire y est jointe.
  {
    {
      // H : les crochets de F, qui joignent le serveur de la correction ; sans son adresse, rien n'est lancé.
      delete process.env.MESURE_LEON_URL_H;
      assert.throws(() => reglages('H'), /MESURE_LEON_URL_H/);
      process.env.MESURE_LEON_URL_H = 'http://localhost:3999';
      const [f, h] = ['F', 'H'].map((cas) => reglages(cas, '/t/x.memoire.txt'));
      const commande = (r, evenement) => r.hooks[evenement][0].hooks[0].command;
      for (const evenement of ['SessionStart', 'UserPromptSubmit'])
        assert.equal(commande(h, evenement), commande(f, evenement).replace("' '", "' LEON_URL='http://localhost:3999' '"));
      assert.deepEqual(permis('H'), permis('F'));
      assert.equal(aRefaire({ resultat: { subtype: 'success' }, commit: 'c1', cas: 'H', memoire_jointe: { jointe: false } }, 'c1'), true);
      assert.match(lignesApparie({ M: { g: 1, f: 3, ng: 3, nf: 3, taches: 1, p: 0.2 }, N: { g: 3, f: 3, ng: 3, nf: 3 } }, false, { temoin: 'F', cas: 'H', essai: true })[0], /: H 3\/3 réponses justes, F 1\/3 ; écart \+2 ; .*sans seuil\)$/);
    }
    const [g, f] = ['G', 'F'].map((cas) => reglages(cas, '/t/x.memoire.txt'));
    assert.match(g.hooks.SessionStart[0].hooks[0].command, /^HOME='\/nulle-part\/home-sans' .* briefing$/);
    assert.match(g.hooks.UserPromptSubmit[0].hooks[0].command, /^HOME='\/nulle-part\/home-sans' .* reminder \| tee -a '\/t\/x\.memoire\.txt'$/);
    assert.match(f.hooks.SessionStart[0].hooks[0].command, /^HOME='\/nulle-part\/home' /);
    assert.deepEqual(g.sandbox, f.sandbox);
    assert.deepEqual(permis('G'), permis('F'));
    assert.deepEqual(refuses('G'), refuses('F'));
    const fait = (cas, jointe) => ({ resultat: { subtype: 'success' }, commit: 'c1', cas, memoire_jointe: { jointe } });
    assert.equal(aRefaire(fait('G', false), 'c1'), false);
    assert.equal(aRefaire(fait('G', true), 'c1'), true);
    assert.equal(aRefaire(fait('F', true), 'c1'), false);
    assert.equal(aRefaire(fait('F', false), 'c1'), true);
    delete process.env.MESURE_LEON_HOME_SANS;
    assert.throws(() => cliMesuree('G'), /MESURE_LEON_HOME_SANS/);
  }
  // Le test par échange : une tâche où F a trois réponses justes sur trois et G aucune, c'est un échange sur vingt ;
  // deux telles tâches, un sur quatre cents ; une tâche où tout est juste, ou rien, ne pèse pas.
  {
    const paire = (g, f) => ({ g, f, ng: 3, nf: 3 });
    const proche = (a, b) => assert.ok(Math.abs(a - b) < 1e-12, `${a} au lieu de ${b}`);
    proche(pEchange([paire(0, 3)]), 1 / 20);
    proche(pEchange([paire(0, 3), paire(0, 3)]), 1 / 400);
    proche(pEchange([paire(0, 3), paire(3, 3), paire(0, 0)]), 1 / 20);
    proche(pEchange([paire(3, 0)]), 1);
    // Deux réponses justes sur six, toutes deux en F : C(3,2) × C(3,0) sur C(6,2).
    proche(pEchange([paire(0, 2)]), 3 / 15);
    const levee = lever(
      { a: { R1: { verdict: 'juste', note: 4 }, R2: { verdict: 'faux', note: 1 } } },
      { a: { R1: 'F-1', R2: 'G-1' } },
      [{ id: 'a', memoire: true }],
      ['G', 'F'],
      { type: 'apparie', temoin: 'G', cas: 'F' },
    );
    assert.deepEqual(levee.apparie.M, { g: 0, f: 1, ng: 1, nf: 1, taches: 1, p: 0.5 });
    const ligne = (id, memoire, g, f) => ({ id, memoire, G: { justes: g, notes: [0, 0, 0] }, F: { justes: f, notes: [0, 0, 0] } });
    const a = apparier([ligne('a', true, 0, 3), ligne('b', true, 1, 3), ligne('n', false, 3, 1)]);
    assert.deepEqual([a.M.g, a.M.f, a.M.ng, a.M.nf, a.M.taches], [1, 6, 6, 6, 2]);
    proche(a.M.p, (1 / 20) * (3 / 15));
    assert.deepEqual(a.N, { g: 3, f: 1, ng: 3, nf: 3 });
    assert.match(lignesApparie(a)[0], /écart \+5 .* : passe$/);
    assert.match(lignesApparie(a)[1], /au plus 2 de moins\) : passe$/);
    assert.match(lignesApparie({ M: { ...a.M, p: 0.1 }, N: a.N })[0], /entre deux : un lot de plus$/);
    assert.match(lignesApparie({ M: { ...a.M, p: 0.1 }, N: a.N }, true)[0], /: échoue$/);
    assert.match(lignesApparie({ M: a.M, N: { g: 3, f: 0, ng: 3, nf: 3 } })[1], /: échoue$/);
  }
  // La consigne d'un lot : ses ids, son nombre de tâches, et la copie des tâches déjà écrites seulement s'il y en a.
  {
    const sans = consigneLot('c0ffee', '/clone/.t68-brouillon.json', 'b', null);
    for (const morceau of ['"id": "b-01"', 'id de b-01 à b-10', 'Écris 10 tâches', '8 tâches « mémoire »', '2 tâches témoins', 'réécris-le en entier'])
      assert.ok(sans.includes(morceau), morceau);
    assert.ok(!sans.includes('déjà écrites'));
    assert.ok(
      consigneLot('c0ffee', '/clone/.t68-brouillon.json', 'b', '/clone/.t68-taches.json').includes(
        'déjà écrites, dans le fichier /clone/.t68-taches.json',
      ),
    );
    assert.ok(
      consigneRemplacement(sans, '/clone/.t68-brouillon.json', { id: 'b-03', memoire: true }).includes(
        'id b-03, une tâche « mémoire » (memoire: true), sans branche',
      ),
    );
  }
  console.log('autotest : ok');
}

const [commande, ...argv] = process.argv.slice(2);
const commandes = { lancer, sonde, bilan, aveugle, verifier, dossier, noter, rediger, controler, chercher, donner, premier, examen, grand, pourquoi, autotest };
if (!commandes[commande]) {
  console.log('node mesure-ancrage.mjs lancer | sonde | bilan | aveugle | verifier | dossier | noter | rediger | controler | chercher | donner | premier | examen | grand | autotest');
} else {
  await commandes[commande](options(argv));
}
