import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { setup, teardown, key, type Ctx } from './helpers';
import { createProduct, receiveStock, inventoryIntegrity } from '@/lib/services/products';
import { checkout, voidSale } from '@/lib/services/sales';
import { createCustomer, recordRepayment, getCustomer } from '@/lib/services/customers';
import { createExpense } from '@/lib/services/expenses';
import { exportBackup, restoreBackup, validateBackup, clearBusinessData, listBackups } from '@/lib/services/backup';
import { getReport } from '@/lib/services/reports';
import { setLogo } from '@/lib/services/store';

let c: Ctx;
beforeEach(async () => { c = await setup(); });
afterEach(async () => { await teardown(c); });

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0, 1, 2, 3]);

async function seed() {
  const p = await createProduct(c.owner, { name: 'Alpha', category: 'men', price: 10000, opening_qty: 10, opening_unit_cost: 4000 });
  await receiveStock(c.owner, { productId: p.id, quantity: 5, unitCost: 5500 });
  const cust = await createCustomer(c.owner, { name: 'Zawadi', phone: '0711222333' });
  await checkout(c.employee, { idempotencyKey: key(), customerId: cust.id, items: [{ productId: p.id, quantity: 2 }], payments: [{ method: 'cash', amount: 5000 }], credit: true });
  const s2 = await checkout(c.owner, { idempotencyKey: key(), items: [{ productId: p.id, quantity: 1 }], payments: [{ method: 'mpesa', amount: 10000 }] });
  await voidSale(c.owner, s2.sale.id, 'void for test');
  await recordRepayment(c.owner, { customerId: cust.id, amount: 3000, method: 'cash' });
  await createExpense(c.owner, { description: 'Rent', category: 'rent', amount: 50000, expense_date: '2026-01-05' });
  await setLogo(c.owner, PNG);
  return { p, cust };
}

describe('(21) backup and restore', () => {
  it('round-trips all business data atomically and identically', async () => {
    const { cust } = await seed();
    const before = await getReport(c.owner, { preset: 'all' });
    const backup = JSON.parse(JSON.stringify(await exportBackup(c.owner)));
    expect(backup.schemaVersion).toBe(1);
    expect(backup.data.users[0]).not.toHaveProperty('password_hash');

    await clearBusinessData(c.owner, 'FUTA');
    expect((await getReport(c.owner, { preset: 'all' })).totals.revenue).toBe(0);

    await expect(restoreBackup(c.owner, backup, 'yes')).rejects.toMatchObject({ key: 'err.confirmRestore' });
    const r = await restoreBackup(c.owner, backup, 'RESTORE');
    expect(r.safetyBackupId).toBeTruthy();
    const after = await getReport(c.owner, { preset: 'all' });
    expect(after.totals).toEqual(before.totals);
    expect(after.debt.outstanding).toBe(before.debt.outstanding);
    expect((await getCustomer(c.owner, cust.id)).customer.balance).toBe(12000); // 20000 - 5000 paid - 3000 repaid
    expect(await inventoryIntegrity()).toEqual([]);
    const logo = await c.db.one<{ logo_asset_id: string | null }>(`SELECT logo_asset_id FROM stores`);
    expect(logo!.logo_asset_id).toBeTruthy();
    // Sequences continue: next receipt number never reuses an old one.
    const p2 = await createProduct(c.owner, { name: 'Beta', category: 'men', price: 1000, opening_qty: 1, opening_unit_cost: 1 });
    const s = await checkout(c.owner, { idempotencyKey: key(), items: [{ productId: p2.id, quantity: 1 }], payments: [{ method: 'cash', amount: 1000 }] });
    expect(s.sale.receipt_no > 'SP-000002').toBe(true);
    expect((await listBackups(c.owner)).map((b) => b.kind)).toEqual(expect.arrayContaining(['auto_pre_clear', 'auto_pre_restore']));
  });

  it('validates structure, version, IDs, references, numbers and ledger consistency', async () => {
    await seed();
    const good = JSON.parse(JSON.stringify(await exportBackup(c.owner)));
    const bad = (mut: (b: typeof good) => void) => { const b = structuredClone(good); mut(b); return b; };
    const cases = [
      bad((b) => { b.app = 'other'; }),
      bad((b) => { b.schemaVersion = 99; }),
      bad((b) => { delete b.data.sales; }),
      bad((b) => { b.data.products[0].id = 'not-a-uuid'; }),
      bad((b) => { b.data.products[0].price = -1; }),
      bad((b) => { b.data.products[0].price = 10.5; }),
      bad((b) => { b.data.sales[0].created_at = 'yesterday'; }),
      bad((b) => { b.data.sales[0].total += 1; }),
      bad((b) => { b.data.sale_items[0].product_id = '00000000-0000-4000-8000-000000000000'; }),
      bad((b) => { b.data.products[0].stock_qty += 1; }),
      bad((b) => { b.data.customers.push(b.data.customers[0]); }),
      'not an object',
    ];
    for (const b of cases) expect(() => validateBackup(b)).toThrow();
    expect(() => validateBackup(good)).not.toThrow();
  });

  it('a failed restore changes nothing', async () => {
    await seed();
    const before = await getReport(c.owner, { preset: 'all' });
    const b = JSON.parse(JSON.stringify(await exportBackup(c.owner)));
    // Passes JS validation but violates a DB constraint (discount > subtotal check is in DB).
    b.data.sales[0].cash_tendered = -1;
    await expect(restoreBackup(c.owner, b, 'RESTORE')).rejects.toBeTruthy();
    const b2 = JSON.parse(JSON.stringify(await exportBackup(c.owner)));
    b2.data.sales[0].is_credit = !b2.data.sales[0].is_credit; // violates DB CHECK
    await expect(restoreBackup(c.owner, b2, 'RESTORE')).rejects.toBeTruthy();
    expect((await getReport(c.owner, { preset: 'all' })).totals).toEqual(before.totals);
    expect(await listBackups(c.owner)).toHaveLength(0);
  });
});
