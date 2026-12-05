'use client';

import { useEffect, useState } from 'react';
import { Plus, Download, Pencil, Trash2, RotateCcw, History } from 'lucide-react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useI18n } from '@/components/i18n';
import { Badge, Button, Card, Checkbox, ConfirmDialog, Field, Input, Modal, Money, MoneyInput, PageHeader, Select, Stat, useAction, useFormat, useOnChange } from '@/components/ui';
import { DataTable, type Column } from '@/components/DataTable';
import { RangeFilter, RangeLabel, SearchParamInput } from '@/components/RangeFilter';
import { rpc } from '@/lib/client';
import { EXPENSE_CATEGORIES } from '@/lib/validation';
import type { ExpenseRow } from '@/lib/services/expenses';
import type { RangeInput } from '@/lib/dates';

export function ExpensesView({ rows, monthTotal, range, startDate, endDate, canWrite, canExport, exportQuery, today, autoNew }: {
  rows: ExpenseRow[]; monthTotal: number; range: RangeInput; startDate: string | null; endDate: string | null; canWrite: boolean; canExport: boolean; exportQuery: string; today: string; autoNew: boolean;
}) {
  const { t, lang } = useI18n();
  const f = useFormat();
  const router = useRouter();
  const pathname = usePathname();
  const sp = useSearchParams();
  const { run, pending } = useAction();
  const [form, setForm] = useState<ExpenseRow | 'new' | null>(autoNew && canWrite ? 'new' : null);
  const [del, setDel] = useState<ExpenseRow | null>(null);
  const [hist, setHist] = useState<ExpenseRow | null>(null);
  const live = rows.filter((r) => !r.deleted_at);
  const filteredTotal = live.reduce((s, r) => s + r.amount, 0);
  const setParam = (k: string, v: string | null) => {
    const q = new URLSearchParams(sp.toString());
    if (v) q.set(k, v); else q.delete(k);
    q.delete('new');
    router.replace(`${pathname}?${q}`);
  };
  const cols: Column<ExpenseRow>[] = [
    { key: 'date', header: t('c.date'), cell: (e) => f.date(e.expense_date), mobile: 'sub' },
    { key: 'desc', header: t('c.description'), cell: (e) => <span className={e.deleted_at ? 'line-through opacity-60' : ''}>{e.description}</span>, mobile: 'title' },
    { key: 'cat', header: t('c.category'), cell: (e) => <Badge tone="plum">{t(`ec.${e.category}`)}</Badge>, mobile: 'sub' },
    { key: 'ref', header: t('c.reference'), cell: (e) => e.reference ?? '—', mobile: 'detail' },
    { key: 'by', header: t('c.by'), cell: (e) => e.created_by_name, mobile: 'detail' },
    { key: 'amount', header: t('c.amount'), align: 'right', cell: (e) => <Money value={e.amount} className={`font-semibold ${e.deleted_at ? 'line-through opacity-60' : ''}`} />, mobile: 'value' },
    {
      key: 'act', header: '', align: 'right', mobile: 'value',
      cell: (e) => (
        <span className="inline-flex gap-1">
          <Button size="sm" variant="ghost" onClick={() => setHist(e)} aria-label={t('exp.history')}><History className="size-3.5" /></Button>
          {canWrite && !e.deleted_at && <><Button size="sm" variant="ghost" onClick={() => setForm(e)} aria-label={t('c.edit')}><Pencil className="size-3.5" /></Button><Button size="sm" variant="ghost" onClick={() => setDel(e)} aria-label={t('c.delete')}><Trash2 className="size-3.5 text-red-700" /></Button></>}
          {canWrite && e.deleted_at && <Button size="sm" variant="ghost" onClick={() => run(() => rpc('expenses.restore', { id: e.id }, lang))}><RotateCcw className="size-3.5" />{t('c.restore')}</Button>}
        </span>
      ),
    },
  ];
  return (
    <div className="animate-in">
      <PageHeader title={t('exp.title')} subtitle={<RangeLabel startDate={startDate} endDate={endDate} />}
        actions={<>
          {canExport && <a href={`/api/export/expenses?${exportQuery}`} className="inline-flex h-10 items-center gap-2 rounded-lg border border-plum-200 bg-white px-4 text-sm font-semibold text-plum-800 hover:bg-plum-50"><Download className="size-4" />{t('c.exportCsv')}</a>}
          {canWrite && <Button onClick={() => setForm('new')} data-testid="new-expense"><Plus className="size-4" />{t('exp.new')}</Button>}
        </>} />
      <div className="mb-4 grid grid-cols-2 gap-3">
        <Stat tone="dark" label={t('exp.month')} value={<Money value={monthTotal} />} />
        <Stat label={t('exp.filtered')} value={<Money value={filteredTotal} />} sub={`${live.length}`} />
      </div>
      <Card>
        <div className="flex flex-col gap-3 border-b border-plum-100 p-4 sm:flex-row sm:flex-wrap sm:items-end">
          <RangeFilter value={range} />
          <Select className="sm:w-48" value={sp.get('category') ?? ''} onChange={(e) => setParam('category', e.target.value || null)} aria-label={t('c.category')}>
            <option value="">{t('c.all')}</option>
            {EXPENSE_CATEGORIES.map((c) => <option key={c} value={c}>{t(`ec.${c}`)}</option>)}
          </Select>
          <SearchParamInput placeholder={t('c.search')} />
          <Checkbox id="show-del" label={t('exp.showDeleted')} checked={sp.get('deleted') === '1'} onChange={(v) => setParam('deleted', v ? '1' : null)} />
        </div>
        <DataTable rows={rows} columns={cols} rowKey={(e) => e.id} empty={t('exp.empty')} testId="expenses-table" />
      </Card>
      {canWrite && <ExpenseForm open={form !== null} initial={form === 'new' ? undefined : form ?? undefined} onClose={() => setForm(null)} today={today} />}
      <ConfirmDialog open={!!del} onClose={() => setDel(null)} danger title={t('c.delete')} message={<>{del?.description} — {del && f.money(del.amount)}<br />{t('exp.deleteConfirm')}</>} pending={pending}
        onConfirm={async () => { const r = await run(() => rpc('expenses.delete', { id: del!.id }, lang)); if (r !== undefined) setDel(null); }} />
      <HistoryModal expense={hist} onClose={() => setHist(null)} />
    </div>
  );
}

