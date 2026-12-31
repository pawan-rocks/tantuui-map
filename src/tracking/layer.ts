import { Emitter } from "../emitter.js";
import { bearing, circleRing, distance } from "../geo/index.js";
import type { LatLng, MapController, MapSurface, Unsubscribe } from "../types.js";
import type { Geofence, TrackedAsset, TrackingPosition, TrackingService, TrackingStatus } from "./service.js";

const SVG_NS = "http://www.w3.org/2000/svg";

export interface TrackingLayerOptions {
  /** Longest glide between two fixes in ms (default 1500). Shorter real gaps glide for the gap. */
  animationMs?: number;
  /** Glide markers between fixes (default true; off when the user prefers reduced motion) */
  interpolate?: boolean;
  /** Points kept in each trail (default 40, 0 hides trails) */
  trailLength?: number;
  /** Show the asset id next to each marker (default true) */
  labels?: boolean;
  /** Draw the service's geofences (default true) */
  showGeofences?: boolean;
  /** Text for the label (default: the id) */
  labelFor?: (asset: TrackedAsset) => string;
  /** Stacking order among layers. */
  zIndex?: number;
}

export interface TrackingLayerEvents {
  select: { id: string | null };
  follow: { id: string | null };
}

interface Visual {
  id: string;
  el: HTMLElement;
  arrow: HTMLElement;
  label: HTMLElement;
  from: LatLng; to: LatLng; cur: LatLng;
  fromH: number; toH: number; curH: number;
  t0: number; dur: number;
  trail: LatLng[];
  path: SVGPathElement;
  status: TrackingStatus;
}

const shortest = (a: number, b: number) => ((((b - a) % 360) + 540) % 360) - 180;
const reduced = () => typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;

/**
 * Draws a TrackingService on the map: heading-aware markers that glide between fixes, trails, status colors,
 * geofence outlines, an info card for the selected asset, and follow mode. It only reads from the service.
 */
export class TrackingLayer {
  private surface: MapSurface;
  private root = document.createElement("div");
  private svg = document.createElementNS(SVG_NS, "svg");
  private fenceGroup = document.createElementNS(SVG_NS, "g");
  private trailGroup = document.createElementNS(SVG_NS, "g");
  private vehicles = document.createElement("div");
  private card = document.createElement("div");
  /** The info card lives in its own overlay above the editing handles, so it can always be clicked */
  private cardRoot = document.createElement("div");
  private removeCardOverlay: () => void;
  private visuals = new Map<string, Visual>();
  private fencePaths = new Map<string, SVGPathElement>();
  private offs: Unsubscribe[] = [];
  private removeOverlay: () => void;
  private raf = 0;
  private selected: string | null = null;
  private following: string | null = null;
  private disposed = false;
  private readonly emitter = new Emitter<TrackingLayerEvents>();
  readonly on = this.emitter.on.bind(this.emitter);
  private readonly o: Required<Omit<TrackingLayerOptions, "labelFor" | "zIndex">> & Pick<TrackingLayerOptions, "labelFor" | "zIndex">;

