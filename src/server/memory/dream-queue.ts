import type { PgBoss } from 'pg-boss';
import { z } from 'zod';
import { ensureQueue, getBoss } from '@/server/pipeline/queue';

// Les files du rêve (T60), sur le modèle de celles du point du matin (briefing/queue.ts) : `reve-nuit` est le tic de
// 3 h, `reve-personne` le rêve d'une personne dans une organisation (dream-worker.ts). Ni modèle, ni vecteur.

export const DREAM_QUEUES = { nuit: 'reve-nuit', personne: 'reve-personne' } as const;

// Moins d'une nuit : un tic rejoué la même nuit ne remet personne en file, celui du lendemain si. pg-boss garde la
// fenêtre même pour un job terminé ; elle reste sous deleteAfterSeconds (7 jours par défaut).
export const DREAM_RETRY_SECONDS = 12 * 60 * 60;

// « stately » : un seul job en attente et un seul en cours par (organisation, utilisateur). Une panne de la base est
// reprise trois fois ; une reprise n'écrit rien de plus que les bornes (dream-worker.ts).
const PERSONNE_QUEUE = {
  policy: 'stately',
  retryLimit: 3,
  retryDelay: 60,
  retryBackoff: true,
} as const;
const NUIT_QUEUE = { retryLimit: 2, retryDelay: 300 } as const;

export const DreamJobSchema = z.object({ tenantId: z.uuid(), userId: z.uuid() });
export type DreamJob = z.infer<typeof DreamJobSchema>;

// Sur globalThis : le rechargement à chaud de Next réimporte ce module.
const globalForDream = globalThis as typeof globalThis & { leonDreamBoss?: Promise<PgBoss> };

export function getDreamBoss(): Promise<PgBoss> {
  globalForDream.leonDreamBoss ??= (async () => {
    const boss = await getBoss();
    await ensureQueue(boss, DREAM_QUEUES.nuit, NUIT_QUEUE);
    await ensureQueue(boss, DREAM_QUEUES.personne, PERSONNE_QUEUE);
    return boss;
  })().catch((error) => {
    globalForDream.leonDreamBoss = undefined; // un démarrage raté doit pouvoir être retenté
    throw error;
  });
  return globalForDream.leonDreamBoss;
}

// Rend false quand le rêve de cette personne attend déjà, ou a déjà été mis en file cette nuit.
export async function enqueueDream(job: DreamJob): Promise<boolean> {
  const data = DreamJobSchema.parse(job);
  const boss = await getDreamBoss();
  const id = await boss.send(DREAM_QUEUES.personne, data, {
    singletonKey: `${data.tenantId}:${data.userId}`,
    singletonSeconds: DREAM_RETRY_SECONDS,
  });
  return id !== null;
}
