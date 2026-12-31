import { afterEach, describe, expect, it, vi } from "vitest";
import { createMap, type TantuMap } from "../src/index.js";
import { TrackingLayer, TrackingService, TrackPlayback, WebSocketTransport, normalizePosition, type TrackingPosition } from "../src/tracking/index.js";
import { distance, destination } from "../src/geo/index.js";

const T0 = 1_700_000_000_000;
const fix = (id: string, lat: number, lng: number, t: number, extra: Partial<TrackingPosition> = {}) => ({ id, latitude: lat, longitude: lng, timestamp: T0 + t, ...extra });
let clock = 1_000_000;
const svc = (o = {}) => new TrackingService({ staleAfterMs: 0, now: () => clock, ...o });

describe("normalizePosition", () => {
  it("accepts aliases, ISO and second timestamps and normalizes heading", () => {
    const r = normalizePosition({ id: 7, lat: 10, lon: 20, timestamp: "2024-01-01T00:00:00Z", heading: -90, speed: 3 });
    expect(r).toMatchObject({ ok: true, position: { id: "7", latitude: 10, longitude: 20, heading: 270, speed: 3, timestamp: Date.parse("2024-01-01T00:00:00Z") } });
    expect((normalizePosition({ id: "a", lat: 1, lng: 1, timestamp: 1_700_000_000 }) as { position: TrackingPosition }).position.timestamp).toBe(1_700_000_000_000);
  });
  it("rejects bad input with a reason", () => {
    for (const bad of [null, {}, { id: "a" }, { id: "a", lat: 91, lng: 0, timestamp: 1e12 }, { id: "a", lat: NaN, lng: 0, timestamp: 1e12 }, { id: "a", lat: 1, lng: 1 }, { id: "a", lat: 1, lng: 1, timestamp: 1e12, speed: -1 }]) {
      expect(normalizePosition(bad).ok).toBe(false);
    }
  });
});

describe("TrackingService", () => {
  it("keeps latest state, orders by timestamp and rejects duplicates and old fixes", () => {
    const s = svc();
    const rejected: string[] = [];
    s.on("rejected", (e) => rejected.push(e.reason));
    expect(s.ingest(fix("a", 1, 1, 2000)).ok).toBe(true);
    expect(s.ingest(fix("a", 2, 2, 3000)).ok).toBe(true);
    expect(s.ingest(fix("a", 9, 9, 2500))).toMatchObject({ ok: false, reason: "out-of-order" });
    expect(s.ingest(fix("a", 9, 9, 3000))).toMatchObject({ ok: false, reason: "duplicate" });
    expect(s.ingest({ nope: 1 })).toMatchObject({ ok: false, reason: "invalid" });
    expect(s.get("a")!.latest.latitude).toBe(2);
    expect(rejected).toEqual(["out-of-order", "duplicate", "invalid"]);
  });
  it("bounds history by count and retention", () => {
    const s = svc({ historyLimit: 3 });
    for (let i = 1; i <= 10; i++) s.ingest(fix("a", i, i, i * 1000));
    expect(s.history("a").map((p) => p.timestamp - T0)).toEqual([8000, 9000, 10000]);
    expect(s.history("a", { from: T0 + 9000 })).toHaveLength(2);
    const r = svc({ retentionMs: 2500 });
    for (let i = 1; i <= 10; i++) r.ingest(fix("a", i, i, i * 1000));
    expect(r.history("a").map((p) => p.timestamp - T0)).toEqual([8000, 9000, 10000]);
    expect(svc({ historyLimit: 0 }).ingest(fix("a", 1, 1, 1000)).ok).toBe(true);
  });
  it("derives idle/moving, goes offline when quiet and comes back online", () => {
    const s = svc({ staleAfterMs: 10_000 });
    const events: string[] = [];
    s.on("stale", (e) => events.push(`stale:${e.id}`)); s.on("online", (e) => events.push(`online:${e.id}`));
    s.ingest(fix("a", 1, 1, 1000, { speed: 0 }));
    expect(s.get("a")!.status).toBe("idle");
    s.ingest(fix("a", 1.1, 1, 2000, { speed: 10 }));
    expect(s.get("a")!.status).toBe("moving");
    clock += 9_000; s.checkStale(); expect(s.get("a")!.status).toBe("moving");
    clock += 2_000; s.checkStale(); s.checkStale();
    expect(s.get("a")!.status).toBe("offline");
    s.ingest(fix("a", 1.2, 1, 3000, { speed: 10 }));
    expect(s.get("a")!.status).toBe("moving");
    expect(events).toEqual(["stale:a", "online:a"]);
    s.dispose();
  });
  it("filters GPS jitter but still counts the asset as alive", () => {
    const s = svc({ minMoveMeters: 20, staleAfterMs: 10_000 });
    s.ingest(fix("a", 10, 10, 1000));
    const near = destination([10, 10], 90, 5);
    expect(s.ingest(fix("a", near[0], near[1], 2000))).toMatchObject({ ok: false, reason: "jitter" });
    expect(s.get("a")!.latest.timestamp).toBe(T0 + 1000);
    s.dispose();
  });
  it("removes assets and cleans their geofence state", () => {
    const s = svc();
    s.addGeofence({ id: "g", shape: { type: "circle", center: [0, 0], radius: 1000 } });
    s.ingest(fix("a", 0, 0, 1000));
    expect(s.assetsInside("g")).toEqual(["a"]);
    s.remove("a");
    expect(s.list()).toEqual([]);
    expect(s.assetsInside("g")).toEqual([]);
  });
});

