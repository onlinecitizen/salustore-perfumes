import { getDb, type Queryable } from '../db';
import { requirePerm, type Actor } from '../rbac';
import { resolveRange, localDate, type RangeInput, type ResolvedRange, todayParts, ymd, zonedMidnight } from '../dates';
import { invalid } from '../errors';
import { getStore } from './store';
import { totalOutstandingDebt } from './customers';
import { listSales } from './sales';
import { mulDivRound } from '../money';

/*
 * Financial definitions (perpetual inventory, accrual basis):
 *  - Revenue       = completed sales after discounts. A void is recorded as a
 *                    reversal on the day it happens (so closed periods never change).
 *                    Debt repayments are collections, NOT revenue.
 *  - COGS          = weighted-average cost recorded on each sale line.
 *  - Gross profit  = Revenue − COGS.
 *  - Net profit    = Gross profit − operating expenses (by expense date).
 *  - Inventory purchases are stock movements (balance sheet), not expenses.
 */

const SIGNED_SALES = `
  WITH ss AS (
    SELECT s.id, s.cashier_id, s.subtotal, s.discount, s.total, s.cost_total, s.paid_at_sale, s.created_at AS event_at, 1 AS sign
      FROM sales s
     WHERE s.created_at >= COALESCE($1::timestamptz, '-infinity') AND s.created_at < COALESCE($2::timestamptz, 'infinity')
    UNION ALL
    SELECT s.id, s.cashier_id, s.subtotal, s.discount, s.total, s.cost_total, s.paid_at_sale, s.voided_at, -1
      FROM sales s
     WHERE s.status = 'voided' AND s.voided_at >= COALESCE($1::timestamptz, '-infinity') AND s.voided_at < COALESCE($2::timestamptz, 'infinity')
  )`;

export interface PeriodTotals {
  gross_sales: number;
  discounts: number;
  revenue: number;
  cogs: number;
  gross_profit: number;
  expenses: number;
  net_profit: number;
  transactions: number;
  sales_count: number;
  voids_count: number;
  voids_value: number;
  avg_transaction: number;
  credit_issued: number;
}

export async function periodTotals(q: Queryable, r: ResolvedRange): Promise<PeriodTotals> {
  const s = (await q.one<{
    gross_sales: number; discounts: number; revenue: number; cogs: number; sales_count: number; voids_count: number; voids_value: number; credit_issued: number;
  }>(
    `${SIGNED_SALES}
     SELECT COALESCE(SUM(sign * subtotal),0)::bigint gross_sales, COALESCE(SUM(sign * discount),0)::bigint discounts,
            COALESCE(SUM(sign * total),0)::bigint revenue, COALESCE(SUM(sign * cost_total),0)::bigint cogs,
            COUNT(*) FILTER (WHERE sign = 1)::bigint sales_count, COUNT(*) FILTER (WHERE sign = -1)::bigint voids_count,
            COALESCE(SUM(total) FILTER (WHERE sign = -1),0)::bigint voids_value,
            COALESCE(SUM(sign * (total - paid_at_sale)),0)::bigint credit_issued
       FROM ss`,
    [r.from, r.to],
  ))!;
  const e = (await q.one<{ total: number }>(
    `SELECT COALESCE(SUM(amount),0)::bigint total FROM expenses
      WHERE deleted_at IS NULL AND ($1::date IS NULL OR expense_date >= $1::date) AND ($2::date IS NULL OR expense_date <= $2::date)`,
    [r.startDate, r.endDate],
  ))!;
  const transactions = s.sales_count - s.voids_count;
  const gross_profit = s.revenue - s.cogs;
  return {
    ...s,
    gross_profit,
    expenses: e.total,
    net_profit: gross_profit - e.total,
    transactions,
    avg_transaction: transactions > 0 && s.revenue > 0 ? mulDivRound(s.revenue, 1, transactions) : 0,
  };
}

function safeResolve(input: RangeInput, tz: string): ResolvedRange {
  try {
    return resolveRange(input, tz);
  } catch {
    throw invalid('err.invalidRange', 'Invalid date range');
  }
}

