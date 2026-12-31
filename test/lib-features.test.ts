import { afterEach, describe, expect, it, vi } from "vitest";
import { createMap, type TantuMap } from "../src/index.js";
import { bounds, gaussianPoints, positionsOf, ringPoints, scatterPoints, seededRandom, spiralPoints, distance } from "../src/geo/index.js";
import { FleetSimulator, MockFleetServer, TrackPlayback, TrackingService, WebSocketTransport } from "../src/tracking/index.js";
import { addGeofencesFromShape, createDrawing, geofencesFromShape } from "../src/draw/index.js";
import { createDirectionsControl, createFullscreenControl, createLocateControl, createBasemapControl, createSearchControl, setControlVisible } from "../src/controls/index.js";
import type { Router } from "../src/services/index.js";

let map: TantuMap | undefined;
afterEach(() => { map?.destroy(); map = undefined; document.body.innerHTML = ""; vi.useRealTimers(); });
function sized(w = 800, h = 600) {
  const el = document.createElement("div");
  Object.defineProperty(el, "clientWidth", { value: w, configurable: true }); Object.defineProperty(el, "clientHeight", { value: h, configurable: true });
  el.getBoundingClientRect = () => ({ left: 0, top: 0, right: w, bottom: h, width: w, height: h, x: 0, y: 0, toJSON() {} });
  document.body.append(el);
  return el;
}
const make = () => (map = createMap({ container: sized(), center: [28.6139, 77.209], zoom: 12 }));
const wait = (ms = 20) => new Promise((r) => setTimeout(r, ms));

describe("geo helpers the app no longer has to write", () => {
  it("lists every position of a geometry, including collections", () => {
    expect(positionsOf({ coordinates: [[77, 28], [78, 29]] })).toEqual([[28, 77], [29, 78]]);
    expect(positionsOf({ coordinates: [[[[77, 28], [78, 28], [78, 29], [77, 28]]]] })).toHaveLength(4);
    expect(positionsOf({ geometries: [{ coordinates: [77, 28] }, { coordinates: [[78, 29]] }] } as never)).toEqual([[28, 77], [29, 78]]);
    expect(positionsOf(null)).toEqual([]);
  });
  it("makes repeatable and well-placed sample points", () => {
    const a = seededRandom(5), b = seededRandom(5);
    expect([a(), a(), a()]).toEqual([b(), b(), b()]);
    const c: [number, number] = [28.6, 77.2];
    const cloud = gaussianPoints(c, 500, 0.05, seededRandom(1));
    expect(cloud).toHaveLength(500); const mean = cloud.reduce((s, p) => s + p[0], 0) / 500; expect(Math.abs(mean - 28.6)).toBeLessThan(0.02);
    for (const p of spiralPoints(c, 100, 3000)) expect(distance(c, p)).toBeLessThanOrEqual(3001);
    const ring = ringPoints(c, 6, 500, 90); expect(ring).toHaveLength(6); for (const p of ring) expect(Math.abs(distance(c, p) - 500)).toBeLessThan(1);
    for (const p of scatterPoints(c, 50, 800, seededRandom(2))) expect(distance(c, p)).toBeLessThanOrEqual(801);
    expect(bounds(cloud)[0]).toBeLessThan(28.6);
  });
});

describe("view.fitPoints and view.fitFeatures", () => {
  it("fits several points, centers on one, and ignores nothing or unknown ids", () => {
    const m = make();
    m.view.fitPoints([[10, 70], [30, 90]], { animate: false });
    const [s, w, n, e] = m.view.getBounds(); expect(s).toBeLessThanOrEqual(10); expect(n).toBeGreaterThanOrEqual(30); expect(w).toBeLessThanOrEqual(70); expect(e).toBeGreaterThanOrEqual(90);
    m.view.fitPoints([[19.07, 72.87]], { animate: false, maxZoom: 14 });
    expect(m.view.getCenter()[0]).toBeCloseTo(19.07, 1); expect(m.view.getZoom()).toBeCloseTo(14, 0);
    const before = m.view.getCenter();
    m.view.fitPoints([]); m.view.fitFeatures("nope"); expect(m.view.getCenter()).toEqual(before);
    m.features.add({ id: "poly", geometry: { type: "Polygon", coordinates: [[[80, 12], [81, 12], [81, 13], [80, 12]]] }, properties: {} });
    m.view.fitFeatures(["poly"], { animate: false });
    expect(m.view.getCenter()[1]).toBeGreaterThan(79.5);
  });
});

