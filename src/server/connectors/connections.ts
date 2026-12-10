import { randomUUID } from 'node:crypto';
import {
  type AnyColumn,
  and,
  asc,
  eq,
  inArray,
  isNull,
  lt,
  lte,
  or,
  type SQL,
  sql,
} from 'drizzle-orm';
import { z } from 'zod';
import type { ProviderId } from '@/capture/turn';
import { aclOf, type Partage } from '@/lib/documents';
import type { TenantContext } from '@/server/auth/tenant-context';
import { users } from '@/server/db/schema/auth';
import { connections } from '@/server/db/schema/connections';
import { withTenant } from '@/server/db/with-tenant';
import { logError } from '@/server/log';
import { decryptSecret, encryptSecret } from './crypto';
import type { ConnectionRef } from './ingest-items';

export type ConnectionStatus = 'active' | 'paused' | 'error';

// Ce que voit l'interface : jamais le secret, seulement ses 4 derniers caractères.
export type ConnectionView = {
  id: string;
  provider: ProviderId;
  label: string;
  config: Record<string, unknown>;
  secretHint: string;
  status: ConnectionStatus;
  since: Date;
  nextSyncAt: Date | null;
  lastSyncAt: Date | null;
  lastError: string | null;
  itemsSynced: number;
  createdBy: { id: string; name: string };
  createdAt: Date;
  canManage: boolean; // pause, suppression : créateur ou administrateur
  isCreator: boolean; // clé, reconnexion : créateur seul (le secret est celui de son compte)
  creatorLeft: boolean; // le créateur n'est plus membre : la relève saute la connexion
  partage: Partage | null; // qui voit ce qu'elle relève (0056) ; nul : le choix de l'outil (catalogue, privateRaw)
};

// Configuration fusionnée, secrets compris : réservée à la relève et au test de la connexion.
export type LoadedConnection = ConnectionRef & {
  config: Record<string, unknown>;
  cursor: string | null;
  since: Date;
  lockedAt: string; // heure de la réservation, en texte : la microseconde se compare telle quelle
};

export type SyncOutcome =
  | { kind: 'ok'; again: 'soon' | 'later' | 'office' }
  | { kind: 'auth_error'; message: string }
  | { kind: 'error'; message: string; again?: 'office' };

const LAST_ERROR_MAX = 300;
const SecretsSchema = z.record(z.string(), z.unknown());

// Les données associées lient le secret à sa ligne : recopié ailleurs, il ne se déchiffre plus.
const aadOf = (tenantId: string, connectionId: string) => `${tenantId}:${connectionId}`;

// Texte coupé par caractères (et non par unités UTF-16) : Postgres compte les caractères.
const cut = (text: string, max: number) => Array.from(text).slice(0, max).join('');

// Décision D4 : les champs secrets sont chiffrés ensemble, les autres restent lisibles.
function sealSecrets(
  config: Record<string, unknown>,
  secretFields: readonly string[],
  aad: string,
): { secret: string; secretHint: string } {
  const secrets: Record<string, unknown> = {};
  for (const name of secretFields) if (name in config) secrets[name] = config[name];
  const first = secretFields[0];
  const hint = first === undefined ? '' : String(config[first] ?? '');
  return {
    secret: encryptSecret(JSON.stringify(secrets), aad),
    secretHint: Array.from(hint).slice(-4).join(''),
  };
}

function openConfig(config: Record<string, unknown>, secretFields: readonly string[]) {
  return Object.fromEntries(
    Object.entries(config).filter(([name]) => !secretFields.includes(name)),
  );
}

// Une pause demandée pendant un passage ou un remplacement de clé l'emporte : la valeur de
// la colonne reste celle de la pause.
const unlessPaused = (value: SQL | AnyColumn, whenPaused: SQL | AnyColumn) =>
  sql`case when ${connections.status} = 'paused' then ${whenPaused} else ${value} end`;

const NO_DATE = sql`null::timestamptz`;

