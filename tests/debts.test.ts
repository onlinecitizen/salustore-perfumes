import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { setup, teardown, key, type Ctx } from './helpers';
import { createProduct } from '@/lib/services/products';
import { checkout, voidSale, getSale } from '@/lib/services/sales';
import { createCustomer, getCustomer, recordRepayment, reverseRepayment, listCustomers, lookupCustomers, updateCustomer } from '@/lib/services/customers';

let c: Ctx;
let P: string, cust: string;
const creditSale = async (paid: number, qty = 1) =>
  (await checkout(c.owner, {
    idempotencyKey: key(), customerId: cust, items: [{ productId: P, quantity: qty }],
    payments: paid ? [{ method: 'cash', amount: paid }] : [], credit: true,
  })).sale;

beforeEach(async () => {
  c = await setup();
  P = (await createProduct(c.owner, { name: 'Attar', category: 'oud', price: 40000, opening_qty: 20, opening_unit_cost: 15000 })).id;
  cust = (await createCustomer(c.owner, { name: 'Bi Mwanaisha', phone: '+255 713 000 222', notes: 'Pays on Fridays' })).id;
});
afterEach(async () => { await teardown(c); });

describe('customers & debts', () => {
  it('searches customers by name or phone (any phone format)', async () => {
    expect(await lookupCustomers(c.employee, 'mwana')).toHaveLength(1);
    expect(await lookupCustomers(c.employee, '0713000222')).toHaveLength(1);
    expect(await lookupCustomers(c.employee, 'nobody')).toHaveLength(0);
    await expect(createCustomer(c.owner, { name: 'Dup', phone: '0713-000-222' })).rejects.toMatchObject({ key: 'err.phoneExists' });
    await expect(listCustomers(c.employee, {})).rejects.toMatchObject({ code: 'FORBIDDEN' });
    await expect(updateCustomer(c.mama, cust, { name: 'X' })).rejects.toMatchObject({ code: 'FORBIDDEN' });
  });

  it('(8) partial repayment reduces the debt; payment history recorded', async () => {
    const s = await creditSale(10000); // owes 30000
    const r = await recordRepayment(c.owner, { customerId: cust, amount: 12000, method: 'mpesa', reference: 'MP123', note: 'first' });
    expect(r.remaining).toBe(18000);
    const d = await getCustomer(c.owner, cust);
    expect(d.customer.balance).toBe(18000);
    expect(d.customer.total_purchases).toBe(40000);
    expect(d.repayments[0]).toMatchObject({ amount: 12000, method: 'mpesa', reference: 'MP123', recorded_by_name: 'OWNER', receipts: s.receipt_no });
    expect((await getSale(c.owner, s.id)).balance).toBe(18000);
  });

  it('(9) complete repayment across multiple sales (oldest first) and specific sale', async () => {
    const s1 = await creditSale(0); // 40000
    const s2 = await creditSale(5000); // 35000
    await expect(recordRepayment(c.owner, { customerId: cust, amount: 75001, method: 'cash' })).rejects.toMatchObject({ key: 'err.repaymentExceedsDebt' });
    await expect(recordRepayment(c.owner, { customerId: cust, amount: 35001, method: 'cash', saleId: s2.id })).rejects.toMatchObject({ key: 'err.repaymentExceedsDebt' });
    await recordRepayment(c.owner, { customerId: cust, amount: 5000, method: 'cash', saleId: s2.id });
    const r = await recordRepayment(c.owner, { customerId: cust, amount: 70000, method: 'bank' });
    expect(r.allocations.map((a) => a.amount)).toEqual([40000, 30000]);
    expect(r.remaining).toBe(0);
    expect((await getCustomer(c.owner, cust)).customer.balance).toBe(0);
    expect((await getSale(c.owner, s1.id)).balance).toBe(0);
    await expect(recordRepayment(c.owner, { customerId: cust, amount: 1, method: 'cash' })).rejects.toMatchObject({ key: 'err.repaymentExceedsDebt' });
    expect(await listCustomers(c.owner, { withDebtOnly: true })).toHaveLength(0);
  });

  it('rejects zero/negative repayments and unauthorized collectors', async () => {
    await creditSale(0);
    await expect(recordRepayment(c.owner, { customerId: cust, amount: 0, method: 'cash' })).rejects.toMatchObject({ code: 'VALIDATION' });
    await expect(recordRepayment(c.owner, { customerId: cust, amount: -10, method: 'cash' })).rejects.toMatchObject({ code: 'VALIDATION' });
    await expect(recordRepayment(c.mama, { customerId: cust, amount: 10, method: 'cash' })).rejects.toMatchObject({ code: 'FORBIDDEN' });
    await expect(recordRepayment(c.employee, { customerId: cust, amount: 10, method: 'cash' })).rejects.toMatchObject({ code: 'FORBIDDEN' });
  });

  it('reverses a repayment (restores debt) and refunds repayments when a sale is voided', async () => {
    const s = await creditSale(0);
    const r = await recordRepayment(c.owner, { customerId: cust, amount: 15000, method: 'cash' });
    await reverseRepayment(c.owner, r.id, 'wrong customer');
    expect((await getCustomer(c.owner, cust)).customer.balance).toBe(40000);
    await expect(reverseRepayment(c.owner, r.id, 'again')).rejects.toMatchObject({ code: 'CONFLICT' });
    const r2 = await recordRepayment(c.owner, { customerId: cust, amount: 10000, method: 'airtel' });
    const v = await voidSale(c.owner, s.id, 'returned');
    expect(v.paid_total).toBe(0);
    expect(v.payments.filter((p) => p.kind === 'refund')).toMatchObject([{ method: 'airtel', amount: -10000 }]);
    await expect(reverseRepayment(c.owner, r2.id, 'after void')).rejects.toMatchObject({ key: 'err.repaymentOnVoidedSale' });
    expect((await getCustomer(c.owner, cust)).customer.balance).toBe(0);
  });
});
