import { z } from 'zod';
import { getDb, type Queryable } from '../db';
import { requirePerm, type Actor } from '../rbac';
import { parse } from '../validation';
import { audit } from '../audit';
import { AppError, invalid, notFound } from '../errors';
import { inventoryIntegrity } from './products';
import { parseTheme } from '../theme';

export const BACKUP_APP = 'salustore-perfumes';
export const BACKUP_SCHEMA_VERSION = 1;

// ------------------------------------------------------------------ record schemas
const id = z.string().uuid();
const nid = id.nullable();
const ts = z.string().datetime({ offset: true });
const nts = ts.nullable();
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const int = z.number().int().refine(Number.isSafeInteger);
const nonneg = int.min(0);
const text = (max = 1000) => z.string().max(max);
const ntext = (max = 1000) => text(max).nullable();

const S = {
  users: z.object({
    id, username: text(32), full_name: text(80), role: z.enum(['owner', 'mama', 'employee']), active: z.boolean(),
    can_edit_price: z.boolean(), can_discount: z.boolean(), language: z.enum(['sw', 'en']).nullable(), created_at: ts,
  }),
  assets: z.object({ id, mime: z.enum(['image/png', 'image/jpeg', 'image/webp']), bytes: z.string().max(1_500_000), size: nonneg, created_by: nid, created_at: ts }),
  customers: z.object({
    id, name: text(100), phone: ntext(30), phone_norm: ntext(30), notes: ntext(500), archived: z.boolean(), created_by: nid, created_at: ts, updated_at: ts,
  }),
  products: z.object({
    id, sku: text(40), name: text(120), category: z.enum(['men', 'women', 'unisex', 'oud', 'body_oil']), volume_ml: int.min(1).nullable(),
    price: nonneg, stock_qty: nonneg, stock_value: nonneg, last_cost: nonneg, low_stock_threshold: nonneg, image_asset_id: nid,
    status: z.enum(['active', 'archived']), created_at: ts, updated_at: ts,
  }),
  inventory_receipts: z.object({
    id, product_id: id, quantity: int.min(1), unit_cost: nonneg, total_cost: nonneg, received_on: date, supplier_ref: ntext(120), note: ntext(300),
    created_by: nid, created_at: ts, reversed_at: nts, reversed_by: nid,
  }),
  sales: z.object({
    id, receipt_no: text(40), idempotency_key: text(100), customer_id: nid, cashier_id: id, subtotal: nonneg,
    discount_type: z.enum(['none', 'amount', 'percent']), discount_value: nonneg, discount: nonneg, total: nonneg, cost_total: nonneg,
    paid_at_sale: nonneg, cash_tendered: nonneg.nullable(), change_given: nonneg, is_credit: z.boolean(), note: ntext(300),
    status: z.enum(['completed', 'voided']), created_at: ts, voided_at: nts, voided_by: nid, void_reason: ntext(300),
  }),
  sale_items: z.object({
    id: int.min(1), sale_id: id, line_no: int.min(1), product_id: id, product_name: text(120), volume_ml: int.nullable(), quantity: int.min(1),
    default_price: nonneg, unit_price: nonneg, line_subtotal: nonneg, discount_alloc: nonneg, line_total: nonneg, cost_total: nonneg,
  }),
  customer_payments: z.object({
    id, customer_id: id, amount: int.min(1), method: z.enum(['cash', 'mpesa', 'tigopesa', 'airtel', 'bank']), reference: ntext(120), note: ntext(300),
    recorded_by: id, created_at: ts, reversed_at: nts, reversed_by: nid, reverse_reason: ntext(300),
  }),
  payments: z.object({
    id: int.min(1), sale_id: id, customer_payment_id: nid, kind: z.enum(['sale', 'repayment', 'refund', 'repayment_reversal']),
    method: z.enum(['cash', 'mpesa', 'tigopesa', 'airtel', 'bank']), amount: int, created_by: nid, created_at: ts,
  }),
  stock_movements: z.object({
    id: int.min(1), product_id: id, kind: z.enum(['opening', 'receipt', 'sale', 'void_return', 'adjustment', 'receipt_reversal']),
    qty_change: int, value_change: int, qty_after: nonneg, value_after: nonneg, sale_id: nid, receipt_id: nid, reason: ntext(400),
    created_by: nid, created_at: ts,
  }),
  expenses: z.object({
    id, description: text(200), category: z.enum(['rent', 'utilities', 'transport', 'salaries', 'advertising', 'packaging', 'other']),
    amount: int.min(1), expense_date: date, reference: ntext(120), note: ntext(500), created_by: id, created_at: ts, updated_by: nid,
    updated_at: nts, deleted_at: nts, deleted_by: nid,
  }),
} as const;