// Seuls le créateur et les administrateurs (owner, admin) de l'organisation mettent en pause ou
// suppriment une connexion : sinon un membre pourrait supprimer l'Outlook d'un autre. Better Auth
// peut ranger plusieurs rôles séparés par des virgules.
const manageable = (ctx: TenantContext) =>
  sql`(${connections.createdBy} = ${ctx.userId} or exists (
    select 1 from member
    where "userId" = ${ctx.userId} and "organizationId" = ${ctx.tenantId}
      and string_to_array(role, ',') && array['owner', 'admin']))`;

// La clé et les jetons sont ceux du compte du créateur : un administrateur qui les remplace (ou
// « Reconnecte ») y mettrait son propre compte, et la connexion lirait avec ses droits à lui. Le
// renouvellement des jetons passe aussi par ici : la relève travaille au nom du créateur (queue.ts).
const createdByMe = (ctx: TenantContext) => eq(connections.createdBy, ctx.userId);

// La relève travaille au nom du créateur : parti de l'organisation, elle saute sa connexion
// (connector_syncs_due).
const creatorIsMember = sql`exists (
  select 1 from member
  where "userId" = ${connections.createdBy} and "organizationId" = ${connections.tenantId})`;

// Le message de `JSON.parse` peut citer le texte lu : on n'en garde rien.
function parseSecrets(plain: string): Record<string, unknown> {
  try {
    return SecretsSchema.parse(JSON.parse(plain));
  } catch {
    throw new Error('Secret illisible');
  }
}

export async function createConnection(
  ctx: TenantContext,
  input: {
    provider: ProviderId;
    label: string;
    config: Record<string, unknown>;
    secretFields: readonly string[];
    since: Date;
  },
): Promise<string> {
  const id = randomUUID();
  const sealed = sealSecrets(input.config, input.secretFields, aadOf(ctx.tenantId, id));
  await withTenant(ctx, (tx) =>
    tx.insert(connections).values({
      id,
      tenantId: ctx.tenantId,
      createdBy: ctx.userId,
      provider: input.provider,
      label: input.label,
      config: openConfig(input.config, input.secretFields),
      ...sealed,
      since: input.since,
      nextSyncAt: sql`now()`,
      acl: [ctx.tenantId],
    }),
  );
  return id;
}

// Aucune colonne `secret` ici : la liste est écrite champ par champ. Les dépôts d'équipe confirmés (décision D) disent
// ce que le compte GitHub de l'auteur peut lire : la page les enverrait au navigateur de chacun, seul l'auteur les reçoit.
export async function listConnections(ctx: TenantContext): Promise<ConnectionView[]> {
  const rows = await withTenant(ctx, (tx) =>
    tx
      .select({
        id: connections.id,
        provider: connections.provider,
        label: connections.label,
        config: sql<
          Record<string, unknown>
        >`case when ${createdByMe(ctx)} then ${connections.config}
          else ${connections.config} - 'depots_confirmes' end`.mapWith(connections.config),
        secretHint: connections.secretHint,
        status: connections.status,
        since: connections.since,
        nextSyncAt: connections.nextSyncAt,
        lastSyncAt: connections.lastSyncAt,
        lastError: connections.lastError,
        itemsSynced: connections.itemsSynced,
        createdAt: connections.createdAt,
        creatorId: users.id,
        creatorName: users.name,
        canManage: sql<boolean>`${manageable(ctx)}`,
        isCreator: sql<boolean>`${createdByMe(ctx)}`,
        creatorLeft: sql<boolean>`not ${creatorIsMember}`,
        partage: sql<Partage | null>`case when ${connections.partage} is null then null
          when ${connections.partage} = array[${connections.tenantId}] then 'equipe'
          when cardinality(${connections.partage}) = 1 then 'moi'
          else (${connections.partage})[2]::text end`,
      })
      .from(connections)
      .innerJoin(users, eq(users.id, connections.createdBy))
      .orderBy(asc(connections.createdAt), asc(connections.id)),
  );
  return rows.map(({ creatorId, creatorName, ...view }) => ({
    ...view,
    createdBy: { id: creatorId, name: creatorName },
  }));
}

