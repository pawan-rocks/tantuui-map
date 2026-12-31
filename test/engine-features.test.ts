import { afterEach, describe, expect, it, vi } from "vitest";
import { createMap, type TantuMap } from "../src/index.js";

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
const ptr = (target: EventTarget, type: string, x: number, y: number, o: MouseEventInit = {}) => {
  const e = new MouseEvent(type, { bubbles: true, cancelable: true, button: 0, clientX: x, clientY: y, ...o });
  Object.defineProperty(e, "pointerId", { value: 1 });
  target.dispatchEvent(e);
};
const until = async (cond: () => boolean, ms = 3000) => { const t = Date.now(); while (!cond()) { if (Date.now() - t > ms) throw new Error("timed out"); await new Promise((r) => setTimeout(r, 10)); } };

describe("marker looks", () => {
  it("custom image icon (safe URLs only), badge icon, label, opacity, zIndex, classes", () => {
    const el = sized();
    map = createMap({ container: el, center: [0, 0], zoom: 3 });
    map.marker.add({ id: "img", position: [0, 0], icon: { url: "https://example.com/pin.png", size: 40, anchor: [0.5, 0.5] }, opacity: 0.5, zIndex: 7, className: "shop" });
    const img = el.querySelector<HTMLImageElement>('[data-id="img"] img')!;
    expect(img.getAttribute("src")).toBe("https://example.com/pin.png");
    expect(img.style.width).toBe("40px"); expect(img.style.marginLeft).toBe("-20px");
    const marker = el.querySelector<HTMLElement>('[data-id="img"]')!;
    expect(marker.style.opacity).toBe("0.5"); expect(marker.style.zIndex).toBe("7"); expect(marker.classList.contains("shop")).toBe(true);
    map.marker.add({ id: "js", position: [1, 1], icon: { url: "javascript:alert(1)" } });
    expect(el.querySelector('[data-id="js"] img')).toBeNull();                          // unsafe URL is not used
    expect(el.querySelector('[data-id="js"] .tuimap-pin')).not.toBeNull();                 // falls back to the default pin
    map.marker.add({ id: "badge", position: [2, 2], icon: { emoji: "\u{1F3E0}", size: 36, color: "#ef4444" } });
    expect(el.querySelector('[data-id="badge"] .tuimap-icon-badge')!.textContent).toBe("\u{1F3E0}");
    map.marker.add({ id: "lab", position: [3, 3], label: "A12345" });
    expect(el.querySelector('[data-id="lab"] .tuimap-pin-label')!.textContent).toBe("A12");
    map.marker.add({ id: "x", position: [4, 4], label: "<b>x</b>" });
    expect(el.querySelector('[data-id="x"] b')).toBeNull();                              // text, never markup
  });
  it("rebuilds a marker when its look changes, but only moves it for a plain position change", () => {
    const el = sized();
    map = createMap({ container: el, center: [0, 0], zoom: 3 });
    map.marker.add({ id: "m", position: [0, 0] });
    const first = el.querySelector('[data-id="m"]');
    map.features.update("m", { geometry: { type: "Point", coordinates: [1, 1] } });
    expect(el.querySelector('[data-id="m"]')).toBe(first);
    map.features.update("m", { properties: { label: "Z" } });
    expect(el.querySelector('[data-id="m"]')).not.toBe(first);
    expect(el.querySelector('[data-id="m"] .tuimap-pin-label')!.textContent).toBe("Z");
  });
  it("animation classes", () => {
    const el = sized();
    map = createMap({ container: el, center: [0, 0], zoom: 3 });
    map.marker.add({ id: "b", position: [0, 0], animation: "bounce" });
    expect(el.querySelector('[data-id="b"]')!.classList.contains("tuimap-marker--bounce")).toBe(true);
  });
});

