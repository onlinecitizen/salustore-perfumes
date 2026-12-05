'use client';

import { useState } from 'react';
import { Plus, Download } from 'lucide-react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useI18n } from '@/components/i18n';
import { Button, Card, Checkbox, Money, PageHeader, Stat, useFormat } from '@/components/ui';
import { DataTable, type Column } from '@/components/DataTable';
import { SearchParamInput } from '@/components/RangeFilter';
import { CustomerForm } from './CustomerForm';
import type { CustomerRow } from '@/lib/services/customers';

export function CustomersView({ rows, canWrite, canExport, totalDebt }: { rows: CustomerRow[]; canWrite: boolean; canExport: boolean; totalDebt: number }) {
  const { t } = useI18n();
  const f = useFormat();
  const router = useRouter();
  const pathname = usePathname();
  const sp = useSearchParams();
  const [open, setOpen] = useState(false);
  const debtors = rows.filter((r) => r.balance > 0).length;
  const cols: Column<CustomerRow>[] = [
    { key: 'name', header: t('c.name'), cell: (c) => c.name, mobile: 'title' },
    { key: 'phone', header: t('c.phone'), cell: (c) => c.phone ?? '—', mobile: 'sub' },
    { key: 'count', header: t('cust.salesCount'), align: 'right', cell: (c) => c.sales_count, mobile: 'detail' },
    { key: 'purch', header: t('cust.purchases'), align: 'right', cell: (c) => <Money value={c.total_purchases} />, mobile: 'detail' },
    { key: 'last', header: t('cust.lastPurchase'), cell: (c) => f.dateTime(c.last_purchase_at), mobile: 'detail' },
    { key: 'debt', header: t('cust.debt'), align: 'right', cell: (c) => (c.balance > 0 ? <Money value={c.balance} className="font-semibold text-amber-700" /> : <span className="text-plum-400">—</span>), mobile: 'value' },
  ];
  return (
    <div className="animate-in">
      <PageHeader title={t('cust.title')}
        actions={<>
          {canExport && <a href={`/api/export/customers?${sp.has('debt') ? 'debt=1' : ''}`} className="inline-flex h-10 items-center gap-2 rounded-lg border border-plum-200 bg-white px-4 text-sm font-semibold text-plum-800 hover:bg-plum-50"><Download className="size-4" />{t('c.exportCsv')}</a>}
          {canWrite && <Button onClick={() => setOpen(true)}><Plus className="size-4" />{t('cust.new')}</Button>}
        </>} />
      <div className="mb-4 grid grid-cols-2 gap-3 sm:grid-cols-3">
        <Stat label={t('cust.totalDebt')} value={<Money value={totalDebt} />} tone="dark" />
        <Stat label={t('cust.withDebt')} value={f.num(debtors)} />
        <Stat label={t('nav.customers')} value={f.num(rows.length)} />
      </div>
      <Card>
        <div className="flex flex-col gap-3 border-b border-plum-100 p-4 sm:flex-row sm:items-center">
          <SearchParamInput placeholder={`${t('c.name')} / ${t('c.phone')}`} />
          <Checkbox id="debt-only" label={t('cust.withDebt')} checked={sp.get('debt') === '1'} onChange={(v) => {
            const q = new URLSearchParams(sp.toString());
            if (v) q.set('debt', '1'); else q.delete('debt');
            router.replace(`${pathname}?${q}`);
          }} />
        </div>
        <DataTable rows={rows} columns={cols} rowKey={(c) => c.id} href={(c) => `/customers/${c.id}`} empty={t('cust.empty')} />
      </Card>
      {canWrite && <CustomerForm open={open} onClose={() => setOpen(false)} />}
    </div>
  );
}
