import { project, unproject } from "../engine/tui/projection.js";
import type { LatLng, MapController, MapSurface, Unsubscribe } from "../types.js";
import { ClusterIndex, type Cluster, type ClusterOptions } from "./cluster.js";

export interface PointDatum {
  id: string;
  position: LatLng;
  /** CSS color (#rgb, #rrggbb, #rrggbbaa, rgb(), rgba()) */
  color?: string;
  /** Diameter in CSS pixels */
  size?: number;
  properties?: Record<string, unknown>;
}

export interface PointLayerOptions {
  /** "auto" uses WebGL for 25,000+ points when the browser supports it, Canvas otherwise */
  renderer?: "auto" | "canvas" | "webgl";
  /** true, or `{ radius, maxZoom }`: groups nearby points into numbered circles that split as you zoom in. */
  cluster?: boolean | ClusterOptions;
  /** Default point color (a CSS color). */
  color?: string;
  /** Default point size in pixels. */
  size?: number;
  /** Stacking order among layers. */
  zIndex?: number;
  /** What a click on a cluster does: zoom into it (default) or nothing */
  clusterClick?: "zoom" | "none";
}

export interface PointEvent { id: string; position: LatLng; properties: Record<string, unknown>; index: number }
export interface ClusterEvent { count: number; position: LatLng; bounds: [south: number, west: number, north: number, east: number] }
export interface PointLayerEvents { click: PointEvent; hover: PointEvent | null; clusterclick: ClusterEvent }

export interface PointLayer {
  /** Replace all points. */
  setData(points: readonly PointDatum[]): void;
  /** Show or hide the layer. */
  setVisible(visible: boolean): void;
  /** "canvas" or "webgl", whichever is drawing now */
  readonly renderer: "canvas" | "webgl";
  /** How many points the layer holds. */
  readonly count: number;
  /** Numbers for the last frame: points total and drawn, renderer, frame time, whether clustered. */
  stats(): { total: number; drawn: number; lastFrameMs: number; renderer: "canvas" | "webgl"; clustered: boolean };
  /** Subscribe to click, hover and clusterclick. Returns an unsubscribe function. */
  on<K extends keyof PointLayerEvents>(type: K, listener: (event: PointLayerEvents[K]) => void): Unsubscribe;
  /** Remove the layer. */
  destroy(): void;
}

// ---------- colors
const DEFAULT_COLOR = "#2563eb";
export function parseColor(input: string): [number, number, number, number] {
  const s = input.trim().toLowerCase();
  let m = /^#([0-9a-f]{3,8})$/.exec(s);
  if (m) {
    let h = m[1];
    if (h.length === 3 || h.length === 4) h = [...h].map((c) => c + c).join("");
    if (h.length === 6 || h.length === 8) {
      return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16), h.length === 8 ? parseInt(h.slice(6, 8), 16) : 255];
    }
  }
  m = /^rgba?\(\s*(\d+)[\s,]+(\d+)[\s,]+(\d+)(?:[\s,/]+([\d.]+))?\s*\)$/.exec(s);
  if (m) return [Math.min(255, +m[1]), Math.min(255, +m[2]), Math.min(255, +m[3]), m[4] === undefined ? 255 : Math.round(Math.min(1, +m[4]) * 255)];
  return parseColor(DEFAULT_COLOR);
}
const clusterColor = (n: number) => (n < 10 ? "#3b82f6" : n < 100 ? "#8b5cf6" : n < 1000 ? "#f59e0b" : "#ef4444");
const clusterRadius = (n: number) => 12 + Math.min(18, Math.log2(n) * 3.2);

// ---------- shared view math
export interface View { cx: number; cy: number; s: number; w: number; h: number; z: number; dpr: number }
interface Item { x: number; y: number; r: number; index: number; cluster: Cluster | null }

interface Renderer {
  readonly kind: "canvas" | "webgl";
  mount(host: HTMLElement): void;
  /** Called when data or the cluster zoom changed */
  invalidate(): void;
  draw(view: View, layer: LayerData): number;
  dispose(): void;
}

interface LayerData {
  count: number;
  xs: Float64Array; ys: Float64Array; sizes: Float32Array;
  palette: string[]; paletteIdx: Uint16Array;
  clusters: Cluster[] | null;
  baseSize: number;
}

