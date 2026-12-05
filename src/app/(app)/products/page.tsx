import { requirePage } from '@/lib/session';
import { inventorySummary, listProducts } from '@/lib/services/products';
import { getStore } from '@/lib/services/store';
import { can } from '@/lib/rbac';
import { CATEGORIES } from '@/lib/validation';
import { ProductsView } from './ProductsView';

export const metadata = { title: 'Products' };

export default async function ProductsPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const actor = await requirePage('products.view');
  const sp = await searchParams;
  const store = await getStore();
  const category = CATEGORIES.includes(sp.category as (typeof CATEGORIES)[number]) ? sp.category : undefined;
  const status = sp.status === 'archived' || sp.status === 'all' ? sp.status : 'active';
  const [rows, summary] = await Promise.all([
    listProducts(actor, { q: sp.q?.slice(0, 100) || undefined, category, status, lowOnly: sp.low === '1' }),
    inventorySummary(actor),
  ]);
  return (
    <ProductsView rows={rows} summary={summary} canWrite={can(actor, 'products.write')} autoNew={sp.new === '1'}
      canExport={can(actor, 'export.csv', { mamaCanExport: store.mama_can_export })} defaultThreshold={store.low_stock_default} />
  );
}