describe("tooltips and hover", () => {
  it("shows text-only tooltips for markers and shapes and reports hover", () => {
    const el = sized();
    map = createMap({ container: el, center: [0, 0], zoom: 3 });
    map.marker.add({ id: "m", position: [0, 0], tooltip: "<i>Head office</i>" });
    map.features.add({ id: "z", geometry: { type: "Polygon", coordinates: [[[-10, -10], [10, -10], [10, 10], [-10, -10]]] }, properties: { tooltip: "Zone A" } });
    const hover: (string | null)[] = []; map.events.on("feature:hover", (e) => hover.push(e.id));
    const tip = el.querySelector<HTMLElement>(".tuimap-tooltip")!;
    expect(tip.hidden).toBe(true);
    el.querySelector('[data-id="m"]')!.dispatchEvent(new MouseEvent("pointerenter", { clientX: 300, clientY: 250 }));
    expect(tip.hidden).toBe(false);
    expect(tip.textContent).toBe("<i>Head office</i>"); expect(tip.querySelector("i")).toBeNull();
    el.querySelector('[data-id="m"]')!.dispatchEvent(new MouseEvent("pointerleave"));
    expect(tip.hidden).toBe(true);
    el.querySelector('.tuimap-feature[data-id="z"]')!.dispatchEvent(new MouseEvent("pointerenter", { clientX: 310, clientY: 240 }));
    expect(tip.textContent).toBe("Zone A");
    el.querySelector('.tuimap-feature[data-id="z"]')!.dispatchEvent(new MouseEvent("pointerleave"));
    expect(hover).toEqual(["m", null, "z", null]);
  });
});

describe("draggable markers", () => {
  it("moves with the pointer, does not pan the map, updates the feature on drop and emits events", () => {
    const el = sized();
    map = createMap({ container: el, center: [0, 0], zoom: 3 });
    map.marker.add({ id: "m", position: [0, 0], draggable: true, popup: { content: "hi" } });
    const log: string[] = []; for (const t of ["feature:dragstart", "feature:drag", "feature:dragend"] as const) map.events.on(t, () => log.push(t));
    const center0 = map.view.getCenter();
    const m = el.querySelector<HTMLElement>('[data-id="m"]')!;
    ptr(m, "pointerdown", 300, 250); ptr(document, "pointermove", 340, 270); ptr(document, "pointermove", 380, 290); ptr(document, "pointerup", 380, 290);
    expect(log).toEqual(["feature:dragstart", "feature:drag", "feature:drag", "feature:dragend"]);
    expect(map.view.getCenter()).toEqual(center0);
    const f = map.features.get("m")!;
    expect(f.version).toBe(2);
    const p = map.surface!.latLngToPoint([(f.geometry as { coordinates: number[] }).coordinates[1]!, (f.geometry as { coordinates: number[] }).coordinates[0]!]);
    expect(p.x).toBeCloseTo(380, 0); expect(p.y).toBeCloseTo(290, 0);
    m.click();                                                                        // the click that ends a drag does not open the popup
    expect(el.querySelector(".tuimap-popup")).toBeNull();
  });
  it("a press without movement is a click, and non-draggable markers do not move", () => {
    const el = sized();
    map = createMap({ container: el, center: [0, 0], zoom: 3 });
    map.marker.add({ id: "m", position: [0, 0], draggable: true });
    map.marker.add({ id: "n", position: [5, 5] });
    const end = vi.fn(); map.events.on("feature:dragend", end);
    const m = el.querySelector<HTMLElement>('[data-id="m"]')!;
    ptr(m, "pointerdown", 300, 250); ptr(document, "pointerup", 300, 250);
    expect(end).not.toHaveBeenCalled();
    const n = el.querySelector<HTMLElement>('[data-id="n"]')!;
    ptr(n, "pointerdown", 330, 220); ptr(document, "pointermove", 400, 300); ptr(document, "pointerup", 400, 300);
    expect(map.features.get("n")!.version).toBe(1);
  });
});