  constructor(private map: MapController, private service: TrackingService, options: TrackingLayerOptions = {}) {
    if (!map.surface) throw new Error("the tracking layer needs an engine with a surface (the default TuiMapEngine has one)");
    this.surface = map.surface;
    this.o = { animationMs: options.animationMs ?? 1500, interpolate: options.interpolate ?? true, trailLength: options.trailLength ?? 40, labels: options.labels ?? true, showGeofences: options.showGeofences ?? true, labelFor: options.labelFor, zIndex: options.zIndex };

    this.root.className = "tuimap-track-layer";
    this.root.style.cssText = "left:0;top:0;width:100%;height:100%;pointer-events:none;overflow:hidden";
    this.svg.setAttribute("class", "tuimap-track-svg");
    this.svg.style.cssText = "position:absolute;left:0;top:0;width:100%;height:100%;overflow:visible";
    this.svg.append(this.fenceGroup, this.trailGroup);
    this.vehicles.className = "tuimap-track-vehicles";
    this.card.className = "tuimap-track-card";
    this.card.hidden = true;
    this.card.style.pointerEvents = "auto";
    this.root.append(this.svg, this.vehicles);
    this.cardRoot.className = "tuimap-track-card-layer";
    this.cardRoot.style.cssText = "left:0;top:0;width:100%;height:100%;pointer-events:none;overflow:hidden";
    this.cardRoot.append(this.card);
    for (const t of ["pointerdown", "wheel", "dblclick"]) this.card.addEventListener(t, (e) => e.stopPropagation());
    this.removeOverlay = this.surface.addOverlay(this.root, options.zIndex ?? 4);
    this.removeCardOverlay = this.surface.addOverlay(this.cardRoot, 13);

    for (const a of service.list()) this.upsert(a.latest, a, null);
    this.offs.push(
      service.on("position", ({ position, asset, previous }) => this.upsert(position, asset, previous)),
      service.on("stale", ({ id }) => this.setStatus(id, "offline")),
      service.on("online", ({ id }) => { const a = this.service.get(id); if (a) this.setStatus(id, a.status); }),
      service.on("remove", ({ id }) => this.drop(id)),
      service.on("geofence:enter", () => this.request()),
      service.on("geofence:exit", () => this.request()),
      this.surface.onViewChange(() => this.request()),
      map.events.on("map:destroy", () => this.dispose()),
    );
    // Dragging the map ends follow mode
    const c = this.surface.container;
    const down = (e: PointerEvent) => { if (this.following && !(e.target as Element).closest(".tuimap-vehicle,.tuimap-track-card")) this.follow(null); };
    c.addEventListener("pointerdown", down, true);
    this.offs.push(() => c.removeEventListener("pointerdown", down, true));
    const key = (e: KeyboardEvent) => { if (e.key === "Escape" && this.selected) this.select(null); };
    c.addEventListener("keydown", key);
    this.offs.push(() => c.removeEventListener("keydown", key));
    this.request();
  }

  // ---------- public
  get selectedId() { return this.selected; }
  get followingId() { return this.following; }
  getDisplayPosition(id: string): LatLng | undefined { return this.visuals.get(id)?.cur; }

  select(id: string | null) {
    if (id !== null && !this.visuals.has(id)) return;
    if (this.selected) this.visuals.get(this.selected)?.el.classList.remove("tuimap-vehicle--selected");
    this.selected = id;
    if (id) this.visuals.get(id)!.el.classList.add("tuimap-vehicle--selected");
    this.card.hidden = id === null;
    this.renderCard();
    this.emitter.emit("select", { id });
    this.request();
  }

  /** Keep the map centered on an asset until the user drags the map (or follow(null)) */
  follow(id: string | null) {
    if (id !== null && !this.visuals.has(id)) return;
    this.following = id;
    this.emitter.emit("follow", { id });
    if (id) { const v = this.visuals.get(id)!; this.map.view.setCenter(v.to, { animate: true, duration: 500 }); }
  }

