import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { setup, teardown, key, type Ctx } from './helpers';
import { createProduct, listProducts, receiveStock, listPosProducts, updateProduct } from '@/lib/services/products';
import { checkout } from '@/lib/services/sales';
import { createExpense, listExpenses, updateExpense } from '@/lib/services/expenses';
import { getReport, getDashboard } from '@/lib/services/reports';
import { updateStore } from '@/lib/services/store';
import { createUser, listUsers, updateUser, setupFirstOwner } from '@/lib/services/users';
import { clearBusinessData, exportBackup, restoreBackup } from '@/lib/services/backup';
import { listActivity, undoEvent } from '@/lib/services/activity';
import { login, createSession } from '@/lib/auth';
import { POST as rpc } from '@/app/api/rpc/[action]/route';
import { GET as exportRoute } from '@/app/api/export/[kind]/route';
import { GET as backupRoute } from '@/app/api/backup/route';

let c: Ctx;
let P: string;
beforeEach(async () => {
  c = await setup();
  P = (await createProduct(c.owner, { name: 'Alpha', category: 'men', price: 10000, opening_qty: 10, opening_unit_cost: 4000 })).id;
});
afterEach(async () => { await teardown(c); });

const today = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Africa/Dar_es_Salaam' });

describe('(18) employee restrictions', () => {
  it('can sell and see the POS catalogue without costs', async () => {
    const items = await listPosProducts(c.employee);
    expect(items[0]).not.toHaveProperty('stock_value');
    expect(items[0]).not.toHaveProperty('last_cost');
    await checkout(c.employee, { idempotencyKey: key(), items: [{ productId: P, quantity: 1 }], payments: [{ method: 'cash', amount: 10000 }] });
  });
  it('cannot reach restricted services', async () => {
    const denied = [
      () => listProducts(c.employee), () => createProduct(c.employee, { name: 'X', category: 'men', price: 1 }),
      () => receiveStock(c.employee, { productId: P, quantity: 1, unitCost: 1 }), () => listExpenses(c.employee),
      () => getReport(c.employee, { preset: 'today' }), () => getDashboard(c.employee), () => exportBackup(c.employee),
      () => updateStore(c.employee, {}), () => listUsers(c.employee), () => listActivity(c.employee),
    ];
    for (const fn of denied) await expect(fn()).rejects.toMatchObject({ code: 'FORBIDDEN' });
  });
});

describe('(19) mama is read-only', () => {
  it('can view but not modify', async () => {
    await expect(listProducts(c.mama)).resolves.toHaveLength(1);
    await expect(listExpenses(c.mama)).resolves.toEqual([]);
    await expect(getReport(c.mama, { preset: 'month' })).resolves.toBeTruthy();
    await expect(getDashboard(c.mama)).resolves.toBeTruthy();
    const e = await createExpense(c.owner, { description: 'Rent', category: 'rent', amount: 100, expense_date: today() });
    const denied = [
      () => createProduct(c.mama, { name: 'X', category: 'men', price: 1 }),
      () => updateProduct(c.mama, P, { name: 'X', category: 'men', price: 1, low_stock_threshold: 1 }),
      () => receiveStock(c.mama, { productId: P, quantity: 1, unitCost: 1 }),
      () => checkout(c.mama, { idempotencyKey: key(), items: [{ productId: P, quantity: 1 }], payments: [{ method: 'cash', amount: 10000 }] }),
      () => createExpense(c.mama, { description: 'x', category: 'rent', amount: 1, expense_date: today() }),
      () => updateExpense(c.mama, e.id, { description: 'x', category: 'rent', amount: 1, expense_date: today() }),
      () => updateStore(c.mama, {}), () => createUser(c.mama, {}), () => exportBackup(c.mama),
      () => restoreBackup(c.mama, {}, 'RESTORE'), () => clearBusinessData(c.mama, 'FUTA'), () => undoEvent(c.mama, 1),
    ];
    for (const fn of denied) await expect(fn()).rejects.toMatchObject({ code: 'FORBIDDEN' });
  });
});

