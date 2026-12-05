'use client';

import Link from 'next/link';
import { useRef, useState } from 'react';
import { ArrowLeft, PackagePlus, SlidersHorizontal, Pencil, Archive, ArchiveRestore, ImagePlus, Trash2, Undo2 } from 'lucide-react';
import { useI18n } from '@/components/i18n';
import { Badge, Button, Card, CardHeader, ConfirmDialog, Field, Input, Modal, Money, MoneyInput, PageHeader, Select, Stat, useAction, useFormat, useToast } from '@/components/ui';
import { MovementKind } from '@/components/MovementKind';
import { ProductForm } from '../ProductForm';
import { rpc, handle, ClientError } from '@/lib/client';
import type { getProduct } from '@/lib/services/products';
import { mulDivRound } from '@/lib/money';
import { useRouter } from 'next/navigation';

type D = Awaited<ReturnType<typeof getProduct>>;
type Receipt = { id: string; quantity: number; unit_cost: number; total_cost: number; received_on: string; supplier_ref: string | null; note: string | null; created_by_name: string | null; reversed_at: string | null };
type Movement = { id: number; kind: string; qty_change: number; value_change: number; qty_after: number; value_after: number; reason: string | null; receipt_no: string | null; created_by_name: string | null; created_at: string; sale_id: string | null };

