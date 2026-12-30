// Props playground: every option of the library as a live control, with the code that sets it.
// Groups: Map, Marker, Shape, Points, Heat. The generated code is for vanilla JS, React, Vue and Angular.
import "@tantuui/maps/maps.css";
import "./studio.css";
import { createMap, type LatLng, type LatLngBounds, type TantuMap } from "@tantuui/maps";
import { createHeatmapLayer, createPointLayer, type HeatmapLayer, type PointLayer } from "@tantuui/maps/layers";
import { $, btn, card, h, note, row, seg, sw, toast } from "./ui";

const DELHI: LatLng = [28.6139, 77.209];
const REGION: LatLngBounds = [27.9, 76.6, 29.3, 78.0];
const FLAG = `data:image/svg+xml;charset=utf-8,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="48" height="48" viewBox="0 0 48 48"><path d="M10 4v40" stroke="#334155" stroke-width="4" stroke-linecap="round"/><path d="M12 6h26l-6 9 6 9H12z" fill="#f97316"/></svg>')}`;
const gauss = () => Math.sqrt(-2 * Math.log(1 - Math.random())) * Math.cos(2 * Math.PI * Math.random());

// ---------------------------------------------------------------- state: one object per group, with the library's own defaults
const S = {
  map: { zoom: 12, minZoom: 0, maxZoom: 19, theme: "light", attributionControl: true, scaleControl: true, gestureHandling: "greedy", maxBounds: "none", tiles: "osm" },
  marker: { look: "pin", emoji: "\u{1F3E0}", text: "HQ", color: "#4f46e5", size: 36, label: "", tooltip: "Hover text", draggable: true, opacity: 1, zIndex: 0, animation: "none", className: "", popup: "A popup, opened by a click" },
  shape: { stroke: "#4f46e5", fill: "#4f46e5", strokeWidth: 3, strokeOpacity: 0.9, fillOpacity: 0.25, strokeDasharray: "", className: "", tooltip: "A polygon", popup: "Popups open at the click point", geodesic: false, interactive: true },
  points: { n: 0, renderer: "auto", cluster: true, radius: 60, clusterMaxZoom: 15, color: "#2563eb", size: 6, clusterClick: "zoom" },
  heat: { on: false, radius: 25, blur: 15, maxIntensity: 0, opacity: 0.85, minOpacity: 0.05 },
};
const DEFAULTS = JSON.parse(JSON.stringify(S)) as typeof S;

