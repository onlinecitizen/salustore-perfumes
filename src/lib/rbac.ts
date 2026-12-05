import { forbidden, unauthenticated } from './errors';

export type Role = 'owner' | 'mama' | 'employee';

export interface Actor {
  id: string;
  username: string;
  fullName: string;
  role: Role;
  canEditPrice: boolean;
  canDiscount: boolean;
  language: 'sw' | 'en' | null;
  /** Personal appearance preference (null = store default). */
  theme?: unknown;
}

export type Permission =
  | 'dashboard.view'
  | 'products.view'
  | 'products.write'
  | 'inventory.write'
  | 'pos.use'
  | 'sales.view_all'
  | 'sales.void'
  | 'customers.lookup' // name/phone search + create at checkout
  | 'customers.view' // financial details (balances, history)
  | 'customers.write'
  | 'debts.collect'
  | 'expenses.view'
  | 'expenses.write'
  | 'reports.view'
  | 'export.csv'
  | 'audit.view'
  | 'undo'
  | 'settings.manage'
  | 'users.manage'
  | 'backup.manage';

const MAMA: Permission[] = [
  'dashboard.view', 'products.view', 'sales.view_all', 'customers.view', 'customers.lookup',
  'expenses.view', 'reports.view',
];
const EMPLOYEE: Permission[] = ['pos.use', 'customers.lookup'];

export interface PermissionContext {
  mamaCanExport?: boolean;
}

export function can(actor: Actor | null | undefined, perm: Permission, ctx: PermissionContext = {}): boolean {
  if (!actor) return false;
  if (actor.role === 'owner') return true;
  if (actor.role === 'mama') {
    if (perm === 'export.csv') return !!ctx.mamaCanExport;
    return MAMA.includes(perm);
  }
  return EMPLOYEE.includes(perm);
}

export function requireActor(actor: Actor | null | undefined): Actor {
  if (!actor) throw unauthenticated();
  return actor;
}

export function requirePerm(actor: Actor | null | undefined, perm: Permission, ctx?: PermissionContext): Actor {
  const a = requireActor(actor);
  if (!can(a, perm, ctx)) throw forbidden();
  return a;
}

export function canEditPrice(actor: Actor): boolean {
  return actor.role === 'owner' || (actor.role === 'employee' && actor.canEditPrice);
}

export function canDiscount(actor: Actor): boolean {
  return actor.role === 'owner' || (actor.role === 'employee' && actor.canDiscount);
}

/** First screen for a role after login. */
export function homeFor(role: Role): string {
  return role === 'employee' ? '/pos' : '/dashboard';
}
