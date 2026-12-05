'use client';

import Link from 'next/link';
import { Download, Info } from 'lucide-react';
import { useI18n } from '@/components/i18n';
import { Card, CardHeader, Money, PageHeader, Stat, useFormat, EmptyState } from '@/components/ui';
import { BarChart } from '@/components/BarChart';
import { DataTable, type Column } from '@/components/DataTable';
import { RangeFilter, RangeLabel } from '@/components/RangeFilter';
import { MovementKind } from '@/components/MovementKind';
import { SaleStatus } from '@/components/SaleStatus';
import type { Report } from '@/lib/services/reports';
import type { RangeInput } from '@/lib/dates';
import type { SaleListRow } from '@/lib/services/sales';

function Simple({ head, rows }: { head: React.ReactNode[]; rows: React.ReactNode[][] }) {
  const { t } = useI18n();
  if (rows.length === 0) return <p className="px-4 py-4 text-sm text-plum-500">{t('rep.noData')}</p>;
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead className="bg-plum-50/50 text-xs uppercase tracking-wide text-plum-600">
          <tr>{head.map((h, i) => <th key={i} className={`whitespace-nowrap px-4 py-2 ${i === 0 ? 'text-left' : 'text-right'}`}>{h}</th>)}</tr>
        </thead>
        <tbody className="divide-y divide-plum-50">
          {rows.map((r, i) => <tr key={i}>{r.map((c, j) => <td key={j} className={`px-4 py-2 ${j === 0 ? 'text-left' : 'num text-right'}`}>{c}</td>)}</tr>)}
        </tbody>
      </table>
    </div>
  );
}

