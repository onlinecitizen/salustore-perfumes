import { notFound, redirect } from 'next/navigation';
import { getActor } from '@/lib/session';
import { getSale, receiptContext } from '@/lib/services/sales';
import { AppError } from '@/lib/errors';
import { can, homeFor } from '@/lib/rbac';
import { ReceiptView } from '@/components/Receipt';

export const metadata = { title: 'Receipt' };

export default async function ReceiptPage({ params }: { params: Promise<{ id: string }> }) {
  const actor = await getActor();
  if (!actor) redirect('/login');
  const { id } = await params;
  let sale;
  try {
    sale = await getSale(actor, id);
  } catch (e) {
    if (e instanceof AppError && e.code === 'FORBIDDEN') redirect(homeFor(actor.role));
    if (e instanceof AppError) notFound();
    throw e;
  }
  const store = await receiptContext();
  const backHref = can(actor, 'sales.view_all') ? `/sales/${sale.id}` : '/pos';
  return <ReceiptView sale={sale} store={store} backHref={backHref} canSellAgain={can(actor, 'pos.use')} />;
}