describe("geofences", () => {
  const center: [number, number] = [28.6, 77.2];
  const at = (m: number) => destination(center, 90, m);
  const run = (positions: number[], opts: { hysteresis?: number; confirm?: number } = {}) => {
    const s = svc();
    const log: string[] = [];
    s.on("geofence:enter", (e) => log.push(e.initial ? "enter*" : "enter")); s.on("geofence:exit", () => log.push("exit"));
    s.addGeofence({ id: "g", shape: { type: "circle", center, radius: 100 }, ...opts });
    positions.forEach((m, i) => { const p = at(m); s.ingest(fix("a", p[0], p[1], 1000 + i * 1000)); });
    return log;
  };
  it("fires enter and exit once each after the confirm count", () => {
    expect(run([300, 300, 50, 50, 50, 300, 300, 300])).toEqual(["enter", "exit"].map((x) => x)); // 300 first is outside: no initial event
  });
  it("reports a first fix that is already inside as an initial enter", () => {
    expect(run([20, 20, 400, 400])).toEqual(["enter*", "exit"]);
  });
  it("ignores a single stray fix (debounce) and edge jitter (hysteresis)", () => {
    expect(run([300, 50, 300, 300, 50, 300])).toEqual([]);
    expect(run([20, 20, 104, 98, 106, 99, 105, 97], { hysteresis: 15 })).toEqual(["enter*"]);
  });
  it("supports polygons and picks up assets already tracked when a fence is added", () => {
    const s = svc();
    s.ingest(fix("a", 0.5, 0.5, 1000));
    const log: string[] = [];
    s.on("geofence:enter", (e) => log.push(`${e.assetId}@${e.geofenceId}`));
    s.addGeofence({ id: "box", shape: { type: "polygon", ring: [[0, 0], [0, 1], [1, 1], [1, 0]] } });
    expect(log).toEqual(["a@box"]);
    expect(() => s.addGeofence({ id: "box", shape: { type: "circle", center: [0, 0], radius: 1 } })).toThrow(/exists/);
    expect(() => s.addGeofence({ id: "bad", shape: { type: "circle", center: [0, 0], radius: 0 } })).toThrow();
  });
});

describe("TrackPlayback", () => {
  const track = [fix("v", 0, 0, 0, { heading: 350 }), fix("v", 0, 1, 10_000, { heading: 10 }), fix("v", 0, 1, 1_000_000, { heading: 10 }), fix("v", 0, 2, 1_010_000, { heading: 10 })];
  it("interpolates position and takes the short way round for heading", () => {
    const p = new TrackPlayback(track, { maxGapMs: 5000 });
    const f = p.at(2500);
    expect(f.position.longitude).toBeCloseTo(0.5, 6);
    expect(f.position.heading).toBeCloseTo(0, 5); // 350 -> 10 through north
  });
  it("shortens long gaps and reaches the end", () => {
    const p = new TrackPlayback(track, { maxGapMs: 5000 });
    expect(p.duration).toBe(15_000); // each 5 s: the 10 s, 990 s and 10 s gaps are capped
    const ends = vi.fn(), frames = vi.fn();
    p.on("end", ends); p.on("frame", frames);
    p.tick(12_000); expect(p.progress).toBeCloseTo(0.8);
    p.tick(20_000);
    expect(ends).toHaveBeenCalledTimes(1);
    expect(frames).toHaveBeenLastCalledWith(expect.objectContaining({ progress: 1 }));
    expect(p.playing).toBe(false);
  });
  it("scales with speed, seeks and loops", () => {
    const p = new TrackPlayback(track, { speed: 2, loop: true, maxGapMs: 5000 });
    p.tick(1000);
    expect(p.time).toBe(2000);
    p.seek(0.5);
    expect(p.time).toBe(7_500);
    p.tick(20_000); // 7.5k + 40k wraps past 15k
    expect(p.time).toBeLessThan(15_000);
    expect(() => p.setSpeed(0)).toThrow();
    expect(() => new TrackPlayback([])).toThrow();
  });
});

