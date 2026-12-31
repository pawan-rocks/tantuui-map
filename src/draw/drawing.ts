import type { Feature, FeatureCollection } from "geojson";
import { Emitter } from "../emitter.js";
import { circleRing, distance, pointInRing } from "../geo/index.js";
import { booleanOp, type BooleanOp, type PolyRings } from "../geo/ops.js";
import type { LatLng, MapController, MapFeature, MapSurface, ScreenPoint, Unsubscribe } from "../types.js";
import { assertGeometry } from "../validate.js";
import {
  asPolygon, checkShape, explodeGeometry, insertPoint, mapShape, measure, movePoint, partsOf, rectangleRing, removePoint, shapeOf, shapeProperty,
  toGeometry, validateShape, verticesOf, type Shape,
} from "./model.js";

const SVG_NS = "http://www.w3.org/2000/svg";
const UI = ".tuimap-controls,.tuimap-draw-toolbar,.tuimap-popup,.tuimap-attribution,.tuimap-track-card,.tuimap-vehicle,button,a,input,select,textarea";

/** The tools you can pick. Multi-part shapes are made with "add part" and "add hole" on an existing shape. */
export type ToolKind = "point" | "line" | "polygon" | "rectangle" | "circle";
export type DrawMode = "select" | ToolKind;
export type PartId = [group: number, ring: number];

export interface DrawStyle {
  /** Line color. */
  stroke?: string;
  /** Fill color. */
  fill?: string;
  /** 0 to 1. */
  fillOpacity?: number;
  /** Line width in pixels. */
  strokeWidth?: number;
}

export interface DrawingOptions {
  /** Snap to nearby vertices of drawn shapes (default on, 12 px). Hold Alt to bypass. */
  snap?: boolean | { distance?: number };
  /** Default look of new shapes. */
  style?: DrawStyle;
  /** Prefix of the ids of drawn shapes (default "draw-"). */
  idPrefix?: string;
  /** Undo steps kept (default 200) */
  historyLimit?: number;
  /**
   * A polygon whose edges cross itself: "allow" keeps it and reports a warning (like Google Maps; fix it with
   * fixCrossings()), "reject" refuses it. Default "allow".
   */
  selfIntersection?: "allow" | "reject";
  /**
   * A popup on every shape that says its name and size ("Polygon 1: 2.4 km\u00b2"), kept up to date as it changes.
   * true, or `{ format }` to write your own text (text only, never HTML).
   */
  popups?: boolean | { format?: (info: { name: string; kind: string; label: string }) => string };
}
const str = (v: unknown, fallback: string): string => (typeof v === "string" ? v : typeof v === "number" ? String(v) : fallback);
const KIND_NAMES: Record<string, string> = { point: "Marker", multipoint: "Markers", line: "Line", multiline: "Lines", polygon: "Polygon", multipolygon: "Multi-polygon", rectangle: "Rectangle", circle: "Circle" };

/** What an in-progress "add hole" or "add part" is adding to */
export interface DrawTarget { id: string; as: "hole" | "part" }

export interface DrawingEvents {
  mode: { mode: DrawMode; target: DrawTarget | null };
  draft: { mode: DrawMode; points: readonly LatLng[]; label: string | null };
  "geometry:create": { feature: MapFeature };
  "geometry:change": { before: MapFeature; after: MapFeature };
  "geometry:delete": { feature: MapFeature };
  select: { id: string | null; ids: string[] };
  invalid: { message: string };
  /** The shape was kept but is questionable, e.g. it crosses itself */
  warning: { id: string; messages: string[] };
  history: { canUndo: boolean; canRedo: boolean };
  cancel: { mode: DrawMode };
}

interface Command { undo(): void; redo(): void }
interface Draft { kind: ToolKind; points: LatLng[] }
interface Snapshot { geometry: MapFeature["geometry"]; properties: Record<string, unknown> }

const clone = <T,>(v: T): T => JSON.parse(JSON.stringify(v)) as T;
const svgEl = <K extends keyof SVGElementTagNameMap>(tag: K, attrs: Record<string, string | number> = {}) => {
  const el = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v));
  return el;
};
const sameId = (a: PartId, b: PartId) => a[0] === b[0] && a[1] === b[1];
const stripShape = (p: Record<string, unknown>) => { const { shape: _s, ...rest } = p; return rest; };

/**
 * Drawing and editing in the style of Google Maps, for every GeoJSON shape: points, lines, polygons (with holes),
 * rectangles, circles, and the multi-part versions. Click to place, snap to neighbours, live measurements, drag
 * vertices, drag an edge's midpoint to add a vertex, drag a shape to move it, add holes and parts, merge / subtract /
 * intersect shapes, and undo/redo for every change. Shapes live in the map as normal features.
 */
export class Drawing {
  private surface: MapSurface;
  private root = document.createElement("div");
  private svg = svgEl("svg");
  private gSecondary = svgEl("g");
  private gDraft = svgEl("g");
  private gSelect = svgEl("g");
  private gHandles = svgEl("g");
  private snapRing = svgEl("circle", { r: 9, class: "tuimap-draw-snap" });
  private tip = document.createElement("div");
  private offs: Unsubscribe[] = [];
  private removeOverlay: () => void;
  private emitter = new Emitter<DrawingEvents>();
  /** Subscribe to mode, draft, geometry:create, geometry:change, geometry:delete, select, history, warning, invalid and cancel. Returns an unsubscribe function. */
  readonly on = this.emitter.on.bind(this.emitter);

  private owned = new Set<string>();
  private counter = 0;
  private _mode: DrawMode = "select";
  private _target: DrawTarget | null = null;
  private draft: Draft | null = null;
  private cursor: LatLng | null = null;
  private sel: string[] = [];
  private undoStack: Command[] = [];
  private redoStack: Command[] = [];
  private down: { x: number; y: number; id: number } | null = null;
  private additive = false;
  private dragging = false;
  private dragCleanup: (() => void) | null = null;
  private disposed = false;
  private invalidNow = false;
  /** True for the rest of the event that a drawing tool just handled, so the map does not also react to it */
  private placing = false;
  private placedAt = -1e9;
  private readonly snapPx: number;
  /** Only what the app passed in. With no style, shapes follow the --tuimap-shape-* CSS variables. */
  private readonly style: DrawStyle;
  private readonly prefix: string;
  private readonly limit: number;
  private policy: "allow" | "reject";

