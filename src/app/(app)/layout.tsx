import { redirect } from 'next/navigation';
import { AppShell, type NavItem, type NavKey } from '@/components/AppShell';
import { getActor, getLang } from '@/lib/session';
import { can, type Permission } from '@/lib/rbac';
import { getStore } from '@/lib/services/store';
import { translate } from '@/lib/i18n/dictionary';

const NAV: { key: NavKey; href: string; perm: Permission; label: string }[] = [
  { key: 'dashboard', href: '/dashboard', perm: 'dashboard.view', label: 'nav.dashboard' },
  { key: 'pos', href: '/pos', perm: 'pos.use', label: 'nav.pos' },
  { key: 'sales', href: '/sales', perm: 'sales.view_all', label: 'nav.sales' },
  { key: 'products', href: '/products', perm: 'products.view', label: 'nav.products' },
  { key: 'inventory', href: '/inventory', perm: 'products.view', label: 'nav.inventory' },
  { key: 'customers', href: '/customers', perm: 'customers.view', label: 'nav.customers' },
  { key: 'expenses', href: '/expenses', perm: 'expenses.view', label: 'nav.expenses' },
  { key: 'reports', href: '/reports', perm: 'reports.view', label: 'nav.reports' },
  { key: 'activity', href: '/activity', perm: 'audit.view', label: 'nav.activity' },
  { key: 'settings', href: '/settings', perm: 'settings.manage', label: 'nav.settings' },
];

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const actor = await getActor();
  if (!actor) redirect('/login');
  const lang = await getLang();
  const store = await getStore();
  // Navigation hiding is for convenience only; every page and API re-checks permissions on the server.
  const nav: NavItem[] = NAV.filter((n) => can(actor, n.perm)).map((n) => ({ key: n.key, href: n.href, label: translate(lang, n.label) }));
  if (actor.role === 'employee') nav.push({ key: 'sales', href: '/sales', label: translate(lang, 'nav.mySales') });
  return (
    <AppShell nav={nav} user={{ fullName: actor.fullName, role: actor.role }} storeName={store.name} hasLogo={!!store.logo_asset_id}
      myTheme={actor.theme ?? null} storeTheme={store.theme}>
      {children}
    </AppShell>
  );
}
