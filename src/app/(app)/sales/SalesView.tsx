'use client';

import { Download } from 'lucide-react';
import { useI18n } from '@/components/i18n';
import { Card, Money, PageHeader, Select, useFormat } from '@/components/ui';
import { DataTable, type Column } from '@/components/DataTable';
import { RangeFilter, RangeLabel, SearchParamInput } from '@/components/RangeFilter';
import { SaleStatus } from '@/components/SaleStatus';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import type { SaleListRow } from '@/lib/services/sales';
import type { RangeInput } from '@/lib/dates';

export function SalesView({ rows, range, startDate, endDate, exportQuery, canExport, showCost, isEmployee, status }: {
  rows: SaleListRow[]; range: RangeInput; startDate: string | null; endDate: string | null; exportQuery: string; canExport: boolean; showCost: boolean; isEmployee: boolean; status: string;
}) {
  const { t } = useI18n();
  const f = useFormat();
  const router = useRouter();
  const pathname = usePathname();
  const sp = useSearchParams();
  const completed = rows.filter((r) => r.status === 'completed');
  const total = completed.reduce((s, r) => s + r.total, 0);
  const cols: Column<SaleListRow>[] = [
    { key: 'receipt', header: t('sales.receipt'), cell: (r) => r.receipt_no, mobile: 'title' },
    { key: 'date', header: t('c.date'), cell: (r) => f.dateTime(r.created_at), mobile: 'sub' },
    { key: 'customer', header: t('pos.customer'), cell: (r) => r.customer_name ?? <span className="text-plum-400">{t('pos.walkIn')}</span>, mobile: 'sub' },
    ...(!isEmployee ? [{ key: 'cashier', header: t('rc.cashier'), cell: (r: SaleListRow) => r.cashier_name, mobile: 'detail' as const }] : []),
    { key: 'items', header: t('sales.items'), cell: (r) => r.items_count, align: 'right', mobile: 'detail' },
    { key: 'methods', header: t('sales.methods'), cell: (r) => (r.methods ? r.methods.split(',').map((m) => t(`pay.${m}`)).join(', ') : t('pay.credit')), mobile: 'detail' },
    { key: 'status', header: t('c.status'), cell: (r) => <SaleStatus status={r.status} balance={r.balance} />, mobile: 'value' },
    ...(showCost ? [{ key: 'profit', header: t('sales.profit'), align: 'right' as const, cell: (r: SaleListRow) => <Money value={r.total - r.cost_total} />, mobile: 'detail' as const }] : []),
    { key: 'balance', header: t('sales.balance'), align: 'right', cell: (r) => (r.balance > 0 ? <Money value={r.balance} className="text-amber-700" /> : '—'), mobile: 'detail' },
    { key: 'total', header: t('c.total'), align: 'right', cell: (r) => <Money value={r.total} className={r.status === 'voided' ? 'text-plum-400 line-through' : 'font-semibold'} />, mobile: 'value' },
  ];
  return (
    <div className="animate-in">
      <PageHeader
        title={isEmployee ? t('nav.mySales') : t('sales.title')}
        subtitle={<><RangeLabel startDate={startDate} endDate={endDate} /> · {completed.length} · {f.money(total)}</>}
        actions={canExport && (
          <a href={`/api/export/sales?${exportQuery}`} className="inline-flex h-10 items-center gap-2 rounded-lg border border-plum-200 bg-white px-4 text-sm font-semibold text-plum-800 hover:bg-plum-50">
            <Download className="size-4" />{t('c.exportCsv')}
          </a>
        )}
      />
      <Card>
        <div className="flex flex-col gap-3 border-b border-plum-100 p-4 sm:flex-row sm:flex-wrap sm:items-end">
          <RangeFilter value={range} />
          <SearchParamInput placeholder={`${t('sales.receipt')} / ${t('pos.customer')}`} />
          <Select value={status} className="sm:w-40" aria-label={t('c.status')} onChange={(e) => {
            const q = new URLSearchParams(sp.toString());
            q.set('status', e.target.value);
            router.replace(`${pathname}?${q}`);
          }}>
            <option value="all">{t('c.all')}</option>
            <option value="completed">{t('sales.completed')}</option>
            <option value="voided">{t('sales.voided')}</option>
            <option value="credit">{t('sales.credit')}</option>
          </Select>
        </div>
        <DataTable rows={rows} columns={cols} rowKey={(r) => r.id} href={(r) => (isEmployee ? `/receipt/${r.id}` : `/sales/${r.id}`)} empty={t('sales.empty')} testId="sales-table" />
      </Card>
    </div>
  );
}
