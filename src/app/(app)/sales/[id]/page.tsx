import { notFound, redirect } from 'next/navigation';
import { requirePage } from '@/lib/session';
import { getSale } from '@/lib/services/sales';
import { AppError } from '@/lib/errors';
import { can } from '@/lib/rbac';
import { SaleDetailView } from './SaleDetailView';

export const metadata = { title: 'Sale' };

export default async function SalePage({ params }: { params: Promise<{ id: string }> }) {
  const actor = await requirePage();
  const { id } = await params;
  if (!can(actor, 'sales.view_all')) redirect(`/receipt/${id}`);
  const sale = await getSale(actor, id).catch((e) => {
    if (e instanceof AppError) notFound();
    throw e;
  });
  return <SaleDetailView sale={sale} canVoid={can(actor, 'sales.void')} showCost={can(actor, 'reports.view')} />;
}
