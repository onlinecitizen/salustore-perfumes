'use client';

import Link from 'next/link';
import { useState } from 'react';
import { ArrowLeft, HandCoins, Pencil, Undo2, Phone } from 'lucide-react';
import { useI18n } from '@/components/i18n';
import { Badge, Button, Card, CardHeader, ConfirmDialog, Field, Input, Modal, Money, MoneyInput, PageHeader, Select, Stat, useAction, useFormat } from '@/components/ui';
import { SaleStatus } from '@/components/SaleStatus';
import { CustomerForm } from '../CustomerForm';
import { rpc } from '@/lib/client';
import type { getCustomer } from '@/lib/services/customers';

type D = Awaited<ReturnType<typeof getCustomer>>;
const METHODS = ['cash', 'mpesa', 'tigopesa', 'airtel', 'bank'] as const;

export function CustomerDetailView({ d, canWrite, canCollect }: { d: D; canWrite: boolean; canCollect: boolean }) {
  const { t, lang } = useI18n();
  const f = useFormat();
  const c = d.customer;
  const { run, pending } = useAction();
  const [edit, setEdit] = useState(false);
  const [repay, setRepay] = useState(false);
  const [reverse, setReverse] = useState<string | null>(null);
  const unpaid = d.sales.filter((s) => s.balance > 0);
  return (
    <div className="animate-in">
      <Link href="/customers" className="mb-2 inline-flex items-center gap-1 text-sm font-semibold text-plum-700 hover:underline"><ArrowLeft className="size-4" />{t('nav.customers')}</Link>
      <PageHeader
        title={<span className="flex items-center gap-2">{c.name}{c.archived && <Badge tone="gray">{t('c.archived')}</Badge>}</span>}
        subtitle={<span className="flex flex-wrap items-center gap-2">{c.phone && <a href={`tel:${c.phone}`} className="inline-flex items-center gap-1 hover:underline"><Phone className="size-3.5" />{c.phone}</a>}{c.notes && <span>· {c.notes}</span>}</span>}
        actions={<>
          {canCollect && c.balance > 0 && <Button onClick={() => setRepay(true)} data-testid="record-repayment"><HandCoins className="size-4" />{t('cust.repay')}</Button>}
          {canWrite && <Button variant="secondary" onClick={() => setEdit(true)}><Pencil className="size-4" />{t('c.edit')}</Button>}
        </>}
      />
      <div className="mb-4 grid grid-cols-2 gap-3 sm:grid-cols-3">
        <Stat tone="dark" label={t('cust.debt')} value={<Money value={c.balance} />} sub={`${unpaid.length} · ${t('cust.unpaid')}`} />
        <Stat label={t('cust.purchases')} value={<Money value={c.total_purchases} />} sub={`${c.sales_count} · ${t('cust.salesCount')}`} />
        <Stat label={t('cust.lastPurchase')} value={<span className="text-base">{f.dateTime(c.last_purchase_at)}</span>} />
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader title={t('cust.salesHistory')} />
          <ul className="divide-y divide-plum-50">
            {d.sales.length === 0 && <li className="px-4 py-4 text-sm text-plum-500">{t('c.none')}</li>}
            {d.sales.map((s) => (
              <li key={s.id}>
                <Link href={`/sales/${s.id}`} className="flex items-center gap-3 px-4 py-2.5 text-sm hover:bg-plum-50/60">
                  <span className="min-w-0 flex-1"><span className="font-medium">{s.receipt_no}</span><span className="block text-xs text-plum-500">{f.dateTime(s.created_at)}</span></span>
                  <SaleStatus status={s.status} balance={s.balance} />
                  <span className="text-right"><Money value={s.total} className="block font-semibold" />{s.balance > 0 && <span className="text-xs text-amber-700">{t('sales.balance')}: {f.money(s.balance)}</span>}</span>
                </Link>
              </li>
            ))}
          </ul>
        </Card>
        <Card>
          <CardHeader title={t('cust.repayments')} />
          <ul className="divide-y divide-plum-50">
            {d.repayments.length === 0 && <li className="px-4 py-4 text-sm text-plum-500">{t('c.none')}</li>}
            {d.repayments.map((r) => (
              <li key={r.id} className={`flex items-center gap-3 px-4 py-2.5 text-sm ${r.reversed_at ? 'opacity-60' : ''}`}>
                <span className="min-w-0 flex-1">
                  <span className="font-medium">{t(`pay.${r.method}`)}</span>{r.reference && <span className="text-plum-500"> · {r.reference}</span>}
                  <span className="block text-xs text-plum-500">{f.dateTime(r.created_at)} · {r.recorded_by_name}{r.receipts && ` · ${r.receipts}`}</span>
                  {r.note && <span className="block text-xs text-plum-600">{r.note}</span>}
                  {r.reversed_at && <span className="block text-xs text-red-700">{t('prod.reversed')}: {r.reverse_reason}</span>}
                </span>
                <Money value={r.amount} className={`font-semibold ${r.reversed_at ? 'line-through' : ''}`} />
                {canCollect && !r.reversed_at && <Button size="sm" variant="ghost" onClick={() => setReverse(r.id)} aria-label={t('cust.reverse')}><Undo2 className="size-3.5" /></Button>}
              </li>
            ))}
          </ul>
        </Card>
      </div>
      {canWrite && <CustomerForm open={edit} onClose={() => setEdit(false)} initial={{ id: c.id, name: c.name, phone: c.phone, notes: c.notes, archived: c.archived }} />}
      {canCollect && <RepayModal open={repay} onClose={() => setRepay(false)} customerId={c.id} balance={c.balance} unpaid={unpaid} />}
      <ConfirmDialog open={!!reverse} onClose={() => setReverse(null)} danger title={t('cust.reverse')} message={t('act.undoConfirm')} reasonLabel={t('c.reason')} pending={pending}
        onConfirm={async (reason) => { const r = await run(() => rpc('customers.reverseRepayment', { id: reverse, reason }, lang)); if (r !== undefined) setReverse(null); }} />
    </div>
  );
}

