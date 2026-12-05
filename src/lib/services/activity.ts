import { z } from 'zod';
import { getDb } from '../db';
import { requirePerm, type Actor } from '../rbac';
import { parse } from '../validation';
import { conflict, invalid, notFound } from '../errors';
import { voidSale } from './sales';
import { reverseReceipt, adjustStock, updateProduct } from './products';
import { reverseRepayment } from './customers';
import { deleteExpense, updateExpense } from './expenses';

/**
 * Owner "undo" works through compensating transactions, never by restoring an
 * old database snapshot (which could erase newer sales).
 */
export const UNDOABLE = new Set([
  'sale.created', 'stock.received', 'stock.adjusted', 'repayment.recorded',
  'expense.created', 'expense.updated', 'expense.deleted', 'product.updated',
]);
export const UNDO_WINDOW_DAYS = 7;

export interface AuditRow {
  id: number; actor_name: string | null; action: string; entity_type: string; entity_id: string | null; summary: string;
  data: Record<string, unknown> | null; created_at: string; undone_at: string | null; undoable: boolean;
}

export async function listActivity(actor: Actor | null, input: unknown = {}) {
  requirePerm(actor, 'audit.view');
  const f = parse(z.object({ limit: z.number().int().min(1).max(1000).default(200), q: z.string().trim().max(100).optional() }), input);
  const db = await getDb();
  const rows = await db.query<Omit<AuditRow, 'undoable'>>(
    `SELECT a.id, u.full_name actor_name, a.action, a.entity_type, a.entity_id, a.summary, a.data, a.created_at, a.undone_at
       FROM audit_events a LEFT JOIN users u ON u.id = a.actor_id
      WHERE ($1::text IS NULL OR lower(a.summary) LIKE $1 OR a.action LIKE $1)
      ORDER BY a.id DESC LIMIT $2`,
    [f.q ? `%${f.q.toLowerCase()}%` : null, f.limit],
  );
  const cutoff = Date.now() - UNDO_WINDOW_DAYS * 86400_000;
  return rows.map((r) => ({ ...r, undoable: UNDOABLE.has(r.action) && !r.undone_at && new Date(r.created_at).getTime() > cutoff }));
}

export async function undoEvent(actor: Actor | null, eventId: number) {
  const a = requirePerm(actor, 'undo');
  const id = parse(z.number().int().positive(), eventId);
  const db = await getDb();
  const ev = await db.one<{ id: number; action: string; entity_id: string; data: Record<string, unknown> | null; created_at: string; undone_at: string | null }>(
    `SELECT id, action, entity_id, data, created_at, undone_at FROM audit_events WHERE id=$1`, [id],
  );
  if (!ev) throw notFound('Event');
  if (ev.undone_at) throw conflict('err.alreadyUndone', 'Already undone');
  if (!UNDOABLE.has(ev.action)) throw invalid('err.notUndoable', 'This action cannot be undone');
  if (new Date(ev.created_at).getTime() < Date.now() - UNDO_WINDOW_DAYS * 86400_000) throw invalid('err.undoExpired', 'Too old to undo');

  const reason = `Undo of activity #${ev.id}`;
  const d = (ev.data ?? {}) as Record<string, unknown>;
  switch (ev.action) {
    case 'sale.created':
      await voidSale(a, ev.entity_id, reason);
      break;
    case 'stock.received':
      await reverseReceipt(a, ev.entity_id, reason);
      break;
    case 'stock.adjusted':
      await adjustStock(a, { productId: d.productId, qtyChange: -Number(d.qtyChange), reason: 'other', note: reason });
      break;
    case 'repayment.recorded':
      await reverseRepayment(a, ev.entity_id, reason);
      break;
    case 'expense.created':
      await deleteExpense(a, ev.entity_id);
      break;
    case 'expense.deleted':
      await deleteExpense(a, ev.entity_id, true);
      break;
    case 'expense.updated':
      await updateExpense(a, ev.entity_id, d.before, 'expense.update_undone');
      break;
    case 'product.updated':
      await updateProduct(a, ev.entity_id, d.before);
      break;
  }
  // Mark only if the compensating action succeeded and nobody marked it concurrently.
  const marked = await db.one(`UPDATE audit_events SET undone_at=now(), undone_by=$2 WHERE id=$1 AND undone_at IS NULL RETURNING id`, [id, a.id]);
  if (!marked) throw conflict('err.alreadyUndone', 'Already undone');
}
