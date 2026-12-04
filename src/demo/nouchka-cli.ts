import { execFileSync } from 'node:child_process';
import { createInterface } from 'node:readline/promises';
import { setTimeout as sleep } from 'node:timers/promises';
import { hashPassword } from 'better-auth/crypto';
import { drizzle } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import { safeErrorSummary } from '@/server/log';
import { type AdminDb, createNouchka, deleteNouchka, indexingState, NOUCHKA_SLUG } from './nouchka';

// pnpm demo:nouchka create|delete : l'espace de démonstration Nouchka, dans la base de DATABASE_URL_ADMIN.

const WAIT_MS = 5 * 60_000;
const POLL_MS = 2_000;

// hôte:port/base seulement : jamais l'utilisateur ni le mot de passe de l'adresse. 5432 : le port par défaut de pg.
function databaseOf(url: string | undefined, name: string): { label: string; hostname: string } {
  if (!url?.match(/^postgres(ql)?:\/\//)) throw new Error(`${name} is missing (postgres://…).`);
  const { hostname, port, pathname } = new URL(url);
  return { label: `${hostname}:${port || '5432'}${pathname}`, hostname };
}

const LOCAL_HOSTS = ['localhost', '127.0.0.1', '[::1]'];
const ON_MAIN =
  'Refused: on a non-local database, run it from an up-to-date, clean main, after the deployment (git switch main && git pull).';

// Hors de ce poste, le code lancé doit être celui en ligne : l'ingestion démarre pg-boss, dont ensureQueue peut
// supprimer et recréer une file quand le code local diffère du code déployé. Rend le commit court ; null en local.
function deployedCommit(hostname: string): string | null {
  if (LOCAL_HOSTS.includes(hostname)) return null;
  const git = (...args: string[]) =>
    execFileSync('git', args, { cwd: `${import.meta.dirname}/../..`, encoding: 'utf8' }).trim();
  let clean: boolean;
  let onMain: boolean;
  try {
    clean = git('status', '--porcelain') === '';
    // Le main de GitHub lu à l'instant, pas la référence locale `origin/main`, qui peut dater du dernier fetch.
    const remoteMain = git('ls-remote', 'origin', 'refs/heads/main').split(/\s/)[0];
    onMain = git('rev-parse', 'HEAD') === remoteMain;
  } catch {
    throw new Error(`${ON_MAIN} (git could not be read here.)`);
  }
  if (!clean || !onMain) throw new Error(ON_MAIN);
  return git('rev-parse', '--short', 'HEAD');
}

// Saisie sans écho, caractère par caractère : rien n'est affiché ni gardé ailleurs que dans la valeur rendue.
function askHidden(question: string): Promise<string> {
  const { stdin, stdout } = process;
  return new Promise((resolve, reject) => {
    let value = '';
    const finish = (error?: Error) => {
      stdin.off('data', onData);
      stdin.setRawMode(false);
      stdin.pause();
      stdout.write('\n');
      if (error) reject(error);
      else resolve(value);
    };
    const onData = (chunk: string) => {
      for (const char of chunk) {
        if (char === '\r' || char === '\n') return finish();
        if (char === '\u0003' || char === '\u0004') return finish(new Error('Aborted.'));
        if (char === '\u007f' || char === '\b') value = Array.from(value).slice(0, -1).join('');
        else if (char >= ' ') value += char;
      }
    };
    stdout.write(question);
    stdin.setEncoding('utf8');
    stdin.setRawMode(true);
    stdin.resume();
    stdin.on('data', onData);
  });
}

async function askPassword(): Promise<string> {
  for (let attempt = 0; attempt < 3; attempt++) {
    const password = await askHidden('Password for the demo login (8 to 128 characters): ');
    if (password.length < 8 || password.length > 128) {
      console.log('8 to 128 characters, please.');
      continue;
    }
    if ((await askHidden('Same password again: ')) === password) return password;
    console.log('The two passwords differ.');
  }
  throw new Error('No password set: aborted.');
}

async function create(admin: AdminDb): Promise<number> {
  const passwordHash = await hashPassword(await askPassword());
  const created = await createNouchka(admin, passwordHash);
  console.log(
    `Nouchka created: ${created.people} people, ${created.connections} connections, ${created.sources} items, ${created.turns} messages.`,
  );
  console.log('Waiting for the Leon server to index them (up to 5 minutes)…');
  const until = Date.now() + WAIT_MS;
  let state = await indexingState(admin, created.tenantId);
  while (state.pending > 0 && state.failed === 0 && Date.now() < until) {
    await sleep(POLL_MS);
    state = await indexingState(admin, created.tenantId);
  }
  // Le serveur tourne et a échoué : inutile d'attendre la suite, ni de dire qu'il ne tourne pas.
  if (state.failed > 0) {
    console.log(
      `Indexing failed: ${state.failed} of ${created.sources} items (${state.error ?? 'no error recorded'}). See the Leon server logs, fix the cause, then run create again.`,
    );
    return 1;
  }
  if (state.pending > 0) {
    console.log(
      `Indexing not finished: ${state.pending} of ${created.sources} items still waiting. The Leon server connected to this database must be running (locally: pnpm dev): it indexes in the background, and picks up the waiting items as soon as it starts.`,
    );
    return 1;
  }
  console.log(`Indexed: ${state.passages} passages, ${state.vectors} with a vector.`);
  console.log(`Log in to Leon as ${created.login} with the password you just typed.`);
  return 0;
}

async function main(): Promise<number> {
  const command = process.argv[2];
  if (command !== 'create' && command !== 'delete') {
    console.error('Usage: pnpm demo:nouchka create|delete');
    return 1;
  }
  // Les deux rôles doivent viser la même base : sinon l'espace se créerait dans l'une et s'indexerait dans l'autre.
  const target = databaseOf(process.env.DATABASE_URL_ADMIN, 'DATABASE_URL_ADMIN');
  if (databaseOf(process.env.DATABASE_URL, 'DATABASE_URL').label !== target.label)
    throw new Error('DATABASE_URL and DATABASE_URL_ADMIN must point to the same database.');
  const commit = deployedCommit(target.hostname);
  if (command === 'create' && !process.stdin.isTTY)
    throw new Error('create asks for a password: run it in a terminal.');
  console.log(`Target database: ${target.label}${commit ? ` (code: main at ${commit})` : ''}`);
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  // Une entrée fermée (EOF) ne répond jamais : sans ce repli, le processus finissait en silence, code 0.
  const closed = new Promise<null>((resolve) => rl.once('close', () => resolve(null)));
  const answer = await Promise.race([rl.question(`Type "${NOUCHKA_SLUG}" to continue: `), closed]);
  rl.close();
  if (answer?.trim() !== NOUCHKA_SLUG) {
    console.log('Aborted.');
    return 1;
  }
  const admin = drizzle({ client: new Pool({ connectionString: process.env.DATABASE_URL_ADMIN }) });
  if (command === 'create') return create(admin);
  const deleted = await deleteNouchka(admin);
  console.log(
    deleted.organizations === 0 && deleted.users === 0
      ? 'Nothing to delete.'
      : `Deleted: ${deleted.organizations} organization, ${deleted.users} people, ${deleted.connections} connections, ${deleted.sources} items, ${deleted.turns} messages.`,
  );
  return 0;
}

// Sortie explicite : pg-boss et les pools gardent le processus ouvert. Une erreur ne montre que son résumé (aucune
// requête ni paramètre : le hachage du mot de passe en est un).
main().then(
  (code) => process.exit(code),
  (error: unknown) => {
    console.error(safeErrorSummary(error));
    process.exit(1);
  },
);