// ---------------------------------------------------------------- map and the sample things on it
const mapEl = $("#map");
let map!: TantuMap;
let points: PointLayer | null = null, heat: HeatmapLayer | null = null;
const readout = $("#readout");
function mountMap(view?: { center: LatLng; zoom: number }) {
  points?.destroy(); heat?.destroy(); points = heat = null;
  if (map && !map.destroyed) map.destroy();
  mapEl.className = ""; mapEl.removeAttribute("data-theme");
  const m = S.map;
  map = createMap({
    container: mapEl, center: view?.center ?? DELHI, zoom: view?.zoom ?? m.zoom, minZoom: m.minZoom, maxZoom: m.maxZoom, theme: m.theme as "light",
    attributionControl: m.attributionControl, scaleControl: m.scaleControl, gestureHandling: m.gestureHandling as "greedy", ...(m.maxBounds === "delhi" ? { maxBounds: REGION } : {}), tiles: m.tiles,
  });
  map.events.on("map:viewchange", ({ center, zoom }) => { readout.textContent = `${center[0].toFixed(4)}, ${center[1].toFixed(4)}  \u00b7  z${zoom.toFixed(2)}`; });
  map.events.on("feature:dragend", (e) => { if (e.id === "sample-marker") toast(`Dropped at ${e.latlng[0].toFixed(5)}, ${e.latlng[1].toFixed(5)}`, "ok"); });
  drawMarker(); drawShapes(); drawPoints(); drawHeat();
}
const markerProps = (): Record<string, unknown> => {
  const k = S.marker, icon: Record<string, unknown> = {};
  if (k.look === "emoji") { icon["emoji"] = k.emoji; icon["size"] = k.size; }
  if (k.look === "text") { icon["text"] = k.text; icon["size"] = k.size; }
  if (k.look === "image") { icon["url"] = FLAG; icon["size"] = k.size; icon["anchor"] = [0.2, 1]; }
  if (k.color && (k.look !== "image")) icon["color"] = k.color;
  const p: Record<string, unknown> = {};
  if (Object.keys(icon).length) p["icon"] = icon;
  if (k.label && k.look === "pin") p["label"] = k.label;
  if (k.tooltip) p["tooltip"] = k.tooltip;
  if (k.draggable) p["draggable"] = true;
  if (k.opacity !== 1) p["opacity"] = k.opacity;
  if (k.zIndex) p["zIndex"] = k.zIndex;
  if (k.animation !== "none") p["animation"] = k.animation;
  if (k.className) p["className"] = k.className;
  return p;
};
function drawMarker() {
  if (map.features.get("sample-marker")) map.features.remove("sample-marker");
  map.features.add({ id: "sample-marker", geometry: { type: "Point", coordinates: [DELHI[1], DELHI[0]] }, properties: markerProps() });
  map.features.setPopup("sample-marker", S.marker.popup || null);
  refreshCode();
}
const shapeProps = (): Record<string, unknown> => {
  const k = S.shape, style: Record<string, unknown> = { stroke: k.stroke, fill: k.fill, strokeWidth: k.strokeWidth, strokeOpacity: k.strokeOpacity, fillOpacity: k.fillOpacity };
  if (k.strokeDasharray) style["strokeDasharray"] = k.strokeDasharray;
  const p: Record<string, unknown> = { style };
  if (k.className) p["className"] = k.className;
  if (k.tooltip) p["tooltip"] = k.tooltip;
  return p;
};
function drawShapes() {
  for (const id of ["sample-polygon", "sample-line"]) if (map.features.get(id)) map.features.remove(id);
  const k = S.shape, props = shapeProps();
  map.features.add({ id: "sample-polygon", interactive: k.interactive, properties: { ...props, kind: "polygon" }, geometry: { type: "Polygon", coordinates: [[[77.18, 28.60], [77.24, 28.60], [77.25, 28.64], [77.20, 28.66], [77.17, 28.63], [77.18, 28.60]]] } });
  // A line has no inside: leave the fill out of its style
  const { fill: _f, fillOpacity: _o, ...lineStyle } = props["style"] as Record<string, unknown>; void _f; void _o;
  map.features.add({ id: "sample-line", interactive: k.interactive, properties: { ...props, style: lineStyle, kind: "line", geodesic: k.geodesic }, geometry: { type: "LineString", coordinates: [[77.09, 28.70], [77.35, 28.55], [77.6, 28.7]] } });
  if (k.popup) { map.features.setPopup("sample-polygon", k.popup); map.features.setPopup("sample-line", k.popup); }
  refreshCode();
}
function drawPoints() {
  points?.destroy(); points = null;
  const p = S.points; if (!p.n) return;
  points = createPointLayer(map, { renderer: p.renderer as "auto", cluster: p.cluster ? { radius: p.radius, maxZoom: p.clusterMaxZoom } : false, color: p.color, size: p.size, clusterClick: p.clusterClick as "zoom" });
  points.setData(Array.from({ length: p.n }, (_, i) => ({ id: `p${i}`, position: [DELHI[0] + gauss() * 0.08, DELHI[1] + gauss() * 0.08] as LatLng, properties: { name: `Point ${i}` } })));
  refreshCode();
}
function drawHeat() {
  heat?.destroy(); heat = null;
  const k = S.heat; if (!k.on) return;
  heat = createHeatmapLayer(map, { radius: k.radius, blur: k.blur, opacity: k.opacity, minOpacity: k.minOpacity, ...(k.maxIntensity ? { maxIntensity: k.maxIntensity } : {}) });
  heat.setData(Array.from({ length: 4000 }, () => ({ position: [DELHI[0] + gauss() * 0.05, DELHI[1] + gauss() * 0.05] as LatLng, weight: 0.3 + Math.random() })));
  refreshCode();
}

