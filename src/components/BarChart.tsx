'use client';

import { useState } from 'react';
import { useFormat } from './ui';

/**
 * Single-series bar chart (validated color #6f3a7b on white). One series, so no
 * legend: the card title names it. Hover/focus shows a tooltip; an sr-only
 * table carries the same data for assistive tech.
 */
export function BarChart({ data, label }: { data: { label: string; sub?: string; value: number }[]; label: string }) {
  const f = useFormat();
  const [hover, setHover] = useState<number | null>(null);
  const max = Math.max(1, ...data.map((d) => d.value));
  const min = Math.min(0, ...data.map((d) => d.value));
  const span = max - min;
  const H = 160;
  const zeroY = (max / span) * H;
  const ticks = [max, max / 2].filter((v) => v > 0);

  return (
    <div className="relative">
      <div className="relative flex h-[184px] items-stretch gap-1.5 pl-14 sm:gap-3" role="img" aria-label={label}>
        {/* gridlines */}
        {ticks.map((v) => (
          <div key={v} className="pointer-events-none absolute left-14 right-0 border-t border-dashed border-plum-100" style={{ top: zeroY - (v / span) * H }}>
            <span className="num absolute -left-14 -top-2 w-12 text-right text-[10px] text-plum-500">{compact(v)}</span>
          </div>
        ))}
        <div className="pointer-events-none absolute left-14 right-0 border-t border-plum-200" style={{ top: zeroY }} />
        {data.map((d, i) => {
          const h = (Math.abs(d.value) / span) * H;
          const top = d.value >= 0 ? zeroY - h : zeroY;
          return (
            <button
              key={d.label}
              type="button"
              className="group relative flex-1 outline-none"
              style={{ height: H }}
              onMouseEnter={() => setHover(i)}
              onMouseLeave={() => setHover(null)}
              onFocus={() => setHover(i)}
              onBlur={() => setHover(null)}
              aria-label={`${d.label}: ${f.money(d.value)}`}
            >
              <span
                className={`absolute inset-x-[18%] transition-colors ${d.value >= 0 ? 'rounded-t' : 'rounded-b'} ${hover === i ? 'bg-plum-800' : 'bg-[#6f3a7b]'}`}
                style={{ top, height: Math.max(h, d.value !== 0 ? 2 : 0) }}
              />
              <span className="absolute -bottom-6 left-0 right-0 text-center text-[10px] font-medium text-plum-600">{d.sub ?? d.label}</span>
            </button>
          );
        })}
      </div>
      {hover !== null && (
        <div
          className="pointer-events-none absolute top-0 z-10 -translate-x-1/2 rounded-lg bg-plum-950 px-2.5 py-1.5 text-xs text-white shadow-lg"
          style={{ left: `calc(3.5rem + (100% - 3.5rem) * ${(hover + 0.5) / data.length})` }}
        >
          <div className="text-plum-200">{data[hover].label}</div>
          <div className="num font-semibold">{f.money(data[hover].value)}</div>
        </div>
      )}
      <table className="sr-only">
        <caption>{label}</caption>
        <tbody>
          {data.map((d) => (
            <tr key={d.label}><th>{d.label}</th><td>{f.money(d.value)}</td></tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function compact(n: number) {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(n >= 10_000_000 ? 0 : 1)}M`;
  if (n >= 1_000) return `${Math.round(n / 1_000)}k`;
  return String(Math.round(n));
}
