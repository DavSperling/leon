import { z } from 'zod';
import type { ViewerProfile } from '../../src/capture/api-contract';
import { type IngestPayload, IngestPayloadSchema } from '../../src/capture/turn';
import type { CaptureStatus, KeyValueStore } from './settings';

export const OUTBOX_KEY = 'leon.outbox';
export const OUTBOX_MAX = 500;
// storage.local est plafonné (10 Mo dans Chrome, 5 Mo avant la version 114) : au-delà, l'écriture échoue et la
// capture est perdue sans un mot. On reste en dessous ; les plus anciens sortent, comme au plafond en nombre.
export const OUTBOX_MAX_BYTES = 4 * 1024 * 1024;
// Échanges sortis du tampon sans avoir été envoyés, par raison : un total qui ne fait que croître, écrit par le
// seul service worker. La popup note ce qu'elle a déjà montré (DROPPED_SEEN_KEY) et dit la différence : aucune
// des deux ne réécrit ce que l'autre écrit, une perte comptée pendant que la popup lit n'est pas effacée.
export const DROPPED_KEY = 'leon.dropped';
export const DROPPED_SEEN_KEY = 'leon.dropped-seen';
// full : tampon plein ; refused : charge refusée pour toujours par le serveur (400, 413) ;
// token : en attente quand le jeton a été retiré ou a changé de compte, ou captés par une version d'avant la marque et
// non adoptés (forgetOutboxOnTokenChange).
export type DropReason = 'full' | 'refused' | 'token';
export type DroppedCounts = Partial<Record<DropReason, number>>;

// Comme hashApiToken côté serveur, et la CLI (src/cli/login.ts).
export async function sha256Hex(text: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
}

const OutboxItemSchema = z.object({
  id: z.string(),
  payload: IngestPayloadSchema,
  createdAt: z.string(),
  // L'empreinte du jeton qui l'a capté, jamais le jeton (pas de copie de plus du secret) : l'élément ne part qu'avec ce
  // jeton. Un élément d'une version d'avant la marque n'en a pas : il ne part qu'une fois adopté par
  // forgetOutboxOnTokenChange.
  owner: z.string().nullable().default(null),
});
export type OutboxItem = z.infer<typeof OutboxItemSchema>;

async function loadOutbox(store: KeyValueStore): Promise<OutboxItem[]> {
  return z.array(OutboxItemSchema).parse((await store.get(OUTBOX_KEY)) ?? []);
}

export async function countPending(store: KeyValueStore): Promise<number> {
  return (await loadOutbox(store)).length;
}

const byteSize = (item: OutboxItem) => new TextEncoder().encode(JSON.stringify(item)).length;

export async function enqueuePayload(
  store: KeyValueStore,
  token: string,
  payload: IngestPayload,
): Promise<void> {
  const item: OutboxItem = {
    id: crypto.randomUUID(),
    payload,
    createdAt: new Date().toISOString(),
    owner: await sha256Hex(token),
  };
  const all = [...(await loadOutbox(store)), item];
  // Un échange plus gros que tout le tampon n'y entre pas, sans pousser les autres dehors.
  const kept =
    byteSize(item) > OUTBOX_MAX_BYTES ? all.slice(-OUTBOX_MAX - 1, -1) : all.slice(-OUTBOX_MAX);
  const sizes = kept.map(byteSize);
  let bytes = sizes.reduce((sum, size) => sum + size, 0);
  let first = 0;
  while (bytes > OUTBOX_MAX_BYTES) bytes -= sizes[first++] ?? 0;
  await store.set(OUTBOX_KEY, kept.slice(first));
  const dropped = all.length - (kept.length - first);
  await addDropped(store, 'full', dropped);
}

const count = z.number().int().nonnegative().optional().catch(undefined);
const DroppedSchema = z
  .union([
    // Avant les raisons, un seul nombre : celui du tampon plein.
    z.number().transform((full) => ({ full })),
    z.object({ full: count, refused: count, token: count }),
  ])
  .catch({});

async function readCounts(store: KeyValueStore, key: string): Promise<DroppedCounts> {
  const counts = DroppedSchema.parse(await store.get(key));
  return Object.fromEntries(Object.entries(counts).filter(([, n]) => n !== undefined && n > 0));
}

async function addDropped(store: KeyValueStore, reason: DropReason, n: number): Promise<void> {
  if (n <= 0) return;
  const counts = await readCounts(store, DROPPED_KEY);
  await store.set(DROPPED_KEY, { ...counts, [reason]: (counts[reason] ?? 0) + n });
}

// Les échanges perdus depuis la dernière lecture, par raison (la popup les dit une fois).
export async function takeDropped(store: KeyValueStore): Promise<DroppedCounts> {
  const total = await readCounts(store, DROPPED_KEY);
  const seen = await readCounts(store, DROPPED_SEEN_KEY);
  const fresh = Object.fromEntries(
    Object.entries(total)
      .map(([reason, n = 0]) => [reason, n - (seen[reason as DropReason] ?? 0)] as const)
      .filter(([, n]) => n > 0),
  );
  if (Object.keys(fresh).length > 0) await store.set(DROPPED_SEEN_KEY, total);
  return fresh;
}

// L'empreinte du jeton de la dernière décision sur le tampon (celui du dernier envoi). Comme les éléments, les deux
// notes du tampon ne gardent que l'empreinte : le jeton ne vit que dans les réglages, et « Se déconnecter » l'efface
// de partout.
export const OUTBOX_TOKEN_KEY = 'leon.outbox-token';
// Compte d'un jeton (utilisateur et organisation, avec l'empreinte du jeton), noté à chaque /me réussi. La clé garde son
// nom d'avant le compte.
export const OUTBOX_ACCOUNT_KEY = 'leon.outbox-org';
export type OutboxAccount = Pick<ViewerProfile, 'userId' | 'tenantId'>;
const OwnerSchema = z.string().nullable().catch(null);
const NotedAccountSchema = z
  .object({ owner: z.string(), userId: z.string(), tenantId: z.string() })
  .nullable()
  .catch(null);

