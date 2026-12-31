import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createMap, bindUrlState, parseUrlView, type LatLng, type TantuMap } from "../src/index.js";
import { boundsContain, containsLocation, decodePolyline, distance, encodePolyline, extendBounds, geodesicPath, interpolate, isLocationOnEdge, spherical } from "../src/geo/index.js";
import { booleanOp, unkink } from "../src/geo/ops.js";
import { addGeoJson, createHeatmapLayer, createImageOverlay, loadGeoJson } from "../src/layers/index.js";
import { NominatimGeocoder, OsrmRouter, describeManeuver, formatDuration, showRoute, type Geocoder } from "../src/services/index.js";
import { addControl, coordinateMenuItems, createBasemapControl, createContextMenu, createFullscreenControl, createLocateControl, createSearchControl } from "../src/controls/index.js";

let map: TantuMap | undefined;
afterEach(() => { map?.destroy(); map = undefined; document.body.innerHTML = ""; vi.restoreAllMocks(); vi.unstubAllGlobals(); });

function sized(w = 800, h = 600) {
  const el = document.createElement("div");
  Object.defineProperty(el, "clientWidth", { value: w, configurable: true });
  Object.defineProperty(el, "clientHeight", { value: h, configurable: true });
  el.getBoundingClientRect = () => ({ left: 0, top: 0, right: w, bottom: h, width: w, height: h, x: 0, y: 0, toJSON() {} });
  document.body.append(el);
  return el;
}
const make = (opts = {}) => { const el = sized(); map = createMap({ container: el, center: [28.6139, 77.209], zoom: 12, ...opts }); return { el, map }; };
const until = async (cond: () => boolean, ms = 3000) => { const t = Date.now(); while (!cond()) { if (Date.now() - t > ms) throw new Error("timed out"); await new Promise((r) => setTimeout(r, 10)); } };

describe("geometry helpers (Google geometry-library parity)", () => {
  it("encodes and decodes Google's encoded polylines (reference example)", () => {
    const pts: LatLng[] = [[38.5, -120.2], [40.7, -120.95], [43.252, -126.453]];
    expect(encodePolyline(pts)).toBe("_p~iF~ps|U_ulLnnqC_mqNvxq`@");
    expect(decodePolyline("_p~iF~ps|U_ulLnnqC_mqNvxq`@")).toEqual(pts);
    const route: LatLng[] = [[28.61393, 77.20902], [28.6129, 77.2295], [28.5, 77.1], [-33.86785, 151.20732]];
    const back = decodePolyline(encodePolyline(route));
    back.forEach((p, i) => { expect(p[0]).toBeCloseTo(route[i]![0], 5); expect(p[1]).toBeCloseTo(route[i]![1], 5); });
    expect(encodePolyline([])).toBe(""); expect(decodePolyline("")).toEqual([]);
  });
  it("interpolates along the great circle and densifies geodesic paths", () => {
    const a: LatLng = [0, 0], b: LatLng = [0, 90];
    const mid = interpolate(a, b, 0.5);
    expect(mid[0]).toBeCloseTo(0, 6); expect(mid[1]).toBeCloseTo(45, 6);
    const high = interpolate([60, 0], [60, 90], 0.5);
    expect(high[0]).toBeGreaterThan(60);                                              // a great circle between two points at 60N bulges north
    const path = geodesicPath([[28.6, 77.2], [51.5, -0.12]], 200_000);
    expect(path.length).toBeGreaterThan(20);
    expect(path[0]).toEqual([28.6, 77.2]); expect(path.at(-1)).toEqual([51.5, -0.12]);
    for (let i = 1; i < path.length; i++) expect(distance(path[i - 1]!, path[i]!)).toBeLessThan(260_000);
    expect(interpolate([1, 1], [1, 1], 0.5)).toEqual([1, 1]);
  });
  it("finds points on an edge, inside polygons with holes, and in bounds", () => {
    const line: LatLng[] = [[0, 0], [0, 1]];
    expect(isLocationOnEdge([0.00001, 0.5], line, 5)).toBe(true);
    expect(isLocationOnEdge([0.01, 0.5], line, 5)).toBe(false);
    const ring: LatLng[] = [[0, 0], [0, 1], [1, 1], [1, 0]];
    expect(isLocationOnEdge([0.5, 1.000001], ring, 5, true)).toBe(true);
    const poly = { ring, holes: [[[0.4, 0.4], [0.4, 0.6], [0.6, 0.6], [0.6, 0.4]] as LatLng[]] };
    expect(containsLocation([0.2, 0.2], poly)).toBe(true);
    expect(containsLocation([0.5, 0.5], poly)).toBe(false);                            // in the hole
    expect(containsLocation([2, 2], poly)).toBe(false);
    expect(boundsContain([0, 0, 1, 1], [0.5, 0.5])).toBe(true);
    expect(extendBounds([0, 0, 1, 1], [3, -1])).toEqual([0, -1, 3, 1]);
    expect(spherical.computeDistanceBetween([0, 0], [0, 1])).toBeCloseTo(distance([0, 0], [0, 1]));
    expect(spherical.computeHeading([0, 0], [1, 0])).toBeCloseTo(0, 5);
  });
});

