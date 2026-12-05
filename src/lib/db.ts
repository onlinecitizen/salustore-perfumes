import fs from 'node:fs';
import path from 'node:path';

/**
 * Database access layer.
 *
 * - Production: any PostgreSQL (e.g. Supabase) via DATABASE_URL using node-postgres.
 * - Development / single machine: embedded PostgreSQL (PGlite, real Postgres
 *   compiled to WASM) persisted on disk at PGLITE_DATA_DIR.
 * - Tests: in-memory PGlite.
 *
 * Both drivers expose the same tiny interface. All money columns are BIGINT
 * whole shillings and are converted to JS numbers (exact up to 2^53).
 */

export type Row = Record<string, unknown>;

export interface Queryable {
  query<T = Row>(sql: string, params?: unknown[]): Promise<T[]>;
  one<T = Row>(sql: string, params?: unknown[]): Promise<T | null>;
  /** Run a multi-statement script without parameters. */
  exec(sql: string): Promise<void>;
}

export interface Db extends Queryable {
  tx<T>(fn: (q: Queryable) => Promise<T>): Promise<T>;
  close(): Promise<void>;
  driver: 'pglite' | 'pg';
}

const INT8 = 20;
const NUMERIC = 1700;
const DATE = 1082;
const TIMESTAMPTZ = 1184;

function toNumber(v: string | number | bigint | null): number | null {
  if (v === null) return null;
  const n = Number(v);
  if (!Number.isSafeInteger(n) && Number.isInteger(Number(v))) throw new Error('Integer out of safe range');
  return n;
}

export function pgTimestampToIso(v: string): string {
  // "2026-12-05 08:11:50.042+00" -> ISO 8601
  const s = v.replace(' ', 'T').replace(/([+-]\d\d)$/, '$1:00');
  return new Date(s).toISOString();
}

const parsers: Record<number, (v: string) => unknown> = {
  [INT8]: (v) => toNumber(v),
  [NUMERIC]: (v) => toNumber(v),
  [DATE]: (v) => v,
  [TIMESTAMPTZ]: (v) => pgTimestampToIso(v),
};

// ------------------------------------------------------------------ PGlite
async function createPglite(dataDir?: string): Promise<Db> {
  const { PGlite } = await import('@electric-sql/pglite');
  if (dataDir) fs.mkdirSync(dataDir, { recursive: true });
  const pg = dataDir ? new PGlite(dataDir) : new PGlite();
  await pg.waitReady;
  await pg.exec(`SET TIME ZONE 'UTC'`);

  type PgLike = {
    query: (sql: string, params?: unknown[], opts?: object) => Promise<{ rows: unknown[] }>;
    exec: (sql: string) => Promise<unknown>;
  };
  const wrap = (c: PgLike): Queryable => ({
    async query<T>(sql: string, params: unknown[] = []) {
      const res = await c.query(sql, params, { parsers });
      return res.rows as T[];
    },
    async one<T>(sql: string, params: unknown[] = []) {
      const res = await c.query(sql, params, { parsers });
      return (res.rows[0] as T) ?? null;
    },
    async exec(sql: string) {
      await c.exec(sql);
    },
  });
  const base = wrap(pg as unknown as PgLike);
  return {
    driver: 'pglite',
    ...base,
    tx: (fn) => pg.transaction((t) => fn(wrap(t as unknown as PgLike))),
    close: () => pg.close(),
  };
}

// ------------------------------------------------------------------ node-postgres
async function createPg(url: string): Promise<Db> {
  const pgmod = await import('pg');
  const pgLib = (pgmod.default ?? pgmod) as typeof import('pg');
  for (const [oid, fn] of Object.entries(parsers)) pgLib.types.setTypeParser(Number(oid), fn);
  const pool = new pgLib.Pool({
    connectionString: url,
    ssl: process.env.DATABASE_SSL === 'false' ? undefined : { rejectUnauthorized: false },
    max: Number(process.env.DATABASE_POOL_MAX ?? 5),
  });
  // No per-connection session settings: they are unreliable behind transaction poolers
  // (e.g. Supabase port 6543). Timestamps are parsed with their offset, whatever the server zone.
  type ClientLike = { query: (sql: string, params?: unknown[]) => Promise<{ rows: unknown[] }> };
  const wrap = (c: ClientLike): Queryable => ({
    async query<T>(sql: string, params: unknown[] = []) {
      return (await c.query(sql, params)).rows as T[];
    },
    async one<T>(sql: string, params: unknown[] = []) {
      return ((await c.query(sql, params)).rows[0] as T) ?? null;
    },
    async exec(sql: string) {
      await c.query(sql);
    },
  });
  return {
    driver: 'pg',
    ...wrap(pool),
    async tx(fn) {
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        const result = await fn(wrap(client));
        await client.query('COMMIT');
        return result;
      } catch (e) {
        await client.query('ROLLBACK').catch(() => undefined);
        throw e;
      } finally {
        client.release();
      }
    },
    close: () => pool.end(),
  };
}

// ------------------------------------------------------------------ migrations
function migrationsDir() {
  return path.join(/*turbopackIgnore: true*/ process.cwd(), 'db', 'migrations');
}

export async function migrate(db: Db): Promise<string[]> {
  await db.query(`CREATE TABLE IF NOT EXISTS schema_migrations (name TEXT PRIMARY KEY, applied_at TIMESTAMPTZ NOT NULL DEFAULT now())`);
  const files = fs.readdirSync(migrationsDir()).filter((f) => f.endsWith('.sql')).sort();
  const applied: string[] = [];
  for (const file of files) {
    const sql = fs.readFileSync(path.join(migrationsDir(), file), 'utf8');
    const did = await db.tx(async (q) => {
      if (db.driver === 'pg') await q.query('SELECT pg_advisory_xact_lock(7272001)');
      const done = await q.one(`SELECT name FROM schema_migrations WHERE name = $1`, [file]);
      if (done) return false;
      await q.exec(sql);
      await q.query(`INSERT INTO schema_migrations (name) VALUES ($1)`, [file]);
      return true;
    });
    if (did) applied.push(file);
  }
  return applied;
}

// ------------------------------------------------------------------ singleton
const g = globalThis as unknown as { __saluDb?: Promise<Db> };

export function createDb(opts: { url?: string; dataDir?: string; memory?: boolean } = {}): Promise<Db> {
  if (opts.url) return createPg(opts.url);
  return createPglite(opts.memory ? undefined : opts.dataDir);
}

export function getDb(): Promise<Db> {
  if (!g.__saluDb) {
    g.__saluDb = (async () => {
      const url = process.env.DATABASE_URL?.trim();
      const db = await createDb(url ? { url } : { dataDir: path.resolve(/*turbopackIgnore: true*/ process.env.PGLITE_DATA_DIR || './.data/pglite') });
      await migrate(db);
      return db;
    })();
    g.__saluDb.catch(() => {
      g.__saluDb = undefined;
    });
  }
  return g.__saluDb;
}

/** Test helper: replace the process-wide database. */
export function setDb(db: Db | undefined) {
  g.__saluDb = db ? Promise.resolve(db) : undefined;
}
