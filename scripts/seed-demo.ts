import './env';
import crypto from 'node:crypto';
import { getDb } from '../src/lib/db';
import { hashPassword } from '../src/lib/auth';
import { createProduct, receiveStock } from '../src/lib/services/products';
import { checkout } from '../src/lib/services/sales';
import { createCustomer, recordRepayment } from '../src/lib/services/customers';
import { createExpense } from '../src/lib/services/expenses';
import { toActor } from '../src/lib/auth';
import { localDate } from '../src/lib/dates';

/**
 * DEMO DATA — development only. Refuses to run in production or on a
 * database that already has products. Demo users get random passwords that
 * are printed once.  Usage: npm run seed:demo -- --yes-demo
 */
(async () => {
  if (process.env.NODE_ENV === 'production') throw new Error('Refusing to seed demo data in production.');
  if (!process.argv.includes('--yes-demo')) throw new Error('Pass --yes-demo to confirm you want DEMO data.');
  const db = await getDb();
  const n = await db.one<{ n: number }>(`SELECT COUNT(*)::bigint n FROM products`);
  if (n!.n > 0) throw new Error('Database already has products; demo seed only runs on an empty database.');

  const pw = () => crypto.randomBytes(6).toString('base64url');
  const creds: [string, string, string][] = [];
  const mkUser = async (username: string, name: string, role: string) => {
    const existing = await db.one<{ id: string }>(`SELECT id FROM users WHERE username=$1`, [username]);
    const p = pw();
    const h = await hashPassword(p);
    const row = existing
      ? await db.one(`UPDATE users SET password_hash=$2 WHERE id=$1 RETURNING id, username, full_name, role, can_edit_price, can_discount, language`, [existing.id, h])
      : await db.one(`INSERT INTO users (username, full_name, role, password_hash) VALUES ($1,$2,$3,$4) RETURNING id, username, full_name, role, can_edit_price, can_discount, language`, [username, name, role, h]);
    creds.push([username, role, p]);
    return toActor(row as unknown as Parameters<typeof toActor>[0]);
  };
  const owner = await mkUser('demo-owner', 'Demo Owner', 'owner');
  await mkUser('demo-mama', 'Demo Mama', 'mama');
  const emp = await mkUser('demo-employee', 'Demo Employee', 'employee');

  const items: [string, string, number, number, number, number][] = [
    ['Oud Al Layl', 'oud', 30, 85000, 8, 42000],
    ['Amber Royale', 'unisex', 50, 65000, 12, 30000],
    ['Rose Musk', 'women', 100, 55000, 15, 24000],
    ['Velvet Noir', 'men', 100, 72000, 10, 33000],
    ['Jasmine Dew', 'women', 50, 38000, 4, 16000],
    ['Cedar Sport', 'men', 100, 45000, 20, 19000],
    ['Musk Al Tahara', 'body_oil', 12, 12000, 40, 4500],
    ['Sandal Attar', 'oud', 12, 25000, 3, 11000],
  ];
  const products = [];
  for (const [name, category, ml, price, qty, cost] of items) {
    products.push(await createProduct(owner, { name: `[DEMO] ${name}`, category, volume_ml: ml, price, opening_qty: qty, opening_unit_cost: cost, low_stock_threshold: 5 }));
  }
  await receiveStock(owner, { productId: products[1].id, quantity: 6, unitCost: 33000, supplierRef: 'DEMO-INV-001' });
  const c1 = await createCustomer(owner, { name: '[DEMO] Mwanaisha Juma', phone: '0700 000 001' });
  const c2 = await createCustomer(owner, { name: '[DEMO] Baraka Mushi', phone: '0700 000 002' });
  const key = () => crypto.randomUUID();
  await checkout(emp, { idempotencyKey: key(), items: [{ productId: products[0].id, quantity: 1 }, { productId: products[6].id, quantity: 2 }], payments: [{ method: 'cash', amount: 109000 }], cashTendered: 110000 });
  await checkout(emp, { idempotencyKey: key(), items: [{ productId: products[2].id, quantity: 1 }], payments: [{ method: 'mpesa', amount: 55000 }], customerId: c2.id });
  await checkout(owner, { idempotencyKey: key(), items: [{ productId: products[3].id, quantity: 2 }], discount: { type: 'percent', value: 1000 }, payments: [{ method: 'bank', amount: 129600 }] });
  await checkout(emp, { idempotencyKey: key(), customerId: c1.id, items: [{ productId: products[1].id, quantity: 1 }], payments: [{ method: 'cash', amount: 20000 }], credit: true });
  await recordRepayment(owner, { customerId: c1.id, amount: 15000, method: 'tigopesa', reference: 'DEMO' });
  await createExpense(owner, { description: '[DEMO] Kodi ya duka', category: 'rent', amount: 400000, expense_date: localDate(new Date(), 'Africa/Dar_es_Salaam') });
  await createExpense(owner, { description: '[DEMO] Vifungashio', category: 'packaging', amount: 35000, expense_date: localDate(new Date(), 'Africa/Dar_es_Salaam') });

  console.log('\nDEMO DATA created. Demo accounts (development only — change or delete before real use):');
  for (const [u, r, p] of creds) console.log(`  ${u.padEnd(14)} ${r.padEnd(9)} password: ${p}`);
  await db.close();
})().catch((e) => {
  console.error(e.message ?? e);
  process.exit(1);
});
