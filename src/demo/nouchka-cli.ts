import { execFileSync } from 'node:child_process';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { createInterface } from 'node:readline/promises';
import { setTimeout as sleep } from 'node:timers/promises';
import { parseArgs } from 'node:util';
import { hashPassword } from 'better-auth/crypto';
import { drizzle } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import { gitInDirectory, projectKeyFor } from '@/cli/project-key';
import { parisTime } from '@/lib/agenda';
import { readWeek } from '@/server/agenda/agenda';
import { resolveTenantContext, type TenantContext } from '@/server/auth/tenant-context';
import { BRIEFING_QUEUES, briefingKey, requestBriefingRefreshNow } from '@/server/briefing/queue';
import { homeBriefings } from '@/server/discussion/citation-sources';
import { safeErrorSummary } from '@/server/log';
import { getBoss } from '@/server/pipeline/queue';
import { BROUILLONS_QUEUE } from '@/server/portrait/brouillons-queue';
import { readFiche } from '@/server/portrait/fiche';
import { answerProposal } from '@/server/portrait/propositions';
import { ficheBuildPending } from '@/server/portrait/queue';
import {
  readHomeBrouillons,
  readHomeSansReponse,
  requestFicheBuild,
} from '@/server/portrait/screen';
import {
  type AdminDb,
  createNouchka,
  deleteNouchka,
  indexingState,
  NOUCHKA_HOME,
  NOUCHKA_SLUG,
} from './nouchka';
import { daysBetween } from './shift-dates';

// pnpm demo:nouchka create [--date AAAA-MM-JJ] [--project-dir <dossier>] | delete : l'espace de démonstration
// Nouchka, dans la base de DATABASE_URL_ADMIN.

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

// Un travail de la file pour cette clé que le serveur n'a pas fini (en attente, à reprendre ou en cours), comme
// ficheBuildPending pour les files qui n'ont pas le leur.
async function pending(queue: string, key: string): Promise<boolean> {
  const jobs = await (await getBoss()).findJobs(queue, { key });
  return jobs.some(({ state }) => state === 'created' || state === 'retry' || state === 'active');
}

// L'Accueil de Riemann, préparé par le serveur comme pour un vrai compte : sa fiche (ses mails envoyés), puis son
// « oui » à l'agent « Brouillons de réponse », qui demande un passage (answerProposal) ; et le point du matin du
// dossier de la vidéo 2. Rien ici n'appelle de modèle : ce que celui du serveur écrit, ou n'écrit pas, est compté.
// Rend 1 quand la fiche n'est pas faite à temps : sans elle, l'agent n'a pas pu être accepté.
async function prepareHome(ctx: TenantContext, project: string): Promise<number> {
  console.log('Preparing the Home of the demo login on the Leon server (up to 5 minutes)…');
  const key = `${ctx.tenantId}:${ctx.userId}`;
  const briefing = { tenantId: ctx.tenantId, userId: ctx.userId, project };
  const until = Date.now() + WAIT_MS;
  const wait = async (busy: () => Promise<boolean>) => {
    while (Date.now() < until && (await busy())) await sleep(POLL_MS);
  };
  const profile = () => ficheBuildPending(ctx);
  const drafts = () => pending(BROUILLONS_QUEUE, key);
  const point = () => pending(BRIEFING_QUEUES.refresh, briefingKey(briefing));
  await requestFicheBuild(ctx);
  await requestBriefingRefreshNow(briefing);
  // Le « oui » n'est possible qu'une fois la fiche écrite : l'agent ne se propose qu'à qui répond à des mails.
  await wait(profile);
  const accepted = await answerProposal(ctx, 'brouillon-reponse', true);
  if (accepted) await wait(drafts);
  await wait(point);
  const profileRunning = await profile();
  const running = [
    profileRunning && 'profile',
    (await drafts()) && 'reply drafts',
    (await point()) && 'briefing',
  ].filter((one) => one !== false);
  const lines = await readFiche(ctx);
  // Refusé faute de fiche (pas encore faite, ou sans ligne), et non parce qu'elle ne montre aucune réponse.
  const unbuilt = !accepted && (profileRunning || lines.length === 0);
  const mails = await readHomeBrouillons(ctx);
  const quiet = await readHomeSansReponse(ctx);
  const week = await readWeek(ctx);
  const points = (await homeBriefings(ctx)).filter((point) => point.project === project);
  const pointLines = points.flatMap((point) => point.sections.flatMap((one) => one.lines)).length;
  console.log(`- Profile: ${lines.length > 0 ? `built (${lines.length} lines)` : 'not built'}.`);
  console.log(
    accepted
      ? `- Your emails: ${mails.prets.length} drafts ready, ${mails.demandes.length} questions from Leon, ${quiet.length} mails judged without reply.`
      : unbuilt
        ? '- Your emails: empty, profile not built yet: once it is, accept the reply drafts agent in Leon › Agents, or rerun create.'
        : '- Your emails: empty, the reply drafts agent was not proposed (no reply of the demo login in his profile).',
  );
  console.log(`- This week: ${week.rendezVous.length} meetings.`);
  console.log(
    `- Morning briefing: ${pointLines > 0 ? `${pointLines} lines` : 'nothing to show (no material, or no model)'}.`,
  );
  if (running.length > 0)
    console.log(
      `Still running on the server: ${running.join(', ')}. Reload the Home in a few minutes.`,
    );
  if (mails.prets.length + mails.demandes.length === 0 || pointLines === 0)
    console.log(
      'Drafts and the briefing are written by the server model: with LEON_LLM=factice (local), expect them empty.',
    );
  return unbuilt ? 1 : 0;
}

