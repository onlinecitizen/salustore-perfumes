import { z } from 'zod';
import { getDb, type Queryable } from '../db';
import { requirePerm, requireActor, can, canDiscount, canEditPrice, type Actor } from '../rbac';
import { parse, money, qty, uuid, optText, paymentMethod, type PaymentMethod } from '../validation';
import { audit } from '../audit';
import { AppError, conflict, forbidden, invalid, isUniqueViolation, notFound } from '../errors';
import { allocateProportionally, percentOf, weightedAverageCost } from '../money';
import { applyMovement, lockProduct } from './products';
import { getStore } from './store';

export const checkoutSchema = z.object({
  idempotencyKey: z.string().min(8).max(100),
  customerId: uuid.nullish(),
  items: z
    .array(z.object({ productId: uuid, quantity: qty, unitPrice: money.optional() }))
    .min(1)
    .max(100),
  discount: z
    .object({
      type: z.enum(['none', 'amount', 'percent']),
      value: z.number().int().min(0).max(10_000_000_000), // TZS or basis points
    })
    .default({ type: 'none', value: 0 }),
  payments: z.array(z.object({ method: paymentMethod, amount: z.number().int().min(1).max(10_000_000_000) })).max(6).default([]),
  credit: z.boolean().default(false),
  cashTendered: money.nullish(),
  note: optText(300),
});
export type CheckoutInput = z.input<typeof checkoutSchema>;

export interface SaleDetail {
  id: string;
  receipt_no: string;
  customer_id: string | null;
  customer_name: string | null;
  customer_phone: string | null;
  cashier_id: string;
  cashier_name: string;
  subtotal: number;
  discount_type: 'none' | 'amount' | 'percent';
  discount_value: number;
  discount: number;
  total: number;
  cost_total: number;
  paid_at_sale: number;
  cash_tendered: number | null;
  change_given: number;
  is_credit: boolean;
  note: string | null;
  status: 'completed' | 'voided';
  created_at: string;
  voided_at: string | null;
  voided_by_name: string | null;
  void_reason: string | null;
  paid_total: number;
  balance: number;
  items: {
    line_no: number; product_id: string; product_name: string; volume_ml: number | null; quantity: number;
    default_price: number; unit_price: number; line_subtotal: number; discount_alloc: number; line_total: number; cost_total: number;
  }[];
  payments: { id: number; kind: string; method: PaymentMethod; amount: number; created_at: string; created_by_name: string | null }[];
}

/**
 * Complete a sale atomically: validates everything server-side, deducts stock
 * at weighted-average cost, records payments and any receivable, and is
 * idempotent on `idempotencyKey`.
 */
