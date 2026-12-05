import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { setup, teardown, key, backdateSale, type Ctx } from './helpers';
import { createProduct, receiveStock } from '@/lib/services/products';
import { checkout, voidSale } from '@/lib/services/sales';
import { createCustomer, recordRepayment } from '@/lib/services/customers';
import { createExpense, deleteExpense } from '@/lib/services/expenses';
import { getReport, getDashboard } from '@/lib/services/reports';
import { exportCsv } from '@/lib/services/exports';

let c: Ctx;
let A: string;
beforeEach(async () => {
  c = await setup();
  A = (await createProduct(c.owner, { name: 'Alpha', category: 'men', price: 10000, opening_qty: 100, opening_unit_cost: 4000 })).id;
});
afterEach(async () => { await teardown(c); });

const sell = async (qty: number, extra: Record<string, unknown> = {}) =>
  (await checkout(c.owner, { idempotencyKey: key(), items: [{ productId: A, quantity: qty }], payments: [{ method: 'cash', amount: qty * 10000 - Number((extra.discount as { value?: number })?.value ?? 0) }], ...extra })).sale;

describe('reports', () => {
  it('(14)(15) gross and net profit with discounts, expenses, voids and repayments', async () => {
    await sell(3); // rev 30000, cogs 12000
    await sell(2, { discount: { type: 'amount', value: 2000 } }); // rev 18000, cogs 8000
    const v = await sell(1); // voided below
    await voidSale(c.owner, v.id, 'test void');
    const cust = await createCustomer(c.owner, { name: 'Juma' });
    await checkout(c.owner, { idempotencyKey: key(), customerId: cust.id, items: [{ productId: A, quantity: 1 }], payments: [], credit: true }); // rev 10000 on credit
    await recordRepayment(c.owner, { customerId: cust.id, amount: 4000, method: 'mpesa' });
    await receiveStock(c.owner, { productId: A, quantity: 10, unitCost: 4000 }); // NOT an expense
    const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Africa/Dar_es_Salaam' });
    await createExpense(c.owner, { description: 'Rent', category: 'rent', amount: 15000, expense_date: today });
    const e2 = await createExpense(c.owner, { description: 'Mistake', category: 'other', amount: 99999, expense_date: today });
    await deleteExpense(c.owner, e2.id);

    const r = await getReport(c.owner, { preset: 'today' });
    expect(r.totals).toMatchObject({
      revenue: 58000, discounts: 2000, cogs: 24000, gross_profit: 34000, expenses: 15000, net_profit: 19000,
      transactions: 3, sales_count: 4, voids_count: 1, voids_value: 10000, credit_issued: 10000, avg_transaction: 19333,
    });
    expect(r.debt).toMatchObject({ outstanding: 6000, collected: 4000, creditIssued: 10000 });
    expect(r.products[0]).toMatchObject({ name: 'Alpha', qty: 6, revenue: 58000, cogs: 24000, profit: 34000 });
    const cash = r.paymentMethods.find((m) => m.method === 'cash')!;
    expect(cash.sales).toBe(30000 + 18000 + 10000 - 10000);
    expect(r.paymentMethods.find((m) => m.method === 'mpesa')!.collections).toBe(4000);
    expect(r.employees[0]).toMatchObject({ name: 'OWNER', transactions: 3, revenue: 58000 });
    expect(r.stock.find((s) => s.kind === 'receipt')).toMatchObject({ qty: 10, value: 40000 });
    expect(r.inventory.value).toBe((100 - 6 + 10) * 4000);

    const d = await getDashboard(c.owner);
    expect(d.today.net_profit).toBe(19000);
    expect(d.today.revenue).toBe(58000);
    expect(d.month.revenue).toBeGreaterThanOrEqual(58000);
    expect(d.debt).toBe(6000);
    expect(d.days).toHaveLength(7);
    expect(d.days[6].revenue).toBe(58000);
    expect(d.recent).toHaveLength(4);
  });

  it('(16) reports across date boundaries in Africa/Dar_es_Salaam', async () => {
    const s1 = await sell(1);
    const s2 = await sell(2);
    const s3 = await sell(3);
    // 2025-01-31 23:59:59 local = 20:59:59Z ; 2025-02-01 00:00 local = 21:00Z on Jan 31
    await backdateSale(c.db, s1.id, '2025-01-31T20:59:59Z');
    await backdateSale(c.db, s2.id, '2025-01-31T21:00:00Z');
    await backdateSale(c.db, s3.id, '2025-12-31T21:00:00Z'); // 2026-01-01 00:00 local
    const jan = await getReport(c.owner, { preset: 'selected_month', month: '2025-01' });
    const feb = await getReport(c.owner, { preset: 'selected_month', month: '2025-02' });
    expect(jan.totals.revenue).toBe(10000);
    expect(feb.totals.revenue).toBe(20000);
    expect((await getReport(c.owner, { preset: 'selected_year', year: 2025 })).totals.revenue).toBe(30000);
    expect((await getReport(c.owner, { preset: 'custom', start: '2026-01-01', end: '2026-01-01' })).totals.revenue).toBe(30000);
    expect((await getReport(c.owner, { preset: 'all' })).totals.revenue).toBe(60000);

    // A void is recorded in the period it happens; the original month is unchanged.
    await voidSale(c.owner, s2.id, 'late return');
    await backdateSale(c.db, s2.id, '2025-01-31T21:00:00Z', '2025-03-10T10:00:00Z');
    expect((await getReport(c.owner, { preset: 'selected_month', month: '2025-02' })).totals.revenue).toBe(20000);
    const mar = await getReport(c.owner, { preset: 'selected_month', month: '2025-03' });
    expect(mar.totals).toMatchObject({ revenue: -20000, cogs: -8000, voids_count: 1 });

    await createExpense(c.owner, { description: 'Bill', category: 'utilities', amount: 5000, expense_date: '2025-02-28' });
    await createExpense(c.owner, { description: 'Bill', category: 'utilities', amount: 7000, expense_date: '2025-03-01' });
    expect((await getReport(c.owner, { preset: 'selected_month', month: '2025-02' })).totals).toMatchObject({ expenses: 5000, net_profit: 20000 - 8000 - 5000 });
    await expect(getReport(c.owner, { preset: 'custom', start: '2025-02-10', end: '2025-02-01' })).rejects.toMatchObject({ key: 'err.invalidRange' });
  });

  it('(17) CSV export respects filters, headers and UTF-8', async () => {
    const s1 = await sell(1);
    const s2 = await sell(2);
    await backdateSale(c.db, s1.id, '2025-06-15T09:00:00Z');
    await backdateSale(c.db, s2.id, '2025-07-15T09:00:00Z');
    await createExpense(c.owner, { description: 'Chupa za manukato', category: 'packaging', amount: 3000, expense_date: '2025-06-02' });
    await createExpense(c.owner, { description: 'Usafiri', category: 'transport', amount: 4000, expense_date: '2025-06-03' });

    const june = await exportCsv(c.owner, 'sales', new URLSearchParams({ preset: 'selected_month', month: '2025-06' }));
    expect(june.filename).toBe('sales_2025-06-01_2025-06-30.csv');
    const lines = june.csv.replace('﻿', '').trim().split('\r\n');
    expect(lines[0]).toContain('Receipt,Date,Customer');
    expect(lines).toHaveLength(2);
    expect(lines[1]).toContain(s1.receipt_no);

    const exp = await exportCsv(c.owner, 'expenses', new URLSearchParams({ preset: 'selected_month', month: '2025-06', category: 'packaging' }));
    expect(exp.csv.startsWith('﻿')).toBe(true);
    expect(exp.csv).toContain('Chupa za manukato');
    expect(exp.csv).not.toContain('Usafiri');

    const rep = await exportCsv(c.owner, 'report', new URLSearchParams({ preset: 'selected_month', month: '2025-07' }));
    expect(rep.csv).toContain('"Revenue (after discounts, net of voids)",20000');
    expect(rep.csv).toContain('Alpha,2,20000,8000,12000');

    await expect(exportCsv(c.employee, 'sales', new URLSearchParams())).rejects.toMatchObject({ code: 'FORBIDDEN' });
    await expect(exportCsv(c.mama, 'sales', new URLSearchParams())).rejects.toMatchObject({ code: 'FORBIDDEN' });
    await c.db.query(`UPDATE stores SET mama_can_export = TRUE`);
    expect((await exportCsv(c.mama, 'customers', new URLSearchParams())).csv).toContain('Outstanding balance');
    await expect(exportCsv(c.owner, 'sales', new URLSearchParams({ preset: 'custom', start: 'bad' }))).rejects.toMatchObject({ key: 'err.invalidRange' });
  });
});
