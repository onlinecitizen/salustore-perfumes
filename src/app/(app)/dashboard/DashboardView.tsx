'use client';

import Link from 'next/link';
import { TrendingUp, CalendarDays, CalendarRange, Banknote, Boxes, HandCoins, AlertTriangle, ShoppingBag, PackagePlus, Wallet, Receipt } from 'lucide-react';
import { useI18n } from '@/components/i18n';
import { Card, CardHeader, EmptyState, Money, PageHeader, Stat, Badge, useFormat } from '@/components/ui';
import { BarChart } from '@/components/BarChart';
import { SaleStatus } from '@/components/SaleStatus';
import type { getDashboard } from '@/lib/services/reports';
import { parseYmd } from '@/lib/dates';

type D = Awaited<ReturnType<typeof getDashboard>>;

export function DashboardView({ d, canWrite }: { d: D; canWrite: boolean }) {
  const { t, lang } = useI18n();
  const f = useFormat();
  const chart = d.days.map((x) => {
    const { y, m, d: dd } = parseYmd(x.date);
    const dt = new Date(Date.UTC(y, m - 1, dd));
    return {
      label: new Intl.DateTimeFormat(lang === 'sw' ? 'sw-TZ' : 'en-GB', { timeZone: 'UTC', weekday: 'long', day: 'numeric', month: 'short' }).format(dt),
      sub: new Intl.DateTimeFormat(lang === 'sw' ? 'sw-TZ' : 'en-GB', { timeZone: 'UTC', weekday: 'short' }).format(dt),
      value: x.revenue,
    };
  });
  const weekTotal = d.days.reduce((s, x) => s + x.revenue, 0);

  return (
    <div className="animate-in">
      <PageHeader
        title={t('dash.title')}
        subtitle={f.date(d.days[6].date)}
        actions={
          canWrite && (
            <>
              <Link href="/pos" className="inline-flex h-10 items-center gap-2 rounded-lg bg-plum-800 px-4 text-sm font-semibold text-white shadow-sm hover:bg-plum-700">
                <ShoppingBag className="size-4" /> {t('dash.newSale')}
              </Link>
              <Link href="/products?new=1" className="inline-flex h-10 items-center gap-2 rounded-lg border border-plum-200 bg-white px-4 text-sm font-semibold text-plum-800 hover:bg-plum-50">
                <PackagePlus className="size-4" /> {t('dash.addProduct')}
              </Link>
              <Link href="/expenses?new=1" className="inline-flex h-10 items-center gap-2 rounded-lg border border-plum-200 bg-white px-4 text-sm font-semibold text-plum-800 hover:bg-plum-50">
                <Wallet className="size-4" /> {t('dash.addExpense')}
              </Link>
            </>
          )
        }
      />

      <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-3" data-testid="kpis">
        <Stat tone="dark" label={t('dash.netToday')} value={<Money value={d.today.net_profit} className={d.today.net_profit < 0 ? '!text-red-300' : ''} />} icon={<TrendingUp className="size-4" />} sub={t('dash.txToday', { n: d.today.transactions })} />
        <Stat label={t('dash.netMonth')} value={<Money value={d.month.net_profit} />} icon={<CalendarDays className="size-4" />} sub={<>{t('rep.expenses')}: {f.money(d.month.expenses)}</>} />
        <Stat label={t('dash.netYear')} value={<Money value={d.year.net_profit} />} icon={<CalendarRange className="size-4" />} />
        <Stat label={t('dash.revenueToday')} value={<Money value={d.today.revenue} />} icon={<Banknote className="size-4" />} sub={<>{t('dash.profit')}: {f.money(d.today.gross_profit)}</>} />
        <Stat label={t('dash.inventoryValue')} value={<Money value={d.inventoryValue} />} icon={<Boxes className="size-4" />} />
        <Stat label={t('dash.debt')} value={<Money value={d.debt} />} icon={<HandCoins className="size-4" />} />
      </div>

      <div className="mt-4 grid gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader title={t('dash.chart')} action={<span className="text-xs font-semibold text-plum-700"><Money value={weekTotal} /></span>} />
          <div className="px-3 pb-8 pt-5 sm:px-5">
            {weekTotal === 0 && d.days.every((x) => x.revenue === 0) ? <EmptyState title={t('dash.noSales')} /> : <BarChart data={chart} label={t('dash.chart')} />}
          </div>
        </Card>

        <Card>
          <CardHeader title={t('dash.lowStock')} icon={<AlertTriangle className="size-4 text-amber-600" />} action={d.lowStock.length > 0 && <Badge tone="amber">{d.lowStock.length}</Badge>} />
          {d.lowStock.length === 0 ? (
            <EmptyState title={t('dash.noLowStock')} />
          ) : (
            <ul className="divide-y divide-plum-50">
              {d.lowStock.map((p) => (
                <li key={p.id}>
                  <Link href={`/products/${p.id}`} className="flex items-center justify-between gap-3 px-4 py-2.5 text-sm hover:bg-plum-50/60 sm:px-5">
                    <span className="min-w-0">
                      <span className="block truncate font-medium text-plum-950">{p.name}</span>
                      <span className="text-xs text-plum-500">{p.sku}</span>
                    </span>
                    <Badge tone={p.stock_qty === 0 ? 'red' : 'amber'}>{p.stock_qty === 0 ? t('pos.outOfStock') : t('dash.left', { n: p.stock_qty })}</Badge>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>

      <Card className="mt-4">
        <CardHeader title={t('dash.recent')} icon={<Receipt className="size-4 text-plum-500" />} action={<Link href="/sales" className="text-xs font-semibold text-plum-700 hover:underline">{t('c.more')} →</Link>} />
        {d.recent.length === 0 ? (
          <EmptyState title={t('dash.noSales')} />
        ) : (
          <ul className="divide-y divide-plum-50">
            {d.recent.map((s) => (
              <li key={s.id}>
                <Link href={`/sales/${s.id}`} className="flex items-center gap-3 px-4 py-3 text-sm hover:bg-plum-50/60 sm:px-5">
                  <span className="min-w-0 flex-1">
                    <span className="block font-medium text-plum-950">{s.receipt_no} <span className="font-normal text-plum-500">· {s.customer_name ?? t('pos.walkIn')}</span></span>
                    <span className="text-xs text-plum-500">{f.dateTime(s.created_at)} · {s.cashier_name}</span>
                  </span>
                  <SaleStatus status={s.status} balance={s.balance} />
                  <Money value={s.total} className="font-semibold" />
                </Link>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}