export async function noteAccount(
  store: KeyValueStore,
  token: string,
  { userId, tenantId }: OutboxAccount,
): Promise<void> {
  await store.set(OUTBOX_ACCOUNT_KEY, { owner: await sha256Hex(token), userId, tenantId });
}

// Chaque élément appartient au compte (utilisateur et organisation) du jeton qui l'a capté. Quand le jeton change
// (autre jeton, ou jeton retiré), ceux de l'ancien jeton passent au nouveau s'il est du même compte (`accountOf` le
// demande au serveur ; null si inconnu ou jeton refusé) : après un 401, le même compte reconnecté envoie les siens.
// Sinon ils sont vidés et comptés comme perte, pour ne partir vers aucun autre compte, même du même espace. Ceux du
// jeton actuel restent. Ceux de tout autre jeton (un compte passé par là pendant une panne, inconnu) sont vidés et
// comptés. Ceux d'avant la marque sont adoptés par le jeton actuel quand cette version l'avait noté (en clair) comme
// celui du dernier envoi : on refait ce qu'elle aurait envoyé, même si elle a pu y mêler deux comptes du même espace.
// Cela n'arrive qu'une fois, la note devenant l'empreinte ; dans tous les autres cas, ils sont vidés et comptés.
// Sur une panne passagère (`accountOf` rend undefined), rien n'est tranché : le tampon reste, l'ancien jeton reste
// noté et la fonction rend false ; l'appelant n'envoie rien et réessaie plus tard. Rien ne fuit entre-temps :
// flushOutbox n'envoie un élément qu'avec son propre jeton.
export async function forgetOutboxOnTokenChange(
  store: KeyValueStore,
  token: string | null,
  accountOf: (token: string) => Promise<OutboxAccount | null | undefined>,
): Promise<boolean> {
  const owner = token === null ? null : await sha256Hex(token);
  const storedOwner = await store.get(OUTBOX_TOKEN_KEY);
  const previous = OwnerSchema.parse(storedOwner);
  const storedNote = await store.get(OUTBOX_ACCOUNT_KEY);
  const noted = NotedAccountSchema.parse(storedNote);
  // Une version d'avant l'empreinte notait ici le jeton lui-même : effacé, même si le jeton n'a pas changé.
  if (noted === null && storedNote != null) await store.set(OUTBOX_ACCOUNT_KEY, null);
  let adopted: string | null = null;
  if (previous !== owner) {
    const before = noted !== null && noted.owner === previous ? noted : null;
    const after = before !== null && token !== null ? await accountOf(token) : null;
    if (after === undefined) return false;
    if (
      before !== null &&
      after !== null &&
      token !== null &&
      after.userId === before.userId &&
      after.tenantId === before.tenantId
    ) {
      await noteAccount(store, token, after);
      adopted = before.owner;
    }
  }
  const legacy = token !== null && storedOwner === token;
  const items = await loadOutbox(store);
  const kept = items.flatMap((item) => {
    if (owner !== null && item.owner === owner) return [item];
    if (legacy && item.owner === null) return [{ ...item, owner }];
    return adopted !== null && item.owner === adopted ? [{ ...item, owner }] : [];
  });
  if (legacy || adopted !== null || kept.length < items.length) {
    await addDropped(store, 'token', items.length - kept.length);
    await store.set(OUTBOX_KEY, kept);
  }
  // Comparée à la valeur lue telle quelle : celle d'une version d'avant (le jeton lui-même) est toujours écrasée.
  if (storedOwner !== owner) await store.set(OUTBOX_TOKEN_KEY, owner);
  return true;
}

// 'stop' : on garde l'élément et on arrête ; 'drop' : charge définitivement refusée (400, 413), on passe à la suivante.
function outcomeOf(status: number | null): 'sent' | 'drop' | 'stop' {
  if (status !== null && status >= 200 && status < 300) return 'sent';
  if (status === 400 || status === 413) return 'drop';
  return 'stop';
}

// Envoie avec `token`, dans l'ordre d'arrivée, les éléments que ce jeton a captés et que `shouldSend` autorise (pause,
// site coupé) ; les autres restent en tampon. Sur tout autre échec, les éléments restent et l'alarme réessaie.
// L'appelant ne lance qu'un envoi à la fois (le service worker les met en file).
export async function flushOutbox(
  store: KeyValueStore,
  token: string,
  post: (token: string, payload: IngestPayload) => Promise<Response>,
  shouldSend: (payload: IngestPayload) => boolean,
): Promise<CaptureStatus['connection']> {
  const owner = await sha256Hex(token);
  const items = await loadOutbox(store);
  let connection: CaptureStatus['connection'] = 'unknown';
  const kept: OutboxItem[] = [];
  let stopped = false;
  let refused = 0;
  for (const item of items) {
    if (stopped || item.owner !== owner || !shouldSend(item.payload)) {
      kept.push(item);
      continue;
    }
    const status = await post(token, item.payload).then(
      (response) => response.status,
      () => null,
    );
    if (outcomeOf(status) === 'stop') {
      connection = status === 401 ? 'unauthorized' : 'unreachable';
      stopped = true;
      kept.push(item);
    } else {
      if (outcomeOf(status) === 'drop') refused += 1;
      connection = 'connected';
    }
  }
  await store.set(OUTBOX_KEY, kept);
  await addDropped(store, 'refused', refused);
  return connection;
}
