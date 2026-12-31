import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createMap, resolveTileProvider, type TantuMap } from "../src/index.js";
import { createDrawing } from "../src/draw/index.js";
import { createPointLayer } from "../src/layers/index.js";
import { createIndiaLayer } from "../src/india/index.js";

const maps: TantuMap[] = [];
beforeEach(() => {
  const ctx = new Proxy({}, { get: (_t, k) => (typeof k === "string" && k !== "canvas" ? () => {} : undefined), set: () => true });
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation(((type: string) => (type === "2d" ? ctx : null)) as never);
});
afterEach(() => { for (const m of maps.splice(0)) if (!m.destroyed) m.destroy(); document.body.innerHTML = ""; vi.restoreAllMocks(); });
function sized(w = 800, h = 600) {
  const el = document.createElement("div");
  Object.defineProperty(el, "clientWidth", { value: w, configurable: true }); Object.defineProperty(el, "clientHeight", { value: h, configurable: true });
  el.getBoundingClientRect = () => ({ left: 0, top: 0, right: w, bottom: h, width: w, height: h, x: 0, y: 0, toJSON() {} });
  document.body.append(el);
  return el;
}
const make = (o: Partial<Parameters<typeof createMap>[0]> = {}) => { const m = createMap({ container: sized(), center: [28.6, 77.2], zoom: 5, ...o }); maps.push(m); return m; };
const srcs = (m: TantuMap) => [...m.surface!.container.querySelectorAll<HTMLImageElement>("img.tuimap-tile")].map((i) => i.getAttribute("src") ?? "");

describe("custom tile layers", () => {
  it("fills every placeholder, anywhere and more than once (a Google-style or a private server URL)", () => {
    const m = make({ zoom: 3, tiles: { id: "mine", url: "https://mt{s}.example.com/vt/lyrs=m&x={x}&y={y}&z={z}&check={z}&r={r}", subdomains: ["0", "1", "2", "3"], attribution: "" } });
    const list = srcs(m);
    expect(list.length).toBeGreaterThan(3);
    for (const u of list) {
      expect(u).not.toMatch(/[{}]/);
      expect(u).toMatch(/^https:\/\/mt[0-3]\.example\.com\/vt\/lyrs=m&x=\d+&y=\d+&z=3&check=3&r=/);
    }
  });
  it("supports flipped y ({-y}) and quadkeys ({quadkey})", () => {
    const tms = make({ zoom: 2, tiles: { id: "tms", url: "https://tiles.example.com/{z}/{x}/{-y}.png", attribution: "x" } });
    for (const u of srcs(tms)) { const [, z, , y] = /\/(\d+)\/(\d+)\/(\d+)\.png/.exec(u)!.map(Number) as [number, number, number, number]; expect(y).toBeLessThan(2 ** z); expect(y).toBeGreaterThanOrEqual(0); }
    const q = make({ zoom: 3, tiles: { id: "bing", url: "https://ecn.example.com/tiles/r{quadkey}.jpeg", attribution: "x" } });
    for (const u of srcs(q)) expect(u).toMatch(/\/r[0-3]{3}\.jpeg$/);
  });
  it("keeps tiles at or above minZoom and below maxZoom", () => {
    const m = make({ zoom: 6, tiles: { id: "limited", url: "https://t.example.com/{z}/{x}/{y}.png", attribution: "", minZoom: 8, maxZoom: 9 } });
    for (const u of srcs(m)) expect(u).toContain("/8/");
  });
  it("can be added later with layers.addTiles, next to a preset, and removed", () => {
    const m = make({ tiles: "osm" });
    const id = m.layers.addTiles({ id: "extra", url: "https://t.example.com/{z}/{x}/{y}.png", attribution: "Extra" });
    expect(m.layers.list()).toEqual(["osm", id]);
    m.layers.remove(id); expect(m.layers.list()).toEqual(["osm"]);
  });
  it("explains what is wrong with a bad tile layer", () => {
    expect(() => resolveTileProvider({ id: "a", url: "ftp://x/{z}/{x}/{y}", attribution: "" })).toThrow(/http/);
    expect(() => resolveTileProvider({ id: "a", url: "https://x/tiles.png", attribution: "" })).toThrow(/\{z\}/);
    expect(() => resolveTileProvider({ id: "a", url: "https://x/{z}/{x}.png", attribution: "" })).toThrow(/\{y\}/);
    expect(() => resolveTileProvider({ id: "", url: "https://x/{z}/{x}/{y}", attribution: "" })).toThrow(/id/);
    expect(() => resolveTileProvider({ id: "a", url: "https://x/{z}/{x}/{y}" } as never)).toThrow(/attribution/);
    expect(() => resolveTileProvider({ id: "a", url: "https://x/{z}/{x}/{y}", attribution: "", subdomains: [1] as never })).toThrow(/subdomains/);
    expect(resolveTileProvider({ id: "ok", url: "https://x/{z}/{x}/{y}", attribution: "" }).id).toBe("ok");
    expect(() => resolveTileProvider("nope")).toThrow(/unknown tile provider/);
  });
});