describe("polygon boolean operations", () => {
  const sq = (x: number, y: number, s: number) => ({ ring: [[x, y], [x, y + s], [x + s, y + s], [x + s, y]] as LatLng[], holes: [] as LatLng[][] });
  it("union, intersection, difference (with a hole) and xor", () => {
    const a = sq(0, 0, 4), b = sq(2, 2, 4);
    expect(booleanOp("union", [a], [b])).toHaveLength(1);
    expect(booleanOp("intersection", [a], [b])).toHaveLength(1);
    const cut = booleanOp("difference", [a], [sq(1, 1, 2)]);
    expect(cut).toHaveLength(1); expect(cut[0]!.holes).toHaveLength(1);
    expect(booleanOp("union", [a], [sq(10, 10, 1)])).toHaveLength(2);                 // disjoint: two parts
    expect(booleanOp("xor", [a], [b]).length).toBeGreaterThanOrEqual(1);
    expect(booleanOp("intersection", [a], [sq(20, 20, 1)])).toEqual([]);
  });
  it("splits a bow-tie into two triangles", () => {
    expect(unkink({ ring: [[0, 0], [2, 2], [0, 2], [2, 0]], holes: [] })).toHaveLength(2);
  });
});

describe("URL state", () => {
  beforeEach(() => { history.replaceState(null, "", "/"); });
  it("parses and writes #map=zoom/lat/lng", () => {
    expect(parseUrlView("#map=12.50/28.6139/77.2090")).toEqual({ zoom: 12.5, center: [28.6139, 77.209] });
    expect(parseUrlView("#12/28.6/-77.2")).toEqual({ zoom: 12, center: [28.6, -77.2] });
    expect(parseUrlView("#map=12/95/0")).toBeNull();
    expect(parseUrlView("#map=abc")).toBeNull();
    expect(parseUrlView("#other=1&map=3/1/2")).toEqual({ zoom: 3, center: [1, 2] });
  });
  it("starts at the address, keeps it updated, follows hash changes and stops when unbound", async () => {
    history.replaceState(null, "", "/#tab=a&map=8/10/20");
    const { map: m } = make();
    const off = bindUrlState(m);
    expect(m.view.getZoom()).toBe(8); expect(m.view.getCenter()[0]).toBeCloseTo(10, 4);
    m.view.setView([30, 40], 9, { animate: false });
    expect(location.hash).toBe("#tab=a&map=9.00/30.00000/40.00000");
    location.hash = "#tab=a&map=5/0/0"; window.dispatchEvent(new HashChangeEvent("hashchange"));
    await until(() => Math.abs(m.view.getZoom() - 5) < 0.01);
    off();
    m.view.setView([1, 1], 3, { animate: false });
    expect(location.hash).not.toContain("map=3.00");
  });
});

