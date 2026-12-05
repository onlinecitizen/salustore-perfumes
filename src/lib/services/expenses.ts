import { z } from 'zod';
import { getDb } from '../db';
import { requirePerm, type Actor } from '../rbac';
import { parse, uuid, optText, positiveMoney, dateStr, EXPENSE_CATEGORIES } from '../validation';
import { audit } from '../audit';
import { conflict, notFound } from '../errors';
import { parseYmd } from '../dates';

export interface ExpenseRow {
  id: string; description: string; category: (typeof EXPENSE_CATEGORIES)[number]; amount: number; expense_date: string;
  reference: string | null; note: string | null; created_by_name: string; created_at: string; updated_at: string | null;
  updated_by_name: string | null; deleted_at: string | null;
}

const validDate = dateStr.refine((s) => {
  try { parseYmd(s); return true; } catch { return false; }
}, 'invalid date');

const expenseSchema = z.object({
  description: z.string().trim().min(1).max(200),
  category: z.enum(EXPENSE_CATEGORIES),
  amount: positiveMoney,
  expense_date: validDate,
  reference: optText(120),
  note: optText(500),
});

const listSchema = z.object({
  startDate: validDate.nullish(), // inclusive
  endDate: validDate.nullish(), // inclusive
  category: z.enum(EXPENSE_CATEGORIES).nullish(),
  q: z.string().trim().max(100).nullish(),
  includeDeleted: z.boolean().optional(),
});

export async function listExpenses(actor: Actor | null, input: unknown = {}): Promise<ExpenseRow[]> {
  requirePerm(actor, 'expenses.view');
  const f = parse(listSchema, input);
  const db = await getDb();
  return db.query<ExpenseRow>(
    `SELECT e.id, e.description, e.category, e.amount, e.expense_date, e.reference, e.note, cu.full_name created_by_name, e.created_at,
            e.updated_at, uu.full_name updated_by_name, e.deleted_at
       FROM expenses e JOIN users cu ON cu.id = e.created_by LEFT JOIN users uu ON uu.id = e.updated_by
      WHERE ($1::date IS NULL OR e.expense_date >= $1::date) AND ($2::date IS NULL OR e.expense_date <= $2::date)
        AND ($3::text IS NULL OR e.category = $3)
        AND ($4::text IS NULL OR lower(e.description) LIKE $4 OR lower(COALESCE(e.reference,'')) LIKE $4)
        AND ($5 OR e.deleted_at IS NULL)
      ORDER BY e.expense_date DESC, e.created_at DESC`,
    [f.startDate ?? null, f.endDate ?? null, f.category ?? null, f.q ? `%${f.q.toLowerCase()}%` : null, !!f.includeDeleted],
  );
}

export async function createExpense(actor: Actor | null, input: unknown) {
  const a = requirePerm(actor, 'expenses.write');
  const v = parse(expenseSchema, input);
  const db = await getDb();
  return db.tx(async (q) => {
    const e = (await q.one<{ id: string }>(
      `INSERT INTO expenses (description, category, amount, expense_date, reference, note, created_by) VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id`,
      [v.description, v.category, v.amount, v.expense_date, v.reference, v.note, a.id],
    ))!;
    await audit(q, a, 'expense.created', 'expense', e.id, `Expense ${v.description}: ${v.amount} TZS`, { after: v });
    return e;
  });
}

const SNAP = `description, category, amount, expense_date, reference, note`;

export async function updateExpense(actor: Actor | null, id: string, input: unknown, action = 'expense.updated') {
  const a = requirePerm(actor, 'expenses.write');
  parse(uuid, id);
  const v = parse(expenseSchema, input);
  const db = await getDb();
  return db.tx(async (q) => {
    const before = await q.one<{ deleted_at: string | null }>(`SELECT ${SNAP}, deleted_at FROM expenses WHERE id=$1 FOR UPDATE`, [id]);
    if (!before) throw notFound('Expense');
    if (before.deleted_at) throw conflict('err.expenseDeleted', 'Expense is deleted');
    await q.query(
      `UPDATE expenses SET description=$2, category=$3, amount=$4, expense_date=$5, reference=$6, note=$7, updated_by=$8, updated_at=now() WHERE id=$1`,
      [id, v.description, v.category, v.amount, v.expense_date, v.reference, v.note, a.id],
    );
    const { deleted_at: _d, ...snap } = before;
    void _d;
    await audit(q, a, action, 'expense', id, `Expense ${v.description} updated`, { before: snap, after: v });
  });
}

/** Soft delete — the record and its history remain for audit and undo. */
export async function deleteExpense(actor: Actor | null, id: string, restore = false) {
  const a = requirePerm(actor, 'expenses.write');
  parse(uuid, id);
  const db = await getDb();
  return db.tx(async (q) => {
    const e = await q.one<{ description: string; deleted_at: string | null }>(`SELECT description, deleted_at FROM expenses WHERE id=$1 FOR UPDATE`, [id]);
    if (!e) throw notFound('Expense');
    if (!restore && e.deleted_at) throw conflict('err.expenseDeleted', 'Expense already deleted');
    if (restore && !e.deleted_at) throw conflict('err.notDeleted', 'Expense is not deleted');
    await q.query(
      restore ? `UPDATE expenses SET deleted_at=NULL, deleted_by=NULL WHERE id=$1` : `UPDATE expenses SET deleted_at=now(), deleted_by=$2 WHERE id=$1`,
      restore ? [id] : [id, a.id],
    );
    await audit(q, a, restore ? 'expense.restored' : 'expense.deleted', 'expense', id, `Expense ${e.description} ${restore ? 'restored' : 'deleted'}`);
  });
}

export async function expenseHistory(actor: Actor | null, id: string) {
  requirePerm(actor, 'expenses.view');
  parse(uuid, id);
  const db = await getDb();
  return db.query<{ id: number; action: string; summary: string; data: unknown; created_at: string; actor_name: string | null }>(
    `SELECT a.id, a.action, a.summary, a.data, a.created_at, u.full_name actor_name FROM audit_events a LEFT JOIN users u ON u.id = a.actor_id
      WHERE a.entity_type = 'expense' AND a.entity_id = $1 ORDER BY a.id DESC`,
    [id],
  );
}
