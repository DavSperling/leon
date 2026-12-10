import { sql } from 'drizzle-orm';
import type { ProviderId } from '@/capture/turn';
import { PROVIDER_LABELS } from '@/lib/providers';
import { resolveTenantContext, type TenantContext } from '@/server/auth/tenant-context';
import { db } from '@/server/db/client';
import { enReprise } from '@/server/db/retry';
import { depotsEquipe } from '@/server/db/schema/connections';
import { withTenant } from '@/server/db/with-tenant';
import { logError, safeErrorSummary } from '@/server/log';
import { getBoss } from '@/server/pipeline/queue';
import { requestBrouillons } from '@/server/portrait/brouillons-queue';
import { MAIL_KINDS } from '@/server/portrait/sent-mails';
import {
  claimConnection,
  finishSync,
  type LoadedConnection,
  releaseConnection,
  saveAccountKey,
  saveSyncProgress,
  UnreadableSecretError,
} from './connections';
import { keepFathomAlerted } from './fathom/webhook';
import { ConnectorAuthError, ConnectorHttpError } from './http';
import { ingestConnectorItems, removeConnectorItems, removeConnectorTurns } from './ingest-items';
import { keepNotified, takeSignaled } from './microsoft-notifications';
import { normalizeItem } from './normalize';
import { ensureFreshTokens, OAuthRefusedError } from './oauth';
import { connectorHttp } from './pipedream';
import { CONNECTOR_QUEUES, type ConnectorSyncJob } from './queue';
import { keepTrelloWebhooks } from './trello/webhooks';
import type { AnyConnector } from './types';

// Un passage lit au plus 200 éléments : le premier passage d'un gros dépôt se fait en plusieurs fois.
export const SYNC_ITEMS_MAX = 200;

export type SyncDeps = {
  getConnector: (id: ProviderId) => AnyConnector | null;
  fetchImpl?: typeof fetch; // tests
  sleep?: (ms: number) => Promise<void>; // tests
  publicUrl?: string; // tests : l'adresse de Leon que Microsoft appelle
};
export type SyncResult = 'skipped' | 'ok' | 'auth_error' | 'error';

const UNREADABLE_KEY = 'Unreadable key: replace it.';

// `claimConnection` pose la réservation avant de déchiffrer : seule cette erreur-là laisse une
// réservation à libérer. Toute autre (la base indisponible) n'a rien réservé et remonte.
async function claim(
  ctx: TenantContext,
  id: string,
): Promise<LoadedConnection | { unreadable: string } | null> {
  try {
    return await claimConnection(ctx, id);
  } catch (error) {
    if (!(error instanceof UnreadableSecretError)) throw error;
    logError('connector.sync_failed', error, { connectionId: id });
    return { unreadable: error.lockedAt };
  }
}

type Ready = { connector: AnyConnector; config: Record<string, unknown> };

// Le connecteur et sa configuration validée, ou la raison pour laquelle on ne peut pas synchroniser.
function prepare(connection: LoadedConnection, deps: SyncDeps): Ready | { message: string } {
  const connector = deps.getConnector(connection.provider);
  if (!connector) return { message: 'Connector unavailable' };
  const parsed = connector.configSchema.safeParse(connection.config);
  if (!parsed.success) return { message: 'Unreadable configuration: reconnect the tool' };
  return { connector, config: parsed.data };
}

// Décision D : les dépôts d'équipe de l'organisation (toute l'équipe lit la liste, sous RLS). La relève GitHub
// ne lit qu'eux ; les autres outils ne la reçoivent pas.
async function teamRepos(ctx: TenantContext): Promise<string[]> {
  const rows = await withTenant(ctx, (tx) =>
    tx.select({ project: depotsEquipe.project }).from(depotsEquipe),
  );
  return rows.map((row) => row.project);
}

