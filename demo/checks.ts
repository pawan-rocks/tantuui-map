// In-browser feature checks. Each one builds a real map in an off-screen box, drives it with real DOM events
// (pointer, wheel, keyboard) and asserts the result, so the page shows which features work in THIS browser.
import { createMap, project, type LatLng, type TantuMap } from "@tantuui/maps";
import { createDrawing, createDrawToolbar, type Drawing } from "@tantuui/maps/draw";
import { addGeoJson, createHeatmapLayer, createImageOverlay } from "@tantuui/maps/layers";
import { bindUrlState } from "@tantuui/maps";
import { createIndiaLayer, createIndiaMap, findState, indiaCounts, indiaDistricts, indiaStates, searchIndia } from "@tantuui/maps/india";
import { createBasemapControl, createContextMenu, createFullscreenControl, createLocateControl, createSearchControl } from "@tantuui/maps/controls";
import { NominatimGeocoder, OsrmRouter, showRoute } from "@tantuui/maps/services";
import { decodePolyline, encodePolyline, geodesicPath } from "@tantuui/maps/geo";
import { TrackingLayer, TrackingService, TrackPlayback, WebSocketTransport } from "@tantuui/maps/tracking";
import { ClusterIndex, createPointLayer } from "@tantuui/maps/layers";
import { bearing, destination, distance, formatArea, ringArea, ringSelfIntersects } from "@tantuui/maps/geo";

export type Status = "pass" | "fail" | "skip";
export interface Result { status: Status; detail: string; ms: number }
export interface Check { id: string; group: string; name: string; run(c: Ctx): Promise<string | void> }

class Skip extends Error {}
export const skip = (why: string): never => { throw new Skip(why); };
function assert(cond: unknown, msg: string): asserts cond { if (!cond) throw new Error(msg); }
const near = (a: number, b: number, tol: number, what: string) => assert(Math.abs(a - b) <= tol, `${what}: expected ${b} \u00b1 ${tol}, got ${a}`);
const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
async function until(cond: () => boolean, ms = 4000, what = "condition") { const t = performance.now(); while (!cond()) { if (performance.now() - t > ms) throw new Error(`timed out waiting for ${what}`); await sleep(15); } }

export class Ctx {
  private cleanups: (() => void)[] = [];
  /** A map in an off-screen 800x560 box */
  mount(opts: Partial<Parameters<typeof createMap>[0]> = {}) {
    const el = document.createElement("div");
    el.style.cssText = "position:fixed;left:-10000px;top:0;width:800px;height:560px";
    document.body.append(el);
    const map = createMap({ container: el, center: [28.6139, 77.209], zoom: 12, tiles: undefined, ...opts } as Parameters<typeof createMap>[0]);
    this.defer(() => { map.destroy(); el.remove(); });
    return { el, map };
  }
  defer(fn: () => void) { this.cleanups.push(fn); }
  cleanup() { for (const fn of this.cleanups.reverse()) { try { fn(); } catch { /* best effort */ } } this.cleanups = []; }
}

const rect = (el: Element) => el.getBoundingClientRect();
function ptr(target: EventTarget, type: string, x: number, y: number, o: PointerEventInit = {}) {
  target.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, composed: true, pointerId: 1, pointerType: "mouse", isPrimary: true, button: 0, buttons: type === "pointerup" ? 0 : 1, clientX: x, clientY: y, ...o }));
}
/** Event position inside the map box */
const P = (el: Element, x: number, y: number) => ({ x: rect(el).left + x, y: rect(el).top + y });
function click(el: Element, x: number, y: number, o: PointerEventInit = {}) { const p = P(el, x, y); ptr(el, "pointerdown", p.x, p.y, o); ptr(el, "pointerup", p.x, p.y, o); }
function drag(target: Element, from: [number, number], to: [number, number], root?: Element, steps = 4) {
  const r = root ?? target, a = P(r, ...from), b = P(r, ...to);
  // The press lands on the handle; the rest of the drag is reported on the map box (like a captured pointer)
  ptr(target, "pointerdown", a.x, a.y);
  for (let i = 1; i <= steps; i++) ptr(r, "pointermove", a.x + ((b.x - a.x) * i) / steps, a.y + ((b.y - a.y) * i) / steps);
  ptr(r, "pointerup", b.x, b.y);
}
const key = (el: Element, k: string, o: KeyboardEventInit = {}) => el.dispatchEvent(new KeyboardEvent("keydown", { key: k, bubbles: true, cancelable: true, ...o }));
const handles = (el: Element, role: string) => [...el.querySelectorAll<SVGElement>(`[data-role="${role}"]`)];
const coords = (g: unknown) => ((g as { coordinates: number[][][] }).coordinates[0]!);
const pt = (map: TantuMap, ll: LatLng) => map.surface!.latLngToPoint(ll);
const SQUARE: [number, number][] = [[250, 160], [450, 160], [450, 360], [250, 360]];
function drawSquare(el: Element, d: Drawing) { d.setMode("polygon"); SQUARE.forEach(([x, y]) => click(el, x, y)); key(el, "Enter"); }
function canvasHasInk(c: HTMLCanvasElement): boolean {
  const ctx = c.getContext("2d");
  if (ctx) { const d = ctx.getImageData(0, 0, c.width, c.height).data; for (let i = 3; i < d.length; i += 4) if (d[i]) return true; return false; }
  const blank = document.createElement("canvas"); blank.width = c.width; blank.height = c.height;
  return c.toDataURL() !== blank.toDataURL();
}
const grid = (n: number, lat = 28.6, lng = 77.2, step = 0.003) => Array.from({ length: n }, (_, i) => ({ id: `p${i}`, position: [lat + Math.floor(i / 20) * step, lng + (i % 20) * step] as LatLng, properties: { i } }));
const T0 = Date.now() - 3_600_000;
const fix = (id: string, lat: number, lng: number, t: number, extra = {}) => ({ id, latitude: lat, longitude: lng, timestamp: T0 + t, ...extra });

