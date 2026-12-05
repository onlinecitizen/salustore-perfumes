'use client';

import { useState } from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { CalendarRange } from 'lucide-react';
import { useI18n } from './i18n';
import { Button, Input, Select, cx } from './ui';
import type { RangeInput, RangePreset } from '@/lib/dates';

const PRESETS: RangePreset[] = ['today', 'last7', 'month', 'year', 'selected_month', 'selected_year', 'custom', 'all'];

/** Date-range picker that writes to the URL so filters are shareable and server-rendered. */
export function RangeFilter({ value, label }: { value: RangeInput; label?: string }) {
  const { t } = useI18n();
  const router = useRouter();
  const pathname = usePathname();
  const sp = useSearchParams();
  const [preset, setPreset] = useState<RangePreset>(value.preset);
  const thisYear = new Date().getFullYear();
  const [month, setMonth] = useState(value.month ?? `${thisYear}-${String(new Date().getMonth() + 1).padStart(2, '0')}`);
  const [year, setYear] = useState(String(value.year ?? thisYear));
  const [start, setStart] = useState(value.start ?? '');
  const [end, setEnd] = useState(value.end ?? '');

  const apply = (p: RangePreset = preset) => {
    const q = new URLSearchParams(sp.toString());
    for (const k of ['preset', 'month', 'year', 'start', 'end']) q.delete(k);
    q.set('preset', p);
    if (p === 'selected_month') q.set('month', month);
    if (p === 'selected_year') q.set('year', year);
    if (p === 'custom') { q.set('start', start); q.set('end', end); }
    router.push(`${pathname}?${q.toString()}`);
  };
  const needsApply = preset === 'selected_month' || preset === 'selected_year' || preset === 'custom';

  return (
    <div className="flex flex-wrap items-end gap-2" data-testid="range-filter">
      <label className="flex flex-col gap-1">
        <span className="flex items-center gap-1 text-xs font-semibold text-plum-800"><CalendarRange className="size-3.5" />{label ?? t('rep.period')}</span>
        <Select
          value={preset}
          aria-label={t('rep.period')}
          className="w-44"
          onChange={(e) => {
            const p = e.target.value as RangePreset;
            setPreset(p);
            if (!['selected_month', 'selected_year', 'custom'].includes(p)) apply(p);
          }}
        >
          {PRESETS.map((p) => <option key={p} value={p}>{t(`rp.${p}`)}</option>)}
        </Select>
      </label>
      {preset === 'selected_month' && <Input type="month" value={month} onChange={(e) => setMonth(e.target.value)} className="w-40" aria-label={t('rep.month')} />}
      {preset === 'selected_year' && (
        <Input type="number" min={2000} max={2100} value={year} onChange={(e) => setYear(e.target.value)} className="w-28" aria-label={t('rep.year')} />
      )}
      {preset === 'custom' && (
        <>
          <Input type="date" value={start} onChange={(e) => setStart(e.target.value)} className="w-40" aria-label={t('c.from')} />
          <Input type="date" value={end} onChange={(e) => setEnd(e.target.value)} className="w-40" aria-label={t('c.to')} />
        </>
      )}
      {needsApply && <Button onClick={() => apply()} className={cx()} disabled={preset === 'custom' && (!start || !end)}>{t('rep.apply')}</Button>}
    </div>
  );
}

export function RangeLabel({ startDate, endDate }: { startDate: string | null; endDate: string | null }) {
  const { t, lang } = useI18n();
  if (!startDate) return <>{t('rp.all')}</>;
  const fmt = (d: string) => new Intl.DateTimeFormat(lang === 'sw' ? 'sw-TZ' : 'en-GB', { timeZone: 'UTC', day: 'numeric', month: 'short', year: 'numeric' }).format(new Date(d + 'T00:00:00Z'));
  return <>{startDate === endDate ? fmt(startDate) : `${fmt(startDate)} – ${fmt(endDate!)}`}</>;
}

/** Text search that writes ?q= to the URL (debounced). */
export function SearchParamInput({ placeholder, param = 'q' }: { placeholder: string; param?: string }) {
  const router = useRouter();
  const pathname = usePathname();
  const sp = useSearchParams();
  const [v, setV] = useState(sp.get(param) ?? '');
  const [timer, setTimer] = useState<ReturnType<typeof setTimeout> | null>(null);
  return (
    <Input
      value={v}
      placeholder={placeholder}
      aria-label={placeholder}
      className="w-full sm:w-64"
      onChange={(e) => {
        const val = e.target.value;
        setV(val);
        if (timer) clearTimeout(timer);
        setTimer(setTimeout(() => {
          const q = new URLSearchParams(sp.toString());
          if (val) q.set(param, val); else q.delete(param);
          router.replace(`${pathname}?${q.toString()}`);
        }, 300));
      }}
    />
  );
}
