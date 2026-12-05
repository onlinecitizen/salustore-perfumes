import './env';
import readline from 'node:readline/promises';
import { getDb } from '../src/lib/db';
import { hashPassword, validatePasswordStrength } from '../src/lib/auth';

/**
 * Create (or recover) an owner account from the server console.
 *   npm run create-owner -- --username amina --name "Amina Salum"
 * The password is read from OWNER_PASSWORD or prompted for. Nothing is hardcoded.
 */
(async () => {
  const arg = (k: string) => {
    const i = process.argv.indexOf(`--${k}`);
    return i > -1 ? process.argv[i + 1] : undefined;
  };
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  const username = (arg('username') ?? (await rl.question('Username: '))).trim().toLowerCase();
  const fullName = (arg('name') ?? (await rl.question('Full name: '))).trim();
  const password = process.env.OWNER_PASSWORD ?? (await rl.question('Password (min 8 chars): '));
  rl.close();
  if (!/^[a-z0-9._-]{3,32}$/.test(username)) throw new Error('Username must be 3–32 chars: a-z 0-9 . _ -');
  if (!fullName) throw new Error('Full name required');
  validatePasswordStrength(password);
  const db = await getDb();
  const hash = await hashPassword(password);
  await db.tx(async (q) => {
    const existing = await q.one<{ id: string }>(`SELECT id FROM users WHERE username=$1`, [username]);
    if (existing) {
      await q.query(`UPDATE users SET role='owner', active=TRUE, password_hash=$2, full_name=$3, updated_at=now() WHERE id=$1`, [existing.id, hash, fullName]);
      await q.query(`DELETE FROM sessions WHERE user_id=$1`, [existing.id]);
    } else {
      await q.query(`INSERT INTO users (username, full_name, role, password_hash) VALUES ($1,$2,'owner',$3)`, [username, fullName, hash]);
    }
    await q.query(`INSERT INTO audit_events (action, entity_type, entity_id, summary) VALUES ('user.cli_owner','user',$1,$2)`, [username, `Owner ${username} set via server console`]);
  });
  console.log(`Owner account "${username}" is ready. Sign in at /login.`);
  await db.close();
})().catch((e) => {
  console.error(e.message ?? e);
  process.exit(1);
});
