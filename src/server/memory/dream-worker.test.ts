import { randomUUID } from 'node:crypto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { readText } from '@/test/contracts/files';

// Le worker du rêve sur un pg-boss simulé : ce qu'il planifie et enregistre, ce que fait le tic. Ce que fait le job
// d'une personne est vérifié en base (dream-worker.db.test.ts).

type Handler = (jobs?: Array<{ data: unknown }>) => Promise<void>;

const mocks = vi.hoisted(() => ({
  work: vi.fn(),
  schedule: vi.fn(),
  send: vi.fn(),
  ensureQueue: vi.fn(),
  execute: vi.fn(),
  resolveTenantContext: vi.fn(),
}));

vi.mock('@/server/pipeline/queue', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/server/pipeline/queue')>()),
  getBoss: async () => ({
    work: mocks.work,
    schedule: mocks.schedule,
    send: mocks.send,
    getWipData: () => [],
  }),
  ensureQueue: mocks.ensureQueue,
}));
vi.mock('@/server/db/client', () => ({ db: { execute: mocks.execute } }));
vi.mock('@/server/auth/tenant-context', () => ({
  resolveTenantContext: mocks.resolveTenantContext,
}));

const { DREAM_RETRY_SECONDS } = await import('./dream-queue');
const { enqueueDreams, processDreamJob, startDreamWorker } = await import('./dream-worker');

const globalForWorker = globalThis as typeof globalThis & { leonDreamWorker?: Promise<void> };

function handlerOf(queue: string): Handler {
  const call = mocks.work.mock.calls.find(([name]) => name === queue);
  if (!call) throw new Error(`aucun gestionnaire sur ${queue}`);
  return call[call.length - 1] as Handler;
}
const optionsOf = (queue: string) =>
  (mocks.work.mock.calls.find(([name]) => name === queue)?.[1] ?? {}) as Record<string, unknown>;

beforeEach(() => {
  delete globalForWorker.leonDreamWorker;
  for (const mock of Object.values(mocks)) mock.mockReset();
  mocks.work.mockResolvedValue('worker-id');
  mocks.send.mockResolvedValue('job-id');
  mocks.execute.mockResolvedValue({ rows: [] });
});

describe('startDreamWorker', () => {
  it('planifie le tic chaque nuit à 3 h, heure de Paris, rattrapé une fois s’il est manqué', async () => {
    await startDreamWorker();

    expect(mocks.schedule).toHaveBeenCalledExactlyOnceWith('reve-nuit', '0 3 * * *', null, {
      tz: 'Europe/Paris',
      missed: 'once',
    });
    expect(optionsOf('reve-nuit')).toMatchObject({ localConcurrency: 1 });
    expect(optionsOf('reve-personne')).toMatchObject({ localConcurrency: 2 });
    expect(mocks.ensureQueue).toHaveBeenCalledWith(
      expect.anything(),
      'reve-personne',
      expect.objectContaining({ policy: 'stately' }),
    );
  });

  it('au tic, met en file un job par personne de reves_a_faire, et un envoi raté n’arrête pas les autres', async () => {
    const rows = [0, 1, 2].map(() => ({ tenant_id: randomUUID(), user_id: randomUUID() }));
    mocks.execute.mockResolvedValue({ rows });
    mocks.send.mockRejectedValueOnce(new Error('pg-boss indisponible'));
    vi.spyOn(console, 'error').mockImplementation(() => {});
    await startDreamWorker();

    await handlerOf('reve-nuit')();

    expect(mocks.send).toHaveBeenCalledTimes(3);
    for (const [index, row] of rows.entries()) {
      expect(mocks.send.mock.calls[index]).toEqual([
        'reve-personne',
        { tenantId: row.tenant_id, userId: row.user_id },
        { singletonKey: `${row.tenant_id}:${row.user_id}`, singletonSeconds: DREAM_RETRY_SECONDS },
      ]);
    }
    expect(DREAM_RETRY_SECONDS).toBeLessThan(24 * 60 * 60);
    expect(await enqueueDreams()).toBe(3);
  });

  it('rend à pg-boss le seul résumé d’une erreur, jamais son message', async () => {
    mocks.resolveTenantContext.mockRejectedValue(new SyntaxError('pnpm test:db cité'));
    vi.spyOn(console, 'error').mockImplementation(() => {});

    await expect(processDreamJob({ tenantId: randomUUID(), userId: randomUUID() })).rejects.toThrow(
      /^SyntaxError$/,
    );
  });
});

// Ni modèle, ni vecteur, ni réseau (T60) : aucun module du rêve n'importe src/server/llm ou src/server/embeddings,
// ni ne fait de fetch.
describe('le rêve sans modèle', () => {
  it.each(['dream-rules.ts', 'dream-queue.ts', 'dream-worker.ts'])(
    '%s n’importe ni modèle ni vecteur, et ne fait aucun appel réseau',
    (file) => {
      const text = readText(`src/server/memory/${file}`);

      expect(text).not.toMatch(/from '@\/server\/(?:llm|embeddings)\//);
      expect(text).not.toMatch(/\bfetch\(/);
    },
  );
});