// Une clé remplacée ou une reconnexion relance la connexion tout de suite (sauf en pause), et reprend
// la réservation d'une relève en cours : partie avec l'ancien secret, elle n'écrit plus rien, pas même
// son échec (finishSync, stillOurs). La relève suivante part du dernier curseur enregistré.
const RESTART = {
  status: unlessPaused(sql`'active'::text`, connections.status),
  lastError: unlessPaused(sql`null::text`, connections.lastError),
  nextSyncAt: unlessPaused(sql`now()`, NO_DATE),
  syncLockAt: NO_DATE,
  lastSyncStartedAt: NO_DATE,
};

// `config` porte tous les champs secrets de l'outil ; les champs ouverts ne sont pas réécrits.
// C'est le remède à « rejected the key » : la connexion repart tout de suite, sauf si elle est en pause.
export async function replaceConnectionSecret(
  ctx: TenantContext,
  id: string,
  config: Record<string, unknown>,
  secretFields: readonly string[],
): Promise<boolean> {
  const sealed = sealSecrets(config, secretFields, aadOf(ctx.tenantId, id));
  const rows = await withTenant(ctx, (tx) =>
    tx
      .update(connections)
      .set({ ...sealed, ...RESTART, updatedAt: sql`now()` })
      .where(and(eq(connections.id, id), createdByMe(ctx)))
      .returning({ id: connections.id }),
  );
  return rows.length > 0;
}

// Jetons d'une connexion OAuth (renouvellement ou « Reconnecter »). Réécrit `config` (champs ouverts :
// authMode, expiresAt, ceux de toConfig), le secret et son indice. Avec `reconnect`, la connexion
// repart tout de suite comme après un remplacement de clé (sauf en pause) ; sans, le statut,
// l'échéance et la réservation ne bougent pas. Jamais par `replaceConnectionSecret`, qui ne
// réécrit pas les champs ouverts.
// Un renouvellement (`renewedFrom` : le jeton de rafraîchissement dont il est parti) n'écrit que si
// la base porte encore ce jeton : un « Reconnecter » pendant le renouvellement a mis des jetons plus
// récents, qui restent. La ligne est verrouillée entre la lecture et l'écriture.
export async function saveOAuthTokens(
  ctx: TenantContext,
  id: string,
  config: Record<string, unknown>,
  secretFields: readonly string[],
  options: { reconnect: true } | { reconnect: false; renewedFrom: string },
): Promise<boolean> {
  const sealed = sealSecrets(config, secretFields, aadOf(ctx.tenantId, id));
  const restart = options.reconnect ? RESTART : {};
  const mine = and(eq(connections.id, id), createdByMe(ctx));
  const rows = await withTenant(ctx, async (tx) => {
    if (!options.reconnect) {
      const [row] = await tx
        .select({ secret: connections.secret })
        .from(connections)
        .where(mine)
        .for('update');
      const stored = row && parseSecrets(decryptSecret(row.secret, aadOf(ctx.tenantId, id)));
      if (stored?.refreshToken !== options.renewedFrom) return [];
    }
    return tx
      .update(connections)
      .set({
        ...sealed,
        config: openConfig(config, secretFields),
        ...restart,
        updatedAt: sql`now()`,
      })
      .where(mine)
      .returning({ id: connections.id });
  });
  return rows.length > 0;
}

export async function setConnectionPaused(
  ctx: TenantContext,
  id: string,
  paused: boolean,
): Promise<boolean> {
  const rows = await withTenant(ctx, (tx) =>
    tx
      .update(connections)
      .set(
        paused
          ? { status: 'paused', nextSyncAt: null, updatedAt: sql`now()` }
          : { status: 'active', nextSyncAt: sql`now()`, updatedAt: sql`now()` },
      )
      .where(
        and(
          eq(connections.id, id),
          manageable(ctx),
          paused ? undefined : eq(connections.status, 'paused'),
        ),
      )
      .returning({ id: connections.id }),
  );
  return rows.length > 0;
}

