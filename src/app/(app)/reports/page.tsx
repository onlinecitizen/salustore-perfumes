import { requirePage } from '@/lib/session';
import { getReport } from '@/lib/services/reports';
import { getStore } from '@/lib/services/store';
import { can } from '@/lib/rbac';
import { rangeFromParams, rangeToQuery } from '@/lib/range';
import { AppError } from '@/lib/errors';
import { ReportsView } from './ReportsView';

export const metadata = { title: 'Reports' };

export default async function ReportsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const actor = await requirePage('reports.view');
  const store = await getStore();
  let input = rangeFromParams(await searchParams, 'month');
  let report;
  try {
    report = await getReport(actor, input);
  } catch (e) {
    if (!(e instanceof AppError)) throw e;
    input = { preset: 'month' };
    report = await getReport(actor, input);
  }
  return <ReportsView r={report} range={input} query={rangeToQuery(input)} canExport={can(actor, 'export.csv', { mamaCanExport: store.mama_can_export })} />;
}