const GL_SUPPORT = (() => { let cached: boolean | undefined; return () => {
  if (cached !== undefined) return cached;
  try { const c = document.createElement("canvas"); cached = !!(c.getContext("webgl") ?? null); } catch { cached = false; }
  return cached;
}; })();

// ---------- Canvas 2D renderer
class CanvasRenderer implements Renderer {
  readonly kind = "canvas" as const;
  private canvas = document.createElement("canvas");
  private ctx: CanvasRenderingContext2D | null = null;
  mount(host: HTMLElement) { this.canvas.style.cssText = "position:absolute;left:0;top:0;width:100%;height:100%"; host.append(this.canvas); this.ctx = this.canvas.getContext("2d"); }
  invalidate() {}
  dispose() { this.canvas.remove(); }
  draw(v: View, d: LayerData): number {
    const ctx = this.ctx;
    const W = Math.round(v.w * v.dpr), H = Math.round(v.h * v.dpr);
    if (this.canvas.width !== W) this.canvas.width = W;
    if (this.canvas.height !== H) this.canvas.height = H;
    if (!ctx) return 0;
    ctx.setTransform(v.dpr, 0, 0, v.dpr, 0, 0);
    ctx.clearRect(0, 0, v.w, v.h);
    const margin = 40, x0 = v.cx - (v.w / 2 + margin) / v.s, x1 = v.cx + (v.w / 2 + margin) / v.s;
    const y0 = v.cy - (v.h / 2 + margin) / v.s, y1 = v.cy + (v.h / 2 + margin) / v.s;
    let drawn = 0;
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = "rgba(255,255,255,0.95)";
    if (d.clusters) {
      ctx.textAlign = "center"; ctx.textBaseline = "middle"; ctx.font = "600 12px system-ui, sans-serif";
      for (const c of d.clusters) {
        if (c.x < x0 || c.x > x1 || c.y < y0 || c.y > y1) continue;
        const px = (c.x - v.cx) * v.s + v.w / 2, py = (c.y - v.cy) * v.s + v.h / 2;
        const single = c.count === 1;
        const r = single ? (d.sizes[c.index] ?? d.baseSize) / 2 : clusterRadius(c.count);
        ctx.beginPath(); ctx.arc(px, py, r, 0, Math.PI * 2);
        ctx.fillStyle = single ? d.palette[d.paletteIdx[c.index]] : clusterColor(c.count);
        ctx.globalAlpha = single ? 1 : 0.88;
        ctx.fill(); ctx.globalAlpha = 1; ctx.stroke();
        if (!single) { ctx.fillStyle = "#fff"; ctx.fillText(c.count >= 10000 ? `${Math.round(c.count / 1000)}k` : String(c.count), px, py + 0.5); }
        drawn++;
      }
      return drawn;
    }
    // Raw points, one path per color so the fill state changes as little as possible
    for (let p = 0; p < d.palette.length; p++) {
      ctx.fillStyle = d.palette[p]!;
      ctx.beginPath();
      let any = false;
      for (let i = 0; i < d.count; i++) {
        if (d.paletteIdx[i] !== p) continue;
        const x = d.xs[i], y = d.ys[i];
        if (x < x0 || x > x1 || y < y0 || y > y1) continue;
        const px = (x - v.cx) * v.s + v.w / 2, py = (y - v.cy) * v.s + v.h / 2, r = d.sizes[i] / 2;
        ctx.moveTo(px + r, py); ctx.arc(px, py, r, 0, Math.PI * 2);
        any = true; drawn++;
      }
      if (any) { ctx.fill(); if (drawn < 8000) ctx.stroke(); }
    }
    return drawn;
  }
}

// ---------- WebGL renderer: points as GL_POINTS, with double-float positions so high zooms stay precise
const VERT = `
attribute vec2 a_hi; attribute vec2 a_lo; attribute vec4 a_color; attribute float a_size;
uniform vec2 u_cHi; uniform vec2 u_cLo; uniform float u_scale; uniform vec2 u_half; uniform float u_dpr;
varying vec4 v_color;
void main() {
  vec2 d = ((a_hi - u_cHi) + (a_lo - u_cLo)) * u_scale;
  gl_Position = vec4(d.x / u_half.x, -d.y / u_half.y, 0.0, 1.0);
  gl_PointSize = a_size * u_dpr;
  v_color = a_color;
}`;
const FRAG = `
precision mediump float;
varying vec4 v_color;
void main() {
  vec2 p = gl_PointCoord * 2.0 - 1.0;
  float r = dot(p, p);
  if (r > 1.0) discard;
  float a = 1.0 - smoothstep(0.82, 1.0, r);
  vec3 col = mix(v_color.rgb, vec3(1.0), smoothstep(0.6, 0.78, r));
  gl_FragColor = vec4(col, 1.0) * (v_color.a * a);
}`;

