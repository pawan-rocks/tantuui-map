import type { Geometry } from "geojson";
import type {
  EngineEvents, FeatureId, FitBoundsOptions, LatLng, LatLngBounds, MapEngineAdapter, MapFeature, MapOptions, MapSurface,
  PopupContent, ScreenPoint, TileProviderConfig, Unsubscribe, ViewOptions,
} from "../../types.js";
import { geodesicPath } from "../../geo/index.js";
import { project, TILE_SIZE, unproject, type Point } from "./projection.js";
import { attributionFragment } from "./sanitize.js";

const SVG_NS = "http://www.w3.org/2000/svg";
/** Marker icon images: http(s), data:image and relative URLs only */
const ICON_URL = /^(https?:\/\/|data:image\/(png|jpe?g|gif|webp|svg\+xml)[;,]|\/|\.{1,2}\/)/i;
const DRAG_THRESHOLD = 4;
const STYLE_KEYS = ["stroke", "fill", "strokeWidth", "strokeOpacity", "fillOpacity", "strokeDasharray"] as const;
const SAFE_CSS = /^[#\w\s().,%-]+$/;
const MAX_TILES_PER_LEVEL = 600;

interface Level { z: number; el: HTMLElement; tiles: Map<string, HTMLImageElement>; origin: Point; pending: number }
interface TileLayerState { config: TileProviderConfig; el: HTMLElement; levels: Map<number, Level>; visible: boolean }
interface MarkerState { el: HTMLElement; latlng: LatLng; w0: Point; sig: string }
interface PopupState { id: FeatureId; latlng: LatLng; el: HTMLElement; offset: number }
interface Motion { stop(): void; kind: string }

/** CSS class tokens from a feature's properties.className (letters, digits, "_" and "-" only) */
const classTokens = (v: unknown): string[] => (typeof v === "string" ? v.split(/\s+/).filter((t) => /^[\w-]+$/.test(t)) : []);
const safeToken = (v: unknown): string | null => (typeof v === "string" && /^[\w-]+$/.test(v) ? v : null);
const div = (cls: string) => Object.assign(document.createElement("div"), { className: cls });
const reducedMotion = () => typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
const easeInOut = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);
const now = () => (typeof performance !== "undefined" ? performance.now() : Date.now());

/**
 * TantuUI's own slippy-map engine. The view is a continuous (fractional) zoom plus a center, so wheel,
 * pinch, double-click and fly-to all animate smoothly. Tiles come from Web Mercator XYZ servers, features
 * are DOM markers and SVG vectors, and the `surface` lets add-ons (drawing, tracking, canvas layers)
 * draw on top in screen coordinates.
 */
export class TuiMapEngine implements MapEngineAdapter {
  private container!: HTMLElement;
  private events!: EngineEvents;
  private options!: MapOptions;
  private tilePane!: HTMLElement;
  private svg!: SVGSVGElement;
  private vectorRoot!: SVGGElement;
  /** Features with properties.pane = "base" (the India regions) are drawn here, under names and under every other shape */
  private baseRoot!: SVGGElement;
  private svgBase!: SVGSVGElement;
  private markerPane!: HTMLElement;
  private popupPane!: HTMLElement;
  private attribution: HTMLElement | null = null;
  private scaleEl: HTMLElement | null = null;
  private tipEl!: HTMLElement;
  private hintEl: HTMLElement | null = null;
  private hintTimer = 0;
  private maxB: LatLngBounds | null = null;
  private hoverId: FeatureId | null = null;
  private scaleKey = "";
  private zoomIn!: HTMLButtonElement;
  private zoomOut!: HTMLButtonElement;

  /** View state: center in world pixels at zoom 0 (the world is 256 x 256 there), and a fractional zoom */
  private c: Point = { x: 128, y: 128 };
  private z = 0;
  private lastSettledZoom = 0;
  private size = { w: 0, h: 0 };
  private vz = 0;
  private vorigin: Point = { x: 0, y: 0 };

  private tileLayers = new Map<string, TileLayerState>();
  private features = new Map<FeatureId, MapFeature>();
  private markers = new Map<FeatureId, MarkerState>();
  private vectors = new Map<FeatureId, SVGGElement>();
  private popupContent = new Map<FeatureId, PopupContent>();
  private popup: PopupState | null = null;

  private cleanups: (() => void)[] = [];
  private listeners = new Set<() => void>();
  private overlays = new Set<HTMLElement>();
  private motion: Motion | null = null;
  private wheel: { target: number; anchor: ScreenPoint } | null = null;
  private suspended = 0;
  private suppressClick = false;
  private mounted = false;

  // ---------- surface (for add-ons)
  readonly surface: MapSurface = {
    container: undefined as unknown as HTMLElement,
    getSize: () => ({ width: this.size.w, height: this.size.h }),
    latLngToPoint: (ll) => this.toScreen(project(ll, 0)),
    pointToLatLng: (p) => unproject(this.fromScreen(p), 0),
    onViewChange: (fn): Unsubscribe => { this.listeners.add(fn); return () => void this.listeners.delete(fn); },
    addOverlay: (el, zIndex = 4) => {
      el.style.position = "absolute";
      el.style.zIndex = String(zIndex);
      this.container.append(el);
      this.overlays.add(el);
      return () => { el.remove(); this.overlays.delete(el); };
    },
    suspendNavigation: () => {
      this.suspended++;
      this.stopMotion();
      let done = false;
      return () => { if (!done) { done = true; this.suspended--; } };
    },
  };