describe("fleet simulator and mock server", () => {
  it("moves vehicles, keeps them near the center, and reports silent vehicles and late messages", () => {
    const sim = new FleetSimulator({ center: [28.6, 77.2], count: 6, dropouts: { every: 2, ticks: 3 }, lateMessages: { every: 3, ageMs: 60_000 }, random: seededRandom(3) });
    expect(sim.vehicles.map((v) => v.id)).toEqual(["TRK-01", "TRK-02", "TRK-03", "TRK-04", "TRK-05", "TRK-06"]);
    const start = sim.vehicles.map((v) => [...v.at]);
    const now = 1_700_000_000_000;
    let late = 0, silent = 0;
    for (let i = 0; i < 40; i++) { const b = sim.tick(now + i * 1000); late += b.filter((p) => p.timestamp < now + i * 1000 - 50_000).length; silent += 6 - b.filter((p) => p.timestamp >= now + i * 1000 - 50_000).length; }
    expect(late).toBeGreaterThan(5); expect(silent).toBeGreaterThan(5);
    expect(sim.vehicles.some((v, i) => v.at[0] !== start[i]![0])).toBe(true);
    for (const v of sim.vehicles) expect(distance(v.at, [28.6, 77.2])).toBeLessThan(12000);
  });
  it("gives a back-dated history that ends now, and can run on a timer", () => {
    vi.useFakeTimers();
    const sim = new FleetSimulator({ center: [28.6, 77.2], count: 2, random: seededRandom(1) });
    const h = sim.history(10, 100_000);
    expect(h).toHaveLength(20); expect(h[0]!.timestamp).toBe(90_000); expect(h.at(-1)!.timestamp).toBe(99_000);
    const batches: number[] = []; sim.start((b) => batches.push(b.length), { intervalMs: 500 });
    expect(sim.running).toBe(true); vi.advanceTimersByTime(1600); expect(batches).toEqual([2, 2, 2]);
    sim.stop(); expect(sim.running).toBe(false);
  });
  it("feeds a WebSocketTransport, drops it, and refuses reconnects on request", async () => {
    const server = new MockFleetServer({ connectDelayMs: 1 });
    const service = new TrackingService({ staleAfterMs: 0 });
    const transport = new WebSocketTransport({ url: () => "wss://x", WebSocket: server.WebSocket as never, backoff: { initial: 5, factor: 1, max: 5, maxAttempts: 3, jitter: 0 } });
    transport.pipeTo(service); transport.connect();
    await wait(30); expect(server.sockets.size).toBe(1);
    server.send([{ id: "A", latitude: 28.6, longitude: 77.2, timestamp: Date.now() }]); expect(service.get("A")).toBeDefined();
    server.fail(2); expect(server.sockets.size).toBe(0);
    await wait(120); expect(server.failNext).toBe(0);
    transport.close(); service.dispose();
  });
  it("pipes a replay into a service with timestamps that only go forward", () => {
    const service = new TrackingService({ staleAfterMs: 0 });
    const pb = new TrackPlayback([{ id: "V", latitude: 1, longitude: 1, timestamp: 1000 }, { id: "V", latitude: 2, longitude: 2, timestamp: 2000 }], { speed: 1 });
    const off = pb.pipeTo(service, { id: "replay" });
    pb.seek(1); pb.seek(0); pb.seek(1);
    const t = service.get("replay")!.latest.timestamp; expect(t).toBeGreaterThanOrEqual(2000);
    off(); service.dispose();
  });
});

