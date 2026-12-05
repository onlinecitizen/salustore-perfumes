import crypto from 'node:crypto';
import { z } from 'zod';
import { getDb } from '../db';
import { requireActor, requirePerm, type Actor } from '../rbac';
import { parse, uuid } from '../validation';
import { audit } from '../audit';
import { AppError, conflict, forbidden, isUniqueViolation, notFound } from '../errors';
import { hashPassword, validatePasswordStrength, verifyPassword } from '../auth';
import { themeSchema } from '../theme';

const username = z.string().trim().toLowerCase().regex(/^[a-z0-9._-]{3,32}$/, '3–32 letters, digits, dot, dash or underscore');
const fullName = z.string().trim().min(1).max(80);
const role = z.enum(['owner', 'mama', 'employee']);

export interface UserRow {
  id: string; username: string; full_name: string; role: 'owner' | 'mama' | 'employee'; active: boolean;
  can_edit_price: boolean; can_discount: boolean; language: string | null; created_at: string; has_password: boolean;
}

export async function needsSetup(): Promise<boolean> {
  const db = await getDb();
  const r = await db.one<{ n: number }>(`SELECT COUNT(*)::bigint n FROM users`);
  return r!.n === 0;
}

function tokenMatches(given: string | undefined, expected: string): boolean {
  const a = Buffer.from(String(given ?? ''));
  const b = Buffer.from(expected);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

/** Creates the first owner. Only works while the users table is empty. */
export async function setupFirstOwner(input: unknown) {
  const v = parse(z.object({ username, full_name: fullName, password: z.string(), setupToken: z.string().optional() }), input);
  const required = process.env.SETUP_TOKEN?.trim();
  if (required && !tokenMatches(v.setupToken, required)) throw new AppError('FORBIDDEN', 'err.setupToken', 'Invalid setup token');
  validatePasswordStrength(v.password);
  const hash = await hashPassword(v.password);
  const db = await getDb();
  return db.tx(async (q) => {
    await q.query(`LOCK TABLE users IN EXCLUSIVE MODE`);
    const n = await q.one<{ n: number }>(`SELECT COUNT(*)::bigint n FROM users`);
    if (n!.n > 0) throw conflict('err.setupDone', 'Setup has already been completed');
    const u = (await q.one<{ id: string }>(
      `INSERT INTO users (username, full_name, role, password_hash) VALUES ($1,$2,'owner',$3) RETURNING id`,
      [v.username, v.full_name, hash],
    ))!;
    await audit(q, null, 'user.setup_owner', 'user', u.id, `First owner ${v.username} created`);
    return u;
  });
}

export async function listUsers(actor: Actor | null): Promise<UserRow[]> {
  requirePerm(actor, 'users.manage');
  const db = await getDb();
  return db.query<UserRow>(
    `SELECT id, username, full_name, role, active, can_edit_price, can_discount, language, created_at, password_hash IS NOT NULL has_password
       FROM users ORDER BY role, lower(full_name)`,
  );
}

export async function createUser(actor: Actor | null, input: unknown) {
  const a = requirePerm(actor, 'users.manage');
  const v = parse(
    z.object({ username, full_name: fullName, role, password: z.string(), can_edit_price: z.boolean().default(false), can_discount: z.boolean().default(true) }),
    input,
  );
  validatePasswordStrength(v.password);
  const hash = await hashPassword(v.password);
  const db = await getDb();
  try {
    return await db.tx(async (q) => {
      const u = (await q.one<{ id: string }>(
        `INSERT INTO users (username, full_name, role, password_hash, can_edit_price, can_discount) VALUES ($1,$2,$3,$4,$5,$6) RETURNING id`,
        [v.username, v.full_name, v.role, hash, v.can_edit_price, v.can_discount],
      ))!;
      await audit(q, a, 'user.created', 'user', u.id, `User ${v.username} (${v.role}) created`, {
        role: v.role, can_edit_price: v.can_edit_price, can_discount: v.can_discount,
      });
      return u;
    });
  } catch (e) {
    if (isUniqueViolation(e)) throw conflict('err.usernameTaken', 'Username already exists');
    throw e;
  }
}

export async function updateUser(actor: Actor | null, id: string, input: unknown) {
  const a = requirePerm(actor, 'users.manage');
  parse(uuid, id);
  const v = parse(z.object({ full_name: fullName, role, active: z.boolean(), can_edit_price: z.boolean(), can_discount: z.boolean() }), input);
  const db = await getDb();
  return db.tx(async (q) => {
    const before = await q.one<{ role: string; active: boolean; can_edit_price: boolean; can_discount: boolean; full_name: string }>(
      `SELECT full_name, role, active, can_edit_price, can_discount FROM users WHERE id=$1 FOR UPDATE`, [id],
    );
    if (!before) throw notFound('User');
    if (id === a.id && (v.role !== 'owner' || !v.active)) throw conflict('err.selfDemote', 'You cannot demote or deactivate yourself');
    if (before.role === 'owner' && (v.role !== 'owner' || !v.active)) {
      const owners = await q.one<{ n: number }>(`SELECT COUNT(*)::bigint n FROM users WHERE role='owner' AND active AND id <> $1`, [id]);
      if (owners!.n === 0) throw conflict('err.lastOwner', 'At least one active owner is required');
    }
    await q.query(
      `UPDATE users SET full_name=$2, role=$3, active=$4, can_edit_price=$5, can_discount=$6, updated_at=now() WHERE id=$1`,
      [id, v.full_name, v.role, v.active, v.can_edit_price, v.can_discount],
    );
    if (!v.active || v.role !== before.role) await q.query(`DELETE FROM sessions WHERE user_id=$1`, [id]);
    await audit(q, a, 'user.permissions_changed', 'user', id, `User ${v.full_name} updated`, { before, after: v });
  });
}

export async function resetPassword(actor: Actor | null, id: string, password: string) {
  const a = requirePerm(actor, 'users.manage');
  parse(uuid, id);
  validatePasswordStrength(password);
  const hash = await hashPassword(password);
  const db = await getDb();
  return db.tx(async (q) => {
    const u = await q.one<{ username: string }>(`UPDATE users SET password_hash=$2, updated_at=now() WHERE id=$1 RETURNING username`, [id, hash]);
    if (!u) throw notFound('User');
    await q.query(`DELETE FROM sessions WHERE user_id=$1`, [id]);
    await audit(q, a, 'user.password_reset', 'user', id, `Password reset for ${u.username}`);
  });
}

export async function changeOwnPassword(actor: Actor | null, current: string, next: string) {
  const a = requireActor(actor);
  validatePasswordStrength(next);
  const db = await getDb();
  const row = await db.one<{ password_hash: string }>(`SELECT password_hash FROM users WHERE id=$1`, [a.id]);
  if (!(await verifyPassword(String(current ?? ''), row?.password_hash ?? null))) throw forbidden();
  const hash = await hashPassword(next);
  await db.tx(async (q) => {
    await q.query(`UPDATE users SET password_hash=$2, updated_at=now() WHERE id=$1`, [a.id, hash]);
    await audit(q, a, 'user.password_changed', 'user', a.id, `${a.username} changed their password`);
  });
}

/** Any signed-in user may choose their own look; null returns to the store default. */
export async function setMyTheme(actor: Actor | null, input: unknown) {
  const a = requireActor(actor);
  const t = input === null ? null : parse(themeSchema, input);
  const db = await getDb();
  await db.query(`UPDATE users SET theme = $2, updated_at = now() WHERE id = $1`, [a.id, t === null ? null : JSON.stringify(t)]);
  return t;
}

export async function setLanguage(actor: Actor | null, lang: string) {
  const a = requireActor(actor);
  const l = parse(z.enum(['sw', 'en']), lang);
  const db = await getDb();
  await db.query(`UPDATE users SET language=$2 WHERE id=$1`, [a.id, l]);
  return l;
}
