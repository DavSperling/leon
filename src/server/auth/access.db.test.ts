import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { afterEach, describe, expect, it } from 'vitest';
import { members, users } from '@/server/db/schema/auth';
import { env } from '@/server/env';
import { adminDb } from '@/test/db';
import { accessGranted, approveAccess, pendingAccessRequests } from './access';
import { createOrganizationForUser, createUser } from './sign-up';

const admins = env.LEON_ADMINS;
afterEach(() => {
  (env as { LEON_ADMINS: string[] }).LEON_ADMINS = admins;
});

// Le compte, sans espace : l'inscription n'en crée plus, l'accueil (/welcome) le fait nommer.
async function account(name: string, email: string): Promise<string> {
  const created = await createUser({ name, email, password: 'motdepasse-solide' });
  if (!created.ok) throw new Error(`inscription refusée : ${created.error}`);
  return created.userId;
}

describe('accès sur autorisation', () => {
  it('sans LEON_ADMINS, la création d’un espace reste ouverte', async () => {
    (env as { LEON_ADMINS: string[] }).LEON_ADMINS = [];
    const userId = await account('Ouvert', `ouvert-${randomUUID()}@example.com`);
    expect((await createOrganizationForUser(userId, 'Ouvert SARL')).ok).toBe(true);
  });

  it('un nouveau compte attend l’accord, puis crée son espace', async () => {
    (env as { LEON_ADMINS: string[] }).LEON_ADMINS = ['admin@leon.test'];
    const email = `attente-${randomUUID()}@example.com`;
    const userId = await account('Paul Attente', email);
    expect(await createOrganizationForUser(userId, 'Attente SARL')).toEqual({
      ok: false,
      error: 'en_attente',
    });

    // Le compte reste, sans espace, et sa demande est listée pour l'admin.
    const [user] = await adminDb.select().from(users).where(eq(users.email, email));
    if (!user) throw new Error('compte supprimé');
    expect(user.accessRequestedAt).not.toBeNull();
    expect(await adminDb.select().from(members).where(eq(members.userId, user.id))).toEqual([]);
    expect((await pendingAccessRequests()).map((r) => r.id)).toContain(user.id);
    expect(await accessGranted(user.id)).toBe(false);

    expect(await approveAccess(user.id)).toBe(true);
    expect(await approveAccess(user.id)).toBe(false); // déjà autorisé
    expect((await pendingAccessRequests()).map((r) => r.id)).not.toContain(user.id);
    expect(await createOrganizationForUser(user.id, 'Attente SARL')).toMatchObject({ ok: true });
  });

  it('un admin de Leon n’attend pas', async () => {
    const email = `admin-${randomUUID()}@example.com`;
    (env as { LEON_ADMINS: string[] }).LEON_ADMINS = [email];
    const userId = await account('Admin', email);
    expect((await createOrganizationForUser(userId, 'Admin SARL')).ok).toBe(true);
  });
});