describe("layers: heatmap, image overlay, GeoJSON", () => {
  it("heatmap stamps each point in view and colors the result", () => {
    const stamps = vi.fn(), putImage = vi.fn(), grad = { addColorStop: vi.fn() };
    const ctx = new Proxy({}, { get: (_t, k) => k === "drawImage" ? stamps : k === "putImageData" ? putImage : k === "createLinearGradient" ? () => grad : k === "getImageData" ? (_x: number, _y: number, w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4).fill(255) }) : () => undefined, set: () => true });
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation((() => ctx) as never);
    const { el, map: m } = make({ zoom: 10 });
    const layer = createHeatmapLayer(m, { radius: 20, blur: 10 });
    layer.setData([{ position: [28.6139, 77.209], weight: 3 }, { position: [28.62, 77.21] }, { position: [-40, 20] }]);
    expect(layer.count).toBe(3);
    return until(() => putImage.mock.calls.length > 0).then(() => {
      expect(stamps).toHaveBeenCalledTimes(2);                                         // the far point is skipped
      expect(grad.addColorStop).toHaveBeenCalled();
      layer.setVisible(false); expect(el.querySelector<HTMLElement>(".tuimap-heatmap")!.style.display).toBe("none");
      layer.destroy(); expect(el.querySelector(".tuimap-heatmap")).toBeNull();
    });
  });
  it("image overlay follows the map and refuses unsafe URLs", () => {
    const { el, map: m } = make();
    const ov = createImageOverlay(m, { url: "https://example.com/plan.png", bounds: [28.6, 77.2, 28.62, 77.22], opacity: 0.6 });
    const img = el.querySelector<HTMLImageElement>(".tuimap-image-overlay")!;
    const nw = m.surface!.latLngToPoint([28.62, 77.2]), se = m.surface!.latLngToPoint([28.6, 77.22]);
    expect(parseFloat(img.style.left)).toBeCloseTo(nw.x, 1); expect(parseFloat(img.style.top)).toBeCloseTo(nw.y, 1);
    expect(parseFloat(img.style.width)).toBeCloseTo(se.x - nw.x, 1); expect(parseFloat(img.style.height)).toBeCloseTo(se.y - nw.y, 1);
    expect(img.style.opacity).toBe("0.6");
    ov.setOpacity(2); expect(img.style.opacity).toBe("1");
    expect(() => createImageOverlay(m, { url: "javascript:alert(1)", bounds: [0, 0, 1, 1] })).toThrow(/url/);
    expect(() => ov.setUrl("javascript:x")).toThrow(); expect(() => ov.setBounds([5, 0, 1, 1])).toThrow();
    ov.destroy(); expect(el.querySelector(".tuimap-image-overlay")).toBeNull();
  });
  const COLLECTION = { type: "FeatureCollection", features: [
    { type: "Feature", properties: { name: "Hub", kind: "site" }, geometry: { type: "Point", coordinates: [77.2, 28.6] } },
    { type: "Feature", properties: { name: "Route" }, geometry: { type: "MultiLineString", coordinates: [[[77.1, 28.5], [77.2, 28.6]], [[77.3, 28.7], [77.4, 28.8]]] } },
    { type: "Feature", properties: { name: "Zone" }, geometry: { type: "MultiPolygon", coordinates: [[[[77, 28], [77.1, 28], [77.1, 28.1], [77, 28]]], [[[77.5, 28.5], [77.6, 28.5], [77.6, 28.6], [77.5, 28.5]], [[77.52, 28.51], [77.55, 28.51], [77.55, 28.53], [77.52, 28.51]]]] } },
    { type: "Feature", properties: { name: "Mixed" }, geometry: { type: "GeometryCollection", geometries: [{ type: "Point", coordinates: [77.9, 28.9] }, { type: "LineString", coordinates: [[77.8, 28.8], [77.9, 28.9]] }] } },
    { type: "Feature", properties: {}, geometry: { type: "Point", coordinates: [0, 99] } },
  ] };
  it("adds every geometry type, styles and filters features, reports what it skipped, fits and removes", () => {
    const { el, map: m } = make();
    const layer = addGeoJson(m, COLLECTION, { style: (f) => (f.properties?.["name"] === "Zone" ? { style: { stroke: "#ff0000" }, className: "zone" } : undefined), popup: (f) => `${f.properties?.["name"]}<b>` });
    expect(layer.ids).toHaveLength(5);                                                  // point, multiline, multipolygon, 2 collection members; the bad point is skipped
    expect(layer.skipped).toHaveLength(1); expect(layer.skipped[0]!.index).toBe(4);
    expect(el.querySelectorAll(".tuimap-marker")).toHaveLength(2);
    expect(el.querySelectorAll(".tuimap-feature")).toHaveLength(3);
    expect(el.querySelector(".tuimap-feature.zone path")!.getAttribute("fill-rule")).toBe("evenodd");
    expect(layer.bounds).toEqual([28, 77, 28.9, 77.9]);
    layer.fit({ animate: false });
    const [s, w, n, e] = m.view.getBounds();
    expect(s).toBeLessThanOrEqual(28); expect(w).toBeLessThanOrEqual(77); expect(n).toBeGreaterThanOrEqual(28.9); expect(e).toBeGreaterThanOrEqual(77.9);
    layer.setVisible(false); expect(el.querySelectorAll(".tuimap-marker, .tuimap-feature")).toHaveLength(0);
    layer.setVisible(true); expect(el.querySelectorAll(".tuimap-marker, .tuimap-feature")).toHaveLength(5);
    layer.remove(); expect(m.features.list()).toHaveLength(0);
    expect(addGeoJson(m, { type: "Point", coordinates: [1, 2] }).ids).toHaveLength(1);   // a bare geometry works too
    expect(addGeoJson(m, { nope: 1 }).ids).toHaveLength(0);
    expect(addGeoJson(m, COLLECTION, { filter: (f) => f.geometry.type === "Point" }).ids).toHaveLength(1);
  });
  it("loads GeoJSON from a URL and reports failures", async () => {
    const { map: m } = make();
    vi.stubGlobal("fetch", vi.fn(async (url: string) => url.endsWith("ok.json") ? { ok: true, status: 200, json: async () => COLLECTION } : url.endsWith("bad.json") ? { ok: true, status: 200, json: async () => { throw new Error("x"); } } : { ok: false, status: 404 }));
    expect((await loadGeoJson(m, "/ok.json")).ids.length).toBe(5);
    await expect(loadGeoJson(m, "/missing.json")).rejects.toThrow(/404/);
    await expect(loadGeoJson(m, "/bad.json")).rejects.toThrow(/JSON/);
  });
  it("draws geodesic lines as curves", () => {
    const { el, map: m } = make({ center: [40, 20], zoom: 2 });
    m.features.add({ id: "flat", geometry: { type: "LineString", coordinates: [[77, 28], [-0.1, 51]] } });
    m.features.add({ id: "geo", geometry: { type: "LineString", coordinates: [[77, 28], [-0.1, 51]] }, properties: { geodesic: true } });
    const d = (id: string) => el.querySelector(`.tuimap-feature[data-id="${id}"] path`)!.getAttribute("d")!.match(/[ML]/g)!.length;
    expect(d("flat")).toBe(2); expect(d("geo")).toBeGreaterThan(20);
  });
});

