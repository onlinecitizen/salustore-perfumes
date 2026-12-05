import { requirePage } from '@/lib/session';
import { listCustomers, totalOutstandingDebt } from '@/lib/services/customers';
import { getStore } from '@/lib/services/store';
import { getDb } from '@/lib/db';
import { can } from '@/lib/rbac';
import { CustomersView } from './CustomersView';

export const metadata = { title: 'Customers' };

export default async function CustomersPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const actor = await requirePage('customers.view');
  const sp = await searchParams;
  const store = await getStore();
  const rows = await listCustomers(actor, { q: sp.q?.slice(0, 100) || undefined, withDebtOnly: sp.debt === '1' });
  const debt = await totalOutstandingDebt(await getDb());
  return <CustomersView rows={rows} totalDebt={debt} canWrite={can(actor, 'customers.write')} canExport={can(actor, 'export.csv', { mamaCanExport: store.mama_can_export })} />;
}
