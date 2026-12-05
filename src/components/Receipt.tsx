'use client';

import { Fragment } from 'react';
import Link from 'next/link';
import { Printer, FileDown, MessageCircle, MessageSquare, ArrowLeft, ShoppingBag } from 'lucide-react';
import { useI18n, LangSwitch } from './i18n';
import { Button, cx, useFormat } from './ui';
import type { SaleDetail } from '@/lib/services/sales';
import { normalizePhone } from '@/lib/validation';

type Store = { name: string; phone: string | null; email: string | null; address: string | null; logo_asset_id: string | null; receipt_footer: string; receipt_width: '58mm' | '80mm' | 'a4' };

export function ReceiptView({ sale, store, backHref, canSellAgain }: { sale: SaleDetail; store: Store; backHref: string; canSellAgain: boolean }) {
  const { t } = useI18n();
  const f = useFormat();
  const salePayments = sale.payments.filter((p) => p.kind === 'sale');
  const phone = normalizePhone(sale.customer_phone);

  const message = [
    t('rc.msgIntro', { store: store.name }),
    `${t('rc.no')} ${sale.receipt_no} · ${f.dateTime(sale.created_at)}`,
    sale.customer_name ? `${t('rc.customer')}: ${sale.customer_name}` : null,
    '',
    ...sale.items.map((i) => `${i.quantity} × ${i.product_name} — ${f.money(i.line_subtotal)}`),
    sale.discount > 0 ? `${t('pos.discount')}: −${f.money(sale.discount)}` : null,
    `${t('c.total')}: ${f.money(sale.total)}`,
    `${t('rc.paid')}: ${f.money(sale.paid_total)}`,
    sale.balance > 0 ? `${t('rc.balance')}: ${f.money(sale.balance)}` : null,
    sale.status === 'voided' ? t('rc.voided') : null,
    '',
    store.receipt_footer,
  ].filter((x) => x !== null).join('\n');
  const wa = `https://wa.me/${phone ?? ''}?text=${encodeURIComponent(message)}`;
  const sms = `sms:${phone ? '+' + phone : ''}?body=${encodeURIComponent(message)}`;

  const width = store.receipt_width;
  return (
    <div className="min-h-dvh bg-plum-50/60 pb-10 print:bg-white print:pb-0">
      <div className="no-print sticky top-0 z-10 border-b border-plum-100 bg-white/95 backdrop-blur">
        <div className="mx-auto flex max-w-3xl flex-wrap items-center gap-2 px-3 py-2.5">
          <Link href={backHref} className="inline-flex h-9 items-center gap-1.5 rounded-lg px-2 text-sm font-semibold text-plum-700 hover:bg-plum-50"><ArrowLeft className="size-4" />{t('c.back')}</Link>
          {canSellAgain && (
            <Link href="/pos" className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-plum-800 px-3 text-sm font-semibold text-white hover:bg-plum-700" data-testid="new-sale"><ShoppingBag className="size-4" />{t('pos.newSale')}</Link>
          )}
          <div className="ml-auto"><LangSwitch /></div>
        </div>
      </div>

      <div className="mx-auto mt-4 flex max-w-3xl flex-col items-center gap-4 px-3 print:mt-0 print:block print:px-0">
        <div className="no-print grid w-full max-w-md grid-cols-2 gap-2 sm:grid-cols-4">
          <Button variant="primary" onClick={() => window.print()} data-testid="print"><Printer className="size-4" />{t('rc.print')}</Button>
          <Button variant="secondary" onClick={() => window.print()} title={t('rc.pdfHint')}><FileDown className="size-4" />{t('rc.pdf')}</Button>
          <a href={wa} target="_blank" rel="noopener noreferrer" data-testid="share-whatsapp" className="inline-flex h-10 items-center justify-center gap-2 rounded-lg bg-[#1f7a4d] px-3 text-sm font-semibold text-white hover:bg-[#19683f]">
            <MessageCircle className="size-4" />WhatsApp
          </a>
          <a href={sms} data-testid="share-sms" className="inline-flex h-10 items-center justify-center gap-2 rounded-lg border border-plum-200 bg-white px-3 text-sm font-semibold text-plum-800 hover:bg-plum-50">
            <MessageSquare className="size-4" />SMS
          </a>
        </div>
        <p className="no-print -mt-2 max-w-md text-center text-xs text-plum-600">{t('rc.shareNote')}</p>

        <article
          data-testid="receipt"
          className={cx(
            'print-area relative w-full rounded-xl border border-plum-100 bg-white p-5 font-mono text-[12.5px] leading-relaxed text-black shadow-sm',
            width === 'a4' ? 'max-w-2xl font-sans text-sm' : width === '58mm' ? 'receipt-58mm max-w-[260px]' : 'receipt-80mm max-w-[340px]',
          )}
        >
          {sale.status === 'voided' && (
            <div className="mb-3 rounded border-2 border-red-700 py-1 text-center text-base font-bold tracking-widest text-red-700">{t('rc.voided')}</div>
          )}
          <header className="text-center">
            {store.logo_asset_id && (
              // eslint-disable-next-line @next/next/no-img-element
              <img src="/api/logo" alt="" className="mx-auto mb-2 max-h-16 w-auto" />
            )}
            <h1 className="font-display text-lg font-bold tracking-[0.12em]">{store.name}</h1>
            {store.address && <p>{store.address}</p>}
            {(store.phone || store.email) && <p>{[store.phone, store.email].filter(Boolean).join(' · ')}</p>}
          </header>
          <hr className="my-3 border-dashed border-black/40" />
          <dl className="grid grid-cols-[auto_1fr] gap-x-3">
            <dt>{t('rc.no')}</dt><dd className="text-right font-bold">{sale.receipt_no}</dd>
            <dt>{t('c.date')}</dt><dd className="text-right">{f.dateTime(sale.created_at)}</dd>
            <dt>{t('rc.cashier')}</dt><dd className="text-right">{sale.cashier_name}</dd>
            {sale.customer_name && <><dt>{t('rc.customer')}</dt><dd className="text-right">{sale.customer_name}</dd></>}
            {sale.customer_phone && <><dt>{t('c.phone')}</dt><dd className="text-right">{sale.customer_phone}</dd></>}
          </dl>
          <hr className="my-3 border-dashed border-black/40" />
          <table className="w-full">
            <thead>
              <tr className="text-left"><th className="font-semibold">{t('rc.item')}</th><th className="text-right font-semibold">{t('c.total')}</th></tr>
            </thead>
            <tbody>
              {sale.items.map((i) => (
                <tr key={i.line_no} className="align-top">
                  <td className="py-1 pr-2">
                    <div>{i.product_name}{i.volume_ml ? ` ${i.volume_ml}ml` : ''}</div>
                    <div className="text-black/70">{i.quantity} × {f.money(i.unit_price)}</div>
                  </td>
                  <td className="num py-1 text-right">{f.money(i.line_subtotal)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <hr className="my-3 border-dashed border-black/40" />
          <dl className="grid grid-cols-[1fr_auto] gap-x-3">
            <dt>{t('pos.subtotal')}</dt><dd className="num text-right">{f.money(sale.subtotal)}</dd>
            {sale.discount > 0 && <><dt>{t('pos.discount')}{sale.discount_type === 'percent' ? ` (${sale.discount_value / 100}%)` : ''}</dt><dd className="num text-right">−{f.money(sale.discount)}</dd></>}
            <dt className="text-base font-bold">{t('c.total')}</dt><dd className="num text-right text-base font-bold">{f.money(sale.total)}</dd>
          </dl>
          <hr className="my-3 border-dashed border-black/40" />
          <dl className="grid grid-cols-[1fr_auto] gap-x-3">
            {salePayments.map((p) => <Fragment key={p.id}><dt>{t(`pay.${p.method}`)}</dt><dd className="num text-right">{f.money(p.amount)}</dd></Fragment>)}
            {salePayments.length === 0 && <><dt>{t('pay.credit')}</dt><dd className="num text-right">{f.money(0)}</dd></>}
            {sale.payments.filter((p) => p.kind === 'refund').map((p) => <Fragment key={p.id}><dt>{t('pk.refund')} · {t(`pay.${p.method}`)}</dt><dd className="num text-right">{f.money(p.amount)}</dd></Fragment>)}
            {sale.cash_tendered != null && <><dt>{t('rc.tendered')}</dt><dd className="num text-right">{f.money(sale.cash_tendered)}</dd><dt>{t('rc.change')}</dt><dd className="num text-right">{f.money(sale.change_given)}</dd></>}
            <dt className="font-semibold">{t('rc.paid')}</dt><dd className="num text-right font-semibold">{f.money(sale.paid_total)}</dd>
            {sale.balance > 0 && <><dt className="font-bold">{t('rc.balance')}</dt><dd className="num text-right font-bold">{f.money(sale.balance)}</dd></>}
          </dl>
          {sale.note && <p className="mt-3 text-black/80">{sale.note}</p>}
          <hr className="my-3 border-dashed border-black/40" />
          <p className="whitespace-pre-line text-center">{store.receipt_footer}</p>
        </article>
      </div>
    </div>
  );
}