describe("drawing: names, popups, files, zoom, geofences", () => {
  it("names shapes, keeps imported names, renames, and writes a popup with the size", () => {
    const m = make(); const d = createDrawing(m, { popups: true });
    const c = d.create({ kind: "circle", center: [28.6, 77.2], radius: 1000 })!.id, r = d.create({ kind: "circle", center: [28.7, 77.2], radius: 500 })!.id;
    expect(d.nameOf(c)).toBe("Circle 1"); expect(d.nameOf(r)).toBe("Circle 2");
    const imp = d.importGeoJSON({ type: "Feature", properties: { name: "Depot" }, geometry: { type: "Polygon", coordinates: [[[77, 28], [77.1, 28], [77.1, 28.1], [77, 28]]] } });
    expect(d.nameOf(imp.added[0]!)).toBe("Depot");
    d.rename(c, "  Warehouse  "); expect(d.nameOf(c)).toBe("Warehouse");
    d.rename(c, "   "); expect(d.nameOf(c)).toBe("Warehouse");
    expect(d.exportGeoJSON().features.find((f) => f.id === c)!.properties!["name"]).toBe("Warehouse");
    m.surface!.container.querySelector<SVGGElement>(`[data-id="${c}"]`)!.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    expect(m.surface!.container.querySelector(".tuimap-popup-box")?.textContent).toMatch(/Warehouse: r 1\.00 km/);
    d.dispose();
  });
  it("writes your popup text when you give a format", () => {
    const m = make(); const d = createDrawing(m, { popups: { format: (i) => `${i.kind}!${i.name}` } });
    const c = d.create({ kind: "circle", center: [28.6, 77.2], radius: 1000 })!.id;
    m.surface!.container.querySelector<SVGGElement>(`[data-id="${c}"]`)!.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    expect(m.surface!.container.querySelector(".tuimap-popup-box")?.textContent).toContain("circle!Circle 1"); d.dispose();
  });
  it("imports a GeoJSON file, reports a bad one, and zooms to what it added", async () => {
    const m = make(); const d = createDrawing(m);
    const ok = await d.importFile(new Blob([JSON.stringify({ type: "Feature", properties: {}, geometry: { type: "LineString", coordinates: [[80, 12], [80.2, 12.1]] } })]));
    expect(ok.added).toHaveLength(1);
    expect((await d.importFile(new Blob(["nope"]))).skipped[0]!.reason).toMatch(/not valid JSON/);
    d.fit(ok.added, { animate: false }); expect(m.view.getCenter()[1]).toBeGreaterThan(79.5);
    d.dispose();
  });
  it("turns circles, rectangles, polygons with holes and multi-polygons into geofences", () => {
    const circle = geofencesFromShape("Zone", { kind: "circle", center: [28.6, 77.2], radius: 100 });
    expect(circle).toEqual([{ id: "Zone", shape: { type: "circle", center: [28.6, 77.2], radius: 100 } }]);
    expect(geofencesFromShape("R", { kind: "rectangle", a: [28, 77], b: [29, 78] })[0]!.shape).toMatchObject({ type: "polygon" });
    expect(geofencesFromShape("P", { kind: "polygon", ring: [[0, 0], [0, 1], [1, 1]], holes: [[[0.2, 0.2], [0.2, 0.4], [0.4, 0.4]]] })[0]!.shape).toMatchObject({ holes: [[[0.2, 0.2], [0.2, 0.4], [0.4, 0.4]]] });
    const mp = geofencesFromShape("M", { kind: "multipolygon", polygons: [{ ring: [[0, 0], [0, 1], [1, 1]] }, { ring: [[5, 5], [5, 6], [6, 6]] }] });
    expect(mp.map((f) => f.id)).toEqual(["M (part 1)", "M (part 2)"]);
    expect(geofencesFromShape("L", { kind: "line", path: [[0, 0], [1, 1]] })).toEqual([]);
  });
  it("adds them to a service once, and says why when it cannot", () => {
    const service = new TrackingService({ staleAfterMs: 0 });
    const shape = { kind: "circle", center: [28.6, 77.2], radius: 100 } as const;
    expect(addGeofencesFromShape(service, "Depot", shape).added).toEqual(["Depot"]);
    expect(service.listGeofences()[0]).toMatchObject({ id: "Depot", hysteresis: 30, confirm: 2 });
    expect(addGeofencesFromShape(service, "Depot", shape)).toMatchObject({ added: [], taken: "Depot" });
    expect(addGeofencesFromShape(service, "Line", { kind: "line", path: [[0, 0], [1, 1]] }).reason).toMatch(/areas/);
    service.dispose();
  });
});