  constructor(private map: MapController, options: DrawingOptions = {}) {
    if (!map.surface) throw new Error("drawing needs an engine with a surface (the default TuiMapEngine has one)");
    this.surface = map.surface;
    this.snapPx = options.snap === false ? 0 : typeof options.snap === "object" ? options.snap.distance ?? 12 : 12;
    this.style = { ...options.style };
    this.prefix = options.idPrefix ?? "shape-";
    this.limit = options.historyLimit ?? 200;
    this.policy = options.selfIntersection ?? "allow";
    this.popupOpt = options.popups;

    this.root.className = "tuimap-draw-layer";
    this.root.style.cssText = "left:0;top:0;width:100%;height:100%;pointer-events:none;overflow:hidden";
    this.svg.setAttribute("class", "tuimap-draw-svg");
    this.svg.style.cssText = "position:absolute;left:0;top:0;width:100%;height:100%;overflow:visible;pointer-events:none";
    this.snapRing.style.display = "none";
    this.svg.append(this.gSecondary, this.gSelect, this.gDraft, this.gHandles, this.snapRing);
    this.tip.className = "tuimap-draw-tip";
    this.tip.hidden = true;
    this.root.append(this.svg, this.tip);
    this.removeOverlay = this.surface.addOverlay(this.root, 8);

    const c = this.surface.container;
    const on = <K extends keyof HTMLElementEventMap>(type: K, fn: (e: HTMLElementEventMap[K]) => void, capture = false) => {
      c.addEventListener(type, fn, capture);
      this.offs.push(() => c.removeEventListener(type, fn, capture));
    };
    on("pointerdown", (e) => this.onDown(e), true);
    on("pointerup", (e) => this.onUp(e), true);
    on("pointermove", (e) => this.onHover(e));
    // While a tool is active, or right after it placed something, the map and its features must not also react
    const swallow = (window: number) => (e: Event) => {
      const t = e.target as Element;
      if (t.closest(UI) || t.closest("[data-role]")) return;
      if (this._mode !== "select" || performance.now() - this.placedAt < window) e.stopPropagation();
    };
    on("click", swallow(60), true);
    on("dblclick", swallow(500), true);
    on("keydown", (e) => this.onKey(e));
    this.offs.push(
      this.surface.onViewChange(() => this.render()),
      map.events.on("feature:click", ({ id }) => { if (this._mode === "select" && this.owned.has(id)) this.select(id, { additive: this.additive }); }),
      map.events.on("map:click", () => { if (this._mode === "select" && !this.placing) this.select(null); }),
      map.events.on("map:destroy", () => this.dispose()),
    );
  }

  // ---------- public state
  /** The current tool: "select", "point", "line", "polygon", "rectangle" or "circle". */
  get mode(): DrawMode { return this._mode; }
  /** Change how a polygon whose edges cross itself is treated from now on */
  setSelfIntersection(policy: "allow" | "reject") { this.policy = policy; }
  /** How a polygon whose edges cross itself is treated now ("allow" or "reject"). */
  get selfIntersection() { return this.policy; }
  /** The shape the handles belong to: the one selected, or the most recently added to a multi-selection */
  get selectedId(): string | null { return this.sel[this.sel.length - 1] ?? null; }
  /** Every selected shape (Shift/Ctrl/Cmd+click adds to the selection) */
  get selection(): readonly string[] { return this.sel; }
  /** Set while "add hole" / "add part" is waiting for you to draw */
  get target(): DrawTarget | null { return this._target; }
  /** Whether there is something to undo. */
  get canUndo() { return this.undoStack.length > 0; }
  /** Whether there is something to redo. */
  get canRedo() { return this.redoStack.length > 0; }
  /** Ids of the features this drawing manages */
  list(): string[] { return [...this.owned]; }
  /** Problems and warnings for one shape, e.g. to show them in your own UI */
  check(id: string): { errors: string[]; warnings: string[] } {
    const f = this.map.features.get(id), s = f && shapeOf(f);
    return s ? checkShape(s) : { errors: [], warnings: [] };
  }

  /** Pick a tool. */
  setMode(mode: DrawMode) {
    if (mode === this._mode && !this._target) return;
    this.beginTool(mode, null);
  }

  private beginTool(mode: DrawMode, target: DrawTarget | null) {
    this.cancelDraft(false);
    this.showSnap(null);
    this._mode = mode;
    this._target = mode === "select" ? null : target;
    const c = this.surface.container;
    c.classList.toggle("tuimap-drawing", mode !== "select");
    c.dataset["drawMode"] = mode;
    if (mode !== "select") this.select(null);
    this.emitter.emit("mode", { mode, target: this._target });
    this.render();
  }

  /** Select a shape (or several with `additive`), or pass null to clear the selection. */
  select(id: string | null, o: { additive?: boolean } = {}) {
    if (id !== null && (!this.owned.has(id) || !this.map.features.get(id))) id = null;
    let next: string[];
    if (id === null) next = [];
    else if (o.additive) next = this.sel.includes(id) ? this.sel.filter((x) => x !== id) : [...this.sel, id];
    else next = [id];
    if (next.length === this.sel.length && next.every((x, i) => x === this.sel[i])) return;
    this.sel = next;
    this.emitter.emit("select", { id: this.selectedId, ids: [...this.sel] });
    this.rebuildHandles();
    this.render();
  }

  /** Make a feature that already exists on the map editable */
  adopt(id: string) { const f = this.map.features.get(id); if (f && shapeOf(f)) this.owned.add(id); }

  /** Draw a shape from code (also what the pointer tools call when they finish) */
  create(shape: Shape, properties: Record<string, unknown> = {}): MapFeature | null {
    const problem = this.problemWith(shape);
    if (problem) { this.emitter.emit("invalid", { message: problem }); return null; }
    const id = `${this.prefix}${++this.counter}`;
    const feature = this.doCreate({ id, geometry: toGeometry(shape), properties: { kind: shape.kind, ...this.defaultStyle(shape), ...shapeProperty(shape), ...properties } });
    this.push({ undo: () => this.doRemove(id), redo: () => this.doCreate(feature) });
    this.warn(id, shape);
    return feature;
  }

  /** Replace a shape (used by the editing handles; also available to apps). The shape may change kind, e.g. polygon to multipolygon. */
  edit(id: string, shape: Shape): boolean {
    const f = this.map.features.get(id);
    if (!f || !this.owned.has(id)) return false;
    const problem = this.problemWith(shape);
    if (problem) { this.emitter.emit("invalid", { message: problem }); return false; }
    const before = this.snapshot(f), after: Snapshot = { geometry: toGeometry(shape), properties: { ...stripShape(f.properties), kind: shape.kind, ...shapeProperty(shape) } };
    this.doUpdate(id, after);
    this.push({ undo: () => this.doUpdate(id, before), redo: () => this.doUpdate(id, after) });
    this.warn(id, shape);
    this.rebuildHandles();
    return true;
  }

