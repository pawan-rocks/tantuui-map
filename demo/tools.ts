// The "Tools" dock: every Google-Maps-style feature of the library, each one switched on by a control here but implemented in the library itself.
// It is not a mode: it applies to whatever the map is showing (drawing, fleet, big data, the India chart).
import type { Feature, FeatureCollection } from "geojson";
import { bindUrlState, type LatLng, type MapController, type TantuMap } from "@tantuui/maps";
import {
  coordinateMenuItems, createBasemapControl, createContextMenu, createDirectionsControl, createFullscreenControl, createLocateControl, createSearchControl, directionsMenuItems,
} from "@tantuui/maps/controls";
import { addGeoJson, createHeatmapLayer, createImageOverlay, loadGeoJson, type GeoJsonLayer, type HeatmapLayer, type ImageOverlay } from "@tantuui/maps/layers";
import { NominatimGeocoder, type Geocoder } from "@tantuui/maps/services";
import { gaussianPoints, ringPoints } from "@tantuui/maps/geo";
import { btn, card, h, note, row, stat, sw, toast } from "./ui";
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

export function mountTools({ map, root }: ToolsContext) {
  const params = new URLSearchParams(location.search);
  const geocoder: Geocoder = params.get("geocoder") === "mock" ? mockGeocoder : new NominatimGeocoder({ minIntervalMs: 1100 });
  // ================= always-on search box (a map control, so it is the library's, not the demo's)
  const search = createSearchControl(map, { geocoder, position: "top-right", placeholder: "Search places (press Enter)" });
  search.on("select", ({ result }) => toast(`Found: ${result.label.split(",")[0]}`, "ok"));
  search.on("error", ({ message }) => toast(`Search failed: ${message}`, "bad"));
  // ================= directions: the library's control, shown inside this panel (it could just as well sit on the map)
  const dirHost = h("div", { class: "dir-host" });
  const directions = createDirectionsControl(map, { mount: dirHost });
  directions.on("error", ({ message }) => toast(message, "bad"));
  // ================= map controls: made once, then shown or hidden. Each keeps its slot, so hiding one never moves the others.
  const fullscreen = createFullscreenControl(map, { position: "top-right", target: document.body });
  const locate = createLocateControl(map, { position: "top-right" });
  const basemap = createBasemapControl(map, { position: "top-right", options: [
    { id: "map", label: "Map", tiles: "osm" }, { id: "terrain", label: "Terrain", tiles: "topo" }, { id: "satellite", label: "Satellite", tiles: "satellite" }, { id: "night", label: "Night", tiles: "osm", theme: "dark" },
  ] });
  const features = { menu: null as null | { destroy(): void }, url: null as null | (() => void) };
  const toggle = (label: string, on: () => void, off: () => void, initial = false) => {
    const input = h("input", { type: "checkbox", checked: initial });
    input.onchange = () => (input.checked ? on() : off());
    if (initial) on();
    return sw(label, input);
  };
  const show = (c: { setVisible(v: boolean): void }) => ({ on: () => c.setVisible(true), off: () => c.setVisible(false) });
  const toggles = [
    toggle("Place search box", show(search).on, show(search).off, true),
    toggle("Fullscreen button", show(fullscreen).on, show(fullscreen).off, true),
    toggle("Show my location button", show(locate).on, show(locate).off, true),
    toggle("Base map switcher", show(basemap).on, show(basemap).off, true),
    toggle("Right-click menu", () => {
      features.menu = createContextMenu(map, { items: (ctx) => ctx.featureId ? [
        { label: "Zoom to this", onSelect: () => map.view.fitFeatures(ctx.featureId!, { maxZoom: 17 }) },
        { label: "Copy its id", hint: ctx.featureId, onSelect: () => void navigator.clipboard?.writeText(ctx.featureId!).catch(() => undefined) },
      ] : [
        ...directionsMenuItems(directions)(ctx),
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
    const c = map.view.getCenter(), spots = ringPoints(c, 8, 600, 0);
    const add = (id: string, p: LatLng, properties: Record<string, unknown>) => { map.features.add({ id, geometry: { type: "Point", coordinates: [p[1], p[0]] }, properties }); galleryIds.push(id); };
    add("gal-home", spots[0]!, { icon: { emoji: "\u{1F3E0}", size: 36, color: "#0ea5e9" }, tooltip: "Emoji badge" });
    add("gal-clinic", spots[1]!, { icon: { emoji: "\u{1F691}", size: 36, color: "#ef4444" }, tooltip: "Another badge" });
    add("gal-flag", spots[2]!, { icon: { url: FLAG, size: 40, anchor: [0.2, 1] }, tooltip: "Your own image as the icon" });
    for (const [i, [t, col]] of ([["A", "#4f46e5"], ["B", "#16a34a"], ["C", "#f59e0b"]] as [string, string][]).entries()) add(`gal-${t}`, spots[3 + i % 3]!, { label: t, icon: { color: col }, tooltip: `Labeled pin ${t}` });
    add("gal-bounce", spots[6]!, { animation: "bounce", tooltip: "Bounces until removed" });
    add("gal-drag", spots[7]!, { draggable: true, label: "\u2195", tooltip: "Drag me" });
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
  const urlInput = h("input", { class: "tuimap-input", type: "text", placeholder: "https://\u2026/data.geojson", "aria-label": "GeoJSON URL" });
  const layers = [
    toggle("Heatmap (6,000 weighted points)", () => {
      heat = createHeatmapLayer(map, { radius: Number(heatRadius.value), blur: 15 });
      heat.setData(gaussianPoints(DELHI, 6000, 0.04).map((position) => ({ position, weight: 0.3 + Math.random() })));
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
    card(null, note("These tools work on whatever the map is showing, in any mode. Every item is a feature of the library (a control, a layer or a service); this panel only switches it on.")),
    card("Search and directions",
      note("The search box is on the map (top right): type a place and press Enter. Directions use OSRM; drag the A and B pins to change the route, or right-click the map."),
      dirHost),
    card("Map controls", ...toggles, row(coopBtn)),
    card("Markers", note("Custom icons, labels, tooltips, bounce animation and a draggable marker."), row(btn("Add marker gallery", addGallery, { cls: "sm primary" }), btn("Remove", clearGallery, { cls: "sm" }))),
    card("Layers", ...layers, row(h("span", { class: "note", textContent: "Heat radius" }), heatRadius), row(h("span", { class: "note", textContent: "Overlay opacity" }), planOpacity),
      row(urlInput), row(btn("Load GeoJSON from URL", () => void loadUrl(), { cls: "sm", icon: "map" }))),
    h("div", { class: "stats two" }, stat("search", h("b", { textContent: params.get("geocoder") === "mock" ? "offline" : "OSM" })), stat("routing", h("b", { textContent: "OSRM" }))),
  );
  return {
    search, geocoder, directions, fullscreen, locate, basemap,
    destroy() { for (const k of Object.values(features)) { if (typeof k === "function") k(); else k?.destroy(); } heat?.destroy(); overlay?.destroy(); geo?.remove(); directions.destroy(); fullscreen.destroy(); locate.destroy(); basemap.destroy(); search.destroy(); },
  };
}
export type { MapController };
