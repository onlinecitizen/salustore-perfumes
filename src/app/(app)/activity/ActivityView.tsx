'use client';

import { useState } from 'react';
import { Undo2 } from 'lucide-react';
import { useI18n } from '@/components/i18n';
import { Badge, Button, Card, ConfirmDialog, PageHeader, useAction, useFormat } from '@/components/ui';
import { DataTable, type Column } from '@/components/DataTable';
import { SearchParamInput } from '@/components/RangeFilter';
import { rpc } from '@/lib/client';
import type { AuditRow } from '@/lib/services/activity';

export function ActivityView({ rows }: { rows: AuditRow[] }) {
  const { t, lang } = useI18n();
  const f = useFormat();
  const { run, pending } = useAction();
  const [undo, setUndo] = useState<AuditRow | null>(null);
  const cols: Column<AuditRow>[] = [
    { key: 'when', header: t('c.date'), cell: (r) => f.dateTime(r.created_at), mobile: 'sub' },
    { key: 'what', header: t('c.description'), cell: (r) => r.summary, mobile: 'title' },
    { key: 'action', header: t('c.actions'), cell: (r) => <code className="text-xs text-plum-600">{r.action}</code>, mobile: 'detail' },
    { key: 'who', header: t('c.by'), cell: (r) => r.actor_name ?? '—', mobile: 'sub' },
    {
      key: 'undo', header: '', align: 'right', mobile: 'value',
      cell: (r) => r.undone_at ? <Badge tone="gray">{t('act.undone')}</Badge> : r.undoable ? <Button size="sm" variant="secondary" onClick={() => setUndo(r)}><Undo2 className="size-3.5" />{t('act.undo')}</Button> : null,
    },
  ];
  return (
    <div className="animate-in">
      <PageHeader title={t('act.title')} subtitle={t('act.window')} />
      <Card>
        <div className="border-b border-plum-100 p-4"><SearchParamInput placeholder={t('c.search')} /></div>
        <DataTable rows={rows} columns={cols} rowKey={(r) => String(r.id)} empty={t('c.noResults')} />
      </Card>
      <ConfirmDialog open={!!undo} onClose={() => setUndo(null)} danger title={t('act.undo')} message={<><b>{undo?.summary}</b><br />{t('act.undoConfirm')}</>} pending={pending}
        onConfirm={async () => { const r = await run(() => rpc('activity.undo', { id: undo!.id }, lang)); if (r !== undefined) setUndo(null); }} />
    </div>
  );
}
