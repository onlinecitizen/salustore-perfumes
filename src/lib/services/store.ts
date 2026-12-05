import { z } from 'zod';
import { getDb, type Queryable } from '../db';
import { requirePerm, type Actor } from '../rbac';
import { parse, optText } from '../validation';
import { audit } from '../audit';
import { invalid } from '../errors';
import { themeSchema } from '../theme';

export interface Store {
  name: string;
  phone: string | null;
  email: string | null;
  address: string | null;
  logo_asset_id: string | null;
  default_language: 'sw' | 'en';
  currency: string;
  timezone: string;
  receipt_footer: string;
  receipt_width: '58mm' | '80mm' | 'a4';
  low_stock_default: number;
  mama_can_export: boolean;
  theme: unknown;
  updated_at: string;
}

/** Public-safe store info (no auth): used for branding and timezone. */
export async function getStore(q?: Queryable): Promise<Store> {
  const db = q ?? (await getDb());
  return (await db.one<Store>(`SELECT * FROM stores WHERE id = 1`))!;
}

const storeSchema = z.object({
  name: z.string().trim().min(1).max(120),
  phone: optText(40),
  email: optText(120),
  address: optText(200),
  default_language: z.enum(['sw', 'en']),
  currency: z.string().regex(/^[A-Z]{3}$/),
  timezone: z.string().min(1).max(64),
  receipt_footer: z.string().trim().max(300),
  receipt_width: z.enum(['58mm', '80mm', 'a4']),
  low_stock_default: z.number().int().min(0).max(100000),
  mama_can_export: z.boolean(),
});

export async function updateStore(actor: Actor | null, input: unknown) {
  requirePerm(actor, 'settings.manage');
  const v = parse(storeSchema, input);
  try {
    new Intl.DateTimeFormat('en', { timeZone: v.timezone });
  } catch {
    throw invalid('err.invalidTimezone', 'Unknown timezone');
  }
  const db = await getDb();
  return db.tx(async (q) => {
    const before = await getStore(q);
    await q.query(
      `UPDATE stores SET name=$1, phone=$2, email=$3, address=$4, default_language=$5, currency=$6, timezone=$7,
         receipt_footer=$8, receipt_width=$9, low_stock_default=$10, mama_can_export=$11, updated_at=now() WHERE id=1`,
      [v.name, v.phone, v.email, v.address, v.default_language, v.currency, v.timezone, v.receipt_footer, v.receipt_width, v.low_stock_default, v.mama_can_export],
    );
    await audit(q, actor, 'settings.updated', 'store', '1', 'Store settings updated', { before, after: v });
    return getStore(q);
  });
}

/** Owner: the default look for everyone who has not chosen their own. */
export async function setStoreTheme(actor: Actor | null, input: unknown) {
  const a = requirePerm(actor, 'settings.manage');
  const t = parse(themeSchema, input);
  const db = await getDb();
  return db.tx(async (q) => {
    await q.query(`UPDATE stores SET theme = $1, updated_at = now() WHERE id = 1`, [JSON.stringify(t)]);
    await audit(q, a, 'settings.theme', 'store', '1', `Store theme set to ${t.preset}`, t);
    return t;
  });
}

// ------------------------------------------------------------------ images
const MAX_IMAGE = 1024 * 1024;

/** Detect image type from magic bytes; never trust the client-provided type. */
export function sniffImage(buf: Uint8Array): 'image/png' | 'image/jpeg' | 'image/webp' | null {
  if (buf.length > 8 && buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) return 'image/png';
  if (buf.length > 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'image/jpeg';
  if (buf.length > 12 && String.fromCharCode(...buf.slice(0, 4)) === 'RIFF' && String.fromCharCode(...buf.slice(8, 12)) === 'WEBP') return 'image/webp';
  return null;
}

export async function saveImage(q: Queryable, actor: Actor, buf: Uint8Array): Promise<string> {
  if (buf.length === 0 || buf.length > MAX_IMAGE) throw invalid('err.imageTooLarge', 'Image must be 1 MB or smaller');
  const mime = sniffImage(buf);
  if (!mime) throw invalid('err.imageType', 'Only PNG, JPEG or WebP images are allowed');
  const row = await q.one<{ id: string }>(
    `INSERT INTO assets (mime, bytes, size, created_by) VALUES ($1, $2, $3, $4) RETURNING id`,
    [mime, Buffer.from(buf), buf.length, actor.id],
  );
  return row!.id;
}

export async function setLogo(actor: Actor | null, buf: Uint8Array | null) {
  const a = requirePerm(actor, 'settings.manage');
  const db = await getDb();
  return db.tx(async (q) => {
    const id = buf ? await saveImage(q, a, buf) : null;
    await q.query(`UPDATE stores SET logo_asset_id = $1, updated_at = now() WHERE id = 1`, [id]);
    await audit(q, a, 'settings.logo', 'store', '1', id ? 'Logo uploaded' : 'Logo removed');
    return id;
  });
}

export async function getAsset(id: string): Promise<{ mime: string; bytes: Uint8Array } | null> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  const db = await getDb();
  return db.one(`SELECT mime, bytes FROM assets WHERE id = $1`, [id]);
}