type TableName = keyof typeof S;
/** Insert order respects foreign keys. Users are merged, not replaced. */
const RESTORE_ORDER: Exclude<TableName, 'users'>[] = [
  'assets', 'customers', 'products', 'inventory_receipts', 'sales', 'sale_items', 'customer_payments', 'payments', 'stock_movements', 'expenses',
];
const PURGE_ORDER = ['stock_movements', 'payments', 'sale_items', 'customer_payments', 'sales', 'inventory_receipts', 'expenses', 'products', 'customers'];

const storeSchema = z.object({
  name: text(120), phone: ntext(40), email: ntext(120), address: ntext(200), logo_asset_id: nid, default_language: z.enum(['sw', 'en']),
  currency: z.string().regex(/^[A-Z]{3}$/), timezone: text(64), receipt_footer: text(300), receipt_width: z.enum(['58mm', '80mm', 'a4']),
  low_stock_default: nonneg, mama_can_export: z.boolean(), theme: z.unknown().optional(),
});

const backupSchema = z.object({
  app: z.literal(BACKUP_APP),
  schemaVersion: z.literal(BACKUP_SCHEMA_VERSION),
  exportedAt: ts,
  store: storeSchema,
  data: z.object(Object.fromEntries(Object.entries(S).map(([k, v]) => [k, z.array(v).max(500_000)])) as { [K in TableName]: z.ZodArray<(typeof S)[K]> }),
  audit_events: z.array(z.unknown()).optional(),
});
export type Backup = z.infer<typeof backupSchema>;

// ------------------------------------------------------------------ export
function toBase64(v: unknown): string {
  if (v instanceof Uint8Array) return Buffer.from(v).toString('base64');
  throw new Error('unexpected bytea value');
}

export async function buildBackup(q: Queryable): Promise<Backup> {
  const store = (await q.one<z.infer<typeof storeSchema>>(
    `SELECT name, phone, email, address, logo_asset_id, default_language, currency, timezone, receipt_footer, receipt_width, low_stock_default, mama_can_export, theme FROM stores WHERE id=1`,
  ))!;
  const data = {} as Record<TableName, unknown[]>;
  for (const t of Object.keys(S) as TableName[]) {
    const cols = Object.keys(S[t].shape).join(', ');
    const orderBy = ['sale_items', 'payments', 'stock_movements'].includes(t) ? 'id' : 'created_at, id';
    const rows = await q.query<Record<string, unknown>>(`SELECT ${cols} FROM ${t} ORDER BY ${orderBy}`);
    data[t] = t === 'assets' ? rows.map((r) => ({ ...r, bytes: toBase64(r.bytes) })) : rows;
  }
  const audit_events = await q.query(`SELECT id, actor_id, action, entity_type, entity_id, summary, data, created_at, undone_at FROM audit_events ORDER BY id`);
  return { app: BACKUP_APP, schemaVersion: BACKUP_SCHEMA_VERSION, exportedAt: new Date().toISOString(), store, data: data as Backup['data'], audit_events };
}

async function storeBackup(q: Queryable, actor: Actor, kind: 'manual' | 'auto_pre_restore' | 'auto_pre_clear') {
  const b = await buildBackup(q);
  const json = JSON.stringify(b);
  const row = (await q.one<{ id: string }>(
    `INSERT INTO backups (kind, created_by, size_bytes, payload) VALUES ($1,$2,$3,$4) RETURNING id`, [kind, actor.id, json.length, json],
  ))!;
  // Keep the 30 most recent stored backups.
  await q.query(`DELETE FROM backups WHERE id NOT IN (SELECT id FROM backups ORDER BY created_at DESC LIMIT 30)`);
  return row.id;
}

export async function exportBackup(actor: Actor | null): Promise<Backup> {
  const a = requirePerm(actor, 'backup.manage');
  const db = await getDb();
  return db.tx(async (q) => {
    const b = await buildBackup(q);
    await audit(q, a, 'backup.exported', 'backup', null, 'Backup downloaded');
    return b;
  });
}

export async function createStoredBackup(actor: Actor | null) {
  const a = requirePerm(actor, 'backup.manage');
  const db = await getDb();
  return db.tx(async (q) => {
    const bid = await storeBackup(q, a, 'manual');
    await audit(q, a, 'backup.created', 'backup', bid, 'Backup saved on server');
    return bid;
  });
}

export async function listBackups(actor: Actor | null) {
  requirePerm(actor, 'backup.manage');
  const db = await getDb();
  return db.query<{ id: string; kind: string; created_at: string; size_bytes: number; created_by_name: string | null }>(
    `SELECT b.id, b.kind, b.created_at, b.size_bytes, u.full_name created_by_name FROM backups b LEFT JOIN users u ON u.id = b.created_by ORDER BY b.created_at DESC`,
  );
}

