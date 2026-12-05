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

let dbCounter = 0;
const dbNames = new WeakMap<Db, string>();

/**
 * Fresh database with migrations and three users.
 * Default: in-memory PGlite. With TEST_DATABASE_URL (e.g. postgres://user:pw@host:port/postgres),
 * each test gets its own freshly created database on that real PostgreSQL server.
 */
async function freshDb(): Promise<Db> {
  const adminUrl = process.env.TEST_DATABASE_URL;
  if (!adminUrl) return createDb({ memory: true });
  const name = `salu_test_${process.pid}_${++dbCounter}`;
  const admin = await createDb({ url: adminUrl });
  await admin.query(`DROP DATABASE IF EXISTS ${name}`);
  await admin.query(`CREATE DATABASE ${name}`);
  await admin.close();
  const u = new URL(adminUrl);
  u.pathname = `/${name}`;
  const db = await createDb({ url: u.toString() });
  dbNames.set(db, name);
  return db;
}

export async function setup(): Promise<Ctx> {
  const db = await freshDb();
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
  const name = dbNames.get(ctx.db);
  if (name && process.env.TEST_DATABASE_URL) {
    const admin = await createDb({ url: process.env.TEST_DATABASE_URL });
    await admin.query(`DROP DATABASE IF EXISTS ${name}`);
    await admin.close();
  }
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
