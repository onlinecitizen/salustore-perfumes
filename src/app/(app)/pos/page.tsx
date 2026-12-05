import { requirePage } from '@/lib/session';
import { listPosProducts } from '@/lib/services/products';
import { canDiscount, canEditPrice } from '@/lib/rbac';
import { PosClient } from './PosClient';

export const metadata = { title: 'POS' };

export default async function PosPage() {
  const actor = await requirePage('pos.use');
  const products = await listPosProducts(actor);
  return <PosClient initialProducts={products} canEditPrice={canEditPrice(actor)} canDiscount={canDiscount(actor)} />;
}
