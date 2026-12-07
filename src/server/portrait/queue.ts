import type { PgBoss } from 'pg-boss';
import { z } from 'zod';
import { ensureQueue, getBoss } from '@/server/pipeline/queue';

// La file qui construit la fiche d'une personne (worker.ts), sur le modèle de `apropos-proposer` (briefing/queue.ts) :
// « stately », clé (organisation, personne), donc une seule construction en attente et une seule en cours par
// personne. Un échec (modèle, base) est repris deux fois, de plus en plus tard. Deux choses y mettent un travail : le
// bouton « Construire ma fiche » des réglages (screen.ts), et, une fois par semaine au plus, le passage de ses agents
// quand elle a dit oui à l'un d'eux (enqueueFicheRefresh).

export const FICHE_QUEUE = 'fiche-construire';
const QUEUE = { policy: 'stately', retryLimit: 2, retryDelay: 60, retryBackoff: true } as const;

export const FicheJobSchema = z.object({ tenantId: z.uuid(), userId: z.uuid() });
type FicheJob = z.infer<typeof FicheJobSchema>;

const ficheKey = (job: FicheJob): string => `${job.tenantId}:${job.userId}`;

// Sur globalThis : le rechargement à chaud de Next réimporte ce module.
const globalForFiche = globalThis as typeof globalThis & { leonFicheBoss?: Promise<PgBoss> };

export function getFicheBoss(): Promise<PgBoss> {
  globalForFiche.leonFicheBoss ??= (async () => {
    const boss = await getBoss();
    await ensureQueue(boss, FICHE_QUEUE, QUEUE);
    return boss;
  })().catch((error) => {
    globalForFiche.leonFicheBoss = undefined; // un démarrage raté doit pouvoir être retenté
    throw error;
  });
  return globalForFiche.leonFicheBoss;
}

// Rend false quand une construction de la personne attend déjà (elle le fera).
export async function enqueueFicheBuild(job: FicheJob): Promise<boolean> {
  const data = FicheJobSchema.parse(job);
  const boss = await getFicheBoss();
  return (await boss.send(FICHE_QUEUE, data, { singletonKey: ficheKey(data) })) !== null;
}

// La fiche se refait seule au plus une fois par semaine (enqueueFicheRefresh). pg-boss garde cette fenêtre
// (`singletonSeconds`) même quand le travail est fini : elle ne dépasse pas les sept jours où il garde un travail fini.
export const FICHE_REFRESH_SECONDS = 7 * 24 * 60 * 60;

// La fiche refaite sans qu'elle le demande, au passage de ses agents (brouillons.ts) : ses nouveaux correspondants, le
// tu ou le vous, sa signature. Les lignes qu'elle a corrigées ou retirées n'y bougent pas (fiche.ts), et le modèle n'est
// pas rappelé une fois son rôle écrit (synthese.ts). Rend false quand elle a déjà été refaite cette semaine, ou qu'une
// construction attend déjà.
export async function enqueueFicheRefresh(job: FicheJob): Promise<boolean> {
  const data = FicheJobSchema.parse(job);
  const boss = await getFicheBoss();
  const options = { singletonKey: ficheKey(data), singletonSeconds: FICHE_REFRESH_SECONDS };
  return (await boss.send(FICHE_QUEUE, data, options)) !== null;
}

// Une construction demandée ou en cours : un travail de la personne que la file n'a pas fini (en attente, à reprendre
// ou en cours). La file le sait seule, aucune table ne le redit.
export async function ficheBuildPending(job: FicheJob): Promise<boolean> {
  const boss = await getFicheBoss();
  const jobs = await boss.findJobs(FICHE_QUEUE, { key: ficheKey(job) });
  return jobs.some(({ state }) => state === 'created' || state === 'retry' || state === 'active');
}

// Une construction menée à son terme : pg-boss garde sept jours un travail fini (deleteAfterSeconds).
export async function ficheBuildCompleted(job: FicheJob): Promise<boolean> {
  const boss = await getFicheBoss();
  const jobs = await boss.findJobs(FICHE_QUEUE, { key: ficheKey(job) });
  return jobs.some(({ state }) => state === 'completed');
}