  /** Zoom the map to show every tracked asset */
  fitAll(options: { padding?: number } = {}) {
    const pts = [...this.visuals.values()].map((v) => v.to);
    if (!pts.length) return;
    let s = 90, w = 180, n = -90, e = -180;
    for (const [lat, lng] of pts) { s = Math.min(s, lat); n = Math.max(n, lat); w = Math.min(w, lng); e = Math.max(e, lng); }
    if (s === n && w === e) this.map.view.setView([s, w], Math.max(this.map.view.getZoom(), 14), { animate: true });
    else this.map.view.fitBounds([s, w, n, e], { animate: true, padding: options.padding ?? 80 });
  }

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    cancelAnimationFrame(this.raf);
    this.offs.forEach((fn) => fn());
    this.removeOverlay(); this.removeCardOverlay();
    this.visuals.clear(); this.fencePaths.clear();
    this.emitter.clear();
  }

  // ---------- state to DOM
  private upsert(p: TrackingPosition, asset: TrackedAsset, previous: TrackingPosition | null) {
    const to: LatLng = [p.latitude, p.longitude];
    let v = this.visuals.get(p.id);
    const animate = this.o.interpolate && !reduced();
    if (!v) {
      v = this.create(p.id, to, p.heading ?? 0, asset.status);
      this.visuals.set(p.id, v);
    } else {
      let heading = p.heading;
      // Without a reported heading, face the direction of travel
      if (heading === undefined && previous && distance([previous.latitude, previous.longitude], to) > 2) heading = bearing([previous.latitude, previous.longitude], to);
      v.from = v.cur; v.fromH = v.curH;
      v.to = to; v.toH = heading ?? v.toH;
      const gap = previous ? p.timestamp - previous.timestamp : 0;
      v.dur = animate ? Math.max(120, Math.min(this.o.animationMs, gap > 0 ? gap : this.o.animationMs)) : 0;
      v.t0 = performance.now();
      if (!animate) { v.cur = to; v.curH = v.toH; }
      this.setStatus(p.id, asset.status);
    }
    if (this.o.trailLength > 0) { v.trail.push(to); if (v.trail.length > this.o.trailLength) v.trail.shift(); }
    if (this.o.labels) v.label.textContent = this.o.labelFor ? this.o.labelFor(asset) : p.id;
    if (this.selected === p.id) this.renderCard();
    if (this.following === p.id) this.map.view.setCenter(to, { animate: true, duration: v.dur || 300 });
    this.request();
  }

  private create(id: string, at: LatLng, heading: number, status: TrackingStatus): Visual {
    const el = document.createElement("button");
    el.type = "button";
    el.className = `tuimap-vehicle tuimap-vehicle--${status}`;
    el.style.cssText = "position:absolute;left:0;top:0;pointer-events:auto";
    const pulse = document.createElement("span"); pulse.className = "tuimap-vehicle-pulse";
    const arrow = document.createElement("span"); arrow.className = "tuimap-vehicle-arrow";
    const svg = document.createElementNS(SVG_NS, "svg");
    svg.setAttribute("viewBox", "0 0 24 24"); svg.setAttribute("width", "28"); svg.setAttribute("height", "28");
    const shape = document.createElementNS(SVG_NS, "path");
    shape.setAttribute("d", "M12 2.5 19.5 21 12 16.8 4.5 21z");
    svg.append(shape); arrow.append(svg);
    const label = document.createElement("span"); label.className = "tuimap-vehicle-label";
    label.hidden = !this.o.labels;
    el.append(pulse, arrow, label);
    el.setAttribute("aria-label", `${id}, ${status}`);
    el.addEventListener("click", (e) => { e.stopPropagation(); this.select(this.selected === id ? null : id); });
    el.addEventListener("dblclick", (e) => { e.stopPropagation(); this.follow(this.following === id ? null : id); });
    for (const t of ["pointerdown", "wheel"]) el.addEventListener(t, (e) => e.stopPropagation());
    this.vehicles.append(el);
    const path = document.createElementNS(SVG_NS, "path");
    path.setAttribute("class", `tuimap-trail tuimap-trail--${status}`);
    path.setAttribute("fill", "none");
    this.trailGroup.append(path);
    return { id, el, arrow, label, from: at, to: at, cur: at, fromH: heading, toH: heading, curH: heading, t0: 0, dur: 0, trail: [at], path, status };
  }

  private setStatus(id: string, status: TrackingStatus) {
    const v = this.visuals.get(id);
    if (!v || v.status === status) return;
    v.el.classList.replace(`tuimap-vehicle--${v.status}`, `tuimap-vehicle--${status}`);
    v.path.setAttribute("class", `tuimap-trail tuimap-trail--${status}`);
    v.status = status;
    v.el.setAttribute("aria-label", `${id}, ${status}`);
    if (this.selected === id) this.renderCard();
  }

  private drop(id: string) {
    const v = this.visuals.get(id);
    if (!v) return;
    v.el.remove(); v.path.remove();
    this.visuals.delete(id);
    if (this.selected === id) this.select(null);
    if (this.following === id) this.follow(null);
  }

  private renderCard() {
    const a = this.selected ? this.service.get(this.selected) : undefined;
    if (!a) { this.card.hidden = true; return; }
    this.card.hidden = false;
    const p = a.latest;
    const rows: [string, string][] = [
      ["Status", a.status],
      ["Speed", p.speed !== undefined ? `${(p.speed * 3.6).toFixed(0)} km/h` : "n/a"],
      ["Heading", p.heading !== undefined ? `${Math.round(p.heading)}\u00b0` : "n/a"],
      ["Updated", new Date(p.timestamp).toLocaleTimeString()],
    ];
    const head = document.createElement("div"); head.className = "tuimap-track-card-head";
    const title = document.createElement("strong"); title.textContent = a.id;
    const close = document.createElement("button"); close.type = "button"; close.className = "tuimap-track-card-close"; close.setAttribute("aria-label", "Close"); close.textContent = "\u00d7";
    close.addEventListener("click", () => { this.select(null); this.surface.container.focus({ preventScroll: true }); });
    head.append(title, close);
    const list = document.createElement("dl");
    for (const [k, val] of rows) { const dt = document.createElement("dt"), dd = document.createElement("dd"); dt.textContent = k; dd.textContent = val; list.append(dt, dd); }
    const follow = document.createElement("button");
    follow.type = "button"; follow.className = "tuimap-track-card-follow";
    follow.textContent = this.following === a.id ? "Stop following" : "Follow";
    follow.addEventListener("click", () => { this.follow(this.following === a.id ? null : a.id); this.renderCard(); });
    this.card.replaceChildren(head, list, follow);
  }

  // ---------- frame loop
  private request() {
    if (this.raf || this.disposed) return;
    this.raf = requestAnimationFrame(() => { this.raf = 0; this.frame(performance.now()); });
  }

  /** Render one frame at time `now` (ms, performance.now scale). Exposed for tests. */
  frame(now: number) {
    if (this.disposed || this.map.destroyed) return;
    let animating = false;
    const s = this.surface;
    for (const v of this.visuals.values()) {
      if (v.dur > 0) {
        const t = Math.min((now - v.t0) / v.dur, 1);
        v.cur = [v.from[0] + (v.to[0] - v.from[0]) * t, v.from[1] + (v.to[1] - v.from[1]) * t];
        v.curH = (v.fromH + shortest(v.fromH, v.toH) * t + 360) % 360;
        if (t >= 1) v.dur = 0; else animating = true;
      } else { v.cur = v.to; v.curH = v.toH; }
      const pt = s.latLngToPoint(v.cur);
      v.el.style.transform = `translate(${pt.x.toFixed(1)}px,${pt.y.toFixed(1)}px)`;
      v.arrow.style.transform = `rotate(${v.curH.toFixed(1)}deg)`;
      if (this.o.trailLength > 0 && v.trail.length > 1) {
        const pts = v.trail.slice(0, -1).concat([v.cur]).map((ll) => s.latLngToPoint(ll));
        v.path.setAttribute("d", pts.map((q, i) => `${i ? "L" : "M"}${q.x.toFixed(1)} ${q.y.toFixed(1)}`).join(""));
      }
    }
    if (this.o.showGeofences) this.drawFences();
    const sel = this.selected ? this.visuals.get(this.selected) : undefined;
    if (sel) {
      const pt = s.latLngToPoint(sel.cur);
      this.card.style.transform = `translate(${(pt.x + 22).toFixed(1)}px,${(pt.y - 28).toFixed(1)}px)`;
    }
    if (animating || this.following) this.request();
  }

  private drawFences() {
    const fences = this.service.listGeofences();
    const live = new Set(fences.map((f) => f.id));
    for (const [id, p] of this.fencePaths) if (!live.has(id)) { p.remove(); this.fencePaths.delete(id); }
    for (const f of fences) {
      let path = this.fencePaths.get(f.id);
      if (!path) { path = document.createElementNS(SVG_NS, "path"); this.fenceGroup.append(path); this.fencePaths.set(f.id, path); }
      path.setAttribute("d", this.fenceD(f));
      path.setAttribute("class", `tuimap-geofence${this.service.assetsInside(f.id).length ? " tuimap-geofence--occupied" : ""}`);
    }
  }

  private fenceD(f: Geofence): string {
    const ring: readonly LatLng[] = f.shape.type === "circle" ? circleRing(f.shape.center, f.shape.radius, 72) : f.shape.ring;
    return ring.map((ll, i) => { const p = this.surface.latLngToPoint(ll); return `${i ? "L" : "M"}${p.x.toFixed(1)} ${p.y.toFixed(1)}`; }).join("") + "Z";
  }
}
