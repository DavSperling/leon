import { sql } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import type { TenantContext } from '@/server/auth/tenant-context';
import { withTenant } from '@/server/db/with-tenant';
import { adminPool } from '@/test/db';
import { createTestTenant } from '@/test/fixtures';

// La mesure du tamponnage de 0108 au volume d'Amos, hors CI, sur une base jetable :
// `LEON_TEST_DATABASE=leon_test_partage_mesure LEON_MESURE=oui pnpm vitest run <ce fichier>`. 500 sessions d'un même
// dépôt, 97 000 passages, 40 000 vecteurs ; `toutMs`, le tamponnage par lots de 50 jusqu'à 0, sous 10 s.
// Le 01/12, avec une clé sur passage_vectors, la poser sur les 40 000 vecteurs en une fois prenait 21,1 s, et tout le
// tamponnage 28,2 s : d'où la variante B, sans clé sur les vecteurs (leur règle lit celle du passage).

const MESURE = process.env.LEON_MESURE === 'oui';
const PROJET = 'github.com/acme/leon';

const semer = async (amos: TenantContext) => {
  const params = [amos.tenantId, amos.userId, PROJET];
  await adminPool.query(
    `insert into sources (tenant_id, kind, external_id, owner_user_id, acl, metadata)
     select $1, 'claude_code', 'mesure-' || i, $2, array[$2::uuid], jsonb_build_object('project', $3::text)
       from generate_series(1, 500) i`,
    params,
  );
  await adminPool.query(
    `insert into turns (tenant_id, source_id, external_id, role, text, ts, capture_mode, acl)
     select s.tenant_id, s.id, 'tour', 'user', 'Tour.', now(), 'file', s.acl from sources s where s.owner_user_id = $1`,
    [amos.userId],
  );
  await adminPool.query(
    `insert into passages (tenant_id, source_id, turn_id, ord, text, char_start, char_end, ts, acl)
     select t.tenant_id, t.source_id, t.id, o, 'Passage ' || o, 0, 10, now(), t.acl
       from turns t join sources s on s.id = t.source_id cross join generate_series(0, 193) o
      where s.owner_user_id = $1`,
    [amos.userId],
  );
  await adminPool.query(
    `insert into passage_vectors (passage_id, tenant_id, model, embedding, acl)
     select p.id, p.tenant_id, 'mesure', array_fill(0.01::real, array[1024])::halfvec, p.acl
       from passages p join sources s on s.id = p.source_id where s.owner_user_id = $1
      order by p.id limit 40000`,
    [amos.userId],
  );
};

describe.skipIf(!MESURE)('mesure du tamponnage (0108)', () => {
  it('au volume d’Amos : sources, tours et passages tamponnés en moins de 10 s', async () => {
    const { members } = await createTestTenant(['Amos', 'David']);
    const [amos, david] = members as [TenantContext, TenantContext];
    try {
      const debutSemis = performance.now();
      await semer(amos);
      console.info('[mesure] semis', Math.round(performance.now() - debutSemis), 'ms');
      const cle = (
        await withTenant(amos, (tx) =>
          tx.execute<{ cle: string }>(
            sql`select creer_cle_partage('code', ${PROJET}, ${david.userId}::uuid) as cle`,
          ),
        )
      ).rows[0]?.cle;

      const debut = performance.now();
      let lots = 0;
      let n: number;
      do {
        n =
          (
            await withTenant(amos, (tx) =>
              tx.execute<{ n: number }>(sql`select tamponner_cle(${cle}, 50) as n`),
            )
          ).rows[0]?.n ?? 0;
        lots++;
      } while (n > 0);
      const toutMs = performance.now() - debut;
      const sansCle = await adminPool.query<{ n: number }>(
        `select count(*)::int as n from passages p join sources s on s.id = p.source_id
          where s.owner_user_id = $1 and p.cle_partage is distinct from $2`,
        [amos.userId, cle],
      );

      console.info('[mesure]', { toutMs: Math.round(toutMs), lots });
      expect(sansCle.rows).toEqual([{ n: 0 }]);
      expect(toutMs).toBeLessThan(10_000);
    } finally {
      await adminPool.query('delete from sources where tenant_id = $1', [amos.tenantId]);
    }
  }, 600_000);
});
