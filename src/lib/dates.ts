/**
 * Business dates are computed in the store timezone (default
 * Africa/Dar_es_Salaam). Ranges are half-open: [from, to).
 */

export const DEFAULT_TZ = 'Africa/Dar_es_Salaam';

function partsInZone(d: Date, tz: string) {
  const f = new Intl.DateTimeFormat('en-CA', {
    timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
  });
  const p: Record<string, number> = {};
  for (const { type, value } of f.formatToParts(d)) if (type !== 'literal') p[type] = Number(value);
  return p as { year: number; month: number; day: number; hour: number; minute: number; second: number };
}

/** Offset (ms) of tz from UTC at instant d. */
function tzOffset(d: Date, tz: string): number {
  const p = partsInZone(d, tz);
  const asUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
  return asUtc - Math.floor(d.getTime() / 1000) * 1000;
}

/** UTC instant of local midnight on y-m-d in tz. Month/day may overflow (handled by Date.UTC). */
export function zonedMidnight(y: number, m: number, d: number, tz: string): Date {
  const guess = Date.UTC(y, m - 1, d);
  let t = guess - tzOffset(new Date(guess), tz);
  t = guess - tzOffset(new Date(t), tz);
  return new Date(t);
}

export function todayParts(tz: string, now = new Date()) {
  const p = partsInZone(now, tz);
  return { y: p.year, m: p.month, d: p.day };
}

export function ymd(y: number, m: number, d: number): string {
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.toISOString().slice(0, 10);
}

/** Local calendar date (YYYY-MM-DD) of an instant in tz. */
export function localDate(iso: string | Date, tz: string): string {
  const p = partsInZone(typeof iso === 'string' ? new Date(iso) : iso, tz);
  return ymd(p.year, p.month, p.day);
}

export function parseYmd(s: string): { y: number; m: number; d: number } {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  if (!m) throw new Error('invalid date');
  const y = Number(m[1]), mo = Number(m[2]), d = Number(m[3]);
  const check = new Date(Date.UTC(y, mo - 1, d));
  if (check.getUTCMonth() !== mo - 1 || check.getUTCDate() !== d) throw new Error('invalid date');
  return { y, m: mo, d };
}

export type RangePreset = 'today' | 'last7' | 'month' | 'year' | 'selected_month' | 'selected_year' | 'custom' | 'all';

export interface RangeInput {
  preset: RangePreset;
  month?: string; // YYYY-MM
  year?: number;
  start?: string; // YYYY-MM-DD
  end?: string; // YYYY-MM-DD (inclusive)
}

export interface ResolvedRange {
  preset: RangePreset;
  /** Inclusive first local date, or null for unbounded. */
  startDate: string | null;
  /** Inclusive last local date, or null for unbounded. */
  endDate: string | null;
  /** UTC instants, half-open. null = unbounded. */
  from: string | null;
  to: string | null;
}

export function resolveRange(input: RangeInput, tz: string = DEFAULT_TZ, now = new Date()): ResolvedRange {
  const t = todayParts(tz, now);
  const build = (s: { y: number; m: number; d: number }, eExclusive: { y: number; m: number; d: number }): ResolvedRange => {
    const from = zonedMidnight(s.y, s.m, s.d, tz);
    const to = zonedMidnight(eExclusive.y, eExclusive.m, eExclusive.d, tz);
    const endIncl = new Date(Date.UTC(eExclusive.y, eExclusive.m - 1, eExclusive.d - 1));
    return {
      preset: input.preset,
      startDate: ymd(s.y, s.m, s.d),
      endDate: endIncl.toISOString().slice(0, 10),
      from: from.toISOString(),
      to: to.toISOString(),
    };
  };
  switch (input.preset) {
    case 'today':
      return build(t, { ...t, d: t.d + 1 });
    case 'last7':
      return build({ ...t, d: t.d - 6 }, { ...t, d: t.d + 1 });
    case 'month':
      return build({ y: t.y, m: t.m, d: 1 }, { y: t.y, m: t.m + 1, d: 1 });
    case 'year':
      return build({ y: t.y, m: 1, d: 1 }, { y: t.y + 1, m: 1, d: 1 });
    case 'selected_month': {
      const mm = /^(\d{4})-(\d{2})$/.exec(input.month ?? '');
      if (!mm || Number(mm[2]) < 1 || Number(mm[2]) > 12) throw new Error('invalid month');
      const y = Number(mm[1]), m = Number(mm[2]);
      return build({ y, m, d: 1 }, { y, m: m + 1, d: 1 });
    }
    case 'selected_year': {
      const y = Number(input.year);
      if (!Number.isInteger(y) || y < 2000 || y > 2100) throw new Error('invalid year');
      return build({ y, m: 1, d: 1 }, { y: y + 1, m: 1, d: 1 });
    }
    case 'custom': {
      const s = parseYmd(input.start ?? '');
      const e = parseYmd(input.end ?? '');
      if (ymd(s.y, s.m, s.d) > ymd(e.y, e.m, e.d)) throw new Error('start after end');
      return build(s, { ...e, d: e.d + 1 });
    }
    case 'all':
      return { preset: 'all', startDate: null, endDate: null, from: null, to: null };
  }
}

/** Day-after for inclusive end dates (used for DATE columns). */
export function nextDay(date: string): string {
  const { y, m, d } = parseYmd(date);
  return ymd(y, m, d + 1);
}

export function formatDateTime(iso: string, lang: 'sw' | 'en', tz: string = DEFAULT_TZ): string {
  return new Intl.DateTimeFormat(lang === 'sw' ? 'sw-TZ' : 'en-GB', {
    timeZone: tz, day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).format(new Date(iso));
}

export function formatDate(date: string, lang: 'sw' | 'en'): string {
  const { y, m, d } = parseYmd(date);
  return new Intl.DateTimeFormat(lang === 'sw' ? 'sw-TZ' : 'en-GB', { timeZone: 'UTC', day: '2-digit', month: 'short', year: 'numeric' })
    .format(new Date(Date.UTC(y, m - 1, d)));
}