  /** Change the look of a shape. */
  setStyle(id: string, style: DrawStyle) {
    const f = this.map.features.get(id);
    if (!f || !this.owned.has(id)) return;
    const before = this.snapshot(f), after: Snapshot = { geometry: clone(f.geometry), properties: { ...clone(f.properties), style: { ...(f.properties["style"] as object), ...style } } };
    this.doUpdate(id, after);
    this.push({ undo: () => this.doUpdate(id, before), redo: () => this.doUpdate(id, after) });
  }

  /** Delete one shape, or (with no argument) every selected shape as a single undo step */
  delete(id?: string | null) {
    const ids = id === undefined ? [...this.sel] : id ? [id] : [];
    const copies = ids.filter((i) => this.owned.has(i)).map((i) => this.map.features.get(i)).filter((f): f is MapFeature => !!f).map((f) => clone(f));
    if (!copies.length) return;
    copies.forEach((f) => this.doRemove(f.id));
    this.push({ undo: () => copies.forEach((f) => this.doCreate(f)), redo: () => copies.forEach((f) => this.doRemove(f.id)) });
  }

  /** Remove one vertex of the selected shape (a hole or extra part with too few points disappears). Returns false if the shape could not stay valid. */
  removeVertex(index: number, part: PartId = [0, 0]): boolean {
    const f = this.selectedId ? this.map.features.get(this.selectedId) : undefined;
    const s = f && shapeOf(f);
    if (!f || !s) return false;
    const next = removePoint(s, part, index);
    return next ? this.edit(f.id, next) : false;
  }

  // ---------- holes, parts, boolean operations
  /** Start drawing a hole inside the selected polygon. Rectangles and circles become plain polygons when they get a hole. */
  startHole(id: string | null = this.selectedId): boolean {
    const f = id ? this.map.features.get(id) : undefined, s = f && shapeOf(f);
    if (!f || !s || !this.owned.has(f.id) || !["polygon", "multipolygon", "rectangle", "circle"].includes(s.kind)) { this.emitter.emit("invalid", { message: "Select a polygon first." }); return false; }
    this.beginTool("polygon", { id: f.id, as: "hole" });
    return true;
  }

  /** Start drawing another part for the selected shape: a point becomes a MultiPoint, a line a MultiLineString, an area a MultiPolygon */
  startPart(id: string | null = this.selectedId): boolean {
    const f = id ? this.map.features.get(id) : undefined, s = f && shapeOf(f);
    if (!f || !s || !this.owned.has(f.id)) { this.emitter.emit("invalid", { message: "Select a shape first." }); return false; }
    const tool: ToolKind = s.kind === "point" || s.kind === "multipoint" ? "point" : s.kind === "line" || s.kind === "multiline" ? "line" : "polygon";
    this.beginTool(tool, { id: f.id, as: "part" });
    return true;
  }

  /**
   * Combine the selected areas (or the given ids): "union" merges, "intersection" keeps the overlap, "difference" cuts the
   * others out of the first, "xor" keeps what is not shared. The inputs are replaced by the result (one undo step).
   * Holes and separate parts come out as polygon-with-holes or MultiPolygon.
   */
  combine(op: BooleanOp, ids: readonly string[] = this.sel): MapFeature | null {
    const sets: PolyRings[][] = [];
    for (const id of ids) {
      const f = this.map.features.get(id), s = f && shapeOf(f);
      const a = s && asPolygon(s);
      if (!f || !a || (a.kind !== "polygon" && a.kind !== "multipolygon")) { this.emitter.emit("invalid", { message: "Only areas (polygons, rectangles, circles) can be combined." }); return null; }
      sets.push((a.kind === "polygon" ? [a] : a.polygons).map((p) => ({ ring: p.ring, holes: p.holes ?? [] })));
    }
    if (sets.length < (op === "union" ? 1 : 2)) { this.emitter.emit("invalid", { message: "Select at least two areas first." }); return null; }
    const result = this.runOp(op, sets);
    if (!result) return null;
    const first = this.map.features.get(ids[0])!;
    const copies = ids.map((i) => clone(this.map.features.get(i)!));
    ids.forEach((i) => this.doRemove(i));
    const id = `${this.prefix}${++this.counter}`;
    const props = { ...stripShape(first.properties), kind: result.kind };
    const feature = this.doCreate({ id, geometry: toGeometry(result), properties: props });
    this.push({ undo: () => { this.doRemove(id); copies.forEach((f) => this.doCreate(f)); }, redo: () => { copies.forEach((f) => this.doRemove(f.id)); this.doCreate(feature); } });
    this.select(id);
    return feature;
  }

  /** Split a polygon whose edges cross itself into the separate valid parts it is made of (a bow-tie becomes two triangles), keeping the same feature */
  fixCrossings(id: string | null = this.selectedId): boolean {
    const f = id ? this.map.features.get(id) : undefined, s = f && shapeOf(f);
    const a = s && asPolygon(s);
    if (!f || !a || (a.kind !== "polygon" && a.kind !== "multipolygon")) { this.emitter.emit("invalid", { message: "Select a polygon first." }); return false; }
    const set = (a.kind === "polygon" ? [a] : a.polygons).map((p) => ({ ring: p.ring, holes: p.holes ?? [] }));
    const result = this.runOp("union", [set]);
    return !!result && this.edit(f.id, result);
  }

  private runOp(op: BooleanOp, sets: PolyRings[][]): Shape | null {
    let out: PolyRings[];
    try { out = booleanOp(op, sets[0], ...sets.slice(1)); }
    catch { this.emitter.emit("invalid", { message: "Those shapes could not be combined." }); return null; }
    if (!out.length) { this.emitter.emit("invalid", { message: "Nothing is left after that." }); return null; }
    return out.length === 1 ? { kind: "polygon", ring: out[0].ring, holes: out[0].holes } : { kind: "multipolygon", polygons: out.map((p) => ({ ring: p.ring, holes: p.holes })) };
  }

  /** Undo the last change. */
  undo() {
    const cmd = this.undoStack.pop();
    if (!cmd) return;
    cmd.undo(); this.redoStack.push(cmd);
    this.afterHistory();
  }
  /** Redo the last undone change. */
  redo() {
    const cmd = this.redoStack.pop();
    if (!cmd) return;
    cmd.redo(); this.undoStack.push(cmd);
    this.afterHistory();
  }

  private defaultStyle(shape: Shape): { style?: DrawStyle } {
    return shape.kind !== "point" && shape.kind !== "multipoint" && Object.keys(this.style).length ? { style: { ...this.style } } : {};
  }

