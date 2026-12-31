import { project } from "../engine/tui/projection.js";
import type { LatLng, MapController, Unsubscribe } from "../types.js";

export interface HeatPoint {
  position: LatLng;
  /** Relative weight (default 1) */
  weight?: number;
}

export interface HeatmapOptions {
  /** Radius of each point's glow in pixels (default 25) */
  radius?: number;
  /** Softness of the glow's edge in pixels (default 15) */
  blur?: number;
  /** Weight that counts as "full heat". Default: the largest weight in the data. */
  maxIntensity?: number;
  /** Color stops from 0 (cold) to 1 (hot). Default: blue, cyan, lime, yellow, red. */
  gradient?: Record<number, string>;
  /** Whole-layer opacity, 0..1 (default 0.85) */
  opacity?: number;
  /** Faintest visible heat, 0..1 (default 0.05) */
  minOpacity?: number;
  /** Stacking order among layers. */
  zIndex?: number;
}

export interface HeatmapLayer {
  setData(points: readonly HeatPoint[]): void;
  setOptions(options: Partial<HeatmapOptions>): void;
  setVisible(visible: boolean): void;
  readonly count: number;
  destroy(): void;
}

const DEFAULT_GRADIENT: Record<number, string> = { 0.25: "#2563eb", 0.45: "#06b6d4", 0.65: "#22c55e", 0.82: "#facc15", 1: "#ef4444" };

/** Build a 256-entry color ramp (RGBA bytes) from gradient stops */
export function buildGradient(stops: Record<number, string>): Uint8ClampedArray {
  const c = document.createElement("canvas"); c.width = 1; c.height = 256;
  const ctx = c.getContext("2d");
  if (!ctx) return new Uint8ClampedArray(256 * 4);
  const g = ctx.createLinearGradient(0, 0, 0, 256);
  for (const [k, v] of Object.entries(stops)) g.addColorStop(Math.max(0, Math.min(1, +k)), v);
  ctx.fillStyle = g; ctx.fillRect(0, 0, 1, 256);
  return ctx.getImageData(0, 0, 1, 256).data;
}

/** A soft round stamp: a circle drawn with a shadow so its edge fades out */
function buildStamp(radius: number, blur: number): HTMLCanvasElement {
  const r = radius + blur, c = document.createElement("canvas");
  c.width = c.height = r * 2;
  const ctx = c.getContext("2d");
  if (!ctx) return c;
  ctx.shadowOffsetX = ctx.shadowOffsetY = r * 2;     // draw the circle off-canvas and keep only its shadow, which is blurred
  ctx.shadowBlur = blur; ctx.shadowColor = "black";
  ctx.beginPath(); ctx.arc(-r, -r, radius, 0, Math.PI * 2, true); ctx.closePath(); ctx.fill();
  return c;
}

/** Density heatmap on a canvas: each point adds a soft glow, overlapping glows add up, and the total is colored by a gradient */
export function createHeatmapLayer(map: MapController, options: HeatmapOptions = {}): HeatmapLayer {
  const surface = map.surface;
  if (!surface) throw new Error("the heatmap needs an engine with a surface (the default TuiMapEngine has one)");
  const o = { radius: 25, blur: 15, opacity: 0.85, minOpacity: 0.05, gradient: DEFAULT_GRADIENT, ...options } as Required<Omit<HeatmapOptions, "maxIntensity" | "zIndex">> & Pick<HeatmapOptions, "maxIntensity" | "zIndex">;
  const canvas = document.createElement("canvas");
  canvas.className = "tuimap-heatmap";
  canvas.style.cssText = "left:0;top:0;width:100%;height:100%;pointer-events:none";
  const remove = surface.addOverlay(canvas, o.zIndex ?? 2);
  let xs = new Float64Array(0), ys = new Float64Array(0), ws = new Float32Array(0), top = 1;
  let stamp = buildStamp(o.radius, o.blur), ramp = buildGradient(o.gradient);
  let raf = 0, visible = true, dead = false;

  const draw = () => {
    raf = 0;
    if (dead || !visible || map.destroyed) return;
    const { width, height } = surface.getSize();
    if (canvas.width !== width) canvas.width = width;
    if (canvas.height !== height) canvas.height = height;
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    if (!ctx || !width || !height) return;
    ctx.clearRect(0, 0, width, height);
    const c = project(map.view.getCenter(), 0), s = 2 ** map.view.getZoom(), r = stamp.width / 2;
    const max = o.maxIntensity ?? top;
    for (let i = 0; i < xs.length; i++) {
      const x = (xs[i] - c.x) * s + width / 2, y = (ys[i] - c.y) * s + height / 2;
      if (x < -r || y < -r || x > width + r || y > height + r) continue;
      ctx.globalAlpha = Math.max(Math.min(ws[i] / max, 1), o.minOpacity);
      ctx.drawImage(stamp, x - r, y - r);
    }
    // Replace the grey glow with colors: the alpha of each pixel picks its color from the ramp
    const img = ctx.getImageData(0, 0, width, height), px = img.data;
    for (let i = 3; i < px.length; i += 4) {
      const a = px[i];
      if (!a) continue;
      const j = a * 4;
      px[i - 3] = ramp[j]!; px[i - 2] = ramp[j + 1]!; px[i - 1] = ramp[j + 2]!; px[i] = Math.min(255, a * (ramp[j + 3] / 255) * 1.0);
    }
    ctx.putImageData(img, 0, 0);
    canvas.style.opacity = String(o.opacity);
  };
  const schedule = () => { if (!raf && !dead) raf = requestAnimationFrame(draw); };
  const offs: Unsubscribe[] = [surface.onViewChange(schedule), map.events.on("map:destroy", () => layer.destroy())];

  const layer: HeatmapLayer = {
    get count() { return xs.length; },
    setData(points) {
      xs = new Float64Array(points.length); ys = new Float64Array(points.length); ws = new Float32Array(points.length);
      top = 0;
      points.forEach((p, i) => { const w = project(p.position, 0); xs[i] = w.x; ys[i] = w.y; ws[i] = p.weight ?? 1; if (ws[i] > top) top = ws[i]!; });
      top = top || 1;
      schedule();
    },
    setOptions(next) {
      Object.assign(o, next);
      if (next.radius !== undefined || next.blur !== undefined) stamp = buildStamp(o.radius, o.blur);
      if (next.gradient) ramp = buildGradient(o.gradient);
      schedule();
    },
    setVisible(v) { visible = v; canvas.style.display = v ? "" : "none"; if (v) schedule(); },
    destroy() { if (dead) return; dead = true; cancelAnimationFrame(raf); offs.forEach((f) => f()); remove(); },
  };
  return layer;
}