  // ---------- lifecycle
  mount(container: HTMLElement, options: MapOptions, events: EngineEvents) {
    this.container = container;
    (this.surface as { container: HTMLElement }).container = container;
    this.events = events;
    this.options = options;
    container.classList.add("tuimap-map");
    if (options.theme) container.dataset.theme = options.theme;
    if (getComputedStyle(container).position === "static") container.style.position = "relative";
    container.style.overflow = "hidden";
    container.style.touchAction = options.gestureHandling === "cooperative" ? "pan-x pan-y" : "none";
    this.maxB = options.maxBounds ?? null;
    if (container.tabIndex < 0) container.tabIndex = 0;
    container.setAttribute("role", "region");
    if (!container.hasAttribute("aria-label")) container.setAttribute("aria-label", "Map");

    this.tilePane = div("tuimap-tile-pane");
    this.svg = document.createElementNS(SVG_NS, "svg");
    this.svg.setAttribute("class", "tuimap-vector-pane");
    this.svg.style.cssText = "position:absolute;left:0;top:0;width:100%;height:100%;overflow:hidden;pointer-events:none;z-index:3";
    this.vectorRoot = document.createElementNS(SVG_NS, "g");
    this.svg.append(this.vectorRoot);
    // Stacking: tiles 0, base shapes 1, names and other overlays 2, shapes 3, markers 3 (after the shapes), point layers 3 (later still)
    this.svgBase = document.createElementNS(SVG_NS, "svg");
    this.svgBase.setAttribute("class", "tuimap-vector-pane tuimap-vector-pane--base");
    this.svgBase.style.cssText = "position:absolute;left:0;top:0;width:100%;height:100%;overflow:hidden;pointer-events:none;z-index:1";
    this.baseRoot = document.createElementNS(SVG_NS, "g");
    this.svgBase.append(this.baseRoot);
    this.markerPane = div("tuimap-marker-pane");
    this.popupPane = div("tuimap-popup-pane");
    this.tilePane.style.cssText = "position:absolute;left:0;top:0;width:100%;height:100%;overflow:hidden;z-index:0";
    this.markerPane.style.cssText = "position:absolute;left:0;top:0;z-index:3";
    this.popupPane.style.cssText = "position:absolute;left:0;top:0;z-index:15";
    container.append(this.tilePane, this.svgBase, this.svg, this.markerPane, this.popupPane, this.buildControls());
    if (options.attributionControl !== false) {
      this.attribution = div("tuimap-attribution");
      container.append(this.attribution);
    }
    this.tipEl = div("tuimap-tooltip");
    this.tipEl.hidden = true;
    this.tipEl.setAttribute("role", "tooltip");
    container.append(this.tipEl);
    if (options.scaleControl !== false) {
      this.scaleEl = div("tuimap-scale");
      container.append(this.scaleEl);
    }

    this.readSize();
    this.mounted = true;
    this.z = this.clampZoom(options.zoom);
    this.c = project(options.center, 0);
    this.clampCenter();
    this.lastSettledZoom = this.z;
    this.rebuildVectors();
    this.renderNow();
    this.bindInput();
    if (typeof ResizeObserver !== "undefined") {
      const ro = new ResizeObserver(() => this.invalidateSize());
      ro.observe(container);
      this.cleanups.push(() => ro.disconnect());
    }
  }

  destroy() {
    if (!this.mounted) return;
    this.mounted = false;
    this.stopMotion();
    clearTimeout(this.hintTimer);
    this.cleanups.forEach((fn) => fn());
    this.cleanups = [];
    this.closePopup();
    this.container.replaceChildren();
    this.container.classList.remove("tuimap-map", "tuimap-dragging");
    this.container.removeAttribute("data-theme");
    this.tileLayers.clear(); this.features.clear(); this.markers.clear(); this.vectors.clear();
    this.popupContent.clear(); this.listeners.clear(); this.overlays.clear();
  }

  // ---------- coordinates
  private scale(z = this.z) { return 2 ** z; }
  private toScreen(p: Point): ScreenPoint { const s = this.scale(); return { x: (p.x - this.c.x) * s + this.size.w / 2, y: (p.y - this.c.y) * s + this.size.h / 2 }; }
  private fromScreen(p: ScreenPoint): Point { const s = this.scale(); return { x: this.c.x + (p.x - this.size.w / 2) / s, y: this.c.y + (p.y - this.size.h / 2) / s }; }
  private local(e: { clientX: number; clientY: number }): ScreenPoint { const r = this.container.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; }

  private readSize() { this.size = { w: this.container.clientWidth, h: this.container.clientHeight }; }
  private minZoom() {
    // Do not zoom out past the point where the world is shorter than the view
    const fit = this.size.h > 0 ? Math.log2(this.size.h / TILE_SIZE) : 0;
    let cover = 0;
    if (this.maxB && this.size.w > 0 && this.size.h > 0) {
      // With a bounds limit, also stop zooming out once the bounds fill the view
      const r = this.boundsRect();
      cover = Math.log2(Math.max(this.size.w / Math.max(r.x1 - r.x0, 1e-9), this.size.h / Math.max(r.y1 - r.y0, 1e-9)));
    }
    return Math.max(this.options.minZoom ?? 0, fit, cover, 0);
  }
  private maxZoom() {
    if (this.options.maxZoom !== undefined) return this.options.maxZoom;
    const layers = [...this.tileLayers.values()].map((l) => l.config.maxZoom ?? 18);
    return layers.length ? Math.max(...layers) : 22;
  }
  private clampZoom(z: number) { return Math.max(this.minZoom(), Math.min(this.maxZoom(), z)); }
  private boundsRect() {
    const [s, w, n, e] = this.maxB!, a = project([n, w], 0), b = project([s, e], 0);
    return { x0: Math.min(a.x, b.x), x1: Math.max(a.x, b.x), y0: Math.min(a.y, b.y), y1: Math.max(a.y, b.y) };
  }
  private clampCenter() {
    const hh = this.size.h / 2 / this.scale(), hw = this.size.w / 2 / this.scale();
    this.c.y = hh * 2 >= TILE_SIZE ? TILE_SIZE / 2 : Math.max(hh, Math.min(TILE_SIZE - hh, this.c.y));
    if (this.maxB) {
      const r = this.boundsRect();
      this.c.x = r.x1 - r.x0 <= hw * 2 ? (r.x0 + r.x1) / 2 : Math.max(r.x0 + hw, Math.min(r.x1 - hw, this.c.x));
      this.c.y = r.y1 - r.y0 <= hh * 2 ? (r.y0 + r.y1) / 2 : Math.max(r.y0 + hh, Math.min(r.y1 - hh, this.c.y));
    }
  }
  setMaxBounds(bounds: LatLngBounds | null) {
    this.maxB = bounds;
    this.z = this.clampZoom(this.z);
    this.clampCenter();
    this.renderNow(); this.finish();
  }

  getZoom() { return this.z; }
  getCenter(): LatLng { return unproject(this.c, 0); }
  getBounds(): LatLngBounds {
    const sw = unproject(this.fromScreen({ x: 0, y: this.size.h }), 0), ne = unproject(this.fromScreen({ x: this.size.w, y: 0 }), 0);
    return [sw[0], sw[1], ne[0], ne[1]];
  }

  // ---------- view commands
  setView(center: LatLng, zoom: number, o?: ViewOptions) {
    const z = this.clampZoom(zoom), c = project(center, 0);
    if (o?.animate && !reducedMotion() && this.mounted) return this.flyTo(c, z, o.duration);
    this.stopMotion();
    this.c = c; this.z = z; this.clampCenter();
    this.renderNow(); this.finish();
  }
  setCenter(center: LatLng, o?: ViewOptions) { this.setView(center, this.z, o); }
  setZoom(zoom: number, o?: ViewOptions) {
    const z = this.clampZoom(zoom);
    if (o?.animate && !reducedMotion()) return this.zoomAround(z, { x: this.size.w / 2, y: this.size.h / 2 }, o.duration);
    this.setView(this.getCenter(), z);
  }

