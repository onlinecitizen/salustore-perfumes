import { requirePage } from '@/lib/session';
import { getStore } from '@/lib/services/store';
import { listUsers } from '@/lib/services/users';
import { listBackups } from '@/lib/services/backup';
import { inventoryIntegrity } from '@/lib/services/products';
import { getDb } from '@/lib/db';
import pkg from '../../../../package.json';
import { SettingsView } from './SettingsView';

export const metadata = { title: 'Settings' };

export default async function SettingsPage() {
  const actor = await requirePage('settings.manage');
  const [store, users, backups, bad, db] = await Promise.all([getStore(), listUsers(actor), listBackups(actor), inventoryIntegrity(), getDb()]);
  return (
    <SettingsView store={store} users={users} backups={backups} meId={actor.id}
      system={{ version: pkg.version, driver: db.driver === 'pg' ? 'PostgreSQL (DATABASE_URL)' : 'Embedded PostgreSQL (PGlite)', mismatches: bad.length }} />
  );
}
