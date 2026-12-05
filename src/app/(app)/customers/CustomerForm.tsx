'use client';

import { useState } from 'react';
import { useI18n } from '@/components/i18n';
import { Button, Checkbox, Field, Input, Modal, Textarea, useAction, useOnChange } from '@/components/ui';
import { rpc } from '@/lib/client';

export function CustomerForm({ open, onClose, initial }: { open: boolean; onClose: () => void; initial?: { id: string; name: string; phone: string | null; notes: string | null; archived: boolean } }) {
  const { t, lang } = useI18n();
  const { run, pending } = useAction();
  const [v, setV] = useState({ name: '', phone: '', notes: '', archived: false });
  useOnChange(open, (o) => {
    if (o) setV({ name: initial?.name ?? '', phone: initial?.phone ?? '', notes: initial?.notes ?? '', archived: initial?.archived ?? false });
  });
  const save = async () => {
    const data = { name: v.name, phone: v.phone || null, notes: v.notes || null };
    const r = await run(() => (initial ? rpc('customers.update', { id: initial.id, data: { ...data, archived: v.archived } }, lang) : rpc('customers.create', data, lang)));
    if (r !== undefined) onClose();
  };
  return (
    <Modal open={open} onClose={onClose} title={initial ? t('cust.edit') : t('cust.new')}
      footer={<><Button variant="secondary" onClick={onClose}>{t('c.cancel')}</Button><Button onClick={save} loading={pending} disabled={!v.name.trim()}>{t('c.save')}</Button></>}>
      <div className="flex flex-col gap-3">
        <Field label={t('c.name')} htmlFor="c-name"><Input id="c-name" value={v.name} onChange={(e) => setV({ ...v, name: e.target.value })} maxLength={100} autoFocus /></Field>
        <Field label={`${t('c.phone')} (${t('c.optional')})`} htmlFor="c-phone"><Input id="c-phone" type="tel" value={v.phone} onChange={(e) => setV({ ...v, phone: e.target.value })} maxLength={30} /></Field>
        <Field label={`${t('cust.notes')} (${t('c.optional')})`} htmlFor="c-notes"><Textarea id="c-notes" value={v.notes} onChange={(e) => setV({ ...v, notes: e.target.value })} maxLength={500} /></Field>
        {initial && <Checkbox id="c-arch" label={t('c.archived')} checked={v.archived} onChange={(a) => setV({ ...v, archived: a })} />}
      </div>
    </Modal>
  );
}