  fitBounds([south, west, north, east]: LatLngBounds, o?: FitBoundsOptions) {
    const pad = (o?.padding ?? 0) * 2;
    const a = project([north, west], 0), b = project([south, east], 0);
    const dx = Math.max(Math.abs(b.x - a.x), 1e-9), dy = Math.max(Math.abs(b.y - a.y), 1e-9);
    const z = Math.min(Math.log2(Math.max(this.size.w - pad, 1) / dx), Math.log2(Math.max(this.size.h - pad, 1) / dy));
    this.setView([(south + north) / 2, (west + east) / 2], Number.isFinite(z) ? z : this.z, o);
  }

  invalidateSize() {
    if (!this.mounted) return;
    const before = `${this.size.w}x${this.size.h}`;
    this.readSize();
    if (before === `${this.size.w}x${this.size.h}`) return;
    this.z = this.clampZoom(this.z);
    this.clampCenter();
    this.renderNow(); this.finish();
  }

  // ---------- motion
  private stopMotion() { this.motion?.stop(); this.motion = null; this.wheel = null; }

  /** Run `step` every frame until it returns false. Only one motion runs at a time. */
  private run(kind: string, step: (dt: number) => boolean) {
    this.stopMotion();
    let last = now(), raf = 0, live = true;
    const tick = () => {
      if (!live || !this.mounted) return;
      const t = now(), dt = Math.min(t - last, 64);
      last = t;
      const more = step(dt);
      this.renderNow();
      if (more) raf = requestAnimationFrame(tick);
      else { this.motion = null; this.wheel = null; this.finish(); }
    };
    this.motion = { kind, stop: () => { live = false; cancelAnimationFrame(raf); this.finish(); } };
    raf = requestAnimationFrame(tick);
  }

  /** Timed animation. Progress follows the wall clock, so a throttled tab (few frames) still takes `duration` ms. */
  private tween(kind: string, duration: number, apply: (e: number) => void) {
    const start = now();
    this.run(kind, () => { const t = Math.min((now() - start) / duration, 1); apply(easeInOut(t)); return t < 1; });
  }

  private flyTo(c1: Point, z1: number, duration?: number) {
    const c0 = { ...this.c }, z0 = this.z;
    const px = Math.hypot(c1.x - c0.x, c1.y - c0.y) * this.scale(Math.min(z0, z1));
    const ms = duration ?? Math.max(300, Math.min(1400, 250 + px * 0.25 + Math.abs(z1 - z0) * 120));
    this.tween("fly", ms, (e) => {
      this.z = z0 + (z1 - z0) * e;
      this.c = { x: c0.x + (c1.x - c0.x) * e, y: c0.y + (c1.y - c0.y) * e };
      this.clampCenter();
    });
  }

  /** Change zoom while keeping the map point under `pt` where it is on screen */
  private zoomAround(z1: number, pt: ScreenPoint, duration = 280) {
    const z0 = this.z, anchor = this.fromScreen(pt);
    if (Math.abs(z1 - z0) < 1e-6) return;
    this.tween("zoom", duration, (e) => this.setZoomAnchored(z0 + (z1 - z0) * e, anchor, pt));
  }
  private setZoomAnchored(z: number, anchor: Point, pt: ScreenPoint) {
    this.z = this.clampZoom(z);
    const s = this.scale();
    this.c = { x: anchor.x - (pt.x - this.size.w / 2) / s, y: anchor.y - (pt.y - this.size.h / 2) / s };
    this.clampCenter();
  }

  /** Move the map content by (dx, dy) screen pixels (used by drag, inertia and keys) */
  private shift(dx: number, dy: number) {
    const s = this.scale();
    this.c = { x: this.c.x - dx / s, y: this.c.y - dy / s };
    this.clampCenter();
  }
  /** Move the view by screen pixels: positive x looks further right */
  panBy(dx: number, dy: number, o?: ViewOptions) {
    if (o?.animate && !reducedMotion() && this.mounted) {
      let moved = 0;
      return this.tween("pan", o.duration ?? 300, (t) => { const d = t - moved; moved = t; this.shift(-dx * d, -dy * d); });
    }
    this.stopMotion();
    this.shift(-dx, -dy);
    this.renderNow(); this.finish();
  }

  /** Settled: reload what depends on the final view and tell listeners */
  private finish() {
    if (!this.mounted) return;
    this.rebuildVectors();
    this.updateTiles();
    this.syncControls();
    if (Math.abs(this.z - this.lastSettledZoom) > 1e-9) { this.lastSettledZoom = this.z; this.events.zoom(this.z); }
    this.events.move(this.getCenter(), this.z);
    this.listeners.forEach((fn) => fn());
  }

  // ---------- rendering
  /** Apply the current view to every layer. Cheap enough to call on every frame. */
  private renderNow() {
    if (!this.mounted) return;
    this.updateTiles();
    const { w, h } = this.size;
    for (const layer of this.tileLayers.values()) {
      for (const level of layer.levels.values()) {
        const k = this.scale(this.z - level.z), s = this.scale(level.z);
        level.el.style.transform = `translate3d(${w / 2 - (this.c.x * s - level.origin.x) * k}px,${h / 2 - (this.c.y * s - level.origin.y) * k}px,0) scale(${k})`;
      }
    }
    if (Math.abs(this.z - this.vz) >= 1) this.rebuildVectors();
    this.applyVectorTransform();
    for (const id of this.markers.keys()) this.placeMarker(id);
    this.placePopup();
    this.updateScale();
    this.listeners.forEach((fn) => fn());
    this.events.viewChange(this.getCenter(), this.z);
  }

  /** Metric scale bar: the longest "nice" distance (1, 2, 5 x 10^n m) that fits in 110 px */
  private updateScale() {
    if (!this.scaleEl) return;
    const lat = this.getCenter()[0];
    const mPerPx = (40075016.686 * Math.cos((lat * Math.PI) / 180)) / (TILE_SIZE * this.scale());
    const max = mPerPx * 110;
    const pow = 10 ** Math.floor(Math.log10(max));
    const nice = [5, 2, 1].map((k) => k * pow).find((v) => v <= max) ?? pow;
    const width = Math.round(nice / mPerPx);
    const text = nice >= 1000 ? `${nice / 1000} km` : `${nice} m`;
    const key = `${width}|${text}`;
    if (key === this.scaleKey) return;
    this.scaleKey = key;
    this.scaleEl.style.width = `${width}px`;
    this.scaleEl.textContent = text;
  }

  // ---------- tiles
  addTileLayer(config: TileProviderConfig, zIndex: number) {
    const el = div("tuimap-tile-layer");
    el.style.cssText = `position:absolute;left:0;top:0;z-index:${zIndex}`;
    this.tilePane.append(el);
    this.tileLayers.set(config.id, { config, el, levels: new Map(), visible: true });
    this.renderAttribution();
    this.renderNow();
  }
  removeTileLayer(id: string) { this.tileLayers.get(id)?.el.remove(); this.tileLayers.delete(id); this.renderAttribution(); }
  setTileLayerVisible(id: string, visible: boolean) {
    const l = this.tileLayers.get(id);
    if (!l) return;
    l.visible = visible;
    l.el.style.display = visible ? "" : "none";
    this.renderAttribution();
    if (visible) this.renderNow();
  }
  setTileLayerZIndex(id: string, zIndex: number) { const l = this.tileLayers.get(id); if (l) l.el.style.zIndex = String(zIndex); }

