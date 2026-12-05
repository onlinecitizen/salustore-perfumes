# SALUSTORE PERFUMES — Store Management System

A bilingual (Kiswahili default, English) point-of-sale, inventory, customer-debt, expense and
reporting system for a perfume shop. Built with Next.js 16 (App Router), TypeScript, Tailwind CSS 4
and PostgreSQL. Currency is TZS; business dates use `Africa/Dar_es_Salaam`.

---

## Quick start (local / single machine)

```bash
npm install
npm run build
npm start            # http://localhost:3000
```

Or for development: `npm run dev`.

With no `DATABASE_URL`, the app uses an **embedded PostgreSQL** (PGlite — real Postgres compiled
to WebAssembly) stored on disk in `./.data/pglite`. Data is persistent across restarts. Migrations
run automatically on first start (or explicitly with `npm run migrate`).

> ⚠️ This project currently lives inside a OneDrive-synced folder. Do not let a sync client
> touch a live database directory. Set `PGLITE_DATA_DIR` to a non-synced folder (for example
> `C:\salustore-data`), or use a hosted Postgres via `DATABASE_URL`.

### First owner account

1. Open the app. While no users exist, it redirects to **/setup**.
2. Create the owner (username + password, 8+ characters). The setup page closes permanently
   once an owner exists.
3. For an internet-facing deployment, set `SETUP_TOKEN` *before* first start; the setup form
   then requires that token so nobody else can claim the store.

Alternatively, from the server console (also used to recover a lost owner password):

```bash
npm run create-owner -- --username amina --name "Amina Salum"   # prompts for password
# or non-interactive: OWNER_PASSWORD='…' npm run create-owner -- --username amina --name "Amina"
```

No default or hardcoded credentials exist anywhere.

### Inviting Mama and the employee

Owner → **Mipangilio / Settings → Watumiaji / Users → New user**. Choose the role:

| Role | Access |
|---|---|
| **Mmiliki / Owner** | Everything, including voids, undo, settings, users, backup/restore, clearing data |
| **Mama** | Read-only: dashboard, products, sales, customers, expenses, reports. CSV export only if the owner enables “Allow Mama to export CSV”. |
| **Mfanyakazi / Employee** | Point of sale, own sales and receipts, customer lookup/registration at checkout. Price changes are **denied by default** (per-user permission); discounts allowed by default (per-user permission). |

Give each person their username and a temporary password; they can change it from the sidebar
(“Badilisha nenosiri langu”). The owner can reset passwords and deactivate users at any time
(this also ends their sessions).

### Demo data (development only)

```bash
npm run seed:demo -- --yes-demo
```

Refuses to run in production or on a database that already has products. Demo records are
prefixed `[DEMO]` and demo users get random passwords printed once.

---

## Environment variables

Copy `.env.example` to `.env.local` (dev) or set them in your host.

| Variable | Purpose |
|---|---|
| `DATABASE_URL` | PostgreSQL connection string (Supabase or any Postgres). Empty = embedded PGlite. |
| `DATABASE_SSL` | `true` (default) for TLS; `false` for a local Postgres without TLS. |
| `DATABASE_POOL_MAX` | Connection pool size (default 5). |
| `PGLITE_DATA_DIR` | Embedded DB location (default `./.data/pglite`). |
| `SETUP_TOKEN` | Optional token required by the first-owner setup page. Recommended in production. |
| `SESSION_DAYS` | Session lifetime in days (default 14, max 90). |

---

## Deploying securely

**Recommended: Supabase (or any managed Postgres) + a Node host** (Vercel, Render, Fly.io, a VPS).

On **Vercel + Supabase** use Supabase's *Transaction pooler* connection string (port 6543) as
`DATABASE_URL`. Migrations are bundled with the app and run automatically on the first request.

1. Create a Supabase project. Copy the **database** connection string (Project Settings →
   Database → Connection string, *session pooler* or direct URI). You do **not** need the
   anon/publishable key or the service-role key — the browser never talks to the database.
2. Set `DATABASE_URL`, `DATABASE_SSL=true` and a long random `SETUP_TOKEN` in the host.
3. Run `npm run migrate` once (or let the first request run migrations).
4. Deploy (`npm run build && npm start`). Serve over **HTTPS only** — session cookies are
   `Secure`, `HttpOnly`, `SameSite=Lax` in production.
5. Open `/setup`, enter the token, create the owner, then remove/rotate `SETUP_TOKEN`.

Migration `002_row_level_security.sql` enables Row Level Security on every table with no
policies for Supabase’s `anon`/`authenticated` roles and revokes their privileges, so the
auto-generated Supabase REST/GraphQL APIs cannot read or write business data even with the
public key. Only the application server’s database role (the table owner) can.

Note: serverless hosts work with `DATABASE_URL`. The embedded PGlite mode needs a persistent
disk and a single server process; do not use it on serverless platforms.

**Backups in production:** use Settings → Backup regularly *and* your database provider’s
point-in-time backups.

---

## Architecture