// Une page après l'autre : ingestion, puis curseur. Une reprise après plantage refait au pire la
// dernière page, l'ingestion ne crée aucun doublon. Renvoie « soon » quand la limite est atteinte,
// « lost » quand une autre relève a repris la réservation (le passage s'arrête là). Une connexion
// Pipedream, payée à la requête, repasse aux heures de bureau (« office ») plutôt que tous les quarts d'heure.
type Again = 'soon' | 'later' | 'office' | 'lost';

async function readPages(
  ctx: TenantContext,
  connection: LoadedConnection,
  deps: SyncDeps,
  ready: Ready,
  signaled: string[],
): Promise<Again> {
  const { connector, config } = ready;
  const http = connectorHttp(connection.provider, connector, config, deps);
  const state = {
    cursor: connection.cursor,
    since: connection.since,
    ...(connection.provider === 'github' && { depotsEquipe: await teamRepos(ctx) }),
    ...(signaled.length > 0 && { signaled }),
  };
  let read = 0;
  try {
    for await (const page of connector.sync(config, state, http)) {
      const items = page.items.flatMap((item) => normalizeItem(item, connection.provider) ?? []);
      const audiences = page.audiences ?? [];
      if (items.length > 0 || audiences.length > 0) {
        const ref = { ...connection, privateRaw: connector.privateRaw };
        await ingestConnectorItems(ctx, ref, items, audiences);
      }
      if (page.removed?.length) await removeConnectorItems(ctx, connection, page.removed);
      if (page.removedTurns?.length) await removeConnectorTurns(ctx, connection, page.removedTurns);
      const { id, lockedAt } = connection;
      const { cursor, depotsConfirmes } = page;
      if (!(await saveSyncProgress(ctx, id, lockedAt, cursor, items.length, depotsConfirmes)))
        return 'lost';
      read += page.items.length;
      if (read >= SYNC_ITEMS_MAX) return 'soon';
    }
    // Par Pipedream, chaque requête coûte un crédit : la relève se fait aux heures de bureau.
    return config.authMode === 'pipedream' ? 'office' : 'later';
  } finally {
    // T12 : l'ingestion écrit avec l'accès de l'organisation, selon la liste lue au début. À la fin du passage, même
    // en erreur, les sources GitHub de l'organisation reprennent l'accès que donne la liste du moment (0048).
    // shortcut: l'alignement relit à chaque passage, même vide, toutes les lignes GitHub de l'organisation sous le
    // verrou de ses sources GitHub (environ 2 µs par tour : 40 ms pour 20 000 tours, 2 s pour un million) ; le borner
    // aux sources que le passage a écrites quand une organisation dépasse 200 000 tours GitHub, avec un job par lots
    // pour un changement de la liste et le déploiement (voir setDepotEquipe).
    // Comme l'ingestion, l'alignement se refait après un interblocage avec une ouverture qui tamponne (0109).
    if (connection.provider === 'github')
      await enReprise('connecteur.alignement', ['40P01'], () =>
        withTenant(ctx, (tx) => tx.execute(sql`select aligner_sources_github()`)),
      );
  }
}

const isOAuth = (connection: LoadedConnection) => connection.config.authMode === 'oauth';
// Branchée par le bouton, chez l'éditeur ou par Pipedream : il faut reconnecter, pas changer de clé.
const isButton = (connection: LoadedConnection) =>
  isOAuth(connection) || connection.config.authMode === 'pipedream';

// Avant le passage : sur une connexion OAuth, renouvelle l'accès s'il expire bientôt.
async function withFreshTokens(
  ctx: TenantContext,
  connection: LoadedConnection,
  deps: SyncDeps,
): Promise<LoadedConnection> {
  const connector = deps.getConnector(connection.provider);
  if (!connector?.oauth) return connection;
  return { ...connection, config: await ensureFreshTokens(ctx, connection, connector, deps) };
}