  private problemWith(shape: Shape): string | null { return validateShape(shape, { selfIntersection: this.policy }); }

  private warn(id: string, shape: Shape) {
    const { warnings } = checkShape(shape);
    if (warnings.length && this.policy === "allow") this.emitter.emit("warning", { id, messages: warnings });
  }

  /** Finish the shape being drawn. Returns false (and emits "invalid") if it is not valid yet. */
  finish(): boolean {
    const d = this.draft;
    if (!d) return false;
    const drawn = this.draftShape(d.points, null);
    if (!drawn) { this.emitter.emit("invalid", { message: "Add more points first." }); return false; }
    const target = this._target;
    if (target) {
      const merged = this.mergeInto(target, drawn);
      if (!merged || !this.edit(target.id, merged)) return false;
      this.draft = null; this.cursor = null;
      this.showSnap(null);
      this.beginTool("select", null);
      this.select(target.id);
      return true;
    }
    const f = this.create(drawn);
    if (!f) return false;
    this.draft = null; this.cursor = null;
    this.showSnap(null);
    this.setMode("select");
    this.select(f.id);
    return true;
  }

  /** The target shape with the newly drawn hole or part added */
  private mergeInto(target: DrawTarget, drawn: Shape): Shape | null {
    const f = this.map.features.get(target.id), base = f && shapeOf(f);
    if (!base) return null;
    if (target.as === "hole") {
      const a = asPolygon(base);
      if (drawn.kind !== "polygon") return null;
      if (a.kind === "polygon") return { kind: "polygon", ring: a.ring, holes: [...(a.holes ?? []), drawn.ring] };
      if (a.kind === "multipolygon") {
        const i = a.polygons.findIndex((p) => drawn.ring.every((pt) => pointInRing(pt, p.ring)));
        if (i < 0) { this.emitter.emit("invalid", { message: "A hole must lie inside one of the parts." }); return null; }
        return { kind: "multipolygon", polygons: a.polygons.map((p, k) => (k === i ? { ...p, holes: [...(p.holes ?? []), drawn.ring] } : p)) };
      }
      return null;
    }
    switch (base.kind) {
      case "point": return drawn.kind === "point" ? { kind: "multipoint", points: [base.at, drawn.at] } : null;
      case "multipoint": return drawn.kind === "point" ? { kind: "multipoint", points: [...base.points, drawn.at] } : null;
      case "line": return drawn.kind === "line" ? { kind: "multiline", lines: [base.points, drawn.points] } : null;
      case "multiline": return drawn.kind === "line" ? { kind: "multiline", lines: [...base.lines, drawn.points] } : null;
      default: {
        const a = asPolygon(base);
        if (drawn.kind !== "polygon" && drawn.kind !== "rectangle" && drawn.kind !== "circle") return null;
        const part = asPolygon(drawn) as Extract<Shape, { kind: "polygon" }>;
        if (a.kind === "polygon") return { kind: "multipolygon", polygons: [{ ring: a.ring, holes: a.holes ?? [] }, { ring: part.ring, holes: [] }] };
        if (a.kind === "multipolygon") return { kind: "multipolygon", polygons: [...a.polygons, { ring: part.ring, holes: [] }] };
        return null;
      }
    }
  }

  /** Throw away the shape being drawn. */
  cancelDraft(emit = true) {
    if (!this.draft) return;
    this.draft = null; this.cursor = null;
    this.showSnap(null);
    if (emit) this.emitter.emit("cancel", { mode: this._mode });
    this.render();
  }

  private nameCount: Record<string, number> = {};
  private popupOpt: DrawingOptions["popups"];
  private refreshPopup(f: MapFeature) {
    if (!this.popupOpt) return;
    const shape = shapeOf(f);
    if (!shape) return;
    const info = { name: str(f.properties["name"], "Shape"), kind: shape.kind, label: measure(shape).label };
    const text = typeof this.popupOpt === "object" && this.popupOpt.format ? this.popupOpt.format(info) : `${info.name}: ${info.label}`;
    this.map.features.setPopup(f.id, text);
  }
  /** The name of a shape: "Polygon 1" unless you renamed it or imported it with a `name` */
  nameOf(id: string): string { return str(this.map.features.get(id)?.properties["name"], ""); }
  /** Give a shape a new name (kept in `properties.name`, so it exports with the GeoJSON). Not an undo step. */
  rename(id: string, name: string) {
    const f = this.map.features.get(id);
    if (!f || !this.owned.has(id)) return;
    const after = this.map.features.update(id, { properties: { ...f.properties, name: name.trim() || this.nameOf(id) } });
    this.refreshPopup(after);
    this.emitter.emit("geometry:change", { before: f, after });
  }
  /** Zoom to a shape, to several, or (no argument) to everything drawn */
  fit(ids?: string | readonly string[], options?: Parameters<MapController["view"]["fitFeatures"]>[1]) { this.map.view.fitFeatures(ids ?? [...this.owned], options); }
  /** Save every shape as a GeoJSON file in the browser's downloads */
  download(filename = "tantuui-shapes.geojson") {
    const blob = new Blob([JSON.stringify(this.exportGeoJSON(), null, 2)], { type: "application/geo+json" });
    const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = filename; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }
  /** Read a GeoJSON file (from an <input type=file>, a drop, ...) and add its shapes. A file that is not JSON is reported in `skipped`. */
  async importFile(file: Blob): Promise<{ added: string[]; skipped: { index: number; reason: string }[] }> {
    let data: unknown;
    try { data = JSON.parse(await file.text()); } catch { return { added: [], skipped: [{ index: -1, reason: "that file is not valid JSON" }] }; }
    return this.importGeoJSON(data);
  }
  /** Open the browser's file chooser, import the GeoJSON file that is picked, and zoom to it. Resolves with null if nothing was picked. */
  pickFile(): Promise<{ added: string[]; skipped: { index: number; reason: string }[] } | null> {
    return new Promise((resolve) => {
      const input = document.createElement("input");
      input.type = "file"; input.accept = ".geojson,.json,application/geo+json";
      input.onchange = async () => { const f = input.files?.[0]; if (!f) return resolve(null); const r = await this.importFile(f); if (r.added.length) this.fit(r.added); resolve(r); };
      input.addEventListener("cancel", () => resolve(null));
      input.click();
    });
  }
  /** Every shape as a GeoJSON FeatureCollection. */
  exportGeoJSON(): FeatureCollection {
    const features: Feature[] = [];
    for (const id of this.owned) {
      const f = this.map.features.get(id);
      if (f) features.push({ type: "Feature", id, geometry: clone(f.geometry), properties: clone(f.properties) });
    }
    return { type: "FeatureCollection", features };
  }

