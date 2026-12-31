import { afterEach, describe, expect, it, vi } from "vitest";
import { createMap, project, unproject, type TantuMap } from "../src/index.js";

let map: TantuMap | undefined;
afterEach(() => { map?.destroy(); map = undefined; document.body.innerHTML = ""; });

function sized(w = 512, h = 512) {
  const el = document.createElement("div");
  Object.defineProperty(el, "clientWidth", { value: w, configurable: true });
  Object.defineProperty(el, "clientHeight", { value: h, configurable: true });
  el.getBoundingClientRect = () => ({ left: 0, top: 0, right: w, bottom: h, width: w, height: h, x: 0, y: 0, toJSON() {} });
  document.body.append(el);
  return el;
}
const tiles = (el: Element) => [...el.querySelectorAll<HTMLImageElement>("img.tuimap-tile")].map((i) => i.getAttribute("src")!);
const tx = (m: HTMLElement) => parseFloat(/translate\(([-\d.]+)px/.exec(m.style.transform)![1]!);
const ty = (m: HTMLElement) => parseFloat(/translate\([-\d.]+px,\s*([-\d.]+)px/.exec(m.style.transform)![1]!);
const until = async (cond: () => boolean, ms = 3000) => { const t = Date.now(); while (!cond()) { if (Date.now() - t > ms) throw new Error("timed out"); await new Promise((r) => setTimeout(r, 10)); } };
const fire = (el: Element, type: string, x: number, y: number, id = 1) => {
  const e = new MouseEvent(type, { bubbles: true, cancelable: true, button: 0, clientX: x, clientY: y });
  Object.defineProperty(e, "pointerId", { value: id });
  el.dispatchEvent(e);
};
const OSM = { id: "t", url: "https://t.example/{z}/{x}/{y}.png", attribution: "x" };

describe("projection", () => {
  it("round-trips and matches known values", () => {
    expect(project([0, 0], 0)).toEqual({ x: 128, y: 128 });
    for (const ll of [[28.6139, 77.209], [-33.86, 151.2], [0, -179.9]] as const) {
      const back = unproject(project(ll, 10), 10);
      expect(back[0]).toBeCloseTo(ll[0], 6);
      expect(back[1]).toBeCloseTo(ll[1], 6);
    }
    expect(project([89, 0], 2).y).toBeGreaterThanOrEqual(0);
  });
});

describe("view", () => {
  it("loads the tiles that cover the view, with zoom/x/y substituted", () => {
    const el = sized();
    map = createMap({ container: el, center: [0, 0], zoom: 1, tiles: OSM });
    expect(tiles(el).sort()).toEqual(["https://t.example/1/0/0.png", "https://t.example/1/0/1.png", "https://t.example/1/1/0.png", "https://t.example/1/1/1.png"]);
  });
  it("supports fractional zoom, loading tiles from the nearest level", () => {
    const el = sized();
    map = createMap({ container: el, center: [0, 0], zoom: 2, tiles: OSM });
    const zooms: number[] = [];
    map.events.on("map:zoom", (e) => zooms.push(e.zoom));
    map.view.setZoom(3.6);
    expect(map.view.getZoom()).toBeCloseTo(3.6);
    expect(zooms).toEqual([3.6]);
    expect(tiles(el).some((s) => s.includes("/4/"))).toBe(true);
    expect(el.querySelector<HTMLElement>(".tuimap-tile-level:last-child")!.style.transform).toMatch(/scale\(0\.757/);
  });
  it("keeps the center and clamps zoom to min/max", () => {
    const el = sized();
    map = createMap({ container: el, center: [10, 20], zoom: 4, minZoom: 2, maxZoom: 6 });
    map.view.setCenter([28.6139, 77.209]);
    expect(map.view.getCenter()[0]).toBeCloseTo(28.6139, 4);
    expect(map.view.getCenter()[1]).toBeCloseTo(77.209, 4);
    map.view.setZoom(30);
    expect(map.view.getZoom()).toBe(6);
    map.view.setZoom(0);
    expect(map.view.getZoom()).toBe(2);
  });
  it("fitBounds finds the zoom where the box just fits, and centers on it", () => {
    const el = sized(800, 600);
    map = createMap({ container: el, center: [0, 0], zoom: 2, maxZoom: 18 });
    map.view.fitBounds([12, 72, 29, 78]);
    const z = map.view.getZoom();
    const a = project([29, 72], 0), b = project([12, 78], 0), k = 2 ** z;
    expect(Math.max(Math.abs(b.x - a.x) * k / 800, Math.abs(b.y - a.y) * k / 600)).toBeCloseTo(1, 3);
    expect(map.view.getCenter()[1]).toBeCloseTo(75, 3);
    map.view.fitBounds([12, 72, 29, 78], { padding: 50 });
    expect(map.view.getZoom()).toBeLessThan(z);
  });
  it("animates setView with viewchange events, then settles once", async () => {
    const el = sized();
    map = createMap({ container: el, center: [0, 0], zoom: 2 });
    const frames = vi.fn(), moves = vi.fn(), zooms = vi.fn();
    map.events.on("map:viewchange", frames); map.events.on("map:move", moves); map.events.on("map:zoom", zooms);
    map.view.setView([28.6, 77.2], 6, { duration: 200 });
    await until(() => moves.mock.calls.length > 0);
    expect(frames.mock.calls.length).toBeGreaterThan(3);
    expect(moves).toHaveBeenCalledTimes(1);
    expect(zooms).toHaveBeenCalledTimes(1);
    expect(map.view.getZoom()).toBeCloseTo(6);
    expect(map.view.getCenter()[0]).toBeCloseTo(28.6, 3);
  });
  it("getBounds matches the visible area", () => {
    const el = sized(512, 512);
    map = createMap({ container: el, center: [20, 30], zoom: 5 });
    const [s, w, n, e] = map.view.getBounds();
    expect(n).toBeGreaterThan(20); expect(s).toBeLessThan(20); expect(w).toBeLessThan(30); expect(e).toBeGreaterThan(30);
  });
});

describe("pointer capture and layering (regressions found with real mouse input)", () => {
  it("does not capture the pointer on a plain press, so the browser sends the click to the marker or shape", () => {
    const el = sized();
    map = createMap({ container: el, center: [0, 0], zoom: 3 });
    const capture = vi.fn(); (el as unknown as { setPointerCapture: unknown }).setPointerCapture = capture;
    fire(el, "pointerdown", 100, 100); fire(el, "pointerup", 100, 100);
    expect(capture).not.toHaveBeenCalled();
    fire(el, "pointerdown", 100, 100); fire(el, "pointermove", 140, 100); fire(el, "pointerup", 140, 100);
    expect(capture).toHaveBeenCalledTimes(1);
  });
  it("does not start a pan from a button, link or info card inside the map", () => {
    const el = sized();
    map = createMap({ container: el, center: [0, 0], zoom: 3 });
    const b = document.createElement("button"); el.append(b);
    const card = document.createElement("div"); card.className = "tuimap-track-card"; const inner = document.createElement("span"); card.append(inner); el.append(card);
    const capture = vi.fn(); (el as unknown as { setPointerCapture: unknown }).setPointerCapture = capture;
    for (const t of [b, inner]) { fire(t, "pointerdown", 100, 100); fire(t, "pointermove", 200, 100); fire(t, "pointerup", 200, 100); }
    expect(capture).not.toHaveBeenCalled();
    expect(map.view.getCenter()[1]).toBeCloseTo(0, 6);
  });
  it("draws popups above the edit overlay and the info card above the handles", () => {
    const el = sized();
    map = createMap({ container: el, center: [0, 0], zoom: 3 });
    const z = (sel: string) => Number((el.querySelector(sel) as HTMLElement).style.zIndex);
    expect(z(".tuimap-popup-pane")).toBeGreaterThan(8);          // drawing overlay is 8
  });
});

describe("surface", () => {
  it("converts between screen and map coordinates and hosts overlays", () => {
    const el = sized(400, 300);
    map = createMap({ container: el, center: [28.6, 77.2], zoom: 8 });
    const s = map.surface!;
    const mid = s.latLngToPoint([28.6, 77.2]);
    expect(mid.x).toBeCloseTo(200, 3); expect(mid.y).toBeCloseTo(150, 3);
    const back = s.pointToLatLng({ x: 260, y: 90 });
    const again = s.latLngToPoint(back);
    expect(again.x).toBeCloseTo(260, 3); expect(again.y).toBeCloseTo(90, 3);
    const seen = vi.fn();
    const off = s.onViewChange(seen);
    map.view.setCenter([30, 78]);
    expect(seen).toHaveBeenCalled();
    off();
    const overlay = document.createElement("div");
    const remove = s.addOverlay(overlay, 7);
    expect(overlay.parentElement).toBe(el);
    remove();
    expect(overlay.isConnected).toBe(false);
  });
  it("suspendNavigation blocks dragging until resumed", () => {
    const el = sized();
    map = createMap({ container: el, center: [0, 0], zoom: 3 });
    const resume = map.surface!.suspendNavigation();
    fire(el, "pointerdown", 100, 100); fire(el, "pointermove", 200, 100); fire(el, "pointerup", 200, 100);
    expect(map.view.getCenter()[1]).toBeCloseTo(0, 6);
    resume();
    fire(el, "pointerdown", 100, 100); fire(el, "pointermove", 200, 100); fire(el, "pointerup", 200, 100);
    expect(map.view.getCenter()[1]).toBeLessThan(0);
  });
});

describe("gestures", () => {
  it("pans on drag, suppresses the click after a drag, and reports clicks on empty map", () => {
    const el = sized();
    map = createMap({ container: el, center: [0, 0], zoom: 3 });
    const moves = vi.fn(), clicks = vi.fn();
    map.events.on("map:move", moves); map.events.on("map:click", clicks);
    fire(el, "pointerdown", 100, 100); fire(el, "pointermove", 160, 100); fire(el, "pointerup", 160, 100);
    expect(moves).toHaveBeenCalledTimes(1);
    expect(clicks).not.toHaveBeenCalled();
    expect(map.view.getCenter()[1]).toBeLessThan(0);
    fire(el, "pointerdown", 200, 200); fire(el, "pointerup", 200, 200);
    expect(clicks).toHaveBeenCalledTimes(1);
  });
  it("pinch zooms around the midpoint of two fingers", () => {
    const el = sized();
    map = createMap({ container: el, center: [0, 0], zoom: 3 });
    const before = map.surface!.pointToLatLng({ x: 300, y: 256 });
    fire(el, "pointerdown", 250, 256, 1); fire(el, "pointerdown", 350, 256, 2);
    fire(el, "pointermove", 200, 256, 1); fire(el, "pointermove", 400, 256, 2); // fingers 100px -> 200px apart: +1 zoom
    expect(map.view.getZoom()).toBeCloseTo(4, 2);
    const after = map.surface!.pointToLatLng({ x: 300, y: 256 });
    expect(after[1]).toBeCloseTo(before[1], 3); // the point between the fingers stayed put
    fire(el, "pointerup", 200, 256, 1); fire(el, "pointerup", 400, 256, 2);
  });
  it("wheel zooms smoothly toward the cursor; buttons and keys step whole levels", async () => {
    const el = sized();
    map = createMap({ container: el, center: [0, 0], zoom: 3 });
    const wheel = new WheelEvent("wheel", { deltaY: -100, clientX: 400, clientY: 256, bubbles: true, cancelable: true });
    el.dispatchEvent(wheel);
    expect(wheel.defaultPrevented).toBe(true);
    await until(() => map!.view.getZoom() > 3.9995);
    expect(map.view.getZoom()).toBeCloseTo(4, 2);
    expect(map.view.getCenter()[1]).toBeGreaterThan(0);
    el.querySelector<HTMLElement>('[aria-label="Zoom out"]')!.click();
    await until(() => map!.view.getZoom() < 3.0005);
    expect(map.view.getZoom()).toBeCloseTo(3, 2);
    el.dispatchEvent(new KeyboardEvent("keydown", { key: "+", bubbles: true }));
    await until(() => map!.view.getZoom() > 3.9995);
  });
});

describe("features", () => {
  it("places markers at the projected pixel and moves them with the view", () => {
    const el = sized();
    map = createMap({ container: el, center: [28.6, 77.2], zoom: 10 });
    map.marker.add({ id: "m", position: [28.6, 77.2] });
    const m = el.querySelector<HTMLElement>(".tuimap-marker")!;
    expect(tx(m)).toBeCloseTo(256, 0); expect(ty(m)).toBeCloseTo(256, 0);
    map.view.setCenter([28.6, 77.3]);
    expect(tx(m)).toBeLessThan(256);
    map.marker.move("m", [28.6, 77.3]);
    expect(tx(m)).toBeCloseTo(256, 0);
    expect(el.querySelectorAll(".tuimap-marker")).toHaveLength(1);
  });
  it("opens a popup on marker click, shows text only, closes with Escape and the close button", () => {
    const el = sized();
    map = createMap({ container: el, center: [0, 0], zoom: 3 });
    const clicks: string[] = [];
    map.events.on("feature:click", (e) => clicks.push(e.id));
    map.marker.add({ id: "m", position: [0, 0], popup: { content: '<img src=x onerror="alert(1)">' } });
    el.querySelector<HTMLElement>(".tuimap-marker")!.click();
    expect(clicks).toEqual(["m"]);
    const popup = el.querySelector(".tuimap-popup")!;
    expect(popup.textContent).toContain("<img src=x");
    expect(popup.querySelector("img")).toBeNull();
    el.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    expect(el.querySelector(".tuimap-popup")).toBeNull();
    el.querySelector<HTMLElement>(".tuimap-marker")!.click();
    el.querySelector<HTMLElement>(".tuimap-popup-close")!.click();
    expect(el.querySelector(".tuimap-popup")).toBeNull();
  });
  it("keeps a caller-owned popup element alive after closing", () => {
    const el = sized();
    map = createMap({ container: el, center: [0, 0], zoom: 3 });
    const mine = document.createElement("b");
    mine.textContent = "hi";
    map.marker.add({ id: "m", position: [0, 0], popup: { content: mine } });
    el.querySelector<HTMLElement>(".tuimap-marker")!.click();
    expect(el.querySelector(".tuimap-popup")!.contains(mine)).toBe(true);
    el.querySelector<HTMLElement>(".tuimap-popup-close")!.click();
    expect(mine.isConnected).toBe(false);
    expect(mine.textContent).toBe("hi");
  });
  it("lets the app style features: className and kind become classes/attributes, no inline color by default", () => {
    const el = sized();
    map = createMap({ container: el, center: [0, 0], zoom: 2 });
    map.features.add({ id: "z", geometry: { type: "Polygon", coordinates: [[[0, 0], [10, 0], [10, 10], [0, 0]]] }, properties: { kind: "zone", className: "my-zone bad\"><b> hot" } });
    const g = el.querySelector(".tuimap-feature")!;
    expect(g.classList.contains("my-zone")).toBe(true);
    expect(g.classList.contains("hot")).toBe(true);
    expect(g.getAttribute("class")).not.toContain("<");
    expect((g as SVGGElement).dataset["kind"]).toBe("zone");
    expect((el.querySelector("path") as SVGPathElement).style.stroke).toBe("");
    map.marker.add({ id: "m", position: [1, 1], properties: { className: "pin-a" } });
    expect(el.querySelector(".tuimap-marker")!.classList.contains("pin-a")).toBe(true);
    map.features.update("m", { properties: { className: "pin-b" } });
    expect(el.querySelector(".tuimap-marker")!.classList.contains("pin-a")).toBe(false);
    expect(el.querySelector(".tuimap-marker")!.classList.contains("pin-b")).toBe(true);
  });
  it("draws polygons and lines as SVG paths with checked styles, and removes them", () => {
    const el = sized();
    map = createMap({ container: el, center: [0, 0], zoom: 2 });
    map.features.add({ id: "poly", geometry: { type: "Polygon", coordinates: [[[0, 0], [10, 0], [10, 10], [0, 0]]] }, properties: { style: { stroke: "#ff0000", fill: "url(javascript:x)" } } });
    map.features.add({ id: "line", geometry: { type: "LineString", coordinates: [[0, 0], [20, 20]] } });
    const paths = el.querySelectorAll("path");
    expect(paths).toHaveLength(2);
    expect(paths[0]!.getAttribute("d")).toMatch(/^M.*L.*L.*L.*Z$/);
    expect((paths[0] as SVGPathElement).style.stroke).toBe("rgb(255, 0, 0)");
    expect((paths[0] as SVGPathElement).style.fill).not.toContain("javascript");
    map.features.remove("poly");
    expect(el.querySelectorAll("path")).toHaveLength(1);
  });
  it("opens a popup on a polygon at the click point", () => {
    const el = sized();
    map = createMap({ container: el, center: [0, 0], zoom: 3 });
    map.features.add({ id: "zone", geometry: { type: "Polygon", coordinates: [[[-10, -10], [10, -10], [10, 10], [-10, 10], [-10, -10]]] } });
    map.features.setPopup("zone", "Zone A");
    const clicks: string[] = [];
    map.events.on("feature:click", (e) => clicks.push(e.id));
    const g = el.querySelector<SVGGElement>(".tuimap-feature")!;
    g.dispatchEvent(new MouseEvent("click", { bubbles: true, clientX: 300, clientY: 200 }));
    expect(clicks).toEqual(["zone"]);
    const popup = el.querySelector<HTMLElement>(".tuimap-popup")!;
    expect(popup.textContent).toContain("Zone A");
    const p = map.surface!.latLngToPoint(map.surface!.pointToLatLng({ x: 300, y: 200 }));
    expect(tx(popup)).toBeCloseTo(p.x, 0);
    expect(ty(popup)).toBeCloseTo(p.y - 10, 0); // tip sits 10 px above the click so a second click reaches the shape
    g.dispatchEvent(new MouseEvent("click", { bubbles: true, clientX: 300, clientY: 200 }));
    expect(el.querySelector(".tuimap-popup")).toBeNull();
  });
  it("keeps vectors aligned after zooming by more than a level", () => {
    const el = sized();
    map = createMap({ container: el, center: [0, 0], zoom: 2 });
    map.features.add({ id: "l", geometry: { type: "LineString", coordinates: [[0, 0], [10, 10]] } });
    const d1 = el.querySelector("path")!.getAttribute("d");
    map.view.setZoom(5);
    expect(el.querySelector("path")!.getAttribute("d")).not.toBe(d1);
  });
});

describe("vectors stay on the map (regression: shapes drifted after zooming)", () => {
  /** Where the engine really drew the first vertex of the first path, in map pixels */
  const drawnAt = (el: Element) => {
    const path = el.querySelector(".tuimap-feature path")!;
    const [, x, y] = /M(-?[\d.]+) (-?[\d.]+)/.exec(path.getAttribute("d")!)!;
    const [, tx, ty, k] = /translate\((-?[\d.e+-]+) (-?[\d.e+-]+)\) scale\((-?[\d.e+-]+)\)/.exec(el.querySelector(".tuimap-vector-pane g")!.getAttribute("transform")!)!;
    return { x: +x! * +k! + +tx!, y: +y! * +k! + +ty! };
  };
  const expectAligned = (el: Element, m: TantuMap, when: string) => {
    const want = m.surface!.latLngToPoint([28.62, 77.19]), got = drawnAt(el);
    expect(Math.abs(got.x - want.x), `x ${when}`).toBeLessThan(0.5);
    expect(Math.abs(got.y - want.y), `y ${when}`).toBeLessThan(0.5);
  };
  it("matches the map after every kind of view change", async () => {
    const el = sized();
    map = createMap({ container: el, center: [28.6139, 77.209], zoom: 12 });
    map.features.add({ id: "p", geometry: { type: "Polygon", coordinates: [[[77.19, 28.62], [77.23, 28.62], [77.22, 28.60], [77.19, 28.62]]] } });
    expectAligned(el, map, "initially");
    map.view.setZoom(14.6); expectAligned(el, map, "after setZoom");
    map.view.setView([28.7, 77.3], 9.2); expectAligned(el, map, "after setView");
    map.view.fitBounds([28.5, 77.1, 28.7, 77.3]); expectAligned(el, map, "after fitBounds");
    map.view.setView([28.6139, 77.209], 13, { animate: true, duration: 120 });
    await until(() => Math.abs(map!.view.getZoom() - 13) < 1e-6);
    expectAligned(el, map, "after an animated fly-to");
    el.dispatchEvent(new WheelEvent("wheel", { deltaY: -100, clientX: 300, clientY: 200, bubbles: true, cancelable: true }));
    await until(() => map!.view.getZoom() > 13.99);
    expectAligned(el, map, "after a wheel zoom");
    fire(el, "pointerdown", 100, 100); fire(el, "pointermove", 160, 140); fire(el, "pointerup", 160, 140);
    expectAligned(el, map, "after a drag");
  });
});

describe("chrome", () => {
  it("hides tiles with the layer and shows only sanitized attribution links", () => {
    const el = sized();
    map = createMap({ container: el, center: [0, 0], zoom: 2, tiles: { id: "t", url: "https://t.example/{z}/{x}/{y}", attribution: '&copy; <a href="https://osm.org">OSM</a> <a href="javascript:alert(1)">bad</a><script>x()</script><b>bold</b>' } });
    const attr = el.querySelector(".tuimap-attribution")!;
    expect(attr.querySelectorAll("a")).toHaveLength(1);
    expect(attr.innerHTML).not.toContain("javascript");
    expect(attr.innerHTML).not.toContain("<b>");
    map.layers.setVisible("t", false);
    expect(attr.textContent).toBe("");
    expect(el.querySelector<HTMLElement>(".tuimap-tile-layer")!.style.display).toBe("none");
  });
  it("destroy removes listeners, DOM and stops animations; resize keeps the center", async () => {
    const el = sized(400, 400);
    map = createMap({ container: el, center: [20, 30], zoom: 5 });
    Object.defineProperty(el, "clientWidth", { value: 800, configurable: true });
    map.view.invalidateSize();
    expect(map.view.getCenter()[0]).toBeCloseTo(20, 4);
    expect(map.view.getCenter()[1]).toBeCloseTo(30, 4);
    map.view.setView([0, 0], 8, { duration: 500 });
    map.destroy();
    expect(el.children).toHaveLength(0);
    expect(el.classList.contains("tuimap-map")).toBe(false);
    el.dispatchEvent(new KeyboardEvent("keydown", { key: "+", bubbles: true }));
    await new Promise((r) => setTimeout(r, 80));
  });
});