export async function getStoredBackup(actor: Actor | null, id: string): Promise<Backup> {
  requirePerm(actor, 'backup.manage');
  parse(z.string().uuid(), id);
  const db = await getDb();
  const r = await db.one<{ payload: Backup | string }>(`SELECT payload FROM backups WHERE id=$1`, [id]);
  if (!r) throw notFound('Backup');
  return typeof r.payload === 'string' ? JSON.parse(r.payload) : r.payload;
}

// ------------------------------------------------------------------ validation
export function validateBackup(raw: unknown): Backup {
  const b = parse(backupSchema, raw);
  const d = b.data;
  const ids = (rows: { id: string | number }[]) => new Set(rows.map((r) => r.id));
  const sets = {
    users: ids(d.users), assets: ids(d.assets), customers: ids(d.customers), products: ids(d.products),
    receipts: ids(d.inventory_receipts), sales: ids(d.sales), cps: ids(d.customer_payments),
  };
  for (const [name, rows] of Object.entries(d)) {
    if (ids(rows as { id: string }[]).size !== rows.length) throw invalid('err.backupInvalid', `Duplicate IDs in ${name}`);
  }
  const ref = (ok: boolean, what: string) => {
    if (!ok) throw invalid('err.backupInvalid', `Broken reference: ${what}`);
  };
  const user = (u: string | null, w: string) => ref(u === null || sets.users.has(u), w);
  for (const p of d.products) ref(p.image_asset_id === null || sets.assets.has(p.image_asset_id), `product ${p.sku} image`);
  ref(b.store.logo_asset_id === null || sets.assets.has(b.store.logo_asset_id), 'store logo');
  for (const r of d.inventory_receipts) { ref(sets.products.has(r.product_id), `receipt ${r.id} product`); user(r.created_by, 'receipt user'); }
  for (const s of d.sales) {
    ref(s.customer_id === null || sets.customers.has(s.customer_id), `sale ${s.receipt_no} customer`);
    user(s.cashier_id, `sale ${s.receipt_no} cashier`);
    if (s.total !== s.subtotal - s.discount) throw invalid('err.backupInvalid', `Sale ${s.receipt_no} total mismatch`);
  }
  const lineTotals = new Map<string, number>();
  for (const i of d.sale_items) {
    ref(sets.sales.has(i.sale_id), `sale item ${i.id}`);
    ref(sets.products.has(i.product_id), `sale item ${i.id} product`);
    lineTotals.set(i.sale_id, (lineTotals.get(i.sale_id) ?? 0) + i.line_total);
  }
  for (const s of d.sales) if ((lineTotals.get(s.id) ?? 0) !== s.total) throw invalid('err.backupInvalid', `Sale ${s.receipt_no} lines do not match total`);
  for (const c of d.customer_payments) { ref(sets.customers.has(c.customer_id), `repayment ${c.id} customer`); user(c.recorded_by, 'repayment user'); }
  for (const p of d.payments) {
    ref(sets.sales.has(p.sale_id), `payment ${p.id} sale`);
    ref(p.customer_payment_id === null || sets.cps.has(p.customer_payment_id), `payment ${p.id} repayment`);
  }
  for (const m of d.stock_movements) {
    ref(sets.products.has(m.product_id), `movement ${m.id} product`);
    ref(m.sale_id === null || sets.sales.has(m.sale_id), `movement ${m.id} sale`);
    ref(m.receipt_id === null || sets.receipts.has(m.receipt_id), `movement ${m.id} receipt`);
  }
  for (const e of d.expenses) user(e.created_by, `expense ${e.id} user`);
  // Ledger must reproduce cached stock.
  const ledger = new Map<string, { q: number; v: number }>();
  for (const m of d.stock_movements) {
    const cur = ledger.get(m.product_id) ?? { q: 0, v: 0 };
    cur.q += m.qty_change; cur.v += m.value_change;
    ledger.set(m.product_id, cur);
  }
  for (const p of d.products) {
    const l = ledger.get(p.id) ?? { q: 0, v: 0 };
    if (l.q !== p.stock_qty || l.v !== p.stock_value) throw invalid('err.backupInvalid', `Stock ledger mismatch for ${p.sku}`);
  }
  return b;
}

// ------------------------------------------------------------------ restore / clear
async function purge(q: Queryable) {
  await q.query(`SELECT set_config('salu.allow_purge', 'on', true)`);
  await q.query(`UPDATE stores SET logo_asset_id = NULL WHERE id = 1`);
  for (const t of PURGE_ORDER) await q.query(`DELETE FROM ${t}`);
  await q.query(`DELETE FROM assets`);
}

