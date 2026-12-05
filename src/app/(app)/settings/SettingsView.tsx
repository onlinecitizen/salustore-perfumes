'use client';

import { useRef, useState } from 'react';
import { Store as StoreIcon, Users, DatabaseBackup, Activity, Plus, KeyRound, Pencil, Download, Save, Upload, Trash2, RotateCcw, ImagePlus, CheckCircle2, AlertTriangle } from 'lucide-react';
import { useI18n } from '@/components/i18n';
import { Badge, Button, Card, CardHeader, Checkbox, ConfirmDialog, Field, Input, Modal, PageHeader, Select, Textarea, useAction, useFormat, useToast } from '@/components/ui';
import { BrandMark } from '@/components/Brand';
import { rpc, handle, ClientError } from '@/lib/client';
import type { Store } from '@/lib/services/store';
import type { UserRow } from '@/lib/services/users';
import { useRouter } from 'next/navigation';

type BackupRow = { id: string; kind: string; created_at: string; size_bytes: number; created_by_name: string | null };

export function SettingsView({ store, users, backups, meId, system }: { store: Store; users: UserRow[]; backups: BackupRow[]; meId: string; system: { version: string; driver: string; mismatches: number } }) {
  const { t } = useI18n();
  return (
    <div className="animate-in">
      <PageHeader title={t('set.title')} />
      <div className="flex flex-col gap-4">
        <StoreSection store={store} />
        <UsersSection users={users} meId={meId} />
        <BackupSection backups={backups} />
        <Card>
          <CardHeader title={t('set.system')} icon={<Activity className="size-4 text-plum-500" />} />
          <dl className="grid gap-3 p-4 text-sm sm:grid-cols-3 sm:p-5">
            <div><dt className="text-xs text-plum-600">{t('set.version')}</dt><dd className="font-semibold">{system.version}</dd></div>
            <div><dt className="text-xs text-plum-600">{t('set.database')}</dt><dd className="font-semibold">{system.driver}</dd></div>
            <div><dt className="text-xs text-plum-600">{t('set.integrity')}</dt>
              <dd className={`flex items-center gap-1 font-semibold ${system.mismatches ? 'text-red-700' : 'text-emerald-700'}`}>
                {system.mismatches ? <><AlertTriangle className="size-4" />{t('set.integrityBad', { n: system.mismatches })}</> : <><CheckCircle2 className="size-4" />{t('set.integrityOk')}</>}
              </dd>
            </div>
          </dl>
        </Card>
      </div>
    </div>
  );
}