export async function getReport(actor: Actor | null, input: RangeInput) {
  requirePerm(actor, 'reports.view');
  const db = await getDb();
  const store = await getStore(db);
  const range = safeResolve(input, store.timezone);
  const p = [range.from, range.to];

  const totals = await periodTotals(db, range);

  const products = await db.query<{ product_id: string; name: string; sku: string; qty: number; revenue: number; cogs: number; profit: number }>(
    `WITH lines AS (
       SELECT si.product_id, si.quantity, si.line_total, si.cost_total, 1 AS sign FROM sale_items si JOIN sales s ON s.id = si.sale_id
        WHERE s.created_at >= COALESCE($1::timestamptz, '-infinity') AND s.created_at < COALESCE($2::timestamptz, 'infinity')
       UNION ALL
       SELECT si.product_id, si.quantity, si.line_total, si.cost_total, -1 FROM sale_items si JOIN sales s ON s.id = si.sale_id
        WHERE s.status = 'voided' AND s.voided_at >= COALESCE($1::timestamptz, '-infinity') AND s.voided_at < COALESCE($2::timestamptz, 'infinity'))
     SELECT l.product_id, p.name, p.sku, SUM(sign * quantity)::bigint qty, SUM(sign * line_total)::bigint revenue,
            SUM(sign * cost_total)::bigint cogs, SUM(sign * (line_total - cost_total))::bigint profit
       FROM lines l JOIN products p ON p.id = l.product_id
      GROUP BY l.product_id, p.name, p.sku
     HAVING SUM(sign * quantity) <> 0 OR SUM(sign * line_total) <> 0
      ORDER BY qty DESC, revenue DESC`,
    p,
  );

  const paymentMethods = await db.query<{ method: string; sales: number; collections: number }>(
    `SELECT method,
            COALESCE(SUM(amount) FILTER (WHERE kind IN ('sale','refund')),0)::bigint sales,
            COALESCE(SUM(amount) FILTER (WHERE kind IN ('repayment','repayment_reversal')),0)::bigint collections
       FROM payments
      WHERE created_at >= COALESCE($1::timestamptz, '-infinity') AND created_at < COALESCE($2::timestamptz, 'infinity')
      GROUP BY method ORDER BY method`,
    p,
  );

  const employees = await db.query<{ cashier_id: string; name: string; transactions: number; revenue: number; profit: number }>(
    `${SIGNED_SALES}
     SELECT ss.cashier_id, u.full_name name, SUM(sign)::bigint transactions, SUM(sign * total)::bigint revenue,
            SUM(sign * (total - cost_total))::bigint profit
       FROM ss JOIN users u ON u.id = ss.cashier_id GROUP BY ss.cashier_id, u.full_name ORDER BY revenue DESC`,
    p,
  );

  const repayments = (await db.one<{ collected: number; count: number }>(
    `SELECT COALESCE(SUM(amount),0)::bigint collected, COUNT(DISTINCT customer_payment_id) FILTER (WHERE kind='repayment')::bigint count
       FROM payments WHERE kind IN ('repayment','repayment_reversal')
        AND created_at >= COALESCE($1::timestamptz, '-infinity') AND created_at < COALESCE($2::timestamptz, 'infinity')`,
    p,
  ))!;
  const debtors = await db.query<{ id: string; name: string; phone: string | null; balance: number }>(
    `SELECT c.id, c.name, c.phone, SUM(s.total - COALESCE(pp.paid,0))::bigint balance
       FROM customers c JOIN sales s ON s.customer_id = c.id AND s.status = 'completed'
       LEFT JOIN (SELECT sale_id, SUM(amount) paid FROM payments GROUP BY sale_id) pp ON pp.sale_id = s.id
      GROUP BY c.id HAVING SUM(s.total - COALESCE(pp.paid,0)) > 0 ORDER BY balance DESC`,
  );
  const outstanding = await totalOutstandingDebt(db);

  const stock = await db.query<{ kind: string; qty: number; value: number; count: number }>(
    `SELECT kind, SUM(qty_change)::bigint qty, SUM(value_change)::bigint value, COUNT(*)::bigint count FROM stock_movements
      WHERE created_at >= COALESCE($1::timestamptz, '-infinity') AND created_at < COALESCE($2::timestamptz, 'infinity')
      GROUP BY kind ORDER BY kind`,
    p,
  );

  const inventory = await db.query<{ id: string; sku: string; name: string; category: string; stock_qty: number; stock_value: number; price: number; status: string }>(
    `SELECT id, sku, name, category, stock_qty, stock_value, price, status FROM products WHERE status = 'active' OR stock_qty > 0 ORDER BY lower(name)`,
  );
  const inventoryValue = inventory.reduce((s, x) => s + x.stock_value, 0);

  // Revenue series: by day for ranges up to 92 days, else by month.
  const events = await db.query<{ event_at: string; revenue: number; profit: number }>(
    `${SIGNED_SALES} SELECT event_at, sign * total AS revenue, sign * (total - cost_total) AS profit FROM ss ORDER BY event_at`,
    p,
  );
  const byDay = range.from && range.to && new Date(range.to).getTime() - new Date(range.from).getTime() <= 92 * 86400_000;
  const series = new Map<string, { revenue: number; profit: number }>();
  for (const e of events) {
    const d = localDate(e.event_at, store.timezone);
    const k = byDay ? d : d.slice(0, 7);
    const cur = series.get(k) ?? { revenue: 0, profit: 0 };
    cur.revenue += Number(e.revenue);
    cur.profit += Number(e.profit);
    series.set(k, cur);
  }

  const transactions = await listSales(actor, { from: range.from, to: range.to, limit: 1000 });

  return {
    range,
    timezone: store.timezone,
    currency: store.currency,
    totals,
    products,
    paymentMethods,
    employees,
    debt: { outstanding, collected: repayments.collected, repaymentsCount: repayments.count, creditIssued: totals.credit_issued, debtors },
    stock,
    inventory: { items: inventory, value: inventoryValue },
    series: { granularity: byDay ? 'day' : 'month', points: [...series.entries()].map(([label, v]) => ({ label, ...v })) },
    transactions,
  };
}
export type Report = Awaited<ReturnType<typeof getReport>>;