describe("WebSocketTransport", () => {
  class FakeSocket {
    static all: FakeSocket[] = [];
    onopen: (() => void) | null = null; onclose: (() => void) | null = null; onerror: (() => void) | null = null; onmessage: ((e: { data: string }) => void) | null = null;
    closed = false;
    constructor(public url: string) { FakeSocket.all.push(this); }
    close() { this.closed = true; }
  }
  const make = (extra = {}) => new WebSocketTransport({ url: "ws://x", WebSocket: FakeSocket as never, random: () => 0.5, backoff: { initial: 10, factor: 2, max: 40, maxAttempts: 3 }, ...extra });
  afterEach(() => { FakeSocket.all = []; vi.useRealTimers(); });

  it("delivers single objects and arrays, and reports bad messages", async () => {
    const t = make();
    const items: unknown[][] = [], errors: string[] = [];
    t.on("positions", (e) => items.push(e.items)); t.on("error", (e) => errors.push(e.message));
    t.connect();
    await Promise.resolve();
    const s = FakeSocket.all[0]!;
    s.onopen!();
    s.onmessage!({ data: '{"id":"a"}' }); s.onmessage!({ data: '[{"id":"b"},{"id":"c"}]' }); s.onmessage!({ data: "not json" });
    expect(items).toEqual([[{ id: "a" }], [{ id: "b" }, { id: "c" }]]);
    expect(errors[0]).toMatch(/bad message/);
    t.close();
    expect(s.closed).toBe(true);
  });
  it("reconnects with capped backoff, resets after a successful open, and gives up", async () => {
    vi.useFakeTimers();
    const t = make();
    const states: string[] = [], delays: number[] = [];
    t.on("state", (e) => { states.push(e.state); if (e.delayMs !== undefined) delays.push(e.delayMs); });
    t.connect();
    await vi.advanceTimersByTimeAsync(0);
    FakeSocket.all[0]!.onclose!();
    await vi.advanceTimersByTimeAsync(10);
    FakeSocket.all[1]!.onclose!();
    await vi.advanceTimersByTimeAsync(20);
    FakeSocket.all[2]!.onclose!();
    await vi.advanceTimersByTimeAsync(40);
    FakeSocket.all[3]!.onclose!();
    await vi.advanceTimersByTimeAsync(1000);
    expect(delays).toEqual([10, 20, 40]);
    expect(states.at(-1)).toBe("failed");
    expect(FakeSocket.all).toHaveLength(4);
  });
  it("feeds a tracking service and re-reads the URL on every connect", async () => {
    const urls = vi.fn(() => "ws://token");
    const t = make({ url: urls });
    const s = svc();
    t.pipeTo(s);
    t.connect();
    await Promise.resolve(); await Promise.resolve();
    FakeSocket.all[0]!.onopen!();
    FakeSocket.all[0]!.onmessage!({ data: JSON.stringify([fix("a", 1, 1, 5000)]) });
    expect(s.get("a")).toBeDefined();
    expect(urls).toHaveBeenCalledTimes(1);
    t.close();
  });
});