// Une connexion en pause n'a pas d'échéance : « Synchroniser maintenant » ne la réveille pas. Le
// statut ne bouge pas : une erreur reste affichée jusqu'à ce que le passage dise si elle est réglée. Tout membre
// peut le demander (décision du deuxième jet), mais chaque passage se paie (crédits Pipedream, quotas de l'outil) :
// pour la connexion d'un autre, pas plus d'un passage par SYNC_NOW_SPACING. Qui peut la mettre en pause (son créateur,
// un propriétaire, un administrateur) n'attend pas : il vient peut-être de réparer sa clé.
export const SYNC_NOW_SPACING = '15 minutes';
export async function requestSyncNow(ctx: TenantContext, id: string): Promise<boolean> {
  const rows = await withTenant(ctx, (tx) =>
    tx
      .update(connections)
      .set({ nextSyncAt: sql`now()`, updatedAt: sql`now()` })
      .where(
        and(
          eq(connections.id, id),
          inArray(connections.status, ['active', 'error']),
          creatorIsMember,
          sql`(${manageable(ctx)} or ${connections.lastSyncAt} is null
               or ${connections.lastSyncAt} < now() - ${SYNC_NOW_SPACING}::interval)`,
        ),
      )
      .returning({ id: connections.id }),
  );
  return rows.length > 0;
}

// Le créateur choisit qui voit ce que la connexion relève, et tout ce qu'elle a déjà relevé suit (partager_connexion).
// Faux pour un autre membre, pour un groupe d'une autre organisation, pour GitHub (la fin de chaque relève y remet
// l'accès que donnent les dépôts d'équipe, aligner_sources_github, 0048) et pour Teams et Teams Chat (les membres de
// chaque conversation ou canal décident, 0097).
export async function shareConnection(
  ctx: TenantContext,
  id: string,
  partage: Partage,
): Promise<boolean> {
  const acl = `{${aclOf(ctx, partage).join(',')}}`;
  const { rows } = await withTenant(ctx, (tx) =>
    tx.execute<{ shared: boolean }>(
      sql`select partager_connexion(${id}, ${acl}::uuid[]) as shared
           where not exists (select 1 from connections
                              where id = ${id} and provider in ('github', 'teams', 'teamschats'))`,
    ),
  );
  return rows[0]?.shared === true;
}

// Les sources déjà captées restent : leur `connection_id` passe à nul (clé étrangère).
export async function deleteConnection(ctx: TenantContext, id: string): Promise<boolean> {
  const rows = await withTenant(ctx, (tx) =>
    tx
      .delete(connections)
      .where(and(eq(connections.id, id), manageable(ctx)))
      .returning({ id: connections.id }),
  );
  return rows.length > 0;
}

// La configuration déchiffrée d'une connexion qu'on peut supprimer, même en pause ou branchée par un autre membre :
// de quoi retirer chez l'outil, juste avant la suppression, ce que Leon y a créé (l'alerte de Fathom). Côté serveur
// seulement ; nulle si la connexion n'existe pas ou n'est pas gérable. Un secret illisible lève, sans le secret.
export async function loadManageableConfig(
  ctx: TenantContext,
  id: string,
): Promise<Record<string, unknown> | null> {
  const [row] = await withTenant(ctx, (tx) =>
    tx
      .select({ config: connections.config, secret: connections.secret })
      .from(connections)
      .where(and(eq(connections.id, id), manageable(ctx))),
  );
  if (!row) return null;
  return { ...row.config, ...parseSecrets(decryptSecret(row.secret, aadOf(ctx.tenantId, id))) };
}

// Les connexions d'un outil que l'utilisateur a branchées lui-même, secrets compris : un outil de la
// discussion lit en direct avec SON compte, jamais avec celui d'un autre membre (spec GitHub, décision 3).
// Une connexion en pause est écartée : la pause vaut aussi pour la lecture en direct. Une connexion au
// secret illisible (clé changée, connexion de démo sans jeton) est écartée seule et journalisée, sans le
// secret : sinon elle retirait l'outil entier, et toute la discussion tombait (agent.ts liste les outils).
export async function loadMyConnections(
  ctx: TenantContext,
  provider: ProviderId,
): Promise<Array<Pick<LoadedConnection, 'id' | 'provider' | 'config'> & { label: string }>> {
  const rows = await withTenant(ctx, (tx) =>
    tx
      .select({
        id: connections.id,
        provider: connections.provider,
        label: connections.label,
        config: connections.config,
        secret: connections.secret,
      })
      .from(connections)
      .where(
        and(
          eq(connections.provider, provider),
          createdByMe(ctx),
          inArray(connections.status, ['active', 'error']),
        ),
      )
      .orderBy(asc(connections.createdAt)),
  );
  return rows.flatMap(({ secret, config, ...row }) => {
    try {
      const secrets = parseSecrets(decryptSecret(secret, aadOf(ctx.tenantId, row.id)));
      return [{ ...row, config: { ...config, ...secrets } }];
    } catch (error) {
      if (!(error instanceof Error && error.message === 'Secret illisible')) throw error;
      logError('connector.unreadable_secret', error, { provider, connectionId: row.id });
      return [];
    }
  });
}

