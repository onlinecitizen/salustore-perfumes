'use client';

import Link from 'next/link';
import { cx, EmptyState } from './ui';

export interface Column<T> {
  key: string;
  header: React.ReactNode;
  cell: (row: T) => React.ReactNode;
  align?: 'left' | 'right';
  /** How the column appears in the mobile card: title, subtitle, right-hand value, a labelled detail, or hidden. */
  mobile?: 'title' | 'sub' | 'value' | 'detail' | 'hidden';
  className?: string;
}

/** A table on wide screens and a stack of cards on phones (no horizontal overflow). */
export function DataTable<T>({ rows, columns, rowKey, href, empty, footer, testId }: {
  rows: T[]; columns: Column<T>[]; rowKey: (r: T) => string; href?: (r: T) => string; empty?: React.ReactNode; footer?: React.ReactNode; testId?: string;
}) {
  if (rows.length === 0) return <EmptyState title={empty ?? '—'} />;
  const title = columns.filter((c) => c.mobile === 'title');
  const sub = columns.filter((c) => c.mobile === 'sub');
  const value = columns.filter((c) => c.mobile === 'value');
  const detail = columns.filter((c) => c.mobile === 'detail');
  return (
    <div data-testid={testId}>
      <div className="hidden overflow-x-auto md:block">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-plum-100 bg-plum-50/50 text-left text-xs font-semibold uppercase tracking-wide text-plum-600">
              {columns.map((c) => (
                <th key={c.key} scope="col" className={cx('whitespace-nowrap px-4 py-2.5', c.align === 'right' && 'text-right', c.className)}>{c.header}</th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-plum-50">
            {rows.map((r) => (
              <tr key={rowKey(r)} className={cx('transition-colors', href && 'hover:bg-plum-50/60')}>
                {columns.map((c, i) => (
                  <td key={c.key} className={cx('px-4 py-2.5 align-middle', c.align === 'right' && 'text-right', c.className)}>
                    {href && i === 0 ? <Link href={href(r)} className="font-semibold text-plum-900 hover:underline">{c.cell(r)}</Link> : c.cell(r)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
          {footer && <tfoot className="border-t border-plum-100 bg-plum-50/40 font-semibold">{footer}</tfoot>}
        </table>
      </div>
      <ul className="divide-y divide-plum-50 md:hidden">
        {rows.map((r) => {
          const body = (
            <div className="flex flex-col gap-1.5 px-4 py-3">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="truncate text-sm font-semibold text-plum-950">{title.map((c) => <span key={c.key}>{c.cell(r)} </span>)}</div>
                  {sub.length > 0 && <div className="text-xs text-plum-600">{sub.map((c, i) => <span key={c.key}>{i > 0 && ' · '}{c.cell(r)}</span>)}</div>}
                </div>
                <div className="flex shrink-0 flex-col items-end gap-1 text-sm">{value.map((c) => <div key={c.key}>{c.cell(r)}</div>)}</div>
              </div>
              {detail.length > 0 && (
                <dl className="grid grid-cols-2 gap-x-3 gap-y-0.5 text-xs">
                  {detail.map((c) => (
                    <div key={c.key} className="flex justify-between gap-2"><dt className="text-plum-500">{c.header}</dt><dd className="text-right text-plum-900">{c.cell(r)}</dd></div>
                  ))}
                </dl>
              )}
            </div>
          );
          return <li key={rowKey(r)}>{href ? <Link href={href(r)} className="block hover:bg-plum-50/60">{body}</Link> : body}</li>;
        })}
      </ul>
    </div>
  );
}
