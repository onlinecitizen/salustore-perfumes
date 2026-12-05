import { z } from 'zod';
import { getDb, type Queryable } from '../db';
import { requirePerm, type Actor } from '../rbac';
import { parse, money, qty, uuid, optText, dateStr, CATEGORIES } from '../validation';
import { audit } from '../audit';
import { conflict, invalid, notFound } from '../errors';
import { averageUnitCost, weightedAverageCost } from '../money';
import { getStore, saveImage } from './store';
import { localDate } from '../dates';

export interface ProductRow {
  id: string;
  sku: string;
  name: string;
  category: string;
  volume_ml: number | null;
  price: number;
  stock_qty: number;
  stock_value: number;
  last_cost: number;
  avg_cost: number;
  low_stock_threshold: number;
  image_asset_id: string | null;
  status: 'active' | 'archived';
  created_at: string;
  updated_at: string;
}

const PRODUCT_COLS = `id, sku, name, category, volume_ml, price, stock_qty, stock_value, last_cost,
  low_stock_threshold, image_asset_id, status, created_at, updated_at`;

function withAvg<T extends Omit<ProductRow, 'avg_cost'>>(p: T): T & { avg_cost: number } {
  return { ...p, avg_cost: averageUnitCost(p.stock_qty, p.stock_value, p.last_cost) };
}

export type MovementKind = 'opening' | 'receipt' | 'sale' | 'void_return' | 'adjustment' | 'receipt_reversal';

export async function lockProduct(q: Queryable, id: string) {
  const p = await q.one<Omit<ProductRow, 'avg_cost'>>(`SELECT ${PRODUCT_COLS} FROM products WHERE id = $1 FOR UPDATE`, [id]);
  if (!p) throw notFound('Product');
  return p;
}

/**
 * The only way stock changes: updates the product's cached quantity/value and
 * appends a ledger row, in the caller's transaction.
 */
