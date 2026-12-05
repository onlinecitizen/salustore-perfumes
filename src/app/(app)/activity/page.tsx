import { requirePage } from '@/lib/session';
import { listActivity } from '@/lib/services/activity';
import { ActivityView } from './ActivityView';

export const metadata = { title: 'Activity' };

export default async function ActivityPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const actor = await requirePage('audit.view');
  const sp = await searchParams;
  const rows = await listActivity(actor, { q: sp.q?.slice(0, 100) || undefined, limit: 300 });
  return <ActivityView rows={rows} />;
}
