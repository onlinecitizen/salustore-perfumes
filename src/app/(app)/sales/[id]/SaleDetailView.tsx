'use client';

import Link from 'next/link';
import { useState } from 'react';
import { Ban, Receipt as ReceiptIcon, ArrowLeft } from 'lucide-react';
import { useI18n } from '@/components/i18n';
import { Button, Card, CardHeader, ConfirmDialog, Money, PageHeader, useAction, useFormat, Badge } from '@/components/ui';
import { SaleStatus } from '@/components/SaleStatus';
import { rpc } from '@/lib/client';
import type { SaleDetail } from '@/lib/services/sales';

export function SaleDetailView({ sale, canVoid, showCost }: { sale: SaleDetail; canVoid: boolean; showCost: boolean }) {
  const { t, lang } = useI18n();
  const f = useFormat();
  const { run, pending } = useAction();
  const [voidOpen, setVoidOpen] = useState(false);
  return (
    <div className="animate-in">
      <Link href="/sales" className="mb-2 inline-flex items-center gap-1 text-sm font-semibold text-plum-700 hover:underline"><ArrowLeft className="size-4" />{t('sales.title')}</Link>
      <PageHeader
        title={<span className="flex flex-wrap items-center gap-3">{sale.receipt_no} <SaleStatus status={sale.status} balance={sale.balance} /></span>}
        subtitle={`${f.dateTime(sale.created_at)} · ${sale.cashier_name}`}
        actions={
          <>
            <Link href={`/receipt/${sale.id}`} className="inline-flex h-10 items-center gap-2 rounded-lg bg-plum-800 px-4 text-sm font-semibold text-white hover:bg-plum-700"><ReceiptIcon className="size-4" />{t('rc.title')}</Link>
            {canVoid && sale.status === 'completed' && (
              <Button variant="danger" onClick={() => setVoidOpen(true)} data-testid="void-sale"><Ban className="size-4" />{t('sales.void')}</Button>
            )}
          </>
        }
      />
      {sale.status === 'voided' && (
        <div className="mb-4 rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-900">
          <p className="font-semibold">{t('sales.voidedBy', { name: sale.voided_by_name ?? '—' })} · {f.dateTime(sale.voided_at)}</p>
          <p className="mt-1">{t('c.reason')}: {sale.void_reason}</p>
        </div>
      )}
      <div className="grid gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader title={t('sales.items')} />
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-plum-50/50 text-left text-xs uppercase tracking-wide text-plum-600">
                <tr>
                  <th className="px-4 py-2">{t('rc.item')}</th><th className="px-4 py-2 text-right">{t('c.qty')}</th><th className="px-4 py-2 text-right">{t('c.price')}</th>
                  <th className="px-4 py-2 text-right">{t('pos.discount')}</th><th className="px-4 py-2 text-right">{t('c.total')}</th>
                  {showCost && <><th className="px-4 py-2 text-right">{t('sales.cost')}</th><th className="px-4 py-2 text-right">{t('sales.profit')}</th></>}
                </tr>
              </thead>
              <tbody className="divide-y divide-plum-50">
                {sale.items.map((i) => (
                  <tr key={i.line_no}>
                    <td className="px-4 py-2">
                      <Link href={`/products/${i.product_id}`} className="font-medium hover:underline">{i.product_name}</Link>
                      {i.unit_price !== i.default_price && <div className="text-xs text-amber-700">{t('pos.priceChanged', { p: f.money(i.default_price) })}</div>}
                    </td>
                    <td className="num px-4 py-2 text-right">{i.quantity}</td>
                    <td className="px-4 py-2 text-right"><Money value={i.unit_price} /></td>
                    <td className="px-4 py-2 text-right">{i.discount_alloc ? <Money value={-i.discount_alloc} /> : '—'}</td>
                    <td className="px-4 py-2 text-right font-semibold"><Money value={i.line_total} /></td>
                    {showCost && <><td className="px-4 py-2 text-right"><Money value={i.cost_total} /></td><td className="px-4 py-2 text-right"><Money value={i.line_total - i.cost_total} /></td></>}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
        <Card>
          <CardHeader title={t('c.total')} />
          <dl className="space-y-1.5 p-4 text-sm">
            <Row k={t('pos.subtotal')} v={<Money value={sale.subtotal} />} />
            {sale.discount > 0 && <Row k={t('pos.discount')} v={<Money value={-sale.discount} />} />}
            <Row k={<b>{t('c.total')}</b>} v={<Money value={sale.total} className="font-bold" />} />
            {showCost && <Row k={t('sales.profit')} v={<Money value={sale.total - sale.cost_total} />} />}
            <Row k={t('sales.paid')} v={<Money value={sale.paid_total} />} />
            <Row k={t('sales.balance')} v={<Money value={sale.balance} className={sale.balance > 0 ? 'font-semibold text-amber-700' : ''} />} />
            <Row k={t('pos.customer')} v={sale.customer_id ? <Link className="hover:underline" href={`/customers/${sale.customer_id}`}>{sale.customer_name}</Link> : t('pos.walkIn')} />
            {sale.note && <Row k={t('c.note')} v={sale.note} />}
          </dl>
        </Card>
        <Card className="lg:col-span-3">
          <CardHeader title={t('sales.payments')} />
          <ul className="divide-y divide-plum-50">
            {sale.payments.length === 0 && <li className="px-4 py-3 text-sm text-plum-500">{t('c.none')}</li>}
            {sale.payments.map((p) => (
              <li key={p.id} className="flex flex-wrap items-center gap-2 px-4 py-2.5 text-sm">
                <Badge tone={p.amount < 0 ? 'red' : p.kind === 'repayment' ? 'gold' : 'plum'}>{t(`pk.${p.kind}`)}</Badge>
                <span className="font-medium">{t(`pay.${p.method}`)}</span>
                <span className="text-xs text-plum-500">{f.dateTime(p.created_at)} · {p.created_by_name}</span>
                <Money value={p.amount} className="ml-auto font-semibold" />
              </li>
            ))}
          </ul>
        </Card>
      </div>
      <ConfirmDialog
        open={voidOpen}
        onClose={() => setVoidOpen(false)}
        danger
        title={`${t('sales.void')} ${sale.receipt_no}`}
        message={t('sales.voidConfirm')}
        reasonLabel={t('sales.voidReason')}
        confirmLabel={t('sales.void')}
        pending={pending}
        onConfirm={async (reason) => {
          const r = await run(() => rpc('sales.void', { id: sale.id, reason }, lang));
          if (r !== undefined) setVoidOpen(false);
        }}
      />
    </div>
  );
}

function Row({ k, v }: { k: React.ReactNode; v: React.ReactNode }) {
  return <div className="flex justify-between gap-3"><dt className="text-plum-700">{k}</dt><dd className="text-right">{v}</dd></div>;
}
