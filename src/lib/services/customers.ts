import { z } from 'zod';
import { getDb, type Queryable } from '../db';
import { requirePerm, type Actor } from '../rbac';
import { parse, uuid, optText, paymentMethod, positiveMoney, normalizePhone, type PaymentMethod } from '../validation';
import { audit } from '../audit';
import { conflict, forbidden, invalid, isUniqueViolation, notFound } from '../errors';

export interface CustomerRow {
  id: string;
  name: string;
  phone: string | null;
  notes: string | null;
  archived: boolean;
  created_at: string;
  total_purchases: number;
  sales_count: number;
  balance: number;
  last_purchase_at: string | null;
}

/**
 * Balances are always derived from sales and payments — never stored.
 * balance(sale) = total - SUM(payments) for completed sales.
 */
const CUSTOMER_AGG = `
  SELECT c.id, c.name, c.phone, c.notes, c.archived, c.created_at,
         COALESCE(SUM(s.total) FILTER (WHERE s.status='completed'),0)::bigint total_purchases,
         COUNT(s.id) FILTER (WHERE s.status='completed')::bigint sales_count,
         COALESCE(SUM(s.total - COALESCE(p.paid,0)) FILTER (WHERE s.status='completed'),0)::bigint balance,
         MAX(s.created_at) last_purchase_at
    FROM customers c
    LEFT JOIN sales s ON s.customer_id = c.id
    LEFT JOIN (SELECT sale_id, SUM(amount) paid FROM payments GROUP BY sale_id) p ON p.sale_id = s.id`;

const listSchema = z.object({
  q: z.string().trim().max(100).optional(),
  withDebtOnly: z.boolean().optional(),
  includeArchived: z.boolean().optional(),
});

export async function listCustomers(actor: Actor | null, input: unknown = {}): Promise<CustomerRow[]> {
  requirePerm(actor, 'customers.view');
  const f = parse(listSchema, input);
  const db = await getDb();
  const like = f.q ? `%${f.q.toLowerCase()}%` : null;
  const digits = f.q ? normalizePhone(f.q) : null;
  return db.query<CustomerRow>(
    `${CUSTOMER_AGG}
      WHERE ($1::text IS NULL OR lower(c.name) LIKE $1 OR c.phone LIKE $1 OR ($2::text IS NOT NULL AND c.phone_norm LIKE '%' || $2 || '%'))
        AND ($3 OR NOT c.archived)
      GROUP BY c.id
      HAVING (NOT $4 OR COALESCE(SUM(s.total - COALESCE(p.paid,0)) FILTER (WHERE s.status='completed'),0) > 0)
      ORDER BY lower(c.name)`,
    [like, digits, !!f.includeArchived, !!f.withDebtOnly],
  );
}

/** Checkout lookup: name/phone only (no financial data). Available to cashiers. */
export async function lookupCustomers(actor: Actor | null, query: string) {
  requirePerm(actor, 'customers.lookup');
  const term = parse(z.string().trim().max(100), query ?? '');
  const db = await getDb();
  const like = `%${term.toLowerCase()}%`;
  const digits = normalizePhone(term);
  return db.query<{ id: string; name: string; phone: string | null }>(
    `SELECT id, name, phone FROM customers
      WHERE NOT archived AND ($1 = '%%' OR lower(name) LIKE $1 OR phone LIKE $1 OR ($2::text IS NOT NULL AND phone_norm LIKE '%' || $2 || '%'))
      ORDER BY lower(name) LIMIT 20`,
    [like, digits],
  );
}

const customerSchema = z.object({
  name: z.string().trim().min(1).max(100),
  phone: optText(30),
  notes: optText(500),
});

async function insertCustomer(q: Queryable, actor: Actor, v: z.infer<typeof customerSchema>) {
  try {
    const c = (await q.one<{ id: string; name: string; phone: string | null }>(
      `INSERT INTO customers (name, phone, phone_norm, notes, created_by) VALUES ($1,$2,$3,$4,$5) RETURNING id, name, phone`,
      [v.name, v.phone, normalizePhone(v.phone), v.notes, actor.id],
    ))!;
    await audit(q, actor, 'customer.created', 'customer', c.id, `Customer ${c.name} created`);
    return c;
  } catch (e) {
    if (isUniqueViolation(e, 'customers_phone_uq')) throw conflict('err.phoneExists', 'A customer with this phone already exists');
    throw e;
  }
}

