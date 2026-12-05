import { requirePage } from '@/lib/session';
import { listExpenses } from '@/lib/services/expenses';
import { getStore } from '@/lib/services/store';
import { can } from '@/lib/rbac';
import { localDate, resolveRange } from '@/lib/dates';
import { rangeFromParams, rangeToQuery } from '@/lib/range';
import { EXPENSE_CATEGORIES } from '@/lib/validation';
import { ExpensesView } from './ExpensesView';

export const metadata = { title: 'Expenses' };

export default async function ExpensesPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const actor = await requirePage('expenses.view');
  const sp = await searchParams;
  const store = await getStore();
  const input = rangeFromParams(sp, 'month');
  let r;
  try { r = resolveRange(input, store.timezone); } catch { r = resolveRange({ preset: 'month' }, store.timezone); }
  const s = (k: string) => (typeof sp[k] === 'string' ? (sp[k] as string) : undefined);
  const category = EXPENSE_CATEGORIES.includes(s('category') as (typeof EXPENSE_CATEGORIES)[number]) ? s('category') : null;
  const q = s('q')?.slice(0, 100) || null;
  const rows = await listExpenses(actor, { startDate: r.startDate, endDate: r.endDate, category, q, includeDeleted: s('deleted') === '1' });
  const month = resolveRange({ preset: 'month' }, store.timezone);
  const monthRows = await listExpenses(actor, { startDate: month.startDate, endDate: month.endDate });
  const exportQ = rangeToQuery(input) + (category ? `&category=${category}` : '') + (q ? `&q=${encodeURIComponent(q)}` : '');
  return (
    <ExpensesView rows={rows} monthTotal={monthRows.reduce((a, e) => a + e.amount, 0)} range={input} startDate={r.startDate} endDate={r.endDate}
      canWrite={can(actor, 'expenses.write')} canExport={can(actor, 'export.csv', { mamaCanExport: store.mama_can_export })} exportQuery={exportQ}
      today={localDate(new Date(), store.timezone)} autoNew={s('new') === '1'} />
  );
}