function ExpenseForm({ open, initial, onClose, today }: { open: boolean; initial?: ExpenseRow; onClose: () => void; today: string }) {
  const { t, lang } = useI18n();
  const { run, pending } = useAction();
  const [v, setV] = useState({ description: '', category: 'rent', amount: null as number | null, expense_date: today, reference: '', note: '' });
  useOnChange(open, (o) => {
    if (o) setV(initial
      ? { description: initial.description, category: initial.category, amount: initial.amount, expense_date: initial.expense_date, reference: initial.reference ?? '', note: initial.note ?? '' }
      : { description: '', category: 'rent', amount: null, expense_date: today, reference: '', note: '' });
  });
  const save = async () => {
    const data = { ...v, reference: v.reference || null, note: v.note || null };
    const r = await run(() => (initial ? rpc('expenses.update', { id: initial.id, data }, lang) : rpc('expenses.create', data, lang)));
    if (r !== undefined) onClose();
  };
  return (
    <Modal open={open} onClose={onClose} title={initial ? t('exp.edit') : t('exp.new')}
      footer={<><Button variant="secondary" onClick={onClose}>{t('c.cancel')}</Button><Button onClick={save} loading={pending} disabled={!v.description.trim() || !v.amount || !v.expense_date} data-testid="save-expense">{t('c.save')}</Button></>}>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label={t('c.description')} htmlFor="e-desc" className="sm:col-span-2"><Input id="e-desc" value={v.description} onChange={(e) => setV({ ...v, description: e.target.value })} maxLength={200} autoFocus /></Field>
        <Field label={t('c.category')} htmlFor="e-cat">
          <Select id="e-cat" value={v.category} onChange={(e) => setV({ ...v, category: e.target.value })}>{EXPENSE_CATEGORIES.map((c) => <option key={c} value={c}>{t(`ec.${c}`)}</option>)}</Select>
        </Field>
        <Field label={t('c.amount')} htmlFor="e-amt"><MoneyInput id="e-amt" value={v.amount} onChange={(n) => setV({ ...v, amount: n })} /></Field>
        <Field label={t('c.date')} htmlFor="e-date"><Input id="e-date" type="date" value={v.expense_date} onChange={(e) => setV({ ...v, expense_date: e.target.value })} /></Field>
        <Field label={`${t('c.reference')} (${t('c.optional')})`} htmlFor="e-ref"><Input id="e-ref" value={v.reference} onChange={(e) => setV({ ...v, reference: e.target.value })} maxLength={120} /></Field>
        <Field label={`${t('c.note')} (${t('c.optional')})`} htmlFor="e-note" className="sm:col-span-2"><Input id="e-note" value={v.note} onChange={(e) => setV({ ...v, note: e.target.value })} maxLength={500} /></Field>
      </div>
    </Modal>
  );
}

function HistoryModal({ expense, onClose }: { expense: ExpenseRow | null; onClose: () => void }) {
  const { t, lang } = useI18n();
  const f = useFormat();
  type Item = { id: number; action: string; summary: string; created_at: string; actor_name: string | null };
  const [loaded, setLoaded] = useState<{ for: string; items: Item[] } | null>(null);
  useEffect(() => {
    if (!expense) return;
    let alive = true;
    rpc<Item[]>('expenses.history', { id: expense.id }, lang)
      .then((items) => alive && setLoaded({ for: expense.id, items }))
      .catch(() => alive && setLoaded({ for: expense.id, items: [] }));
    return () => { alive = false; };
  }, [expense, lang]);
  const items = loaded && expense && loaded.for === expense.id ? loaded.items : null;
  return (
    <Modal open={!!expense} onClose={onClose} title={t('exp.history')} size="sm">
      {!items ? <p className="text-sm text-plum-500">{t('c.loading')}</p> : (
        <ol className="flex flex-col gap-3 border-l-2 border-plum-100 pl-4 text-sm">
          {items.map((i) => (
            <li key={i.id}><p className="font-medium">{i.summary}</p><p className="text-xs text-plum-500">{f.dateTime(i.created_at)} · {i.actor_name}</p></li>
          ))}
        </ol>
      )}
    </Modal>
  );
}