// ---------------------------------------------------------------- controls
type Obj = Record<string, unknown>;
const bind = <T extends Obj>(o: T, key: keyof T & string, after: () => void) => ({ set: (v: unknown) => { (o as Obj)[key] = v; after(); } });
function field(kind: "bool" | "num" | "range" | "text" | "color" | "select", label: string, o: Obj, key: string, after: () => void, extra: { min?: number; max?: number; step?: number; options?: [string, string][]; hint?: string } = {}) {
  const b = bind(o, key, after), cur = o[key];
  let el: HTMLElement;
  if (kind === "bool") { const i = h("input", { type: "checkbox", checked: Boolean(cur) }); i.onchange = () => b.set(i.checked); return row(sw(label, i)); }
  if (kind === "select") { const s = h("select", { class: "tui-select", "aria-label": label }, ...extra.options!.map(([v, t]) => h("option", { value: v, textContent: t }))); s.value = String(cur); s.onchange = () => b.set(typeof cur === "number" ? Number(s.value) : s.value); el = s; }
  else if (kind === "text") { const i = h("input", { class: "tui-input", type: "text", value: String(cur), "aria-label": label, placeholder: extra.hint ?? "" }); i.oninput = () => b.set(i.value); el = i; }
  else if (kind === "color") { const i = h("input", { type: "color", value: String(cur), "aria-label": label }); i.oninput = () => b.set(i.value); el = i; }
  else {
    const out = h("span", { class: "note val", textContent: String(cur) });
    const i = h("input", { type: kind === "range" ? "range" : "number", min: String(extra.min ?? 0), max: String(extra.max ?? 100), step: String(extra.step ?? 1), value: String(cur), "aria-label": label, ...(kind === "num" ? { class: "tui-input" } : {}) });
    i.oninput = () => { out.textContent = i.value; b.set(Number(i.value)); };
    el = kind === "range" ? h("span", { class: "rng" }, i, out) : i;
  }
  return h("label", { class: "field" }, h("span", { class: "note", textContent: label }), el);
}
const sel = (...o: string[]): [string, string][] => o.map((v) => [v, v]);

// ---------------------------------------------------------------- code view
let codeTab: "vanilla" | "react" | "vue" | "angular" = "vanilla";
const codeBox = h("pre", { class: "code" });
function changed(group: Record<string, unknown>, defaults: Record<string, unknown>) {
  return Object.keys(group).filter((k) => JSON.stringify(group[k]) !== JSON.stringify(defaults[k]));
}
function mapCode(): string {
  const m = S.map, d = DEFAULTS.map;
  const props: [string, unknown][] = [["center", DELHI], ["zoom", m.zoom]];
  for (const k of ["minZoom", "maxZoom", "theme", "attributionControl", "scaleControl", "gestureHandling"] as const) if (m[k] !== d[k]) props.push([k, m[k]]);
  if (m.maxBounds === "delhi") props.push(["maxBounds", REGION]);
  props.push(["tiles", m.tiles]);
  const lit = (v: unknown) => JSON.stringify(v).replace(/"/g, '"');
  const str = (v: unknown) => (typeof v === "string" ? `"${v}"` : lit(v));
  if (codeTab === "vanilla") return `import { createMap } from "@tantuui/maps";\nimport "@tantuui/maps/maps.css";\n\nconst map = createMap({\n  container: "#map",\n${props.map(([k, v]) => `  ${k}: ${lit(v)},`).join("\n")}\n});`;
  if (codeTab === "react") return `import { TuiMapView } from "@tantuui/maps/react";\nimport "@tantuui/maps/maps.css";\n\n<TuiMapView\n${props.map(([k, v]) => `  ${k}=${typeof v === "string" ? str(v) : `{${lit(v)}}`}`).join("\n")}\n/>`;
  if (codeTab === "vue") return `<TuiMapView\n${props.map(([k, v]) => (typeof v === "string" ? `  ${k}=${str(v)}` : `  :${k}="${lit(v).replace(/"/g, "'")}"`)).join("\n")}\n/>`;
  return `<tui-map\n${props.map(([k, v]) => (typeof v === "string" ? `  ${k}=${str(v)}` : `  [${k}]="${lit(v).replace(/"/g, "'")}"`)).join("\n")}\n/>`;
}
function refreshCode() {
  const mk = markerProps(), sp = shapeProps();
  const parts = [
    mapCode(),
    `\n// Marker\nmap.marker.add(${JSON.stringify({ id: "m1", position: DELHI, ...mk }, null, 2)});`,
    `\n// Polygon / line (any feature): properties\nmap.features.add({ id: "area", geometry, properties: ${JSON.stringify({ ...sp, ...(S.shape.geodesic ? { geodesic: true } : {}) }, null, 2)} });`,
    S.points.n ? `\n// Point layer\ncreatePointLayer(map, ${JSON.stringify({ renderer: S.points.renderer, cluster: S.points.cluster ? { radius: S.points.radius, maxZoom: S.points.clusterMaxZoom } : false, color: S.points.color, size: S.points.size, clusterClick: S.points.clusterClick })});` : "",
    S.heat.on ? `\n// Heatmap\ncreateHeatmapLayer(map, ${JSON.stringify({ radius: S.heat.radius, blur: S.heat.blur, opacity: S.heat.opacity, minOpacity: S.heat.minOpacity, ...(S.heat.maxIntensity ? { maxIntensity: S.heat.maxIntensity } : {}) })});` : "",
  ];
  codeBox.textContent = parts.filter(Boolean).join("\n");
  const n = changed(S.map, DEFAULTS.map).length + changed(S.marker, DEFAULTS.marker).length + changed(S.shape, DEFAULTS.shape).length;
  $("#readout").dataset.changed = String(n);
}