class WebGLRenderer implements Renderer {
  readonly kind = "webgl" as const;
  private canvas = document.createElement("canvas");
  private labels = document.createElement("canvas");
  private gl: WebGLRenderingContext | null = null;
  private program: WebGLProgram | null = null;
  private buffer: WebGLBuffer | null = null;
  private loc: Record<string, number | WebGLUniformLocation | null> = {};
  private vertexCount = 0;
  private dirty = true;
  private lostHandler = (e: Event) => e.preventDefault();
  private restoredHandler = () => { this.setup(); this.dirty = true; };

  mount(host: HTMLElement) {
    for (const c of [this.canvas, this.labels]) { c.style.cssText = "position:absolute;left:0;top:0;width:100%;height:100%"; host.append(c); }
    this.canvas.addEventListener("webglcontextlost", this.lostHandler);
    this.canvas.addEventListener("webglcontextrestored", this.restoredHandler);
    this.setup();
  }
  invalidate() { this.dirty = true; }
  dispose() {
    this.canvas.removeEventListener("webglcontextlost", this.lostHandler);
    this.canvas.removeEventListener("webglcontextrestored", this.restoredHandler);
    const gl = this.gl;
    if (gl) { if (this.buffer) gl.deleteBuffer(this.buffer); if (this.program) gl.deleteProgram(this.program); }
    this.gl = null;
    this.canvas.remove(); this.labels.remove();
  }

