// The "Tools" tab: every Google-Maps-style feature of the library, each one switched on by a control here
// but implemented in the library itself (nothing below is demo-only logic except the sample data).
import type { Feature, FeatureCollection } from "geojson";
import { bindUrlState, type LatLng, type MapController, type TantuMap } from "@tantuui/maps";
import {
  addControl, coordinateMenuItems, createBasemapControl, createContextMenu, createFullscreenControl, createLocateControl, createSearchControl,
} from "@tantuui/maps/controls";
import { addGeoJson, createHeatmapLayer, createImageOverlay, loadGeoJson, type GeoJsonLayer, type HeatmapLayer, type ImageOverlay } from "@tantuui/maps/layers";
import { NominatimGeocoder, OsrmRouter, formatDuration, showRoute, type Geocoder, type RouteResult, type ShownRoute, type TravelMode } from "@tantuui/maps/services";
import { destination, formatDistance } from "@tantuui/maps/geo";
import { btn, card, h, icon, note, row, seg, stat, sw, toast } from "./ui";

const DELHI: LatLng = [28.6139, 77.209];

/** A tiny offline geocoder for tests and demos without network: ?geocoder=mock */
const mockGeocoder: Geocoder = {
  async search(q) {
    const t = q.toLowerCase();
    const all = [
      { label: "India Gate, Rajpath, New Delhi, India", position: [28.6129, 77.2295] as LatLng, bounds: [28.6105, 77.2268, 28.6153, 77.2322] as [number, number, number, number] },
      { label: "Red Fort, Chandni Chowk, New Delhi, India", position: [28.6562, 77.241] as LatLng },
      { label: "Gateway of India, Mumbai, India", position: [18.922, 72.8347] as LatLng },
    ];
    return all.filter((r) => r.label.toLowerCase().includes(t.split(" ")[0]!));
  },
  async reverse(p) { return { label: `Near ${p[0].toFixed(3)}, ${p[1].toFixed(3)}`, position: p }; },
};

