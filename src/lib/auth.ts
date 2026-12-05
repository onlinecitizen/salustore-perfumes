import crypto from 'node:crypto';
import { promisify } from 'node:util';
import { getDb, type Queryable } from './db';
import type { Actor, Role } from './rbac';
import { AppError } from './errors';

const scrypt = promisify(crypto.scrypt) as (pw: string, salt: Buffer, keylen: number, opts: crypto.ScryptOptions) => Promise<Buffer>;
const SCRYPT = { N: 16384, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };

export const SESSION_COOKIE = 'salu_session';

export async function hashPassword(password: string): Promise<string> {
  const salt = crypto.randomBytes(16);
  const key = await scrypt(password, salt, 64, SCRYPT);
  return `scrypt$${SCRYPT.N}$${SCRYPT.r}$${SCRYPT.p}$${salt.toString('base64')}$${key.toString('base64')}`;
}

export async function verifyPassword(password: string, stored: string | null): Promise<boolean> {
  // Always do the work so timing does not reveal whether the account exists.
  const parts = (stored ?? '').split('$');
  const valid = parts.length === 6 && parts[0] === 'scrypt';
  const salt = valid ? Buffer.from(parts[4], 'base64') : crypto.randomBytes(16);
  const expected = valid ? Buffer.from(parts[5], 'base64') : crypto.randomBytes(64);
  const opts = valid ? { N: Number(parts[1]), r: Number(parts[2]), p: Number(parts[3]), maxmem: SCRYPT.maxmem } : SCRYPT;
  const key = await scrypt(password, salt, expected.length, opts);
  return valid && crypto.timingSafeEqual(key, expected);
}

export function validatePasswordStrength(pw: string) {
  if (typeof pw !== 'string' || pw.length < 8 || pw.length > 128) {
    throw new AppError('VALIDATION', 'err.passwordWeak', 'Password must be 8–128 characters');
  }
}

const sha256 = (s: string) => crypto.createHash('sha256').update(s).digest('hex');

export function sessionDays() {
  const d = Number(process.env.SESSION_DAYS ?? 14);
  return Number.isFinite(d) && d > 0 && d <= 90 ? d : 14;
}

export async function createSession(userId: string, q?: Queryable): Promise<{ token: string; expiresAt: Date }> {
  const db = q ?? (await getDb());
  const token = crypto.randomBytes(32).toString('base64url');
  const expiresAt = new Date(Date.now() + sessionDays() * 86400_000);
  await db.query(`INSERT INTO sessions (token_hash, user_id, expires_at) VALUES ($1, $2, $3)`, [sha256(token), userId, expiresAt.toISOString()]);
  await db.query(`DELETE FROM sessions WHERE expires_at < now()`);
  return { token, expiresAt };
}

export async function deleteSession(token: string) {
  const db = await getDb();
  await db.query(`DELETE FROM sessions WHERE token_hash = $1`, [sha256(token)]);
}

interface UserRow {
  id: string; username: string; full_name: string; role: Role;
  can_edit_price: boolean; can_discount: boolean; language: 'sw' | 'en' | null; theme?: unknown;
}

export function toActor(u: UserRow): Actor {
  return {
    id: u.id, username: u.username, fullName: u.full_name, role: u.role,
    canEditPrice: u.can_edit_price, canDiscount: u.can_discount, language: u.language, theme: u.theme ?? null,
  };
}

export async function actorFromToken(token: string | undefined | null): Promise<Actor | null> {
  if (!token || token.length > 200) return null;
  const db = await getDb();
  const u = await db.one<UserRow>(
    `SELECT u.id, u.username, u.full_name, u.role, u.can_edit_price, u.can_discount, u.language, u.theme
       FROM sessions s JOIN users u ON u.id = s.user_id
      WHERE s.token_hash = $1 AND s.expires_at > now() AND u.active AND u.password_hash IS NOT NULL`,
    [sha256(token)],
  );
  return u ? toActor(u) : null;
}

// ------------------------------------------------------------------ login throttling
// In-memory per-process limiter (5 failures / 15 minutes per username+IP).
const failures = new Map<string, { count: number; first: number }>();
const WINDOW = 15 * 60_000;

export function checkLoginThrottle(key: string) {
  const f = failures.get(key);
  if (f && Date.now() - f.first < WINDOW && f.count >= 5) {
    throw new AppError('RATE_LIMITED', 'err.tooManyAttempts', 'Too many attempts. Try again in 15 minutes.');
  }
}
export function recordLoginFailure(key: string) {
  const f = failures.get(key);
  if (!f || Date.now() - f.first >= WINDOW) failures.set(key, { count: 1, first: Date.now() });
  else f.count++;
}
export function clearLoginFailures(key: string) {
  failures.delete(key);
}

export async function login(username: string, password: string, ip = ''): Promise<{ actor: Actor; token: string; expiresAt: Date }> {
  const uname = String(username ?? '').trim().toLowerCase();
  const key = `${uname}|${ip}`;
  checkLoginThrottle(key);
  const db = await getDb();
  const u = await db.one<UserRow & { password_hash: string | null; active: boolean }>(
    `SELECT id, username, full_name, role, can_edit_price, can_discount, language, password_hash, active FROM users WHERE username = $1`,
    [uname],
  );
  const ok = await verifyPassword(String(password ?? ''), u?.password_hash ?? null);
  if (!u || !ok || !u.active) {
    recordLoginFailure(key);
    throw new AppError('UNAUTHENTICATED', 'err.badLogin', 'Incorrect username or password');
  }
  clearLoginFailures(key);
  const { token, expiresAt } = await createSession(u.id);
  return { actor: toActor(u), token, expiresAt };
}
