import { describe, expect, it } from 'vitest';
import { allocateProportionally, mulDivRound, percentOf, weightedAverageCost } from '@/lib/money';
import { resolveRange, localDate } from '@/lib/dates';
import { toCsv } from '@/lib/services/exports';
import { dict, LANGS } from '@/lib/i18n/dictionary';
import { can } from '@/lib/rbac';

describe('money', () => {
  it('allocates discounts proportionally and exactly', () => {
    const parts = allocateProportionally(1000, [30000, 20000, 10000]);
    expect(parts).toEqual([500, 333, 167]);
    expect(parts.reduce((a, b) => a + b)).toBe(1000);
    const odd = allocateProportionally(7, [1, 1, 1]);
    expect(odd.reduce((a, b) => a + b)).toBe(7);
  });
  it('never allocates more than a line when discount <= subtotal', () => {
    const w = [1, 1, 99998];
    const parts = allocateProportionally(100000, w);
    parts.forEach((p, i) => expect(p).toBeLessThanOrEqual(w[i]));
  });
  it('computes weighted average COGS without drift', () => {
    // 3 units worth 100 -> sell 1, 1, 1
    let q = 3, v = 100;
    const costs: number[] = [];
    for (let i = 0; i < 3; i++) {
      const c = weightedAverageCost(q, v, 1);
      costs.push(c); q -= 1; v -= c;
    }
    expect(costs.reduce((a, b) => a + b)).toBe(100);
    expect(v).toBe(0);
  });
  it('rounds half up with big numbers', () => {
    expect(mulDivRound(5_000_000_000, 3_000_000, 1_000_000)).toBe(15_000_000_000); // intermediate exceeds 2^53
    expect(percentOf(10001, 1050)).toBe(1050); // 10.5% of 10001 = 1050.105
  });
});

describe('dates (Africa/Dar_es_Salaam, UTC+3)', () => {
  const tz = 'Africa/Dar_es_Salaam';
  it('today starts at local midnight', () => {
    const now = new Date('2026-03-10T22:30:00Z'); // already 11 Mar 01:30 local
    const r = resolveRange({ preset: 'today' }, tz, now);
    expect(r.startDate).toBe('2026-03-11');
    expect(r.from).toBe('2026-03-10T21:00:00.000Z');
    expect(r.to).toBe('2026-03-11T21:00:00.000Z');
  });
  it('months, years, custom and last7 ranges', () => {
    const now = new Date('2026-12-31T20:59:59Z'); // 23:59:59 local, 31 Dec
    expect(resolveRange({ preset: 'month' }, tz, now)).toMatchObject({ startDate: '2026-12-01', endDate: '2026-12-31', to: '2026-12-31T21:00:00.000Z' });
    expect(resolveRange({ preset: 'year' }, tz, now).from).toBe('2025-12-31T21:00:00.000Z');
    expect(resolveRange({ preset: 'last7' }, tz, now).startDate).toBe('2026-12-25');
    expect(resolveRange({ preset: 'selected_month', month: '2024-02' }, tz).endDate).toBe('2024-02-29');
    expect(resolveRange({ preset: 'custom', start: '2026-01-05', end: '2026-01-05' }, tz)).toMatchObject({ from: '2026-01-04T21:00:00.000Z', to: '2026-01-05T21:00:00.000Z' });
    expect(() => resolveRange({ preset: 'custom', start: '2026-02-30', end: '2026-03-01' }, tz)).toThrow();
    expect(() => resolveRange({ preset: 'custom', start: '2026-03-02', end: '2026-03-01' }, tz)).toThrow();
    expect(resolveRange({ preset: 'all' }, tz).from).toBeNull();
  });
  it('localDate converts instants to the store calendar date', () => {
    expect(localDate('2026-05-01T20:59:59Z', tz)).toBe('2026-05-01');
    expect(localDate('2026-05-01T21:00:00Z', tz)).toBe('2026-05-02');
  });
});

describe('csv', () => {
  it('escapes, adds BOM and blocks formula injection', () => {
    const csv = toCsv(['a', 'b'], [['x,y', '=SUM(A1)'], [-5, 'line\nbreak'], ['Ndugu "Juma"', null]]);
    expect(csv.startsWith('﻿')).toBe(true);
    expect(csv).toContain('"x,y",\'=SUM(A1)');
    expect(csv).toContain('-5,"line\nbreak"');
    expect(csv).toContain('"Ndugu ""Juma""",');
    expect(csv.endsWith('\r\n')).toBe(true);
  });
});

describe('i18n dictionary', () => {
  it('has Swahili and English for every key', () => {
    expect(LANGS).toEqual(['sw', 'en']);
    for (const [k, v] of Object.entries(dict)) {
      expect(v.sw, k).toBeTruthy();
      expect(v.en, k).toBeTruthy();
    }
  });
});

describe('permission matrix', () => {
  const base = { id: 'x', username: 'x', fullName: 'x', canEditPrice: false, canDiscount: true, language: null };
  const owner = { ...base, role: 'owner' as const };
  const mama = { ...base, role: 'mama' as const };
  const emp = { ...base, role: 'employee' as const };
  it('employee: sales workflow only', () => {
    expect(can(emp, 'pos.use')).toBe(true);
    for (const p of ['dashboard.view', 'expenses.view', 'reports.view', 'products.write', 'backup.manage', 'settings.manage', 'sales.void', 'customers.view', 'export.csv'] as const) {
      expect(can(emp, p), p).toBe(false);
    }
  });
  it('mama: read only', () => {
    for (const p of ['dashboard.view', 'products.view', 'sales.view_all', 'customers.view', 'expenses.view', 'reports.view'] as const) expect(can(mama, p)).toBe(true);
    for (const p of ['pos.use', 'products.write', 'inventory.write', 'expenses.write', 'debts.collect', 'sales.void', 'backup.manage', 'settings.manage', 'users.manage', 'undo'] as const) {
      expect(can(mama, p), p).toBe(false);
    }
    expect(can(mama, 'export.csv')).toBe(false);
    expect(can(mama, 'export.csv', { mamaCanExport: true })).toBe(true);
  });
  it('owner: everything', () => {
    expect(can(owner, 'backup.manage')).toBe(true);
    expect(can(null, 'pos.use')).toBe(false);
  });
});
