import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { AdminDashboard } from '@/components/verre/admin';
import { adminStats, isAdmin, pilots } from '@/server/admin/stats';
import { pendingAccessRequests } from '@/server/auth/access';
import { getSession } from '@/server/auth/session';
import { approveAccessAction } from './actions';

const allowed = async () => {
  const session = await getSession();
  return Boolean(session && isAdmin(session.user.email));
};

// Le titre aussi : une page introuvable ne doit pas s'appeler « Admin » dans l'onglet.
export async function generateMetadata(): Promise<Metadata> {
  return (await allowed()) ? { title: 'Admin' } : {};
}

// Réservée aux e-mails de LEON_ADMINS ; les autres voient une page introuvable, pas un refus.
export default async function AdminPage() {
  if (!(await allowed())) notFound();
  const [stats, pilotNames, requests] = await Promise.all([
    adminStats(),
    pilots(),
    pendingAccessRequests(),
  ]);
  return (
    <AdminDashboard
      stats={stats}
      pilots={pilotNames}
      requests={requests}
      approve={approveAccessAction}
      now={new Date()}
    />
  );
}
