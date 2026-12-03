import { eq } from 'drizzle-orm';
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';
import type { SessionFactsPayload } from '@/capture/api-contract';
import { createApiToken } from '@/server/auth/api-tokens';
import type { TenantContext } from '@/server/auth/tenant-context';
import { apiTokens } from '@/server/db/schema/api-tokens';
import { sources } from '@/server/db/schema/memory';
import { adminDb } from '@/test/db';
import { interbloquer, ligne } from '@/test/interblocage';
import { dropTeams, newTeam } from '@/test/seed-indexed';
import { recordFacts, withdrawUsages } from './record-facts';

// Les faits et le retrait d'un outil se refont entiers après un interblocage (40P01) : un client tient la session, puis
// demande le jeton que la transaction tient déjà (FOR SHARE pour les faits, sa date de retrait pour le retrait).

const tenantIds: string[] = [];
afterAll(() => dropTeams(tenantIds));
afterEach(() => {
  vi.restoreAllMocks();
});

async function paulEtSonJeton(): Promise<{ paul: TenantContext; tokenId: string }> {
  const { members } = await newTeam(['Paul'], tenantIds);
  const [paul] = members as [TenantContext];
  return { paul, tokenId: (await createApiToken(paul, 'Portable')).id };
}

const envoi = (externalId: string, project: string): SessionFactsPayload => ({
  kind: 'claude_code',
  external_id: externalId,
  project,
  accord: 2,
  usages: ['resume'],
  faits: {
    branche: 'paul/faits',
    prs: [],
    commits: [],
    fichiers: [],
    commandes: [],
    taches: [],
    erreurs: 0,
    externe: false,
    echanges: 3,
    debut: '2026-12-01T09:00:00.000Z',
    fin: '2026-12-01T10:00:00.000Z',
  },
  fin: false,
});

const metadataOf = async (sourceId: string) =>
  (
    await adminDb
      .select({ metadata: sources.metadata })
      .from(sources)
      .where(eq(sources.id, sourceId))
  )[0]?.metadata;

describe('recordFacts et withdrawUsages : la reprise', () => {
  it('un interblocage pendant l’envoi des faits : il se refait, une seule écriture', async () => {
    const { paul, tokenId } = await paulEtSonJeton();
    const externalId = `session-${crypto.randomUUID()}`;
    const first = await recordFacts(paul, envoi(externalId, 'github.com/acme/leon'), tokenId);
    const info = vi.spyOn(console, 'info');

    const result = await interbloquer(
      ligne('sources', first.sourceId),
      ligne('api_tokens', tokenId),
      () => recordFacts(paul, envoi(externalId, 'github.com/acme/autre'), tokenId),
    );

    expect(result).toEqual({ sourceId: first.sourceId, resume: true });
    expect(await metadataOf(first.sourceId)).toMatchObject({
      project: 'github.com/acme/autre',
      usages: ['resume'],
    });
    expect(info).toHaveBeenCalledWith('[leon]', 'reprise', {
      label: 'ingest.faits',
      code: '40P01',
      essai: 1,
    });
  });

  it('un interblocage pendant le retrait : il se refait, la date posée, les usages vidés', async () => {
    const { paul, tokenId } = await paulEtSonJeton();
    const { sourceId } = await recordFacts(
      paul,
      envoi(`session-${crypto.randomUUID()}`, 'github.com/acme/leon'),
      tokenId,
    );
    const retireLe = '2026-12-01T11:00:00.000Z';
    const info = vi.spyOn(console, 'info');

    await interbloquer(ligne('sources', sourceId), ligne('api_tokens', tokenId), () =>
      withdrawUsages(paul, tokenId, { outil: 'claude_code', retire_le: retireLe }),
    );

    const [token] = await adminDb
      .select({ retraits: apiTokens.retraits })
      .from(apiTokens)
      .where(eq(apiTokens.id, tokenId));
    expect(new Date(token?.retraits.claude_code ?? '')).toEqual(new Date(retireLe));
    expect(await metadataOf(sourceId)).toMatchObject({ usages: [] });
    expect(info).toHaveBeenCalledWith('[leon]', 'reprise', {
      label: 'ingest.retrait',
      code: '40P01',
      essai: 1,
    });
  });
});
