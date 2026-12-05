'use client';

import Link from 'next/link';
import { useI18n } from '@/components/i18n';
import { Card, Money, PageHeader, useFormat } from '@/components/ui';
import { DataTable, type Column } from '@/components/DataTable';
import { MovementKind } from '@/components/MovementKind';
import { RangeFilter, RangeLabel } from '@/components/RangeFilter';
import type { RangeInput } from '@/lib/dates';
import type { listMovements } from '@/lib/services/products';

type M = Awaited<ReturnType<typeof listMovements>>[number];

export function InventoryView({ rows, range, startDate, endDate }: { rows: M[]; range: RangeInput; startDate: string | null; endDate: string | null }) {
  const { t } = useI18n();
  const f = useFormat();
  const cols: Column<M>[] = [
    { key: 'date', header: t('c.date'), cell: (m) => f.dateTime(m.created_at), mobile: 'sub' },
    { key: 'product', header: t('rc.item'), cell: (m) => <Link href={`/products/${m.product_id}`} className="font-medium hover:underline">{m.product_name}</Link>, mobile: 'title' },
    { key: 'kind', header: t('c.status'), cell: (m) => <MovementKind kind={m.kind} />, mobile: 'value' },
    { key: 'qty', header: t('inv.change'), align: 'right', cell: (m) => <span className={`num font-semibold ${m.qty_change < 0 ? 'text-red-700' : 'text-emerald-700'}`}>{m.qty_change > 0 ? '+' : ''}{m.qty_change}</span>, mobile: 'value' },
    { key: 'value', header: t('inv.valueChange'), align: 'right', cell: (m) => <Money value={m.value_change} />, mobile: 'detail' },
    { key: 'after', header: t('inv.after'), align: 'right', cell: (m) => m.qty_after, mobile: 'detail' },
    { key: 'reason', header: t('c.reason'), cell: (m) => m.receipt_no ?? m.reason ?? '—', mobile: 'detail' },
    { key: 'by', header: t('c.by'), cell: (m) => m.created_by_name ?? '—', mobile: 'detail' },
  ];
  return (
    <div className="animate-in">
      <PageHeader title={t('inv.title')} subtitle={<RangeLabel startDate={startDate} endDate={endDate} />} />
      <Card>
        <div className="border-b border-plum-100 p-4"><RangeFilter value={range} /></div>
        <DataTable rows={rows} columns={cols} rowKey={(m) => String(m.id)} empty={t('c.noResults')} />
      </Card>
    </div>
  );
}