describe("map events and view limits", () => {
  it("emits dblclick and contextmenu (with preventDefault) for the map and for features", () => {
    const el = sized();
    map = createMap({ container: el, center: [0, 0], zoom: 3 });
    map.marker.add({ id: "m", position: [0, 0] });
    const got: string[] = [];
    map.events.on("map:dblclick", (e) => got.push(`dbl ${e.latlng[0].toFixed(0)}`));
    map.events.on("map:contextmenu", (e) => { got.push("ctx"); e.preventDefault(); expect(e.point).toEqual({ x: 100, y: 100 }); });
    map.events.on("feature:contextmenu", (e) => got.push(`fctx ${e.id}`));
    const ev = new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: 100, clientY: 100 });
    el.dispatchEvent(ev);
    expect(ev.defaultPrevented).toBe(true);
    el.querySelector('[data-id="m"]')!.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: 300, clientY: 250 }));
    el.dispatchEvent(new MouseEvent("dblclick", { bubbles: true, clientX: 300, clientY: 250 }));
    expect(got).toEqual(["ctx", "fctx m", "dbl 0"]);
  });
  it("panBy moves the view by pixels, with and without animation", async () => {
    const el = sized();
    map = createMap({ container: el, center: [20, 30], zoom: 8 });
    const before = map.surface!.latLngToPoint([20, 30]);
    map.view.panBy(100, 0);
    const after = map.surface!.latLngToPoint([20, 30]);
    expect(after.x).toBeCloseTo(before.x - 100, 3);                                  // looking 100 px to the right
    map.view.panBy(0, 60, { animate: true, duration: 80 });
    await until(() => Math.abs(map!.surface!.latLngToPoint([20, 30]).y - (before.y - 60)) < 0.01);
    expect(() => map!.view.panBy(NaN, 0)).toThrow();
  });
  it("maxBounds keeps panning, zooming out and setView inside the box; null removes the limit", () => {
    const el = sized(600, 500);
    map = createMap({ container: el, center: [28.6, 77.2], zoom: 10, maxBounds: [28.4, 77.0, 28.8, 77.4] });
    const inside = () => { const [s, w, n, e] = map!.view.getBounds(); return s >= 28.4 - 1e-6 && w >= 77.0 - 1e-6 && n <= 28.8 + 1e-6 && e <= 77.4 + 1e-6; };
    expect(inside()).toBe(true);
    map.view.setCenter([40, 100]);
    expect(inside()).toBe(true);
    map.view.setZoom(2);
    expect(inside()).toBe(true);
    expect(map.view.getZoom()).toBeGreaterThan(8);                                    // cannot zoom out beyond the box
    ptr(el, "pointerdown", 300, 250); ptr(el, "pointermove", 700, 600); ptr(el, "pointerup", 700, 600);
    expect(inside()).toBe(true);
    map.view.setMaxBounds(null);
    map.view.setView([40, 100], 4, { animate: false });
    expect(map.view.getCenter()[0]).toBeCloseTo(40, 0);
    expect(() => map!.view.setMaxBounds([10, 0, 5, 1])).toThrow(/south/);
  });
  it("cooperative gestures: the wheel zooms only with Ctrl/Cmd and a hint explains it; one finger does not pan on touch", () => {
    const el = sized();
    map = createMap({ container: el, center: [0, 0], zoom: 4, gestureHandling: "cooperative" });
    expect(el.style.touchAction).toBe("pan-x pan-y");
    const plain = new WheelEvent("wheel", { deltaY: -100, clientX: 300, clientY: 250, bubbles: true, cancelable: true });
    el.dispatchEvent(plain);
    expect(plain.defaultPrevented).toBe(false);                                       // the page can scroll
    expect(el.querySelector(".tuimap-gesture-hint")!.textContent).toMatch(/scroll to zoom/);
    expect(map.view.getZoom()).toBe(4);
    const withCtrl = new WheelEvent("wheel", { deltaY: -100, ctrlKey: true, clientX: 300, clientY: 250, bubbles: true, cancelable: true });
    el.dispatchEvent(withCtrl);
    expect(withCtrl.defaultPrevented).toBe(true);
    const centre = map.view.getCenter();
    const down = new MouseEvent("pointerdown", { bubbles: true, button: 0, clientX: 100, clientY: 100 }); Object.defineProperty(down, "pointerId", { value: 5 }); Object.defineProperty(down, "pointerType", { value: "touch" });
    el.dispatchEvent(down);
    const move = new MouseEvent("pointermove", { bubbles: true, clientX: 200, clientY: 100 }); Object.defineProperty(move, "pointerId", { value: 5 });
    el.dispatchEvent(move);
    expect(map.view.getCenter()).toEqual(centre);
    expect(el.querySelector(".tuimap-gesture-hint")!.textContent).toMatch(/two fingers/);
  });
});
