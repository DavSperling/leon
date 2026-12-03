import { randomUUID } from 'node:crypto';
import { slugify } from '@/lib/slug';
import { resolveTenantContext } from '@/server/auth/tenant-context';
import { addDocument } from '@/server/documents/documents';
import { logError } from '@/server/log';
import { wakeQueueAfter } from '@/server/pipeline/queue';
import { fetchPage } from './address';
import { pageLinks, pageText } from './html';
import { getWebsiteBoss, WEBSITE_QUEUE, WebsiteJobSchema } from './queue';

// La lecture du site d'une entreprise (queue.ts) : l'accueil et au plus 7 pages qu'il relie, l'une après l'autre,
// rangées comme des documents partagés avec toute l'équipe, dans un dossier au nom du site. L'indexation habituelle
// les rend cherchables et citables ; aucun appel au modèle. Un échec est journalisé, rien de plus : l'onboarding
// n'attend jamais cette lecture.

const LINKED_PAGES_MAX = 7;

export type WebsitePage = { url: URL; title: string; text: string };

export async function readWebsite(
  start: URL,
  load: typeof fetchPage = fetchPage,
): Promise<WebsitePage[]> {
  const home = await load(start);
  if (!home) return [];
  const pages = [{ url: home.url, ...pageText(home.html) }];
  for (const link of pageLinks(home.html, home.url, LINKED_PAGES_MAX)) {
    // Une page en panne n'arrête pas les autres.
    const page = await load(link).catch(() => null);
    if (page) pages.push({ url: page.url, ...pageText(page.html) });
  }
  return pages.filter((page) => page.text !== '');
}

export async function processWebsiteJob(
  data: unknown,
  deps: { load?: typeof fetchPage } = {},
): Promise<void> {
  const job = WebsiteJobSchema.parse(data);
  try {
    const ctx = await resolveTenantContext(job.userId, job.tenantId);
    if (!ctx) return;
    const pages = await readWebsite(new URL(job.url), deps.load);
    // Un dossier neuf à chaque lecture : son premier document remplace le dossier du même nom (addDocument), donc
    // relire le site remplace les pages d'avant au lieu de les doubler.
    const folder = { id: randomUUID(), name: new URL(job.url).hostname };
    for (const page of pages) {
      const path = `${slugify(page.url.pathname) || 'index'}.txt`;
      // L'adresse et le titre en tête : la réponse du Chat peut citer la page.
      const body = [page.title, page.url.href, '', page.text].join('\n');
      await addDocument(ctx, new File([body], path), { ...folder, path }, 'equipe').catch((error) =>
        logError('site.page_failed', error, { tenantId: job.tenantId }),
      );
    }
  } catch (error) {
    logError('site.read_failed', error, { tenantId: job.tenantId, userId: job.userId });
  }
}

const globalForWorker = globalThis as typeof globalThis & { leonWebsiteWorker?: Promise<void> };

// Idempotent : le rechargement à chaud de Next réexécute `register()`.
export function startWebsiteWorker(): Promise<void> {
  globalForWorker.leonWebsiteWorker ??= (async () => {
    const boss = await getWebsiteBoss();
    await boss.work(
      WEBSITE_QUEUE,
      { batchSize: 1 },
      wakeQueueAfter(boss, WEBSITE_QUEUE, async ([job]) => processWebsiteJob(job?.data)),
    );
  })().catch((error) => {
    globalForWorker.leonWebsiteWorker = undefined; // un démarrage raté doit pouvoir être retenté
    throw error;
  });
  return globalForWorker.leonWebsiteWorker;
}