export function ProductDetailView({ d, canWrite, today }: { d: D; canWrite: boolean; today: string }) {
  const { t, lang } = useI18n();
  const f = useFormat();
  const p = d.product;
  const router = useRouter();
  const toast = useToast();
  const { run, pending } = useAction();
  const [edit, setEdit] = useState(false);
  const [receive, setReceive] = useState(false);
  const [adjust, setAdjust] = useState(false);
  const [archive, setArchive] = useState(false);
  const [reverse, setReverse] = useState<Receipt | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const receipts = d.receipts as Receipt[];
  const movements = d.movements as Movement[];

  const upload = async (file: File | null, remove = false) => {
    const form = new FormData();
    if (remove) form.set('remove', '1'); else if (file) form.set('file', file);
    try {
      await handle(await fetch(`/api/upload/product/${p.id}`, { method: 'POST', body: form }), lang);
      toast('success', t('c.saved'));
      router.refresh();
    } catch (e) {
      toast('error', e instanceof ClientError ? e.message : t('err.internal'));
    }
  };

  return (
    <div className="animate-in">
      <Link href="/products" className="mb-2 inline-flex items-center gap-1 text-sm font-semibold text-plum-700 hover:underline"><ArrowLeft className="size-4" />{t('nav.products')}</Link>
      <PageHeader
        title={<span className="flex flex-wrap items-center gap-2">{p.name} {p.status === 'archived' && <Badge tone="gray">{t('c.archived')}</Badge>}</span>}
        subtitle={`${p.sku} · ${t(`cat.${p.category}`)}${p.volume_ml ? ` · ${p.volume_ml} ml` : ''}`}
        actions={canWrite && (
          <>
            <Button onClick={() => setReceive(true)} data-testid="receive-stock"><PackagePlus className="size-4" />{t('prod.receive')}</Button>
            <Button variant="secondary" onClick={() => setAdjust(true)}><SlidersHorizontal className="size-4" />{t('prod.adjust')}</Button>
            <Button variant="secondary" onClick={() => setEdit(true)}><Pencil className="size-4" />{t('c.edit')}</Button>
            <Button variant="ghost" onClick={() => setArchive(true)}>{p.status === 'active' ? <><Archive className="size-4" />{t('prod.archive')}</> : <><ArchiveRestore className="size-4" />{t('prod.unarchive')}</>}</Button>
          </>
        )}
      />

      <div className="grid gap-4 lg:grid-cols-[220px_1fr]">
        <Card className="overflow-hidden">
          {p.image_asset_id ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={`/api/assets/${p.image_asset_id}`} alt={p.name} className="aspect-square w-full object-cover" />
          ) : (
            <div className="grid aspect-square w-full place-items-center bg-gradient-to-br from-plum-50 to-gold-50 text-plum-300"><ImagePlus className="size-10" /></div>
          )}
          {canWrite && (
            <div className="flex gap-2 p-3">
              <input ref={fileRef} type="file" accept="image/png,image/jpeg,image/webp" className="hidden" onChange={(e) => upload(e.target.files?.[0] ?? null)} />
              <Button size="sm" variant="secondary" className="flex-1" onClick={() => fileRef.current?.click()}><ImagePlus className="size-3.5" />{t('prod.uploadImage')}</Button>
              {p.image_asset_id && <Button size="sm" variant="ghost" onClick={() => upload(null, true)} aria-label={t('prod.removeImage')}><Trash2 className="size-3.5" /></Button>}
            </div>
          )}
        </Card>
        <div className="grid grid-cols-2 gap-3 md:grid-cols-3">
          <Stat label={t('prod.stock')} value={f.num(p.stock_qty)} sub={`${t('prod.threshold')}: ${p.low_stock_threshold}`} />
          <Stat label={t('prod.price')} value={<Money value={p.price} />} />
          <Stat label={t('prod.cost')} value={<Money value={p.avg_cost} />} sub={`${t('prod.lastCost')}: ${f.money(p.last_cost)}`} />
          <Stat label={t('prod.stockValue')} value={<Money value={p.stock_value} />} />
          <Stat label={t('prod.potential')} value={<Money value={p.stock_qty * p.price - p.stock_value} />} />
          <Stat label={t('prod.sold')} value={f.num(d.sold.qty)} sub={<>{t('rep.revenue')}: {f.money(d.sold.revenue)} · {t('sales.profit')}: {f.money(d.sold.profit)}</>} />
        </div>
      </div>

      <Card className="mt-4">
        <CardHeader title={t('prod.receipts')} />
        {receipts.length === 0 ? <p className="px-5 py-4 text-sm text-plum-500">{t('c.none')}</p> : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-plum-50/50 text-left text-xs uppercase tracking-wide text-plum-600">
                <tr><th className="px-4 py-2">{t('c.date')}</th><th className="px-4 py-2 text-right">{t('c.qty')}</th><th className="px-4 py-2 text-right">{t('prod.unitCost')}</th><th className="px-4 py-2 text-right">{t('c.total')}</th><th className="px-4 py-2">{t('prod.supplierRef')}</th><th className="px-4 py-2">{t('c.by')}</th><th className="px-4 py-2" /></tr>
              </thead>
              <tbody className="divide-y divide-plum-50">
                {receipts.map((r) => (
                  <tr key={r.id} className={r.reversed_at ? 'text-plum-400 line-through' : ''}>
                    <td className="whitespace-nowrap px-4 py-2">{f.date(r.received_on)}</td>
                    <td className="num px-4 py-2 text-right">{r.quantity}</td>
                    <td className="px-4 py-2 text-right"><Money value={r.unit_cost} /></td>
                    <td className="px-4 py-2 text-right"><Money value={r.total_cost} /></td>
                    <td className="px-4 py-2">{r.supplier_ref ?? '—'}</td>
                    <td className="px-4 py-2">{r.created_by_name}</td>
                    <td className="px-4 py-2 text-right no-underline">
                      {r.reversed_at ? <Badge tone="red">{t('prod.reversed')}</Badge> : canWrite && <Button size="sm" variant="ghost" onClick={() => setReverse(r)}><Undo2 className="size-3.5" />{t('prod.reverseReceipt')}</Button>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <Card className="mt-4">
        <CardHeader title={t('prod.movements')} />
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-plum-50/50 text-left text-xs uppercase tracking-wide text-plum-600">
              <tr><th className="px-4 py-2">{t('c.date')}</th><th className="px-4 py-2">{t('c.status')}</th><th className="px-4 py-2 text-right">{t('inv.change')}</th><th className="px-4 py-2 text-right">{t('inv.valueChange')}</th><th className="px-4 py-2 text-right">{t('inv.after')}</th><th className="px-4 py-2">{t('c.reason')}</th><th className="px-4 py-2">{t('c.by')}</th></tr>
            </thead>
            <tbody className="divide-y divide-plum-50">
              {movements.map((m) => (
                <tr key={m.id}>
                  <td className="whitespace-nowrap px-4 py-2">{f.dateTime(m.created_at)}</td>
                  <td className="px-4 py-2"><MovementKind kind={m.kind} /></td>
                  <td className={`num px-4 py-2 text-right font-semibold ${m.qty_change < 0 ? 'text-red-700' : 'text-emerald-700'}`}>{m.qty_change > 0 ? '+' : ''}{m.qty_change}</td>
                  <td className="px-4 py-2 text-right"><Money value={m.value_change} /></td>
                  <td className="num px-4 py-2 text-right">{m.qty_after}</td>
                  <td className="px-4 py-2">{m.sale_id ? <Link href={`/sales/${m.sale_id}`} className="hover:underline">{m.receipt_no}</Link> : m.reason ?? '—'}</td>
                  <td className="px-4 py-2">{m.created_by_name}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>

      {canWrite && (
        <>
          <ProductForm open={edit} onClose={() => setEdit(false)} defaultThreshold={p.low_stock_threshold}
            initial={{ id: p.id, name: p.name, category: p.category, volume_ml: p.volume_ml, price: p.price, low_stock_threshold: p.low_stock_threshold }} />
          <ReceiveModal open={receive} onClose={() => setReceive(false)} product={p} today={today} />
          <AdjustModal open={adjust} onClose={() => setAdjust(false)} product={p} />
          <ConfirmDialog open={archive} onClose={() => setArchive(false)} title={p.status === 'active' ? t('prod.archive') : t('prod.unarchive')}
            message={p.status === 'active' ? t('prod.archiveConfirm') : p.name} pending={pending}
            onConfirm={async () => { await run(() => rpc('products.setStatus', { id: p.id, status: p.status === 'active' ? 'archived' : 'active' }, lang)); setArchive(false); }} />
          <ConfirmDialog open={!!reverse} onClose={() => setReverse(null)} danger title={t('prod.reverseReceipt')} reasonLabel={t('c.reason')} pending={pending}
            message={reverse ? `${reverse.quantity} × ${p.name} @ ${f.money(reverse.unit_cost)}` : ''}
            onConfirm={async (reason) => { const r = await run(() => rpc('inventory.reverseReceipt', { id: reverse!.id, reason }, lang)); if (r !== undefined) setReverse(null); }} />
        </>
      )}
    </div>
  );
}

function ReceiveModal({ open, onClose, product, today }: { open: boolean; onClose: () => void; product: D['product']; today: string }) {
  const { t, lang } = useI18n();
  const f = useFormat();
  const { run, pending } = useAction();
  const [qty, setQty] = useState('');
  const [cost, setCost] = useState<number | null>(product.last_cost || null);
  const [date, setDate] = useState(today);
  const [ref, setRef] = useState('');
  const [note, setNote] = useState('');
  const q = Number(qty || 0);
  const newQty = product.stock_qty + q;
  const newAvg = q > 0 && cost != null ? mulDivRound(product.stock_value + q * cost, 1, newQty) : null;
  const save = async () => {
    const r = await run(() => rpc('inventory.receive', { productId: product.id, quantity: q, unitCost: cost, receivedOn: date, supplierRef: ref || null, note: note || null }, lang));
    if (r !== undefined) { setQty(''); setRef(''); setNote(''); onClose(); }
  };
  return (
    <Modal open={open} onClose={onClose} title={`${t('prod.receive')} · ${product.name}`}
      footer={<><Button variant="secondary" onClick={onClose}>{t('c.cancel')}</Button><Button onClick={save} loading={pending} disabled={q <= 0 || cost == null || !date} data-testid="save-receive">{t('c.save')}</Button></>}>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label={t('prod.quantityReceived')} htmlFor="r-qty"><Input id="r-qty" inputMode="numeric" value={qty} onChange={(e) => setQty(e.target.value.replace(/\D/g, '').slice(0, 7))} autoFocus /></Field>
        <Field label={t('prod.unitCost')} htmlFor="r-cost"><MoneyInput id="r-cost" value={cost} onChange={setCost} /></Field>
        <Field label={t('prod.receivedOn')} htmlFor="r-date"><Input id="r-date" type="date" value={date} max={today} onChange={(e) => setDate(e.target.value)} /></Field>
        <Field label={`${t('prod.supplierRef')} (${t('c.optional')})`} htmlFor="r-ref"><Input id="r-ref" value={ref} onChange={(e) => setRef(e.target.value)} maxLength={120} /></Field>
        <Field label={`${t('c.note')} (${t('c.optional')})`} htmlFor="r-note" className="sm:col-span-2"><Input id="r-note" value={note} onChange={(e) => setNote(e.target.value)} maxLength={300} /></Field>
        {newAvg != null && (
          <div className="rounded-lg bg-gold-50 p-3 text-sm sm:col-span-2">
            {t('prod.newAvg')}: <b>{f.money(newAvg)}</b> <span className="text-plum-600">({f.money(product.avg_cost)} → {f.money(newAvg)}, {t('prod.stock')} {product.stock_qty} → {newQty})</span>
          </div>
        )}
      </div>
    </Modal>
  );
}

function AdjustModal({ open, onClose, product }: { open: boolean; onClose: () => void; product: D['product'] }) {
  const { t, lang } = useI18n();
  const { run, pending } = useAction();
  const [change, setChange] = useState('');
  const [reason, setReason] = useState('count_correction');
  const [note, setNote] = useState('');
  const n = /^-?\d+$/.test(change) ? Number(change) : NaN;
  const valid = Number.isInteger(n) && n !== 0 && product.stock_qty + n >= 0;
  const save = async () => {
    const r = await run(() => rpc('inventory.adjust', { productId: product.id, qtyChange: n, reason, note: note || null }, lang));
    if (r !== undefined) { setChange(''); setNote(''); onClose(); }
  };
  return (
    <Modal open={open} onClose={onClose} title={`${t('prod.adjust')} · ${product.name}`}
      footer={<><Button variant="secondary" onClick={onClose}>{t('c.cancel')}</Button><Button onClick={save} loading={pending} disabled={!valid}>{t('c.save')}</Button></>}>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label={t('prod.qtyChange')} htmlFor="a-qty" hint={`${t('prod.stock')}: ${product.stock_qty}${Number.isInteger(n) ? ` → ${product.stock_qty + n}` : ''}`}
          error={Number.isInteger(n) && product.stock_qty + n < 0 ? t('err.insufficientStock') : null}>
          <Input id="a-qty" inputMode="numeric" placeholder="-1" value={change} onChange={(e) => { if (/^-?\d{0,7}$/.test(e.target.value)) setChange(e.target.value); }} autoFocus />
        </Field>
        <Field label={t('c.reason')} htmlFor="a-reason">
          <Select id="a-reason" value={reason} onChange={(e) => setReason(e.target.value)}>
            {['count_correction', 'damaged', 'tester', 'lost', 'found', 'other'].map((r) => <option key={r} value={r}>{t(`adj.${r}`)}</option>)}
          </Select>
        </Field>
        <Field label={`${t('c.note')} (${t('c.optional')})`} htmlFor="a-note" className="sm:col-span-2"><Input id="a-note" value={note} onChange={(e) => setNote(e.target.value)} maxLength={300} /></Field>
      </div>
    </Modal>
  );
}
