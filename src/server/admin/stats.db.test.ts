import { randomUUID } from 'node:crypto';
import { afterEach, describe, expect, it } from 'vitest';
import { createOrganizationForUser, createUser } from '@/server/auth/sign-up';
import { env } from '@/server/env';
import { pilots } from './stats';

const admins = env.LEON_ADMINS;
afterEach(() => {
  (env as { LEON_ADMINS: string[] }).LEON_ADMINS = admins;
});

async function space(email: string, name: string): Promise<void> {
  const created = await createUser({ name: 'Pilote', email, password: 'motdepasse-solide' });
  if (!created.ok) throw new Error(`inscription refusée : ${created.error}`);
  if (!(await createOrganizationForUser(created.userId, name)).ok) throw new Error('espace refusé');
}

describe('pilotes', () => {
  it('compte un espace avec quelqu’un hors de l’équipe Leon, pas celui des seuls admins', async () => {
    const client = `Client ${randomUUID()}`;
    const equipe = `Equipe ${randomUUID()}`;
    // Le client avant de nommer l'admin : sinon son espace attendrait l'accord (auth/access.ts).
    (env as { LEON_ADMINS: string[] }).LEON_ADMINS = [];
    await space(`client-${randomUUID()}@example.com`, client);
    const admin = `admin-${randomUUID()}@leon.test`;
    (env as { LEON_ADMINS: string[] }).LEON_ADMINS = [admin];
    await space(admin, equipe);

    const names = await pilots();
    expect(names).toContain(client);
    expect(names).not.toContain(equipe);
  });
});