function StoreSection({ store }: { store: Store }) {
  const { t, lang } = useI18n();
  const { run, pending } = useAction();
  const toast = useToast();
  const router = useRouter();
  const fileRef = useRef<HTMLInputElement>(null);
  const [v, setV] = useState({
    name: store.name, phone: store.phone ?? '', email: store.email ?? '', address: store.address ?? '', default_language: store.default_language,
    currency: store.currency, timezone: store.timezone, receipt_footer: store.receipt_footer, receipt_width: store.receipt_width,
    low_stock_default: store.low_stock_default, mama_can_export: store.mama_can_export,
  });
  const upload = async (file: File | null, remove = false) => {
    if (file && file.size > 1024 * 1024) { toast('error', t('err.imageTooLarge')); return; }
    const form = new FormData();
    if (remove) form.set('remove', '1'); else if (file) form.set('file', file);
    try {
      await handle(await fetch('/api/upload/logo', { method: 'POST', body: form }), lang);
      toast('success', t('c.saved'));
      router.refresh();
    } catch (e) {
      toast('error', e instanceof ClientError ? e.message : t('err.internal'));
    }
  };
  const set = (k: keyof typeof v) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => setV({ ...v, [k]: e.target.value });
  return (
    <Card>
      <CardHeader title={t('set.store')} icon={<StoreIcon className="size-4 text-plum-500" />} />
      <div className="grid gap-4 p-4 sm:p-5 lg:grid-cols-[180px_1fr]">
        <div className="flex flex-col items-center gap-2">
          <BrandMark className="size-24" logo={!!store.logo_asset_id} />
          <input ref={fileRef} type="file" accept="image/png,image/jpeg,image/webp" className="hidden" onChange={(e) => upload(e.target.files?.[0] ?? null)} />
          <Button size="sm" variant="secondary" onClick={() => fileRef.current?.click()}><ImagePlus className="size-3.5" />{t('set.logo')}</Button>
          {store.logo_asset_id && <Button size="sm" variant="ghost" onClick={() => upload(null, true)}>{t('prod.removeImage')}</Button>}
          <p className="text-center text-xs text-plum-500">{t('set.logoHint')}</p>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label={t('set.storeName')} htmlFor="s-name"><Input id="s-name" value={v.name} onChange={set('name')} maxLength={120} /></Field>
          <Field label={t('c.phone')} htmlFor="s-phone"><Input id="s-phone" value={v.phone} onChange={set('phone')} maxLength={40} /></Field>
          <Field label={t('set.email')} htmlFor="s-email"><Input id="s-email" type="email" value={v.email} onChange={set('email')} maxLength={120} /></Field>
          <Field label={t('set.address')} htmlFor="s-addr"><Input id="s-addr" value={v.address} onChange={set('address')} maxLength={200} /></Field>
          <Field label={t('set.defaultLanguage')} htmlFor="s-lang">
            <Select id="s-lang" value={v.default_language} onChange={set('default_language')}><option value="sw">Kiswahili</option><option value="en">English</option></Select>
          </Field>
          <Field label={t('set.lowStockDefault')} htmlFor="s-low"><Input id="s-low" inputMode="numeric" value={v.low_stock_default} onChange={(e) => setV({ ...v, low_stock_default: Number(e.target.value.replace(/\D/g, '') || 0) })} /></Field>
          <Field label={t('set.currency')} htmlFor="s-cur"><Input id="s-cur" value={v.currency} onChange={(e) => setV({ ...v, currency: e.target.value.toUpperCase().slice(0, 3) })} /></Field>
          <Field label={t('set.timezone')} htmlFor="s-tz"><Input id="s-tz" value={v.timezone} onChange={set('timezone')} /></Field>
          <Field label={t('set.receiptWidth')} htmlFor="s-rw">
            <Select id="s-rw" value={v.receipt_width} onChange={set('receipt_width')}><option value="58mm">58 mm</option><option value="80mm">80 mm</option><option value="a4">A4</option></Select>
          </Field>
          <div className="flex items-end pb-2"><Checkbox id="s-mama" label={t('set.mamaExport')} checked={v.mama_can_export} onChange={(c) => setV({ ...v, mama_can_export: c })} /></div>
          <Field label={t('set.receiptFooter')} htmlFor="s-foot" className="sm:col-span-2"><Textarea id="s-foot" value={v.receipt_footer} onChange={set('receipt_footer')} maxLength={300} /></Field>
          <div className="sm:col-span-2">
            <Button loading={pending} onClick={() => run(() => rpc('settings.update', { ...v, phone: v.phone || null, email: v.email || null, address: v.address || null }, lang))}>{t('c.save')}</Button>
          </div>
        </div>
      </div>
    </Card>
  );
}

function UsersSection({ users, meId }: { users: UserRow[]; meId: string }) {
  const { t, lang } = useI18n();
  const f = useFormat();
  const { run, pending } = useAction();
  const [edit, setEdit] = useState<UserRow | 'new' | null>(null);
  const [pw, setPw] = useState<UserRow | null>(null);
  const [password, setPassword] = useState('');
  return (
    <Card>
      <CardHeader title={t('set.users')} icon={<Users className="size-4 text-plum-500" />} action={<Button size="sm" onClick={() => setEdit('new')} data-testid="new-user"><Plus className="size-3.5" />{t('set.newUser')}</Button>} />
      <ul className="divide-y divide-plum-50">
        {users.map((u) => (
          <li key={u.id} className="flex flex-wrap items-center gap-2 px-4 py-3 text-sm sm:px-5">
            <span className="min-w-0 flex-1">
              <span className="font-semibold">{u.full_name}</span> <span className="text-plum-500">@{u.username}</span>
              <span className="block text-xs text-plum-500">{f.dateTime(u.created_at)}</span>
            </span>
            <Badge tone={u.role === 'owner' ? 'gold' : 'plum'}>{t(`role.${u.role}`)}</Badge>
            {!u.active && <Badge tone="gray">{t('set.inactive')}</Badge>}
            {!u.has_password && <Badge tone="amber">{t('set.resetPassword')}</Badge>}
            {u.role === 'employee' && u.can_edit_price && <Badge tone="amber">{t('set.canEditPrice')}</Badge>}
            <Button size="sm" variant="ghost" onClick={() => setEdit(u)} aria-label={t('c.edit')}><Pencil className="size-3.5" /></Button>
            <Button size="sm" variant="ghost" onClick={() => { setPw(u); setPassword(''); }} aria-label={t('set.resetPassword')}><KeyRound className="size-3.5" /></Button>
          </li>
        ))}
      </ul>
      <UserForm open={edit !== null} initial={edit === 'new' ? undefined : edit ?? undefined} isMe={edit !== 'new' && edit?.id === meId} onClose={() => setEdit(null)} />
      <Modal open={!!pw} onClose={() => setPw(null)} title={`${t('set.resetPassword')} · ${pw?.full_name ?? ''}`} size="sm"
        footer={<><Button variant="secondary" onClick={() => setPw(null)}>{t('c.cancel')}</Button><Button loading={pending} disabled={password.length < 8}
          onClick={async () => { const r = await run(() => rpc('users.resetPassword', { id: pw!.id, password }, lang)); if (r !== undefined) setPw(null); }}>{t('c.save')}</Button></>}>
        <Field label={t('set.newPassword')} hint={t('auth.passwordHint')} htmlFor="rp-pw"><Input id="rp-pw" type="password" autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} /></Field>
      </Modal>
    </Card>
  );
}

