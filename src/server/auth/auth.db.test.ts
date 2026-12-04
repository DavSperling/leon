import { randomUUID } from 'node:crypto';
import { eq, inArray } from 'drizzle-orm';
import { afterAll, describe, expect, it } from 'vitest';
import { users } from '@/server/db/schema/auth';
import { adminDb, adminPool } from '@/test/db';
import { auth } from './auth';
import { createUser } from './sign-up';

const call = (method: 'GET' | 'POST', path: string) =>
  auth.handler(
    new Request(`http://localhost:3000/api/auth${path}`, {
      method,
      headers: { 'content-type': 'application/json', origin: 'http://localhost:3000' },
      ...(method === 'POST' ? { body: '{}' } : {}),
    }),
  );

// Audit du 26/11, n° 8 : ces routes de Better Auth contournaient les règles des server actions (l'image du profil,
// la limite d'essais du mot de passe, une seule organisation par personne, les rôles).
describe('les routes HTTP de Better Auth que l’appli n’utilise pas', () => {
  it.each([
    '/update-user',
    '/verify-password',
    '/change-email',
    '/delete-user',
    '/link-social',
    '/unlink-account',
    '/organization/create',
    '/organization/update',
    '/organization/delete',
    '/organization/leave',
    '/organization/set-active',
    '/organization/invite-member',
    '/organization/cancel-invitation',
    '/organization/accept-invitation',
    '/organization/reject-invitation',
    '/organization/remove-member',
    '/organization/update-member-role',
  ])('%s est fermée', async (path) => {
    expect((await call('POST', path)).status).toBe(404);
  });

  // Google One Tap la lit depuis le navigateur (google-one-tap.tsx).
  it('/get-session reste ouverte', async () => {
    expect((await call('GET', '/get-session')).status).toBe(200);
  });
});

// Les domaines de la démo (resend.ts). Le compte existant est sur un sous-domaine de nouchka.com, bloqué comme lui :
// nouchka.db.test.ts, qui tourne en parallèle, refuse tout compte @nouchka.com absent de ses données.
describe('les domaines réservés à la démo', () => {
  const created: string[] = [];
  afterAll(() => adminDb.delete(users).where(inArray(users.id, created)));

  async function existing(email: string) {
    const [row] = await adminDb
      .insert(users)
      .values({ name: 'Riemann Poincaré', email, emailVerified: true })
      .returning({ id: users.id });
    if (!row) throw new Error('compte non créé');
    created.push(row.id);
    return row.id;
  }
  const providersOf = async (userId: string) =>
    (
      await adminPool.query<{ providerId: string }>(
        'select "providerId" from account where "userId" = $1 order by "providerId"',
        [userId],
      )
    ).rows.map((row) => row.providerId);

  it('refusent l’inscription par e-mail, sans créer de compte', async () => {
    const email = `someone-${randomUUID()}@nouchka.com`;
    expect(await createUser({ name: 'Quelqu’un', email, password: 'motdepasse-solide' })).toEqual({
      ok: false,
      error: 'invalide',
    });
    expect(await adminDb.select().from(users).where(eq(users.email, email))).toEqual([]);
  });

  it('ne relient pas Google au compte de démo de même adresse ; son mot de passe reste possible', async () => {
    const userId = await existing(`riemann-${randomUUID()}@demo.nouchka.com`);
    const { internalAdapter } = await auth.$context;
    expect(
      await internalAdapter.linkAccount({ userId, providerId: 'google', accountId: 'g-1' }),
    ).toBeNull();
    await internalAdapter.linkAccount({
      userId,
      providerId: 'credential',
      accountId: userId,
      password: 'hachage-de-test',
    });
    expect(await providersOf(userId)).toEqual(['credential']);
  });

  it('laissent un compte ordinaire relier Google', async () => {
    const userId = await existing(`paul-${randomUUID()}@example.com`);
    const { internalAdapter } = await auth.$context;
    await internalAdapter.linkAccount({ userId, providerId: 'google', accountId: `g-${userId}` });
    expect(await providersOf(userId)).toEqual(['google']);
  });
});