export async function getDashboard(actor: Actor | null) {
  requirePerm(actor, 'dashboard.view');
  const db = await getDb();
  const store = await getStore(db);
  const tz = store.timezone;
  const [today, month, year] = await Promise.all([
    periodTotals(db, resolveRange({ preset: 'today' }, tz)),
    periodTotals(db, resolveRange({ preset: 'month' }, tz)),
    periodTotals(db, resolveRange({ preset: 'year' }, tz)),
  ]);
  const inv = (await db.one<{ value: number }>(`SELECT COALESCE(SUM(stock_value),0)::bigint value FROM products`))!;
  const debt = await totalOutstandingDebt(db);

  // Last 7 calendar days (store timezone), oldest first.
  const t = todayParts(tz);
  const start = zonedMidnight(t.y, t.m, t.d - 6, tz).toISOString();
  const events = await db.query<{ event_at: string; revenue: number; profit: number }>(
    `${SIGNED_SALES} SELECT event_at, sign * total AS revenue, sign * (total - cost_total) AS profit FROM ss`,
    [start, null],
  );
  const days: { date: string; revenue: number; profit: number }[] = [];
  for (let i = 6; i >= 0; i--) days.push({ date: ymd(t.y, t.m, t.d - i), revenue: 0, profit: 0 });
  for (const e of events) {
    const d = days.find((x) => x.date === localDate(e.event_at, tz));
    if (d) {
      d.revenue += Number(e.revenue);
      d.profit += Number(e.profit);
    }
  }

  const lowStock = await db.query<{ id: string; name: string; sku: string; stock_qty: number; low_stock_threshold: number }>(
    `SELECT id, name, sku, stock_qty, low_stock_threshold FROM products
      WHERE status = 'active' AND stock_qty <= low_stock_threshold ORDER BY stock_qty, lower(name) LIMIT 10`,
  );
  const recent = await listSales(actor, { limit: 5 });
  return { today, month, year, inventoryValue: inv.value, debt, days, lowStock, recent, timezone: tz };
}