export function ReportsView({ r, range, query, canExport }: { r: Report; range: RangeInput; query: string; canExport: boolean }) {
  const { t, lang } = useI18n();
  const f = useFormat();
  const tt = r.totals;
  const byQty = [...r.products].sort((a, b) => b.qty - a.qty).slice(0, 10);
  const byRev = [...r.products].sort((a, b) => b.revenue - a.revenue).slice(0, 10);
  const byProfit = [...r.products].sort((a, b) => b.profit - a.profit);
  const points = r.series.points.map((p) => ({
    label: r.series.granularity === 'day'
      ? new Intl.DateTimeFormat(lang === 'sw' ? 'sw-TZ' : 'en-GB', { timeZone: 'UTC', day: 'numeric', month: 'short' }).format(new Date(p.label + 'T00:00:00Z'))
      : new Intl.DateTimeFormat(lang === 'sw' ? 'sw-TZ' : 'en-GB', { timeZone: 'UTC', month: 'short', year: '2-digit' }).format(new Date(p.label + '-01T00:00:00Z')),
    value: p.revenue,
  }));
  const txCols: Column<SaleListRow>[] = [
    { key: 'r', header: t('sales.receipt'), cell: (s) => s.receipt_no, mobile: 'title' },
    { key: 'd', header: t('c.date'), cell: (s) => f.dateTime(s.created_at), mobile: 'sub' },
    { key: 'c', header: t('pos.customer'), cell: (s) => s.customer_name ?? t('pos.walkIn'), mobile: 'sub' },
    { key: 'e', header: t('rc.cashier'), cell: (s) => s.cashier_name, mobile: 'detail' },
    { key: 's', header: t('c.status'), cell: (s) => <SaleStatus status={s.status} balance={s.balance} />, mobile: 'value' },
    { key: 'p', header: t('sales.profit'), align: 'right', cell: (s) => <Money value={s.total - s.cost_total} />, mobile: 'detail' },
    { key: 't', header: t('c.total'), align: 'right', cell: (s) => <Money value={s.total} className="font-semibold" />, mobile: 'value' },
  ];
  const linkBtn = 'inline-flex h-10 items-center gap-2 rounded-lg border border-plum-200 bg-white px-4 text-sm font-semibold text-plum-800 hover:bg-plum-50';
  return (
    <div className="animate-in" data-testid="reports">
      <PageHeader title={t('rep.title')} subtitle={<><RangeLabel startDate={r.range.startDate} endDate={r.range.endDate} /> · {r.timezone} · TZS</>}
        actions={canExport && <>
          <a href={`/api/export/report?${query}`} className={linkBtn}><Download className="size-4" />{t('rep.title')} CSV</a>
          <a href={`/api/export/sales?${query}`} className={linkBtn}><Download className="size-4" />{t('nav.sales')} CSV</a>
        </>} />
      <Card className="mb-4 p-4"><RangeFilter value={range} /></Card>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat tone="dark" label={t('rep.netProfit')} value={<Money value={tt.net_profit} />} />
        <Stat label={t('rep.revenue')} value={<Money value={tt.revenue} />} sub={`${t('rep.grossSales')}: ${f.money(tt.gross_sales)}`} />
        <Stat label={t('rep.grossProfit')} value={<Money value={tt.gross_profit} />} sub={`${t('rep.cogs')}: ${f.money(tt.cogs)}`} />
        <Stat label={t('rep.expenses')} value={<Money value={tt.expenses} />} />
        <Stat label={t('rep.discounts')} value={<Money value={tt.discounts} />} />
        <Stat label={t('rep.transactions')} value={f.num(tt.transactions)} sub={tt.voids_count ? `${t('rep.voids')}: ${tt.voids_count} (${f.money(tt.voids_value)})` : undefined} />
        <Stat label={t('rep.avg')} value={<Money value={tt.avg_transaction} />} />
        <Stat label={t('rep.outstandingNow')} value={<Money value={r.debt.outstanding} />} sub={`${t('rep.collected')}: ${f.money(r.debt.collected)}`} />
      </div>
      <p className="mt-3 flex gap-2 rounded-xl bg-gold-50 p-3 text-xs text-plum-800"><Info className="mt-0.5 size-4 shrink-0 text-gold-600" />{t('rep.definitions')} {t('rep.voidNote')}</p>

      <Card className="mt-4">
        <CardHeader title={t('rep.trend')} />
        <div className="px-3 pb-8 pt-5 sm:px-5">{points.length === 0 ? <EmptyState title={t('rep.noData')} /> : <BarChart data={points} label={t('rep.trend')} />}</div>
      </Card>

      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        <Card><CardHeader title={t('rep.bestQty')} /><Simple head={[t('rc.item'), t('rep.qtySold'), t('rep.revenue')]} rows={byQty.map((p) => [p.name, f.num(p.qty), <Money key="m" value={p.revenue} />])} /></Card>
        <Card><CardHeader title={t('rep.bestRevenue')} /><Simple head={[t('rc.item'), t('rep.revenue'), t('rep.qtySold')]} rows={byRev.map((p) => [p.name, <Money key="m" value={p.revenue} />, f.num(p.qty)])} /></Card>
        <Card className="lg:col-span-2"><CardHeader title={t('rep.profitByProduct')} />
          <Simple head={[t('rc.item'), t('rep.qtySold'), t('rep.revenue'), t('rep.cogs'), t('rep.grossProfit')]}
            rows={byProfit.map((p) => [<Link key="l" href={`/products/${p.product_id}`} className="hover:underline">{p.name}</Link>, f.num(p.qty), <Money key="r" value={p.revenue} />, <Money key="c" value={p.cogs} />, <Money key="p" value={p.profit} className="font-semibold" />])} />
        </Card>
        <Card><CardHeader title={t('rep.byMethod')} />
          <Simple head={[t('pos.payment'), t('rep.salesCollected'), t('rep.debtCollected')]}
            rows={[...r.paymentMethods.map((m) => [t(`pay.${m.method}`), <Money key="s" value={m.sales} />, <Money key="d" value={m.collections} />]),
              ...(r.debt.creditIssued !== 0 ? [[t('rep.creditRow'), <Money key="c" value={r.debt.creditIssued} />, '—']] : [])]} />
        </Card>
        <Card><CardHeader title={t('rep.byEmployee')} />
          <Simple head={[t('rc.cashier'), t('rep.transactions'), t('rep.revenue'), t('rep.grossProfit')]}
            rows={r.employees.map((e) => [e.name, f.num(e.transactions), <Money key="r" value={e.revenue} />, <Money key="p" value={e.profit} />])} />
        </Card>
        <Card><CardHeader title={t('rep.debt')} />
          <dl className="grid grid-cols-3 gap-2 border-b border-plum-100 p-4 text-center text-sm">
            <div><dt className="text-xs text-plum-600">{t('rep.creditIssued')}</dt><dd className="font-semibold"><Money value={r.debt.creditIssued} /></dd></div>
            <div><dt className="text-xs text-plum-600">{t('rep.collected')}</dt><dd className="font-semibold"><Money value={r.debt.collected} /></dd></div>
            <div><dt className="text-xs text-plum-600">{t('rep.outstandingNow')}</dt><dd className="font-semibold"><Money value={r.debt.outstanding} /></dd></div>
          </dl>
          <Simple head={[t('pos.customer'), t('cust.debt')]} rows={r.debt.debtors.slice(0, 15).map((d) => [<Link key="l" href={`/customers/${d.id}`} className="hover:underline">{d.name}</Link>, <Money key="m" value={d.balance} />])} />
        </Card>
        <Card><CardHeader title={t('rep.stock')} />
          <Simple head={[t('c.status'), t('rep.count'), t('inv.change'), t('inv.valueChange')]} rows={r.stock.map((s) => [<MovementKind key="k" kind={s.kind} />, s.count, s.qty, <Money key="v" value={s.value} />])} />
        </Card>
        <Card className="lg:col-span-2"><CardHeader title={t('rep.inventory')} action={<Money value={r.inventory.value} className="text-sm font-semibold" />} />
          <Simple head={[t('rc.item'), t('prod.stock'), t('prod.stockValue'), t('prod.retailValue')]}
            rows={r.inventory.items.map((p) => [p.name, f.num(p.stock_qty), <Money key="v" value={p.stock_value} />, <Money key="r" value={p.stock_qty * p.price} />])} />
        </Card>
      </div>

      <Card className="mt-4">
        <CardHeader title={`${t('rep.history')} (${r.transactions.length})`} />
        <DataTable rows={r.transactions} columns={txCols} rowKey={(s) => s.id} href={(s) => `/sales/${s.id}`} empty={t('sales.empty')} />
      </Card>
    </div>
  );
}
