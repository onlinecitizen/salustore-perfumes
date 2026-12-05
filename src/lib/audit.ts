import type { Queryable } from './db';
import type { Actor } from './rbac';

export async function audit(
  q: Queryable,
  actor: Actor | null,
  action: string,
  entityType: string,
  entityId: string | null,
  summary: string,
  data?: unknown,
): Promise<number> {
  const row = await q.one<{ id: number }>(
    `INSERT INTO audit_events (actor_id, action, entity_type, entity_id, summary, data)
     VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
    [actor?.id ?? null, action, entityType, entityId, summary, data === undefined ? null : JSON.stringify(data)],
  );
  return row!.id;
}