describe("TrackingLayer", () => {
  let map: TantuMap | undefined;
  afterEach(() => { map?.destroy(); map = undefined; document.body.innerHTML = ""; });
  function sized(w = 600, h = 500) {
    const el = document.createElement("div");
    Object.defineProperty(el, "clientWidth", { value: w, configurable: true });
    Object.defineProperty(el, "clientHeight", { value: h, configurable: true });
    el.getBoundingClientRect = () => ({ left: 0, top: 0, right: w, bottom: h, width: w, height: h, x: 0, y: 0, toJSON() {} });
    document.body.append(el);
    return el;
  }
  const tx = (m: HTMLElement) => parseFloat(/translate\(([-\d.]+)px/.exec(m.style.transform)![1]!);

  it("shows assets with heading and status, glides between fixes, and removes them", () => {
    const el = sized();
    map = createMap({ container: el, center: [28.6, 77.2], zoom: 12 });
    const s = svc();
    const layer = new TrackingLayer(map, s, { animationMs: 1000 });
    s.ingest(fix("v1", 28.6, 77.2, 1000, { heading: 90, speed: 10 }));
    layer.frame(performance.now());
    const v = el.querySelector<HTMLElement>(".tuimap-vehicle")!;
    expect(v.classList.contains("tuimap-vehicle--moving")).toBe(true);
    expect(tx(v)).toBeCloseTo(300, 0);
    expect(v.querySelector<HTMLElement>(".tuimap-vehicle-arrow")!.style.transform).toContain("rotate(90");
    s.ingest(fix("v1", 28.6, 77.21, 2000, { heading: 90, speed: 10 }));
    const t0 = performance.now();
    layer.frame(t0 + 500);
    const mid = tx(v);
    layer.frame(t0 + 5000);
    const end = tx(v);
    expect(mid).toBeGreaterThan(300);
    expect(end).toBeGreaterThan(mid);
    expect(layer.getDisplayPosition("v1")![1]).toBeCloseTo(77.21, 5);
    s.remove("v1");
    expect(el.querySelector(".tuimap-vehicle")).toBeNull();
    layer.dispose();
    expect(el.querySelector(".tuimap-track-layer")).toBeNull();
  });
  it("derives heading from movement when none is reported", () => {
    const el = sized();
    map = createMap({ container: el, center: [28.6, 77.2], zoom: 12 });
    const s = svc();
    const layer = new TrackingLayer(map, s, { interpolate: false });
    s.ingest(fix("v1", 28.6, 77.2, 1000));
    s.ingest(fix("v1", 28.7, 77.2, 2000)); // due north
    layer.frame(performance.now());
    expect(el.querySelector<HTMLElement>(".tuimap-vehicle-arrow")!.style.transform).toMatch(/rotate\((0|359\.\d)/);
  });
  it("selects with a card of text-only details, follows, and stops following on drag", () => {
    const el = sized();
    map = createMap({ container: el, center: [28.6, 77.2], zoom: 12 });
    const s = svc();
    const layer = new TrackingLayer(map, s);
    s.ingest(fix("<b>v1</b>", 28.6, 77.2, 1000, { speed: 10, heading: 45 }));
    const sel = vi.fn(), fol = vi.fn();
    layer.on("select", sel); layer.on("follow", fol);
    el.querySelector<HTMLElement>(".tuimap-vehicle")!.click();
    const card = el.querySelector<HTMLElement>(".tuimap-track-card")!;
    expect(card.hidden).toBe(false);
    expect(card.textContent).toContain("<b>v1</b>");
    expect(card.querySelector("b")).toBeNull();
    expect(card.textContent).toContain("36 km/h");
    card.querySelector<HTMLElement>(".tuimap-track-card-follow")!.click();
    expect(layer.followingId).toBe("<b>v1</b>");
    const down = new MouseEvent("pointerdown", { bubbles: true, button: 0, clientX: 10, clientY: 10 });
    el.dispatchEvent(down);
    expect(layer.followingId).toBeNull();
    expect(fol).toHaveBeenCalledTimes(2);
    el.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    expect(layer.selectedId).toBeNull();
    expect(sel).toHaveBeenCalledTimes(2);
  });
  it("marks assets offline and draws geofences, highlighting occupied ones", () => {
    const el = sized();
    map = createMap({ container: el, center: [28.6, 77.2], zoom: 13 });
    const s = svc({ staleAfterMs: 10_000 });
    const layer = new TrackingLayer(map, s);
    s.addGeofence({ id: "depot", shape: { type: "circle", center: [28.6, 77.2], radius: 500 } });
    s.ingest(fix("v1", 28.6, 77.2, 1000, { speed: 5 }));
    layer.frame(performance.now());
    expect(el.querySelector(".tuimap-geofence--occupied")).not.toBeNull();
    clock += 20_000; s.checkStale();
    expect(el.querySelector(".tuimap-vehicle--offline")).not.toBeNull();
    s.removeGeofence("depot");
    layer.frame(performance.now());
    expect(el.querySelector(".tuimap-geofence")).toBeNull();
    s.dispose();
  });
  it("cleans up when the map is destroyed", () => {
    const el = sized();
    map = createMap({ container: el, center: [0, 0], zoom: 3 });
    const s = svc();
    new TrackingLayer(map, s);
    map.destroy();
    s.ingest(fix("a", 1, 1, 1000)); // must not throw
    expect(distance([0, 0], [0, 0])).toBe(0);
  });
});

describe("geofences with holes", () => {
  it("an asset inside a hole is outside the geofence", () => {
    const s = new TrackingService({ staleAfterMs: 0, now: () => 0 });
    const log: string[] = [];
    s.on("geofence:enter", (e) => log.push(`enter ${e.assetId}`)); s.on("geofence:exit", (e) => log.push(`exit ${e.assetId}`));
    s.addGeofence({ id: "donut", confirm: 1, hysteresis: 0, shape: { type: "polygon", ring: [[0, 0], [0, 10], [10, 10], [10, 0]], holes: [[[4, 4], [4, 6], [6, 6], [6, 4]]] } });
    s.ingest(fix("a", 1, 1, 1000));      // in the ring
    s.ingest(fix("a", 5, 5, 2000));      // in the hole
    s.ingest(fix("b", 5, 5, 1000));      // starts in the hole
    expect(log).toEqual(["enter a", "exit a"]);
    expect(s.assetsInside("donut")).toEqual([]);
    s.dispose();
  });
});