export async function checkout(actor: Actor | null, input: unknown): Promise<{ sale: SaleDetail; duplicate: boolean }> {
  const a = requirePerm(actor, 'pos.use');
  const v = parse(checkoutSchema, input);
  const db = await getDb();

  const existing = await findByIdempotencyKey(db, v.idempotencyKey);
  if (existing) return { sale: await loadSale(db, existing), duplicate: true };

  const ids = v.items.map((i) => i.productId);
  if (new Set(ids).size !== ids.length) throw invalid('err.duplicateLine', 'Each product may appear only once in the cart');

  try {
    const saleId = await db.tx(async (q) => {
      // Lock products in a stable order to avoid deadlocks between cashiers.
      const locked = new Map<string, Awaited<ReturnType<typeof lockProduct>>>();
      for (const id of [...ids].sort()) locked.set(id, await lockProduct(q, id));

      if (v.customerId) {
        const c = await q.one<{ archived: boolean }>(`SELECT archived FROM customers WHERE id = $1`, [v.customerId]);
        if (!c) throw notFound('Customer');
        if (c.archived) throw invalid('err.customerArchived', 'Customer is archived');
      }

      // ---- lines
      const lines = v.items.map((it, idx) => {
        const p = locked.get(it.productId)!;
        if (p.status !== 'active') throw invalid('err.productArchived', `${p.name} is not available for sale`, { name: p.name });
        if (it.quantity > p.stock_qty) {
          throw conflict('err.insufficientStockFor', `Only ${p.stock_qty} of ${p.name} in stock`, { name: p.name, stock: p.stock_qty });
        }
        const unitPrice = it.unitPrice ?? p.price;
        if (unitPrice !== p.price && !canEditPrice(a)) throw new AppError('FORBIDDEN', 'err.priceChangeForbidden', 'You may not change prices');
        const lineSubtotal = unitPrice * it.quantity;
        if (!Number.isSafeInteger(lineSubtotal)) throw invalid('err.amountTooLarge', 'Amount too large');
        return { lineNo: idx + 1, p, quantity: it.quantity, defaultPrice: p.price, unitPrice, lineSubtotal };
      });
      const subtotal = lines.reduce((s, l) => s + l.lineSubtotal, 0);

      // ---- discount
      let discount = 0;
      const d = v.discount;
      if (d.type === 'amount') discount = d.value;
      if (d.type === 'percent') {
        if (d.value > 10000) throw invalid('err.discountTooLarge', 'Discount cannot exceed 100%');
        discount = percentOf(subtotal, d.value);
      }
      if (discount > subtotal) throw invalid('err.discountTooLarge', 'Discount cannot exceed the subtotal');
      if (discount > 0 && !canDiscount(a)) throw new AppError('FORBIDDEN', 'err.discountForbidden', 'You may not give discounts');
      const total = subtotal - discount;
      const allocs = allocateProportionally(discount, lines.map((l) => l.lineSubtotal));

      // ---- payments
      const paid = v.payments.reduce((s, p) => s + p.amount, 0);
      if (paid > total) throw invalid('err.overpaid', 'Payments exceed the total');
      const isCredit = paid < total;
      if (isCredit && !v.credit) throw invalid('err.underpaid', 'Payments do not cover the total');
      if (isCredit && !v.customerId) throw invalid('err.creditNeedsCustomer', 'A customer is required for credit sales');
      const cashPaid = v.payments.filter((p) => p.method === 'cash').reduce((s, p) => s + p.amount, 0);
      let change = 0;
      if (v.cashTendered != null) {
        if (cashPaid === 0) throw invalid('err.tenderedWithoutCash', 'Cash tendered requires a cash payment');
        if (v.cashTendered < cashPaid) throw invalid('err.tenderedTooLow', 'Cash tendered is less than the cash amount');
        change = v.cashTendered - cashPaid;
      }

      // ---- persist
      const seq = await q.one<{ n: number }>(`SELECT nextval('receipt_seq')::bigint AS n`);
      const receiptNo = `SP-${String(seq!.n).padStart(6, '0')}`;
      // Cost of goods: computed before the movements are applied.
      const costs = lines.map((l) => weightedAverageCost(l.p.stock_qty, l.p.stock_value, l.quantity));
      const costTotal = costs.reduce((s, c) => s + c, 0);

      const sale = (await q.one<{ id: string }>(
        `INSERT INTO sales (receipt_no, idempotency_key, customer_id, cashier_id, subtotal, discount_type, discount_value, discount, total,
                            cost_total, paid_at_sale, cash_tendered, change_given, is_credit, note)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15) RETURNING id`,
        [receiptNo, v.idempotencyKey, v.customerId ?? null, a.id, subtotal, d.type, d.type === 'none' ? 0 : d.value, discount, total,
          costTotal, paid, v.cashTendered ?? null, change, isCredit, v.note],
      ))!;

      for (let i = 0; i < lines.length; i++) {
        const l = lines[i];
        await q.query(
          `INSERT INTO sale_items (sale_id, line_no, product_id, product_name, volume_ml, quantity, default_price, unit_price,
                                   line_subtotal, discount_alloc, line_total, cost_total)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)`,
          [sale.id, l.lineNo, l.p.id, l.p.name, l.p.volume_ml, l.quantity, l.defaultPrice, l.unitPrice, l.lineSubtotal, allocs[i],
            l.lineSubtotal - allocs[i], costs[i]],
        );
        await applyMovement(q, a, l.p, { kind: 'sale', qtyChange: -l.quantity, valueChange: -costs[i], saleId: sale.id, reason: receiptNo });
      }
      for (const p of v.payments) {
        await q.query(`INSERT INTO payments (sale_id, kind, method, amount, created_by) VALUES ($1,'sale',$2,$3,$4)`, [sale.id, p.method, p.amount, a.id]);
      }
      await audit(q, a, 'sale.created', 'sale', sale.id, `Sale ${receiptNo}: ${total} TZS${isCredit ? ` (credit ${total - paid})` : ''}`, {
        receiptNo, total, paid, discount,
      });
      return sale.id;
    });
    return { sale: await loadSale(db, saleId), duplicate: false };
  } catch (e) {
    // A concurrent request with the same key won the race: return its sale.
    if (isUniqueViolation(e, 'sales_idempotency_key_key')) {
      const id = await findByIdempotencyKey(db, v.idempotencyKey);
      if (id) return { sale: await loadSale(db, id), duplicate: true };
    }
    throw e;
  }
}