function UserForm({ open, initial, isMe, onClose }: { open: boolean; initial?: UserRow; isMe: boolean; onClose: () => void }) {
  const { t, lang } = useI18n();
  const { run, pending } = useAction();
  const [v, setV] = useState({ username: '', full_name: '', role: 'employee', password: '', active: true, can_edit_price: false, can_discount: true });
  const [lastOpen, setLastOpen] = useState(false);
  if (open !== lastOpen) {
    setLastOpen(open);
    if (open) setV(initial
      ? { username: initial.username, full_name: initial.full_name, role: initial.role, password: '', active: initial.active, can_edit_price: initial.can_edit_price, can_discount: initial.can_discount }
      : { username: '', full_name: '', role: 'employee', password: '', active: true, can_edit_price: false, can_discount: true });
  }
  const save = async () => {
    const r = await run(() => initial
      ? rpc('users.update', { id: initial.id, data: { full_name: v.full_name, role: v.role, active: v.active, can_edit_price: v.can_edit_price, can_discount: v.can_discount } }, lang)
      : rpc('users.create', { username: v.username, full_name: v.full_name, role: v.role, password: v.password, can_edit_price: v.can_edit_price, can_discount: v.can_discount }, lang));
    if (r !== undefined) onClose();
  };
  return (
    <Modal open={open} onClose={onClose} title={initial ? `${t('c.edit')} · ${initial.username}` : t('set.newUser')}
      footer={<><Button variant="secondary" onClick={onClose}>{t('c.cancel')}</Button><Button onClick={save} loading={pending} disabled={!v.full_name || (!initial && (v.username.length < 3 || v.password.length < 8))}>{t('c.save')}</Button></>}>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label={t('auth.fullName')} htmlFor="u-name"><Input id="u-name" value={v.full_name} onChange={(e) => setV({ ...v, full_name: e.target.value })} maxLength={80} /></Field>
        <Field label={t('auth.username')} hint="a-z 0-9 . _ -" htmlFor="u-user"><Input id="u-user" value={v.username} disabled={!!initial} autoCapitalize="none" onChange={(e) => setV({ ...v, username: e.target.value.toLowerCase() })} maxLength={32} /></Field>
        <Field label={t('set.role')} htmlFor="u-role">
          <Select id="u-role" value={v.role} disabled={isMe} onChange={(e) => setV({ ...v, role: e.target.value })}>
            <option value="employee">{t('role.employee')}</option><option value="mama">{t('role.mama')} ({t('role.mama.hint')})</option><option value="owner">{t('role.owner')}</option>
          </Select>
        </Field>
        {!initial && <Field label={t('auth.password')} hint={t('auth.passwordHint')} htmlFor="u-pw"><Input id="u-pw" type="password" autoComplete="new-password" value={v.password} onChange={(e) => setV({ ...v, password: e.target.value })} /></Field>}
        {v.role === 'employee' && (
          <div className="flex flex-col gap-2 sm:col-span-2">
            <Checkbox id="u-price" label={t('set.canEditPrice')} checked={v.can_edit_price} onChange={(c) => setV({ ...v, can_edit_price: c })} />
            <Checkbox id="u-disc" label={t('set.canDiscount')} checked={v.can_discount} onChange={(c) => setV({ ...v, can_discount: c })} />
          </div>
        )}
        {initial && !isMe && <Checkbox id="u-active" label={t('set.active')} checked={v.active} onChange={(c) => setV({ ...v, active: c })} />}
      </div>
    </Modal>
  );
}

