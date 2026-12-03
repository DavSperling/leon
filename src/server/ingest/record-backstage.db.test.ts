import { eq } from 'drizzle-orm';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CoulissesRequest } from '@/capture/api-contract';
import { createApiToken } from '@/server/auth/api-tokens';
import type { TenantContext } from '@/server/auth/tenant-context';
import { ingestRuns, turns } from '@/server/db/schema/memory';
import { enqueuePipelineStep } from '@/server/pipeline/queue';
import { adminDb } from '@/test/db';
import { interbloquer, ligne } from '@/test/interblocage';
import { dropTeams, newTeam } from '@/test/seed-indexed';
import { recordBackstage } from './record-backstage';

vi.mock('@/server/pipeline/queue');

// Les coulisses d'une session se refont entières après un interblocage (40P01) : un client tient la session, puis
// demande le jeton que la transaction tient déjà (FOR SHARE, isWithdrawn).

const tenantIds: string[] = [];
afterAll(() => dropTeams(tenantIds));
beforeEach(() => vi.mocked(enqueuePipelineStep).mockReset());
afterEach(() => {
  vi.restoreAllMocks();
});

const coulisses = (externalId: string, id: string): CoulissesRequest => ({
  kind: 'claude_code',
  external_id: externalId,
  usages: ['coulisses'],
  blocs: [{ role: 'raisonnement', id, ts: '2026-12-01T09:00:00.000Z', texte: 'Je relis le test.' }],
});

describe('recordBackstage : la reprise', () => {
  it('un interblocage pendant l’envoi des coulisses : il se refait, un tour, un run, une mise en file', async () => {
    const { members } = await newTeam(['Paul'], tenantIds);
    const [paul] = members as [TenantContext];
    const { id: tokenId } = await createApiToken(paul, 'Portable');
    const externalId = `session-${crypto.randomUUID()}`;
    expect(await recordBackstage(paul, coulisses(externalId, 'ligne-1'), tokenId)).toBe('ecrit');
    const [run] = await adminDb
      .select()
      .from(ingestRuns)
      .where(eq(ingestRuns.tenantId, paul.tenantId));
    const sourceId = run?.sourceId ?? '';
    vi.mocked(enqueuePipelineStep).mockReset();
    const info = vi.spyOn(console, 'info');

    const result = await interbloquer(
      ligne('sources', sourceId),
      ligne('api_tokens', tokenId),
      () => recordBackstage(paul, coulisses(externalId, 'ligne-2'), tokenId),
    );

    expect(result).toBe('ecrit');
    const tours = await adminDb
      .select({ externalId: turns.externalId })
      .from(turns)
      .where(eq(turns.sourceId, sourceId));
    expect(tours.map((tour) => tour.externalId).sort()).toEqual([
      'coulisse:ligne-1',
      'coulisse:ligne-2',
    ]);
    expect(
      await adminDb.select().from(ingestRuns).where(eq(ingestRuns.sourceId, sourceId)),
    ).toHaveLength(2);
    expect(enqueuePipelineStep).toHaveBeenCalledTimes(1);
    expect(info).toHaveBeenCalledWith('[leon]', 'reprise', {
      label: 'ingest.coulisses',
      code: '40P01',
      essai: 1,
    });
  });
});