describe("services: geocoding and routing", () => {
  const json = (data: unknown, ok = true, status = 200) => ({ ok, status, json: async () => data });
  it("Nominatim: parses results, caches queries, spaces requests, supports reverse", async () => {
    const f = vi.fn(async (url: string) => url.includes("/reverse") ? json({ display_name: "Rajpath, New Delhi", lat: "28.61", lon: "77.23" }) : json([{ display_name: "India Gate, New Delhi, India", lat: "28.6129", lon: "77.2295", boundingbox: ["28.610", "28.615", "77.226", "77.232"], type: "monument" }, { display_name: "bad", lat: "x", lon: "y" }]));
    const g = new NominatimGeocoder({ fetch: f as never, minIntervalMs: 0, email: "me@example.com", countryCodes: ["in"] });
    const r = await g.search("India Gate", { language: "en" });
    expect(r).toHaveLength(1);
    expect(r[0]).toMatchObject({ label: "India Gate, New Delhi, India", position: [28.6129, 77.2295], bounds: [28.61, 77.226, 28.615, 77.232], type: "monument" });
    expect(f.mock.calls[0]![0]).toContain("email=me%40example.com"); expect(f.mock.calls[0]![0]).toContain("countrycodes=in"); expect(f.mock.calls[0]![0]).toContain("accept-language=en");
    await g.search("India Gate", { language: "en" });
    expect(f).toHaveBeenCalledTimes(1);                                                 // cached
    expect(await g.search("a")).toEqual([]);                                            // too short, no request
    expect((await g.reverse([28.61, 77.23]))!.label).toBe("Rajpath, New Delhi");
    const failing = new NominatimGeocoder({ fetch: (async () => json({}, false, 503)) as never, minIntervalMs: 0 });
    await expect(failing.search("anything")).rejects.toThrow(/503/);
  });
  it("Nominatim waits between requests", async () => {
    const times: number[] = [];
    const g = new NominatimGeocoder({ fetch: (async () => { times.push(Date.now()); return json([]); }) as never, minIntervalMs: 80 });
    await Promise.all([g.search("one"), g.search("two")]);
    expect(times[1]! - times[0]!).toBeGreaterThanOrEqual(70);
  });
  const OSRM = { code: "Ok", waypoints: [{ location: [77.2088, 28.6139] }, { location: [77.2295, 28.6129] }], routes: [{ distance: 2900, duration: 410, geometry: encodePolyline([[28.6139, 77.2088], [28.6135, 77.22], [28.6129, 77.2295]]), legs: [{ summary: "Kartavya Path", steps: [
    { distance: 1500, duration: 200, name: "Kartavya Path", maneuver: { type: "depart", modifier: "straight", location: [77.2088, 28.6139] } },
    { distance: 1400, duration: 210, name: "Mathura Road", maneuver: { type: "turn", modifier: "slight right", location: [77.22, 28.6135] } },
    { distance: 0, duration: 0, name: "", maneuver: { type: "arrive", location: [77.2295, 28.6129] } }] }] }] };
  it("OSRM: routes, steps in plain English, snapped waypoints, modes, and errors", async () => {
    const f = vi.fn(async (_url: string) => json(OSRM));
    const r = new OsrmRouter({ fetch: f as never });
    const [route] = await r.route([[28.6139, 77.209], [28.6129, 77.2295]], { mode: "walking" });
    expect(f.mock.calls[0]![0]).toContain("routed-foot"); expect(f.mock.calls[0]![0]).toContain("77.209,28.6139;77.2295,28.6129");
    expect(route!.distance).toBe(2900); expect(route!.geometry).toHaveLength(3); expect(route!.waypoints[0]).toEqual([28.6139, 77.2088]);
    expect(route!.steps.map((s) => s.instruction)).toEqual(["Head straight on Kartavya Path", "Turn slight right onto Mathura Road", "Arrive at your destination"]);
    expect(route!.summary).toBe("Kartavya Path");
    await expect(r.route([[28, 77]])).rejects.toThrow(/two points/);
    await expect(r.route([[28, 77], [95, 0]])).rejects.toThrow(/latitude/);
    await expect(new OsrmRouter({ fetch: (async () => json({ code: "NoRoute" })) as never }).route([[1, 1], [2, 2]])).rejects.toThrow(/No route found/);
    await expect(new OsrmRouter({ fetch: (async () => json({}, false, 429)) as never }).route([[1, 1], [2, 2]])).rejects.toThrow(/429/);
    expect(describeManeuver({ distance: 1, duration: 1, name: "Ring Rd", maneuver: { type: "roundabout", location: [0, 0], exit: 2 } })).toBe("At the roundabout, take exit 2 onto Ring Rd");
    expect(formatDuration(30)).toBe("less than a minute"); expect(formatDuration(410)).toBe("7 min"); expect(formatDuration(5400)).toBe("1 h 30 min");
  });
  it("showRoute draws the line and A/B markers and removes them", async () => {
    const { el, map: m } = make();
    const [route] = await new OsrmRouter({ fetch: (async () => json(OSRM)) as never }).route([[28.6139, 77.209], [28.6129, 77.2295]]);
    const shown = showRoute(m, route!, { id: "r1" });
    expect(el.querySelectorAll(".tuimap-feature.tuimap-route")).toHaveLength(1);
    expect(el.querySelectorAll(".tuimap-marker")).toHaveLength(2);
    expect(shown.bounds[0]).toBeLessThanOrEqual(28.6129);
    shown.fit({ animate: false });
    shown.remove(); expect(m.features.list()).toHaveLength(0);
  });
});

