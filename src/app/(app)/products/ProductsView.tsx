'use client';

import { useState } from 'react';
import { Plus, Download, AlertTriangle } from 'lucide-react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useI18n } from '@/components/i18n';
import { Badge, Button, Card, Checkbox, Money, PageHeader, Select, Stat, useFormat } from '@/components/ui';
import { DataTable, type Column } from '@/components/DataTable';
import { SearchParamInput } from '@/components/RangeFilter';
import { ProductForm } from './ProductForm';
import { CATEGORIES } from '@/lib/validation';
import type { ProductRow } from '@/lib/services/products';

export function ProductsView({ rows, summary, canWrite, canExport, defaultThreshold, autoNew }: {
  rows: ProductRow[]; summary: { products: number; units: number; cost_value: number; retail_value: number; low_stock: number };
  canWrite: boolean; canExport: boolean; defaultThreshold: number; autoNew: boolean;
}) {
  const { t } = useI18n();
  const f = useFormat();
  const router = useRouter();
  const pathname = usePathname();
  const sp = useSearchParams();
  const [open, setOpen] = useState(autoNew && canWrite);
  const setParam = (k: string, v: string | null) => {
    const q = new URLSearchParams(sp.toString());
    if (v) q.set(k, v); else q.delete(k);
    q.delete('new');
    router.replace(`${pathname}?${q}`);
  };
  const cols: Column<ProductRow>[] = [
    { key: 'name', header: t('c.name'), cell: (p) => p.name, mobile: 'title' },
    { key: 'sku', header: t('prod.id'), cell: (p) => <span className="text-plum-600">{p.sku}</span>, mobile: 'sub' },
    { key: 'cat', header: t('c.category'), cell: (p) => t(`cat.${p.category}`), mobile: 'sub' },
    { key: 'vol', header: 'ml', align: 'right', cell: (p) => p.volume_ml ?? '—', mobile: 'detail' },
    { key: 'price', header: t('prod.price'), align: 'right', cell: (p) => <Money value={p.price} />, mobile: 'detail' },
    { key: 'cost', header: t('prod.cost'), align: 'right', cell: (p) => <Money value={p.avg_cost} />, mobile: 'detail' },
    {
      key: 'stock', header: t('prod.stock'), align: 'right', mobile: 'value',
      cell: (p) => (
        <span className="inline-flex items-center gap-1.5">
          {p.status === 'archived' && <Badge tone="gray">{t('c.archived')}</Badge>}
          {p.stock_qty <= p.low_stock_threshold && p.status === 'active' && <AlertTriangle className="size-3.5 text-amber-600" aria-label={t('dash.lowStock')} />}
          <span className="num font-semibold">{f.num(p.stock_qty)}</span>
        </span>
      ),
    },
    { key: 'value', header: t('prod.stockValue'), align: 'right', cell: (p) => <Money value={p.stock_value} />, mobile: 'detail' },
  ];
  return (
    <div className="animate-in">
      <PageHeader
        title={t('prod.title')}
        subtitle={t('prod.costPolicy')}
        actions={
          <>
            {canExport && <a href={`/api/export/products?${sp.toString()}`} className="inline-flex h-10 items-center gap-2 rounded-lg border border-plum-200 bg-white px-4 text-sm font-semibold text-plum-800 hover:bg-plum-50"><Download className="size-4" />{t('c.exportCsv')}</a>}
            {canWrite && <Button onClick={() => setOpen(true)} data-testid="new-product"><Plus className="size-4" />{t('prod.new')}</Button>}
          </>
        }
      />
      <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label={t('prod.units')} value={f.num(summary.units)} sub={`${summary.products} · ${t('nav.products')}`} />
        <Stat label={t('prod.stockValue')} value={<Money value={summary.cost_value} />} />
        <Stat label={t('prod.retailValue')} value={<Money value={summary.retail_value} />} />
        <Stat label={t('prod.potential')} value={<Money value={summary.retail_value - summary.cost_value} />} sub={summary.low_stock > 0 ? `${summary.low_stock} · ${t('dash.lowStock')}` : undefined} />
      </div>
      <Card>
        <div className="flex flex-col gap-3 border-b border-plum-100 p-4 sm:flex-row sm:flex-wrap sm:items-center">
          <SearchParamInput placeholder={t('c.search')} />
          <Select className="sm:w-52" value={sp.get('category') ?? ''} onChange={(e) => setParam('category', e.target.value || null)} aria-label={t('c.category')}>
            <option value="">{t('c.all')}</option>
            {CATEGORIES.map((c) => <option key={c} value={c}>{t(`cat.${c}`)}</option>)}
          </Select>
          <Select className="sm:w-40" value={sp.get('status') ?? 'active'} onChange={(e) => setParam('status', e.target.value)} aria-label={t('c.status')}>
            <option value="active">{t('c.active')}</option>
            <option value="archived">{t('c.archived')}</option>
            <option value="all">{t('c.all')}</option>
          </Select>
          <Checkbox id="low-only" label={t('prod.lowOnly')} checked={sp.get('low') === '1'} onChange={(v) => setParam('low', v ? '1' : null)} />
        </div>
        <DataTable rows={rows} columns={cols} rowKey={(p) => p.id} href={(p) => `/products/${p.id}`} empty={t('prod.empty')} testId="products-table" />
      </Card>
      {canWrite && <ProductForm open={open} onClose={() => setOpen(false)} defaultThreshold={defaultThreshold} />}
    </div>
  );
}