// Un accès refusé (401) en plein passage alors qu'on a de quoi le renouveler : un renouvellement
// forcé, enregistré, puis le passage repart une fois, au curseur d'origine (l'ingestion ne crée
// aucun doublon). Un second refus remonte.
async function readWithRenewal(
  ctx: TenantContext,
  connection: LoadedConnection,
  deps: SyncDeps,
  ready: Ready,
): Promise<Again> {
  // Teams : les lieux que Microsoft a signalés (0098), pris une fois pour les deux essais ; la lecture les garde dans
  // son curseur dès sa première page.
  const signaled = await takeSignaled(ctx, connection);
  try {
    return await readPages(ctx, connection, deps, ready, signaled);
  } catch (error) {
    const { refreshToken } = connection.config;
    const renewable =
      isOAuth(connection) && typeof refreshToken === 'string' && refreshToken !== '';
    // Seul un 401 dit « jeton expiré » ; un 403 est un manque de droits, qu'un nouveau jeton ne
    // règle pas (et le renouvellement userait pour rien un jeton à usage unique).
    if (!(error instanceof ConnectorAuthError) || error.status !== 401 || !renewable) throw error;
  }
  const config = await ensureFreshTokens(ctx, connection, ready.connector, {
    ...deps,
    force: true,
  });
  const renewed = prepare({ ...connection, config }, deps);
  if ('message' in renewed) throw new ConnectorHttpError(null, renewed.message);
  return readPages(ctx, connection, deps, renewed, signaled);
}

// Audit 5 n° 2 : une connexion OAuth enregistrée sans `accountKey` se reconnaît au libellé, et ne se
// reconnecte plus si le compte a été renommé. Après une relève réussie, `verify` (avec ses propres jetons)
// lui donne son identifiant, une seule fois. Une vérification en panne ne change rien : elle sera refaite.
async function rememberAccountKey(
  ctx: TenantContext,
  connection: LoadedConnection,
  deps: SyncDeps,
  ready: Ready,
): Promise<void> {
  if (!isButton(connection) || 'accountKey' in connection.config) return;
  const { connector, config } = ready;
  try {
    const http = connectorHttp(connection.provider, connector, config, deps);
    const { accountKey } = await connector.verify(config, http);
    await saveAccountKey(ctx, connection.id, connection.lockedAt, accountKey ?? null);
  } catch (error) {
    logError('connector.account_key_failed', error, {
      connectionId: connection.id,
      provider: connection.provider,
    });
  }
}

function authMessage(connection: LoadedConnection, error: ConnectorAuthError | OAuthRefusedError) {
  const label = PROVIDER_LABELS[connection.provider];
  if (error instanceof OAuthRefusedError)
    return `Reconnect ${label}: the authorization has expired.`;
  if (isButton(connection)) return `Reconnect ${label}: the authorization was revoked.`;
  return `${label} rejected the key: check it or replace it.`;
}

// Le message de `last_error` est écrit par nous : celui d'une ConnectorHttpError, ou le résumé
// d'une erreur inconnue. Jamais le corps d'une réponse, ni la clé.
async function recordFailure(
  ctx: TenantContext,
  connection: LoadedConnection,
  error: unknown,
): Promise<'auth_error' | 'error'> {
  logError('connector.sync_failed', error, {
    connectionId: connection.id,
    provider: connection.provider,
  });
  if (error instanceof ConnectorAuthError || error instanceof OAuthRefusedError) {
    const message = authMessage(connection, error);
    await finishSync(ctx, connection.id, connection.lockedAt, { kind: 'auth_error', message });
    return 'auth_error';
  }
  const message = error instanceof ConnectorHttpError ? error.message : safeErrorSummary(error);
  // Par Pipedream, chaque essai est payé : l'erreur qui dure n'est pas réessayée toutes les heures.
  const again = connection.config.authMode === 'pipedream' ? { again: 'office' as const } : {};
  await finishSync(ctx, connection.id, connection.lockedAt, { kind: 'error', message, ...again });
  return 'error';
}

// Les connexions que ce serveur relève en ce moment, pour les rendre s'il s'arrête.
const running = new Map<string, () => Promise<void>>();

