import { ViewerProfileSchema } from '../../src/capture/api-contract';
import { getMe, postIngest } from './api';
import type { Site } from './exchange';
import {
  countPending,
  flushOutbox,
  forgetOutboxOnTokenChange,
  noteAccount,
  type OutboxAccount,
} from './outbox';
import {
  type CaptureStatus,
  canCapture,
  type KeyValueStore,
  loadSettings,
  refreshAccount,
  saveStatus,
} from './settings';

// Compte du jeton selon /me, collé ou non : noté pour le tampon et pour l'affichage ; null si la réponse est illisible.
async function accountOf(
  store: KeyValueStore,
  response: Response,
  token: string,
): Promise<OutboxAccount | null> {
  const me = ViewerProfileSchema.safeParse(await response.json().catch(() => null));
  if (!me.success) return null;
  const { userId, tenantId, organizationName, email } = me.data;
  await noteAccount(store, token, { userId, tenantId });
  await refreshAccount(store, token, { space: organizationName, email });
  return { userId, tenantId };
}

// Tampon vide : rien à envoyer, on vérifie quand même que le jeton est accepté.
async function probeConnection(
  store: KeyValueStore,
  token: string,
): Promise<CaptureStatus['connection']> {
  try {
    const response = await getMe(token);
    if (response.ok) {
      await accountOf(store, response, token);
      return 'connected';
    }
    return response.status === 401 ? 'unauthorized' : 'unreachable';
  } catch {
    return 'unreachable';
  }
}

// Un envoi de l'arrière-plan, qui les met en file : un seul à la fois.
export async function flush(store: KeyValueStore): Promise<void> {
  const settings = await loadSettings(store);
  const { token } = settings;
  // L'état ne vaut que pour ce jeton. Changé pendant l'envoi (« Se connecter »), l'envoi suivant, déjà en file, écrit
  // celui du nouveau.
  const note = async (connection: CaptureStatus['connection']): Promise<void> => {
    const pending = await countPending(store);
    // Un serveur qui ne répond pas ne lève pas un refus : sinon la lecture des pages, que ce refus coupe (bridge.ts),
    // reprendrait à la première coupure de réseau. Seuls Leon qui accepte le jeton ou un autre jeton le lèvent. Le
    // refus est relu sous le verrou de l'état : lu avant, il pouvait être celui d'un jeton remplacé entre-temps.
    await saveStatus(
      store,
      (previous) => ({
        connection:
          connection === 'unreachable' && previous.connection === 'unauthorized'
            ? 'unauthorized'
            : connection,
        pending,
      }),
      token,
    );
  };
  // Tout envoi passe ici, après le changement de jeton : rien de l'ancien tampon ne part avec le nouveau. Seul un refus
  // du jeton tranche sans compte ; une panne passagère laisse la décision à l'envoi suivant.
  const settled = await forgetOutboxOnTokenChange(store, token, async (next) => {
    const response = await getMe(next).catch(() => null);
    if (response?.ok) return accountOf(store, response, next);
    return response?.status === 401 ? null : undefined;
  });
  if (!settled) return note('unreachable');
  if (token === null) return note('not_configured');
  // Pause et sites coupés valent aussi pour ce qui attend déjà en tampon (les tampons ne contiennent que des sites de capture).
  const sent = await flushOutbox(store, token, postIngest, (payload) =>
    canCapture(settings, payload.source.kind as Site),
  );
  return note(sent === 'unknown' ? await probeConnection(store, token) : sent);
}
