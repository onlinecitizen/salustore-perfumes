'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useState } from 'react';
import {
  LayoutDashboard, ShoppingBag, Receipt, Package, Boxes, Users, Wallet, BarChart3, History, Settings, Menu, X, LogOut, KeyRound,
} from 'lucide-react';
import { useI18n, LangSwitch } from './i18n';
import { BrandMark, BrandName } from './Brand';
import { Button, Field, Input, Modal, cx, useAction, useOnChange } from './ui';
import { rpc } from '@/lib/client';
import { AppearanceButton, AppearanceModal } from './Appearance';

const ICONS = { dashboard: LayoutDashboard, pos: ShoppingBag, sales: Receipt, products: Package, inventory: Boxes, customers: Users, expenses: Wallet, reports: BarChart3, activity: History, settings: Settings };
export type NavKey = keyof typeof ICONS;
export interface NavItem { key: NavKey; href: string; label: string }

export function AppShell({ nav, user, storeName, hasLogo, myTheme, storeTheme, children }: {
  nav: NavItem[]; user: { fullName: string; role: 'owner' | 'mama' | 'employee' }; storeName: string; hasLogo: boolean;
  myTheme: unknown; storeTheme: unknown; children: React.ReactNode;
}) {
  const { t } = useI18n();
  const pathname = usePathname();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [pwOpen, setPwOpen] = useState(false);
  const [themeOpen, setThemeOpen] = useState(false);
  useOnChange(pathname, () => setOpen(false));

  const logout = async () => {
    await fetch('/api/auth/logout', { method: 'POST' });
    router.replace('/login');
    router.refresh();
  };

  const roleBadge = (
    <span
      data-testid="role-badge"
      title={user.role === 'mama' ? t('role.mama.hint') : undefined}
      className="inline-flex items-center gap-1.5 rounded-full bg-gold-100 px-2.5 py-1 text-xs font-semibold text-gold-700 ring-1 ring-gold-300/60"
    >
      <span className="size-1.5 rounded-full bg-gold-500" aria-hidden />
      {t(`role.${user.role}`)}
      {user.role === 'mama' && <span className="hidden font-normal text-gold-700/80 sm:inline">· {t('role.mama.hint')}</span>}
    </span>
  );

  const links = (
    <nav aria-label={t('nav.menu')} className="flex flex-col gap-0.5">
      {nav.map((item) => {
        const Icon = ICONS[item.key];
        const active = pathname === item.href || pathname.startsWith(item.href + '/');
        return (
          <Link
            key={item.key}
            href={item.href}
            aria-current={active ? 'page' : undefined}
            className={cx(
              'group flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium transition-colors',
              active ? 'bg-white/10 text-white shadow-inner' : 'text-plum-200 hover:bg-white/5 hover:text-white',
            )}
          >
            <Icon className={cx('size-[18px]', active ? 'text-gold-300' : 'text-plum-300 group-hover:text-gold-300')} aria-hidden />
            {item.label}
          </Link>
        );
      })}
    </nav>
  );

  const sidebarFooter = (
    <div className="mt-auto border-t border-white/10 pt-4">
      <p className="truncate px-3 text-sm font-medium text-white">{user.fullName}</p>
      <div className="mt-2 flex flex-col gap-0.5">
        <AppearanceButton onClick={() => { setOpen(false); setThemeOpen(true); }} />
        <button type="button" onClick={() => setPwOpen(true)} className="flex items-center gap-3 rounded-xl px-3 py-2 text-sm text-plum-200 hover:bg-white/5 hover:text-white">
          <KeyRound className="size-4" aria-hidden /> {t('set.changeMyPassword')}
        </button>
        <button type="button" onClick={logout} data-testid="logout" className="flex items-center gap-3 rounded-xl px-3 py-2 text-sm text-plum-200 hover:bg-white/5 hover:text-white">
          <LogOut className="size-4" aria-hidden /> {t('nav.logout')}
        </button>
      </div>
    </div>
  );

  return (
    <div className="min-h-dvh lg:pl-64">
      {/* Desktop sidebar */}
      <aside className="no-print fixed inset-y-0 left-0 z-30 hidden w-64 flex-col sidebar-bg px-3 py-5 lg:flex">
        <Link href="/" className="mb-7 flex items-center gap-3 px-2">
          <BrandMark logo={hasLogo} />
          <BrandName name={storeName} light />
        </Link>
        {links}
        {sidebarFooter}
      </aside>

      {/* Mobile drawer */}
      {open && (
        <div className="no-print fixed inset-0 z-40 lg:hidden" role="dialog" aria-modal="true">
          <button type="button" aria-label={t('c.close')} className="absolute inset-0 bg-plum-950/60" onClick={() => setOpen(false)} />
          <aside className="animate-in absolute inset-y-0 left-0 flex w-72 max-w-[85vw] flex-col sidebar-bg px-3 py-5">
            <div className="mb-6 flex items-center justify-between px-2">
              <div className="flex items-center gap-3">
                <BrandMark logo={hasLogo} />
                <BrandName name={storeName} light />
              </div>
              <button type="button" onClick={() => setOpen(false)} aria-label={t('c.close')} className="rounded-lg p-1.5 text-plum-200 hover:bg-white/10">
                <X className="size-5" />
              </button>
            </div>
            {links}
            {sidebarFooter}
          </aside>
        </div>
      )}

      {/* Header (top bar on all sizes: language + role at top-right) */}
      <header className="no-print sticky top-0 z-20 border-b border-plum-100 bg-ivory/90 backdrop-blur">
        <div className="flex h-14 items-center gap-2 px-3 sm:px-6">
          <button type="button" onClick={() => setOpen(true)} aria-label={t('nav.menu')} data-testid="menu-btn" className="rounded-lg p-2 text-plum-800 hover:bg-plum-100 lg:hidden">
            <Menu className="size-5" />
          </button>
          <Link href="/" className="flex min-w-0 items-center gap-2 lg:hidden">
            <BrandMark className="size-8" logo={hasLogo} />
            <span className="hidden min-[400px]:block"><BrandName name={storeName} /></span>
          </Link>
          <div className="ml-auto flex items-center gap-2">
            <LangSwitch />
            {roleBadge}
          </div>
        </div>
      </header>

      <main className="mx-auto w-full max-w-7xl px-3 py-5 sm:px-6 sm:py-7">{children}</main>

      <PasswordModal open={pwOpen} onClose={() => setPwOpen(false)} />
      <AppearanceModal open={themeOpen} onClose={() => setThemeOpen(false)} myTheme={myTheme} storeTheme={storeTheme} isOwner={user.role === 'owner'} />
    </div>
  );
}

function PasswordModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { t, lang } = useI18n();
  const { run, pending } = useAction();
  const [cur, setCur] = useState('');
  const [next, setNext] = useState('');
  const [confirm, setConfirm] = useState('');
  const mismatch = confirm.length > 0 && confirm !== next;
  const submit = async () => {
    const ok = await run(() => rpc('users.changePassword', { current: cur, next }, lang), { refresh: false });
    if (ok !== undefined) {
      setCur(''); setNext(''); setConfirm('');
      onClose();
    }
  };
  return (
    <Modal open={open} onClose={onClose} title={t('set.changeMyPassword')} size="sm"
      footer={<><Button variant="secondary" onClick={onClose}>{t('c.cancel')}</Button><Button onClick={submit} loading={pending} disabled={next.length < 8 || mismatch || !cur}>{t('c.save')}</Button></>}>
      <div className="flex flex-col gap-3">
        <Field label={t('set.currentPassword')} htmlFor="pw-cur"><Input id="pw-cur" type="password" autoComplete="current-password" value={cur} onChange={(e) => setCur(e.target.value)} /></Field>
        <Field label={t('set.newPassword')} hint={t('auth.passwordHint')} htmlFor="pw-new"><Input id="pw-new" type="password" autoComplete="new-password" value={next} onChange={(e) => setNext(e.target.value)} /></Field>
        <Field label={t('auth.confirmPassword')} error={mismatch ? t('auth.passwordMismatch') : null} htmlFor="pw-conf"><Input id="pw-conf" type="password" autoComplete="new-password" value={confirm} onChange={(e) => setConfirm(e.target.value)} /></Field>
      </div>
    </Modal>
  );
}
