// Color scale for the chart (choropleth).
export interface IndiaScale {
  /** Hex colors from the lowest to the highest value (at least 2). Default: the theme's `colors`. */
  colors?: readonly string[];
  /** [min, max] of the values. Default: taken from the data. */
  domain?: readonly [number, number];
  /** Split into this many flat color steps instead of a smooth blend */
  steps?: number;
  /** Color for regions without a value. Default: the theme's `noData`. */
  noData?: string;
  /** "linear" (default) or "log" for data that spans orders of magnitude (values must be above 0) */
  scale?: "linear" | "log";
}
export interface BuiltScale { min: number; max: number; noData: string; color(value: number): string; stops: string[]; steps: number | undefined }
const HEX = /^#([0-9a-f]{6})$/i;
const rgb = (hex: string): [number, number, number] => { const m = HEX.exec(hex); if (!m) throw new Error(`India scale colors must be #rrggbb, got "${hex}"`); const n = parseInt(m[1]!, 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; };
export function makeScale(values: number[], s: IndiaScale, fallbackColors: readonly string[], fallbackNoData: string): BuiltScale {
  const stops = (s.colors ?? fallbackColors).slice();
  const colors = stops.map(rgb);
  if (colors.length < 2) throw new Error("an India scale needs at least 2 colors");
  const lo = s.domain ? s.domain[0] : Math.min(...values), hi = s.domain ? s.domain[1] : Math.max(...values);
  const log = s.scale === "log";
  const f = (v: number) => (log ? Math.log(Math.max(v, 1e-9)) : v);
  const a = f(lo), b = f(hi);
  const at = (t: number): string => {
    t = Math.max(0, Math.min(1, t));
    if (s.steps && s.steps > 1) t = Math.min(s.steps - 1, Math.floor(t * s.steps)) / (s.steps - 1);
    const x = t * (colors.length - 1), i = Math.min(colors.length - 2, Math.floor(x)), u = x - i;
    const c = colors[i]!.map((v, k) => Math.round(v + (colors[i + 1]![k]! - v) * u));
    return `rgb(${c[0]},${c[1]},${c[2]})`;
  };
  return { min: lo, max: hi, noData: s.noData ?? fallbackNoData, color: (v) => at(b === a ? 0.5 : (f(v) - a) / (b - a)), stops, steps: s.steps };
}
