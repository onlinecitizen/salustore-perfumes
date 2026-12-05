import { notFound } from 'next/navigation';
import { requirePage } from '@/lib/session';
import { getProduct } from '@/lib/services/products';
import { getStore } from '@/lib/services/store';
import { AppError } from '@/lib/errors';
import { can } from '@/lib/rbac';
import { localDate } from '@/lib/dates';
import { ProductDetailView } from './ProductDetailView';

export const metadata = { title: 'Product' };

export default async function ProductPage({ params }: { params: Promise<{ id: string }> }) {
  const actor = await requirePage('products.view');
  const { id } = await params;
  const store = await getStore();
  const d = await getProduct(actor, id).catch((e) => {
    if (e instanceof AppError) notFound();
    throw e;
  });
  return <ProductDetailView d={d} canWrite={can(actor, 'products.write')} today={localDate(new Date(), store.timezone)} />;
}