  /**
   * Add features from GeoJSON. Every geometry type works; a GeometryCollection is split into one editable shape per member.
   * Features that cannot be used are skipped and listed.
   */
  importGeoJSON(data: unknown): { added: string[]; skipped: { index: number; reason: string }[] } {
    const out = { added: [] as string[], skipped: [] as { index: number; reason: string }[] };
    const fc = data as FeatureCollection | undefined;
    const list = fc && fc.type === "FeatureCollection" && Array.isArray(fc.features) ? fc.features : fc && (fc as unknown as Feature).type === "Feature" ? [fc as unknown as Feature] : null;
    if (!list) { out.skipped.push({ index: -1, reason: "not a GeoJSON FeatureCollection or Feature" }); return out; }
    const created: MapFeature[] = [];
    list.forEach((f, index) => {
      try {
        if (!f || f.type !== "Feature" || !f.geometry) throw new Error("not a Feature with a geometry");
        assertGeometry(f.geometry);
        const props = (f.properties && typeof f.properties === "object" ? clone(f.properties) : {}) as Record<string, unknown>;
        const members = explodeGeometry(f.geometry);
        members.forEach((geometry, k) => {
          const shape = shapeOf({ geometry, properties: props });
          if (!shape) throw new Error(`${geometry.type} cannot be edited here`);
          const problem = this.problemWith(shape);
          if (problem) throw new Error(problem);
          let id = f.id !== undefined ? String(f.id) + (members.length > 1 ? `-${k + 1}` : "") : `${this.prefix}${++this.counter}`;
          while (this.map.features.get(id)) id = `${this.prefix}${++this.counter}`;
          created.push(this.doCreate({ id, geometry: clone(geometry), properties: { ...props, kind: shape.kind, ...this.defaultStyle(shape) } }));
        });
      } catch (e) { out.skipped.push({ index, reason: (e as Error).message }); }
    });
    out.added = created.map((f) => f.id);
    if (created.length) this.push({ undo: () => created.forEach((f) => this.doRemove(f.id)), redo: () => created.forEach((f) => this.doCreate(f)) });
    return out;
  }