const svgData = (svg: string) => `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
const FLAG = svgData('<svg xmlns="http://www.w3.org/2000/svg" width="48" height="48" viewBox="0 0 48 48"><path d="M10 4v40" stroke="#334155" stroke-width="4" stroke-linecap="round"/><path d="M12 6h26l-6 9 6 9H12z" fill="#f97316"/><circle cx="10" cy="44" r="4" fill="#334155"/></svg>');
const PLAN = svgData('<svg xmlns="http://www.w3.org/2000/svg" width="480" height="320" viewBox="0 0 480 320"><rect width="480" height="320" fill="#fef3c7" stroke="#b45309" stroke-width="6"/><g fill="none" stroke="#b45309" stroke-width="3"><path d="M0 110h200v100H0M200 110h280M200 210h280M300 110v100M200 0v110M200 210v110"/></g><g font-family="system-ui" font-size="18" fill="#78350f"><text x="60" y="165">Lobby</text><text x="235" y="165">Hall A</text><text x="345" y="165">Hall B</text><text x="215" y="60">Offices</text><text x="215" y="275">Cafe</text></g></svg>');

const gauss = () => Math.sqrt(-2 * Math.log(1 - Math.random())) * Math.cos(2 * Math.PI * Math.random());

const SAMPLE: FeatureCollection = {
  type: "FeatureCollection",
  features: [
    { type: "Feature", properties: { name: "Connaught Place", tooltip: "Connaught Place (Point)", kind: "hub" }, geometry: { type: "Point", coordinates: [77.2167, 28.6315] } },
    { type: "Feature", properties: { name: "Metro stops", tooltip: "Metro stops (MultiPoint)" }, geometry: { type: "MultiPoint", coordinates: [[77.2090, 28.6139], [77.2200, 28.6200], [77.2300, 28.6260]] } },
    { type: "Feature", properties: { name: "Ring road", tooltip: "Ring road (LineString)" }, geometry: { type: "LineString", coordinates: [[77.15, 28.58], [77.18, 28.6], [77.21, 28.59], [77.25, 28.61]] } },
    { type: "Feature", properties: { name: "Two canals", tooltip: "Two canals (MultiLineString)" }, geometry: { type: "MultiLineString", coordinates: [[[77.12, 28.66], [77.16, 28.69], [77.2, 28.7]], [[77.24, 28.66], [77.27, 28.68], [77.3, 28.67]]] } },
    { type: "Feature", properties: { name: "Lodhi Garden (with pond)", tooltip: "Polygon with a hole" }, geometry: { type: "Polygon", coordinates: [[[77.215, 28.589], [77.228, 28.589], [77.228, 28.597], [77.215, 28.597], [77.215, 28.589]], [[77.219, 28.592], [77.224, 28.592], [77.224, 28.5945], [77.219, 28.5945], [77.219, 28.592]]] } },
    { type: "Feature", properties: { name: "North and south zones", tooltip: "Zones (MultiPolygon)" }, geometry: { type: "MultiPolygon", coordinates: [[[[77.17, 28.66], [77.2, 28.66], [77.2, 28.685], [77.17, 28.685], [77.17, 28.66]]], [[[77.17, 28.54], [77.21, 28.54], [77.19, 28.57], [77.17, 28.54]], [[77.18, 28.545], [77.19, 28.545], [77.185, 28.553], [77.18, 28.545]]]] } },
    { type: "Feature", properties: { name: "Mixed", tooltip: "GeometryCollection" }, geometry: { type: "GeometryCollection", geometries: [{ type: "Point", coordinates: [77.26, 28.56] }, { type: "LineString", coordinates: [[77.26, 28.56], [77.29, 28.58]] }] } },
  ],
};

export interface ToolsContext { map: TantuMap; root: HTMLElement; mapEl: HTMLElement }

export function mountTools({ map, root, mapEl }: ToolsContext) {
  const params = new URLSearchParams(location.search);
  const geocoder: Geocoder = params.get("geocoder") === "mock" ? mockGeocoder : new NominatimGeocoder({ minIntervalMs: 1100 });
  const router = new OsrmRouter();

  // ================= always-on search box (a map control, so it is the library's, not the demo's)
  const search = createSearchControl(map, { geocoder, position: "top-right", placeholder: "Search places (press Enter)" });
  search.on("select", ({ result }) => toast(`Found: ${result.label.split(",")[0]}`, "ok"));
  search.on("error", ({ message }) => toast(`Search failed: ${message}`, "bad"));

  // ================= directions
  let start: LatLng | null = null, end: LatLng | null = null, picking: "start" | "end" | null = null, mode: TravelMode = "driving";
  let shown: ShownRoute | null = null, current: RouteResult | null = null, abort: AbortController | null = null;
  const summary = h("div", { class: "route-summary", hidden: true });
  const steps = h("ol", { class: "steps", hidden: true });
  const startBtn = btn("Set start", () => pick("start"), { cls: "sm", icon: "pin" });
  const endBtn = btn("Set destination", () => pick("end"), { cls: "sm", icon: "pin" });
  const pointText = h("p", { class: "note" });
  const pick = (which: "start" | "end") => { picking = which; mapEl.style.cursor = "crosshair"; toast(`Click the map to set the ${which === "start" ? "start" : "destination"}`); };
  const label = (p: LatLng | null) => (p ? `${p[0].toFixed(4)}, ${p[1].toFixed(4)}` : "not set");
  const markerFor = (id: "dir-start" | "dir-end", p: LatLng, name: string, color: string) => {
    const geometry = { type: "Point" as const, coordinates: [p[1], p[0]] };
    if (map.features.get(id)) map.features.update(id, { geometry });
    else map.features.add({ id, geometry, properties: { label: name, icon: { color }, draggable: true, tooltip: `${name === "A" ? "Start" : "Destination"} (drag to change)`, zIndex: 5 } });
  };
  const refreshPoints = () => {
    pointText.textContent = `Start: ${label(start)}  \u2022  Destination: ${label(end)}`;
    if (start) markerFor("dir-start", start, "A", "#16a34a");
    if (end) markerFor("dir-end", end, "B", "#dc2626");
  };
  async function compute() {
    if (!start || !end) return;
    abort?.abort(); abort = new AbortController();
    summary.hidden = false; summary.textContent = "Finding a route\u2026"; steps.hidden = true;
    try {
      const [r] = await router.route([start, end], { mode, signal: abort.signal });
      if (!r) throw new Error("no route");
      current = r; shown?.remove();
      // The A/B markers are the draggable ones; the route only draws the line
      shown = showRoute(map, r, { id: "dir-route", markers: false });
      shown.fit();
      summary.replaceChildren(h("b", { textContent: formatDistance(r.distance) }), ` \u00b7 ${formatDuration(r.duration)}${r.summary ? ` \u00b7 via ${r.summary}` : ""}`);
      steps.replaceChildren(...r.steps.map((s) => h("li", { onclick: () => map.view.setView(s.location, 17, { animate: true }) }, h("span", { textContent: s.instruction }), h("small", { textContent: formatDistance(s.distance) }))));
      steps.hidden = false;
    } catch (e) {
      if ((e as Error).name === "AbortError") return;
      summary.textContent = (e as Error).message; steps.hidden = true; shown?.remove(); shown = null;
      toast((e as Error).message, "bad");
    }
  }
  const setPoint = (which: "start" | "end", p: LatLng) => { if (which === "start") start = p; else end = p; refreshPoints(); void compute(); };
  map.events.on("map:click", (e) => { if (picking) { const w = picking; picking = null; mapEl.style.cursor = ""; setPoint(w, e.latlng); } });
  map.events.on("feature:dragend", (e) => { if (e.id === "dir-start") setPoint("start", e.latlng); if (e.id === "dir-end") setPoint("end", e.latlng); });
  const clearDirections = () => { abort?.abort(); shown?.remove(); shown = null; current = null; for (const id of ["dir-start", "dir-end"]) if (map.features.get(id)) map.features.remove(id); start = end = null; picking = null; summary.hidden = true; steps.hidden = true; refreshPoints(); };
  const modeSeg = seg([["driving", "Drive"], ["walking", "Walk"], ["cycling", "Cycle"]], mode, (v) => { mode = v as TravelMode; void compute(); });
  refreshPoints();

  // ================= map options
  const features = { fullscreen: null as null | { destroy(): void }, locate: null as null | { destroy(): void }, basemap: null as null | { destroy(): void }, menu: null as null | { destroy(): void }, url: null as null | (() => void) };
  const toggle = (label: string, on: () => void, off: () => void, initial = false) => {
    const input = h("input", { type: "checkbox", checked: initial });
    input.onchange = () => (input.checked ? on() : off());
    if (initial) on();
    return sw(label, input);
  };
  const toggles = [
    toggle("Fullscreen button", () => { features.fullscreen = createFullscreenControl(map, { position: "top-right", target: document.body }); }, () => { features.fullscreen?.destroy(); features.fullscreen = null; }, true),
    toggle("Show my location button", () => { features.locate = createLocateControl(map, { position: "top-right" }); }, () => { features.locate?.destroy(); features.locate = null; }, true),
    toggle("Base map switcher", () => {
      features.basemap = createBasemapControl(map, { position: "top-right", options: [
        { id: "map", label: "Map", tiles: "osm" }, { id: "terrain", label: "Terrain", tiles: "topo" }, { id: "satellite", label: "Satellite", tiles: "satellite" }, { id: "night", label: "Night", tiles: "osm", theme: "dark" },
      ] });
    }, () => { features.basemap?.destroy(); features.basemap = null; if (!map.layers.list().length) map.layers.addTiles("osm"); }, true),
    toggle("Right-click menu", () => {
      features.menu = createContextMenu(map, { items: (ctx) => ctx.featureId ? [
        { label: "Zoom to this", onSelect: () => map.view.setView(ctx.latlng, 17, { animate: true }) },
        { label: "Copy its id", hint: ctx.featureId, onSelect: () => void navigator.clipboard?.writeText(ctx.featureId!).catch(() => undefined) },
      ] : [
        { label: "Directions from here", onSelect: () => setPoint("start", ctx.latlng) },
        { label: "Directions to here", onSelect: () => setPoint("end", ctx.latlng) },
        { separator: true, label: "" },
        { label: "What\u2019s here?", onSelect: async () => { try { const r = await geocoder.reverse?.(ctx.latlng); toast(r ? r.label : "Nothing known here", r ? "ok" : "bad"); } catch { toast("Could not look that up", "bad"); } } },
        ...coordinateMenuItems(map)(ctx),
      ] });
    }, () => { features.menu?.destroy(); features.menu = null; }, true),
    toggle("Keep the view in the address (#map=\u2026)", () => { features.url = bindUrlState(map); }, () => { features.url?.(); features.url = null; }),
    toggle("Limit the map to the Delhi region", () => map.view.setMaxBounds([27.9, 76.6, 29.3, 78.0]), () => map.view.setMaxBounds(null)),
  ];
  const coop = params.get("gestures") === "cooperative";
  const coopBtn = btn(coop ? "Cooperative scrolling is on. Reload without it" : "Try cooperative scrolling (reloads)", () => {
    const u = new URL(location.href); if (coop) u.searchParams.delete("gestures"); else u.searchParams.set("gestures", "cooperative");
    u.hash = "tools"; location.href = u.toString();
  }, { cls: "sm" });

  // ================= markers
  const galleryIds: string[] = [];
  const addGallery = () => {
    clearGallery();
    const c = map.view.getCenter(), at = (bearing: number, m: number): LatLng => destination(c, bearing, m);
    const add = (id: string, p: LatLng, properties: Record<string, unknown>) => { map.features.add({ id, geometry: { type: "Point", coordinates: [p[1], p[0]] }, properties }); galleryIds.push(id); };
    add("gal-home", at(0, 600), { icon: { emoji: "\u{1F3E0}", size: 36, color: "#0ea5e9" }, tooltip: "Emoji badge" });
    add("gal-clinic", at(60, 600), { icon: { emoji: "\u{1F691}", size: 36, color: "#ef4444" }, tooltip: "Another badge" });
    add("gal-flag", at(120, 600), { icon: { url: FLAG, size: 40, anchor: [0.2, 1] }, tooltip: "Your own image as the icon" });
    for (const [i, [t, col]] of ([["A", "#4f46e5"], ["B", "#16a34a"], ["C", "#f59e0b"]] as [string, string][]).entries()) add(`gal-${t}`, at(180 + i * 40, 600), { label: t, icon: { color: col }, tooltip: `Labeled pin ${t}` });
    add("gal-bounce", at(300, 600), { animation: "bounce", tooltip: "Bounces until removed" });
    add("gal-drag", at(340, 600), { draggable: true, label: "\u2195", tooltip: "Drag me" });
    map.features.setPopup("gal-drag", "Drag me, then look at the toast");
    toast("Hover a marker for its tooltip. The pin with \u2195 can be dragged.");
  };
  const clearGallery = () => { for (const id of galleryIds) if (map.features.get(id)) map.features.remove(id); galleryIds.length = 0; };
  map.events.on("feature:dragend", (e) => { if (e.id === "gal-drag") toast(`Dropped at ${e.latlng[0].toFixed(5)}, ${e.latlng[1].toFixed(5)}`, "ok"); });

  // ================= layers
  let heat: HeatmapLayer | null = null, overlay: ImageOverlay | null = null, geo: GeoJsonLayer | null = null, great: string[] = [];
  const heatRadius = h("input", { type: "range", min: "8", max: "60", value: "25", "aria-label": "Heat radius" });
  heatRadius.oninput = () => heat?.setOptions({ radius: Number(heatRadius.value) });
  const planOpacity = h("input", { type: "range", min: "0", max: "1", step: "0.05", value: "0.8", "aria-label": "Overlay opacity" });
  planOpacity.oninput = () => overlay?.setOpacity(Number(planOpacity.value));
  const urlInput = h("input", { class: "tui-input", type: "text", placeholder: "https://\u2026/data.geojson", "aria-label": "GeoJSON URL" });
  const layers = [
    toggle("Heatmap (6,000 weighted points)", () => {
      heat = createHeatmapLayer(map, { radius: Number(heatRadius.value), blur: 15 });
      heat.setData(Array.from({ length: 6000 }, () => ({ position: [DELHI[0] + gauss() * 0.04, DELHI[1] + gauss() * 0.04] as LatLng, weight: 0.3 + Math.random() })));
      map.view.setView(DELHI, 12, { animate: true });
    }, () => { heat?.destroy(); heat = null; }),
    toggle("Image overlay (floor plan on the map)", () => {
      overlay = createImageOverlay(map, { url: PLAN, bounds: [28.6085, 77.2025, 28.6165, 77.2155], opacity: Number(planOpacity.value) });
      map.view.setView([28.6125, 77.209], 16, { animate: true });
    }, () => { overlay?.destroy(); overlay = null; }),
    toggle("GeoJSON layer (every geometry type)", () => {
      geo = addGeoJson(map, SAMPLE, {
        style: (f: Feature) => ({ className: `gj-${String(f.geometry.type).toLowerCase()}`, ...(f.geometry.type === "Polygon" ? { style: { stroke: "#16a34a", fill: "#16a34a" } } : f.geometry.type === "MultiPolygon" ? { style: { stroke: "#9333ea", fill: "#9333ea" } } : {}) }),
        popup: (f) => String(f.properties?.["name"] ?? ""),
      });
      geo.fit();
    }, () => { geo?.remove(); geo = null; }),
    toggle("Geodesic line, Delhi to London", () => {
      const a: LatLng = [28.6139, 77.209], b: LatLng = [51.5072, -0.1276];
      const line = (id: string, geodesic: boolean, color: string) => { map.features.add({ id, geometry: { type: "LineString", coordinates: [[a[1], a[0]], [b[1], b[0]]] }, properties: { geodesic, tooltip: geodesic ? "Geodesic (great circle)" : "Straight on the flat map", style: { stroke: color, strokeWidth: 3, strokeDasharray: geodesic ? "" : "6 6" } } }); great.push(id); };
      line("great-flat", false, "#94a3b8"); line("great-geo", true, "#dc2626");
      map.view.fitBounds([20, -10, 56, 80], { animate: true, padding: 80 });
    }, () => { for (const id of great) if (map.features.get(id)) map.features.remove(id); great = []; }),
  ];
  const loadUrl = async () => {
    const url = urlInput.value.trim();
    if (!url) return toast("Paste a GeoJSON URL first", "bad");
    try { geo?.remove(); geo = await loadGeoJson(map, url, { popup: (f) => String(f.properties?.["name"] ?? "") }); geo.fit(); toast(`Added ${geo.ids.length} features${geo.skipped.length ? `, skipped ${geo.skipped.length}` : ""}`, "ok"); }
    catch (e) { toast((e as Error).message, "bad"); }
  };

  root.append(
    card(null, note("Every item here is a feature of the library (a control, a layer or a service). The panel only switches it on.")),
    card("Search and directions",
      note("The search box is on the map (top right): type a place and press Enter. Directions use OSRM; drag the A and B pins to change the route, or right-click the map."),
      row(startBtn, endBtn, btn("Swap", () => { [start, end] = [end, start]; refreshPoints(); void compute(); }, { cls: "sm", icon: "swap" }), btn("Clear", clearDirections, { cls: "sm danger" })),
      pointText, modeSeg, summary, steps,
    ),
    card("Map controls", ...toggles, row(coopBtn)),
    card("Markers", note("Custom icons, labels, tooltips, bounce animation and a draggable marker."), row(btn("Add marker gallery", addGallery, { cls: "sm primary" }), btn("Remove", clearGallery, { cls: "sm" }))),
    card("Layers", ...layers, row(h("span", { class: "note", textContent: "Heat radius" }), heatRadius), row(h("span", { class: "note", textContent: "Overlay opacity" }), planOpacity),
      row(urlInput), row(btn("Load GeoJSON from URL", () => void loadUrl(), { cls: "sm", icon: "map" }))),
    h("div", { class: "stats two" }, stat("search", h("b", { textContent: params.get("geocoder") === "mock" ? "offline" : "OSM" })), stat("routing", h("b", { textContent: "OSRM" }))),
  );
  void icon;

  return {
    search, geocoder, setPoint, clearDirections, get route() { return current; }, get points() { return { start, end }; },
    destroy() { for (const k of Object.values(features)) (typeof k === "function" ? k() : k?.destroy()); heat?.destroy(); overlay?.destroy(); geo?.remove(); search.destroy(); },
  };
}

export type { MapController };
void addControl;