// Réservées à la relève ------------------------------------------------------------------------

// La réservation est posée : la relève la libère par `finishSync`, avec `lockedAt`.
export class UnreadableSecretError extends Error {
  override name = 'UnreadableSecretError';
  constructor(readonly lockedAt: string) {
    super('Secret illisible');
  }
}

// Une réservation de plus de 30 minutes sans nouvelle page est réputée abandonnée. Le secret est
// déchiffré après la validation de la réservation : une clé illisible laisse la réservation posée,
// `finishSync` la libère. L'erreur de déchiffrement remonte, sans le secret (UnreadableSecretError).
// `lockedAt` (= `last_sync_started_at`, posée ici seulement) dit à qui est la réservation : une
// relève qui l'a perdue n'écrit plus rien.
export async function claimConnection(
  ctx: TenantContext,
  id: string,
): Promise<LoadedConnection | null> {
  const [row] = await withTenant(ctx, (tx) =>
    tx
      .update(connections)
      .set({ syncLockAt: sql`now()`, lastSyncStartedAt: sql`now()`, updatedAt: sql`now()` })
      .where(
        and(
          eq(connections.id, id),
          inArray(connections.status, ['active', 'error']),
          lte(connections.nextSyncAt, sql`now()`),
          or(
            isNull(connections.syncLockAt),
            lt(connections.syncLockAt, sql`now() - interval '30 minutes'`),
          ),
        ),
      )
      .returning({
        id: connections.id,
        provider: connections.provider,
        createdBy: connections.createdBy,
        config: connections.config,
        secret: connections.secret,
        cursor: connections.cursor,
        since: connections.since,
        lockedAt: sql<string>`${connections.lastSyncStartedAt}::text`,
      }),
  );
  if (!row) return null;
  const { secret, config, ...loaded } = row;
  let secrets: Record<string, unknown>;
  try {
    secrets = parseSecrets(decryptSecret(secret, aadOf(ctx.tenantId, id)));
  } catch (error) {
    if (error instanceof Error && error.message === 'Secret illisible')
      throw new UnreadableSecretError(row.lockedAt);
    throw error;
  }
  return { ...loaded, config: { ...config, ...secrets } };
}

const stillOurs = (id: string, lockedAt: string) =>
  and(eq(connections.id, id), sql`${connections.lastSyncStartedAt} = ${lockedAt}::timestamptz`);

// Chaque page enregistrée rafraîchit la réservation. false : une autre relève l'a reprise, celle-ci
// s'arrête. `depotsConfirmes` (GitHub, décision D) remplace `config.depots_confirmes` :
// `[{ depot, confirme_le }]`, datés de cet enregistrement ; T14 n'en croit que les récents.
export async function saveSyncProgress(
  ctx: TenantContext,
  id: string,
  lockedAt: string,
  cursor: string,
  itemsAdded: number,
  depotsConfirmes?: string[],
): Promise<boolean> {
  const confirme_le = new Date().toISOString();
  const confirmed = depotsConfirmes?.map((depot) => ({ depot, confirme_le }));
  const rows = await withTenant(ctx, (tx) =>
    tx
      .update(connections)
      .set({
        cursor,
        config: confirmed
          ? sql`${connections.config} || jsonb_build_object('depots_confirmes', ${JSON.stringify(confirmed)}::jsonb)`
          : undefined,
        itemsSynced: sql`${connections.itemsSynced} + ${itemsAdded}`,
        syncLockAt: sql`now()`,
        updatedAt: sql`now()`,
      })
      .where(stillOurs(id, lockedAt))
      .returning({ id: connections.id }),
  );
  return rows.length > 0;
}

