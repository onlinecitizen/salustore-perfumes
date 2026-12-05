import { requirePage } from '@/lib/session';
import { getDashboard } from '@/lib/services/reports';
import { can } from '@/lib/rbac';
import { DashboardView } from './DashboardView';

export const metadata = { title: 'Dashboard' };

export default async function DashboardPage() {
  const actor = await requirePage('dashboard.view');
  const d = await getDashboard(actor);
  return <DashboardView d={d} canWrite={can(actor, 'products.write')} />;
}