describe("controls", () => {
  it("stacks controls by position and cleans up the stack when the last one goes", () => {
    const { el, map: m } = make();
    const a = document.createElement("button"), b = document.createElement("button");
    const ra = addControl(m, a, "top-right"), rb = addControl(m, b, "top-right");
    expect(el.querySelectorAll(".tuimap-ctrl-stack--top-right")).toHaveLength(1);
    expect(el.querySelector(".tuimap-ctrl-stack--top-right")!.children).toHaveLength(2);
    ra(); expect(el.querySelectorAll(".tuimap-ctrl-stack--top-right")).toHaveLength(1);
    rb(); expect(el.querySelectorAll(".tuimap-ctrl-stack--top-right")).toHaveLength(0);
  });
  it("fullscreen: toggles the map element and follows the browser state; hidden when unsupported", async () => {
    const { el, map: m } = make();
    const req = vi.fn(async () => { Object.defineProperty(document, "fullscreenElement", { value: el, configurable: true }); document.dispatchEvent(new Event("fullscreenchange")); });
    const exit = vi.fn(async () => { Object.defineProperty(document, "fullscreenElement", { value: null, configurable: true }); document.dispatchEvent(new Event("fullscreenchange")); });
    (el as unknown as { requestFullscreen: unknown }).requestFullscreen = req;
    (document as unknown as { exitFullscreen: unknown }).exitFullscreen = exit;
    const fs = createFullscreenControl(m);
    const btn = el.querySelector<HTMLButtonElement>('[aria-label="Enter fullscreen"]')!;
    expect(btn.hidden).toBe(false);
    btn.click(); await until(() => req.mock.calls.length === 1);
    await until(() => el.querySelector('[aria-label="Exit fullscreen"]') !== null);
    el.querySelector<HTMLButtonElement>('[aria-label="Exit fullscreen"]')!.click(); await until(() => exit.mock.calls.length === 1);
    fs.destroy();
    delete (el as unknown as { requestFullscreen?: unknown }).requestFullscreen;
    const { el: el2, map: m2 } = (() => { const e2 = sized(); const mm = createMap({ container: e2, center: [0, 0], zoom: 2 }); return { el: e2, map: mm }; })();
    Object.defineProperty(e2Proto(el2), "requestFullscreen", { value: undefined, configurable: true });
    const fs2 = createFullscreenControl(m2); expect(el2.querySelector<HTMLButtonElement>(".tuimap-ctrl-button")!.hidden).toBe(true); fs2.destroy(); m2.destroy();
  });
  it("locate: finds you, draws the dot and accuracy circle, flies there, reports errors, and stops", async () => {
    const { el, map: m } = make({ center: [0, 0], zoom: 3 });
    let ok: ((p: GeolocationPosition) => void) | null = null, fail: ((e: GeolocationPositionError) => void) | null = null;
    const clear = vi.fn();
    vi.stubGlobal("navigator", { ...navigator, geolocation: { watchPosition: (s: never, e: never) => { ok = s; fail = e; return 7; }, clearWatch: clear, getCurrentPosition: () => undefined } });
    const loc = createLocateControl(m); const events: string[] = []; loc.on("locate", (e) => events.push(`locate ${Math.round(e.accuracy)}`)); loc.on("error", (e) => events.push(e.message));
    el.querySelector<HTMLButtonElement>('[aria-label="Show my location"]')!.click();
    expect(loc.state).toBe("locating");
    ok!({ coords: { latitude: 28.61, longitude: 77.2, accuracy: 35 } } as GeolocationPosition);
    expect(loc.state).toBe("active"); expect(events).toEqual(["locate 35"]);
    expect(el.querySelector(".tuimap-locate-dot")).not.toBeNull(); expect(el.querySelector(".tuimap-locate-accuracy")).not.toBeNull();
    await until(() => Math.abs(m.view.getCenter()[0] - 28.61) < 0.01 && m.view.getZoom() >= 16);
    ok!({ coords: { latitude: 28.611, longitude: 77.2, accuracy: 20 } } as GeolocationPosition);
    expect(el.querySelectorAll(".tuimap-locate-dot")).toHaveLength(1);
    loc.stop(); expect(clear).toHaveBeenCalledWith(7); expect(el.querySelector(".tuimap-locate-dot")).toBeNull(); expect(loc.state).toBe("idle");
    loc.locate(); fail!({ code: 1 } as GeolocationPositionError);
    expect(events.at(-1)).toMatch(/permission was denied/); expect(loc.state).toBe("idle");
    loc.destroy();
  });
  it("basemap switcher: lists options, swaps the tile layer, sets the theme, closes on outside click", () => {
    const { el, map: m } = make({ tiles: "osm" });
    const bm = createBasemapControl(m, { options: [{ id: "map", label: "Map", tiles: "osm" }, { id: "sat", label: "Satellite", tiles: "satellite" }, { id: "night", label: "Night", tiles: "osm", theme: "dark" }] });
    expect(m.layers.list()).toEqual(["osm"]);
    el.querySelector<HTMLButtonElement>('[aria-label="Choose base map"]')!.click();
    expect(el.querySelector<HTMLElement>(".tuimap-basemap-panel")!.hidden).toBe(false);
    [...el.querySelectorAll<HTMLButtonElement>(".tuimap-basemap-item")].find((b) => b.textContent === "Satellite")!.click();
    expect(m.layers.list()).toEqual(["satellite"]); expect(bm.current).toBe("sat");
    expect(el.querySelector<HTMLElement>(".tuimap-basemap-panel")!.hidden).toBe(true);
    bm.select("night"); expect(el.dataset["theme"]).toBe("dark"); expect(m.layers.list()).toEqual(["osm"]);
    el.querySelector<HTMLButtonElement>('[aria-label="Choose base map"]')!.click();
    document.body.dispatchEvent(new MouseEvent("pointerdown", { bubbles: true }));
    expect(el.querySelector<HTMLElement>(".tuimap-basemap-panel")!.hidden).toBe(true);
    expect(() => createBasemapControl(m, { options: [] })).toThrow();
    bm.destroy(); expect(el.querySelector(".tuimap-basemap")).toBeNull();
  });
  it("search: takes your own input and class, and keeps your look", () => {
    const { el, map: m } = make({ center: [0, 0], zoom: 3 });
    const mine = document.createElement("input"); mine.className = "my-input"; mine.placeholder = "Find it";
    const sc = createSearchControl(m, { geocoder: { search: async () => [] }, input: mine, className: "my-search" });
    expect(el.querySelector(".tuimap-search-form input")).toBe(mine);
    expect(mine.classList.contains("my-input")).toBe(true);
    expect(mine.classList.contains("tuimap-search-input")).toBe(false);   // the built-in look is not applied
    expect(mine.classList.contains("tuimap-search-input-own")).toBe(true); // only the layout is
    expect(mine.placeholder).toBe("Find it");
    expect(mine.getAttribute("role")).toBe("combobox");
    expect(el.querySelector(".tuimap-search")!.classList.contains("my-search")).toBe(true);
    sc.destroy();
  });
  it("search: Enter searches, arrows and Enter choose, results are text, the map flies, a pin appears; Escape clears", async () => {
    const { el, map: m } = make({ center: [0, 0], zoom: 3 });
    const results = [{ label: "India Gate, New Delhi, India", position: [28.6129, 77.2295] as LatLng, bounds: [28.61, 77.226, 28.615, 77.232] as [number, number, number, number] }, { label: "<img src=x onerror=1> Gate, Elsewhere", position: [10, 10] as LatLng }];
    const search = vi.fn(async (q: string) => (q.includes("gate") ? results : []));
    const g: Geocoder = { search };
    const sc = createSearchControl(m, { geocoder: g });
    const input = el.querySelector<HTMLInputElement>(".tuimap-search-input")!;
    input.value = "gate"; input.dispatchEvent(new Event("input"));
    expect(search).not.toHaveBeenCalled();                                              // no type-ahead by default
    el.querySelector<HTMLFormElement>(".tuimap-search-form")!.dispatchEvent(new Event("submit", { cancelable: true }));
    await until(() => el.querySelectorAll(".tuimap-search-results li").length === 2);
    expect(el.querySelector(".tuimap-search-results img")).toBeNull();
    expect(el.querySelector(".tuimap-search-results li strong")!.textContent).toBe("India Gate");
    input.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true }));
    expect(el.querySelectorAll(".tuimap-search-results li")[1]!.getAttribute("aria-selected")).toBe("true");
    input.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowUp", bubbles: true }));
    const picked = vi.fn(); sc.on("select", picked);
    input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }));
    expect(picked).toHaveBeenCalledOnce(); expect(el.querySelector(".tuimap-search-results")!.hasAttribute("hidden")).toBe(true);
    await until(() => Math.abs(m.view.getCenter()[0] - 28.6129) < 0.01);
    expect(el.querySelector(".tuimap-search-pin")).not.toBeNull();
    expect(input.value).toBe("India Gate");
    input.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    expect(input.value).toBe(""); expect(el.querySelector(".tuimap-search-pin")).toBeNull();
    input.value = "zzz"; await sc.search("zzz"); expect(el.querySelector(".tuimap-search-status")!.textContent).toBe("No places found.");
    const bad = createSearchControl(m, { geocoder: { search: async () => { throw new Error("boom"); } } });
    const errs: string[] = []; bad.on("error", (e) => errs.push(e.message)); await bad.search("anything");
    expect(errs).toEqual(["boom"]); bad.destroy(); sc.destroy();
  });
  it("search can suggest while typing when the geocoder allows it", async () => {
    const { el, map: m } = make();
    const search = vi.fn(async () => []);
    const sc = createSearchControl(m, { geocoder: { search }, suggest: { minChars: 3, delayMs: 20 } });
    const input = el.querySelector<HTMLInputElement>(".tuimap-search-input")!;
    input.value = "ab"; input.dispatchEvent(new Event("input")); await new Promise((r) => setTimeout(r, 60)); expect(search).not.toHaveBeenCalled();
    input.value = "abc"; input.dispatchEvent(new Event("input")); await until(() => search.mock.calls.length === 1);
    sc.destroy();
  });
  it("context menu: opens on right click of the map and of features, keyboard works, items run with the click context", async () => {
    const { el, map: m } = make({ center: [28.6, 77.2], zoom: 12 });
    m.marker.add({ id: "hub", position: [28.6, 77.2] });
    const picked: string[] = [];
    const cm = createContextMenu(m, { items: (ctx) => [{ label: ctx.featureId ? `Edit ${ctx.featureId}` : "Add marker here", hint: ctx.featureId ? undefined : "M", onSelect: (c) => picked.push(`${c.featureId ?? "map"}@${c.latlng[0].toFixed(2)}`) }, { separator: true, label: "" }, { label: "Disabled", disabled: true }, { label: "Second", onSelect: () => picked.push("second") }] });
    const menu = el.querySelector<HTMLElement>(".tuimap-menu")!;
    Object.defineProperty(menu, "offsetWidth", { value: 200, configurable: true }); Object.defineProperty(menu, "offsetHeight", { value: 150, configurable: true });
    expect(menu.hidden).toBe(true);
    const ev = new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: 700, clientY: 590 });
    el.dispatchEvent(ev);
    expect(ev.defaultPrevented).toBe(true); expect(menu.hidden).toBe(false);
    expect(menu.querySelectorAll('[role="menuitem"]')).toHaveLength(3);
    expect(menu.querySelector(".tuimap-menu-item--on")!.textContent).toContain("Add marker here");
    expect(menu.style.transform).toBe("translate(500px, 440px)");                     // flipped left and up to stay inside the 800x600 map
    menu.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true }));
    expect(menu.querySelector(".tuimap-menu-item--on")!.textContent).toBe("Second");
    menu.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })); expect(menu.hidden).toBe(true);
    el.querySelector('[data-id="hub"]')!.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: 400, clientY: 300 }));
    expect(menu.querySelector(".tuimap-menu-item")!.textContent).toContain("Edit hub");
    (menu.querySelector(".tuimap-menu-item") as HTMLButtonElement).click();
    expect(picked).toEqual(["hub@28.60"]); expect(menu.hidden).toBe(true);
    el.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: 100, clientY: 100 }));
    document.body.dispatchEvent(new MouseEvent("pointerdown", { bubbles: true })); expect(menu.hidden).toBe(true);
    cm.destroy(); expect(el.querySelector(".tuimap-menu")).toBeNull();
  });
  it("ready-made menu items copy coordinates, center and zoom", async () => {
    const { el, map: m } = make({ center: [10, 10], zoom: 5 });
    const write = vi.fn(async () => undefined);
    vi.stubGlobal("navigator", { ...navigator, clipboard: { writeText: write } });
    createContextMenu(m, { items: coordinateMenuItems(m) });
    el.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: 300, clientY: 200 }));
    const labels = [...el.querySelectorAll(".tuimap-menu-item span")].map((s) => s.textContent);
    expect(labels).toEqual(["Copy coordinates", "Center map here", "Zoom in here", "Zoom out here"]);
    (el.querySelector(".tuimap-menu-item") as HTMLButtonElement).click();
    expect(write).toHaveBeenCalledWith(expect.stringMatching(/^-?\d+\.\d+, -?\d+\.\d+$/));
  });
});

/** The prototype where requestFullscreen lives, so one test can hide it */
function e2Proto(el: HTMLElement) { return Object.getPrototypeOf(Object.getPrototypeOf(el)) as object; }