```
src/
  app/                 Next.js routes (server components fetch, client views interact)
    (app)/             Authenticated shell: dashboard, pos, sales, products, inventory,
                       customers, expenses, reports, activity, settings
    receipt/[id]       Print-friendly receipt with WhatsApp/SMS share
    login, setup       Authentication
    api/rpc/[action]   Single JSON endpoint for all mutations/queries (see lib/rpc.ts)
    api/export/[kind]  CSV exports      api/backup  JSON backup download
    api/upload/*       Logo / product images (magic-byte validated, ≤1 MB, stored in DB)
  lib/
    db.ts              Driver abstraction: node-postgres (DATABASE_URL) or PGlite; migrations
    auth.ts            scrypt password hashing, hashed session tokens, login throttling
    rbac.ts            Role → permission matrix (single source of truth)
    services/*.ts      All business logic; every function checks permissions itself
    i18n/dictionary.ts All UI strings in Kiswahili + English
db/migrations/         SQL schema (001_init.sql, 002_row_level_security.sql)
tests/                 Vitest integration tests against real (in-memory) PostgreSQL
e2e/                   Playwright end-to-end tests (uses installed Google Chrome)
```

### Key design decisions

- **Server-enforced authorization.** Each service function calls `requirePerm(actor, …)`.
  Pages re-check on the server and redirect; navigation hiding is only convenience. Mutating
  requests must be same-origin (Origin/Sec-Fetch-Site check) in addition to SameSite cookies.
- **Money** is `BIGINT` whole shillings; multiplication/division goes through `BigInt` with
  half-up rounding. No floating point.
- **Inventory costing: perpetual weighted average.** Each product keeps `stock_qty` and
  `stock_value` (total cost on hand). Receiving blends the new cost in; a sale removes
  `round(stock_value × qty / stock_qty)` (or all remaining value when selling the last units, so
  value never drifts). The COGS is stored on each sale line, so later cost changes never alter
  historical profit. Inventory value on the dashboard = Σ `stock_value` (cost, not retail).
- **Append-only ledgers.** `stock_movements`, `payments`, `sale_items` cannot be updated or
  deleted, sales cannot be deleted and their financial columns are frozen (database triggers).
  The only bypass is the owner-confirmed purge inside the restore/clear transaction.
  Settings → System status verifies that every product’s cached stock equals its ledger.
- **Checkout** runs in one database transaction: product rows locked (`FOR UPDATE`, stable
  order), server revalidates stock/prices/permissions/discounts/payments, writes the sale,
  lines, ledger movements and payments. An `idempotency_key` (unique) makes retries and
  double-clicks return the original sale.
- **Discounts** are allocated across lines proportionally (largest-remainder, exact integers).
- **Debts are derived**, never stored: balance of a sale = total − Σ payments. Repayments are
  allocated to a chosen sale or oldest-first and can never exceed what is owed.
- **Voids** are reversals: stock returns at the exact recorded cost (once), collected money is
  refunded per method as negative payment rows, the receivable disappears, and the original
  sale stays. In reports a void is deducted in the period it happens, so closed periods never
  change.
- **Undo** (owner, last 7 days) uses compensating transactions (void, receipt reversal,
  repayment reversal, expense restore/revert, product edit revert) — never snapshot restores.
- **Backups** are versioned JSON (`schemaVersion: 1`). Restore validates structure, types,
  IDs, references, totals and ledger consistency, saves a safety backup, then replaces data in
  a single transaction (all-or-nothing). Users are merged (restored-only users are created
  inactive without passwords). The audit log is never overwritten.
- **Financial definitions** (Reports page states them too):
  Revenue = completed sales after discounts, net of voids, excluding debt repayments.
  Gross profit = Revenue − COGS. Net profit = Gross profit − expenses (by expense date).
  Inventory purchases are stock (balance sheet), not expenses.

### Database schema

`db/migrations/001_init.sql`: `stores` (settings, single row), `users`, `sessions`, `assets`,
`categories`, `products`, `inventory_receipts`, `stock_movements`, `customers`, `sales`,
`sale_items`, `customer_payments`, `payments`, `expenses`, `audit_events`, `backups`, plus
CHECK constraints (e.g. `total = subtotal − discount`, `line_total = line_subtotal − discount_alloc`,
non-negative stock, credit sales require a customer), foreign keys, indexes and the
append-only triggers.

---

## Tests

```bash
npm test             # Vitest: 50 integration/unit tests on in-memory PostgreSQL
npm run test:e2e     # Playwright: production build + fresh DB + installed Chrome (npm run build first)
npm run lint
npm run typecheck

# Run the same suites against a real PostgreSQL server (each test gets a fresh database):
DATABASE_SSL=false TEST_DATABASE_URL=postgres://postgres:pw@localhost:5432/postgres npm test
DATABASE_SSL=false E2E_DATABASE_URL=postgres://postgres:pw@localhost:5432/empty_db npm run test:e2e
```

---

## Known limitations

- **PDF**: “Save as PDF” uses the browser’s print dialog (reliable on all platforms) rather than a
  server-generated PDF.
- **WhatsApp/SMS** open the app with a prefilled message; nothing is sent automatically.
  Automatic SMS would need an SMS gateway account (e.g. Africa’s Talking) — not included.
- **Login throttling** is in-memory per server process; behind several instances use a shared
  store or your platform’s rate limiting.
- **Supabase Auth** is not used: authentication is implemented in the app (scrypt + hashed
  server-side sessions) so it works identically with the embedded database and any Postgres.
- Light theme only.
