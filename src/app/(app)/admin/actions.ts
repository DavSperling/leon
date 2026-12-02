'use server';

import { revalidatePath } from 'next/cache';
import { notFound } from 'next/navigation';
import { isAdmin } from '@/server/admin/stats';
import { approveAccess } from '@/server/auth/access';
import { getSession } from '@/server/auth/session';

// « Autoriser » une demande d'accès (auth/access.ts) : réservé aux admins de Leon, comme la page.
export async function approveAccessAction(formData: FormData): Promise<void> {
  const session = await getSession();
  if (!session || !isAdmin(session.user.email)) notFound();
  await approveAccess(String(formData.get('userId') ?? ''));
  revalidatePath('/admin');
}
