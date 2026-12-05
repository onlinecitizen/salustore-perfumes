import { z } from 'zod';

/**
 * Themes. The whole UI is drawn from two palettes (Tailwind tokens `plum-*` =
 * primary, `gold-*` = accent) plus a sidebar colour. A theme overrides those
 * CSS variables. Shades are generated in OKLCH with FIXED lightness steps, so
 * any hue the user picks keeps the same text contrast as the default design.
 */

const hex = z.string().regex(/^#[0-9a-fA-F]{6}$/);
export const PRESETS = ['plum', 'ocean', 'forest', 'rose', 'charcoal', 'custom'] as const;
export type Preset = (typeof PRESETS)[number];

export const themeSchema = z.object({
  preset: z.enum(PRESETS),
  primary: hex.optional(),
  accent: hex.optional(),
  sidebar: hex.optional(),
  textSize: z.enum(['normal', 'large']).default('normal'),
});
export type Theme = z.infer<typeof themeSchema>;

export const DEFAULT_THEME: Theme = { preset: 'plum', textSize: 'normal' };

/** Base colours per preset: [primary, accent, sidebar]. */
export const PRESET_COLORS: Record<Exclude<Preset, 'custom'>, { primary: string; accent: string; sidebar: string }> = {
  plum: { primary: '#582d62', accent: '#c39a3e', sidebar: '#2c1630' },
  ocean: { primary: '#1f4e79', accent: '#2a9d8f', sidebar: '#10283f' },
  forest: { primary: '#2f5d46', accent: '#c9a24a', sidebar: '#183526' },
  rose: { primary: '#8a2e4b', accent: '#d4a373', sidebar: '#3f1324' },
  charcoal: { primary: '#374151', accent: '#e0a526', sidebar: '#1c1f24' },
};

export function resolveColors(t: Theme) {
  if (t.preset === 'custom') {
    const d = PRESET_COLORS.plum;
    return { primary: t.primary ?? d.primary, accent: t.accent ?? d.accent, sidebar: t.sidebar ?? d.sidebar };
  }
  return PRESET_COLORS[t.preset];
}

// ------------------------------------------------------------------ colour maths (sRGB <-> OKLCH)
type Lch = { l: number; c: number; h: number };

const toLinear = (v: number) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
const fromLinear = (v: number) => (v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055);

export function hexToOklch(h: string): Lch {
  const n = parseInt(h.slice(1), 16);
  const [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((x) => toLinear(x / 255));
  const l_ = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m_ = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s_ = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  const L = 0.2104542553 * l_ + 0.793617785 * m_ - 0.0040720468 * s_;
  const A = 1.9779984951 * l_ - 2.428592205 * m_ + 0.4505937099 * s_;
  const B = 0.0259040371 * l_ + 0.7827717662 * m_ - 0.808675766 * s_;
  return { l: L, c: Math.hypot(A, B), h: ((Math.atan2(B, A) * 180) / Math.PI + 360) % 360 };
}

function oklchToRgb({ l, c, h }: Lch): [number, number, number] {
  const a = c * Math.cos((h * Math.PI) / 180);
  const b = c * Math.sin((h * Math.PI) / 180);
  const l_ = (l + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m_ = (l - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s_ = (l - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return [
    4.0767416621 * l_ - 3.3077115913 * m_ + 0.2309699292 * s_,
    -1.2684380046 * l_ + 2.6097574011 * m_ - 0.3413193965 * s_,
    -0.0041960863 * l_ - 0.7034186147 * m_ + 1.707614701 * s_,
  ];
}

/** OKLCH -> hex, reducing chroma until the colour fits in sRGB. */
export function oklchToHex(lch: Lch): string {
  let c = lch.c;
  let rgb = oklchToRgb({ ...lch, c });
  while (c > 0 && rgb.some((v) => v < -1e-4 || v > 1 + 1e-4)) {
    c -= 0.002;
    rgb = oklchToRgb({ ...lch, c: Math.max(c, 0) });
  }
  return '#' + rgb.map((v) => Math.round(Math.min(1, Math.max(0, fromLinear(Math.min(1, Math.max(0, v))))) * 255).toString(16).padStart(2, '0')).join('');
}

/** WCAG contrast ratio between two hex colours. */
export function contrast(a: string, b: string): number {
  const lum = (h: string) => {
    const n = parseInt(h.slice(1), 16);
    const [r, g, bl] = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((x) => toLinear(x / 255));
    return 0.2126 * r + 0.7152 * g + 0.0722 * bl;
  };
  const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
}

// Lightness steps match the default design; chroma tapers at the extremes.
const PRIMARY_STEPS: [string, number, number][] = [
  ['50', 0.975, 0.12], ['100', 0.945, 0.22], ['200', 0.885, 0.38], ['300', 0.79, 0.6], ['500', 0.56, 1],
  ['600', 0.48, 1], ['700', 0.41, 0.95], ['800', 0.335, 0.85], ['900', 0.265, 0.7], ['950', 0.195, 0.55],
];
const ACCENT_STEPS: [string, number, number][] = [
  ['50', 0.98, 0.15], ['100', 0.95, 0.3], ['300', 0.86, 0.75], ['400', 0.79, 0.95], ['500', 0.72, 1], ['600', 0.6, 1], ['700', 0.49, 0.9],
];

function scale(base: string, steps: [string, number, number][], maxC: number) {
  const { c, h } = hexToOklch(base);
  const chroma = Math.min(c, maxC);
  return Object.fromEntries(steps.map(([k, l, f]) => [k, oklchToHex({ l, c: chroma * f, h })]));
}

export function palette(t: Theme) {
  const col = resolveColors(t);
  const primary = scale(col.primary, PRIMARY_STEPS, 0.17);
  const accent = scale(col.accent, ACCENT_STEPS, 0.16);
  // Sidebar is always dark enough for white text.
  const sb = hexToOklch(col.sidebar);
  const sl = Math.min(Math.max(sb.l, 0.2), 0.33);
  const sidebar = { from: oklchToHex({ l: sl, c: Math.min(sb.c, 0.12), h: sb.h }), to: oklchToHex({ l: sl - 0.07, c: Math.min(sb.c, 0.1), h: sb.h }) };
  return { primary, accent, sidebar };
}

export const THEME_VARS = [
  ...PRIMARY_STEPS.map(([k]) => `--color-plum-${k}`),
  ...ACCENT_STEPS.map(([k]) => `--color-gold-${k}`),
  '--sidebar-from', '--sidebar-to', 'font-size',
];

/** CSS custom properties to put on <html>. The default preset changes nothing. */
export function themeStyle(raw: unknown): Record<string, string> {
  const parsed = themeSchema.safeParse(raw);
  const t = parsed.success ? parsed.data : DEFAULT_THEME;
  const style: Record<string, string> = {};
  if (t.textSize === 'large') style['font-size'] = '112.5%';
  if (t.preset === 'plum') return style;
  const p = palette(t);
  for (const [k, v] of Object.entries(p.primary)) style[`--color-plum-${k}`] = v;
  for (const [k, v] of Object.entries(p.accent)) style[`--color-gold-${k}`] = v;
  style['--sidebar-from'] = p.sidebar.from;
  style['--sidebar-to'] = p.sidebar.to;
  return style;
}

export function parseTheme(raw: unknown): Theme {
  const r = themeSchema.safeParse(raw);
  return r.success ? r.data : DEFAULT_THEME;
}