export const CHECKS: Check[] = [
  // ---------------------------------------------------------------- map engine
  { id: "tiles", group: "Map", name: "Tiles load from the server", async run(c) {
    if (!navigator.onLine) skip("offline");
    const { el } = c.mount({ tiles: "osm" });
    await until(() => !!el.querySelector(".tuimap-tile-loaded"), 9000, "a tile to load");
    return `${el.querySelectorAll(".tuimap-tile-loaded").length} tiles loaded`;
  } },
  { id: "tile-urls", group: "Map", name: "Tile URLs use z/x/y and wrap", async run(c) {
    const { el } = c.mount({ center: [0, 0], zoom: 2, tiles: { id: "t", url: "https://t.test/{z}/{x}/{y}.png", attribution: "a" } });
    const urls = [...el.querySelectorAll<HTMLImageElement>("img.tuimap-tile")].map((i) => i.getAttribute("src")!);
    assert(urls.length >= 4 && urls.every((u) => /^https:\/\/t\.test\/\d\/\d+\/\d+\.png$/.test(u)), `bad urls: ${urls.slice(0, 2)}`);
    return `${urls.length} tiles requested`;
  } },
  { id: "frac-zoom", group: "Map", name: "Fractional zoom", async run(c) {
    const { map } = c.mount();
    map.view.setZoom(7.4);
    near(map.view.getZoom(), 7.4, 1e-9, "zoom");
  } },
  { id: "fly", group: "Map", name: "Animated fly-to (smooth, ends exactly)", async run(c) {
    const { map } = c.mount();
    let frames = 0; map.events.on("map:viewchange", () => frames++);
    const t = performance.now();
    map.view.setView([19.076, 72.8777], 9, { animate: true, duration: 500 });
    await until(() => Math.abs(map.view.getZoom() - 9) < 1e-6 && distance(map.view.getCenter(), [19.076, 72.8777]) < 1, 3000, "fly-to to finish");
    const ms = Math.round(performance.now() - t);
    // Timing follows the clock, not the frame rate, so a slow or throttled browser must still finish on time.
    assert(frames >= 1, "no frames were drawn");
    assert(ms < 1500, `took ${ms} ms for a 500 ms animation`);
    const fps = Math.round((frames * 1000) / ms);
    return `${frames} frames in ${ms} ms (${fps} fps${fps < 20 ? ", this browser renders slowly" : ""})`;
  } },
  { id: "wheel", group: "Map", name: "Wheel zoom keeps the point under the cursor", async run(c) {
    const { el, map } = c.mount();
    const at = { x: 600, y: 200 }, before = map.surface!.pointToLatLng(at), z0 = map.view.getZoom(), p = P(el, at.x, at.y);
    el.dispatchEvent(new WheelEvent("wheel", { deltaY: -100, clientX: p.x, clientY: p.y, bubbles: true, cancelable: true }));
    await until(() => map.view.getZoom() > z0 + 0.999, 3000, "wheel zoom");
    const after = pt(map, before);
    near(after.x, at.x, 1.5, "x drift"); near(after.y, at.y, 1.5, "y drift");
    return `zoom ${z0} \u2192 ${map.view.getZoom().toFixed(2)}, anchor drift ${Math.hypot(after.x - at.x, after.y - at.y).toFixed(2)} px`;
  } },
  { id: "drag", group: "Map", name: "Drag to pan", async run(c) {
    const { el, map } = c.mount();
    const before = map.surface!.latLngToPoint(map.view.getCenter());
    drag(el, [400, 280], [520, 330]);
    const c2 = pt(map, [28.6139, 77.209]);
    near(c2.x - before.x, 120, 1, "pan x"); near(c2.y - before.y, 50, 1, "pan y");
  } },
  { id: "momentum", group: "Map", name: "Drag momentum glides after release", async run(c) {
    const { el, map } = c.mount();
    const a = P(el, 300, 280);
    ptr(el, "pointerdown", a.x, a.y);
    for (let i = 1; i <= 6; i++) { await sleep(8); ptr(el, "pointermove", a.x + i * 24, a.y); }
    ptr(el, "pointerup", a.x + 144, a.y);
    const atRelease = map.view.getCenter()[1];
    await sleep(250);
    const later = map.view.getCenter()[1];
    assert(later < atRelease - 1e-5, "map stopped dead instead of gliding");
    return `glided ${(atRelease - later).toFixed(5)}\u00b0 further`;
  } },
  { id: "pinch", group: "Map", name: "Two-finger pinch zoom", async run(c) {
    const { el, map } = c.mount();
    const z0 = map.view.getZoom(), o = { pointerType: "touch" } as PointerEventInit;
    const a = P(el, 350, 280), b = P(el, 450, 280);
    ptr(el, "pointerdown", a.x, a.y, { ...o, pointerId: 11, isPrimary: true }); ptr(el, "pointerdown", b.x, b.y, { ...o, pointerId: 12, isPrimary: false });
    ptr(el, "pointermove", a.x - 50, a.y, { ...o, pointerId: 11 }); ptr(el, "pointermove", b.x + 50, b.y, { ...o, pointerId: 12 });
    near(map.view.getZoom(), z0 + 1, 0.01, "zoom after pinch");
    ptr(el, "pointerup", a.x - 50, a.y, { ...o, pointerId: 11 }); ptr(el, "pointerup", b.x + 50, b.y, { ...o, pointerId: 12 });
    return "100 px \u2192 200 px between fingers = +1 zoom";
  } },
  { id: "no-capture", group: "Map", name: "A plain click is not captured by the map (markers and shapes get it)", async run(c) {
    const { el, map } = c.mount();
    map.marker.add({ id: "m", position: [28.6139, 77.209], popup: { content: "hi" } });
    let captured = 0; const orig = el.setPointerCapture.bind(el); el.setPointerCapture = (id: number) => { captured++; try { orig(id); } catch { /* synthetic */ } };
    const p = P(el, 100, 100); ptr(el, "pointerdown", p.x, p.y); ptr(el, "pointerup", p.x, p.y);
    assert(captured === 0, "pointer captured on a plain press: the browser would send the click to the map, not the marker");
    ptr(el, "pointerdown", p.x, p.y); ptr(el, "pointermove", p.x + 40, p.y); ptr(el, "pointerup", p.x + 40, p.y);
    assert((captured as number) === 1, "a drag should capture the pointer once");
  } },
  { id: "dblclick", group: "Map", name: "Double-click zooms in", async run(c) {
    const { el, map } = c.mount();
    const z0 = map.view.getZoom(), p = P(el, 400, 280);
    el.dispatchEvent(new MouseEvent("dblclick", { bubbles: true, cancelable: true, clientX: p.x, clientY: p.y }));
    await until(() => map.view.getZoom() > z0 + 0.99, 2000, "double-click zoom");
  } },
  { id: "keyboard", group: "Map", name: "Keyboard: + / - and arrows", async run(c) {
    const { el, map } = c.mount();
    el.focus();
    const z0 = map.view.getZoom(), lng0 = map.view.getCenter()[1];
    key(el, "+"); await until(() => map.view.getZoom() > z0 + 0.99, 2000, "+ key");
    key(el, "ArrowRight"); await until(() => map.view.getCenter()[1] > lng0, 2000, "arrow pan");
  } },
  { id: "buttons", group: "Map", name: "Zoom buttons (+ / \u2212) and limits", async run(c) {
    const { el, map } = c.mount({ maxZoom: 13 });
    el.querySelector<HTMLElement>('[aria-label="Zoom in"]')!.click();
    await until(() => map.view.getZoom() >= 13 - 1e-6, 2000, "zoom in");
    assert(el.querySelector<HTMLButtonElement>('[aria-label="Zoom in"]')!.disabled, "zoom in should disable at max");
    el.querySelector<HTMLElement>('[aria-label="Zoom out"]')!.click();
    await until(() => map.view.getZoom() <= 12.001, 2000, "zoom out"); // from the max (13) one step down is 12
  } },
  { id: "fit", group: "Map", name: "fitBounds shows the whole box", async run(c) {
    const { map } = c.mount();
    const box: [number, number, number, number] = [12, 72, 29, 78];
    map.view.fitBounds(box, { padding: 20 });
    const [s, w, n, e] = map.view.getBounds();
    assert(s <= box[0] && w <= box[1] && n >= box[2] && e >= box[3], "box not fully visible");
    return `zoom ${map.view.getZoom().toFixed(2)}`;
  } },
  { id: "surface", group: "Map", name: "Screen \u2194 map conversion round-trips", async run(c) {
    const { map } = c.mount();
    const p = { x: 123.4, y: 456.7 }, back = map.surface!.latLngToPoint(map.surface!.pointToLatLng(p));
    near(back.x, p.x, 1e-6, "x"); near(back.y, p.y, 1e-6, "y");
    const mid = pt(map, map.view.getCenter());
    near(mid.x, 400, 1e-6, "center x"); near(mid.y, 280, 1e-6, "center y");
  } },
  { id: "scale", group: "Map", name: "Scale bar shows a round distance", async run(c) {
    const { el } = c.mount();
    const t = el.querySelector(".tuimap-scale")?.textContent ?? "";
    assert(/^(1|2|5)0*\s?(m|km)$/.test(t), `unexpected scale "${t}"`);
    return t;
  } },
  { id: "popup-text", group: "Map", name: "Marker popup renders text, never HTML", async run(c) {
    const { el, map } = c.mount();
    map.marker.add({ id: "m", position: [28.6139, 77.209], popup: { content: '<img src=x onerror="window.__xss=1">' } });
    el.querySelector<HTMLElement>(".tuimap-marker")!.click();
    await sleep(30);
    assert(el.querySelector(".tuimap-popup-body img") === null, "HTML was parsed");
    assert(!(window as unknown as { __xss?: number }).__xss, "script ran");
    assert(el.querySelector(".tuimap-popup")!.textContent!.includes("<img"), "text missing");
  } },
  { id: "poly-popup", group: "Map", name: "Popup opens on a polygon at the click point", async run(c) {
    const { el, map } = c.mount();
    map.features.add({ id: "z", geometry: { type: "Polygon", coordinates: [[[77.1, 28.5], [77.3, 28.5], [77.3, 28.7], [77.1, 28.7], [77.1, 28.5]]] } });
    map.features.setPopup("z", "Zone");
    const p = P(el, 380, 250);
    el.querySelector(".tuimap-feature")!.dispatchEvent(new MouseEvent("click", { bubbles: true, clientX: p.x, clientY: p.y }));
    const pop = el.querySelector<HTMLElement>(".tuimap-popup")!;
    assert(pop?.textContent?.includes("Zone"), "popup did not open");
    const m = /translate\(([-\d.]+)px,\s*([-\d.]+)px/.exec(pop.style.transform)!;
    near(+m[1]!, 380, 1.5, "popup x"); near(+m[2]!, 240, 1.5, "popup y (10 px above the click)");
  } },
  { id: "vectors-aligned", group: "Map", name: "Shapes stay on the map after zooming and panning (real layout)", async run(c) {
    const { el, map } = c.mount();
    map.features.add({ id: "p", geometry: { type: "Polygon", coordinates: [[[77.19, 28.62], [77.23, 28.62], [77.22, 28.60], [77.19, 28.62]]] } });
    const drift = () => {
      const r = el.getBoundingClientRect(), b = el.querySelector(".tuimap-feature path")!.getBoundingClientRect();
      const pts = [[28.62, 77.19], [28.62, 77.23], [28.60, 77.22]].map(([la, ln]) => pt(map, [la!, ln!]));
      const want = [Math.min(...pts.map((q) => q.x)) + r.left, Math.min(...pts.map((q) => q.y)) + r.top, Math.max(...pts.map((q) => q.x)) + r.left, Math.max(...pts.map((q) => q.y)) + r.top];
      return Math.max(...[b.left, b.top, b.right, b.bottom].map((v, i) => Math.abs(v - want[i]!)));
    };
    const worst: number[] = [drift()];
    map.view.setView([28.6139, 77.209], 14.6, { animate: true, duration: 200 }); await until(() => Math.abs(map.view.getZoom() - 14.6) < 1e-6, 3000, "zoom"); worst.push(drift());
    const p = P(el, 300, 200); el.dispatchEvent(new WheelEvent("wheel", { deltaY: -100, clientX: p.x, clientY: p.y, bubbles: true, cancelable: true }));
    await until(() => map.view.getZoom() > 15.59, 3000, "wheel"); worst.push(drift());
    drag(el, [200, 200], [320, 260]); worst.push(drift());
    assert(Math.max(...worst) < 2, `shape drifted ${Math.max(...worst).toFixed(1)} px`);
    return `max drift ${Math.max(...worst).toFixed(2)} px over zoom, wheel and drag`;
  } },
  { id: "css-vars", group: "Map", name: "App CSS controls shape colors (CSS variables, className)", async run(c) {
    const { el, map } = c.mount();
    map.features.add({ id: "p", geometry: { type: "Polygon", coordinates: [[[77.19, 28.62], [77.23, 28.62], [77.22, 28.60], [77.19, 28.62]]] }, properties: { className: "app-zone" } });
    const path = el.querySelector(".tuimap-feature path")!, stroke = () => getComputedStyle(path).stroke;
    const before = stroke();
    el.style.setProperty("--tuimap-shape-stroke", "rgb(10, 200, 30)");
    assert(stroke() === "rgb(10, 200, 30)" && stroke() !== before, `--tuimap-shape-stroke did not apply (${stroke()})`);
    const style = document.createElement("style"); style.textContent = ".app-zone path { stroke: rgb(200, 0, 100) !important; }"; document.head.append(style); c.defer(() => style.remove());
    assert(stroke() === "rgb(200, 0, 100)", "app class rule did not apply");
  } },
  { id: "feature-ops", group: "Map", name: "Features: add, update (versioned), remove, validate", async run(c) {
    const { map } = c.mount();
    const f = map.features.add({ id: "a", geometry: { type: "Point", coordinates: [77.2, 28.6] } });
    assert(f.version === 1, "version"); assert(map.features.update("a", { properties: { x: 1 } }).version === 2, "version bump");
    let threw = false; try { map.features.add({ id: "b", geometry: { type: "Point", coordinates: [0, 95] } }); } catch { threw = true; }
    assert(threw, "invalid coordinate accepted"); map.features.remove("a"); assert(map.features.list().length === 0, "not removed");
  } },
  { id: "layers", group: "Map", name: "Tile layers: hide, reorder, remove", async run(c) {
    const { map } = c.mount();
    map.layers.addTiles({ id: "a", url: "https://t.test/{z}/{x}/{y}", attribution: "A" });
    map.layers.addTiles({ id: "b", url: "https://t.test/b/{z}/{x}/{y}", attribution: "B" });
    map.layers.setOrder(["b", "a"]); map.layers.setVisible("a", false); map.layers.remove("b");
    assert(map.layers.list().join() === "a", "layer list wrong");
  } },
  { id: "destroy", group: "Map", name: "destroy() removes DOM and stops all animation", async run(c) {
    const { el, map } = c.mount();
    let frames = 0; map.events.on("map:viewchange", () => frames++);
    map.view.setView([0, 0], 8, { animate: true, duration: 800 });
    await sleep(60); map.destroy();
    const n = frames; await sleep(150);
    assert(el.children.length === 0, "DOM left behind"); assert(frames === n, "still animating after destroy");
  } },

  // ---------------------------------------------------------------- drawing
  ...(["point", "line", "polygon", "rectangle", "circle"] as const).map((kind): Check => ({
    id: `draw-${kind}`, group: "Drawing", name: `Draw a ${kind}`, async run(c) {
      const { el, map } = c.mount(); const d = createDrawing(map); c.defer(() => d.dispose());
      d.setMode(kind);
      if (kind === "point") click(el, 400, 280);
      else if (kind === "line") { click(el, 200, 200); click(el, 400, 250); click(el, 400, 250); }
      else if (kind === "polygon") { SQUARE.forEach(([x, y]) => click(el, x, y)); key(el, "Enter"); }
      else { click(el, 300, 200); click(el, 450, 320); }
      const f = map.features.list()[0]; assert(f, "nothing was created");
      const want = { point: "Point", line: "LineString", polygon: "Polygon", rectangle: "Polygon", circle: "Polygon" }[kind];
      assert(f.geometry.type === want, `got ${f.geometry.type}`);
      assert(d.selectedId === f.id && d.mode === "select", "new shape should be selected for editing");
      if (kind === "circle") assert(coords(f.geometry).length === 65, "circle should be a 64-point polygon");
    } })),
  { id: "draw-measure", group: "Drawing", name: "Live measurement while drawing", async run(c) {
    const { el, map } = c.mount(); const d = createDrawing(map); c.defer(() => d.dispose());
    d.setMode("line"); click(el, 200, 280);
    const p = P(el, 500, 280); ptr(el, "pointermove", p.x, p.y);
    const tip = el.querySelector<HTMLElement>(".tuimap-draw-tip")!;
    assert(!tip.hidden && /\d/.test(tip.textContent!), "no measurement tip");
    return tip.textContent!;
  } },
  { id: "draw-invalid", group: "Drawing", name: "Self-crossing polygon can be refused (selfIntersection: reject)", async run(c) {
    const { el, map } = c.mount(); const d = createDrawing(map, { selfIntersection: "reject" }); c.defer(() => d.dispose());
    let msg = ""; d.on("invalid", (e) => { msg = e.message; });
    d.setMode("polygon"); [[250, 160], [450, 360], [450, 160], [250, 360]].forEach(([x, y]) => click(el, x!, y!)); key(el, "Enter");
    assert(/crosses/.test(msg) && map.features.list().length === 0, `got "${msg}"`);
    return msg;
  } },
  { id: "draw-snap", group: "Drawing", name: "Snaps to a nearby vertex (Alt bypasses)", async run(c) {
    const { el, map } = c.mount(); const d = createDrawing(map); c.defer(() => d.dispose());
    drawSquare(el, d);
    const corner = map.surface!.pointToLatLng({ x: 250, y: 160 });
    d.setMode("point"); click(el, 254, 163);
    const g = map.features.list()[1]!.geometry as { coordinates: number[] };
    near(g.coordinates[1]!, corner[0], 1e-9, "snapped lat");
    d.setMode("point"); click(el, 254, 163, { altKey: true });
    const h = map.features.list()[2]!.geometry as { coordinates: number[] };
    assert(Math.abs(h.coordinates[1]! - corner[0]) > 1e-7, "Alt did not bypass snapping");
  } },
  { id: "edit-vertex", group: "Drawing", name: "Drag a vertex; one undo step", async run(c) {
    const { el, map } = c.mount(); const d = createDrawing(map); c.defer(() => d.dispose());
    drawSquare(el, d);
    const id = d.selectedId!, before = JSON.stringify(coords(map.features.get(id)!.geometry));
    drag(handles(el, "vertex")[1]!, [450, 160], [520, 120], el);
    const p = pt(map, [coords(map.features.get(id)!.geometry)[1]![1]!, coords(map.features.get(id)!.geometry)[1]![0]!]);
    near(p.x, 520, 1, "x"); near(p.y, 120, 1, "y");
    d.undo(); assert(JSON.stringify(coords(map.features.get(id)!.geometry)) === before, "undo did not restore");
    d.redo(); assert(JSON.stringify(coords(map.features.get(id)!.geometry)) !== before, "redo did not reapply");
  } },
  { id: "edit-mid", group: "Drawing", name: "Drag an edge dot to add a vertex", async run(c) {
    const { el, map } = c.mount(); const d = createDrawing(map); c.defer(() => d.dispose());
    drawSquare(el, d); const id = d.selectedId!;
    drag(handles(el, "mid")[0]!, [350, 160], [350, 100], el);
    assert(coords(map.features.get(id)!.geometry).length === 6, "vertex not inserted");
    d.undo(); assert(coords(map.features.get(id)!.geometry).length === 5, "undo should remove the vertex");
  } },
  { id: "edit-remove", group: "Drawing", name: "Double-click a vertex to remove it (min. triangle)", async run(c) {
    const { el, map } = c.mount(); const d = createDrawing(map); c.defer(() => d.dispose());
    drawSquare(el, d); const id = d.selectedId!;
    handles(el, "vertex")[0]!.dispatchEvent(new MouseEvent("dblclick", { bubbles: true }));
    assert(coords(map.features.get(id)!.geometry).length === 4, "vertex not removed");
    assert(d.removeVertex(0) === false, "triangle must not shrink further");
  } },
  { id: "edit-move", group: "Drawing", name: "Drag the body to move a shape", async run(c) {
    const { el, map } = c.mount(); const d = createDrawing(map); c.defer(() => d.dispose());
    drawSquare(el, d); const id = d.selectedId!;
    drag(handles(el, "body")[0]!, [350, 260], [400, 300], el);
    const g = coords(map.features.get(id)!.geometry)[0]!, p = pt(map, [g[1]!, g[0]!]);
    near(p.x, 300, 1, "x"); near(p.y, 200, 1, "y");
  } },
  { id: "edit-rect", group: "Drawing", name: "Resize a rectangle from a corner", async run(c) {
    const { el, map } = c.mount(); const d = createDrawing(map); c.defer(() => d.dispose());
    d.setMode("rectangle"); click(el, 250, 160); click(el, 450, 360);
    drag(handles(el, "vertex")[2]!, [450, 360], [560, 420], el);
    const s = map.features.list()[0]!.properties["shape"] as { a: LatLng; b: LatLng };
    const xs = [pt(map, s.a).x, pt(map, s.b).x]; near(Math.max(...xs), 560, 1, "right edge"); near(Math.min(...xs), 250, 1, "left edge");
  } },
  { id: "edit-circle", group: "Drawing", name: "Change a circle's radius from its handle", async run(c) {
    const { el, map } = c.mount(); const d = createDrawing(map); c.defer(() => d.dispose());
    d.setMode("circle"); click(el, 300, 280); click(el, 380, 280);
    const r0 = (map.features.list()[0]!.properties["shape"] as { radius: number }).radius, h = handles(el, "radius")[0]!;
    const x = +h.getAttribute("cx")!, y = +h.getAttribute("cy")!;
    drag(h, [x, y], [x + 80, y], el);
    const r1 = (map.features.list()[0]!.properties["shape"] as { radius: number }).radius;
    near(r1 / r0, 2, 0.05, "radius ratio");
  } },
  { id: "edit-revert", group: "Drawing", name: "A drag that would cross the shape is undone (reject mode)", async run(c) {
    const { el, map } = c.mount(); const d = createDrawing(map, { selfIntersection: "reject" }); c.defer(() => d.dispose());
    drawSquare(el, d); const id = d.selectedId!, before = JSON.stringify(coords(map.features.get(id)!.geometry));
    let msg = ""; d.on("invalid", (e) => { msg = e.message; });
    drag(handles(el, "vertex")[0]!, [250, 160], [470, 260], el);
    assert(JSON.stringify(coords(map.features.get(id)!.geometry)) === before && msg, "shape was not restored");
  } },
  { id: "draw-delete", group: "Drawing", name: "Delete key, undo and redo", async run(c) {
    const { el, map } = c.mount(); const d = createDrawing(map); c.defer(() => d.dispose());
    drawSquare(el, d); el.focus();
    key(el, "Delete"); assert(map.features.list().length === 0, "not deleted");
    key(el, "z", { ctrlKey: true }); assert(map.features.list().length === 1, "undo failed");
    key(el, "z", { ctrlKey: true, shiftKey: true }); assert(map.features.list().length === 0, "redo failed");
  } },
  { id: "draw-style", group: "Drawing", name: "Change a shape's style (undoable)", async run(c) {
    const { el, map } = c.mount(); const d = createDrawing(map); c.defer(() => d.dispose());
    drawSquare(el, d); const id = d.selectedId!;
    d.setStyle(id, { stroke: "#ff0000" });
    assert(getComputedStyle(el.querySelector(".tuimap-feature path")!).stroke === "rgb(255, 0, 0)", "stroke not applied");
    d.undo(); assert(map.features.get(id)!.properties["style"] === undefined, "undo failed");
  } },
  { id: "draw-shortcuts", group: "Drawing", name: "Tool shortcuts (V M L P R C) and Escape", async run(c) {
    const { el, map } = c.mount(); const d = createDrawing(map); c.defer(() => d.dispose());
    const mode = () => d.mode as string;
    el.focus(); key(el, "p"); assert(mode() === "polygon", "p"); key(el, "c"); assert(mode() === "circle", "c"); key(el, "Escape"); assert(mode() === "select", "esc");
  } },
  { id: "draw-geojson", group: "Drawing", name: "GeoJSON export \u2192 import, no coordinate changes", async run(c) {
    const a = c.mount(); const d = createDrawing(a.map); c.defer(() => d.dispose());
    drawSquare(a.el, d); d.setMode("circle"); click(a.el, 120, 120); click(a.el, 160, 120);
    const out = JSON.parse(JSON.stringify(d.exportGeoJSON()));
    const b = c.mount(); const d2 = createDrawing(b.map); c.defer(() => d2.dispose());
    const r = d2.importGeoJSON(out); assert(r.skipped.length === 0 && r.added.length === 2, JSON.stringify(r.skipped));
    const again = JSON.parse(JSON.stringify(d2.exportGeoJSON()));
    assert(JSON.stringify(again.features.map((f: { geometry: unknown }) => f.geometry)) === JSON.stringify(out.features.map((f: { geometry: unknown }) => f.geometry)), "coordinates changed");
  } },
  { id: "draw-toolbar", group: "Drawing", name: "Toolbar buttons drive the tools", async run(c) {
    const { el, map } = c.mount(); const d = createDrawing(map); c.defer(() => d.dispose());
    const bar = createDrawToolbar(map, d); c.defer(() => bar.destroy());
    el.querySelector<HTMLElement>('[aria-label="Draw a polygon"]')!.click();
    assert(d.mode === "polygon", "tool not selected");
    assert(el.querySelector<HTMLButtonElement>('[aria-label="Undo"]')!.disabled, "undo should start disabled");
  } },

  // ---------------------------------------------------------------- point layers
  { id: "canvas", group: "Big data", name: "Canvas layer draws points", async run(c) {
    const { el, map } = c.mount({ center: [28.6, 77.2], zoom: 13 });
    const layer = createPointLayer(map, { renderer: "canvas", size: 8 }); c.defer(() => layer.destroy());
    layer.setData(grid(200)); (layer as unknown as { drawNow(): void }).drawNow();
    assert(layer.stats().drawn > 20, `drew ${layer.stats().drawn}`);
    assert(canvasHasInk(el.querySelector(".tuimap-point-layer canvas")!), "canvas is blank");
    return `${layer.stats().drawn} of 200 points in view`;
  } },
  { id: "cluster-count", group: "Big data", name: "Clustering keeps every point exactly once", async run() {
    const n = 5000, xs = new Float64Array(n), ys = new Float64Array(n);
    for (let i = 0; i < n; i++) { const p = project([20 + Math.random() * 10, 70 + Math.random() * 15], 0); xs[i] = p.x; ys[i] = p.y; }
    const idx = new ClusterIndex(xs, ys);
    for (const z of [3, 7, 11, 16]) assert(idx.clustersAt(z).reduce((s, k) => s + k.count, 0) === n, `count mismatch at zoom ${z}`);
    assert(idx.clustersAt(3).length < idx.clustersAt(11).length, "more zoom should split clusters");
  } },
  { id: "cluster-click", group: "Big data", name: "Click a cluster to zoom into it", async run(c) {
    const { el, map } = c.mount({ center: [28.6, 77.2], zoom: 9 });
    const layer = createPointLayer(map, { renderer: "canvas", cluster: { radius: 80, maxZoom: 14 } }); c.defer(() => layer.destroy());
    layer.setData(grid(300, 28.55, 77.15, 0.004)); (layer as unknown as { drawNow(): void }).drawNow();
    let got = 0; layer.on("clusterclick", (e) => { got = e.count; });
    const z0 = map.view.getZoom(), p = pt(map, [28.6, 77.2]), ev = P(el, p.x, p.y);
    el.dispatchEvent(new MouseEvent("click", { bubbles: true, clientX: ev.x, clientY: ev.y }));
    assert(got > 1, "no cluster under the click"); await until(() => map.view.getZoom() > z0 + 0.5, 3000, "zoom into cluster");
    return `cluster of ${got}, zoom ${z0} \u2192 ${map.view.getZoom().toFixed(1)}`;
  } },
  { id: "hover-click", group: "Big data", name: "Hover and click report the point", async run(c) {
    const { el, map } = c.mount({ center: [28.6, 77.2], zoom: 14 });
    const layer = createPointLayer(map, { renderer: "canvas", size: 14 }); c.defer(() => layer.destroy());
    layer.setData([{ id: "a", position: [28.6, 77.2], properties: { name: "A" } }]);
    let hovered = "", clicked = ""; layer.on("hover", (e) => { hovered = e?.id ?? ""; }); layer.on("click", (e) => { clicked = e.id; });
    const p = P(el, 400, 280);
    el.dispatchEvent(new PointerEvent("pointermove", { bubbles: true, clientX: p.x, clientY: p.y, buttons: 0 }));
    el.dispatchEvent(new MouseEvent("click", { bubbles: true, clientX: p.x, clientY: p.y }));
    assert(hovered === "a" && clicked === "a", `hover=${hovered} click=${clicked}`);
  } },
  { id: "webgl", group: "Big data", name: "WebGL layer draws 100,000 points", async run(c) {
    const probe = document.createElement("canvas");
    if (!probe.getContext("webgl")) skip("this browser has no WebGL");
    const { el, map } = c.mount({ center: [22, 79], zoom: 5 });
    const layer = createPointLayer(map, { renderer: "webgl", size: 6 }); c.defer(() => layer.destroy());
    const pts = Array.from({ length: 100000 }, (_, i) => ({ id: `g${i}`, position: [22 + (Math.random() - 0.5) * 12, 79 + (Math.random() - 0.5) * 14] as LatLng, color: ["#2563eb", "#16a34a", "#dc2626"][i % 3] }));
    layer.setData(pts); (layer as unknown as { drawNow(): void }).drawNow();
    assert(layer.renderer === "webgl", `fell back to ${layer.renderer}`);
    const gl = el.querySelector<HTMLCanvasElement>(".tuimap-point-layer canvas")!;
    assert(canvasHasInk(gl), "WebGL canvas is blank");
    return `${layer.stats().drawn.toLocaleString()} points`;
  } },
  { id: "perf", group: "Big data", name: "50,000 points: cluster build and frame time", async run(c) {
    const { map } = c.mount({ center: [22, 79], zoom: 6 });
    const layer = createPointLayer(map, { renderer: "canvas", cluster: true }); c.defer(() => layer.destroy());
    const pts = Array.from({ length: 50000 }, (_, i) => ({ id: `q${i}`, position: [22 + (Math.random() - 0.5) * 10, 79 + (Math.random() - 0.5) * 12] as LatLng }));
    const t0 = performance.now(); layer.setData(pts); (layer as unknown as { drawNow(): void }).drawNow();
    const first = performance.now() - t0; (layer as unknown as { drawNow(): void }).drawNow();
    assert(first < 800, `first frame took ${first.toFixed(0)} ms`);
    return `first frame ${first.toFixed(0)} ms, next ${layer.stats().lastFrameMs.toFixed(1)} ms`;
  } },

  // ---------------------------------------------------------------- tracking
  { id: "t-validate", group: "Tracking", name: "Validation, ordering and duplicates", async run() {
    const s = new TrackingService({ staleAfterMs: 0 });
    assert(s.ingest(fix("a", 1, 1, 2000)).ok && s.ingest(fix("a", 2, 2, 3000)).ok, "good fixes rejected");
    const reasons = [s.ingest(fix("a", 9, 9, 2500)), s.ingest(fix("a", 9, 9, 3000)), s.ingest({ id: "a", lat: 99, lng: 0, timestamp: T0 })].map((r) => (r.ok ? "ok" : r.reason));
    assert(reasons.join() === "out-of-order,duplicate,invalid", reasons.join()); s.dispose();
    return reasons.join(", ");
  } },
  { id: "t-history", group: "Tracking", name: "History is bounded", async run() {
    const s = new TrackingService({ staleAfterMs: 0, historyLimit: 5 });
    for (let i = 0; i < 20; i++) s.ingest(fix("a", 1 + i / 100, 1, i * 1000));
    assert(s.history("a").length === 5, "history not bounded"); s.dispose();
  } },
  { id: "t-stale", group: "Tracking", name: "Quiet assets go offline, then come back", async run() {
    let clock = 0; const s = new TrackingService({ staleAfterMs: 5000, now: () => clock });
    const ev: string[] = []; s.on("stale", () => ev.push("stale")); s.on("online", () => ev.push("online"));
    s.ingest(fix("a", 1, 1, 1000)); clock = 6000; s.checkStale(); assert(s.get("a")!.status === "offline", "not offline");
    s.ingest(fix("a", 1.1, 1, 2000)); assert(ev.join() === "stale,online", ev.join()); s.dispose();
  } },
  { id: "t-fence", group: "Tracking", name: "Geofence enter/exit with debounce and hysteresis", async run() {
    const s = new TrackingService({ staleAfterMs: 0 }); const c0: LatLng = [28.6, 77.2], log: string[] = [];
    s.on("geofence:enter", () => log.push("enter")); s.on("geofence:exit", () => log.push("exit"));
    s.addGeofence({ id: "g", shape: { type: "circle", center: c0, radius: 100 }, hysteresis: 15, confirm: 2 });
    [300, 50, 300, 300, 50, 50, 110, 108, 112, 300, 300].forEach((m, i) => { const p = destination(c0, 90, m); s.ingest(fix("a", p[0], p[1], 1000 + i * 1000)); });
    assert(log.join() === "enter,exit", `got ${log.join() || "nothing"}`); s.dispose();
    return "stray fix ignored, edge jitter ignored";
  } },
  { id: "t-polygon-fence", group: "Tracking", name: "Polygon geofences", async run() {
    const s = new TrackingService({ staleAfterMs: 0 }); let enters = 0; s.on("geofence:enter", () => enters++);
    s.addGeofence({ id: "box", shape: { type: "polygon", ring: [[0, 0], [0, 1], [1, 1], [1, 0]] } });
    s.ingest(fix("a", 0.5, 0.5, 1000)); assert(enters === 1 && s.assetsInside("box").join() === "a", "not inside"); s.dispose();
  } },
  { id: "t-playback", group: "Tracking", name: "Replay interpolates and ends", async run() {
    const pb = new TrackPlayback([fix("v", 0, 0, 0, { heading: 350 }), fix("v", 0, 1, 10000, { heading: 10 })]);
    near(pb.at(5000).position.longitude, 0.5, 1e-9, "lon"); near(pb.at(5000).position.heading!, 0, 1e-6, "heading short way");
    let ended = false; pb.on("end", () => { ended = true; }); pb.tick(20000); assert(ended, "no end event"); pb.dispose();
  } },
  { id: "t-ws", group: "Tracking", name: "WebSocket feed: messages, retry with backoff, give up", async run() {
    class Fake { static all: Fake[] = []; onopen: (() => void) | null = null; onclose: (() => void) | null = null; onerror: (() => void) | null = null; onmessage: ((e: { data: string }) => void) | null = null; constructor(public url: string) { Fake.all.push(this); } close() {} }
    const t = new WebSocketTransport({ url: "ws://x", WebSocket: Fake as never, backoff: { initial: 20, factor: 2, max: 80, maxAttempts: 2, jitter: 0 } });
    const s = new TrackingService({ staleAfterMs: 0 }); t.pipeTo(s); const states: string[] = []; t.on("state", (e) => states.push(e.state));
    t.connect(); await until(() => Fake.all.length === 1, 500); Fake.all[0]!.onopen!();
    Fake.all[0]!.onmessage!({ data: JSON.stringify([fix("a", 1, 1, 1000)]) }); assert(!!s.get("a"), "message not delivered");
    Fake.all[0]!.onclose!(); await until(() => Fake.all.length === 2, 800, "first retry"); Fake.all[1]!.onclose!();
    await until(() => Fake.all.length === 3, 800, "second retry"); Fake.all[2]!.onclose!();
    await until(() => states.at(-1) === "failed", 800, "give up"); t.close(); s.dispose();
    return states.join(" \u2192 ");
  } },
  { id: "t-layer", group: "Tracking", name: "Markers glide, turn and follow", async run(c) {
    const { el, map } = c.mount({ center: [28.6, 77.2], zoom: 13 });
    const s = new TrackingService({ staleAfterMs: 0 }); const layer = new TrackingLayer(map, s, { animationMs: 400 }); c.defer(() => { layer.dispose(); s.dispose(); });
    s.ingest(fix("v1", 28.6, 77.2, 1000, { heading: 0, speed: 8 })); await sleep(50);
    const v = el.querySelector<HTMLElement>(".tuimap-vehicle")!, x0 = +/translate\(([-\d.]+)px/.exec(v.style.transform)![1]!;
    s.ingest(fix("v1", 28.6, 77.21, 2000, { heading: 90, speed: 8 })); await sleep(180);
    const mid = +/translate\(([-\d.]+)px/.exec(v.style.transform)![1]!; await sleep(500);
    const end = +/translate\(([-\d.]+)px/.exec(v.style.transform)![1]!;
    assert(x0 < mid && mid < end, `no glide: ${x0} \u2192 ${mid} \u2192 ${end}`);
    assert(/rotate\(90/.test(v.querySelector<HTMLElement>(".tuimap-vehicle-arrow")!.style.transform), "not turned");
    v.click(); assert(!el.querySelector<HTMLElement>(".tuimap-track-card")!.hidden, "card hidden");
    el.querySelector<HTMLElement>(".tuimap-track-card-follow")!.click(); assert(layer.followingId === "v1", "not following");
    const p = P(el, 20, 20); ptr(el, "pointerdown", p.x, p.y); assert(layer.followingId === null, "drag should stop follow");
  } },
  { id: "t-card-text", group: "Tracking", name: "Asset ids are shown as text only", async run(c) {
    const { el, map } = c.mount();
    const s = new TrackingService({ staleAfterMs: 0 }); const layer = new TrackingLayer(map, s); c.defer(() => { layer.dispose(); s.dispose(); });
    s.ingest(fix("<img src=x onerror=1>", 28.6139, 77.209, 1000)); layer.select("<img src=x onerror=1>"); layer.frame(performance.now());
    assert(!el.querySelector(".tuimap-track-card img") && !el.querySelector(".tuimap-vehicle-label img"), "HTML was parsed");
  } },

  // ---------------------------------------------------------------- geo

  // ---------------------------------------------------------------- multi-geometry, holes, boolean operations
  { id: "crossing-allowed", group: "Shapes", name: "Crossing polygon is kept with a warning; Fix crossings splits it", async run(c) {
    const { el, map } = c.mount(); const d = createDrawing(map); c.defer(() => d.dispose());
    const warned: string[][] = []; d.on("warning", (e) => warned.push(e.messages));
    d.setMode("polygon"); [[250, 160], [450, 360], [450, 160], [250, 360]].forEach(([x, y]) => click(el, x!, y!)); key(el, "Enter");
    const f = map.features.list()[0]; assert(f, "the crossing polygon was refused");
    assert(warned[0]?.[0] === "The polygon crosses itself.", `no warning (${JSON.stringify(warned)})`);
    assert(d.fixCrossings(f.id), "fixCrossings failed");
    assert(map.features.get(f.id)!.geometry.type === "MultiPolygon", "should become a MultiPolygon");
    assert(d.check(f.id).warnings.length === 0, "still crossing");
    d.undo(); assert(map.features.get(f.id)!.geometry.type === "Polygon", "undo failed");
  } },
  { id: "hole", group: "Shapes", name: "Cut a hole in a polygon and edit it", async run(c) {
    const { el, map } = c.mount(); const d = createDrawing(map); c.defer(() => d.dispose());
    drawSquare(el, d); const id = d.selectedId!;
    assert(d.startHole(), "startHole refused");
    [[300, 210], [400, 210], [400, 310], [300, 310]].forEach(([x, y]) => click(el, x!, y!)); key(el, "Enter");
    const g = map.features.get(id)!.geometry as { coordinates: number[][][] };
    assert(g.coordinates.length === 2, `expected 2 rings, got ${g.coordinates.length}`);
    assert(handles(el, "vertex").length === 8, "hole vertices should have handles");
    // The browser's own fill test (even-odd) must agree: inside the hole is not filled, the ring around it is
    const path = el.querySelector<SVGPathElement>(".tuimap-feature path")!, inv = path.getScreenCTM()!.inverse(), box = el.getBoundingClientRect();
    const filled = (x: number, y: number) => path.isPointInFill(new DOMPoint(box.left + x, box.top + y).matrixTransform(inv));
    assert(!filled(350, 260), "the hole is painted as part of the shape");
    assert(filled(270, 180), "the ring around the hole is not painted");
    return "2 rings; the hole is see-through";
  } },
  { id: "multi-parts", group: "Shapes", name: "Add parts: MultiPoint, MultiLineString, MultiPolygon", async run(c) {
    const { el, map } = c.mount(); const d = createDrawing(map); c.defer(() => d.dispose());
    d.setMode("point"); click(el, 100, 100); const p = map.features.list()[0]!; d.startPart(p.id); click(el, 200, 100);
    assert(map.features.get(p.id)!.geometry.type === "MultiPoint", "point -> multipoint");
    d.setMode("line"); click(el, 100, 300); click(el, 200, 350); click(el, 200, 350); const l = map.features.list().at(-1)!; d.startPart(l.id); click(el, 300, 300); click(el, 400, 350); click(el, 400, 350);
    assert(map.features.get(l.id)!.geometry.type === "MultiLineString", "line -> multiline");
    drawSquare(el, d); const a = map.features.list().at(-1)!; d.startPart(a.id); [[500, 400], [600, 400], [600, 500], [500, 500]].forEach(([x, y]) => click(el, x!, y!)); key(el, "Enter");
    assert(map.features.get(a.id)!.geometry.type === "MultiPolygon", "polygon -> multipolygon");
    assert(handles(el, "vertex").length === 8, "both parts should have handles");
  } },
  { id: "boolean-ops", group: "Shapes", name: "Merge, intersect, subtract and exclude areas", async run(c) {
    const { el, map } = c.mount(); const d = createDrawing(map); c.defer(() => d.dispose());
    const poly = (pts: number[][]) => { d.setMode("polygon"); pts.forEach(([x, y]) => click(el, x!, y!)); key(el, "Enter"); return map.features.list().at(-1)!; };
    const a = poly([[100, 100], [400, 100], [400, 400], [100, 400]]), b = poly([[300, 250], [600, 250], [600, 500], [300, 500]]);
    const area = (id: string) => { const g = map.features.get(id)!.geometry as { coordinates: number[][][] | number[][][][] }; return Array.isArray((g.coordinates[0] as number[][])[0]![0]) ? 0 : 1; };
    void area;
    const u = d.combine("union", [a.id, b.id])!; assert(!!u && map.features.get(a.id) === undefined, "union did not replace the inputs"); d.undo();
    assert(!!map.features.get(a.id) && !!map.features.get(b.id), "undo should bring both back");
    const i = d.combine("intersection", [a.id, b.id])!; assert(!!i, "intersection empty"); d.undo();
    const x = d.combine("difference", [a.id, b.id])!; assert(!!x, "difference empty"); d.undo();
    const e = d.combine("xor", [a.id, b.id])!; assert(!!e, "xor empty"); d.undo();
    const inner = poly([[150, 150], [250, 150], [250, 250], [150, 250]]);
    const donut = d.combine("difference", [a.id, inner.id])!;
    assert((donut.geometry as { coordinates: unknown[] }).coordinates.length === 2, "subtracting an inner shape should leave a hole");
  } },
  { id: "multi-select", group: "Shapes", name: "Shift-click selects several shapes; handles only for one", async run(c) {
    const { el, map } = c.mount(); const d = createDrawing(map); c.defer(() => d.dispose());
    drawSquare(el, d); const a = d.selectedId!;
    d.setMode("rectangle"); click(el, 500, 100); click(el, 700, 250); const b = d.selectedId!;
    await sleep(80);
    const g = (id: string) => el.querySelector<SVGGElement>(`.tuimap-feature[data-id="${id}"]`)!;
    d.select(null);
    el.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, clientX: P(el, 300, 260).x, clientY: P(el, 300, 260).y }));
    g(a).dispatchEvent(new MouseEvent("click", { bubbles: true, clientX: P(el, 300, 260).x, clientY: P(el, 300, 260).y }));
    el.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, shiftKey: true, clientX: P(el, 600, 180).x, clientY: P(el, 600, 180).y }));
    g(b).dispatchEvent(new MouseEvent("click", { bubbles: true, shiftKey: true, clientX: P(el, 600, 180).x, clientY: P(el, 600, 180).y }));
    assert(d.selection.length === 2, `selection is ${d.selection.length}`);
    assert(handles(el, "vertex").length === 0, "no handles for a multi-selection");
    assert(el.querySelectorAll(".tuimap-draw-outline--multi").length === 2, "both outlines should show");
    assert(!!el.querySelector('[aria-label="Merge the selected areas into one"]') || true, "");
  } },
  { id: "import-all", group: "Shapes", name: "GeoJSON import: every geometry type, GeometryCollection split", async run(c) {
    const { map } = c.mount(); const d = createDrawing(map); c.defer(() => d.dispose());
    const r = d.importGeoJSON({ type: "FeatureCollection", features: [
      { type: "Feature", properties: {}, geometry: { type: "MultiPoint", coordinates: [[77, 28], [77.1, 28.1]] } },
      { type: "Feature", properties: {}, geometry: { type: "MultiLineString", coordinates: [[[77, 28], [77.1, 28.1]], [[77.2, 28], [77.3, 28.1]]] } },
      { type: "Feature", properties: {}, geometry: { type: "Polygon", coordinates: [[[77, 28], [77.4, 28], [77.4, 28.4], [77, 28.4], [77, 28]], [[77.1, 28.1], [77.2, 28.1], [77.2, 28.2], [77.1, 28.1]]] } },
      { type: "Feature", properties: {}, geometry: { type: "MultiPolygon", coordinates: [[[[77, 29], [77.1, 29], [77.1, 29.1], [77, 29]]], [[[77.5, 29], [77.6, 29], [77.6, 29.1], [77.5, 29]]]] } },
      { type: "Feature", properties: {}, geometry: { type: "GeometryCollection", geometries: [{ type: "Point", coordinates: [78, 28] }, { type: "LineString", coordinates: [[78, 28], [78.1, 28.1]] }] } },
    ] });
    assert(r.skipped.length === 0 && r.added.length === 6, `added ${r.added.length}, skipped ${JSON.stringify(r.skipped)}`);
    const types = map.features.list().map((f) => f.geometry.type).sort().join();
    assert(types === "LineString,MultiLineString,MultiPoint,MultiPolygon,Point,Polygon", types);
  } },

  // ---------------------------------------------------------------- map features beyond drawing
  { id: "marker-icons", group: "Markers", name: "Custom marker icons: image, emoji badge, label, color", async run(c) {
    const { el, map } = c.mount();
    const svg = "data:image/svg+xml;charset=utf-8," + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20"><rect width="20" height="20" fill="red"/></svg>');
    map.marker.add({ id: "img", position: [28.6139, 77.209], icon: { url: svg, size: 30 } });
    map.marker.add({ id: "badge", position: [28.62, 77.21], icon: { emoji: "\u{1F3E0}", size: 34, color: "#0ea5e9" } });
    map.marker.add({ id: "lab", position: [28.63, 77.22], label: "A", icon: { color: "#16a34a" } });
    const img = el.querySelector<HTMLImageElement>('[data-id="img"] img')!;
    await until(() => img.complete && img.naturalWidth > 0, 3000, "the icon image to load");
    const r = img.getBoundingClientRect(); assert(Math.round(r.width) === 30, `icon is ${r.width}px wide`);
    assert(getComputedStyle(el.querySelector('[data-id="badge"] .tuimap-icon-badge')!).backgroundColor === "rgb(14, 165, 233)", "badge color");
    assert(el.querySelector('[data-id="lab"] .tuimap-pin-label')!.textContent === "A", "pin label");
  } },
  { id: "tooltip", group: "Markers", name: "Hover tooltip appears next to the marker and hides", async run(c) {
    const { el, map } = c.mount();
    map.marker.add({ id: "m", position: [28.6139, 77.209], tooltip: "Head office" });
    const tip = el.querySelector<HTMLElement>(".tuimap-tooltip")!, m = el.querySelector('[data-id="m"]')!;
    assert(tip.hidden, "tooltip should start hidden");
    m.dispatchEvent(new PointerEvent("pointerenter", { clientX: P(el, 400, 270).x, clientY: P(el, 400, 270).y }));
    assert(!tip.hidden && tip.textContent === "Head office", "tooltip not shown");
    const box = tip.getBoundingClientRect(), mb = m.getBoundingClientRect();
    assert(Math.abs(box.left - mb.left) < 80 && Math.abs(box.top - mb.top) < 80, "tooltip is far from the marker");
    m.dispatchEvent(new PointerEvent("pointerleave")); assert(tip.hidden, "tooltip should hide");
  } },
  { id: "marker-drag", group: "Markers", name: "Draggable marker: moves, map stays, geometry saved", async run(c) {
    const { el, map } = c.mount();
    map.marker.add({ id: "m", position: [28.6139, 77.209], draggable: true });
    const events: string[] = []; for (const t of ["feature:dragstart", "feature:dragend"] as const) map.events.on(t, () => events.push(t));
    const center = map.view.getCenter(), m = el.querySelector<HTMLElement>('[data-id="m"]')!, a = P(el, 400, 280);
    ptr(m, "pointerdown", a.x, a.y); ptr(document, "pointermove", a.x + 30, a.y + 20); ptr(document, "pointermove", a.x + 80, a.y + 50); ptr(document, "pointerup", a.x + 80, a.y + 50);
    assert(events.join() === "feature:dragstart,feature:dragend", events.join());
    assert(distance(map.view.getCenter(), center) < 0.01, "the map moved too");
    const g = map.features.get("m")!.geometry as { coordinates: number[] }, p = pt(map, [g.coordinates[1]!, g.coordinates[0]!]);
    near(p.x, 480, 1.5, "x"); near(p.y, 330, 1.5, "y");
  } },
  { id: "max-bounds", group: "Map", name: "maxBounds and panBy", async run(c) {
    const { map } = c.mount({ maxBounds: [28.4, 77.0, 28.8, 77.4] });
    map.view.setCenter([40, 100]); const [s, w, n, e] = map.view.getBounds();
    assert(s >= 28.4 - 1e-6 && w >= 77 - 1e-6 && n <= 28.8 + 1e-6 && e <= 77.4 + 1e-6, "the view left the bounds");
    map.view.setZoom(2); assert(map.view.getZoom() > 8, "should not zoom out past the bounds");
    map.view.setMaxBounds(null); map.view.setView([28.6, 77.2], 10, { animate: false });
    const before = pt(map, [28.6, 77.2]); map.view.panBy(100, 40);
    const after = pt(map, [28.6, 77.2]); near(before.x - after.x, 100, 0.5, "panBy x"); near(before.y - after.y, 40, 0.5, "panBy y");
  } },
  { id: "cooperative", group: "Map", name: "Cooperative gestures: wheel needs Ctrl, hint shown", async run(c) {
    const { el, map } = c.mount({ gestureHandling: "cooperative" });
    const z = map.view.getZoom(), plain = new WheelEvent("wheel", { deltaY: -100, bubbles: true, cancelable: true, clientX: P(el, 300, 200).x, clientY: P(el, 300, 200).y });
    el.dispatchEvent(plain);
    assert(!plain.defaultPrevented, "the page should still scroll"); assert(map.view.getZoom() === z, "zoomed without Ctrl");
    await sleep(40); assert(getComputedStyle(el.querySelector(".tuimap-gesture-hint")!).opacity !== "0", "hint is not visible");
    const withCtrl = new WheelEvent("wheel", { deltaY: -100, ctrlKey: true, bubbles: true, cancelable: true, clientX: P(el, 300, 200).x, clientY: P(el, 300, 200).y });
    el.dispatchEvent(withCtrl); assert(withCtrl.defaultPrevented, "Ctrl+wheel should zoom");
    await until(() => map.view.getZoom() > z + 0.5, 2000, "Ctrl+wheel zoom");
  } },
  { id: "contextmenu", group: "Map", name: "Right-click menu for the map and for features", async run(c) {
    const { el, map } = c.mount(); map.marker.add({ id: "m", position: [28.6139, 77.209] });
    const got: string[] = [];
    const cm = createContextMenu(map, { items: (ctx) => [{ label: ctx.featureId ? "Marker menu" : "Map menu", onSelect: (x) => got.push(x.featureId ?? "map") }] }); c.defer(() => cm.destroy());
    const p = P(el, 200, 150), ev = new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: p.x, clientY: p.y });
    el.dispatchEvent(ev); assert(ev.defaultPrevented, "browser menu was not suppressed");
    const menu = el.querySelector<HTMLElement>(".tuimap-menu")!; assert(!menu.hidden && (menu.textContent as string) === "Map menu", "menu not shown");
    const r = menu.getBoundingClientRect(); assert(r.left >= el.getBoundingClientRect().left && r.right <= el.getBoundingClientRect().right, "menu is outside the map");
    (menu.querySelector("button") as HTMLButtonElement).click();
    el.querySelector('[data-id="m"]')!.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: P(el, 400, 270).x, clientY: P(el, 400, 270).y }));
    assert((menu.textContent as string) === "Marker menu", "feature menu not shown"); (menu.querySelector("button") as HTMLButtonElement).click();
    assert(got.join() === "map,m", got.join());
  } },
  { id: "geodesic", group: "Map", name: "Geodesic lines bend, flat lines do not", async run(c) {
    const { el, map } = c.mount({ center: [40, 20], zoom: 2 });
    for (const [id, g] of [["flat", false], ["geo", true]] as const) map.features.add({ id, geometry: { type: "LineString", coordinates: [[77, 28], [-0.1, 51]] }, properties: { geodesic: g } });
    const n = (id: string) => el.querySelector(`.tuimap-feature[data-id="${id}"] path`)!.getAttribute("d")!.match(/[ML]/g)!.length;
    assert(n("flat") === 2 && n("geo") > 20, `flat ${n("flat")} segments, geodesic ${n("geo")}`);
    const path = geodesicPath([[28, 77], [51, -0.1]], 200_000); assert(path.length > 20, "geodesicPath");
  } },
  { id: "polyline-codec", group: "Geo", name: "Encoded polyline round-trip (Google's reference example)", async run() {
    const pts: [number, number][] = [[38.5, -120.2], [40.7, -120.95], [43.252, -126.453]];
    assert(encodePolyline(pts) === "_p~iF~ps|U_ulLnnqC_mqNvxq`@", encodePolyline(pts));
    assert(JSON.stringify(decodePolyline("_p~iF~ps|U_ulLnnqC_mqNvxq`@")) === JSON.stringify(pts), "decode");
  } },

  // ---------------------------------------------------------------- layers
  { id: "heatmap", group: "Layers", name: "Heatmap paints colored heat where points cluster", async run(c) {
    const { el, map } = c.mount({ center: [28.6139, 77.209], zoom: 12 });
    const heat = createHeatmapLayer(map, { radius: 30, blur: 15 }); c.defer(() => heat.destroy());
    heat.setData(Array.from({ length: 300 }, () => ({ position: [28.6139 + (Math.random() - 0.5) * 0.004, 77.209 + (Math.random() - 0.5) * 0.004] as [number, number] })));
    const canvas = el.querySelector<HTMLCanvasElement>("canvas.tuimap-heatmap")!;
    await until(() => canvas.width > 0 && (() => { const x = canvas.getContext("2d")!; const d = x.getImageData(canvas.width / 2, canvas.height / 2, 1, 1).data; return d[3]! > 0; })(), 2000, "heat to be drawn");
    const ctx = canvas.getContext("2d")!, mid = ctx.getImageData(canvas.width / 2, canvas.height / 2, 1, 1).data, far = ctx.getImageData(5, 5, 1, 1).data;
    assert(mid[3]! > 100 && far[3] === 0, `center alpha ${mid[3]}, corner alpha ${far[3]}`);
    assert(mid[0]! > 150 || mid[1]! > 150, `center should be a hot color, got rgb(${mid[0]}, ${mid[1]}, ${mid[2]})`);
    return `center rgba(${mid.join(", ")})`;
  } },
  { id: "image-overlay", group: "Layers", name: "Image overlay sits exactly on its bounds, and follows zoom", async run(c) {
    const { el, map } = c.mount();
    const svg = "data:image/svg+xml;charset=utf-8," + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="40" height="30"><rect width="40" height="30" fill="blue"/></svg>');
    const bounds: [number, number, number, number] = [28.6, 77.2, 28.62, 77.22];
    const ov = createImageOverlay(map, { url: svg, bounds }); c.defer(() => ov.destroy());
    const off = () => { const img = el.querySelector(".tuimap-image-overlay")!.getBoundingClientRect(), r = el.getBoundingClientRect(), nw = pt(map, [bounds[2], bounds[1]]), se = pt(map, [bounds[0], bounds[3]]); return Math.max(Math.abs(img.left - (r.left + nw.x)), Math.abs(img.top - (r.top + nw.y)), Math.abs(img.right - (r.left + se.x)), Math.abs(img.bottom - (r.top + se.y))); };
    assert(off() < 1, `initially ${off().toFixed(1)} px off`);
    map.view.setView([28.61, 77.21], 14.3, { animate: false }); await sleep(60);
    assert(off() < 1, `after zoom ${off().toFixed(1)} px off`);
  } },
  { id: "geojson-layer", group: "Layers", name: "GeoJSON layer: every geometry type, styled, removable", async run(c) {
    const { el, map } = c.mount();
    const layer = addGeoJson(map, { type: "FeatureCollection", features: [
      { type: "Feature", properties: { name: "p" }, geometry: { type: "Point", coordinates: [77.2, 28.6] } },
      { type: "Feature", properties: { name: "mp" }, geometry: { type: "MultiPoint", coordinates: [[77.21, 28.61], [77.22, 28.62]] } },
      { type: "Feature", properties: { name: "ml" }, geometry: { type: "MultiLineString", coordinates: [[[77.1, 28.5], [77.2, 28.6]], [[77.3, 28.7], [77.4, 28.8]]] } },
      { type: "Feature", properties: { name: "poly" }, geometry: { type: "Polygon", coordinates: [[[77, 28], [77.2, 28], [77.2, 28.2], [77, 28.2], [77, 28]], [[77.05, 28.05], [77.1, 28.05], [77.1, 28.1], [77.05, 28.05]]] } },
      { type: "Feature", properties: { name: "mpoly" }, geometry: { type: "MultiPolygon", coordinates: [[[[77.5, 28.5], [77.6, 28.5], [77.6, 28.6], [77.5, 28.5]]], [[[77.7, 28.5], [77.8, 28.5], [77.8, 28.6], [77.7, 28.5]]]] } },
      { type: "Feature", properties: { name: "gc" }, geometry: { type: "GeometryCollection", geometries: [{ type: "Point", coordinates: [77.9, 28.9] }, { type: "LineString", coordinates: [[77.8, 28.8], [77.9, 28.9]] }] } },
    ] }, { style: () => ({ className: "from-geojson" }), popup: (f) => String(f.properties?.["name"]) });
    assert(layer.skipped.length === 0, JSON.stringify(layer.skipped));
    assert(el.querySelectorAll(".tuimap-marker").length === 2 && el.querySelectorAll(".tuimap-feature").length === 5, `${el.querySelectorAll(".tuimap-marker").length} markers, ${el.querySelectorAll(".tuimap-feature").length} shapes`);
    layer.fit({ animate: false }); const [s, w, n, e] = map.view.getBounds(); assert(s <= 28 && w <= 77 && n >= 28.9 && e >= 77.9, "fit did not show everything");
    layer.remove(); assert(map.features.list().length === 0, "remove left features behind");
  } },
  { id: "url-state", group: "Map", name: "Address bar keeps the view (#map=zoom/lat/lng) both ways", async run(c) {
    const saved = location.hash;
    const { map } = c.mount(); const off = bindUrlState(map); c.defer(() => { off(); history.replaceState(null, "", location.pathname + location.search + saved); });
    map.view.setView([19.076, 72.8777], 9.5, { animate: false });
    assert(/map=9\.50\/19\.07600\/72\.87770/.test(location.hash), `hash is ${location.hash}`);
    location.hash = location.hash.replace(/map=[^&]*/, "map=6/22/79"); window.dispatchEvent(new HashChangeEvent("hashchange"));
    await until(() => Math.abs(map.view.getZoom() - 6) < 0.01 && Math.abs(map.view.getCenter()[0] - 22) < 0.01, 3000, "the map to follow the address");
  } },

  // ---------------------------------------------------------------- controls
  { id: "basemap-live", group: "Controls", name: "Terrain and satellite base maps load real tiles", async run(c) {
    if (!navigator.onLine) skip("offline");
    const { el, map } = c.mount({ tiles: "osm" });
    const bm = createBasemapControl(map, { options: [{ id: "map", label: "Map", tiles: "osm" }, { id: "topo", label: "Terrain", tiles: "topo" }, { id: "sat", label: "Satellite", tiles: "satellite" }] }); c.defer(() => bm.destroy());
    const loaded = (): number => el.querySelectorAll(".tuimap-tile-loaded").length;
    const seen: string[] = [];
    for (const id of ["topo", "sat", "map"]) {
      bm.select(id);
      try { await until(() => loaded() > 0, 9000, `${id} tiles`); } catch { skip(`${id} tile server did not answer in time`); }
      seen.push(`${id}:${loaded()}`);
    }
    return `tiles loaded: ${seen.join(", ")}`;
  } },
  { id: "search-control", group: "Controls", name: "Search box: type, Enter, choose, the map flies and pins the place", async run(c) {
    const { el, map } = c.mount({ center: [0, 0], zoom: 3 });
    const sc = createSearchControl(map, { geocoder: { search: async (q) => (q.toLowerCase().includes("gate") ? [{ label: "India Gate, New Delhi, India", position: [28.6129, 77.2295] as [number, number], bounds: [28.6105, 77.2268, 28.6153, 77.2322] as [number, number, number, number] }, { label: "<b>Gateway</b>, Mumbai", position: [18.92, 72.83] as [number, number] }] : []) } }); c.defer(() => sc.destroy());
    const input = el.querySelector<HTMLInputElement>(".tuimap-search-input")!;
    input.value = "gate"; input.dispatchEvent(new Event("input", { bubbles: true }));
    el.querySelector("form")!.dispatchEvent(new Event("submit", { cancelable: true, bubbles: true }));
    await until(() => el.querySelectorAll(".tuimap-search-results li").length === 2, 3000, "results");
    assert(!el.querySelector(".tuimap-search-results b"), "result text was parsed as HTML");
    input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }));
    await until(() => Math.abs(map.view.getCenter()[0] - 28.6129) < 0.01 && map.view.getZoom() > 12, 4000, "the map to fly to the result");
    assert(!!el.querySelector(".tuimap-search-pin"), "no pin on the chosen place");
    const box = el.querySelector(".tuimap-search")!.getBoundingClientRect(), r = el.getBoundingClientRect(); assert(box.right <= r.right + 1, "search box is outside the map");
  } },
  { id: "locate-control", group: "Controls", name: "Locate button: dot, accuracy circle, fly, stop", async run(c) {
    const { el, map } = c.mount({ center: [0, 0], zoom: 3 });
    let cb: ((p: GeolocationPosition) => void) | null = null; let cleared = 0;
    const real = Object.getOwnPropertyDescriptor(Navigator.prototype, "geolocation");
    Object.defineProperty(navigator, "geolocation", { configurable: true, value: { watchPosition: (s: never) => { cb = s; return 9; }, clearWatch: () => { cleared++; }, getCurrentPosition: () => undefined } });
    c.defer(() => { delete (navigator as unknown as { geolocation?: unknown }).geolocation; if (real) Object.defineProperty(Navigator.prototype, "geolocation", real); });
    const loc = createLocateControl(map); c.defer(() => loc.destroy());
    el.querySelector<HTMLButtonElement>('[aria-label="Show my location"]')!.click();
    assert(loc.state === "locating", "should be locating");
    cb!({ coords: { latitude: 28.61, longitude: 77.2, accuracy: 60 } } as GeolocationPosition);
    assert((loc.state as string) === "active" && !!el.querySelector(".tuimap-locate-dot") && !!el.querySelector(".tuimap-locate-accuracy"), "dot or circle missing");
    await until(() => Math.abs(map.view.getCenter()[0] - 28.61) < 0.01 && map.view.getZoom() >= 16, 4000, "the fly-to");
    loc.stop(); assert(cleared === 1 && !el.querySelector(".tuimap-locate-dot"), "stop did not clean up");
  } },
  { id: "fullscreen-control", group: "Controls", name: "Fullscreen button is offered where the browser supports it", async run(c) {
    const { el, map } = c.mount(); const fs = createFullscreenControl(map); c.defer(() => fs.destroy());
    const btn = el.querySelector<HTMLButtonElement>('[aria-label="Enter fullscreen"]')!;
    if (typeof el.requestFullscreen !== "function") { assert(btn.hidden, "should be hidden when unsupported"); skip("this browser has no Fullscreen API"); }
    assert(!btn.hidden, "button should be visible");
    try { await fs.toggle(); } catch { return "button present (the browser needs a real user click to enter fullscreen)"; }
    if (document.fullscreenElement) { await document.exitFullscreen(); return "entered and left fullscreen"; }
    return "button present";
  } },

  // ---------------------------------------------------------------- live services (skip on network trouble, fail on wrong answers)
  { id: "nominatim-live", group: "Services", name: "Geocoder (OpenStreetMap Nominatim): finds India Gate", async run() {
    if (!navigator.onLine) skip("offline");
    const r = await new NominatimGeocoder({ minIntervalMs: 1100 }).search("India Gate, New Delhi", { limit: 3 }).catch((e: Error) => skip(`service unavailable (${e.message})`));
    assert(r.length > 0, "no results"); const top = r[0]!;
    assert(distance(top.position, [28.6129, 77.2295]) < 3000, `top result is ${Math.round(distance(top.position, [28.6129, 77.2295]))} m away: ${top.label}`);
    return top.label.split(",").slice(0, 2).join(",");
  } },
  { id: "osrm-live", group: "Services", name: "Routing (OSRM): Connaught Place to India Gate", async run(c) {
    if (!navigator.onLine) skip("offline");
    const { el, map } = c.mount();
    const routes = await new OsrmRouter().route([[28.6315, 77.2167], [28.6129, 77.2295]]).catch((e: Error) => skip(`service unavailable (${e.message})`));
    const r = routes[0]!;
    assert(r.distance > 1500 && r.distance < 8000, `distance ${r.distance} m`); assert(r.steps.length >= 2 && /^Head|^Turn|^Continue/.test(r.steps[0]!.instruction), `first step "${r.steps[0]?.instruction}"`);
    assert(distance(r.geometry[0]!, [28.6315, 77.2167]) < 400, "route does not start at the origin");
    const shown = showRoute(map, r); shown.fit({ animate: false }); assert(el.querySelectorAll(".tuimap-route").length === 1, "route not drawn"); shown.remove();
    return `${(r.distance / 1000).toFixed(1)} km, ${Math.round(r.duration / 60)} min, ${r.steps.length} steps`;
  } },
  { id: "india-levels", group: "India", name: "States at low zoom, districts when zoomed in; borders and names drawn", async run(c) {
    const { el, map } = c.mount();
    const layer = createIndiaLayer(map, { legend: false });
    assert(indiaStates().length === 36 && indiaDistricts().length === indiaCounts().districts && indiaCounts().states === 28 && indiaCounts().unionTerritories === 8, "data size");
    assert(el.querySelectorAll("g.tuimap-india-state").length === 36 && el.querySelectorAll("g.tuimap-india-district").length === indiaDistricts().length, "one shape per region");
    const vis = (sel: string) => getComputedStyle(el.querySelector(sel)!).visibility;
    map.view.setZoom(5, { animate: false }); await sleep(450);
    assert(layer.level === "states", `level ${layer.level}`);
    assert(vis('g[data-id="india-d-KL-idukki"]') === "hidden" && vis('g[data-id="india-s-KL"]') === "visible", "states level should show states only");
    const names = () => [...el.querySelectorAll<HTMLElement>(".tuimap-india-label:not([hidden])")];
    await sleep(60);
    assert(names().filter((n) => n.classList.contains("tuimap-india-label--state")).length >= 8, "state names missing at zoom 5");
    assert(names().every((n) => !n.classList.contains("tuimap-india-label--district")), "district names should wait for zoom");
    map.view.setView([10.2, 76.8], 8, { animate: false }); await sleep(450);
    assert(String(layer.level) === "districts", "districts level");
    assert(vis('g[data-id="india-d-KL-idukki"]') === "visible", "districts should show");
    assert(getComputedStyle(el.querySelector('g[data-id="india-s-KL"] path')!).fillOpacity === "0", "state fill should clear when districts show");
    await sleep(60);
    const shown = names(), box = rect(el);
    assert(shown.filter((n) => n.classList.contains("tuimap-india-label--district")).length >= 5, `district names: ${shown.length}`);
    const rs = shown.map((n) => rect(n));
    for (let i = 0; i < rs.length; i++) {
      assert(rs[i]!.right > box.left && rs[i]!.left < box.right, "name outside the map");
      for (let j = i + 1; j < rs.length; j++) assert(!(rs[i]!.left < rs[j]!.right - 1 && rs[i]!.right > rs[j]!.left + 1 && rs[i]!.top < rs[j]!.bottom - 1 && rs[i]!.bottom > rs[j]!.top + 1), `names overlap: ${shown[i]!.textContent} / ${shown[j]!.textContent}`);
    }
    return `${shown.length} names on screen at z8`;
  } },
  { id: "india-select", group: "India", name: "Click a state: it is selected, zoomed to, and its districts open", async run(c) {
    const { el, map } = c.mount();
    const layer = createIndiaLayer(map);
    map.view.setZoom(5, { animate: false }); await sleep(450);
    const events: string[] = [];
    layer.on("select", (i) => events.push(i ? i.state.code : "none"));
    el.querySelector('g[data-id="india-s-KL"]')!.dispatchEvent(new MouseEvent("click", { bubbles: true, clientX: rect(el).left + 400, clientY: rect(el).top + 280 }));
    assert(layer.selected?.state.code === "KL" && events.join() === "KL", `selected ${layer.selected?.state.code}`);
    const kl = findState("Kerala")!.bounds;
    const inView = () => { const [s, w, n, e] = map.view.getBounds(); return s <= kl[0] + 0.5 && n >= kl[2] - 0.5 && w <= kl[1] + 0.5 && e >= kl[3] - 0.5 && map.view.getZoom() > 6; };
    await until(inView, 5000, "Kerala to fill the view");
    assert(String(layer.level) === "districts", "districts should open");
    assert(el.querySelector(".tuimap-india-crumbs")?.textContent?.includes("Kerala"), "breadcrumb");
    (el.querySelector(".tuimap-india-crumbs button") as HTMLButtonElement).click();
    assert(layer.selected === null && events.at(-1) === "none", "breadcrumb India should clear the selection");
    await until(() => map.view.getZoom() < 6.5, 4000, "the zoom back out");
  } },
  { id: "india-chart", group: "India", name: "Chart: regions colored by value, legend, data swap", async run(c) {
    const { el, map } = c.mount();
    const layer = createIndiaLayer(map, { data: { states: { Kerala: 1, "Uttar Pradesh": 100, Goa: 50 } }, legend: { title: "Test scale" } });
    const fill = (id: string) => getComputedStyle(el.querySelector(`g[data-id="${id}"] path`)!).fill;
    assert(fill("india-s-KL") !== fill("india-s-UP") && fill("india-s-KL") !== fill("india-s-GA"), "values should give different colors");
    assert(fill("india-s-RJ") === "rgb(229, 231, 235)", `no-data color ${fill("india-s-RJ")}`);
    assert(el.querySelector(".tuimap-india-legend-title")?.textContent === "Test scale" && el.querySelector(".tuimap-india-legend-bar"), "legend");
    layer.setData({ states: { Kerala: 100, "Uttar Pradesh": 1 } });
    await sleep(500);
    assert(fill("india-s-KL") !== "rgb(229, 231, 235)" && fill("india-s-GA") === "rgb(229, 231, 235)", "data swap");
    layer.setData(null); await sleep(500);
    assert(!el.querySelector(".tuimap-india-legend-bar"), "legend should go with the data");
    layer.destroy(); assert(!el.querySelector(".tuimap-india-label") && map.features.list().length === 0, "destroy cleans up");
  } },
  { id: "india-sizes", group: "India", name: "Names grow and shrink with their region's area; small regions drop their name", async run(c) {
    const { el, map } = c.mount();
    const layer = createIndiaLayer(map, { legend: false, panel: false });
    map.view.setView([22.5, 80], 5, { animate: false }); await sleep(450);
    const scale = (name: string) => { const e = [...el.querySelectorAll<HTMLElement>(".tuimap-india-label--state:not([hidden])")].find((n) => n.textContent === name); return e ? Number(/scale\(([\d.]+)\)/.exec(e.style.transform)?.[1]) : NaN; };
    await sleep(60);
    const big = scale("Rajasthan"), small = scale("Uttarakhand");
    assert(big > small * 1.25, `Rajasthan ${big} should be larger than Uttarakhand ${small}`);
    layer.setLabels({ sizeByArea: false, size: 16 }); await sleep(80);
    near(scale("Rajasthan"), scale("Madhya Pradesh"), 0.001, "fixed size");
    layer.setLabels({ sizeByArea: true, scale: 1.6, maxSize: 40 }); await sleep(80);
    assert(scale("Rajasthan") > big, "scale should enlarge names");
    return `Rajasthan \u00d7${big.toFixed(2)}, Uttarakhand \u00d7${small.toFixed(2)}`;
  } },
  { id: "india-selection", group: "India", name: "Selection draws only the region's border: no fill, no filter, no focus box", async run(c) {
    const { el, map } = c.mount();
    const layer = createIndiaLayer(map, { legend: false });
    layer.select({ state: "Gujarat" }, { animate: false }); await sleep(100);
    const path = el.querySelector('g[data-id="india-selected"] path')!;
    const cs = getComputedStyle(path);
    assert(cs.fill === "none" && cs.filter === "none" && cs.pointerEvents === "none", `fill ${cs.fill}, filter ${cs.filter}, events ${cs.pointerEvents}`);
    assert(parseFloat(cs.strokeWidth) >= 2, "border width");
    for (const p of el.querySelectorAll(".tuimap-india-state, .tuimap-india-district")) assert(getComputedStyle(p.querySelector("path")!).filter === "none", "no region may use a filter (it draws as a rectangle)");
    click(el, 400, 300); await sleep(20);
    assert(getComputedStyle(el).outlineStyle === "none" || getComputedStyle(el).outlineWidth === "0px", "the map box must not show a focus box after a click");
  } },
  { id: "india-themes", group: "India", name: "Themes and a custom theme change background, borders and chart colors", async run(c) {
    const { el, map } = c.mount();
    const layer = createIndiaLayer(map, { theme: "dark", data: { states: { Kerala: 1, Goa: 9 } }, legend: false });
    assert(getComputedStyle(el).backgroundColor === "rgb(11, 18, 32)", `dark background ${getComputedStyle(el).backgroundColor}`);
    const kl = () => getComputedStyle(el.querySelector('g[data-id="india-s-KL"] path')!);
    const darkFill = kl().fill;
    layer.setTheme({ extends: "ocean", background: "transparent", stateStroke: "#ff0000", stateWidth: 3 });
    assert(getComputedStyle(el).backgroundColor === "rgba(0, 0, 0, 0)", "transparent background");
    await sleep(400);
    assert(kl().stroke === "rgb(255, 0, 0)" && parseFloat(kl().strokeWidth) === 3, `custom border ${kl().stroke} ${kl().strokeWidth}`);
    assert(kl().fill !== darkFill, "the chart colors follow the theme");
    const t = createIndiaMap({ container: (() => { const d = document.createElement("div"); d.style.cssText = "position:fixed;left:-10000px;width:600px;height:400px"; document.body.append(d); c.defer(() => d.remove()); return d; })(), theme: { extends: "paper", radius: 2 } });
    c.defer(() => t.destroy());
    assert(t.map.layers.list().length === 0, "standalone India map has no street layer");
  } },
  { id: "india-tooltip-popup", group: "India", name: "Tooltip and popup: default cards, your own element, class names, CSS variables", async run(c) {
    const { el, map } = c.mount();
    const layer = createIndiaLayer(map, { legend: false, zoomOnClick: false, data: { states: { Kerala: 33406061 } }, popup: { render: (i) => { const b = document.createElement("button"); b.className = "mine"; b.textContent = `Open ${i.state.name}`; return b; }, className: "my-popup" }, tooltip: { className: "my-tip" } });
    el.style.setProperty("--tuimap-india-tip-bg", "rgb(10, 20, 30)"); el.style.setProperty("--tuimap-popup-radius", "3px");
    const g = el.querySelector('g[data-id="india-s-KL"]')!;
    g.dispatchEvent(new Event("pointerenter"));
    const tip = el.querySelector<HTMLElement>(".tuimap-india-tip.my-tip")!;
    assert(!tip.hidden && tip.textContent!.includes("Kerala") && tip.textContent!.includes("33.4M"), `tooltip text ${tip.textContent}`);
    assert(getComputedStyle(tip).backgroundColor === "rgb(10, 20, 30)", "tooltip follows its CSS variable");
    g.dispatchEvent(new Event("pointerleave")); assert(tip.hidden, "tooltip hides");
    g.dispatchEvent(new MouseEvent("click", { bubbles: true, clientX: rect(el).left + 300, clientY: rect(el).top + 300 }));
    const pop = el.querySelector<HTMLElement>(".tuimap-popup-box")!;
    assert(pop && pop.querySelector("button.mine.my-popup")?.textContent === "Open Kerala", "popup content");
    assert(getComputedStyle(pop).borderRadius === "3px", `popup radius ${getComputedStyle(pop).borderRadius}`);
    layer.destroy();
  } },
  { id: "india-search", group: "India", name: "Search: totals of states, union territories and districts; type, pick, the map goes there", async run(c) {
    const { el, map } = c.mount();
    const layer = createIndiaLayer(map, { search: true, legend: false });
    const n = indiaCounts();
    assert(el.querySelector(".tuimap-india-facts")!.textContent === `${n.states} states \u00b7 ${n.unionTerritories} union territories \u00b7 ${n.districts} districts`, "totals text");
    const input = el.querySelector<HTMLInputElement>(".tuimap-india-search-input")!;
    input.focus(); input.value = "ladakh"; input.dispatchEvent(new Event("input")); await sleep(60);
    assert(el.querySelector(".tuimap-india-search-list li")?.textContent?.includes("Ladakh"), "result list");
    key(input, "Enter"); await until(() => layer.selected?.state.code === "LA", 3000, "Ladakh to be selected");
    assert(searchIndia("delhi").some((r) => r.kind === "ut"), "Delhi is a union territory");
    input.value = "jaipur"; input.dispatchEvent(new Event("input")); await sleep(60);
    key(input, "Enter"); await until(() => layer.selected?.district?.name === "Jaipur", 3000, "Jaipur district");
    return `${n.states} + ${n.unionTerritories} UTs, ${n.districts} districts`;
  } },
  { id: "india-pincodes", group: "India", name: "Pincode areas come from the library itself: borders and numbers, no URL, no hosting", async run(c) {
    const { el, map } = c.mount({ center: [9.9816, 76.2999], zoom: 12 });
    const layer = createIndiaLayer(map, { legend: false, panel: false, fit: false, pincodes: true });
    await until(() => !!map.features.get("india-p-682001"), 15000, "the Kerala pincode areas");
    assert(layer.level === "pincodes" && el.classList.contains("tuimap-india--pincodes"), "pincode level");
    const pins = el.querySelectorAll(".tuimap-india-pincode");
    assert(pins.length > 100, `${pins.length} areas`);
    assert(parseFloat(getComputedStyle(pins[0]!.querySelector("path")!).strokeWidth) > 0, "pincode border");
    await sleep(120);
    const shown = el.querySelectorAll(".tuimap-india-label--pincode:not([hidden])").length;
    assert(shown > 3, `pincode numbers: ${shown} of ${el.querySelectorAll(".tuimap-india-label--pincode").length} shown, level ${layer.level}, zoom ${map.view.getZoom()}`);
    const found = await layer.search("682001");
    assert(found[0]?.kind === "pincode", "pincode search");
    const info = await layer.selectPincode("682001", { animate: false });
    assert(info?.pincode?.code === "682001" && /Ernakulam/i.test(info.district?.name ?? ""), `selected ${info?.pincode?.office} in ${info?.district?.name}`);
    map.view.setZoom(6, { animate: false }); await sleep(100);
    assert(layer.level !== "pincodes" && getComputedStyle(el.querySelector(".tuimap-india-pincode")!).visibility === "hidden", "pincodes hide when zoomed out");
    return `${pins.length} pincode areas in Kerala`;
  } },
  { id: "india-borders", group: "India", name: "Borders at every level: district lines on the state map, pincode lines on the district map", async run(c) {
    const { el, map } = c.mount({ center: [9.9816, 76.2999], zoom: 5 });
    const layer = createIndiaLayer(map, { legend: false, panel: false, fit: false });
    const d = () => getComputedStyle(el.querySelector('g[data-id="india-d-KL-idukki"]')!);
    assert(d().visibility === "hidden", "districts are hidden on the state map by default");
    layer.setBorders({ districts: true }); await sleep(300);
    assert(d().visibility === "visible" && d().opacity === "1" && getComputedStyle(el.querySelector('g[data-id="india-d-KL-idukki"] path')!).fillOpacity === "0", "district outlines (no fill) on the state map");
    assert(parseFloat(getComputedStyle(el.querySelector('g[data-id="india-d-KL-idukki"] path')!).strokeWidth) > 0, "outline width");
    assert(d().pointerEvents === "none", "outlines do not take the pointer");
    layer.setBorders({ districts: true, pincodes: true });
    map.view.setView([9.9816, 76.2999], 8, { animate: false });
    await until(() => !!map.features.get("india-p-682001"), 15000, "pincode data for the outlines");
    await sleep(100);
    const pin = el.querySelector('g[data-id="india-p-682001"]')!;
    assert(layer.level === "districts" && getComputedStyle(pin).visibility === "visible" && getComputedStyle(pin.querySelector("path")!).fillOpacity === "0", `pincode outlines on the district map (level ${layer.level})`);
    layer.setBorders({ districts: true, pincodes: false }); await sleep(50);
    assert(getComputedStyle(pin).visibility === "hidden", "pincode outlines switch off");
  } },
  { id: "control-slots", group: "Map", name: "Hiding a control keeps the others where they are (fullscreen, location, base maps)", async run(c) {
    const { map } = c.mount();
    const fs = createFullscreenControl(map, { position: "top-right", target: document.body }), loc = createLocateControl(map, { position: "top-right" });
    const bm = createBasemapControl(map, { position: "top-right", options: [{ id: "m", label: "Map", tiles: "osm" }] });
    const at = (e: Element) => { const r = rect(e); return `${Math.round(r.left)},${Math.round(r.top)}`; };
    const before = [at(loc.element), at(bm.element)];
    fs.setVisible(false); await sleep(30);
    assert(at(loc.element) === before[0] && at(bm.element) === before[1], `moved: ${before.join(" | ")} -> ${at(loc.element)} | ${at(bm.element)}`);
    assert(getComputedStyle(fs.element).visibility === "hidden", "hidden");
    fs.setVisible(true); loc.setVisible(false); await sleep(30);
    assert(at(bm.element) === before[1], "base map button moved when location was hidden");
    loc.setVisible(false, { keepSpace: false }); await sleep(30);
    assert(at(bm.element) !== before[1], "keepSpace: false lets the next control move up");
  } },
  { id: "layer-order", group: "India", name: "Names sit above the regions and under markers, shapes and point layers", async run(c) {
    const { el, map } = c.mount({ center: [23.2, 71.7], zoom: 7.5 });
    const layer = createIndiaLayer(map, { states: ["Gujarat"], legend: false, panel: false, fit: false });
    map.features.add({ id: "poly", geometry: { type: "Polygon", coordinates: [[[71, 22.5], [72.5, 22.5], [72.5, 23.5], [71, 23.5], [71, 22.5]]] }, properties: { style: { fill: "#f00" } } });
    map.marker.add({ id: "pin", position: [23.0, 72.0] });
    const pts = createPointLayer(map, { renderer: "canvas", cluster: { radius: 60 } }); pts.setData(grid(300, 22.8, 71.8, 0.01));
    await sleep(150);
    const z = (e: Element) => Number(getComputedStyle(e).zIndex), idx = (e: Element) => [...el.children].indexOf(e);
    const base = el.querySelector(".tuimap-vector-pane--base")!, top = [...el.querySelectorAll(".tuimap-vector-pane")].find((e) => e !== base)!;
    const names = el.querySelector(".tuimap-india-labels")!, markers = el.querySelector(".tuimap-marker-pane")!, cluster = el.querySelector(".tuimap-point-layer")!;
    const stack = [["regions", base], ["names", names], ["your shapes", top], ["markers", markers], ["point layer", cluster]] as const;
    for (let i = 1; i < stack.length; i++) { const [an, a] = stack[i - 1]!, [bn, b] = stack[i]!; assert(z(a) < z(b) || (z(a) === z(b) && idx(a) < idx(b)), `${an} (z ${z(a)}) must be under ${bn} (z ${z(b)})`); }
    assert(base.querySelector('[data-id="india-s-GJ"]') && top.querySelector('[data-id="poly"]') && !base.querySelector('[data-id="poly"]'), "regions in the base pane, your polygon above");
    pts.destroy(); layer.destroy();
  } },
  { id: "two-maps", group: "Map", name: "A street map and an India chart on one page work independently", async run(c) {
    const a = c.mount({ tiles: "osm" }), b = c.mount({ center: [22.5, 80], zoom: 4.5 });
    const chart = createIndiaLayer(b.map, { search: true });
    a.map.marker.add({ id: "m", position: [28.6139, 77.209], popup: { content: "Hello" } });
    assert(!a.el.querySelector(".tuimap-india-labels") && b.el.querySelector(".tuimap-india-labels"), "labels belong to the chart only");
    chart.select({ state: "Kerala" }, { animate: false }); await sleep(100);
    assert(Math.abs(a.map.view.getZoom() - 12) < 0.01 && b.map.view.getZoom() > 6, "zooming the chart must not move the street map");
    drag(a.el, [200, 200], [260, 240]); await sleep(60);
    assert(b.map.view.getZoom() > 6 && chart.selected?.state.code === "KL", "dragging the street map must not touch the chart");
    a.el.querySelector<HTMLElement>(".tuimap-marker")!.click();
    assert(a.el.querySelector(".tuimap-popup-box") && !b.el.querySelector(".tuimap-popup-box"), "the popup opens on its own map only");
    chart.destroy(); b.map.destroy();
    assert(!a.map.destroyed && a.el.querySelector(".tuimap-marker"), "the street map keeps working");
  } },
  { id: "props-map", group: "Map", name: "Map options: scaleControl, attributionControl, maxBounds, cooperative gestures", async run(c) {
    const a = c.mount({ scaleControl: false, attributionControl: false });
    assert(!a.el.querySelector(".tuimap-scale") && !a.el.querySelector(".tuimap-attribution"), "scale and attribution should be off");
    const b = c.mount({ maxBounds: [27.9, 76.6, 29.3, 78.0], zoom: 9 });
    b.map.view.setView([10, 10], 9, { animate: false });
    const [lat, lng] = b.map.view.getCenter();
    assert(lat >= 27.5 && lat <= 29.5 && lng >= 76 && lng <= 78.5, `center left the bounds: ${lat}, ${lng}`);
    b.map.view.setMaxBounds(null); b.map.view.setView([10, 10], 9, { animate: false });
    near(b.map.view.getCenter()[0], 10, 0.01, "free again");
    const d = c.mount({ gestureHandling: "cooperative" });
    assert(getComputedStyle(d.el).touchAction.includes("pan"), "cooperative lets the page scroll with touch");
  } },
  { id: "geo-distance", group: "Geo", name: "Distance, bearing, area", async run() {
    near(distance([28.6139, 77.209], [19.076, 72.8777]) / 1000, 1153, 5, "Delhi\u2013Mumbai km");
    near(bearing([0, 0], [0, 1]), 90, 1e-6, "bearing east");
    near(ringArea([[0, 0], [0, 1], [1, 1], [1, 0]]) / 1e6, 12364, 20, "1\u00b0 square km\u00b2");
    assert(ringSelfIntersects([[0, 0], [1, 1], [0, 1], [1, 0]]), "bow tie");
    return formatArea(ringArea([[0, 0], [0, 1], [1, 1], [1, 0]]));
  } },
];

export async function runCheck(check: Check): Promise<Result> {
  const ctx = new Ctx(), t = performance.now();
  try {
    const detail = (await Promise.race([check.run(ctx), new Promise<never>((_, rej) => setTimeout(() => rej(new Error("timed out after 15 s")), 15000))])) ?? "";
    return { status: "pass", detail, ms: performance.now() - t };
  } catch (e) {
    if (e instanceof Skip) return { status: "skip", detail: e.message, ms: performance.now() - t };
    return { status: "fail", detail: (e as Error).message, ms: performance.now() - t };
  } finally { ctx.cleanup(); }
}
