// Installateur et retrait des crochets d'Antigravity (T34 du plan mémoire des sessions) : `leon setup` (setup.ts),
// `leon installer-crochets --outil antigravity` et `leon retirer-crochets --outil antigravity`.
//
// D'après la forme des `hooks.json` d'`agy` 1.4 (alexherrero/crickets), confirmée par l'essai réel T31 du 08/11 dans
// l'appli 2.0.1 (annexe 05) : l'appli lit `~/.gemini/config/hooks.json` sans approbation, après une relance.
// - le fichier est un objet d'entrées nommées : `{ "<nom>": { "<Évènement>": [ { "type": "command", "command",
//   "timeout" } ], "enabled": true } }`. Seule l'entrée nommée `leon` est touchée ;
// - PreInvocation (10 s, `crochet antigravity prompt`) donne le bloc, une fois par conversation, et, avec l'usage
//   rappel, la ligne de rappel à chaque message (invocationNum 0, lastUserInput). Pas de SessionStart :
//   l'appli 2.0.1 ne l'appelle jamais. Une entrée `leon` d'avant l'essai, qui le portait, perd ce crochet à la mise à jour ;
// - Stop (30 s, `crochet antigravity tour`) capte, une fois la conversation inactive (`fullyIdle`) ;
// - les crochets observés tournent en moins de 10 ms ; PreToolUse et PostToolUse n'ont pas tourné, Leon ne s'en sert pas ;
// shortcut: l'IDE 2.5.5 et `agy` restent à essayer (SessionStart y existe peut-être) ;
// - une entrée mal formée a fait ignorer tout le fichier par `agy` 1.4 (relevé par la communauté) : celle de Leon a
//   toujours la forme complète, et un fichier que `JSON.parse` refuse (du JSON avec commentaires) n'est jamais réécrit.
import { join } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { CATCH_UP_WHEN, type Evenement, launcherCommand } from './hook-commands';
import { type InstallDeps, isRecord, type Json } from './install-hooks';
import {
  installToolHooks,
  type ToolHookPlan,
  type ToolInstall,
  uninstallToolHooks,
} from './install-outil';
import { geminiHome } from './outils';
import type { UninstallDeps } from './uninstall-hooks';

export const ANTIGRAVITY_ENTRY = 'leon';
export const ANTIGRAVITY_START_TIMEOUT_S = 10;
export const ANTIGRAVITY_TOUR_TIMEOUT_S = 30;

export const antigravityHooksPath = (home: string): string =>
  join(geminiHome(home), 'config', 'hooks.json');

// Le texte de l'accord d'Antigravity, testé mot pour mot (install-antigravity.test.ts). Le changer, c'est changer ce
// que l'utilisateur a accepté.
// Amendé le 12/11, décision 4 d'Amos pour le lot 14, sans redemander l'accord : qui lit la conversation (l'auteur, et
// ses managers sur le site, 0057). Amendé le 17/11, décision d'Amos, sans redemander l'accord : le rapport d'un
// sous-agent (la tournure du texte de Cursor). Amendé le 18/11, sans redemander l'accord (Leon n'a pas encore
// d'utilisateurs) : les commits et les pull requests, que les faits relèvent dans le résultat d'une commande.
// Amendé le 01/12 (partage de la mémoire), décision d'Amos, sans redemander l'accord : ceux à qui l'auteur ouvre ses
// sessions.
export const ANTIGRAVITY_CONSENT_LINES = [
  'What will be sent: these hooks are in your personal Antigravity settings, so they run in ALL your Antigravity conversations (the app, the IDE and the `agy` command line), in ALL your folders (personal ones included).',
  "  - When a conversation is idle again (Stop), the Leon server receives its new exchanges (your requests and the agent's answers; the messages Antigravity writes itself in your place, such as a subagent's report, labeled as written by Antigravity, not by you; not the context Antigravity adds itself) and its actions, read from its transcript file: the files written (paths in the repository), the commands run, by the conversation and its finished subagents (each reduced to its executable, plus the subcommand for a fixed list of developer tools such as git, gh, pnpm or docker, and whether it chains several commands; never their other arguments), the name of each tool that failed and how many times (a tool Leon does not know, such as an MCP tool, without its name; never the error message), Git (branch, commits, pull requests), and a few markers (start and end times, number of messages and failed commands, whether the conversation searched the web, used an MCP server, a subagent or a network command).",
  `  - What a hook missed ${CATCH_UP_WHEN}. It covers only Antigravity conversations changed after you accept, from now on. The conversation files of Antigravity (.pb) and its databases are never read.`,
  '  - Secrets are masked before sending, and again by the server. Each conversation can be read by you, by the people you open it to and, on the Leon website, by the managers above you; never by your other colleagues.',
  "  - Before the first model call of each conversation (PreInvocation), the server receives the project key, the current Git branch and the conversation id. It sends back your recent sessions on this repository, from all your tools (their branch, pull requests, commits, files and remaining tasks), and the project's morning briefing: Antigravity adds this block to the conversation, so it is given to Antigravity's model. It is sent once per conversation.",
];