describe('(20) owner-only destructive actions', () => {
  it('clear data requires the owner and the exact word FUTA, and saves a safety backup', async () => {
    await expect(clearBusinessData(c.employee, 'FUTA')).rejects.toMatchObject({ code: 'FORBIDDEN' });
    await expect(clearBusinessData(c.owner, 'futa')).rejects.toMatchObject({ key: 'err.confirmFuta' });
    await expect(clearBusinessData(c.owner, 'DELETE')).rejects.toMatchObject({ key: 'err.confirmFuta' });
    const r = await clearBusinessData(c.owner, 'FUTA');
    expect((await c.db.one<{ n: number }>(`SELECT COUNT(*)::bigint n FROM products`))!.n).toBe(0);
    const b = await c.db.one<{ kind: string }>(`SELECT kind FROM backups WHERE id=$1`, [r.safetyBackupId]);
    expect(b!.kind).toBe('auto_pre_clear');
    expect((await c.db.one<{ n: number }>(`SELECT COUNT(*)::bigint n FROM users`))!.n).toBe(3);
  });
  it('undo uses compensating actions (owner only)', async () => {
    const { sale } = await checkout(c.owner, { idempotencyKey: key(), items: [{ productId: P, quantity: 2 }], payments: [{ method: 'cash', amount: 20000 }] });
    const ev = (await listActivity(c.owner)).find((e) => e.action === 'sale.created' && e.entity_id === sale.id)!;
    expect(ev.undoable).toBe(true);
    await expect(undoEvent(c.employee, ev.id)).rejects.toMatchObject({ code: 'FORBIDDEN' });
    await undoEvent(c.owner, ev.id);
    await expect(undoEvent(c.owner, ev.id)).rejects.toMatchObject({ code: 'CONFLICT' });
    const s = await c.db.one<{ status: string }>(`SELECT status FROM sales WHERE id=$1`, [sale.id]);
    expect(s!.status).toBe('voided');
    const pr = await c.db.one<{ stock_qty: number }>(`SELECT stock_qty FROM products WHERE id=$1`, [P]);
    expect(pr!.stock_qty).toBe(10);
    // Undo an expense edit restores the previous values.
    const e = await createExpense(c.owner, { description: 'Rent', category: 'rent', amount: 100, expense_date: today() });
    await updateExpense(c.owner, e.id, { description: 'Rent Dec', category: 'rent', amount: 900, expense_date: today() });
    const upd = (await listActivity(c.owner)).find((x) => x.action === 'expense.updated')!;
    await undoEvent(c.owner, upd.id);
    expect((await listExpenses(c.owner))[0]).toMatchObject({ description: 'Rent', amount: 100 });
  });
  it('users: cannot demote the last owner; deactivated users cannot sign in', async () => {
    await expect(updateUser(c.owner, c.owner.id, { full_name: 'O', role: 'mama', active: true, can_edit_price: false, can_discount: true }))
      .rejects.toMatchObject({ key: 'err.selfDemote' });
    const u = await createUser(c.owner, { username: 'kassim', full_name: 'Kassim', role: 'employee', password: 'longpassword1' });
    await expect(login('kassim', 'longpassword1')).resolves.toBeTruthy();
    await updateUser(c.owner, u.id, { full_name: 'Kassim', role: 'employee', active: false, can_edit_price: false, can_discount: true });
    await expect(login('kassim', 'longpassword1')).rejects.toMatchObject({ code: 'UNAUTHENTICATED' });
    await expect(createUser(c.owner, { username: 'kassim', full_name: 'K2', role: 'employee', password: 'longpassword1' })).rejects.toMatchObject({ key: 'err.usernameTaken' });
    await expect(createUser(c.owner, { username: 'shorty', full_name: 'S', role: 'employee', password: 'short' })).rejects.toMatchObject({ key: 'err.passwordWeak' });
  });
  it('first-owner setup only works once', async () => {
    await expect(setupFirstOwner({ username: 'intruder', full_name: 'X', password: 'longpassword1' })).rejects.toMatchObject({ key: 'err.setupDone' });
  });
});

describe('(22) invalid or unauthorized API requests', () => {
  const req = (action: string, body: unknown, headers: Record<string, string> = {}) =>
    rpc(new Request(`http://localhost/api/rpc/${action}`, {
      method: 'POST', body: typeof body === 'string' ? body : JSON.stringify(body),
      headers: { host: 'localhost', origin: 'http://localhost', 'content-type': 'application/json', ...headers },
    }), { params: Promise.resolve({ action }) });
  const cookieFor = async (userId: string) => `salu_session=${(await createSession(userId)).token}`;

  it('rejects unauthenticated, forged, cross-site and malformed requests', async () => {
    expect((await req('products.create', { name: 'X' })).status).toBe(401);
    expect((await req('products.create', {}, { cookie: 'salu_session=forged-token' })).status).toBe(401);
    const emp = await cookieFor(c.employee.id);
    const r1 = await req('products.create', { name: 'Hack', category: 'men', price: 1 }, { cookie: emp });
    expect(r1.status).toBe(403);
    expect((await r1.json()).error.code).toBe('FORBIDDEN');
    expect((await req('data.clear', { confirm: 'FUTA' }, { cookie: emp })).status).toBe(403);
    expect((await req('sales.void', { id: '00000000-0000-0000-0000-000000000000', reason: 'x' }, { cookie: emp })).status).toBe(403);
    const owner = await cookieFor(c.owner.id);
    expect((await req('products.create', { name: 'X', category: 'men', price: 1 }, { cookie: owner, origin: 'https://evil.example' })).status).toBe(403);
    expect((await req('products.create', '{not json', { cookie: owner })).status).toBe(400);
    expect((await req('no.such.action', {}, { cookie: owner })).status).toBe(404);
    expect((await req('__proto__', {}, { cookie: owner })).status).toBe(404);
    expect((await req('products.create', { name: 'X', category: 'men', price: -5 }, { cookie: owner })).status).toBe(400);
    const ok = await req('products.create', { name: 'Legit', category: 'men', price: 5000 }, { cookie: owner });
    expect(ok.status).toBe(200);
    expect((await ok.json()).data.name).toBe('Legit');
  });
  it('protects CSV and backup downloads', async () => {
    const get = (url: string, cookie?: string) => new Request(url, { headers: cookie ? { cookie } : {} });
    expect((await exportRoute(get('http://localhost/api/export/sales'), { params: Promise.resolve({ kind: 'sales' }) })).status).toBe(401);
    const mama = await cookieFor(c.mama.id);
    expect((await exportRoute(get('http://localhost/api/export/sales', mama), { params: Promise.resolve({ kind: 'sales' }) })).status).toBe(403);
    expect((await backupRoute(get('http://localhost/api/backup', mama))).status).toBe(403);
    const owner = await cookieFor(c.owner.id);
    const res = await exportRoute(get('http://localhost/api/export/products', owner), { params: Promise.resolve({ kind: 'products' }) });
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe('text/csv; charset=utf-8');
    expect((await backupRoute(get('http://localhost/api/backup', owner))).status).toBe(200);
  });
});
