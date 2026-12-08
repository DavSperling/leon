import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { TenantContext } from '@/server/auth/tenant-context';
import { briefsRendezVous } from '@/server/db/schema/portrait';
import { withTenant } from '@/server/db/with-tenant';
import { createDiscussion, deleteDiscussion } from '@/server/discussion/discussions';
import { DAILY_CAPS, reserveCall } from '@/server/llm/daily-cap';
import { adminPool } from '@/test/db';
import { dropTeams, newTeam } from '@/test/seed-indexed';

// 0111 : la réponse de chacun aux rendez-vous que la fenêtre du brief propose, privée et liée à une discussion à lui
// seulement ; et l'étape « brief » du plafond du jour (0090).

const tenantIds: string[] = [];
let alice: TenantContext;
let bob: TenantContext;

beforeAll(async () => {
  const team = await newTeam(['Alice Martin', 'Bob Durand'], tenantIds);
  [alice, bob] = team.members as [TenantContext, TenantContext];
});

afterAll(async () => {
  await adminPool.query('delete from appels_par_jour where user_id = any($1)', [
    [alice.userId, bob.userId],
  ]);
  await dropTeams(tenantIds);
});

const save = (ctx: TenantContext, cle: string, discussionId: string | null) =>
  withTenant(ctx, (tx) =>
    tx.insert(briefsRendezVous).values({
      tenantId: ctx.tenantId,
      userId: ctx.userId,
      cle,
      decision: 'prepare',
      discussionId,
      acl: [ctx.userId],
    }),
  );

describe('0111 briefs_rendez_vous', () => {
  it('compte les préparations du jour à l’étape « brief », et s’arrête au plafond', async () => {
    const answers: boolean[] = [];
    for (let i = 0; i <= DAILY_CAPS.brief; i++)
      answers.push(await reserveCall(alice.userId, 'brief'));
    expect(answers.filter(Boolean)).toHaveLength(DAILY_CAPS.brief);
    expect(answers.at(-1)).toBe(false);
  });

  it('lie un brief à une discussion de la personne, jamais à celle d’un autre', async () => {
    const mine = await createDiscussion(alice, { question: 'Ma question' });
    const his = await createDiscussion(bob, { question: 'Sa question' });
    await save(alice, 'a|2026-12-10T14:00', mine);
    await expect(save(alice, 'b|2026-12-10T15:00', his)).rejects.toThrow();
  });

  it('garde la ligne, sans lien, quand la discussion est supprimée', async () => {
    const id = await createDiscussion(alice, { question: 'Brief à supprimer' });
    await save(alice, 'c|2026-12-11T09:00', id);
    expect(await deleteDiscussion(alice, id)).toBe(true);
    const { rows } = await adminPool.query(
      'select discussion_id from briefs_rendez_vous where user_id = $1 and cle = $2',
      [alice.userId, 'c|2026-12-11T09:00'],
    );
    expect(rows).toEqual([{ discussion_id: null }]);
  });

  it('reste privée : un collègue ne la lit pas, et l’accès ne peut être que le sien', async () => {
    const seen = await withTenant(bob, (tx) =>
      tx.select().from(briefsRendezVous).where(eq(briefsRendezVous.userId, alice.userId)),
    );
    expect(seen).toEqual([]);
    await expect(
      withTenant(alice, (tx) =>
        tx.insert(briefsRendezVous).values({
          tenantId: alice.tenantId,
          userId: alice.userId,
          cle: 'd|2026-12-12',
          decision: 'pas-besoin',
          acl: [alice.tenantId],
        }),
      ),
    ).rejects.toThrow();
  });
});