describe("directions control", () => {
  const route = (km: number) => ({ distance: km * 1000, duration: km * 90, geometry: [[28.6, 77.2], [28.7, 77.3]] as [number, number][], steps: [{ instruction: "Head north", distance: 500, location: [28.61, 77.21] as [number, number], maneuver: "depart" }], waypoints: [], summary: "Ring Road" });
  const router = (): Router & { calls: unknown[][] } => { const calls: unknown[][] = []; return { calls, route: async (pts, o) => { calls.push([pts, o?.mode]); return [route(pts.length + 5)] as never; } }; };
  it("sets two points, draws pins and the route, follows a drag, swaps and clears", async () => {
    const m = make(); const r = router();
    const dir = createDirectionsControl(m, { router: r }); const routes: number[] = [];
    dir.on("route", (x) => routes.push(x.distance));
    dir.setStart([28.6, 77.2]); expect(r.calls).toHaveLength(0); expect(m.features.get("dir-start")).toBeDefined();
    dir.setEnd([28.7, 77.3]); await wait(); expect(routes).toHaveLength(1); expect(dir.route?.summary).toBe("Ring Road");
    expect(m.surface!.container.querySelector(".tuimap-dir-summary")?.textContent).toContain("Ring Road");
    expect(m.surface!.container.querySelectorAll(".tuimap-dir-steps li")).toHaveLength(1);
    m.features.update("dir-end", { geometry: { type: "Point", coordinates: [77.4, 28.8] } });
    dir.setMode("walking"); await wait(); expect(r.calls.at(-1)![1]).toBe("walking");
    dir.swap(); expect(dir.start).toEqual([28.7, 77.3]); await wait();
    dir.clear(); expect(m.features.get("dir-start")).toBeUndefined(); expect(dir.route).toBeNull();
    dir.destroy(); expect(m.surface!.container.querySelector(".tuimap-dir")).toBeNull();
  });
  it("picks points from clicks on the map, can run without any UI, and reports a failing router", async () => {
    const m = make();
    const errors: string[] = [];
    const dir = createDirectionsControl(m, { ui: false, router: { route: async () => { throw new Error("no road"); } } });
    dir.on("error", (e) => errors.push(e.message));
    dir.pick("start"); expect(m.surface!.container.style.cursor).toBe("crosshair");
    dir.setStart([28.6, 77.2]); dir.setEnd([28.7, 77.3]); await wait(); expect(errors).toEqual(["no road"]);
    expect(m.surface!.container.querySelector(".tuimap-dir")).toBeNull();
    dir.destroy();
  });
  it("can sit inside your own element", () => {
    const m = make(); const host = document.createElement("div"); document.body.append(host);
    const dir = createDirectionsControl(m, { router: router(), mount: host });
    expect(host.querySelector(".tuimap-dir.tuimap-dir--embedded")).not.toBeNull(); dir.destroy(); expect(host.querySelector(".tuimap-dir")).toBeNull();
  });
});

describe("control slots", () => {
  it("keeps every control in its own slot when another is shown or hidden", () => {
    const m = make();
    const fs = createFullscreenControl(m, { position: "top-right" }), loc = createLocateControl(m, { position: "top-right" }), bm = createBasemapControl(m, { position: "top-right", options: [{ id: "a", label: "A", tiles: "osm" }] });
    const stack = () => m.surface!.container.querySelector(".tuimap-ctrl-stack--top-right")!;
    const orders = [fs.element, loc.element, bm.element].map((e) => Number(e.style.order));
    expect(orders).toEqual([...orders].sort((a, b) => a - b)); expect(new Set(orders).size).toBe(3);
    fs.setVisible(false);
    expect(fs.element.getAttribute("data-hidden")).toBe("space"); expect(fs.visible).toBe(false);
    expect(stack().children).toHaveLength(3);
    expect(fs.element.hasAttribute("inert")).toBe(true);
    fs.setVisible(false, { keepSpace: false }); expect(fs.element.getAttribute("data-hidden")).toBe("gone");
    fs.setVisible(true); expect(fs.element.hasAttribute("data-hidden")).toBe(false); expect(fs.visible).toBe(true);
    loc.setVisible(false); expect(loc.visible).toBe(false); bm.setVisible(false); expect(bm.visible).toBe(false);
    const sc = createSearchControl(m, { geocoder: { search: async () => [] } }); sc.setVisible(false); expect(sc.visible).toBe(false);
    const el = document.createElement("div"); setControlVisible(el, false); expect(el.getAttribute("data-hidden")).toBe("space");
  });
});