async function create(admin: AdminDb, day: string, projectDir: string): Promise<number> {
  const project = await projectKeyFor(projectDir, gitInDirectory);
  const passwordHash = await hashPassword(await askPassword());
  const created = await createNouchka(admin, passwordHash, day);
  console.log(
    `Nouchka created: ${created.people} people, ${created.connections} connections, ${created.sources} items, ${created.turns} messages, dates shifted by ${created.shift} days.`,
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
  const ctx = await resolveTenantContext(created.loginId, created.tenantId);
  if (!ctx) throw new Error('Demo login is not a member of the demo organization.');
  console.log(`Morning briefing of the folder ${projectDir} (${project}).`);
  const code = await prepareHome(ctx, project);
  console.log(`Log in to Leon as ${created.login} with the password you just typed.`);
  return code;
}

async function main(): Promise<number> {
  const { positionals, values } = parseArgs({
    allowPositionals: true,
    options: { date: { type: 'string' }, 'project-dir': { type: 'string' } },
  });
  const command = positionals[0];
  if (command !== 'create' && command !== 'delete') {
    console.error(
      'Usage: pnpm demo:nouchka create [--date YYYY-MM-DD] [--project-dir <folder>] | delete',
    );
    return 1;
  }
  // Le jour de l'enregistrement, aujourd'hui à Paris par défaut ; le dossier du point du matin, celui de la vidéo 2.
  const day = values.date ?? parisTime(new Date()).slice(0, 10);
  const shift = daysBetween(NOUCHKA_HOME.reference_day, day);
  const projectDir = resolve(values['project-dir'] ?? join(homedir(), 'nouchka-storefront'));
  // Les deux rôles doivent viser la même base : sinon l'espace se créerait dans l'une et s'indexerait dans l'autre.
  const target = databaseOf(process.env.DATABASE_URL_ADMIN, 'DATABASE_URL_ADMIN');
  if (databaseOf(process.env.DATABASE_URL, 'DATABASE_URL').label !== target.label)
    throw new Error('DATABASE_URL and DATABASE_URL_ADMIN must point to the same database.');
  const commit = deployedCommit(target.hostname);
  if (command === 'create' && !process.stdin.isTTY)
    throw new Error('create asks for a password: run it in a terminal.');
  console.log(`Target database: ${target.label}${commit ? ` (code: main at ${commit})` : ''}`);
  if (command === 'create') {
    const reference = NOUCHKA_HOME.reference_day;
    console.log(
      `Recording day: ${day} (the data was written for ${reference}: dates shifted by ${shift} days).`,
    );
    // Les textes gardent les jours de l'histoire : seul le décalage nul les laisse justes.
    if (shift !== 0)
      console.log(
        `Warning: dates are shifted by ${shift} days but the texts still mention the days of the ${reference} story (Dec 5, Dec 10…): only ${reference} is fully coherent.`,
      );
  }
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
  if (command === 'create') return create(admin, day, projectDir);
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
