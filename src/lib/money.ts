/**
 * Money is always an integer number of Tanzanian shillings. Products of two
 * amounts can exceed 2^53, so multiplications/divisions go through BigInt.
 */

export function assertMoney(n: number, field = 'amount'): number {
  if (!Number.isSafeInteger(n) || n < 0) throw new Error(`${field} must be a non-negative integer`);
  return n;
}

/** round(a * b / c) with half-up rounding, exact. */
export function mulDivRound(a: number, b: number, c: number): number {
  if (c === 0) throw new Error('division by zero');
  const A = BigInt(a), B = BigInt(b), C = BigInt(c);
  const num = A * B;
  const q = num / C;
  const r = num % C;
  const res = r * 2n >= C ? q + 1n : q;
  return Number(res);
}

/** Percent discounts are stored in basis points (1% = 100 bp). */
export function percentOf(amount: number, basisPoints: number): number {
  return mulDivRound(amount, basisPoints, 10000);
}

/**
 * Split `total` across `weights` proportionally using the largest-remainder
 * method so that the parts are integers summing exactly to `total`, and no
 * part exceeds its weight when total <= sum(weights).
 */
export function allocateProportionally(total: number, weights: number[]): number[] {
  const sum = weights.reduce((a, b) => a + b, 0);
  if (total === 0 || sum === 0) return weights.map(() => 0);
  const T = BigInt(total), S = BigInt(sum);
  const base = weights.map((w) => (T * BigInt(w)) / S);
  const rema = weights.map((w, i) => ({ i, r: (T * BigInt(w)) % S }));
  let left = T - base.reduce((a, b) => a + b, 0n);
  rema.sort((x, y) => (y.r > x.r ? 1 : y.r < x.r ? -1 : x.i - y.i));
  for (const { i } of rema) {
    if (left <= 0n) break;
    base[i] += 1n;
    left -= 1n;
  }
  return base.map(Number);
}

/**
 * Cost of goods for removing `qty` units under perpetual weighted-average
 * costing. Removing all remaining units removes all remaining value, so the
 * inventory value never drifts from rounding.
 */
export function weightedAverageCost(stockQty: number, stockValue: number, qty: number): number {
  if (qty > stockQty) throw new Error('insufficient stock');
  if (qty === stockQty) return stockValue;
  return mulDivRound(stockValue, qty, stockQty);
}

export function averageUnitCost(stockQty: number, stockValue: number, lastCost: number): number {
  return stockQty > 0 ? mulDivRound(stockValue, 1, stockQty) : lastCost;
}

export function formatTZS(n: number, lang: 'sw' | 'en' = 'sw'): string {
  const s = new Intl.NumberFormat(lang === 'sw' ? 'sw-TZ' : 'en-TZ', { maximumFractionDigits: 0 }).format(n);
  return `TSh ${s}`;
}