  private setup() {
    const gl = this.canvas.getContext("webgl", { premultipliedAlpha: true, antialias: false, alpha: true });
    if (!gl) return;
    const compile = (type: number, src: string) => { const s = gl.createShader(type)!; gl.shaderSource(s, src); gl.compileShader(s); return s; };
    const program = gl.createProgram();
    gl.attachShader(program, compile(gl.VERTEX_SHADER, VERT));
    gl.attachShader(program, compile(gl.FRAGMENT_SHADER, FRAG));
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) { console.error("[tantuui-maps] WebGL program failed:", gl.getProgramInfoLog(program)); return; }
    this.gl = gl; this.program = program; this.buffer = gl.createBuffer();
    for (const a of ["a_hi", "a_lo", "a_color", "a_size"]) this.loc[a] = gl.getAttribLocation(program, a);
    for (const u of ["u_cHi", "u_cLo", "u_scale", "u_half", "u_dpr"]) this.loc[u] = gl.getUniformLocation(program, u);
  }

  /** Interleaved layout, 24 bytes per point: hi(2f) lo(2f) color(4 bytes) size(f) */
  private upload(d: LayerData) {
    const gl = this.gl!;
    const items = d.clusters ?? null;
    const n = items ? items.length : d.count;
    const buf = new ArrayBuffer(n * 24);
    const f = new Float32Array(buf), u8 = new Uint8Array(buf);
    const palette = d.palette.map(parseColor);
    for (let i = 0; i < n; i++) {
      let x: number, y: number, rgba: number[], size: number;
      if (items) {
        const c = items[i]; x = c.x; y = c.y;
        if (c.count === 1) { rgba = palette[d.paletteIdx[c.index]]!; size = d.sizes[c.index]!; }
        else { rgba = parseColor(clusterColor(c.count)); rgba = [rgba[0], rgba[1], rgba[2], 225]; size = clusterRadius(c.count) * 2; }
      } else { x = d.xs[i]!; y = d.ys[i]!; rgba = palette[d.paletteIdx[i]]!; size = d.sizes[i]!; }
      const hx = Math.fround(x), hy = Math.fround(y), o = i * 6;
      f[o] = hx; f[o + 1] = hy; f[o + 2] = x - hx; f[o + 3] = y - hy;
      u8[o * 4 + 16] = rgba[0]!; u8[o * 4 + 17] = rgba[1]!; u8[o * 4 + 18] = rgba[2]!; u8[o * 4 + 19] = rgba[3]!;
      f[o + 5] = size;
    }
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buffer);
    gl.bufferData(gl.ARRAY_BUFFER, buf, gl.STATIC_DRAW);
    this.vertexCount = n;
    this.dirty = false;
  }

  draw(v: View, d: LayerData): number {
    const gl = this.gl;
    const W = Math.round(v.w * v.dpr), H = Math.round(v.h * v.dpr);
    for (const c of [this.canvas, this.labels]) { if (c.width !== W) c.width = W; if (c.height !== H) c.height = H; }
    if (!gl || !this.program || gl.isContextLost()) return 0;
    if (this.dirty) this.upload(d);
    gl.viewport(0, 0, W, H);
    gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
    gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.useProgram(this.program);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buffer);
    const at = (name: string, size: number, type: number, norm: boolean, offset: number) => {
      const l = this.loc[name] as number;
      gl.enableVertexAttribArray(l); gl.vertexAttribPointer(l, size, type, norm, 24, offset);
    };
    at("a_hi", 2, gl.FLOAT, false, 0); at("a_lo", 2, gl.FLOAT, false, 8); at("a_color", 4, gl.UNSIGNED_BYTE, true, 16); at("a_size", 1, gl.FLOAT, false, 20);
    const cHi: [number, number] = [Math.fround(v.cx), Math.fround(v.cy)];
    gl.uniform2f(this.loc.u_cHi, cHi[0], cHi[1]);
    gl.uniform2f(this.loc.u_cLo, v.cx - cHi[0], v.cy - cHi[1]);
    gl.uniform1f(this.loc.u_scale, v.s);
    gl.uniform2f(this.loc.u_half, v.w / 2, v.h / 2);
    gl.uniform1f(this.loc.u_dpr, v.dpr);
    gl.drawArrays(gl.POINTS, 0, this.vertexCount);

    // Cluster counts are text, so they go on a small 2D canvas above the GL one
    const ctx = this.labels.getContext("2d");
    if (ctx) {
      ctx.setTransform(v.dpr, 0, 0, v.dpr, 0, 0); ctx.clearRect(0, 0, v.w, v.h);
      if (d.clusters) {
        ctx.fillStyle = "#fff"; ctx.textAlign = "center"; ctx.textBaseline = "middle"; ctx.font = "600 12px system-ui, sans-serif";
        const x0 = v.cx - v.w / 2 / v.s, x1 = v.cx + v.w / 2 / v.s, y0 = v.cy - v.h / 2 / v.s, y1 = v.cy + v.h / 2 / v.s;
        for (const c of d.clusters) {
          if (c.count === 1 || c.x < x0 || c.x > x1 || c.y < y0 || c.y > y1) continue;
          ctx.fillText(c.count >= 10000 ? `${Math.round(c.count / 1000)}k` : String(c.count), (c.x - v.cx) * v.s + v.w / 2, (c.y - v.cy) * v.s + v.h / 2 + 0.5);
        }
      }
    }
    return this.vertexCount;
  }
}

// ---------- the layer
class PointLayerImpl implements PointLayer {
  private surface: MapSurface;
  private host = document.createElement("div");
  private r!: Renderer;
  private removeOverlay: () => void;
  private offs: Unsubscribe[] = [];
  private handlers: { [K in keyof PointLayerEvents]: Set<(e: PointLayerEvents[K]) => void> } = { click: new Set(), hover: new Set(), clusterclick: new Set() };
  private points: readonly PointDatum[] = [];
  private data: LayerData = { count: 0, xs: new Float64Array(0), ys: new Float64Array(0), sizes: new Float32Array(0), palette: [], paletteIdx: new Uint16Array(0), clusters: null, baseSize: 10 };
  private index: ClusterIndex | null = null;
  private clusterZoom = -1;
  private visible = true;
  private raf = 0;
  private drawn = 0;
  private frameMs = 0;
  private hoverIndex = -2;
  private destroyed = false;
  private pendingKind: "canvas" | "webgl";