function BackupSection({ backups }: { backups: BackupRow[] }) {
  const { t, lang } = useI18n();
  const f = useFormat();
  const toast = useToast();
  const { run, pending } = useAction();
  const fileRef = useRef<HTMLInputElement>(null);
  const [fileBackup, setFileBackup] = useState<unknown>(null);
  const [storedRestore, setStoredRestore] = useState<BackupRow | null>(null);
  const [clearOpen, setClearOpen] = useState(false);

  const pick = async (file: File | null) => {
    if (!file) return;
    try {
      if (file.size > 60 * 1024 * 1024) throw new Error();
      setFileBackup(JSON.parse(await file.text()));
    } catch {
      toast('error', t('err.backupInvalid'));
    } finally {
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  return (
    <Card>
      <CardHeader title={t('set.backup')} icon={<DatabaseBackup className="size-4 text-plum-500" />} />
      <div className="flex flex-wrap gap-2 p-4 sm:p-5">
        <a href="/api/backup" className="inline-flex h-10 items-center gap-2 rounded-lg bg-plum-800 px-4 text-sm font-semibold text-white hover:bg-plum-700"><Download className="size-4" />{t('set.downloadBackup')}</a>
        <Button variant="secondary" loading={pending} onClick={() => run(() => rpc('backup.create', undefined, lang))}><Save className="size-4" />{t('set.saveBackup')}</Button>
        <input ref={fileRef} type="file" accept="application/json,.json" className="hidden" onChange={(e) => pick(e.target.files?.[0] ?? null)} />
        <Button variant="secondary" onClick={() => fileRef.current?.click()}><Upload className="size-4" />{t('set.restoreFile')}</Button>
        <Button variant="danger" className="sm:ml-auto" onClick={() => setClearOpen(true)} data-testid="clear-data"><Trash2 className="size-4" />{t('set.clearData')}</Button>
      </div>
      <div className="border-t border-plum-100">
        <p className="px-4 pt-3 text-xs font-semibold uppercase tracking-wide text-plum-600 sm:px-5">{t('set.storedBackups')}</p>
        <ul className="divide-y divide-plum-50">
          {backups.length === 0 && <li className="px-5 py-3 text-sm text-plum-500">{t('c.none')}</li>}
          {backups.map((b) => (
            <li key={b.id} className="flex flex-wrap items-center gap-2 px-4 py-2.5 text-sm sm:px-5">
              <span className="min-w-0 flex-1">{f.dateTime(b.created_at)} <span className="text-plum-500">· {b.created_by_name} · {(b.size_bytes / 1024).toFixed(0)} KB</span></span>
              <Badge tone={b.kind === 'manual' ? 'plum' : 'amber'}>{t(`bk.${b.kind}`)}</Badge>
              <a href={`/api/backup?id=${b.id}`} className="rounded-lg p-1.5 text-plum-700 hover:bg-plum-50" aria-label={t('set.downloadBackup')}><Download className="size-4" /></a>
              <Button size="sm" variant="ghost" onClick={() => setStoredRestore(b)}><RotateCcw className="size-3.5" />{t('c.restore')}</Button>
            </li>
          ))}
        </ul>
      </div>
      <ConfirmDialog open={!!fileBackup} onClose={() => setFileBackup(null)} danger title={t('set.restoreFile')} message={t('set.restoreWarn')} typeWord="RESTORE" confirmLabel={t('c.restore')} pending={pending}
        onConfirm={async () => { const r = await run(() => rpc('backup.restore', { backup: fileBackup, confirm: 'RESTORE' }, lang), { success: t('set.restored') }); if (r !== undefined) setFileBackup(null); }} />
      <ConfirmDialog open={!!storedRestore} onClose={() => setStoredRestore(null)} danger title={t('c.restore')} message={<>{storedRestore && f.dateTime(storedRestore.created_at)}<br />{t('set.restoreWarn')}</>} typeWord="RESTORE" confirmLabel={t('c.restore')} pending={pending}
        onConfirm={async () => { const r = await run(() => rpc('backup.restoreStored', { id: storedRestore!.id, confirm: 'RESTORE' }, lang), { success: t('set.restored') }); if (r !== undefined) setStoredRestore(null); }} />
      <ConfirmDialog open={clearOpen} onClose={() => setClearOpen(false)} danger title={t('set.clearData')} message={t('set.clearWarn')} typeWord="FUTA" confirmLabel={t('c.delete')} pending={pending}
        onConfirm={async () => { const r = await run(() => rpc('data.clear', { confirm: 'FUTA' }, lang), { success: t('set.cleared') }); if (r !== undefined) setClearOpen(false); }} />
    </Card>
  );
}