function RepayModal({ open, onClose, customerId, balance, unpaid }: { open: boolean; onClose: () => void; customerId: string; balance: number; unpaid: D['sales'] }) {
  const { t, lang } = useI18n();
  const f = useFormat();
  const { run, pending } = useAction();
  const [amount, setAmount] = useState<number | null>(null);
  const [method, setMethod] = useState<(typeof METHODS)[number]>('cash');
  const [saleId, setSaleId] = useState('');
  const [reference, setReference] = useState('');
  const [note, setNote] = useState('');
  const max = saleId ? unpaid.find((s) => s.id === saleId)?.balance ?? 0 : balance;
  const err = amount != null && amount > max ? t('cust.maxRepay', { n: f.money(max) }) : null;
  const save = async () => {
    const r = await run(() => rpc('customers.repay', { customerId, amount, method, saleId: saleId || null, reference: reference || null, note: note || null }, lang));
    if (r !== undefined) { setAmount(null); setReference(''); setNote(''); onClose(); }
  };
  return (
    <Modal open={open} onClose={onClose} title={t('cust.repay')}
      footer={<><Button variant="secondary" onClick={onClose}>{t('c.cancel')}</Button><Button onClick={save} loading={pending} disabled={!amount || amount <= 0 || !!err} data-testid="save-repayment">{t('c.save')}</Button></>}>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label={t('cust.repayFor')} htmlFor="rp-sale" className="sm:col-span-2">
          <Select id="rp-sale" value={saleId} onChange={(e) => setSaleId(e.target.value)}>
            <option value="">{t('cust.oldestFirst')} — {f.money(balance)}</option>
            {unpaid.map((s) => <option key={s.id} value={s.id}>{s.receipt_no} — {f.money(s.balance)}</option>)}
          </Select>
        </Field>
        <Field label={t('c.amount')} htmlFor="rp-amt" error={err} hint={t('cust.maxRepay', { n: f.money(max) })}><MoneyInput id="rp-amt" value={amount} onChange={setAmount} autoFocus data-testid="repay-amount" /></Field>
        <Field label={t('pos.payment')} htmlFor="rp-method">
          <Select id="rp-method" value={method} onChange={(e) => setMethod(e.target.value as typeof method)}>{METHODS.map((m) => <option key={m} value={m}>{t(`pay.${m}`)}</option>)}</Select>
        </Field>
        <Field label={`${t('c.reference')} (${t('c.optional')})`} htmlFor="rp-ref"><Input id="rp-ref" value={reference} onChange={(e) => setReference(e.target.value)} maxLength={120} /></Field>
        <Field label={`${t('c.note')} (${t('c.optional')})`} htmlFor="rp-note"><Input id="rp-note" value={note} onChange={(e) => setNote(e.target.value)} maxLength={300} /></Field>
      </div>
    </Modal>
  );
}
