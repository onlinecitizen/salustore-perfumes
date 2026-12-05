import { requirePage } from '@/lib/session';
import { listSales } from '@/lib/services/sales';
import { getStore } from '@/lib/services/store';
import { can } from '@/lib/rbac';
import { resolveRange } from '@/lib/dates';
import { rangeFromParams, rangeToQuery } from '@/lib/range';
import { SalesView } from './SalesView';

export const metadata = { title: 'Sales' };

type SP = Promise<Record<string, string | string[] | undefined>>;

export default async function SalesPage({ searchParams }: { searchParams: SP }) {
  const actor = await requirePage();
  if (!can(actor, 'sales.view_all') && !can(actor, 'pos.use')) return null;
  const sp = await searchParams;
  const store = await getStore();
  const input = rangeFromParams(sp, actor.role === 'employee' ? 'today' : 'month');
  let range;
  try { range = resolveRange(input, store.timezone); } catch { range = resolveRange({ preset: 'month' }, store.timezone); }
  const q = typeof sp.q === 'string' ? sp.q : undefined;
  const status = typeof sp.status === 'string' && ['all', 'completed', 'voided', 'credit'].includes(sp.status) ? sp.status : 'all';
  const rows = await listSales(actor, {
    from: range.from, to: range.to, q, limit: 1000,
    status: status === 'credit' ? 'all' : status, creditOnly: status === 'credit',
  });
  const exportQ = rangeToQuery(input) + (q ? `&q=${encodeURIComponent(q)}` : '');
  return (
    <SalesView rows={rows} range={input} startDate={range.startDate} endDate={range.endDate} exportQuery={exportQ} status={status}
      canExport={can(actor, 'export.csv', { mamaCanExport: store.mama_can_export })} showCost={can(actor, 'reports.view')} isEmployee={actor.role === 'employee'} />
  );
}