// ---------------------------------------------------------------- panel
const remount = () => { const v = map && !map.destroyed ? { center: map.view.getCenter(), zoom: map.view.getZoom() } : undefined; mountMap(v); };
const groups: Record<string, HTMLElement[]> = {
  map: [
    card("View and limits",
      field("range", "zoom", S.map, "zoom", () => map.view.setZoom(S.map.zoom, { animate: true }), { min: 0, max: 19, step: 1 }),
      field("range", "minZoom", S.map, "minZoom", remount, { min: 0, max: 18 }),
      field("range", "maxZoom", S.map, "maxZoom", remount, { min: 1, max: 19 }),
      field("select", "maxBounds", S.map, "maxBounds", () => map.view.setMaxBounds(S.map.maxBounds === "delhi" ? REGION : null), { options: [["none", "none"], ["delhi", "Delhi region only"]] })),
    card("Look and behavior",
      field("select", "theme", S.map, "theme", remount, { options: sel("light", "dark", "custom") }),
      field("select", "tiles", S.map, "tiles", remount, { options: sel("osm", "topo", "satellite") }),
      field("bool", "attributionControl", S.map, "attributionControl", remount),
      field("bool", "scaleControl", S.map, "scaleControl", remount),
      field("select", "gestureHandling", S.map, "gestureHandling", remount, { options: sel("greedy", "cooperative") }),
      note("minZoom, maxZoom, theme, tiles, attributionControl, scaleControl and gestureHandling are read when the map is created, so changing them rebuilds the map at the same view.")),
  ],
  marker: [
    card("Look",
      field("select", "icon", S.marker, "look", () => { drawMarker(); }, { options: [["pin", "default pin"], ["emoji", "emoji badge"], ["text", "text badge"], ["image", "your own image"]] }),
      field("text", "icon.emoji", S.marker, "emoji", drawMarker), field("text", "icon.text", S.marker, "text", drawMarker),
      field("color", "icon.color", S.marker, "color", drawMarker), field("range", "icon.size", S.marker, "size", drawMarker, { min: 20, max: 72 }),
      field("text", "label (max 3, on the pin)", S.marker, "label", drawMarker),
      field("range", "opacity", S.marker, "opacity", drawMarker, { min: 0, max: 1, step: 0.05 }), field("range", "zIndex", S.marker, "zIndex", drawMarker, { min: 0, max: 20 }),
      field("select", "animation", S.marker, "animation", drawMarker, { options: sel("none", "drop", "bounce") }), field("text", "className", S.marker, "className", drawMarker, { hint: "my-marker" })),
    card("Behavior", field("bool", "draggable", S.marker, "draggable", drawMarker), field("text", "tooltip", S.marker, "tooltip", drawMarker), field("text", "popup", S.marker, "popup", drawMarker),
      btn("Show the marker", () => map.view.setView(DELHI, Math.max(map.view.getZoom(), 12), { animate: true }), { cls: "sm" })),
  ],
  shape: [
    card("style",
      field("color", "stroke", S.shape, "stroke", drawShapes), field("color", "fill", S.shape, "fill", drawShapes),
      field("range", "strokeWidth", S.shape, "strokeWidth", drawShapes, { min: 0, max: 12 }), field("range", "strokeOpacity", S.shape, "strokeOpacity", drawShapes, { min: 0, max: 1, step: 0.05 }),
      field("range", "fillOpacity", S.shape, "fillOpacity", drawShapes, { min: 0, max: 1, step: 0.05 }), field("text", "strokeDasharray", S.shape, "strokeDasharray", drawShapes, { hint: "8 6" })),
    card("Feature properties", field("text", "className", S.shape, "className", drawShapes, { hint: "my-zone" }), field("text", "tooltip", S.shape, "tooltip", drawShapes), field("text", "popup", S.shape, "popup", drawShapes),
      field("bool", "geodesic (the line bends like a great circle)", S.shape, "geodesic", drawShapes), field("bool", "interactive", S.shape, "interactive", drawShapes),
      note("A polygon and a line share these properties. Colors in `style` win over the CSS variables (--tui-shape-stroke and the others); leave `style` out to style from CSS.")),
  ],
  points: [
    card("createPointLayer",
      field("select", "points", S.points, "n", drawPoints, { options: [["0", "none"], ["1000", "1,000"], ["5000", "5,000"], ["50000", "50,000"], ["200000", "200,000"]] }),
      field("select", "renderer", S.points, "renderer", drawPoints, { options: sel("auto", "canvas", "webgl") }),
      field("bool", "cluster", S.points, "cluster", drawPoints),
      field("range", "cluster.radius", S.points, "radius", drawPoints, { min: 20, max: 160 }), field("range", "cluster.maxZoom", S.points, "clusterMaxZoom", drawPoints, { min: 8, max: 19 }),
      field("color", "color", S.points, "color", drawPoints), field("range", "size", S.points, "size", drawPoints, { min: 2, max: 20 }),
      field("select", "clusterClick", S.points, "clusterClick", drawPoints, { options: sel("zoom", "none") })),
  ],
  heat: [
    card("createHeatmapLayer", field("bool", "show the heatmap", S.heat, "on", drawHeat),
      field("range", "radius", S.heat, "radius", () => heat?.setOptions({ radius: S.heat.radius }), { min: 5, max: 80 }), field("range", "blur", S.heat, "blur", () => heat?.setOptions({ blur: S.heat.blur }), { min: 1, max: 60 }),
      field("range", "maxIntensity (0 = automatic)", S.heat, "maxIntensity", () => heat?.setOptions({ maxIntensity: S.heat.maxIntensity || undefined as unknown as number }), { min: 0, max: 5, step: 0.1 }),
      field("range", "opacity", S.heat, "opacity", () => heat?.setOptions({ opacity: S.heat.opacity }), { min: 0, max: 1, step: 0.05 }),
      field("range", "minOpacity", S.heat, "minOpacity", () => heat?.setOptions({ minOpacity: S.heat.minOpacity }), { min: 0, max: 1, step: 0.05 })),
  ],
  code: [
    card("Code for the settings on the other tabs",
      seg([["vanilla", "JS"], ["react", "React"], ["vue", "Vue"], ["angular", "Angular"]], codeTab, (v) => { codeTab = v as typeof codeTab; refreshCode(); }),
      codeBox, btn("Copy", async () => { await navigator.clipboard?.writeText(codeBox.textContent ?? "").then(() => toast("Copied", "ok"), () => toast("Clipboard is blocked here", "bad")); }, { cls: "sm", icon: "copy" })),
  ],
};
const names: [string, string][] = [["map", "Map"], ["marker", "Marker"], ["shape", "Shape"], ["points", "Points"], ["heat", "Heat"], ["code", "Code"]];
const bodyEl = $("#panel-body"), tabsEl = $("#tabs");
tabsEl.style.gridTemplateColumns = `repeat(${names.length}, 1fr)`;
for (const [id, label] of names) {
  const section = h("section", { hidden: id !== "map" }, ...groups[id]!); section.dataset.panel = id; bodyEl.append(section);
  const b = h("button", { type: "button", role: "tab", "aria-selected": String(id === "map"), textContent: label, onclick: () => {
    bodyEl.querySelectorAll<HTMLElement>("section").forEach((s) => { s.hidden = s.dataset.panel !== id; });
    tabsEl.querySelectorAll("button").forEach((x) => x.setAttribute("aria-selected", String(x === b)));
  } }); b.dataset.tab = id; tabsEl.append(b);
}
mountMap();
(window as unknown as { __props: unknown }).__props = { get map() { return map; }, state: S, remount, get points() { return points; }, get heat() { return heat; } };
