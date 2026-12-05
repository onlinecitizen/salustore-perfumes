import { requirePerm, type Actor } from '../rbac';
import { getStore } from './store';
import { listSales } from './sales';
import { listProducts } from './products';
import { listExpenses } from './expenses';
import { listCustomers } from './customers';
import { getReport } from './reports';
import { resolveRange, formatDateTime, type RangeInput } from '../dates';
import { invalid } from '../errors';

type Cell = string | number | boolean | null | undefined;

/** RFC 4180 CSV, UTF-8 with BOM (Excel-friendly), CRLF line endings. */
export function toCsv(headers: string[], rows: Cell[][]): string {
  const esc = (v: Cell) => {
    if (v === null || v === undefined) return '';
    if (typeof v === 'number' || typeof v === 'boolean') return String(v);
    let s = String(v);
    // Neutralise spreadsheet formula injection.
    if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
    return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return '﻿' + [headers, ...rows].map((r) => r.map(esc).join(',')).join('\r\n') + '\r\n';
}

export type ExportKind = 'sales' | 'products' | 'expenses' | 'customers' | 'report';

export async function exportCsv(actor: Actor | null, kind: ExportKind, params: URLSearchParams): Promise<{ filename: string; csv: string }> {
  const store = await getStore();
  requirePerm(actor, 'export.csv', { mamaCanExport: store.mama_can_export });
  const tz = store.timezone;
  const rangeInput: RangeInput = {
    preset: (params.get('preset') as RangeInput['preset']) || 'all',
    month: params.get('month') ?? undefined,
    year: params.get('year') ? Number(params.get('year')) : undefined,
    start: params.get('start') ?? undefined,
    end: params.get('end') ?? undefined,
  };
  let range;
  try {
    range = resolveRange(rangeInput, tz);
  } catch {
    throw invalid('err.invalidRange', 'Invalid date range');
  }
  const suffix = range.startDate ? `${range.startDate}_${range.endDate}` : 'all';
  const dt = (iso: string | null) => (iso ? formatDateTime(iso, 'en', tz) : '');

  switch (kind) {
    case 'sales': {
      const rows = await listSales(actor, { from: range.from, to: range.to, limit: 50000, q: params.get('q') || undefined });
      return {
        filename: `sales_${suffix}.csv`,
        csv: toCsv(
          ['Receipt', 'Date', 'Customer', 'Phone', 'Cashier', 'Items', 'Subtotal (TZS)', 'Discount (TZS)', 'Total (TZS)', 'Cost (TZS)',
            'Gross profit (TZS)', 'Paid (TZS)', 'Balance (TZS)', 'Payment methods', 'Status', 'Voided at', 'Void reason'],
          rows.map((r) => [r.receipt_no, dt(r.created_at), r.customer_name, r.customer_phone, r.cashier_name, r.items_count, r.subtotal, r.discount,
            r.total, r.cost_total, r.total - r.cost_total, r.paid_total, r.balance, r.methods, r.status, dt(r.voided_at), r.void_reason]),
        ),
      };
    }
    case 'products': {
      const rows = await listProducts(actor, { status: 'all', q: params.get('q') || undefined, category: params.get('category') || undefined });
      return {
        filename: 'products.csv',
        csv: toCsv(
          ['Product ID', 'Name', 'Category', 'Volume (ml)', 'Price (TZS)', 'Avg cost (TZS)', 'Stock qty', 'Stock value at cost (TZS)',
            'Retail value (TZS)', 'Low-stock threshold', 'Status'],
          rows.map((p) => [p.sku, p.name, p.category, p.volume_ml, p.price, p.avg_cost, p.stock_qty, p.stock_value, p.stock_qty * p.price,
            p.low_stock_threshold, p.status]),
        ),
      };
    }
    case 'expenses': {
      const rows = await listExpenses(actor, {
        startDate: range.startDate, endDate: range.endDate, category: params.get('category') || null, q: params.get('q') || null,
      });
      return {
        filename: `expenses_${suffix}.csv`,
        csv: toCsv(
          ['Date', 'Description', 'Category', 'Amount (TZS)', 'Reference', 'Note', 'Recorded by', 'Recorded at'],
          rows.map((e) => [e.expense_date, e.description, e.category, e.amount, e.reference, e.note, e.created_by_name, dt(e.created_at)]),
        ),
      };
    }
    case 'customers': {
      const rows = await listCustomers(actor, { q: params.get('q') || undefined, withDebtOnly: params.get('debt') === '1' });
      return {
        filename: 'customers.csv',
        csv: toCsv(
          ['Name', 'Phone', 'Sales', 'Total purchases (TZS)', 'Outstanding balance (TZS)', 'Last purchase', 'Notes'],
          rows.map((c) => [c.name, c.phone, c.sales_count, c.total_purchases, c.balance, dt(c.last_purchase_at), c.notes]),
        ),
      };
    }
    case 'report': {
      const r = await getReport(actor, rangeInput);
      const t = r.totals;
      const period = r.range.startDate ? `${r.range.startDate} to ${r.range.endDate}` : 'All history';
      const lines: Cell[][] = [
        ['Period', period], ['Timezone', tz], ['Currency', 'TZS'], [],
        ['Metric', 'Value (TZS)'],
        ['Gross sales (before discounts)', t.gross_sales], ['Discounts', t.discounts], ['Revenue (after discounts, net of voids)', t.revenue],
        ['Cost of goods sold', t.cogs], ['Gross profit', t.gross_profit], ['Expenses', t.expenses], ['Net profit', t.net_profit],
        ['Transactions', t.transactions], ['Average transaction value', t.avg_transaction], ['Voided sales (count)', t.voids_count],
        ['Voided sales (value)', t.voids_value], ['Credit issued', r.debt.creditIssued], ['Debt repayments collected', r.debt.collected],
        ['Outstanding customer debt (now)', r.debt.outstanding], ['Inventory value at cost (now)', r.inventory.value], [],
        ['Product ID', 'Product', 'Quantity sold', 'Revenue (TZS)', 'COGS (TZS)', 'Gross profit (TZS)'],
        ...r.products.map((p) => [p.sku, p.name, p.qty, p.revenue, p.cogs, p.profit]), [],
        ['Payment method', 'Sales collected (TZS)', 'Debt collected (TZS)'],
        ...r.paymentMethods.map((m) => [m.method, m.sales, m.collections]), ['credit (unpaid at sale)', r.debt.creditIssued, ''], [],
        ['Employee', 'Transactions', 'Revenue (TZS)', 'Gross profit (TZS)'],
        ...r.employees.map((e) => [e.name, e.transactions, e.revenue, e.profit]),
      ];
      const csv = toCsv(['SALUSTORE PERFUMES report', ''], lines);
      return { filename: `report_${suffix}.csv`, csv };
    }
    default:
      throw invalid('err.invalidField', 'Unknown export');
  }
}