export async function applyMovement(
  q: Queryable,
  actor: Actor,
  product: { id: string; stock_qty: number; stock_value: number },
  m: { kind: MovementKind; qtyChange: number; valueChange: number; saleId?: string; receiptId?: string; reason?: string | null; lastCost?: number },
) {
  const qtyAfter = product.stock_qty + m.qtyChange;
  const valueAfter = product.stock_value + m.valueChange;
  if (qtyAfter < 0) throw conflict('err.insufficientStock', 'Insufficient stock');
  if (valueAfter < 0 || (qtyAfter === 0 && valueAfter !== 0)) throw new Error('inventory value invariant violated');
  await q.query(
    `UPDATE products SET stock_qty = $2, stock_value = $3, last_cost = COALESCE($4, last_cost), updated_at = now() WHERE id = $1`,
    [product.id, qtyAfter, valueAfter, m.lastCost ?? null],
  );
  await q.query(
    `INSERT INTO stock_movements (product_id, kind, qty_change, value_change, qty_after, value_after, sale_id, receipt_id, reason, created_by)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
    [product.id, m.kind, m.qtyChange, m.valueChange, qtyAfter, valueAfter, m.saleId ?? null, m.receiptId ?? null, m.reason ?? null, actor.id],
  );
  product.stock_qty = qtyAfter;
  product.stock_value = valueAfter;
}

// ------------------------------------------------------------------ queries
const listSchema = z.object({
  q: z.string().trim().max(100).optional(),
  category: z.enum(CATEGORIES).optional(),
  status: z.enum(['active', 'archived', 'all']).default('active'),
  lowOnly: z.boolean().optional(),
});

export async function listProducts(actor: Actor | null, input: unknown = {}): Promise<ProductRow[]> {
  requirePerm(actor, 'products.view');
  const f = parse(listSchema, input);
  const db = await getDb();
  const where: string[] = [];
  const params: unknown[] = [];
  if (f.q) {
    params.push(`%${f.q.toLowerCase()}%`);
    where.push(`(lower(name) LIKE $${params.length} OR lower(sku) LIKE $${params.length})`);
  }
  if (f.category) {
    params.push(f.category);
    where.push(`category = $${params.length}`);
  }
  if (f.status !== 'all') {
    params.push(f.status);
    where.push(`status = $${params.length}`);
  }
  if (f.lowOnly) where.push(`stock_qty <= low_stock_threshold`);
  const rows = await db.query<Omit<ProductRow, 'avg_cost'>>(
    `SELECT ${PRODUCT_COLS} FROM products ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY lower(name)`,
    params,
  );
  return rows.map(withAvg);
}

/** Minimal catalogue for the checkout screen: no cost information. */
export async function listPosProducts(actor: Actor | null) {
  requirePerm(actor, 'pos.use');
  const db = await getDb();
  return db.query<{ id: string; sku: string; name: string; category: string; volume_ml: number | null; price: number; stock_qty: number; image_asset_id: string | null }>(
    `SELECT id, sku, name, category, volume_ml, price, stock_qty, image_asset_id FROM products WHERE status = 'active' ORDER BY lower(name)`,
  );
}

export async function getProduct(actor: Actor | null, id: string) {
  requirePerm(actor, 'products.view');
  parse(uuid, id);
  const db = await getDb();
  const p = await db.one<Omit<ProductRow, 'avg_cost'>>(`SELECT ${PRODUCT_COLS} FROM products WHERE id = $1`, [id]);
  if (!p) throw notFound('Product');
  const receipts = await db.query(
    `SELECT r.*, u.full_name AS created_by_name FROM inventory_receipts r LEFT JOIN users u ON u.id = r.created_by
      WHERE product_id = $1 ORDER BY r.created_at DESC LIMIT 100`,
    [id],
  );
  const movements = await db.query(
    `SELECT m.*, u.full_name AS created_by_name, s.receipt_no FROM stock_movements m
       LEFT JOIN users u ON u.id = m.created_by LEFT JOIN sales s ON s.id = m.sale_id
      WHERE m.product_id = $1 ORDER BY m.id DESC LIMIT 200`,
    [id],
  );
  const sold = await db.one<{ qty: number; revenue: number; profit: number }>(
    `SELECT COALESCE(SUM(si.quantity),0)::bigint qty, COALESCE(SUM(si.line_total),0)::bigint revenue,
            COALESCE(SUM(si.line_total - si.cost_total),0)::bigint profit
       FROM sale_items si JOIN sales s ON s.id = si.sale_id WHERE si.product_id = $1 AND s.status = 'completed'`,
    [id],
  );
  return { product: withAvg(p), receipts, movements, sold: sold! };
}

// ------------------------------------------------------------------ mutations
const productSchema = z.object({
  name: z.string().trim().min(1).max(120),
  category: z.enum(CATEGORIES),
  volume_ml: z.number().int().min(1).max(100000).nullish().transform((v) => v ?? null),
  price: money,
  low_stock_threshold: z.number().int().min(0).max(1_000_000).optional(),
});

const createSchema = productSchema.extend({
  opening_qty: z.number().int().min(0).max(1_000_000).default(0),
  opening_unit_cost: money.default(0),
});

export async function createProduct(actor: Actor | null, input: unknown): Promise<ProductRow> {
  const a = requirePerm(actor, 'products.write');
  const v = parse(createSchema, input);
  const db = await getDb();
  return db.tx(async (q) => {
    const store = await getStore(q);
    const seq = await q.one<{ n: number }>(`SELECT nextval('product_sku_seq')::bigint AS n`);
    const sku = `P${seq!.n}`;
    const p = (await q.one<Omit<ProductRow, 'avg_cost'>>(
      `INSERT INTO products (sku, name, category, volume_ml, price, low_stock_threshold, last_cost)
       VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING ${PRODUCT_COLS}`,
      [sku, v.name, v.category, v.volume_ml, v.price, v.low_stock_threshold ?? store.low_stock_default, v.opening_unit_cost],
    ))!;
    if (v.opening_qty > 0) {
      await applyMovement(q, a, p, {
        kind: 'opening', qtyChange: v.opening_qty, valueChange: v.opening_qty * v.opening_unit_cost,
        reason: 'Opening stock', lastCost: v.opening_unit_cost,
      });
    }
    await audit(q, a, 'product.created', 'product', p.id, `Product ${p.name} (${sku}) created`, { product: p, opening_qty: v.opening_qty });
    return withAvg({ ...p });
  });
}

export async function updateProduct(actor: Actor | null, id: string, input: unknown): Promise<ProductRow> {
  const a = requirePerm(actor, 'products.write');
  parse(uuid, id);
  const v = parse(productSchema.required({ low_stock_threshold: true }), input);
  const db = await getDb();
  return db.tx(async (q) => {
    const before = await lockProduct(q, id);
    const p = (await q.one<Omit<ProductRow, 'avg_cost'>>(
      `UPDATE products SET name=$2, category=$3, volume_ml=$4, price=$5, low_stock_threshold=$6, updated_at=now()
        WHERE id=$1 RETURNING ${PRODUCT_COLS}`,
      [id, v.name, v.category, v.volume_ml, v.price, v.low_stock_threshold],
    ))!;
    const pick = (x: typeof before) => ({ name: x.name, category: x.category, volume_ml: x.volume_ml, price: x.price, low_stock_threshold: x.low_stock_threshold });
    await audit(q, a, 'product.updated', 'product', id, `Product ${p.name} updated`, { before: pick(before), after: pick(p) });
    return withAvg(p);
  });
}

export async function setProductStatus(actor: Actor | null, id: string, status: 'active' | 'archived') {
  const a = requirePerm(actor, 'products.write');
  parse(uuid, id);
  parse(z.enum(['active', 'archived']), status);
  const db = await getDb();
  return db.tx(async (q) => {
    const p = await lockProduct(q, id);
    await q.query(`UPDATE products SET status=$2, updated_at=now() WHERE id=$1`, [id, status]);
    await audit(q, a, status === 'archived' ? 'product.archived' : 'product.restored', 'product', id, `Product ${p.name} ${status}`);
  });
}

export async function setProductImage(actor: Actor | null, id: string, buf: Uint8Array | null) {
  const a = requirePerm(actor, 'products.write');
  parse(uuid, id);
  const db = await getDb();
  return db.tx(async (q) => {
    const p = await lockProduct(q, id);
    const assetId = buf ? await saveImage(q, a, buf) : null;
    await q.query(`UPDATE products SET image_asset_id=$2, updated_at=now() WHERE id=$1`, [id, assetId]);
    await audit(q, a, 'product.image', 'product', id, `Image ${assetId ? 'set' : 'removed'} for ${p.name}`);
    return assetId;
  });
}

const receiveSchema = z.object({
  productId: uuid,
  quantity: qty,
  unitCost: money,
  receivedOn: dateStr.optional(),
  supplierRef: optText(120),
  note: optText(300),
});

/** Receive stock: blends the new cost into the weighted-average cost. */
export async function receiveStock(actor: Actor | null, input: unknown) {
  const a = requirePerm(actor, 'inventory.write');
  const v = parse(receiveSchema, input);
  const db = await getDb();
  return db.tx(async (q) => {
    const store = await getStore(q);
    const p = await lockProduct(q, v.productId);
    const total = v.quantity * v.unitCost;
    if (!Number.isSafeInteger(total)) throw invalid('err.amountTooLarge', 'Amount too large');
    const r = (await q.one<{ id: string }>(
      `INSERT INTO inventory_receipts (product_id, quantity, unit_cost, total_cost, received_on, supplier_ref, note, created_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id`,
      [p.id, v.quantity, v.unitCost, total, v.receivedOn ?? localDate(new Date(), store.timezone), v.supplierRef, v.note, a.id],
    ))!;
    await applyMovement(q, a, p, { kind: 'receipt', qtyChange: v.quantity, valueChange: total, receiptId: r.id, reason: v.supplierRef, lastCost: v.unitCost });
    await audit(q, a, 'stock.received', 'inventory_receipt', r.id, `Received ${v.quantity} × ${p.name} @ ${v.unitCost}`, {
      productId: p.id, quantity: v.quantity, unitCost: v.unitCost,
    });
    return { receiptId: r.id, stock_qty: p.stock_qty, stock_value: p.stock_value, avg_cost: averageUnitCost(p.stock_qty, p.stock_value, v.unitCost) };
  });
}

/** Compensating reversal of a mistaken stock receipt. */
export async function reverseReceipt(actor: Actor | null, receiptId: string, reason: string) {
  const a = requirePerm(actor, 'inventory.write');
  parse(uuid, receiptId);
  const why = parse(z.string().trim().min(2).max(300), reason);
  const db = await getDb();
  return db.tx(async (q) => {
    const r = await q.one<{ id: string; product_id: string; quantity: number; total_cost: number; reversed_at: string | null }>(
      `SELECT id, product_id, quantity, total_cost, reversed_at FROM inventory_receipts WHERE id = $1 FOR UPDATE`, [receiptId],
    );
    if (!r) throw notFound('Receipt');
    if (r.reversed_at) throw conflict('err.alreadyReversed', 'Already reversed');
    const p = await lockProduct(q, r.product_id);
    if (p.stock_qty < r.quantity) throw conflict('err.cannotReverseSold', 'Stock from this receipt has already been sold');
    const after = p.stock_qty - r.quantity;
    const valueChange = after === 0 ? -p.stock_value : -Math.min(r.total_cost, p.stock_value);
    await applyMovement(q, a, p, { kind: 'receipt_reversal', qtyChange: -r.quantity, valueChange, receiptId: r.id, reason: why });
    await q.query(`UPDATE inventory_receipts SET reversed_at = now(), reversed_by = $2 WHERE id = $1`, [r.id, a.id]);
    await audit(q, a, 'stock.receipt_reversed', 'inventory_receipt', r.id, `Receipt reversed for ${p.name}: ${why}`);
  });
}

const adjustSchema = z.object({
  productId: uuid,
  qtyChange: z.number().int().min(-1_000_000).max(1_000_000).refine((n) => n !== 0, 'must not be zero'),
  reason: z.enum(['count_correction', 'damaged', 'tester', 'lost', 'found', 'other']),
  note: optText(300),
});

/** Stock count corrections, damage, testers. Valued at current average cost. */
export async function adjustStock(actor: Actor | null, input: unknown) {
  const a = requirePerm(actor, 'inventory.write');
  const v = parse(adjustSchema, input);
  const db = await getDb();
  return db.tx(async (q) => {
    const p = await lockProduct(q, v.productId);
    let valueChange: number;
    if (v.qtyChange < 0) {
      if (p.stock_qty + v.qtyChange < 0) throw conflict('err.insufficientStock', 'Insufficient stock', { name: p.name });
      valueChange = -weightedAverageCost(p.stock_qty, p.stock_value, -v.qtyChange);
    } else {
      valueChange = v.qtyChange * averageUnitCost(p.stock_qty, p.stock_value, p.last_cost);
    }
    const reason = v.note ? `${v.reason}: ${v.note}` : v.reason;
    await applyMovement(q, a, p, { kind: 'adjustment', qtyChange: v.qtyChange, valueChange, reason });
    const ev = await audit(q, a, 'stock.adjusted', 'product', p.id, `Stock adjusted ${v.qtyChange > 0 ? '+' : ''}${v.qtyChange} for ${p.name} (${v.reason})`, {
      productId: p.id, qtyChange: v.qtyChange, valueChange,
    });
    return { stock_qty: p.stock_qty, stock_value: p.stock_value, auditId: ev };
  });
}

// ------------------------------------------------------------------ reporting helpers
export async function inventorySummary(actor: Actor | null) {
  requirePerm(actor, 'products.view');
  const db = await getDb();
  return (await db.one<{ products: number; units: number; cost_value: number; retail_value: number; low_stock: number }>(
    `SELECT COUNT(*)::bigint products, COALESCE(SUM(stock_qty),0)::bigint units, COALESCE(SUM(stock_value),0)::bigint cost_value,
            COALESCE(SUM(stock_qty::bigint * price),0)::bigint retail_value,
            COUNT(*) FILTER (WHERE stock_qty <= low_stock_threshold)::bigint low_stock
       FROM products WHERE status = 'active'`,
  ))!;
}

/** Verifies every product's cached stock equals the sum of its ledger. */
export async function inventoryIntegrity(q?: Queryable) {
  const db = q ?? (await getDb());
  return db.query<{ id: string; name: string; stock_qty: number; ledger_qty: number; stock_value: number; ledger_value: number }>(
    `SELECT p.id, p.name, p.stock_qty, COALESCE(m.q,0)::bigint ledger_qty, p.stock_value, COALESCE(m.v,0)::bigint ledger_value
       FROM products p LEFT JOIN (SELECT product_id, SUM(qty_change) q, SUM(value_change) v FROM stock_movements GROUP BY product_id) m
         ON m.product_id = p.id
      WHERE p.stock_qty <> COALESCE(m.q,0) OR p.stock_value <> COALESCE(m.v,0)`,
  );
}

const movementsSchema = z.object({
  productId: uuid.optional(),
  from: z.string().datetime().nullish(),
  to: z.string().datetime().nullish(),
  limit: z.number().int().min(1).max(5000).default(500),
});

export async function listMovements(actor: Actor | null, input: unknown = {}) {
  requirePerm(actor, 'products.view');
  const f = parse(movementsSchema, input);
  const db = await getDb();
  return db.query<{
    id: number; product_id: string; product_name: string; sku: string; kind: MovementKind; qty_change: number; value_change: number;
    qty_after: number; value_after: number; reason: string | null; receipt_no: string | null; created_by_name: string | null; created_at: string;
  }>(
    `SELECT m.id, m.product_id, p.name product_name, p.sku, m.kind, m.qty_change, m.value_change, m.qty_after, m.value_after, m.reason,
            s.receipt_no, u.full_name created_by_name, m.created_at
       FROM stock_movements m JOIN products p ON p.id = m.product_id
       LEFT JOIN sales s ON s.id = m.sale_id LEFT JOIN users u ON u.id = m.created_by
      WHERE ($1::uuid IS NULL OR m.product_id = $1)
        AND m.created_at >= COALESCE($2::timestamptz, '-infinity') AND m.created_at < COALESCE($3::timestamptz, 'infinity')
      ORDER BY m.id DESC LIMIT $4`,
    [f.productId ?? null, f.from ?? null, f.to ?? null, f.limit],
  );
}
