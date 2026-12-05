import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { setup, teardown, key, type Ctx } from './helpers';
import { createProduct, getProduct, inventoryIntegrity } from '@/lib/services/products';
import { checkout, voidSale, getSale, listSales } from '@/lib/services/sales';
import { createCustomer, getCustomer } from '@/lib/services/customers';

let c: Ctx;
let A: string, B: string;
beforeEach(async () => {
  c = await setup();
  A = (await createProduct(c.owner, { name: 'Alpha', category: 'men', price: 30000, opening_qty: 10, opening_unit_cost: 12000 })).id;
  B = (await createProduct(c.owner, { name: 'Beta', category: 'women', price: 20000, opening_qty: 5, opening_unit_cost: 7000 })).id;
});
afterEach(async () => { await teardown(c); });

const counts = async () => (await c.db.one<{ s: number; i: number; p: number; m: number }>(
  `SELECT (SELECT COUNT(*) FROM sales)::bigint s, (SELECT COUNT(*) FROM sale_items)::bigint i, (SELECT COUNT(*) FROM payments)::bigint p, (SELECT COUNT(*) FROM stock_movements)::bigint m`,
))!;

describe('checkout', () => {
  it('(4) completes a cash sale with change, deducting stock at cost', async () => {
    const { sale } = await checkout(c.employee, {
      idempotencyKey: key(), items: [{ productId: A, quantity: 2 }], payments: [{ method: 'cash', amount: 60000 }], cashTendered: 70000,
    });
    expect(sale).toMatchObject({ subtotal: 60000, discount: 0, total: 60000, cost_total: 24000, paid_total: 60000, balance: 0, change_given: 10000, status: 'completed' });
    expect(sale.receipt_no).toMatch(/^SP-\d{6}$/);
    expect(sale.cashier_name).toBe('EMPLOYEE');
    expect((await getProduct(c.owner, A)).product).toMatchObject({ stock_qty: 8, stock_value: 96000 });
    expect(await inventoryIntegrity()).toEqual([]);
  });

  it('(5) records a mobile-money sale and split payments independently', async () => {
    const { sale } = await checkout(c.employee, { idempotencyKey: key(), items: [{ productId: B, quantity: 1 }], payments: [{ method: 'mpesa', amount: 20000 }] });
    expect(sale.payments).toMatchObject([{ kind: 'sale', method: 'mpesa', amount: 20000 }]);
    const split = await checkout(c.employee, {
      idempotencyKey: key(), items: [{ productId: A, quantity: 1 }],
      payments: [{ method: 'tigopesa', amount: 10000 }, { method: 'airtel', amount: 5000 }, { method: 'bank', amount: 15000 }],
    });
    expect(split.sale.payments.map((p) => p.method)).toEqual(['tigopesa', 'airtel', 'bank']);
    expect(split.sale.balance).toBe(0);
  });

  it('(6)(14) applies discounts, allocates them per line, and computes gross profit', async () => {
    const { sale } = await checkout(c.owner, {
      idempotencyKey: key(), items: [{ productId: A, quantity: 1 }, { productId: B, quantity: 1 }],
      discount: { type: 'percent', value: 1000 }, payments: [{ method: 'cash', amount: 45000 }],
    });
    expect(sale).toMatchObject({ subtotal: 50000, discount: 5000, total: 45000, cost_total: 19000 });
    expect(sale.items.map((i) => i.discount_alloc)).toEqual([3000, 2000]);
    expect(sale.items.map((i) => i.line_total)).toEqual([27000, 18000]);
    // GP = sum(qty*price - qty*cost) - discount = (30000-12000)+(20000-7000)-5000
    expect(sale.total - sale.cost_total).toBe(26000);
    const fixed = await checkout(c.owner, { idempotencyKey: key(), items: [{ productId: A, quantity: 1 }], discount: { type: 'amount', value: 2500 }, payments: [{ method: 'cash', amount: 27500 }] });
    expect(fixed.sale.total).toBe(27500);
  });

  it('rejects invalid discounts', async () => {
    const base = { items: [{ productId: A, quantity: 1 }], payments: [] as unknown[] };
    await expect(checkout(c.owner, { ...base, idempotencyKey: key(), discount: { type: 'amount', value: 30001 } })).rejects.toMatchObject({ key: 'err.discountTooLarge' });
    await expect(checkout(c.owner, { ...base, idempotencyKey: key(), discount: { type: 'percent', value: 10001 } })).rejects.toMatchObject({ key: 'err.discountTooLarge' });
    await expect(checkout(c.owner, { ...base, idempotencyKey: key(), discount: { type: 'amount', value: -5 } })).rejects.toMatchObject({ code: 'VALIDATION' });
    const noDisc = { ...c.employee, canDiscount: false };
    await expect(checkout(noDisc, { ...base, idempotencyKey: key(), discount: { type: 'amount', value: 100 }, payments: [{ method: 'cash', amount: 29900 }] }))
      .rejects.toMatchObject({ code: 'FORBIDDEN' });
  });

  it('price overrides: owner allowed, employee denied by default, allowed with permission', async () => {
    const owner = await checkout(c.owner, { idempotencyKey: key(), items: [{ productId: A, quantity: 1, unitPrice: 28000 }], payments: [{ method: 'cash', amount: 28000 }] });
    expect(owner.sale.items[0]).toMatchObject({ default_price: 30000, unit_price: 28000 });
    await expect(checkout(c.employee, { idempotencyKey: key(), items: [{ productId: A, quantity: 1, unitPrice: 1000 }], payments: [{ method: 'cash', amount: 1000 }] }))
      .rejects.toMatchObject({ key: 'err.priceChangeForbidden' });
    const allowed = { ...c.employee, canEditPrice: true };
    const ok = await checkout(allowed, { idempotencyKey: key(), items: [{ productId: A, quantity: 1, unitPrice: 29000 }], payments: [{ method: 'cash', amount: 29000 }] });
    expect(ok.sale.total).toBe(29000);
  });

  it('(7) credit sale requires a customer and records the debt', async () => {
    await expect(checkout(c.employee, { idempotencyKey: key(), items: [{ productId: A, quantity: 1 }], payments: [{ method: 'cash', amount: 10000 }], credit: true }))
      .rejects.toMatchObject({ key: 'err.creditNeedsCustomer' });
    await expect(checkout(c.employee, { idempotencyKey: key(), items: [{ productId: A, quantity: 1 }], payments: [{ method: 'cash', amount: 10000 }] }))
      .rejects.toMatchObject({ key: 'err.underpaid' });
    const cust = await createCustomer(c.employee, { name: 'Asha', phone: '0712 345 678' });
    const { sale } = await checkout(c.employee, {
      idempotencyKey: key(), customerId: cust.id, items: [{ productId: A, quantity: 1 }], payments: [{ method: 'cash', amount: 10000 }], credit: true,
    });
    expect(sale).toMatchObject({ is_credit: true, paid_total: 10000, balance: 20000, customer_name: 'Asha' });
    const d = await getCustomer(c.owner, cust.id);
    expect(d.customer.balance).toBe(20000);
    // A "credit" sale paid in full is recorded as fully paid, not as credit.
    const full = await checkout(c.employee, { idempotencyKey: key(), customerId: cust.id, items: [{ productId: B, quantity: 1 }], payments: [{ method: 'mpesa', amount: 20000 }], credit: true });
    expect(full.sale).toMatchObject({ is_credit: false, balance: 0 });
  });

  it('(11) prevents duplicate checkout (retries and concurrent double-clicks)', async () => {
    const k = key();
    const input = { idempotencyKey: k, items: [{ productId: A, quantity: 1 }], payments: [{ method: 'cash', amount: 30000 }] };
    const results = await Promise.all([checkout(c.employee, input), checkout(c.employee, input), checkout(c.employee, input)]);
    expect(new Set(results.map((r) => r.sale.id)).size).toBe(1);
    expect(results.filter((r) => !r.duplicate)).toHaveLength(1);
    const again = await checkout(c.employee, input);
    expect(again.duplicate).toBe(true);
    expect((await counts()).s).toBe(1);
    expect((await getProduct(c.owner, A)).product.stock_qty).toBe(9);
  });

  it('(12) rejects negative / zero / fractional quantities and amounts', async () => {
    for (const items of [[{ productId: A, quantity: 0 }], [{ productId: A, quantity: -1 }], [{ productId: A, quantity: 1.5 }], []]) {
      await expect(checkout(c.owner, { idempotencyKey: key(), items, payments: [] })).rejects.toMatchObject({ code: 'VALIDATION' });
    }
    await expect(checkout(c.owner, { idempotencyKey: key(), items: [{ productId: A, quantity: 1 }], payments: [{ method: 'cash', amount: -30000 }] }))
      .rejects.toMatchObject({ code: 'VALIDATION' });
    await expect(checkout(c.owner, { idempotencyKey: key(), items: [{ productId: A, quantity: 1, unitPrice: -1 }], payments: [] }))
      .rejects.toMatchObject({ code: 'VALIDATION' });
    await expect(checkout(c.owner, { idempotencyKey: key(), items: [{ productId: A, quantity: 1 }], payments: [{ method: 'cash', amount: 40000 }] }))
      .rejects.toMatchObject({ key: 'err.overpaid' });
    await expect(checkout(c.owner, { idempotencyKey: key(), items: [{ productId: A, quantity: 1 }], payments: [{ method: 'credit', amount: 30000 }] }))
      .rejects.toMatchObject({ code: 'VALIDATION' });
    await expect(checkout(c.owner, { idempotencyKey: key(), items: [{ productId: A, quantity: 1 }], payments: [{ method: 'cash', amount: 30000 }], cashTendered: 100 }))
      .rejects.toMatchObject({ key: 'err.tenderedTooLow' });
    expect((await counts()).s).toBe(0);
  });

  it('(13) prevents overselling', async () => {
    await expect(checkout(c.employee, { idempotencyKey: key(), items: [{ productId: B, quantity: 6 }], payments: [{ method: 'cash', amount: 120000 }] }))
      .rejects.toMatchObject({ key: 'err.insufficientStockFor', params: { name: 'Beta', stock: 5 } });
    await checkout(c.employee, { idempotencyKey: key(), items: [{ productId: B, quantity: 5 }], payments: [{ method: 'cash', amount: 100000 }] });
    await expect(checkout(c.employee, { idempotencyKey: key(), items: [{ productId: B, quantity: 1 }], payments: [{ method: 'cash', amount: 20000 }] }))
      .rejects.toMatchObject({ code: 'CONFLICT' });
    expect((await getProduct(c.owner, B)).product).toMatchObject({ stock_qty: 0, stock_value: 0 });
  });

  it('(25) a failure mid-transaction leaves no partial financial updates', async () => {
    const before = await counts();
    // Line 1 is valid; line 2 oversells -> the whole sale must roll back.
    await expect(checkout(c.employee, {
      idempotencyKey: key(), items: [{ productId: A, quantity: 1 }, { productId: B, quantity: 99 }], payments: [{ method: 'cash', amount: 30000 }],
    })).rejects.toBeTruthy();
    // Simulate a database-level failure after stock was deducted: break the payments table check.
    await c.db.query(`ALTER TABLE payments ADD CONSTRAINT test_fail CHECK (method <> 'bank') NOT VALID`);
    await expect(checkout(c.employee, { idempotencyKey: key(), items: [{ productId: A, quantity: 2 }], payments: [{ method: 'bank', amount: 60000 }] })).rejects.toBeTruthy();
    expect(await counts()).toEqual(before);
    expect((await getProduct(c.owner, A)).product).toMatchObject({ stock_qty: 10, stock_value: 120000 });
    const seqAfter = await checkout(c.employee, { idempotencyKey: key(), items: [{ productId: A, quantity: 1 }], payments: [{ method: 'cash', amount: 30000 }] });
    expect(seqAfter.sale.status).toBe('completed');
  });
});