  constructor(private map: MapController, private options: PointLayerOptions) {
    if (!map.surface) throw new Error("point layers need an engine with a surface (the default TuiMapEngine has one)");
    this.surface = map.surface;
    this.pendingKind = options.renderer === "webgl" ? "webgl" : "canvas";
    this.host.className = "tuimap-point-layer";
    this.host.style.cssText = "left:0;top:0;width:100%;height:100%;pointer-events:none";
    this.removeOverlay = this.surface.addOverlay(this.host, options.zIndex ?? 3);
    this.useRenderer(this.pendingKind);
    this.offs.push(this.surface.onViewChange(() => this.schedule()));
    // A layer never outlives its map
    this.offs.push(map.events.on("map:destroy", () => this.destroy()));
    const c = this.surface.container;
    const move = (e: PointerEvent) => this.onMove(e);
    const click = (e: MouseEvent) => this.onClick(e);
    c.addEventListener("pointermove", move);
    // Capture phase: a click on a point or cluster belongs to the point layer even when a shape (an India region, a polygon) lies under it.
    // A shape's own click handler stops the event, so a bubbling listener would never hear it.
    c.addEventListener("click", click, true);
    this.offs.push(() => { c.removeEventListener("pointermove", move); c.removeEventListener("click", click, true); c.classList.remove("tuimap-over-point"); });
  }

  get renderer(): "canvas" | "webgl" { return this.r.kind; }
  get count() { return this.data.count; }

  private useRenderer(kind: "canvas" | "webgl") {
    this.r?.dispose();
    const wanted = kind === "webgl" && GL_SUPPORT() ? new WebGLRenderer() : new CanvasRenderer();
    if (kind === "webgl" && wanted.kind !== "webgl") console.info("[tantuui-maps] WebGL is not available; drawing points with Canvas");
    this.r = wanted;
    this.r.mount(this.host);
    this.r.invalidate();
  }

  setData(points: readonly PointDatum[]) {
    this.points = points;
    const n = points.length;
    const xs = new Float64Array(n), ys = new Float64Array(n), sizes = new Float32Array(n), paletteIdx = new Uint16Array(n);
    const palette: string[] = [], seen = new Map<string, number>();
    const baseColor = this.options.color ?? DEFAULT_COLOR, baseSize = this.options.size ?? 10;
    for (let i = 0; i < n; i++) {
      const p = points[i], w = project(p.position, 0);
      xs[i] = w.x; ys[i] = w.y; sizes[i] = p.size ?? baseSize;
      const col = p.color ?? baseColor;
      let idx = seen.get(col);
      if (idx === undefined) { idx = palette.length; palette.push(col); seen.set(col, idx); }
      paletteIdx[i] = idx;
    }
    this.data = { count: n, xs, ys, sizes, palette, paletteIdx, clusters: null, baseSize };
    const cl = this.options.cluster;
    this.index = cl ? new ClusterIndex(xs, ys, cl === true ? {} : cl) : null;
    this.clusterZoom = -1;
    const kind = this.options.renderer === "auto" || this.options.renderer === undefined ? (n >= 25000 ? "webgl" : "canvas") : this.options.renderer;
    if (kind !== this.r.kind && (kind === "canvas" || GL_SUPPORT())) this.useRenderer(kind);
    this.r.invalidate();
    this.schedule();
  }

  setVisible(visible: boolean) { this.visible = visible; this.host.style.display = visible ? "" : "none"; if (visible) this.schedule(); }

  stats() { return { total: this.data.count, drawn: this.drawn, lastFrameMs: this.frameMs, renderer: this.r.kind, clustered: !!this.data.clusters }; }

  on<K extends keyof PointLayerEvents>(type: K, listener: (e: PointLayerEvents[K]) => void): Unsubscribe {
    this.handlers[type].add(listener);
    return () => void this.handlers[type].delete(listener);
  }
  private emit<K extends keyof PointLayerEvents>(type: K, e: PointLayerEvents[K]) { for (const fn of [...this.handlers[type]]) (fn)(e); }

  private view(): View {
    const { width, height } = this.surface.getSize();
    const c = project(this.map.view.getCenter(), 0), z = this.map.view.getZoom();
    return { cx: c.x, cy: c.y, s: 2 ** z, w: width, h: height, z, dpr: Math.min(globalThis.devicePixelRatio || 1, 2) };
  }

  private schedule() {
    if (this.raf || this.destroyed || !this.visible) return;
    this.raf = requestAnimationFrame(() => { this.raf = 0; this.drawNow(); });
  }

  /** Draw immediately (tests and benchmarks use this; normal use is scheduled) */
  drawNow() {
    if (this.destroyed || !this.visible || this.map.destroyed) return;
    const t0 = performance.now();
    const v = this.view();
    const want = this.index && !this.index.isRaw(v.z) ? Math.floor(v.z) : -1;
    if (want !== this.clusterZoom) {
      this.clusterZoom = want;
      this.data.clusters = want >= 0 ? this.index!.clustersAt(want) : null;
      this.r.invalidate();
    }
    this.drawn = this.r.draw(v, this.data);
    this.frameMs = performance.now() - t0;
  }