describe("several maps on one page", () => {
  it("an India chart and an ordinary map work at the same time, each on its own", () => {
    const chart = make({ zoom: 4.5 }), plain = make({ tiles: "osm" });
    const layer = createIndiaLayer(chart, { search: true });
    plain.marker.add({ id: "m", position: [28.6, 77.2], popup: { content: "Hi" } });
    const drawing = createDrawing(plain);
    const c = chart.surface!.container, p = plain.surface!.container;
    // Separate features, separate classes and separate controls
    expect(chart.features.list().length).toBeGreaterThan(800); expect(plain.features.list().map((f) => f.id)).toEqual(["m"]);
    expect(c.classList.contains("tuimap-india")).toBe(true); expect(p.classList.contains("tuimap-india")).toBe(false);
    expect(c.querySelector(".tuimap-india-search")).not.toBeNull(); expect(p.querySelector(".tuimap-india-search")).toBeNull();
    expect(p.querySelector(".tuimap-india-labels")).toBeNull();
    // Using one does not move or change the other
    const before = plain.view.getCenter();
    layer.select({ state: "Kerala" }, { animate: false });
    expect(plain.view.getCenter()).toEqual(before); expect(layer.selected?.state.code).toBe("KL");
    plain.view.setView([10, 10], 6, { animate: false });
    expect(chart.view.getZoom()).toBeGreaterThan(6);
    // Clicking a marker on one map opens its popup there only
    p.querySelector<HTMLElement>(".tuimap-marker")!.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    expect(p.querySelector(".tuimap-popup-box")).not.toBeNull(); expect(c.querySelector(".tuimap-popup-box")).toBeNull();
    // Destroying the chart leaves the other map working
    layer.destroy(); chart.destroy();
    expect(plain.destroyed).toBe(false);
    plain.marker.add({ id: "m2", position: [28.7, 77.3] });
    expect(plain.features.list()).toHaveLength(2);
    drawing.dispose();
  });
  it("two India charts on one page (even with the same id prefix) do not share anything", () => {
    const a = make({ zoom: 4.5 }), b = make({ zoom: 4.5 });
    const la = createIndiaLayer(a, { theme: "dark", data: { states: { Kerala: 1, Goa: 2 } } }), lb = createIndiaLayer(b, { theme: "ocean", states: ["Goa"] });
    expect(a.features.list().length).toBeGreaterThan(b.features.list().length);
    expect(a.surface!.container.style.getPropertyValue("--tuimap-map-bg")).toBe("#0b1220");
    expect(b.surface!.container.style.getPropertyValue("--tuimap-map-bg")).toBe("#ecfeff");
    const seen: string[] = [];
    la.on("select", (i) => seen.push(`a:${i?.state.code}`)); lb.on("select", (i) => seen.push(`b:${i?.state.code}`));
    la.select({ state: "Kerala" }, { animate: false }); lb.select({ state: "Goa" }, { animate: false });
    expect(seen).toEqual(["a:KL", "b:GA"]);
    la.destroy(); expect(b.features.get("india-s-GA")).toBeDefined(); expect(b.surface!.container.classList.contains("tuimap-india")).toBe(true);
    lb.destroy();
  });
});