// Audit 5 n° 2 : l'identifiant stable du compte (`accountKey`, voir oauth-routes.ts), donné une fois à une
// connexion qui n'en a pas encore (`null` : l'outil n'en rend pas, on ne redemande plus). Sans effet si une
// autre relève a repris la réservation, ou si un « Reconnecter » l'a posé entre-temps.
export async function saveAccountKey(
  ctx: TenantContext,
  id: string,
  lockedAt: string,
  accountKey: string | null,
): Promise<void> {
  await withTenant(ctx, (tx) =>
    tx
      .update(connections)
      .set({
        config: sql`${connections.config} || jsonb_build_object('accountKey', ${accountKey}::text)`,
        updatedAt: sql`now()`,
      })
      .where(
        and(stillOurs(id, lockedAt), sql`not jsonb_exists(${connections.config}, 'accountKey')`),
      ),
  );
}

// Le serveur s'arrête en plein passage : la connexion, encore due, est rendue pour que le suivant la reprenne sans
// attendre les trente minutes de la réservation. `lastSyncStartedAt` change : le passage, qui tourne jusqu'au bout de
// l'arrêt, ne la reprend pas à sa page suivante (stillOurs).
export async function releaseConnection(
  ctx: TenantContext,
  id: string,
  lockedAt: string,
): Promise<void> {
  await withTenant(ctx, (tx) =>
    tx
      .update(connections)
      .set({ syncLockAt: null, lastSyncStartedAt: sql`now()` })
      .where(stillOurs(id, lockedAt)),
  );
}

// Le prochain créneau de bureau, heure de Paris : 8 h, 11 h, 14 h ou 17 h, le jour même ou le lendemain.
// Rien la nuit : une relève par Pipedream est payée à la requête (docs/etudes/pipedream-2026-10).
const OFFICE_HOURS = sql`(select min(slot) from (
    select (date_trunc('day', now() at time zone 'Europe/Paris') + day * interval '1 day'
      + hour * interval '1 hour') at time zone 'Europe/Paris' as slot
    from generate_series(0, 1) as day, unnest(array[8, 11, 14, 17]) as hour) as slots
  where slot > now())`;

const NEXT_SYNC = {
  soon: sql`now() + interval '1 minute'`,
  later: sql`now() + interval '15 minutes'`,
  office: OFFICE_HOURS,
  retry: sql`now() + interval '1 hour'`,
  never: NO_DATE,
};

function outcomeColumns(outcome: SyncOutcome) {
  if (outcome.kind === 'ok') {
    return { status: 'active', nextSync: NEXT_SYNC[outcome.again], lastError: null };
  }
  let nextSync = NEXT_SYNC.retry;
  if (outcome.kind === 'auth_error') nextSync = NEXT_SYNC.never;
  else if (outcome.again === 'office') nextSync = NEXT_SYNC.office;
  return { status: 'error', nextSync, lastError: cut(outcome.message, LAST_ERROR_MAX) };
}

// « Synchroniser maintenant » (ou une clé remplacée, une reprise) pendant le passage pose une
// échéance après `last_sync_started_at` : elle est gardée au lieu d'être écrasée.
const requestedDuringSync = (nextSync: SQL) =>
  sql`case when ${connections.nextSyncAt} > ${connections.lastSyncStartedAt}
    then ${connections.nextSyncAt} else ${nextSync} end`;

// Sans effet si une autre relève a repris la réservation : c'est elle qui finira.
export async function finishSync(
  ctx: TenantContext,
  id: string,
  lockedAt: string,
  outcome: SyncOutcome,
): Promise<void> {
  const { status, nextSync, lastError } = outcomeColumns(outcome);
  await withTenant(ctx, (tx) =>
    tx
      .update(connections)
      .set({
        status: unlessPaused(sql`${status}::text`, connections.status),
        nextSyncAt: unlessPaused(requestedDuringSync(nextSync), NO_DATE),
        lastError,
        lastSyncAt: outcome.kind === 'ok' ? sql`now()` : undefined,
        syncLockAt: null,
        updatedAt: sql`now()`,
      })
      .where(stillOurs(id, lockedAt)),
  );
}