/** Owners create customers anywhere; cashiers may register one during checkout. */
export async function createCustomer(actor: Actor | null, input: unknown) {
  const a = requirePerm(actor, 'customers.lookup');
  const v = parse(customerSchema, input);
  if (a.role === 'mama') throw forbidden();
  const db = await getDb();
  // Unique-violation must abort only this statement: run in its own transaction.
  return db.tx((q) => insertCustomer(q, a, v));
}

export async function updateCustomer(actor: Actor | null, id: string, input: unknown) {
  const a = requirePerm(actor, 'customers.write');
  parse(uuid, id);
  const v = parse(customerSchema.extend({ archived: z.boolean().optional() }), input);
  const db = await getDb();
  try {
    return await db.tx(async (q) => {
      const before = await q.one(`SELECT name, phone, notes, archived FROM customers WHERE id = $1 FOR UPDATE`, [id]);
      if (!before) throw notFound('Customer');
      await q.query(
        `UPDATE customers SET name=$2, phone=$3, phone_norm=$4, notes=$5, archived=COALESCE($6, archived), updated_at=now() WHERE id=$1`,
        [id, v.name, v.phone, normalizePhone(v.phone), v.notes, v.archived ?? null],
      );
      await audit(q, a, 'customer.updated', 'customer', id, `Customer ${v.name} updated`, { before, after: v });
    });
  } catch (e) {
    if (isUniqueViolation(e, 'customers_phone_uq')) throw conflict('err.phoneExists', 'A customer with this phone already exists');
    throw e;
  }
}

export async function getCustomer(actor: Actor | null, id: string) {
  requirePerm(actor, 'customers.view');
  parse(uuid, id);
  const db = await getDb();
  const c = await db.one<CustomerRow>(`${CUSTOMER_AGG} WHERE c.id = $1 GROUP BY c.id`, [id]);
  if (!c) throw notFound('Customer');
  const sales = await db.query<{
    id: string; receipt_no: string; created_at: string; total: number; paid: number; balance: number; status: string; is_credit: boolean;
  }>(
    `SELECT s.id, s.receipt_no, s.created_at, s.total, COALESCE(p.paid,0)::bigint paid,
            CASE WHEN s.status='completed' THEN s.total - COALESCE(p.paid,0) ELSE 0 END::bigint balance, s.status, s.is_credit
       FROM sales s LEFT JOIN (SELECT sale_id, SUM(amount) paid FROM payments GROUP BY sale_id) p ON p.sale_id = s.id
      WHERE s.customer_id = $1 ORDER BY s.created_at DESC`,
    [id],
  );
  const repayments = await db.query<{
    id: string; amount: number; method: PaymentMethod; reference: string | null; note: string | null; created_at: string;
    recorded_by_name: string; reversed_at: string | null; reverse_reason: string | null; receipts: string | null;
  }>(
    `SELECT cp.id, cp.amount, cp.method, cp.reference, cp.note, cp.created_at, u.full_name recorded_by_name, cp.reversed_at, cp.reverse_reason,
            (SELECT string_agg(DISTINCT s.receipt_no, ', ') FROM payments p JOIN sales s ON s.id = p.sale_id
              WHERE p.customer_payment_id = cp.id AND p.kind = 'repayment') receipts
       FROM customer_payments cp JOIN users u ON u.id = cp.recorded_by
      WHERE cp.customer_id = $1 ORDER BY cp.created_at DESC`,
    [id],
  );
  return { customer: c, sales, repayments };
}

const repaySchema = z.object({
  customerId: uuid,
  amount: positiveMoney,
  method: paymentMethod,
  saleId: uuid.nullish(),
  reference: optText(120),
  note: optText(300),
});

/**
 * Record a debt repayment. Applied to the chosen sale, or to the oldest unpaid
 * sales first. Never accepts more than is owed (no customer-credit balances).
 */
