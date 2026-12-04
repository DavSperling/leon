import type { PgBoss } from 'pg-boss';
import { z } from 'zod';
import { ensureQueue, getBoss } from '@/server/pipeline/queue';

// La file qui lit le site d'une entreprise (worker.ts), donné à l'onboarding. « stately », clé : l'organisation, donc
// une seule lecture en attente par espace. Pas de reprise : un site injoignable le reste quelques secondes plus tard,
// et l'échec est déjà journalisé.

export const WEBSITE_QUEUE = 'site-lire';
const QUEUE = { policy: 'stately', retryLimit: 0 } as const;

export const WebsiteJobSchema = z.object({
  tenantId: z.uuid(),
  userId: z.uuid(),
  url: z.url({ protocol: /^https$/ }),
});
export type WebsiteJob = z.infer<typeof WebsiteJobSchema>;

// Sur globalThis : le rechargement à chaud de Next réimporte ce module.
const globalForWebsite = globalThis as typeof globalThis & { leonWebsiteBoss?: Promise<PgBoss> };

export function getWebsiteBoss(): Promise<PgBoss> {
  globalForWebsite.leonWebsiteBoss ??= (async () => {
    const boss = await getBoss();
    await ensureQueue(boss, WEBSITE_QUEUE, QUEUE);
    return boss;
  })().catch((error) => {
    globalForWebsite.leonWebsiteBoss = undefined; // un démarrage raté doit pouvoir être retenté
    throw error;
  });
  return globalForWebsite.leonWebsiteBoss;
}

export async function enqueueWebsiteRead(job: WebsiteJob): Promise<void> {
  const data = WebsiteJobSchema.parse(job);
  const boss = await getWebsiteBoss();
  await boss.send(WEBSITE_QUEUE, data, { singletonKey: data.tenantId });
}
