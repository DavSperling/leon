import { createOrganizationForUser, createUser, type SignUpInput } from '@/server/auth/sign-up';

// Un compte à mot de passe et son espace, comme une inscription suivie de l'accueil (/welcome).
export async function createUserWithOrganization(
  input: SignUpInput & { organizationName: string },
): Promise<{ userId: string; tenantId: string }> {
  const { organizationName, ...account } = input;
  const user = await createUser(account);
  if (!user.ok) throw new Error(`inscription refusée : ${user.error}`);
  const org = await createOrganizationForUser(user.userId, organizationName);
  if (!org.ok) throw new Error(`espace refusé : ${org.error}`);
  return { userId: user.userId, tenantId: org.tenantId };
}