async function findByIdempotencyKey(q: Queryable, key: string): Promise<string | null> {
  return (await q.one<{ id: string }>(`SELECT id FROM sales WHERE idempotency_key = $1`, [key]))?.id ?? null;
}

export async function loadSale(q: Queryable, id: string): Promise<SaleDetail> {
  const s = await q.one<Omit<SaleDetail, 'items' | 'payments'>>(
    `SELECT s.id, s.receipt_no, s.customer_id, c.name customer_name, c.phone customer_phone, s.cashier_id, u.full_name cashier_name,
            s.subtotal, s.discount_type, s.discount_value, s.discount, s.total, s.cost_total, s.paid_at_sale, s.cash_tendered,
            s.change_given, s.is_credit, s.note, s.status, s.created_at, s.voided_at, vu.full_name voided_by_name, s.void_reason,
            COALESCE(p.paid, 0)::bigint paid_total,
            CASE WHEN s.status = 'completed' THEN s.total - COALESCE(p.paid, 0) ELSE 0 END::bigint balance
       FROM sales s JOIN users u ON u.id = s.cashier_id
       LEFT JOIN users vu ON vu.id = s.voided_by
       LEFT JOIN customers c ON c.id = s.customer_id
       LEFT JOIN (SELECT sale_id, SUM(amount) paid FROM payments GROUP BY sale_id) p ON p.sale_id = s.id
      WHERE s.id = $1`,
    [id],
  );
  if (!s) throw notFound('Sale');
  const items = await q.query<SaleDetail['items'][number]>(
    `SELECT line_no, product_id, product_name, volume_ml, quantity, default_price, unit_price, line_subtotal, discount_alloc, line_total, cost_total
       FROM sale_items WHERE sale_id = $1 ORDER BY line_no`,
    [id],
  );
  const payments = await q.query<SaleDetail['payments'][number]>(
    `SELECT p.id, p.kind, p.method, p.amount, p.created_at, u.full_name created_by_name
       FROM payments p LEFT JOIN users u ON u.id = p.created_by WHERE sale_id = $1 ORDER BY p.id`,
    [id],
  );
  return { ...s, items, payments };
}

/** Owners/Mama see any sale; employees only the sales they rang up. Cost data is stripped for employees. */
export async function getSale(actor: Actor | null, id: string): Promise<SaleDetail> {
  const a = requireActor(actor);
  parse(uuid, id);
  const db = await getDb();
  const sale = await loadSale(db, id);
  if (can(a, 'sales.view_all')) return sale;
  if (can(a, 'pos.use') && sale.cashier_id === a.id) {
    return { ...sale, cost_total: 0, items: sale.items.map((i) => ({ ...i, cost_total: 0 })) };
  }
  throw forbidden();
}

const listSchema = z.object({
  from: z.string().datetime().nullish(),
  to: z.string().datetime().nullish(),
  q: z.string().trim().max(100).optional(),
  status: z.enum(['all', 'completed', 'voided']).default('all'),
  cashierId: uuid.optional(),
  customerId: uuid.optional(),
  creditOnly: z.boolean().optional(),
  limit: z.number().int().min(1).max(50000).default(200),
});

export interface SaleListRow {
  id: string; receipt_no: string; created_at: string; customer_name: string | null; customer_phone: string | null; cashier_name: string;
  items_count: number; subtotal: number; discount: number; total: number; cost_total: number; paid_total: number; balance: number;
  status: string; is_credit: boolean; voided_at: string | null; void_reason: string | null; methods: string | null;
}