  // ---------- hit testing
  private nearest(sx: number, sy: number): Item | null {
    const v = this.view(), d = this.data;
    const wx = v.cx + (sx - v.w / 2) / v.s, wy = v.cy + (sy - v.h / 2) / v.s;
    let best: Item | null = null, bestD = Infinity;
    const consider = (x: number, y: number, r: number, index: number, cluster: Cluster | null) => {
      const dx = (x - wx) * v.s, dy = (y - wy) * v.s, dist = Math.hypot(dx, dy);
      if (dist <= r + 3 && dist < bestD) { bestD = dist; best = { x, y, r, index, cluster }; }
    };
    if (d.clusters) for (const c of d.clusters) consider(c.x, c.y, c.count === 1 ? d.sizes[c.index] / 2 : clusterRadius(c.count), c.index, c);
    else {
      const reach = 40 / v.s;
      for (let i = 0; i < d.count; i++) {
        if (Math.abs(d.xs[i] - wx) > reach || Math.abs(d.ys[i] - wy) > reach) continue;
        consider(d.xs[i], d.ys[i], d.sizes[i] / 2, i, null);
      }
    }
    return best;
  }

  private toEvent(index: number): PointEvent {
    const p = this.points[index];
    return { id: p.id, position: p.position, properties: p.properties ?? {}, index };
  }

  private onMove(e: PointerEvent) {
    if (!this.visible || !this.data.count || e.buttons) return;
    const r = this.surface.container.getBoundingClientRect();
    const hit = this.nearest(e.clientX - r.left, e.clientY - r.top);
    const idx = hit ? (hit.cluster && hit.cluster.count > 1 ? -1 : hit.index) : -2;
    this.surface.container.style.cursor = hit ? "pointer" : "";
    // While the pointer is on a point or cluster, shapes under it ignore the pointer (no hover, tooltip or selection through the cluster)
    this.surface.container.classList.toggle("tuimap-over-point", !!hit);
    if (idx === this.hoverIndex) return;
    this.hoverIndex = idx;
    this.emit("hover", idx >= 0 ? this.toEvent(idx) : null);
  }

  private onClick(e: MouseEvent) {
    // Something earlier (the drawing tool, a control) already claimed this click
    if (e.cancelBubble || !this.visible || !this.data.count || (e.target as Element).closest(".tuimap-marker,.tuimap-controls,.tuimap-ctrl,.tuimap-popup,.tuimap-menu,.tuimap-draw-toolbar,.tuimap-track-card,.tuimap-vehicle,.tuimap-attribution,button,a,input,select,textarea")) return;
    const r = this.surface.container.getBoundingClientRect();
    const hit = this.nearest(e.clientX - r.left, e.clientY - r.top);
    if (!hit) return;
    // The click is for the point layer only: no region, shape or map click behind it
    e.stopPropagation();
    if (hit.cluster && hit.cluster.count > 1) {
      const c = hit.cluster;
      const sw = unproject({ x: c.minX, y: c.maxY }, 0), ne = unproject({ x: c.maxX, y: c.minY }, 0);
      const event: ClusterEvent = { count: c.count, position: unproject({ x: c.x, y: c.y }, 0), bounds: [sw[0], sw[1], ne[0], ne[1]] };
      this.emit("clusterclick", event);
      if ((this.options.clusterClick ?? "zoom") === "zoom") {
        const tiny = c.maxX - c.minX < 1e-9 && c.maxY - c.minY < 1e-9;
        if (tiny) this.map.view.setView(event.position, Math.min(this.map.view.getZoom() + 3, 20), { animate: true });
        else this.map.view.fitBounds(event.bounds, { animate: true, padding: 70 });
      }
    } else this.emit("click", this.toEvent(hit.index));
  }

  destroy() {
    if (this.destroyed) return;
    this.destroyed = true;
    cancelAnimationFrame(this.raf);
    this.offs.forEach((fn) => fn());
    this.r.dispose();
    this.removeOverlay();
    this.surface.container.style.cursor = "";
    Object.values(this.handlers).forEach((s) => s.clear());
  }
}

/** Create a Canvas or WebGL layer for thousands of points, with optional clustering */
export function createPointLayer(map: MapController, options: PointLayerOptions = {}): PointLayer {
  return new PointLayerImpl(map, options);
}
