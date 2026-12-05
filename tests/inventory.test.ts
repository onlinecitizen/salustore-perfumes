import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { setup, teardown, type Ctx } from './helpers';
import { createProduct, updateProduct, receiveStock, adjustStock, reverseReceipt, getProduct, listProducts, inventoryIntegrity, setProductStatus } from '@/lib/services/products';

let c: Ctx;
beforeEach(async () => { c = await setup(); });
afterEach(async () => { await teardown(c); });

describe('products & inventory', () => {
  it('(1) creates and edits a product with audit history', async () => {
    const p = await createProduct(c.owner, { name: 'Oud Royal', category: 'oud', volume_ml: 50, price: 85000, low_stock_threshold: 3 });
    expect(p.sku).toMatch(/^P\d+$/);
    expect(p.stock_qty).toBe(0);
    const u = await updateProduct(c.owner, p.id, { name: 'Oud Royal Gold', category: 'oud', volume_ml: 100, price: 90000, low_stock_threshold: 2 });
    expect(u).toMatchObject({ name: 'Oud Royal Gold', volume_ml: 100, price: 90000, low_stock_threshold: 2 });
    const ev = await c.db.query<{ action: string }>(`SELECT action FROM audit_events WHERE entity_id=$1 ORDER BY id`, [p.id]);
    expect(ev.map((e) => e.action)).toEqual(['product.created', 'product.updated']);
    const found = await listProducts(c.owner, { q: 'gold' });
    expect(found).toHaveLength(1);
  });

  it('rejects invalid product data', async () => {
    await expect(createProduct(c.owner, { name: '', category: 'oud', price: 1 })).rejects.toMatchObject({ code: 'VALIDATION' });
    await expect(createProduct(c.owner, { name: 'X', category: 'shoes', price: 1 })).rejects.toMatchObject({ code: 'VALIDATION' });
    await expect(createProduct(c.owner, { name: 'X', category: 'men', price: -1 })).rejects.toMatchObject({ code: 'VALIDATION' });
    await expect(createProduct(c.owner, { name: 'X', category: 'men', price: 10.5 })).rejects.toMatchObject({ code: 'VALIDATION' });
  });

  it('(2)(3) receives stock at different costs and computes weighted average', async () => {
    const p = await createProduct(c.owner, { name: 'Musk', category: 'unisex', price: 30000, opening_qty: 10, opening_unit_cost: 10000 });
    expect(p.stock_value).toBe(100000);
    const r = await receiveStock(c.owner, { productId: p.id, quantity: 5, unitCost: 16000, supplierRef: 'INV-77' });
    // (10*10000 + 5*16000) / 15 = 12000
    expect(r).toMatchObject({ stock_qty: 15, stock_value: 180000, avg_cost: 12000 });
    await receiveStock(c.owner, { productId: p.id, quantity: 3, unitCost: 13001 });
    const d = await getProduct(c.owner, p.id);
    expect(d.product.stock_qty).toBe(18);
    expect(d.product.stock_value).toBe(219003);
    expect(d.product.avg_cost).toBe(12167); // 219003/18 = 12166.83
    expect(d.receipts).toHaveLength(2);
    expect(d.movements.map((m) => (m as { kind: string }).kind)).toEqual(['receipt', 'receipt', 'opening']);
    expect(await inventoryIntegrity()).toEqual([]);
  });

  it('adjusts stock with reasons and never goes negative', async () => {
    const p = await createProduct(c.owner, { name: 'Body Oil', category: 'body_oil', price: 8000, opening_qty: 4, opening_unit_cost: 3000 });
    await adjustStock(c.owner, { productId: p.id, qtyChange: -1, reason: 'damaged', note: 'broken bottle' });
    await expect(adjustStock(c.owner, { productId: p.id, qtyChange: -4, reason: 'lost' })).rejects.toMatchObject({ code: 'CONFLICT' });
    await adjustStock(c.owner, { productId: p.id, qtyChange: 2, reason: 'found' });
    const d = await getProduct(c.owner, p.id);
    expect(d.product).toMatchObject({ stock_qty: 5, stock_value: 15000 });
    expect(await inventoryIntegrity()).toEqual([]);
  });

  it('reverses a receipt exactly once; ledger is append-only', async () => {
    const p = await createProduct(c.owner, { name: 'Amber', category: 'women', price: 50000 });
    const r = await receiveStock(c.owner, { productId: p.id, quantity: 6, unitCost: 20000 });
    await reverseReceipt(c.owner, r.receiptId, 'typed wrong quantity');
    await expect(reverseReceipt(c.owner, r.receiptId, 'again')).rejects.toMatchObject({ code: 'CONFLICT' });
    const d = await getProduct(c.owner, p.id);
    expect(d.product).toMatchObject({ stock_qty: 0, stock_value: 0 });
    await expect(c.db.query(`DELETE FROM stock_movements`)).rejects.toThrow(/append-only/);
    await expect(c.db.query(`UPDATE stock_movements SET qty_change = 1`)).rejects.toThrow(/append-only/);
  });

  it('archives products instead of deleting them', async () => {
    const p = await createProduct(c.owner, { name: 'Old', category: 'men', price: 1000 });
    await setProductStatus(c.owner, p.id, 'archived');
    expect(await listProducts(c.owner, {})).toHaveLength(0);
    expect(await listProducts(c.owner, { status: 'archived' })).toHaveLength(1);
  });
});
