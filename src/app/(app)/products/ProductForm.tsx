'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { useI18n } from '@/components/i18n';
import { Button, Field, Input, Modal, MoneyInput, Select, useAction, useOnChange } from '@/components/ui';
import { rpc } from '@/lib/client';
import { CATEGORIES } from '@/lib/validation';

export interface ProductFormValue { id?: string; name: string; category: string; volume_ml: number | null; price: number; low_stock_threshold: number }

export function ProductForm({ open, onClose, initial, defaultThreshold }: { open: boolean; onClose: () => void; initial?: ProductFormValue; defaultThreshold: number }) {
  const { t, lang } = useI18n();
  const router = useRouter();
  const { run, pending } = useAction();
  const blank = { name: '', category: 'men', volume_ml: null, price: 0, low_stock_threshold: defaultThreshold };
  const [v, setV] = useState<ProductFormValue>(initial ?? blank);
  const [opening, setOpening] = useState({ qty: '', cost: null as number | null });
  useOnChange(open, (o) => {
    if (o) { setV(initial ?? blank); setOpening({ qty: '', cost: null }); }
  });
  const editing = !!initial?.id;
  const openingQty = opening.qty === '' ? 0 : Number(opening.qty);
  const valid = v.name.trim().length > 0 && v.price >= 0 && Number.isInteger(openingQty) && openingQty >= 0 && (openingQty === 0 || opening.cost != null);

  const save = async () => {
    const data = { name: v.name, category: v.category, volume_ml: v.volume_ml, price: v.price, low_stock_threshold: v.low_stock_threshold };
    const r = await run(() =>
      editing
        ? rpc('products.update', { id: initial!.id, data }, lang)
        : rpc<{ id: string }>('products.create', { ...data, opening_qty: openingQty, opening_unit_cost: opening.cost ?? 0 }, lang),
    );
    if (r !== undefined) {
      onClose();
      if (!editing) router.push(`/products/${(r as { id: string }).id}`);
    }
  };

  return (
    <Modal open={open} onClose={onClose} title={editing ? t('prod.edit') : t('prod.new')}
      footer={<><Button variant="secondary" onClick={onClose}>{t('c.cancel')}</Button><Button onClick={save} loading={pending} disabled={!valid} data-testid="save-product">{t('c.save')}</Button></>}>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label={t('c.name')} htmlFor="p-name" className="sm:col-span-2"><Input id="p-name" value={v.name} onChange={(e) => setV({ ...v, name: e.target.value })} maxLength={120} autoFocus /></Field>
        <Field label={t('c.category')} htmlFor="p-cat">
          <Select id="p-cat" value={v.category} onChange={(e) => setV({ ...v, category: e.target.value })}>
            {CATEGORIES.map((c) => <option key={c} value={c}>{t(`cat.${c}`)}</option>)}
          </Select>
        </Field>
        <Field label={`${t('prod.volume')} (${t('c.optional')})`} htmlFor="p-vol">
          <Input id="p-vol" inputMode="numeric" value={v.volume_ml ?? ''} onChange={(e) => { const d = e.target.value.replace(/\D/g, ''); setV({ ...v, volume_ml: d ? Number(d) : null }); }} />
        </Field>
        <Field label={t('prod.price')} htmlFor="p-price"><MoneyInput id="p-price" value={v.price} onChange={(n) => setV({ ...v, price: n ?? 0 })} /></Field>
        <Field label={t('prod.threshold')} htmlFor="p-thr">
          <Input id="p-thr" inputMode="numeric" value={v.low_stock_threshold} onChange={(e) => setV({ ...v, low_stock_threshold: Number(e.target.value.replace(/\D/g, '') || 0) })} />
        </Field>
        {!editing && (
          <>
            <Field label={t('prod.openingQty')} htmlFor="p-oq"><Input id="p-oq" inputMode="numeric" value={opening.qty} placeholder="0" onChange={(e) => setOpening({ ...opening, qty: e.target.value.replace(/\D/g, '') })} /></Field>
            <Field label={t('prod.openingCost')} htmlFor="p-oc"><MoneyInput id="p-oc" value={opening.cost} onChange={(n) => setOpening({ ...opening, cost: n })} /></Field>
            <p className="text-xs text-plum-600 sm:col-span-2">{t('prod.costPolicy')}</p>
          </>
        )}
      </div>
    </Modal>
  );
}