  private tileUrl(config: TileProviderConfig, z: number, x: number, y: number): string {
    const n = 2 ** z;
    const subs = config.subdomains?.length ? config.subdomains : ["a"];
    const retina = (globalThis.devicePixelRatio ?? 1) > 1 ? "@2x" : "";
    const wx = ((x % n) + n) % n;
    // Every placeholder works anywhere in the URL, any number of times: {z} {x} {y} {-y} (flipped, for TMS servers) {quadkey} (Bing style) {s} {r}
    return config.url.replace(/\{s\}/g, subs[Math.abs(x + y) % subs.length]).replace(/\{z\}/g, String(z)).replace(/\{x\}/g, String(wx))
      .replace(/\{-y\}/g, String(n - 1 - y)).replace(/\{y\}/g, String(y)).replace(/\{r\}/g, retina)
      .replace(/\{quadkey\}/g, () => { let q = ""; for (let i = z; i > 0; i--) { const m = 1 << (i - 1); q += String((wx & m ? 1 : 0) + (y & m ? 2 : 0)); } return q; });
  }

  private level(layer: TileLayerState, z: number): Level {
    let level = layer.levels.get(z);
    if (!level) {
      const el = div("tuimap-tile-level");
      el.style.cssText = `position:absolute;left:0;top:0;transform-origin:0 0;z-index:${z};will-change:transform`;
      layer.el.append(el);
      const s = this.scale(z);
      level = { z, el, tiles: new Map(), origin: { x: Math.round(this.c.x * s), y: Math.round(this.c.y * s) }, pending: 0 };
      layer.levels.set(z, level);
    }
    return level;
  }

  private updateTiles() {
    if (!this.mounted || this.size.w === 0 || this.size.h === 0) return;
    for (const layer of this.tileLayers.values()) {
      if (!layer.visible) continue;
      const zl = Math.max(layer.config.minZoom ?? 0, Math.min(Math.round(this.z), layer.config.maxZoom ?? 22));
      const level = this.level(layer, zl);
      const s = this.scale(zl), k = this.scale(this.z - zl), n = 2 ** zl;
      const halfW = this.size.w / 2 / k, halfH = this.size.h / 2 / k;
      const cx = this.c.x * s, cy = this.c.y * s;
      const x0 = Math.floor((cx - halfW) / TILE_SIZE), x1 = Math.ceil((cx + halfW) / TILE_SIZE) - 1;
      const y0 = Math.max(0, Math.floor((cy - halfH) / TILE_SIZE)), y1 = Math.min(n - 1, Math.ceil((cy + halfH) / TILE_SIZE) - 1);
      if ((x1 - x0 + 1) * (y1 - y0 + 1) > MAX_TILES_PER_LEVEL) continue;
      for (let x = x0; x <= x1; x++) {
        for (let y = y0; y <= y1; y++) {
          const key = `${x}:${y}`;
          if (level.tiles.has(key)) continue;
          const img = document.createElement("img");
          img.className = "tuimap-tile";
          img.alt = "";
          img.draggable = false;
          img.decoding = "async";
          img.style.cssText = `position:absolute;left:${x * TILE_SIZE - level.origin.x}px;top:${y * TILE_SIZE - level.origin.y}px;width:${TILE_SIZE}px;height:${TILE_SIZE}px`;
          level.pending++;
          const done = (ok: boolean) => {
            level.pending--;
            if (ok) img.classList.add("tuimap-tile-loaded"); else img.style.visibility = "hidden";
            this.pruneLevels(layer);
          };
          img.onload = () => done(true);
          img.onerror = () => done(false);
          img.src = this.tileUrl(layer.config, zl, x, y);
          level.el.append(img);
          level.tiles.set(key, img);
        }
      }
      for (const [key, img] of level.tiles) {
        const [tx, ty] = key.split(":").map(Number) as [number, number];
        if (tx < x0 - 1 || tx > x1 + 1 || ty < y0 - 1 || ty > y1 + 1) { img.remove(); level.tiles.delete(key); }
      }
      this.pruneLevels(layer);
    }
  }

  /** Once the tiles for the current zoom level have loaded, drop the older levels shown meanwhile */
  private pruneLevels(layer: TileLayerState) {
    const zl = Math.max(layer.config.minZoom ?? 0, Math.min(Math.round(this.z), layer.config.maxZoom ?? 22));
    const current = layer.levels.get(zl);
    if (!current || current.pending > 0) return;
    for (const [z, level] of layer.levels) if (z !== zl) { level.el.remove(); layer.levels.delete(z); }
  }

  private renderAttribution() {
    if (!this.attribution) return;
    const seen = new Set<string>();
    const frag = document.createDocumentFragment();
    for (const l of this.tileLayers.values()) {
      if (!l.visible || seen.has(l.config.attribution)) continue;
      seen.add(l.config.attribution);
      if (frag.childNodes.length) frag.append(" | ");
      frag.append(attributionFragment(l.config.attribution));
    }
    this.attribution.replaceChildren(frag);
  }

  // ---------- features
  addFeature(f: MapFeature) { this.features.set(f.id, f); this.renderFeature(f); }
  updateFeature(f: MapFeature) {
    this.features.set(f.id, f);
    const marker = this.markers.get(f.id);
    // A marker whose look or behavior changed is rebuilt; a plain move just repositions it
    if (marker && f.geometry.type === "Point" && f.visible !== false && marker.sig === this.markerSig(f)) {
      marker.latlng = [f.geometry.coordinates[1], f.geometry.coordinates[0]];
      marker.w0 = project(marker.latlng, 0);
      this.placeMarker(f.id);
      this.decorateMarker(marker.el, f);
      if (this.popup?.id === f.id) { this.popup.latlng = marker.latlng; this.placePopup(); }
      return;
    }
    this.removeDom(f.id);
    this.renderFeature(f);
  }
  removeFeature(id: FeatureId) { this.removeDom(id); this.features.delete(id); this.popupContent.delete(id); }

  private removeDom(id: FeatureId) {
    if (this.popup?.id === id) this.closePopup();
    if (this.hoverId === id) { this.hoverId = null; this.hideTip(); }
    this.markers.get(id)?.el.remove();
    this.markers.delete(id);
    this.vectors.get(id)?.remove();
    this.vectors.delete(id);
  }