export async function releaseRunningSyncs(): Promise<void> {
  await Promise.all([...running.values()].map((release) => release()));
}

export async function runConnectorSync(job: ConnectorSyncJob, deps: SyncDeps): Promise<SyncResult> {
  const ctx = await resolveTenantContext(job.userId, job.tenantId);
  if (!ctx) return 'skipped';
  const connection = await claim(ctx, job.connectionId);
  if (connection === null) return 'skipped';
  if ('unreadable' in connection) {
    const outcome = { kind: 'error', message: UNREADABLE_KEY } as const;
    await finishSync(ctx, job.connectionId, connection.unreadable, outcome);
    return 'error';
  }
  const { id, lockedAt } = connection;
  running.set(id, () => releaseConnection(ctx, id, lockedAt));
  try {
    return await syncClaimed(ctx, connection, deps);
  } finally {
    running.delete(id);
  }
}

// Toute issue d'une connexion réservée passe par `finishSync`, qui libère la réservation, sauf une
// réservation perdue en route : elle appartient déjà à une autre relève.
async function syncClaimed(
  ctx: TenantContext,
  connection: LoadedConnection,
  deps: SyncDeps,
): Promise<SyncResult> {
  let fresh: LoadedConnection;
  try {
    fresh = await withFreshTokens(ctx, connection, deps);
  } catch (error) {
    return recordFailure(ctx, connection, error);
  }
  const ready = prepare(fresh, deps);
  if ('message' in ready) {
    await finishSync(ctx, connection.id, connection.lockedAt, {
      kind: 'error',
      message: ready.message,
    });
    return 'error';
  }
  let again: Again;
  try {
    again = await readWithRenewal(ctx, fresh, deps, ready);
  } catch (error) {
    return recordFailure(ctx, fresh, error);
  }
  if (again === 'lost') return 'skipped';
  await rememberAccountKey(ctx, fresh, deps, ready);
  // Les abonnements par lesquels Microsoft prévient Leon dès que quelque chose arrive, sous la même réservation.
  await keepNotified(ctx, fresh, ready.connector, deps);
  // L'alerte par laquelle Fathom prévient Leon dès qu'une réunion est prête, créée une fois.
  await keepFathomAlerted(ctx, fresh, ready, deps);
  // Trello : un webhook par tableau ouvert, pour une connexion par bouton (trello/webhooks.ts).
  await keepTrelloWebhooks(ctx, fresh, ready.connector, deps);
  await finishSync(ctx, connection.id, connection.lockedAt, { kind: 'ok', again });
  // La relève d'une boîte a pu apporter un mail qui attend une réponse : un passage de l'agent « Brouillons de
  // réponse » pour qui l'a branchée, si elle lui a dit oui. Pas tant qu'il reste à lire (« soon ») : Outlook lit la
  // boîte de réception avant les éléments envoyés, et un mail auquel elle a déjà répondu passerait pour le dernier de
  // son fil tant que sa réponse n'est pas relevée.
  if (again !== 'soon' && MAIL_KINDS.some((kind) => kind === connection.provider))
    await requestBrouillons(ctx);
  return 'ok';
}

type DueRow = { connection_id: string; tenant_id: string; user_id: string };

// Un job par connexion due. `connector_syncs_due()` ne rend que des identifiants ; la file
// `connector-sync` (politique « short ») garde un seul job en attente par connexion.
export async function enqueueDueSyncs(): Promise<number> {
  const { rows } = await db.execute<DueRow>(
    sql`select connection_id, tenant_id, user_id from connector_syncs_due()`,
  );
  const boss = await getBoss();
  let queued = 0;
  for (const row of rows) {
    const job: ConnectorSyncJob = {
      connectionId: row.connection_id,
      tenantId: row.tenant_id,
      userId: row.user_id,
    };
    const jobId = await boss.send(CONNECTOR_QUEUES.sync, job, { singletonKey: job.connectionId });
    if (jobId) queued += 1;
  }
  return queued;
}