  /** Remove the drawing layer and its listeners. */
  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    this.dragCleanup?.();
    this.offs.forEach((fn) => fn());
    this.removeOverlay();
    const c = this.surface.container;
    c.classList.remove("tuimap-drawing");
    delete c.dataset["drawMode"];
    this.emitter.clear();
  }

  // ---------- feature operations (every change goes through these so events stay consistent)
  private snapshot(f: MapFeature): Snapshot { return { geometry: clone(f.geometry), properties: clone(f.properties) }; }

  private doCreate(f: { id: string; geometry: MapFeature["geometry"]; properties: Record<string, unknown> }): MapFeature {
    const props = clone(f.properties);
    // Every shape gets a name ("Polygon 1") unless it came with one
    if (typeof props["name"] !== "string" || !props["name"]) { const k = str(props["kind"], "shape"); props["name"] = `${KIND_NAMES[k] ?? "Shape"} ${(this.nameCount[k] = (this.nameCount[k] ?? 0) + 1)}`; }
    const feature = this.map.features.add({ id: f.id, geometry: clone(f.geometry), properties: props });
    this.owned.add(feature.id);
    this.refreshPopup(feature);
    this.emitter.emit("geometry:create", { feature });
    return feature;
  }
  private doUpdate(id: string, to: Snapshot) {
    const before = this.map.features.get(id)!;
    const after = this.map.features.update(id, { geometry: clone(to.geometry), properties: clone(to.properties) });
    this.refreshPopup(after);
    this.emitter.emit("geometry:change", { before, after });
  }
  private doRemove(id: string) {
    const f = this.map.features.get(id);
    if (!f) return;
    if (this.sel.includes(id)) this.select(id, { additive: true });
    this.map.features.remove(id);
    this.owned.delete(id);
    this.emitter.emit("geometry:delete", { feature: f });
  }

  private push(cmd: Command) {
    this.undoStack.push(cmd);
    if (this.undoStack.length > this.limit) this.undoStack.shift();
    this.redoStack = [];
    this.emitHistory();
  }
  private afterHistory() {
    const alive = this.sel.filter((id) => this.map.features.get(id));
    if (alive.length !== this.sel.length) { this.sel = alive; this.emitter.emit("select", { id: this.selectedId, ids: [...alive] }); }
    this.rebuildHandles(); this.render(); this.emitHistory();
  }
  private emitHistory() { this.emitter.emit("history", { canUndo: this.canUndo, canRedo: this.canRedo }); }

  // ---------- pointer input
  private local(e: { clientX: number; clientY: number }): ScreenPoint {
    const r = this.surface.container.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  }

  /** Map position under the pointer, snapped to a neighbouring vertex when close enough */
  private pointAt(e: { clientX: number; clientY: number; altKey?: boolean }, exclude?: string): { at: LatLng; snapped: boolean } {
    const p = this.local(e);
    const raw = this.surface.pointToLatLng(p);
    if (!this.snapPx || e.altKey) return { at: raw, snapped: false };
    let best: LatLng | null = null, bestD = this.snapPx;
    const consider = (ll: LatLng) => {
      const s = this.surface.latLngToPoint(ll), d = Math.hypot(s.x - p.x, s.y - p.y);
      if (d <= bestD) { bestD = d; best = ll; }
    };
    for (const id of this.owned) {
      if (id === exclude) continue;
      const f = this.map.features.get(id), s = f && shapeOf(f);
      if (s) verticesOf(s).forEach(consider);
    }
    if (this.draft) this.draft.points.forEach(consider);
    return best ? { at: best, snapped: true } : { at: raw, snapped: false };
  }

  private onDown(e: PointerEvent) {
    this.additive = e.shiftKey || e.ctrlKey || e.metaKey;
    this.down = e.button === 0 ? { x: e.clientX, y: e.clientY, id: e.pointerId } : null;
  }

  private onUp(e: PointerEvent) {
    const d = this.down;
    this.down = null;
    if (!d || d.id !== e.pointerId || this._mode === "select" || this.dragging) return;
    if ((e.target as Element).closest(UI) || Math.hypot(e.clientX - d.x, e.clientY - d.y) > 4) return;
    this.placing = true;
    this.placedAt = performance.now();
    setTimeout(() => { this.placing = false; }, 0);
    this.placePoint(this.pointAt(e).at);
  }

  private onHover(e: PointerEvent) {
    if (this._mode === "select" || this.dragging) return;
    const { at, snapped } = this.pointAt(e);
    this.cursor = at;
    this.showSnap(snapped ? at : null);
    this.render(e);
  }

  /** One click of a drawing tool */
  private placePoint(at: LatLng) {
    const kind = this._mode as ToolKind;
    if (kind === "point") {
      if (this._target) { const t = this._target; const merged = this.mergeInto(t, { kind: "point", at }); if (merged && this.edit(t.id, merged)) { this.beginTool("select", null); this.select(t.id); } return; }
      const f = this.create({ kind: "point", at });
      if (f) { this.setMode("select"); this.select(f.id); }
      return;
    }
    const d = (this.draft ??= { kind, points: [] });
    const near = (ll: LatLng | undefined) => { if (!ll) return false; const a = this.surface.latLngToPoint(ll), b = this.surface.latLngToPoint(at); return Math.hypot(a.x - b.x, a.y - b.y) < 10; };
    if (kind === "line" || kind === "polygon") {
      // Clicking the last point (a double click) or, for polygons, the first point closes the shape
      const enough = kind === "line" ? 2 : 3;
      if (d.points.length >= enough && (near(d.points[d.points.length - 1]) || (kind === "polygon" && near(d.points[0])))) { this.finish(); return; }
      d.points.push(at);
    } else {
      d.points.push(at);
      if (d.points.length === 2) { if (!this.finish()) d.points.pop(); return; }
    }
    this.emitDraft();
    this.render();
  }

  private draftShape(points: readonly LatLng[], cursor: LatLng | null): Shape | null {
    const d = this.draft;
    if (!d) return null;
    const pts = cursor ? [...points, cursor] : [...points];
    switch (d.kind) {
      case "line": return pts.length >= 2 ? { kind: "line", points: pts } : null;
      case "polygon": return pts.length >= 3 ? { kind: "polygon", ring: pts } : null;
      case "rectangle": return pts.length >= 2 ? { kind: "rectangle", a: pts[0], b: pts[1] } : null;
      case "circle": return pts.length >= 2 ? { kind: "circle", center: pts[0], radius: distance(pts[0], pts[1]) } : null;
      default: return null;
    }
  }

  private emitDraft() {
    const d = this.draft;
    const shape = d ? this.draftShape(d.points, this.cursor) : null;
    this.emitter.emit("draft", { mode: this._mode, points: d?.points ?? [], label: shape ? measure(shape).label : null });
  }

  private onKey(e: KeyboardEvent) {
    if ((e.target as Element).closest("input,textarea,select")) return;
    const mod = e.ctrlKey || e.metaKey;
    const k = e.key.toLowerCase();
    if (mod && k === "z") { e.preventDefault(); if (e.shiftKey) this.redo(); else if (this.draft?.points.length) this.popPoint(); else this.undo(); return; }
    if (mod && k === "y") { e.preventDefault(); this.redo(); return; }
    if (mod || e.altKey) return;
    if (e.key === "Escape") {
      if (this.draft) this.cancelDraft(); else if (this._mode !== "select") this.setMode("select"); else if (this.sel.length) this.select(null);
    } else if (e.key === "Enter") { if (this.draft) { e.preventDefault(); this.finish(); } }
    else if (e.key === "Backspace" || e.key === "Delete") {
      if (this.draft?.points.length) { e.preventDefault(); this.popPoint(); }
      else if (this.sel.length) { e.preventDefault(); this.delete(); }
    } else if (!e.shiftKey) {
      const modes: Record<string, DrawMode> = { v: "select", m: "point", l: "line", p: "polygon", r: "rectangle", c: "circle" };
      if (modes[k]) this.setMode(modes[k]);
    }
  }

  private popPoint() {
    if (!this.draft) return;
    this.draft.points.pop();
    if (!this.draft.points.length) this.draft = null;
    this.emitDraft(); this.render();
  }

  private showSnap(at: LatLng | null) {
    if (!at) { this.snapRing.style.display = "none"; return; }
    const p = this.surface.latLngToPoint(at);
    this.snapRing.setAttribute("cx", p.x.toFixed(1)); this.snapRing.setAttribute("cy", p.y.toFixed(1));
    this.snapRing.style.display = "";
  }

  // ---------- editing handles
  /** Handles are shown for a single selected shape only */
  private handleId(): string | null { return this.sel.length === 1 ? this.sel[0] : null; }
  private handleShape(): Shape | null {
    const id = this.handleId(), f = id ? this.map.features.get(id) : undefined;
    return f ? shapeOf(f) : null;
  }

  /** Which parts get edge dots (midpoints): lines and polygons of every kind */
  private static edgeKinds = new Set(["line", "multiline", "polygon", "multipolygon"]);

  private rebuildHandles() {
    this.gHandles.replaceChildren(); this.gSelect.replaceChildren();
    const shape = this.handleShape(), id = this.handleId();
    if (!shape || !id) return;
    const body = svgEl("path", { class: "tuimap-draw-body", "data-role": "body", "fill-rule": "evenodd" });
    if (shape.kind !== "point" && shape.kind !== "multipoint") {
      body.addEventListener("pointerdown", (e) => this.dragBody(e, id));
      this.gSelect.append(svgEl("path", { class: "tuimap-draw-outline-halo", "data-role": "halo", "fill-rule": "evenodd" }), svgEl("path", { class: "tuimap-draw-outline", "data-role": "outline", "fill-rule": "evenodd" }), body);
    } else this.gSelect.append(svgEl("path", { "data-role": "outline", class: "tuimap-draw-outline" }));
    const corner = shape.kind === "rectangle" ? " tuimap-draw-handle--corner" : "";
    for (const part of partsOf(shape)) {
      part.pts.forEach((_, i) => {
        const h = svgEl("circle", { class: `tuimap-draw-handle${corner}`, r: 6, "data-role": "vertex", "data-part": `${part.id[0]}-${part.id[1]}`, "data-index": i });
        h.addEventListener("pointerdown", (e) => this.dragVertex(e, id, part.id, i));
        h.addEventListener("dblclick", (e) => { e.stopPropagation(); this.removeVertex(i, part.id); });
        h.addEventListener("contextmenu", (e) => { e.preventDefault(); this.removeVertex(i, part.id); });
        this.gHandles.append(h);
      });
    }
    if (Drawing.edgeKinds.has(shape.kind)) {
      for (const part of partsOf(shape)) {
        const edges = part.closed ? part.pts.length : part.pts.length - 1;
        for (let i = 0; i < edges; i++) {
          const m = svgEl("circle", { class: "tuimap-draw-mid", r: 4.5, "data-role": "mid", "data-part": `${part.id[0]}-${part.id[1]}`, "data-index": i });
          m.addEventListener("pointerdown", (e) => this.dragMid(e, id, part.id, i));
          this.gHandles.append(m);
        }
      }
    }
    if (shape.kind === "circle") {
      const r = svgEl("circle", { class: "tuimap-draw-handle tuimap-draw-handle--radius", r: 6, "data-role": "radius" });
      r.addEventListener("pointerdown", (e) => this.dragRadius(e, id));
      this.gHandles.append(r);
    }
    // Put the new handles where they belong right away; otherwise they sit at the corner until the next redraw
    this.placeHandles();
  }

  /** SVG path data for a shape in screen pixels */
  private pathOf(shape: Shape): string {
    const pt = (ll: LatLng, i: number) => { const p = this.surface.latLngToPoint(ll); return `${i ? "L" : "M"}${p.x.toFixed(1)} ${p.y.toFixed(1)}`; };
    if (shape.kind === "point" || shape.kind === "multipoint") return "";
    if (shape.kind === "circle") return circleRing(shape.center, shape.radius, 72).map(pt).join("") + "Z";
    return partsOf(shape).map((p) => p.pts.map(pt).join("") + (p.closed ? "Z" : "")).join("");
  }

  /** Re-point every handle at the shape's current position (cheap; runs on every view change and drag step) */
  private placeHandles() {
    // Outlines of the other selected shapes
    this.gSecondary.replaceChildren();
    if (this.sel.length > 1) {
      for (const sid of this.sel) {
        const f = this.map.features.get(sid), s = f && shapeOf(f);
        if (s) this.gSecondary.append(svgEl("path", { class: `tuimap-draw-outline tuimap-draw-outline--multi${sid === this.selectedId ? " tuimap-draw-outline--primary" : ""}`, d: this.pathOf(s), "fill-rule": "evenodd" }));
      }
    }
    const shape = this.handleShape();
    if (!shape) return;
    const flat = partsOf(shape).flatMap((p) => p.pts.map((pt) => this.surface.latLngToPoint(pt)));
    const d = this.pathOf(shape);
    for (const role of ["halo", "outline", "body"]) this.gSelect.querySelector(`[data-role="${role}"]`)?.setAttribute("d", d);
    const { warnings } = checkShape(shape);
    this.gSelect.classList.toggle("tuimap-draw-invalid", this.invalidNow);
    this.gSelect.classList.toggle("tuimap-draw-warning", !this.invalidNow && warnings.length > 0);
    this.gHandles.querySelectorAll<SVGCircleElement>('[data-role="vertex"]').forEach((el, i) => { const p = flat[i]; if (p) { el.setAttribute("cx", p.x.toFixed(1)); el.setAttribute("cy", p.y.toFixed(1)); } });
    // Edge dots sit halfway along each edge of each part
    const mids: ScreenPoint[] = [];
    for (const part of partsOf(shape)) {
      if (!Drawing.edgeKinds.has(shape.kind)) break;
      const sp = part.pts.map((pt) => this.surface.latLngToPoint(pt));
      const edges = part.closed ? sp.length : sp.length - 1;
      for (let i = 0; i < edges; i++) { const a = sp[i], b = sp[(i + 1) % sp.length]; mids.push({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }); }
    }
    this.gHandles.querySelectorAll<SVGCircleElement>('[data-role="mid"]').forEach((el, i) => { const p = mids[i]; if (p) { el.setAttribute("cx", p.x.toFixed(1)); el.setAttribute("cy", p.y.toFixed(1)); } });
    const rad = this.gHandles.querySelector('[data-role="radius"]');
    if (rad && shape.kind === "circle") {
      const edge = this.surface.latLngToPoint(circleRing(shape.center, shape.radius, 4)[1]);
      rad.setAttribute("cx", edge.x.toFixed(1)); rad.setAttribute("cy", edge.y.toFixed(1));
    }
  }

  /** Run a pointer drag that is not seen by the map. `step` gets the pointer's map position on every move. */
  private drag(start: PointerEvent, step: (e: PointerEvent) => void, end: (moved: boolean) => void) {
    if (start.button !== 0) return; // right and middle clicks are not drags
    start.stopPropagation(); start.preventDefault();
    // preventDefault stops the browser from moving focus, so do it here: Delete, Esc and Ctrl+Z listen on the map
    this.surface.container.focus({ preventScroll: true });
    this.dragging = true;
    let moved = false;
    const move = (e: PointerEvent) => { if (e.pointerId !== start.pointerId) return; moved = true; step(e); };
    const up = (e: PointerEvent) => {
      if (e.pointerId !== start.pointerId) return;
      cleanup();
      this.dragging = false;
      this.showSnap(null);
      end(moved);
      this.render();
    };
    const cleanup = () => { document.removeEventListener("pointermove", move); document.removeEventListener("pointerup", up); document.removeEventListener("pointercancel", up); this.dragCleanup = null; };
    document.addEventListener("pointermove", move); document.addEventListener("pointerup", up); document.addEventListener("pointercancel", up);
    this.dragCleanup = cleanup;
  }

  /**
   * Shared by every handle: live-update the feature while dragging, then commit one undo step, or put it back
   * if the result is not valid. `from` is the state to undo to when it differs from the state at pointer-down
   * (adding a vertex from a midpoint changes the shape before the drag starts).
   */
  private editDrag(id: string, start: PointerEvent, compute: (e: PointerEvent, base: Shape) => { shape: Shape; snapped?: LatLng | null }, from?: Snapshot, onClick?: () => void) {
    const f0 = this.map.features.get(id), base = f0 && shapeOf(f0);
    if (!f0 || !base) return;
    const before = from ?? this.snapshot(f0);
    this.drag(start, (e) => {
      const { shape, snapped } = compute(e, base);
      this.showSnap(snapped ?? null);
      this.invalidNow = this.problemWith(shape) !== null;
      const cur = this.map.features.get(id)!;
      this.map.features.update(id, { geometry: toGeometry(shape), properties: { ...cur.properties, ...shapeProperty(shape) } });
      this.placeHandles();
    }, (moved) => {
      const current = this.map.features.get(id);
      if (!current) return;
      const after = this.snapshot(current);
      const finalShape = shapeOf(current);
      const problem = finalShape ? this.problemWith(finalShape) : "This shape can no longer be edited.";
      this.invalidNow = false;
      if (!moved && !from) { onClick?.(); return; }
      if (problem) {
        this.map.features.update(id, { geometry: clone(before.geometry), properties: clone(before.properties) });
        this.emitter.emit("invalid", { message: problem });
      } else if (JSON.stringify(after) !== JSON.stringify(before)) {
        this.emitter.emit("geometry:change", { before: { ...f0, ...before }, after: current });
        this.push({ undo: () => this.doUpdate(id, before), redo: () => this.doUpdate(id, after) });
        if (finalShape) this.warn(id, finalShape);
      }
      this.rebuildHandles();
    });
  }

  private dragVertex(e: PointerEvent, id: string, part: PartId, index: number) {
    const at0 = { clientX: e.clientX, clientY: e.clientY };
    this.editDrag(id, e, (ev, base) => {
      const { at, snapped } = this.pointAt(ev, id);
      let shape: Shape | null;
      if (base.kind === "rectangle") { const corners = rectangleRing(base.a, base.b); shape = { kind: "rectangle", a: at, b: corners[(index + 2) % 4] }; }
      else if (base.kind === "circle") shape = { kind: "circle", center: at, radius: base.radius };
      else shape = movePoint(base, part, index, at);
      return { shape: shape ?? base, snapped: snapped ? at : null };
    }, undefined, () => { const k = this.handleShape()?.kind; if (k === "point" || k === "multipoint") this.clickThrough(id, at0); });
  }

  private dragMid(e: PointerEvent, id: string, part: PartId, edge: number) {
    if (e.button !== 0) return; // only the primary button adds a vertex
    const f = this.map.features.get(id), base = f && shapeOf(f);
    if (!f || !base) return;
    const p = partsOf(base).find((x) => sameId(x.id, part));
    if (!p) return;
    const a = this.surface.latLngToPoint(p.pts[edge]), b = this.surface.latLngToPoint(p.pts[(edge + 1) % p.pts.length]);
    const mid = this.surface.pointToLatLng({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
    const grown = insertPoint(base, part, edge, mid);
    if (!grown) return;
    const before = this.snapshot(f);
    // Insert the vertex first, then drag it like any other. Undo goes back to before the insertion.
    this.map.features.update(id, { geometry: toGeometry(grown), properties: { ...f.properties } });
    // The pressed dot becomes the new vertex's handle. It must stay in the document for the whole drag:
    // a touch drag ends if the element it started on is removed, and the browser only reports click/dblclick on live elements.
    const pressed = e.target as SVGElement;
    this.rebuildHandles();
    const fresh = this.gHandles.querySelector(`[data-role="vertex"][data-part="${part[0]}-${part[1]}"][data-index="${edge + 1}"]`);
    if (fresh) {
      pressed.setAttribute("class", "tuimap-draw-handle"); pressed.setAttribute("data-role", "vertex"); pressed.setAttribute("data-part", `${part[0]}-${part[1]}`); pressed.setAttribute("data-index", String(edge + 1)); pressed.setAttribute("r", "6");
      fresh.replaceWith(pressed);
    }
    this.editDrag(id, e, (ev, current) => {
      const { at, snapped } = this.pointAt(ev, id);
      return { shape: movePoint(current, part, edge + 1, at) ?? current, snapped: snapped ? at : null };
    }, before);
  }

  private dragRadius(e: PointerEvent, id: string) {
    this.editDrag(id, e, (ev, base) => {
      if (base.kind !== "circle") return { shape: base };
      const at = this.pointAt({ clientX: ev.clientX, clientY: ev.clientY, altKey: true }).at;
      return { shape: { kind: "circle", center: base.center, radius: Math.max(1, distance(base.center, at)) } };
    });
  }

  /** The edit overlay sits above the shape, so a press that never moved is passed on as a click on the shape (popups, selection) */
  private clickThrough(id: string, at: { clientX: number; clientY: number }) {
    const target = [...this.surface.container.querySelectorAll<HTMLElement>(".tuimap-feature, .tuimap-marker")].find((el) => el.dataset["id"] === id);
    target?.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, clientX: at.clientX, clientY: at.clientY, shiftKey: this.additive }));
  }

  private dragBody(e: PointerEvent, id: string) {
    const origin = this.local(e), at = { clientX: e.clientX, clientY: e.clientY };
    this.editDrag(id, e, (ev, base) => {
      const p = this.local(ev), dx = p.x - origin.x, dy = p.y - origin.y;
      return { shape: mapShape(base, (ll) => { const s = this.surface.latLngToPoint(ll); return this.surface.pointToLatLng({ x: s.x + dx, y: s.y + dy }); }) };
    }, undefined, () => this.clickThrough(id, at));
  }

  // ---------- drawing the overlay
  private render(hover?: PointerEvent) {
    if (this.disposed) return;
    this.placeHandles();
    this.gDraft.replaceChildren();
    const d = this.draft;
    const c = this.surface.container;
    c.style.cursor = this._mode !== "select" ? "crosshair" : "";
    if (!d) { this.tip.hidden = true; return; }
    const shape = this.draftShape(d.points, this.cursor);
    const pt = (ll: LatLng) => this.surface.latLngToPoint(ll);
    if (shape) {
      const ring = shape.kind === "circle" ? circleRing(shape.center, shape.radius, 72) : shape.kind === "rectangle" ? rectangleRing(shape.a, shape.b) : shape.kind === "polygon" ? shape.ring : shape.kind === "line" ? shape.points : [];
      const closed = shape.kind !== "line";
      const path = svgEl("path", { class: `tuimap-draw-draft${closed ? " tuimap-draw-draft--fill" : ""}`, d: ring.map((ll, i) => { const p = pt(ll); return `${i ? "L" : "M"}${p.x.toFixed(1)} ${p.y.toFixed(1)}`; }).join("") + (closed ? "Z" : "") });
      this.gDraft.append(path);
    }
    d.points.forEach((ll, i) => {
      const p = pt(ll);
      const first = i === 0 && d.kind === "polygon" && d.points.length >= 3;
      this.gDraft.append(svgEl("circle", { cx: p.x.toFixed(1), cy: p.y.toFixed(1), r: first ? 8 : 5, class: `tuimap-draw-vertex${first ? " tuimap-draw-vertex--first" : ""}` }));
    });
    const label = shape ? measure(shape).label : null;
    if (label && hover) {
      const p = this.local(hover);
      this.tip.textContent = label;
      this.tip.style.transform = `translate(${(p.x + 16).toFixed(0)}px,${(p.y + 18).toFixed(0)}px)`;
      this.tip.hidden = false;
    } else if (!label) this.tip.hidden = true;
  }
}

export function createDrawing(map: MapController, options?: DrawingOptions): Drawing { return new Drawing(map, options); }