describe("point layers over India regions", () => {
  const clusterSetup = () => {
    const m = make({ zoom: 6, center: [10.2, 76.4] });
    const regions = createIndiaLayer(m, { states: ["Kerala"], panel: false, fit: false });
    const pts = createPointLayer(m, { renderer: "canvas", cluster: { radius: 80 } });
    pts.setData(Array.from({ length: 200 }, (_, i) => ({ id: `p${i}`, position: [10.0 + (i % 20) * 0.002, 76.3 + Math.floor(i / 20) * 0.002] as [number, number], properties: {} })));
    const at = m.surface!.latLngToPoint([10.01, 76.31]);
    return { m, regions, pts, at };
  };
  it("a click on a cluster zooms into it and does not select the region under it", async () => {
    const { m, regions, pts, at } = clusterSetup();
    await new Promise((r) => setTimeout(r, 60));   // the layer builds its clusters on the next frame
    const clusters: number[] = [], clicks: string[] = [];
    pts.on("clusterclick", (e) => clusters.push(e.count)); regions.on("click", (i) => clicks.push(i.state.code)); regions.on("select", () => clicks.push("select"));
    const zoom = m.view.getZoom();
    // the real target of the click is the region under the cluster (the point layer's canvas ignores the pointer)
    const g = m.surface!.container.querySelector('[data-id="india-s-KL"]')!;
    g.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, clientX: at.x, clientY: at.y }));
    expect(clusters).toEqual([200]); expect(clicks).toEqual([]); expect(regions.selected).toBeNull();
    m.view.setZoom(zoom, { animate: false }); expect(m.features.get("india-selected")).toBeUndefined();
    pts.destroy(); regions.destroy();
  });
  it("still selects the region when the click is not on a point", () => {
    const { m, regions, pts } = clusterSetup();
    const far = m.surface!.latLngToPoint([9.4, 77.0]);
    m.surface!.container.querySelector('[data-id="india-s-KL"]')!.dispatchEvent(new MouseEvent("click", { bubbles: true, clientX: far.x, clientY: far.y }));
    expect(regions.selected?.state.code).toBe("KL");
    pts.destroy(); regions.destroy();
  });
  it("shapes ignore the pointer while it is over a cluster, and react again when it leaves", async () => {
    const { m, regions, pts, at } = clusterSetup(); const c = m.surface!.container;
    await new Promise((r) => setTimeout(r, 60));
    c.dispatchEvent(new PointerEvent("pointermove", { bubbles: true, clientX: at.x, clientY: at.y }));
    expect(c.classList.contains("tuimap-over-point")).toBe(true);
    c.dispatchEvent(new PointerEvent("pointermove", { bubbles: true, clientX: 5, clientY: 5 }));
    expect(c.classList.contains("tuimap-over-point")).toBe(false);
    pts.destroy(); expect(c.classList.contains("tuimap-over-point")).toBe(false); regions.destroy();
  });
  it("leaves clicks on markers, vehicles, buttons and menus to them, even over a cluster", async () => {
    const { m, regions, pts, at } = clusterSetup(); const c = m.surface!.container;
    await new Promise((r) => setTimeout(r, 60));
    const seen: number[] = []; pts.on("clusterclick", (e) => seen.push(e.count));
    for (const cls of ["tuimap-vehicle", "tuimap-track-card", "tuimap-menu", "tuimap-draw-toolbar"]) {
      const el = document.createElement("div"); el.className = cls; c.append(el);
      el.dispatchEvent(new MouseEvent("click", { bubbles: true, clientX: at.x, clientY: at.y })); el.remove();
    }
    const b = document.createElement("button"); c.append(b); b.dispatchEvent(new MouseEvent("click", { bubbles: true, clientX: at.x, clientY: at.y })); b.remove();
    expect(seen).toEqual([]);
    pts.destroy(); regions.destroy();
  });
  it("leaves clicks alone that something earlier already claimed (a drawing tool)", async () => {
    const { m, regions, pts, at } = clusterSetup(); const c = m.surface!.container;
    await new Promise((r) => setTimeout(r, 60));
    const seen: number[] = []; pts.on("clusterclick", (e) => seen.push(e.count));
    // an event that was already claimed before it reached the layer (as the drawing tool does while a tool is active)
    const claimed = new MouseEvent("click", { bubbles: true, cancelable: true, clientX: at.x, clientY: at.y }); claimed.stopPropagation();
    c.querySelector('[data-id="india-s-KL"]')!.dispatchEvent(claimed);
    expect(seen).toEqual([]);
    c.querySelector('[data-id="india-s-KL"]')!.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, clientX: at.x, clientY: at.y }));
    expect(seen).toEqual([200]);
    pts.destroy(); regions.destroy();
  });
});

describe("stacking: names sit under markers, point layers and other shapes", () => {
  it("draws India regions in a base pane under the names, and everything else above them", () => {
    const m = make({ zoom: 6 });
    const layer = createIndiaLayer(m, { states: ["Kerala"], panel: false });
    m.features.add({ id: "mine", geometry: { type: "Polygon", coordinates: [[[76, 9], [77, 9], [77, 10], [76, 9]]] }, properties: {} });
    m.marker.add({ id: "pin", position: [10, 76.5] });
    const points = createPointLayer(m, { renderer: "canvas" });
    const c = m.surface!.container;
    const z = (el: Element) => Number((el as HTMLElement).style.zIndex);
    const order = (el: Element) => [...c.children].indexOf(el);
    const base = c.querySelector(".tuimap-vector-pane--base")!, top = [...c.querySelectorAll(".tuimap-vector-pane")].find((e) => e !== base)!;
    const labels = c.querySelector(".tuimap-india-labels")!;
    const markers = c.querySelector(".tuimap-marker-pane")!;
    expect(base.querySelector('[data-id="india-s-KL"]')).not.toBeNull();
    expect(top.querySelector('[data-id="india-s-KL"]')).toBeNull();
    expect(top.querySelector('[data-id="mine"]')).not.toBeNull();
    // Base shapes < names < other shapes <= markers <= point layers, by z-index and then by order in the page
    const stack = [base, labels, top, markers, c.querySelector(".tuimap-point-layer")!];
    for (let i = 1; i < stack.length; i++) { const a = stack[i - 1]!, b = stack[i]!; expect(z(a) < z(b) || (z(a) === z(b) && order(a) < order(b)), `${a.getAttribute("class")} should be under ${b.getAttribute("class")}`).toBe(true); }
    expect(z(base)).toBeLessThan(z(labels)); expect(z(labels)).toBeLessThan(z(top));
    points.destroy(); layer.destroy();
  });
  it("puts the selected border in the base pane too, so names and shapes stay above it", () => {
    const m = make({ zoom: 6 });
    const layer = createIndiaLayer(m, { states: ["Kerala"], panel: false });
    layer.select({ state: "Kerala" }, { animate: false });
    expect(m.surface!.container.querySelector(".tuimap-vector-pane--base [data-id='india-selected']")).not.toBeNull();
    layer.destroy();
  });
});