describe('void / reversal', () => {
  it('(10) voids a sale: restores stock exactly once, refunds, clears debt, keeps history', async () => {
    const cust = await createCustomer(c.owner, { name: 'Neema', phone: '0755000111' });
    const { sale } = await checkout(c.owner, {
      idempotencyKey: key(), customerId: cust.id, items: [{ productId: A, quantity: 3 }, { productId: B, quantity: 1 }],
      payments: [{ method: 'mpesa', amount: 50000 }], credit: true,
    });
    expect((await getCustomer(c.owner, cust.id)).customer.balance).toBe(60000);
    await expect(voidSale(c.employee, sale.id, 'mistake')).rejects.toMatchObject({ code: 'FORBIDDEN' });
    await expect(voidSale(c.mama, sale.id, 'mistake')).rejects.toMatchObject({ code: 'FORBIDDEN' });
    await expect(voidSale(c.owner, sale.id, '')).rejects.toMatchObject({ code: 'VALIDATION' });
    const v = await voidSale(c.owner, sale.id, 'Customer returned goods');
    expect(v).toMatchObject({ status: 'voided', void_reason: 'Customer returned goods', balance: 0, paid_total: 0 });
    expect(v.payments.map((p) => [p.kind, p.method, p.amount])).toEqual([['sale', 'mpesa', 50000], ['refund', 'mpesa', -50000]]);
    await expect(voidSale(c.owner, sale.id, 'again please')).rejects.toMatchObject({ code: 'CONFLICT' });
    expect((await getProduct(c.owner, A)).product).toMatchObject({ stock_qty: 10, stock_value: 120000 });
    expect((await getProduct(c.owner, B)).product).toMatchObject({ stock_qty: 5, stock_value: 35000 });
    expect((await getCustomer(c.owner, cust.id)).customer.balance).toBe(0);
    expect(await inventoryIntegrity()).toEqual([]);
    // Original preserved
    expect((await getSale(c.owner, sale.id)).items).toHaveLength(2);
    await expect(c.db.query(`DELETE FROM sales WHERE id=$1`, [sale.id])).rejects.toThrow(/append-only/);
    await expect(c.db.query(`UPDATE sales SET total = 1 WHERE id=$1`, [sale.id])).rejects.toThrow();
  });

  it('employees only see their own sales, without cost data', async () => {
    const own = await checkout(c.employee, { idempotencyKey: key(), items: [{ productId: A, quantity: 1 }], payments: [{ method: 'cash', amount: 30000 }] });
    const other = await checkout(c.owner, { idempotencyKey: key(), items: [{ productId: A, quantity: 1 }], payments: [{ method: 'cash', amount: 30000 }] });
    const mine = await getSale(c.employee, own.sale.id);
    expect(mine.cost_total).toBe(0);
    await expect(getSale(c.employee, other.sale.id)).rejects.toMatchObject({ code: 'FORBIDDEN' });
    const list = await listSales(c.employee, {});
    expect(list.map((s) => s.id)).toEqual([own.sale.id]);
    expect((await listSales(c.mama, {})).length).toBe(2);
  });
});