export async function listSales(actor: Actor | null, input: unknown = {}): Promise<SaleListRow[]> {
  const a = requireActor(actor);
  const f = parse(listSchema, input);
  let cashierId = f.cashierId ?? null;
  if (!can(a, 'sales.view_all')) {
    if (!can(a, 'pos.use')) throw forbidden();
    cashierId = a.id; // employees: own sales only
  }
  const db = await getDb();
  const rows = await db.query<SaleListRow>(
    `SELECT s.id, s.receipt_no, s.created_at, c.name customer_name, c.phone customer_phone, u.full_name cashier_name,
            (SELECT COALESCE(SUM(quantity),0) FROM sale_items si WHERE si.sale_id = s.id)::bigint items_count,
            s.subtotal, s.discount, s.total, s.cost_total, COALESCE(p.paid,0)::bigint paid_total,
            CASE WHEN s.status='completed' THEN s.total - COALESCE(p.paid,0) ELSE 0 END::bigint balance,
            s.status, s.is_credit, s.voided_at, s.void_reason,
            (SELECT string_agg(DISTINCT method, ',') FROM payments pm WHERE pm.sale_id = s.id AND pm.kind = 'sale') methods
       FROM sales s JOIN users u ON u.id = s.cashier_id LEFT JOIN customers c ON c.id = s.customer_id
       LEFT JOIN (SELECT sale_id, SUM(amount) paid FROM payments GROUP BY sale_id) p ON p.sale_id = s.id
      WHERE s.created_at >= COALESCE($1::timestamptz, '-infinity') AND s.created_at < COALESCE($2::timestamptz, 'infinity')
        AND ($3::text IS NULL OR lower(s.receipt_no) LIKE $3 OR lower(c.name) LIKE $3 OR c.phone LIKE $3)
        AND ($4 = 'all' OR s.status = $4)
        AND ($5::uuid IS NULL OR s.cashier_id = $5)
        AND ($6::uuid IS NULL OR s.customer_id = $6)
        AND (NOT $7 OR (s.status = 'completed' AND s.total - COALESCE(p.paid,0) > 0))
      ORDER BY s.created_at DESC LIMIT $8`,
    [f.from ?? null, f.to ?? null, f.q ? `%${f.q.toLowerCase()}%` : null, f.status, cashierId, f.customerId ?? null, !!f.creditOnly, f.limit],
  );
  if (!can(a, 'sales.view_all')) return rows.map((r) => ({ ...r, cost_total: 0 }));
  return rows;
}

/**
 * Void a completed sale through a recorded reversal: stock is returned at the
 * exact cost recorded on the sale, collected money is refunded per method,
 * and the receivable disappears. The original sale and its lines are kept.
 */
export async function voidSale(actor: Actor | null, saleId: string, reason: string): Promise<SaleDetail> {
  const a = requirePerm(actor, 'sales.void');
  parse(uuid, saleId);
  const why = parse(z.string().trim().min(3).max(300), reason);
  const db = await getDb();
  await db.tx(async (q) => {
    const s = await q.one<{ id: string; status: string; receipt_no: string; total: number }>(
      `SELECT id, status, receipt_no, total FROM sales WHERE id = $1 FOR UPDATE`, [saleId],
    );
    if (!s) throw notFound('Sale');
    if (s.status === 'voided') throw conflict('err.alreadyVoided', 'Sale already voided');
    const items = await q.query<{ product_id: string; quantity: number; cost_total: number }>(
      `SELECT product_id, quantity, cost_total FROM sale_items WHERE sale_id = $1 ORDER BY product_id`, [saleId],
    );
    for (const it of items) {
      const p = await lockProduct(q, it.product_id);
      await applyMovement(q, a, p, { kind: 'void_return', qtyChange: it.quantity, valueChange: it.cost_total, saleId, reason: `Void ${s.receipt_no}` });
    }
    const net = await q.query<{ method: PaymentMethod; amount: number }>(
      `SELECT method, SUM(amount)::bigint amount FROM payments WHERE sale_id = $1 GROUP BY method HAVING SUM(amount) <> 0 ORDER BY method`, [saleId],
    );
    for (const n of net) {
      if (n.amount < 0) throw new Error('negative net payment');
      await q.query(`INSERT INTO payments (sale_id, kind, method, amount, created_by) VALUES ($1,'refund',$2,$3,$4)`, [saleId, n.method, -n.amount, a.id]);
    }
    await q.query(`UPDATE sales SET status='voided', voided_at=now(), voided_by=$2, void_reason=$3 WHERE id=$1`, [saleId, a.id, why]);
    await audit(q, a, 'sale.voided', 'sale', saleId, `Sale ${s.receipt_no} voided: ${why}`, {
      refunds: net, total: s.total,
    });
  });
  return loadSale(db, saleId);
}

/** Store info for receipts (no sensitive data). */
export async function receiptContext() {
  const s = await getStore();
  return {
    name: s.name, phone: s.phone, email: s.email, address: s.address, logo_asset_id: s.logo_asset_id,
    receipt_footer: s.receipt_footer, receipt_width: s.receipt_width, timezone: s.timezone, currency: s.currency,
  };
}
