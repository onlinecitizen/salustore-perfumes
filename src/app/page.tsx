import { redirect } from 'next/navigation';
import { getActor } from '@/lib/session';
import { needsSetup } from '@/lib/services/users';
import { homeFor } from '@/lib/rbac';

export default async function Home() {
  if (await needsSetup()) redirect('/setup');
  const actor = await getActor();
  redirect(actor ? homeFor(actor.role) : '/login');
}