const AFTER_WRITE = [
  'Antigravity reads this file when it starts: restart the app, the IDE or `agy` for the Leon hooks to run.',
];

type AntigravityEvent = 'PreInvocation' | 'Stop';

export function antigravityHooks(home: string): {
  event: AntigravityEvent;
  evenement: Evenement;
  handler: Json;
}[] {
  const handler = (evenement: Evenement, timeout: number) => ({
    type: 'command',
    command: launcherCommand(home, 'antigravity', evenement),
    timeout,
  });
  return [
    {
      event: 'PreInvocation',
      evenement: 'prompt',
      handler: handler('prompt', ANTIGRAVITY_START_TIMEOUT_S),
    },
    { event: 'Stop', evenement: 'tour', handler: handler('tour', ANTIGRAVITY_TOUR_TIMEOUT_S) },
  ];
}

// Les réglages avec l'entrée `leon` telle que Leon la veut, sans modifier l'objet reçu ni les autres entrées. null : une
// forme inconnue (le fichier n'est pas un objet d'entrées).
export function addAntigravityHooks(settings: Json, home: string): ToolHookPlan | null {
  const next = structuredClone(settings);
  const current = next[ANTIGRAVITY_ENTRY];
  if (current !== undefined && !isRecord(current)) return null;
  const wanted: Json = { enabled: true };
  const changes: ToolHookPlan['changes'] = [];
  for (const { event, handler } of antigravityHooks(home)) {
    wanted[event] = [handler];
    const before = current?.[event];
    changes.push({
      event,
      action:
        before === undefined
          ? 'ajout'
          : isDeepStrictEqual(before, [handler])
            ? 'inchange'
            : 'mise-a-jour',
      command: String(handler.command),
      timeout: Number(handler.timeout),
    });
  }
  // Une entrée `leon` qui porte autre chose (un évènement de plus, `enabled` à faux) est remise à sa forme.
  if (current !== undefined && !isDeepStrictEqual(current, wanted)) {
    for (const change of changes) if (change.action === 'inchange') change.action = 'mise-a-jour';
  }
  next[ANTIGRAVITY_ENTRY] = wanted;
  return { next, changes };
}

export async function installAntigravityHooks(
  options: Pick<ToolInstall, 'home' | 'assumeYes' | 'interactive' | 'decisions'>,
  deps: InstallDeps,
): Promise<number> {
  return installToolHooks(
    {
      ...options,
      outil: 'antigravity',
      path: antigravityHooksPath(options.home),
      plan: (settings) => addAntigravityHooks(settings, options.home),
      consentLines: ANTIGRAVITY_CONSENT_LINES,
      afterWrite: AFTER_WRITE,
    },
    deps,
  );
}

export function removeAntigravityHooks(settings: Json): { next: Json; removed: string[] } {
  const next = structuredClone(settings);
  const entry = next[ANTIGRAVITY_ENTRY];
  if (entry === undefined) return { next, removed: [] };
  delete next[ANTIGRAVITY_ENTRY];
  const removed = isRecord(entry)
    ? Object.entries(entry).flatMap(([event, handlers]) =>
        Array.isArray(handlers)
          ? handlers.map(
              (handler) => `${event} · ${String(isRecord(handler) ? handler.command : '')}`,
            )
          : [],
      )
    : [];
  return { next, removed: removed.length > 0 ? removed : [`entry ${ANTIGRAVITY_ENTRY}`] };
}

export async function uninstallAntigravityHooks(
  options: { home: string },
  deps: UninstallDeps,
): Promise<number> {
  return uninstallToolHooks(
    { outil: 'antigravity', path: antigravityHooksPath(options.home), home: options.home },
    removeAntigravityHooks,
    deps,
  );
}
