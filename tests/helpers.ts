import { createDb, migrate, setDb, type Db } from '@/lib/db';
import type { Actor } from '@/lib/rbac';
import { hashPassword } from '@/lib/auth';

export interface Ctx {
  db: Db;
  owner: Actor;
  mama: Actor;
  employee: Actor;
}

let hash: string | null = null;

/** Fresh in-memory PostgreSQL (PGlite) with migrations and three users. */
export async function setup(): Promise<Ctx> {
  const db = await createDb({ memory: true });
  await migrate(db);
  setDb(db);
  hash ??= await hashPassword('password123');
  const mk = async (username: string, role: Actor['role'], extra: Partial<Actor> = {}): Promise<Actor> => {
    const r = await db.one<{ id: string }>(
      `INSERT INTO users (username, full_name, role, password_hash) VALUES ($1,$2,$3,$4) RETURNING id`,
      [username, username.toUpperCase(), role, hash],
    );
    return { id: r!.id, username, fullName: username.toUpperCase(), role, canEditPrice: false, canDiscount: true, language: null, ...extra };
  };
  return { db, owner: await mk('owner', 'owner'), mama: await mk('mama', 'mama'), employee: await mk('employee', 'employee') };
}

export async function teardown(ctx: Ctx) {
  setDb(undefined);
  await ctx.db.close();
}

let n = 0;
export const key = () => `test-key-${Date.now()}-${++n}-${Math.random().toString(36).slice(2)}`;

/** Move a sale's timestamps (test-only: bypasses the immutability trigger). */
export async function backdateSale(db: Db, saleId: string, iso: string, voidedIso?: string) {
  await db.tx(async (q) => {
    await q.query(`SELECT set_config('salu.allow_purge','on',true)`);
    await q.query(`UPDATE sales SET created_at=$2, voided_at=COALESCE($3::timestamptz, voided_at) WHERE id=$1`, [saleId, iso, voidedIso ?? null]);
    await q.query(`UPDATE payments SET created_at=$2 WHERE sale_id=$1 AND kind='sale'`, [saleId, iso]);
  });
}
