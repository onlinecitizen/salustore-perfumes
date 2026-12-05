import type { Actor } from './rbac';
import * as products from './services/products';
import * as sales from './services/sales';
import * as customers from './services/customers';
import * as expenses from './services/expenses';
import * as store from './services/store';
import * as users from './services/users';
import * as activity from './services/activity';
import * as backup from './services/backup';
import * as reports from './services/reports';
import type { RangeInput } from './dates';

type Handler = (actor: Actor | null, input: any) => Promise<unknown>;

/**
 * Every server operation reachable from the browser. Each service function
 * performs its own permission check, so calling an endpoint directly cannot
 * bypass role restrictions.
 */
export const actions: Record<string, Handler> = {
  'products.list': (a, i) => products.listProducts(a, i),
  'products.create': (a, i) => products.createProduct(a, i),
  'products.update': (a, i) => products.updateProduct(a, i?.id, i?.data),
  'products.setStatus': (a, i) => products.setProductStatus(a, i?.id, i?.status),
  'inventory.receive': (a, i) => products.receiveStock(a, i),
  'inventory.adjust': (a, i) => products.adjustStock(a, i),
  'inventory.reverseReceipt': (a, i) => products.reverseReceipt(a, i?.id, i?.reason),

  'pos.products': (a) => products.listPosProducts(a),
  'sales.checkout': (a, i) => sales.checkout(a, i),
  'sales.get': (a, i) => sales.getSale(a, i?.id),
  'sales.void': (a, i) => sales.voidSale(a, i?.id, i?.reason),

  'customers.lookup': (a, i) => customers.lookupCustomers(a, i?.q ?? ''),
  'customers.create': (a, i) => customers.createCustomer(a, i),
  'customers.update': (a, i) => customers.updateCustomer(a, i?.id, i?.data),
  'customers.repay': (a, i) => customers.recordRepayment(a, i),
  'customers.reverseRepayment': (a, i) => customers.reverseRepayment(a, i?.id, i?.reason),

  'expenses.create': (a, i) => expenses.createExpense(a, i),
  'expenses.update': (a, i) => expenses.updateExpense(a, i?.id, i?.data),
  'expenses.delete': (a, i) => expenses.deleteExpense(a, i?.id),
  'expenses.restore': (a, i) => expenses.deleteExpense(a, i?.id, true),
  'expenses.history': (a, i) => expenses.expenseHistory(a, i?.id),

  'reports.get': (a, i) => reports.getReport(a, i as RangeInput),

  'settings.update': (a, i) => store.updateStore(a, i),
  'users.create': (a, i) => users.createUser(a, i),
  'users.update': (a, i) => users.updateUser(a, i?.id, i?.data),
  'users.resetPassword': (a, i) => users.resetPassword(a, i?.id, i?.password),
  'appearance.setMine': (a, i) => users.setMyTheme(a, i?.theme ?? null),
  'appearance.setStore': (a, i) => store.setStoreTheme(a, i?.theme),
  'users.changePassword': (a, i) => users.changeOwnPassword(a, i?.current, i?.next),

  'activity.undo': (a, i) => activity.undoEvent(a, Number(i?.id)),
  'backup.create': (a) => backup.createStoredBackup(a),
  'backup.restore': (a, i) => backup.restoreBackup(a, i?.backup, i?.confirm),
  'backup.restoreStored': async (a, i) => backup.restoreBackup(a, await backup.getStoredBackup(a, i?.id), i?.confirm),
  'data.clear': (a, i) => backup.clearBusinessData(a, i?.confirm),
};
