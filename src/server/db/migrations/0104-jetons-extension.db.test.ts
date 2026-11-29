import { describe, expect, it } from 'vitest';
import { adminPool } from '@/test/db';
import { createTestTenant } from '@/test/fixtures';

// Migration 0104 : api_tokens.kind admet la sorte « extension » (X6 du plan de l'extension sur les magasins), en gardant
// les trois sortes d'avant (0049). L'enum du schéma Drizzle suit : schema-contract.db.test.ts le compare au CHECK.
// Données inventées.

// Insère un jeton de la sorte donnée pour un membre de test, puis annule.
async function insertKind(kind: string): Promise<void> {
  const {
    members: [paul],
  } = await createTestTenant(['Paul']);
  if (!paul) throw new Error('membre de test manquant');
  const client = await adminPool.connect();
  try {
    await client.query('begin');
    await client.query(
      `insert into api_tokens (tenant_id, user_id, name, token_hash, token_hint, kind)
       values ($1, $2, 'Jeton de test', md5(gen_random_uuid()::text), 'abcd', $3)`,
      [paul.tenantId, paul.userId, kind],
    );
  } finally {
    await client.query('rollback');
    client.release();
  }
}

describe('api_tokens.kind', () => {
  it.each(['manuel', 'ordinateur', 'assistant', 'extension'])('accepte %s', async (kind) => {
    await expect(insertKind(kind)).resolves.toBeUndefined();
  });

  it('refuse une sorte inconnue', async () => {
    await expect(insertKind('navigateur')).rejects.toThrow(/api_tokens_kind_check/);
  });

  it('garde le nom api_tokens_kind_check, une seule contrainte sur la sorte, validée', async () => {
    const { rows } = await adminPool.query<{ name: string; validated: boolean }>(
      `select conname as name, convalidated as validated from pg_constraint
        where conrelid = 'public.api_tokens'::regclass and contype = 'c'
          and pg_get_constraintdef(oid) like '%kind%'`,
    );
    expect(rows).toEqual([{ name: 'api_tokens_kind_check', validated: true }]);
  });
});
