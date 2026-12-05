import { requirePage } from '@/lib/session';
import { listMovements } from '@/lib/services/products';
import { getStore } from '@/lib/services/store';
import { resolveRange } from '@/lib/dates';
import { rangeFromParams } from '@/lib/range';
import { InventoryView } from './InventoryView';

export const metadata = { title: 'Inventory' };

export default async function InventoryPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const actor = await requirePage('products.view');
  const store = await getStore();
  const input = rangeFromParams(await searchParams, 'last7');
  let r;
  try { r = resolveRange(input, store.timezone); } catch { r = resolveRange({ preset: 'last7' }, store.timezone); }
  const rows = await listMovements(actor, { from: r.from, to: r.to, limit: 2000 });
  return <InventoryView rows={rows} range={input} startDate={r.startDate} endDate={r.endDate} />;
}
