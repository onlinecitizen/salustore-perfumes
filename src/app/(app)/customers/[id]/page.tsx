import { notFound } from 'next/navigation';
import { requirePage } from '@/lib/session';
import { getCustomer } from '@/lib/services/customers';
import { AppError } from '@/lib/errors';
import { can } from '@/lib/rbac';
import { CustomerDetailView } from './CustomerDetailView';

export const metadata = { title: 'Customer' };

export default async function CustomerPage({ params }: { params: Promise<{ id: string }> }) {
  const actor = await requirePage('customers.view');
  const { id } = await params;
  const d = await getCustomer(actor, id).catch((e) => {
    if (e instanceof AppError) notFound();
    throw e;
  });
  return <CustomerDetailView d={d} canWrite={can(actor, 'customers.write')} canCollect={can(actor, 'debts.collect')} />;
}
