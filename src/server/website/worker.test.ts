import { beforeEach, describe, expect, it, vi } from 'vitest';
import { resolveTenantContext } from '@/server/auth/tenant-context';
import { addDocument } from '@/server/documents/documents';
import { logError } from '@/server/log';
import type { fetchPage } from './address';
import { processWebsiteJob } from './worker';

vi.mock('@/server/auth/tenant-context', () => ({ resolveTenantContext: vi.fn() }));
vi.mock('@/server/documents/documents', () => ({
  addDocument: vi.fn(),
  decodeText: (bytes: Uint8Array) => new TextDecoder().decode(bytes),
}));
vi.mock('@/server/log', () => ({ logError: vi.fn() }));

const TENANT_ID = '22222222-2222-4222-8222-222222222222';
const USER_ID = '11111111-1111-4111-8111-111111111111';
const ctx = { tenantId: TENANT_ID, userId: USER_ID, principals: [USER_ID, TENANT_ID] };
const job = { tenantId: TENANT_ID, userId: USER_ID, url: 'https://exemple.fr' };

// Un faux site : l'accueil relie huit pages, dont une en panne et une sans texte.
const SITE: Record<string, string> = {
  '/': `<title>Exemple</title><p>Bienvenue</p>${[
    'a-propos',
    'tarifs',
    'clients',
    'equipe',
    'produit',
    'contact',
    'blog',
    'jobs',
  ]
    .map((path) => `<a href="/${path}">${path}</a>`)
    .join('')}`,
  '/a-propos': '<title>À propos</title><p>Fondée en 1987.</p>',
  '/tarifs': '<p>Dès 10 euros.</p>',
  '/equipe': '<script>vide</script>',
  '/produit': '<p>Des portes.</p>',
  '/contact': '<p>Écrivez-nous.</p>',
  '/blog': '<p>Nouvelles.</p>',
  '/jobs': '<p>Recrutement.</p>',
};
const load = vi.fn<typeof fetchPage>(async (url) => {
  if (url.pathname === '/clients') throw new Error('injoignable');
  const html = SITE[url.pathname];
  return html === undefined ? null : { url, html };
});

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(resolveTenantContext).mockResolvedValue(ctx);
  vi.mocked(addDocument).mockResolvedValue({ partial: false });
});

describe('processWebsiteJob', () => {
  it("range l'accueil et au plus 7 pages liées, en documents d'équipe dans un dossier au nom du site", async () => {
    await processWebsiteJob(job, { load });

    // L'accueil, puis 7 liens au plus, les plus parlants d'abord ; « contact », le huitième, n'est pas lu.
    expect(load).toHaveBeenCalledTimes(8);
    expect(load.mock.calls.map(([url]) => url.pathname)).not.toContain('/contact');
    // La page en panne et la page vide ne donnent aucun document.
    const calls = vi.mocked(addDocument).mock.calls;
    expect(calls.map(([, file]) => file.name)).toEqual([
      'index.txt',
      'tarifs.txt',
      'produit.txt',
      'a-propos.txt',
      'blog.txt',
      'jobs.txt',
    ]);
    const folderIds = new Set(calls.map(([, , folder]) => folder?.id));
    expect(folderIds.size).toBe(1);
    for (const [context, , folder, partage] of calls) {
      expect(context).toBe(ctx);
      expect(folder).toMatchObject({ name: 'exemple.fr' });
      expect(partage).toBe('equipe');
    }
    // Le titre et l'adresse en tête, pour que le Chat cite la page.
    expect(await calls[0]?.[1].text()).toBe(
      'Exemple\nhttps://exemple.fr/\n\nBienvenue\na-propos tarifs clients equipe produit contact blog jobs',
    );
    expect(await calls[3]?.[1].text()).toBe(
      'À propos\nhttps://exemple.fr/a-propos\n\nFondée en 1987.',
    );
  });

  it('une nouvelle lecture prend un nouveau dossier, que addDocument substitue au précédent', async () => {
    await processWebsiteJob(job, { load });
    await processWebsiteJob(job, { load });

    const ids = new Set(vi.mocked(addDocument).mock.calls.map(([, , folder]) => folder?.id));
    expect(ids.size).toBe(2);
  });

  it('un site injoignable est journalisé, sans erreur ni document', async () => {
    const down = vi.fn<typeof fetchPage>().mockRejectedValue(new Error('ECONNREFUSED'));

    await expect(processWebsiteJob(job, { load: down })).resolves.toBeUndefined();

    expect(addDocument).not.toHaveBeenCalled();
    expect(logError).toHaveBeenCalledWith('site.read_failed', expect.any(Error), {
      tenantId: TENANT_ID,
      userId: USER_ID,
    });
  });

  it("une page refusée par l'import n'arrête pas les autres", async () => {
    vi.mocked(addDocument).mockRejectedValueOnce(new Error('too_long'));

    await processWebsiteJob(job, { load });

    expect(addDocument).toHaveBeenCalledTimes(6);
    expect(logError).toHaveBeenCalledWith('site.page_failed', expect.any(Error), {
      tenantId: TENANT_ID,
    });
  });

  it("ne fait rien pour une personne qui n'est plus dans l'espace", async () => {
    vi.mocked(resolveTenantContext).mockResolvedValue(null);

    await processWebsiteJob(job, { load });

    expect(load).not.toHaveBeenCalled();
  });

  it('refuse une adresse qui n’est pas en https', async () => {
    await expect(
      processWebsiteJob({ ...job, url: 'http://exemple.fr' }, { load }),
    ).rejects.toThrow();
  });
});