  // ---------- tooltips (hover labels): properties.tooltip, plain text
  private showTip(text: string, x: number, y: number) {
    this.tipEl.textContent = text;
    this.tipEl.hidden = false;
    // Keep it inside the map: flip to the left of the pointer near the right edge
    const w = this.tipEl.offsetWidth || 0;
    const left = x + 14 + w > this.size.w ? Math.max(4, x - 14 - w) : x + 14;
    this.tipEl.style.transform = `translate(${Math.round(left)}px,${Math.round(Math.max(4, y - 30))}px)`;
  }
  private hideTip() { this.tipEl.hidden = true; }

  /** Hover, tooltip and context-menu wiring shared by markers and vector shapes */
  private wireFeatureEvents(el: Element, f: MapFeature, anchor?: () => ScreenPoint) {
    const tip = typeof f.properties["tooltip"] === "string" ? (f.properties["tooltip"]) : "";
    const at = (e: MouseEvent) => (anchor ? anchor() : this.local(e));
    el.addEventListener("pointerenter", (e) => {
      if (this.hoverId !== f.id) { this.hoverId = f.id; this.events.featureHover(f.id); }
      if (tip && !this.dragMarker) { const p = at(e as MouseEvent); this.showTip(tip, p.x, p.y); }
    });
    el.addEventListener("pointermove", (e) => { if (tip && !this.dragMarker && !this.tipEl.hidden && !anchor) { const p = this.local(e as MouseEvent); this.showTip(tip, p.x, p.y); } });
    el.addEventListener("pointerleave", () => { if (this.hoverId === f.id) { this.hoverId = null; this.events.featureHover(null); } this.hideTip(); });
    if (tip) {
      el.addEventListener("focus", () => { const p = anchor ? anchor() : { x: this.size.w / 2, y: this.size.h / 2 }; this.showTip(tip, p.x, p.y); });
      el.addEventListener("blur", () => this.hideTip());
    }
    el.addEventListener("contextmenu", (e) => {
      const ev = e as MouseEvent, p = this.local(ev);
      e.stopPropagation();
      this.events.featureContextMenu(f.id, unproject(this.fromScreen(p), 0), p, () => ev.preventDefault());
    });
  }

  /** What makes a marker look or behave differently; when it changes the marker is rebuilt */
  private markerSig(f: MapFeature): string {
    const p = f.properties;
    return JSON.stringify([p["icon"], p["label"], p["tooltip"], p["draggable"], p["opacity"], p["zIndex"], p["animation"], f.interactive ?? true]);
  }

