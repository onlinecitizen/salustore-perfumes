import type { RangeInput, RangePreset } from './dates';

const PRESETS: RangePreset[] = ['today', 'last7', 'month', 'year', 'selected_month', 'selected_year', 'custom', 'all'];

/** Read a date range from URL search params. */
export function rangeFromParams(sp: Record<string, string | string[] | undefined>, fallback: RangePreset = 'month'): RangeInput {
  const g = (k: string) => (Array.isArray(sp[k]) ? sp[k]![0] : (sp[k] as string | undefined));
  const preset = (PRESETS.includes(g('preset') as RangePreset) ? g('preset') : fallback) as RangePreset;
  return { preset, month: g('month'), year: g('year') ? Number(g('year')) : undefined, start: g('start'), end: g('end') };
}

export function rangeToQuery(r: RangeInput): string {
  const p = new URLSearchParams({ preset: r.preset });
  if (r.preset === 'selected_month' && r.month) p.set('month', r.month);
  if (r.preset === 'selected_year' && r.year) p.set('year', String(r.year));
  if (r.preset === 'custom') {
    if (r.start) p.set('start', r.start);
    if (r.end) p.set('end', r.end);
  }
  return p.toString();
}