export async function recordRepayment(actor: Actor | null, input: unknown) {
  const a = requirePerm(actor, 'debts.collect');
  const v = parse(repaySchema, input);
  const db = await getDb();
  return db.tx(async (q) => {
    const c = await q.one<{ id: string; name: string }>(`SELECT id, name FROM customers WHERE id = $1 FOR UPDATE`, [v.customerId]);
    if (!c) throw notFound('Customer');
    const open = await q.query<{ id: string; receipt_no: string; balance: number }>(
      `SELECT s.id, s.receipt_no, (s.total - COALESCE(p.paid,0))::bigint balance
         FROM sales s LEFT JOIN (SELECT sale_id, SUM(amount) paid FROM payments GROUP BY sale_id) p ON p.sale_id = s.id
        WHERE s.customer_id = $1 AND s.status = 'completed' AND s.total - COALESCE(p.paid,0) > 0
          AND ($2::uuid IS NULL OR s.id = $2)
        ORDER BY s.created_at, s.receipt_no`,
      [v.customerId, v.saleId ?? null],
    );
    if (v.saleId && open.length === 0) throw invalid('err.saleNotOwed', 'This sale has no outstanding balance for this customer');
    const owed = open.reduce((s, r) => s + r.balance, 0);
    if (v.amount > owed) throw invalid('err.repaymentExceedsDebt', `Amount exceeds outstanding debt (${owed})`, { owed });

    const cp = (await q.one<{ id: string; created_at: string }>(
      `INSERT INTO customer_payments (customer_id, amount, method, reference, note, recorded_by) VALUES ($1,$2,$3,$4,$5,$6) RETURNING id, created_at`,
      [v.customerId, v.amount, v.method, v.reference, v.note, a.id],
    ))!;
    let left = v.amount;
    const allocations: { saleId: string; receiptNo: string; amount: number }[] = [];
    for (const s of open) {
      if (left === 0) break;
      const amt = Math.min(left, s.balance);
      await q.query(
        `INSERT INTO payments (sale_id, customer_payment_id, kind, method, amount, created_by) VALUES ($1,$2,'repayment',$3,$4,$5)`,
        [s.id, cp.id, v.method, amt, a.id],
      );
      allocations.push({ saleId: s.id, receiptNo: s.receipt_no, amount: amt });
      left -= amt;
    }
    await audit(q, a, 'repayment.recorded', 'customer_payment', cp.id, `Repayment ${v.amount} TZS from ${c.name}`, {
      customerId: c.id, amount: v.amount, allocations,
    });
    return { id: cp.id, allocations, remaining: owed - v.amount };
  });
}

/** Compensating reversal of a mistaken repayment (restores the debt). */
export async function reverseRepayment(actor: Actor | null, id: string, reason: string) {
  const a = requirePerm(actor, 'debts.collect');
  parse(uuid, id);
  const why = parse(z.string().trim().min(3).max(300), reason);
  const db = await getDb();
  return db.tx(async (q) => {
    const cp = await q.one<{ id: string; amount: number; reversed_at: string | null; customer_id: string }>(
      `SELECT id, amount, reversed_at, customer_id FROM customer_payments WHERE id = $1 FOR UPDATE`, [id],
    );
    if (!cp) throw notFound('Repayment');
    if (cp.reversed_at) throw conflict('err.alreadyReversed', 'Already reversed');
    const allocs = await q.query<{ sale_id: string; method: PaymentMethod; amount: number; status: string }>(
      `SELECT p.sale_id, p.method, p.amount, s.status FROM payments p JOIN sales s ON s.id = p.sale_id
        WHERE p.customer_payment_id = $1 AND p.kind = 'repayment' FOR UPDATE OF s`, [id],
    );
    if (allocs.some((x) => x.status !== 'completed')) {
      throw conflict('err.repaymentOnVoidedSale', 'The related sale was voided; its money was already refunded');
    }
    for (const x of allocs) {
      await q.query(
        `INSERT INTO payments (sale_id, customer_payment_id, kind, method, amount, created_by) VALUES ($1,$2,'repayment_reversal',$3,$4,$5)`,
        [x.sale_id, id, x.method, -x.amount, a.id],
      );
    }
    await q.query(`UPDATE customer_payments SET reversed_at=now(), reversed_by=$2, reverse_reason=$3 WHERE id=$1`, [id, a.id, why]);
    await audit(q, a, 'repayment.reversed', 'customer_payment', id, `Repayment of ${cp.amount} TZS reversed: ${why}`);
  });
}

export async function totalOutstandingDebt(q: Queryable): Promise<number> {
  const r = await q.one<{ debt: number }>(
    `SELECT COALESCE(SUM(s.total - COALESCE(p.paid,0)),0)::bigint debt
       FROM sales s LEFT JOIN (SELECT sale_id, SUM(amount) paid FROM payments GROUP BY sale_id) p ON p.sale_id = s.id
      WHERE s.status = 'completed'`,
  );
  return r!.debt;
}