  private buildMarker(f: MapFeature, interactive: boolean): HTMLElement {
    const el = div("tuimap-marker");
    const p = f.properties, icon = p["icon"] as { url?: unknown; emoji?: unknown; text?: unknown; color?: unknown; size?: unknown; anchor?: unknown } | undefined;
    const label = typeof p["label"] === "string" ? (p["label"]) : "";
    const size = typeof icon?.size === "number" && icon.size > 4 && icon.size < 256 ? icon.size : 32;
    const color = typeof icon?.color === "string" && SAFE_CSS.test(icon.color) ? icon.color : null;
    if (icon && typeof icon.url === "string" && ICON_URL.test(icon.url)) {
      // Custom image. The anchor is the point of the image that sits on the location (default: bottom center).
      const img = document.createElement("img");
      img.className = "tuimap-icon-img"; img.alt = ""; img.draggable = false; img.src = icon.url;
      const a = Array.isArray(icon.anchor) && icon.anchor.length === 2 && icon.anchor.every((n) => typeof n === "number") ? (icon.anchor) : [0.5, 1];
      img.style.cssText = `width:${size}px;height:${size}px;margin-left:${-a[0] * size}px;margin-top:${-a[1] * size}px`;
      el.append(img);
    } else if (icon && (typeof icon.emoji === "string" || typeof icon.text === "string")) {
      const badge = div("tuimap-icon-badge");
      badge.textContent = String(icon.emoji ?? icon.text).slice(0, 4);
      badge.style.cssText = `width:${size}px;height:${size}px;margin:${-size / 2}px 0 0 ${-size / 2}px;font-size:${Math.round(size * 0.5)}px${color ? `;--tuimap-pin-color:${color}` : ""}`;
      el.append(badge);
    } else {
      const pin = div(label ? "tuimap-pin tuimap-pin--labelled" : "tuimap-pin");
      if (color) pin.style.setProperty("--tuimap-pin-color", color);
      if (label) { const l = div("tuimap-pin-label"); l.textContent = label.slice(0, 3); pin.append(l); }
      el.append(pin);
    }
    const opacity = typeof p["opacity"] === "number" ? Math.max(0, Math.min(1, p["opacity"])) : null;
    if (opacity !== null) el.style.opacity = String(opacity);
    if (typeof p["zIndex"] === "number") el.style.zIndex = String(Math.round(p["zIndex"]));
    if (p["animation"] === "bounce") el.classList.add("tuimap-marker--bounce");
    if (p["animation"] === "drop") el.classList.add("tuimap-marker--drop");
    const anchorPt = () => { const m = this.markers.get(f.id); const q = m ? this.toScreen(m.w0) : { x: 0, y: 0 }; return { x: q.x, y: q.y - 18 }; };
    if (interactive) {
      el.tabIndex = 0;
      el.setAttribute("role", "button");
      const activate = () => { if (this.suppressClick) return; this.events.featureClick(f.id); this.togglePopup(f.id, this.markers.get(f.id)!.latlng, 34); };
      el.addEventListener("click", (e) => { e.stopPropagation(); activate(); });
      el.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); activate(); } });
      this.wireFeatureEvents(el, f, anchorPt);
      if (p["draggable"] === true) { el.classList.add("tuimap-marker--draggable"); el.addEventListener("pointerdown", (e) => this.startMarkerDrag(e, f.id)); }
    } else el.style.pointerEvents = "none";
    return el;
  }

  /** Pick up a draggable marker. The map does not pan; on drop the controller stores the new position. */
  private dragMarker: FeatureId | null = null;
  private startMarkerDrag(e: PointerEvent, id: FeatureId) {
    const m = this.markers.get(id);
    if (!m || e.button !== 0) return;
    e.stopPropagation();
    const grab = this.local(e), origin = this.toScreen(m.w0);
    const offset = { x: origin.x - grab.x, y: origin.y - grab.y };
    let moved = false;
    const move = (ev: PointerEvent) => {
      if (ev.pointerId !== e.pointerId) return;
      const p = this.local(ev);
      if (!moved) {
        if (Math.hypot(p.x - grab.x, p.y - grab.y) < DRAG_THRESHOLD) return;
        moved = true; this.dragMarker = id; this.hideTip(); m.el.classList.add("tuimap-marker--dragging");
        this.events.featureDrag(id, m.latlng, "start");
      }
      m.w0 = this.fromScreen({ x: p.x + offset.x, y: p.y + offset.y });
      m.latlng = unproject(m.w0, 0);
      this.placeMarker(id);
      if (this.popup?.id === id) { this.popup.latlng = m.latlng; this.placePopup(); }
      this.events.featureDrag(id, m.latlng, "move");
    };
    const up = (ev: PointerEvent) => {
      if (ev.pointerId !== e.pointerId) return;
      document.removeEventListener("pointermove", move); document.removeEventListener("pointerup", up); document.removeEventListener("pointercancel", up);
      if (!moved) return;
      this.dragMarker = null; m.el.classList.remove("tuimap-marker--dragging");
      // The click that ends a drag must not open the popup
      this.suppressClick = true; setTimeout(() => { this.suppressClick = false; }, 0);
      this.events.featureDrag(id, m.latlng, "end");
    };
    document.addEventListener("pointermove", move); document.addEventListener("pointerup", up); document.addEventListener("pointercancel", up);
    this.cleanups.push(() => { document.removeEventListener("pointermove", move); document.removeEventListener("pointerup", up); document.removeEventListener("pointercancel", up); });
    this.container.focus({ preventScroll: true });
  }

  private renderFeature(f: MapFeature) {
    if (f.visible === false) return;
    const interactive = f.interactive ?? true;
    if (f.geometry.type === "Point") {
      const el = this.buildMarker(f, interactive);
      this.decorateMarker(el, f);
      this.markerPane.append(el);
      const latlng: LatLng = [f.geometry.coordinates[1], f.geometry.coordinates[0]];
      this.markers.set(f.id, { el, latlng, w0: project(latlng, 0), sig: this.markerSig(f) });
      this.placeMarker(f.id);
      return;
    }
    const g = document.createElementNS(SVG_NS, "g");
    g.setAttribute("class", ["tuimap-feature", ...classTokens(f.properties["className"])].join(" "));
    g.dataset.id = f.id;
    const kind = safeToken(f.properties["kind"]);
    if (kind) g.dataset.kind = kind;
    this.appendGeometry(f.geometry, g, f);
    if (interactive) {
      g.style.pointerEvents = "auto";
      g.style.cursor = "pointer";
      g.addEventListener("click", (e) => {
        e.stopPropagation();
        if (this.suppressClick) return;
        this.events.featureClick(f.id);
        // Offset the popup a little above the click so the next click on the same spot reaches the shape, not the popup tip
        this.togglePopup(f.id, unproject(this.fromScreen(this.local(e)), 0), 10);
      });
      this.wireFeatureEvents(g, f);
    }
    (f.properties["pane"] === "base" ? this.baseRoot : this.vectorRoot).append(g);
    this.vectors.set(f.id, g);
  }

  private decorateMarker(el: HTMLElement, f: MapFeature) {
    const label = f.properties["title"] ?? f.properties["name"] ?? f.properties["label"];
    el.setAttribute("aria-label", typeof label === "string" && label ? label : "Marker");
    el.dataset.id = f.id;
    // App-supplied classes: drop the previous set, add the current one
    for (const t of (el.dataset["userClass"] ?? "").split(" ").filter(Boolean)) el.classList.remove(t);
    const tokens = classTokens(f.properties["className"]);
    el.classList.add(...tokens);
    el.dataset["userClass"] = tokens.join(" ");
  }
  private placeMarker(id: FeatureId) {
    const m = this.markers.get(id);
    if (!m) return;
    const p = this.toScreen(m.w0);
    m.el.style.transform = `translate(${p.x.toFixed(1)}px,${p.y.toFixed(1)}px)`;
  }

  /** Vector paths are drawn at a fixed zoom and scaled by the view transform; redrawn when zoom drifts a full level */
  private vpx(latlng: LatLng): Point { const p = project(latlng, this.vz); return { x: p.x - this.vorigin.x, y: p.y - this.vorigin.y }; }
  private rebuildVectors() {
    this.vz = Math.round(this.z);
    const s = this.scale(this.vz);
    this.vorigin = { x: Math.round(this.c.x * s), y: Math.round(this.c.y * s) };
    for (const [id, g] of this.vectors) { const f = this.features.get(id)!; g.replaceChildren(); this.appendGeometry(f.geometry, g, f); }
    // The paths now use a new origin and zoom, so the matching transform must be applied with them, not on the next frame
    this.applyVectorTransform();
  }

  /** Place the vector layer: screen = (path - origin) * k + t, so the view center lands in the middle of the map */
  private applyVectorTransform() {
    const { w, h } = this.size, kv = this.scale(this.z - this.vz), sv = this.scale(this.vz);
    const t = `translate(${w / 2 - (this.c.x * sv - this.vorigin.x) * kv} ${h / 2 - (this.c.y * sv - this.vorigin.y) * kv}) scale(${kv})`;
    this.vectorRoot.setAttribute("transform", t);
    this.baseRoot.setAttribute("transform", t);
  }

  private appendGeometry(geom: Geometry, into: SVGElement, f: MapFeature) {
    // properties.geodesic: draw each edge as a great circle (it bends on a flat map), as Google's geodesic polylines do
    const geodesic = f.properties["geodesic"] === true;
    const ring = (coords: number[][], close: boolean) => {
      let ll: LatLng[] = coords.map((c) => [c[1], c[0]]);
      if (geodesic) ll = geodesicPath(close ? [...ll, ll[0]] : ll, 50_000);
      const d = ll.map((q, i) => { const p = this.vpx(q); return `${i ? "L" : "M"}${p.x.toFixed(2)} ${p.y.toFixed(2)}`; }).join("");
      return close ? `${d}Z` : d;
    };
    const path = (d: string, fill: boolean) => {
      const el = document.createElementNS(SVG_NS, "path");
      el.setAttribute("d", d);
      el.setAttribute("class", fill ? "tuimap-path tuimap-path-fill" : "tuimap-path");
      el.setAttribute("vector-effect", "non-scaling-stroke");
      if (fill) el.setAttribute("fill-rule", "evenodd");
      this.applyStyle(el, f);
      into.append(el);
    };
    switch (geom.type) {
      case "LineString": path(ring(geom.coordinates, false), false); break;
      case "MultiLineString": path(geom.coordinates.map((l) => ring(l, false)).join(""), false); break;
      case "Polygon": path(geom.coordinates.map((r) => ring(r, true)).join(""), true); break;
      case "MultiPolygon": path(geom.coordinates.flatMap((poly) => poly.map((r) => ring(r, true))).join(""), true); break;
      case "Point": case "MultiPoint": {
        for (const c of geom.type === "Point" ? [geom.coordinates] : geom.coordinates) {
          const p = this.vpx([c[1], c[0]]);
          const dot = document.createElementNS(SVG_NS, "circle");
          dot.setAttribute("cx", p.x.toFixed(2)); dot.setAttribute("cy", p.y.toFixed(2)); dot.setAttribute("r", String(5 / this.scale(this.z - this.vz)));
          dot.setAttribute("class", "tuimap-path tuimap-path-fill");
          this.applyStyle(dot, f);
          into.append(dot);
        }
        break;
      }
      case "GeometryCollection": geom.geometries.forEach((g) => this.appendGeometry(g, into, f)); break;
    }
  }

  /** properties.style may hold stroke, fill, strokeWidth, ...; values are checked before use */
  private applyStyle(el: SVGElement, f: MapFeature) {
    const style = f.properties["style"];
    if (!style || typeof style !== "object") return;
    for (const key of STYLE_KEYS) {
      const v = (style as Record<string, unknown>)[key];
      if ((typeof v === "string" && SAFE_CSS.test(v)) || typeof v === "number") (el.style as unknown as Record<string, string>)[key] = String(v);
    }
  }

  // ---------- popups
  setPopup(id: FeatureId, content: PopupContent | null) {
    if (content === null) { this.popupContent.delete(id); if (this.popup?.id === id) this.closePopup(); return; }
    this.popupContent.set(id, content);
    if (this.popup?.id === id) { const { latlng, offset } = this.popup; this.openPopup(id, latlng, offset); }
  }
  private togglePopup(id: FeatureId, latlng: LatLng, offset: number) {
    if (this.popup?.id === id) this.closePopup();
    else if (this.popupContent.has(id)) this.openPopup(id, latlng, offset);
  }
  private openPopup(id: FeatureId, latlng: LatLng, offset: number) {
    this.closePopup();
    const content = this.popupContent.get(id);
    if (content === undefined) return;
    const el = div("tuimap-popup");
    const box = div("tuimap-popup-box");
    const body = div("tuimap-popup-body");
    // Strings become text nodes, so feature data can never inject markup
    body.append(typeof content === "string" ? document.createTextNode(content) : content);
    const close = document.createElement("button");
    close.type = "button";
    close.className = "tuimap-popup-close";
    close.setAttribute("aria-label", "Close popup");
    close.textContent = "\u00d7";
    close.addEventListener("click", (e) => { e.stopPropagation(); this.closePopup(); this.container.focus({ preventScroll: true }); });
    box.append(close, body);
    box.setAttribute("role", "dialog");
    el.append(box);
    for (const type of ["pointerdown", "click", "dblclick", "wheel"]) el.addEventListener(type, (e) => e.stopPropagation());
    this.popupPane.append(el);
    this.popup = { id, latlng, el, offset };
    this.placePopup();
  }
  private placePopup() {
    if (!this.popup) return;
    const p = this.toScreen(project(this.popup.latlng, 0));
    this.popup.el.style.transform = `translate(${p.x.toFixed(1)}px,${(p.y - this.popup.offset).toFixed(1)}px)`;
  }
  private closePopup() {
    if (!this.popup) return;
    // Detach caller-owned elements so frameworks keep them alive
    this.popup.el.querySelector(".tuimap-popup-body")?.replaceChildren();
    this.popup.el.remove();
    this.popup = null;
  }

  // ---------- gesture hint (cooperative mode)
  private showHint(text: string) {
    if (!this.hintEl) { this.hintEl = div("tuimap-gesture-hint"); this.hintEl.setAttribute("role", "status"); this.container.append(this.hintEl); }
    this.hintEl.textContent = text;
    this.hintEl.classList.add("tuimap-gesture-hint--on");
    clearTimeout(this.hintTimer);
    this.hintTimer = window.setTimeout(() => this.hintEl?.classList.remove("tuimap-gesture-hint--on"), 1400);
  }

  // ---------- controls
  private buildControls(): HTMLElement {
    const bar = div("tuimap-controls");
    const mk = (label: string, text: string, delta: number) => {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "tuimap-control-button";
      b.setAttribute("aria-label", label);
      b.textContent = text;
      b.addEventListener("click", (e) => { e.stopPropagation(); this.stepZoom(delta); });
      for (const type of ["pointerdown", "dblclick"]) b.addEventListener(type, (e) => e.stopPropagation());
      return b;
    };
    this.zoomIn = mk("Zoom in", "+", 1);
    this.zoomOut = mk("Zoom out", "\u2212", -1);
    bar.append(this.zoomIn, this.zoomOut);
    return bar;
  }
  private syncControls() {
    this.zoomIn.disabled = this.z >= this.maxZoom() - 1e-6;
    this.zoomOut.disabled = this.z <= this.minZoom() + 1e-6;
  }
  /** Move to the next whole zoom level, around `pt` (the center by default) */
  private stepZoom(delta: number, pt: ScreenPoint = { x: this.size.w / 2, y: this.size.h / 2 }) {
    const target = delta > 0 ? Math.floor(this.z + 1e-6) + 1 : Math.ceil(this.z - 1e-6) - 1;
    const z = this.clampZoom(target);
    if (reducedMotion()) { this.setZoomAnchored(z, this.fromScreen(pt), pt); this.renderNow(); this.finish(); }
    else this.zoomAround(z, pt);
  }

  // ---------- input
  private bindInput() {
    const el = this.container;
    const on = <K extends keyof HTMLElementEventMap>(type: K, fn: (e: HTMLElementEventMap[K]) => void, opts?: AddEventListenerOptions) => {
      el.addEventListener(type, fn, opts);
      this.cleanups.push(() => el.removeEventListener(type, fn, opts));
    };
    // Interactive overlays (buttons, links, inputs, info cards) must not start a pan: it would capture the pointer and swallow their click
    const ignore = ".tuimap-controls,.tuimap-popup,.tuimap-attribution,.tuimap-track-card,.tuimap-draw-toolbar,button,a,input,select,textarea";
    const pointers = new Map<number, ScreenPoint>();
    let drag: { id: number; moved: boolean; samples: { t: number; x: number; y: number }[] } | null = null;
    let pinch: { dist: number; z: number; anchor: Point } | null = null;

    const capture = (id: number) => { try { el.setPointerCapture?.(id); } catch { /* synthetic pointer */ } };
    const startPinch = () => {
      const [a, b] = [...pointers.values()] as [ScreenPoint, ScreenPoint];
      const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      pinch = { dist: Math.max(Math.hypot(a.x - b.x, a.y - b.y), 1), z: this.z, anchor: this.fromScreen(mid) };
    };

    on("pointerdown", (e) => {
      if (this.suspended || e.button !== 0 || (e.target as Element).closest(ignore)) return;
      this.stopMotion();
      pointers.set(e.pointerId, this.local(e));
      // No pointer capture yet: capturing on press would make the browser deliver the click to the map instead of
      // the marker or shape that was pressed. Capture starts once the pointer actually drags (below).
      if (pointers.size === 2) { for (const pid of pointers.keys()) capture(pid); drag = null; startPinch(); }
      else if (pointers.size === 1) {
        // Cooperative on touch: one finger scrolls the page, two fingers move the map
        if (this.options.gestureHandling === "cooperative" && e.pointerType === "touch") { drag = null; this.showHint("Use two fingers to move the map"); }
        else drag = { id: e.pointerId, moved: false, samples: [{ t: now(), x: e.clientX, y: e.clientY }] };
      }
    });

    on("pointermove", (e) => {
      if (!pointers.has(e.pointerId)) return;
      const prev = pointers.get(e.pointerId)!, cur = this.local(e);
      pointers.set(e.pointerId, cur);
      if (pinch && pointers.size >= 2) {
        const [a, b] = [...pointers.values()] as [ScreenPoint, ScreenPoint];
        const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
        const dist = Math.max(Math.hypot(a.x - b.x, a.y - b.y), 1);
        this.setZoomAnchored(pinch.z + Math.log2(dist / pinch.dist), pinch.anchor, mid);
        el.classList.add("tuimap-dragging");
        this.suppressClick = true;
        this.renderNow();
        return;
      }
      if (!drag || drag.id !== e.pointerId) return;
      if (!drag.moved) {
        const s0 = drag.samples[0];
        if (Math.hypot(e.clientX - s0.x, e.clientY - s0.y) < DRAG_THRESHOLD) return;
        drag.moved = true;
        capture(e.pointerId);
        el.classList.add("tuimap-dragging");
      }
      drag.samples.push({ t: now(), x: e.clientX, y: e.clientY });
      if (drag.samples.length > 5) drag.samples.shift();
      this.shift(cur.x - prev.x, cur.y - prev.y);
      this.renderNow();
    });

    const end = (e: PointerEvent) => {
      if (!pointers.has(e.pointerId)) return;
      pointers.delete(e.pointerId);
      try { el.releasePointerCapture?.(e.pointerId); } catch { /* already released */ }
      if (pinch) {
        // One finger stays down: carry on as a drag from where it is
        if (pointers.size >= 1) { const [id] = [...pointers.keys()]; drag = { id: id, moved: true, samples: [] }; }
        if (pointers.size < 2) pinch = null;
        if (pointers.size === 0) { el.classList.remove("tuimap-dragging"); setTimeout(() => { this.suppressClick = false; }, 0); this.renderNow(); this.finish(); }
        return;
      }
      if (!drag || drag.id !== e.pointerId) return;
      const { moved, samples } = drag;
      drag = null;
      el.classList.remove("tuimap-dragging");
      if (moved) {
        // The click that follows a drag must not select anything
        this.suppressClick = true;
        setTimeout(() => { this.suppressClick = false; }, 0);
        this.inertia(samples);
      } else if (e.type === "pointerup" && !(e.target as Element).closest(`${ignore},.tuimap-marker,.tuimap-feature`)) {
        this.closePopup();
        this.events.click(unproject(this.fromScreen(this.local(e)), 0));
      }
    };
    on("pointerup", end);
    on("pointercancel", end);

    on("wheel", (e) => {
      if (this.suspended) { e.preventDefault(); return; }
      // Cooperative: a scrolling page keeps its wheel. Zoom needs Ctrl (pinch on a trackpad sends it) or Cmd.
      if (this.options.gestureHandling === "cooperative" && !(e.ctrlKey || e.metaKey)) { this.showHint(`Use ${navigator.platform.includes("Mac") ? "\u2318" : "Ctrl"} + scroll to zoom the map`); return; }
      e.preventDefault();
      const unit = e.deltaMode === 1 ? 33 : 1;
      const dz = Math.max(-1.5, Math.min(1.5, (-e.deltaY * unit * (e.ctrlKey ? 0.02 : 0.01))));
      const base = this.wheel ? this.wheel.target : this.z;
      const target = this.clampZoom(base + dz);
      const anchorPt = this.local(e);
      if (this.wheel && this.motion?.kind === "wheel") { this.wheel.target = target; this.wheel.anchor = anchorPt; return; }
      const state = { target, anchor: anchorPt };
      const anchorW = this.fromScreen(anchorPt);
      let anchorWorld = anchorW;
      this.run("wheel", (dt) => {
        // Ease toward the target; if the pointer moved, re-anchor so the point under it stays put
        if (state.anchor.x !== anchorPt.x || state.anchor.y !== anchorPt.y) { anchorWorld = this.fromScreen(state.anchor); anchorPt.x = state.anchor.x; anchorPt.y = state.anchor.y; }
        const f = 1 - Math.exp(-dt / 70);
        const next = this.z + (state.target - this.z) * f;
        const done = Math.abs(state.target - next) < 0.003;
        this.setZoomAnchored(done ? state.target : next, anchorWorld, anchorPt);
        return !done;
      });
      this.wheel = state;
    }, { passive: false });

    on("contextmenu", (e) => {
      const t = e.target as Element;
      if (t.closest(`${ignore},[data-role]`)) return;
      const p = this.local(e);
      this.events.contextMenu(unproject(this.fromScreen(p), 0), p, () => e.preventDefault());
    });
    on("dblclick", (e) => {
      if (this.suspended || (e.target as Element).closest(`${ignore},.tuimap-marker`)) return;
      this.events.dblClick(unproject(this.fromScreen(this.local(e)), 0));
      this.stepZoom(e.shiftKey ? -1 : 1, this.local(e));
    });

    on("keydown", (e) => {
      if (e.target !== el || this.suspended) return;
      const step = 120;
      const moves: Record<string, [number, number]> = { ArrowLeft: [step, 0], ArrowRight: [-step, 0], ArrowUp: [0, step], ArrowDown: [0, -step] };
      const m = moves[e.key];
      if (m) {
        e.preventDefault();
        const [dx, dy] = m;
        if (reducedMotion()) { this.shift(dx, dy); this.renderNow(); this.finish(); return; }
        let moved = 0;
        this.tween("key", 220, (t) => { const d = t - moved; moved = t; this.shift(dx * d, dy * d); });
      }
      else if (e.key === "+" || e.key === "=") this.stepZoom(1);
      else if (e.key === "-" || e.key === "_") this.stepZoom(-1);
      else if (e.key === "Escape") this.closePopup();
    });
  }

  /** Keep gliding after a fast drag, slowing down smoothly */
  private inertia(samples: { t: number; x: number; y: number }[]) {
    const a = samples[0], b = samples[samples.length - 1];
    if (!a || !b || reducedMotion() || b.t - a.t < 1 || now() - b.t > 80) return this.finish();
    let vx = (b.x - a.x) / (b.t - a.t), vy = (b.y - a.y) / (b.t - a.t);
    if (Math.hypot(vx, vy) < 0.15) return this.finish();
    const max = 3;
    const sp = Math.hypot(vx, vy);
    if (sp > max) { vx *= max / sp; vy *= max / sp; }
    this.run("inertia", (dt) => {
      this.shift(vx * dt, vy * dt);
      const decay = Math.exp(-dt / 325);
      vx *= decay; vy *= decay;
      return Math.hypot(vx, vy) > 0.02;
    });
  }
}
