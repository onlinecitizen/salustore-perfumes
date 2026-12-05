import './env';
import { getDb } from '../src/lib/db';

(async () => {
  const db = await getDb(); // runs pending migrations
  const rows = await db.query<{ name: string; applied_at: string }>(`SELECT name, applied_at FROM schema_migrations ORDER BY name`);
  console.log(`Database: ${db.driver}`);
  for (const r of rows) console.log(`  ✓ ${r.name}  (${r.applied_at})`);
  await db.close();
})().catch((e) => {
  console.error('Migration failed:', e);
  process.exit(1);
});