async function insertRows(q: Queryable, table: string, rows: Record<string, unknown>[], cols: string[]) {
  const CHUNK = 200;
  for (let i = 0; i < rows.length; i += CHUNK) {
    const chunk = rows.slice(i, i + CHUNK);
    const params: unknown[] = [];
    const values = chunk.map((r) => `(${cols.map((c) => { params.push(r[c]); return `$${params.length}`; }).join(',')})`);
    await q.query(`INSERT INTO ${table} (${cols.join(',')}) VALUES ${values.join(',')}`, params);
  }
}

/**
 * Atomically replace all business data with a validated backup. A recoverable
 * backup of the current state is saved first (in the same transaction).
 * Users are merged (never deleted; restored users without a local account are
 * created inactive with no password). The audit log is append-only and kept.
 */
export async function restoreBackup(actor: Actor | null, raw: unknown, confirm: string) {
  const a = requirePerm(actor, 'backup.manage');
  if (confirm !== 'RESTORE') throw invalid('err.confirmRestore', 'Type RESTORE to confirm');
  const b = validateBackup(raw);
  const db = await getDb();
  return db.tx(async (q) => {
    const safety = await storeBackup(q, a, 'auto_pre_restore');
    await purge(q);

    for (const u of b.data.users) {
      const existing = await q.one<{ id: string }>(`SELECT id FROM users WHERE id=$1`, [u.id]);
      if (existing) continue;
      let uname = u.username;
      if (await q.one(`SELECT 1 FROM users WHERE username=$1`, [uname])) uname = `${uname.slice(0, 22)}-r${u.id.slice(0, 6)}`;
      await q.query(
        `INSERT INTO users (id, username, full_name, role, password_hash, active, can_edit_price, can_discount, language, created_at)
         VALUES ($1,$2,$3,$4,NULL,FALSE,$5,$6,$7,$8)`,
        [u.id, uname, u.full_name, u.role, u.can_edit_price, u.can_discount, u.language, u.created_at],
      );
    }
    for (const t of RESTORE_ORDER) {
      const cols = Object.keys(S[t].shape);
      let rows = b.data[t] as Record<string, unknown>[];
      if (t === 'assets') rows = rows.map((r) => ({ ...r, bytes: Buffer.from(String(r.bytes), 'base64') }));
      await insertRows(q, t, rows, cols);
    }
    const s = b.store;
    await q.query(
      `UPDATE stores SET name=$1, phone=$2, email=$3, address=$4, logo_asset_id=$5, default_language=$6, currency=$7, timezone=$8,
         receipt_footer=$9, receipt_width=$10, low_stock_default=$11, mama_can_export=$12,
         theme=COALESCE($13::jsonb, theme), updated_at=now() WHERE id=1`,
      [s.name, s.phone, s.email, s.address, s.logo_asset_id, s.default_language, s.currency, s.timezone, s.receipt_footer, s.receipt_width,
        s.low_stock_default, s.mama_can_export, s.theme === undefined ? null : JSON.stringify(parseTheme(s.theme))],
    );
    await resetSequences(q);
    const bad = await inventoryIntegrity(q);
    if (bad.length) throw new AppError('VALIDATION', 'err.backupInvalid', 'Inventory ledger mismatch after restore');
    await audit(q, a, 'backup.restored', 'backup', safety, `Backup from ${b.exportedAt} restored (safety backup saved)`, {
      counts: Object.fromEntries(Object.entries(b.data).map(([k, v]) => [k, v.length])),
    });
    return { safetyBackupId: safety };
  });
}

async function resetSequences(q: Queryable) {
  for (const t of ['sale_items', 'payments', 'stock_movements']) {
    await q.query(`SELECT setval(pg_get_serial_sequence('${t}', 'id'), GREATEST((SELECT COALESCE(MAX(id),0) FROM ${t}), 1), (SELECT COUNT(*) > 0 FROM ${t}))`);
  }
  // Never reuse a receipt number or SKU.
  await q.query(`SELECT setval('receipt_seq', GREATEST((SELECT last_value FROM receipt_seq),
    COALESCE((SELECT MAX(substring(receipt_no from '([0-9]+)$')::bigint) FROM sales), 1)))`);
  await q.query(`SELECT setval('product_sku_seq', GREATEST((SELECT last_value FROM product_sku_seq),
    COALESCE((SELECT MAX(substring(sku from '^P([0-9]+)$')::bigint) FROM products), 1001)))`);
}

export async function clearBusinessData(actor: Actor | null, confirmWord: string) {
  const a = requirePerm(actor, 'backup.manage');
  if (confirmWord !== 'FUTA') throw invalid('err.confirmFuta', 'Type FUTA to confirm');
  const db = await getDb();
  return db.tx(async (q) => {
    const safety = await storeBackup(q, a, 'auto_pre_clear');
    await purge(q);
    await audit(q, a, 'data.cleared', 'store', '1', 'All business data cleared (safety backup saved)', { safetyBackupId: safety });
    return { safetyBackupId: safety };
  });
}
