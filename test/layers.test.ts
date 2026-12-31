import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ClusterIndex } from "../src/layers/cluster.js";
import { createPointLayer, parseColor, type PointDatum } from "../src/layers/points.js";
import { createMap, project, type TantuMap } from "../src/index.js";

let map: TantuMap | undefined;
const arcs = vi.fn();
const texts = vi.fn();
beforeEach(() => {
  arcs.mockClear(); texts.mockClear();
  const ctx = new Proxy({}, { get: (_t, k) => (k === "arc" ? arcs : k === "fillText" ? texts : typeof k === "string" && k !== "canvas" ? () => {} : undefined), set: () => true });
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation(((type: string) => (type === "2d" ? ctx : null)) as never);
});
afterEach(() => { map?.destroy(); map = undefined; document.body.innerHTML = ""; vi.restoreAllMocks(); });

function sized(w = 512, h = 512) {
  const el = document.createElement("div");
  Object.defineProperty(el, "clientWidth", { value: w, configurable: true });
  Object.defineProperty(el, "clientHeight", { value: h, configurable: true });
  el.getBoundingClientRect = () => ({ left: 0, top: 0, right: w, bottom: h, width: w, height: h, x: 0, y: 0, toJSON() {} });
  document.body.append(el);
  return el;
}
const grid = (n: number, lat = 20, lng = 77, step = 0.01): PointDatum[] =>
  Array.from({ length: n }, (_, i) => ({ id: `p${i}`, position: [lat + Math.floor(i / 10) * step, lng + (i % 10) * step], properties: { i } }));
const until = async (cond: () => boolean, ms = 3000) => { const t = Date.now(); while (!cond()) { if (Date.now() - t > ms) throw new Error("timed out"); await new Promise((r) => setTimeout(r, 10)); } };

describe("ClusterIndex", () => {
  const pts = (arr: [number, number][]) => ({ xs: Float64Array.from(arr.map((a) => project([a[0], a[1]], 0).x)), ys: Float64Array.from(arr.map((a) => project([a[0], a[1]], 0).y)) });
  it("merges nearby points, keeps far ones apart, and counts everything once", () => {
    const { xs, ys } = pts([[20, 77], [20.001, 77.001], [20.002, 77.0], [-30, 100]]);
    const idx = new ClusterIndex(xs, ys, { radius: 60 });
    const low = idx.clustersAt(5);
    expect(low.reduce((n, c) => n + c.count, 0)).toBe(4);
    expect(low).toHaveLength(2);
    expect(low.find((c) => c.count === 3)!.index).toBe(-1);
    expect(low.find((c) => c.count === 1)!.index).toBe(3);
    expect(idx.clustersAt(16).length).toBeGreaterThan(2);
    expect(idx.isRaw(16)).toBe(false);
    expect(idx.isRaw(17)).toBe(true);
  });
  it("caches per zoom and stays fast for 50,000 points", () => {
    const n = 50000, xs = new Float64Array(n), ys = new Float64Array(n);
    for (let i = 0; i < n; i++) { xs[i] = 100 + Math.random() * 20; ys[i] = 100 + Math.random() * 20; }
    const idx = new ClusterIndex(xs, ys);
    const t = performance.now();
    const a = idx.clustersAt(6);
    expect(performance.now() - t).toBeLessThan(250);
    expect(idx.clustersAt(6)).toBe(a);
    expect(a.reduce((s, c) => s + c.count, 0)).toBe(n);
  });
});

describe("parseColor", () => {
  it("handles hex and rgb forms, falls back to the default", () => {
    expect(parseColor("#f00")).toEqual([255, 0, 0, 255]);
    expect(parseColor("#00ff0080")).toEqual([0, 255, 0, 128]);
    expect(parseColor("rgba(1, 2, 3, 0.5)")).toEqual([1, 2, 3, 128]);
    expect(parseColor("nonsense")).toEqual([37, 99, 235, 255]);
  });
});

describe("point layer (canvas)", () => {
  it("draws only the points in view and reports stats", () => {
    const el = sized();
    map = createMap({ container: el, center: [20, 77], zoom: 12 });
    const layer = createPointLayer(map, { renderer: "canvas", size: 8 });
    layer.setData([...grid(10), { id: "far", position: [-40, 20] }]);
    (layer as unknown as { drawNow(): void }).drawNow();
    expect(layer.count).toBe(11);
    expect(arcs).toHaveBeenCalledTimes(10);
    expect(layer.stats()).toMatchObject({ total: 11, drawn: 10, renderer: "canvas", clustered: false });
    layer.destroy();
    expect(el.querySelector(".tuimap-point-layer")).toBeNull();
  });
  it("clusters at low zoom and shows counts, then splits when zoomed in", () => {
    const el = sized();
    map = createMap({ container: el, center: [20.05, 77.05], zoom: 6 });
    const layer = createPointLayer(map, { renderer: "canvas", cluster: { radius: 60, maxZoom: 10 } });
    layer.setData(grid(100));
    (layer as unknown as { drawNow(): void }).drawNow();
    expect(layer.stats().clustered).toBe(true);
    expect(texts).toHaveBeenCalled();
    expect(layer.stats().drawn).toBeLessThan(10);
    arcs.mockClear();
    map.view.setZoom(13);
    (layer as unknown as { drawNow(): void }).drawNow();
    expect(layer.stats().clustered).toBe(false);
    expect(layer.stats().drawn).toBeGreaterThan(5);
  });
  it("emits hover and click for points and zooms into clusters on click", async () => {
    const el = sized();
    map = createMap({ container: el, center: [20.05, 77.05], zoom: 10 });
    const layer = createPointLayer(map, { renderer: "canvas", size: 14 });
    layer.setData([{ id: "a", position: [20.05, 77.05], properties: { name: "A" } }]);
    const hover = vi.fn(), click = vi.fn();
    layer.on("hover", hover); layer.on("click", click);
    el.dispatchEvent(new MouseEvent("pointermove", { bubbles: true, clientX: 258, clientY: 256, buttons: 0 }));
    expect(hover).toHaveBeenLastCalledWith(expect.objectContaining({ id: "a" }));
    expect(el.style.cursor).toBe("pointer");
    el.dispatchEvent(new MouseEvent("click", { bubbles: true, clientX: 256, clientY: 256 }));
    expect(click).toHaveBeenCalledWith(expect.objectContaining({ id: "a", properties: { name: "A" } }));
    el.dispatchEvent(new MouseEvent("pointermove", { bubbles: true, clientX: 50, clientY: 50, buttons: 0 }));
    expect(hover).toHaveBeenLastCalledWith(null);
    layer.destroy();

    map.view.setZoom(5);
    const clustered = createPointLayer(map, { renderer: "canvas", cluster: true });
    clustered.setData(grid(50));
    const cc = vi.fn();
    clustered.on("clusterclick", cc);
    (clustered as unknown as { drawNow(): void }).drawNow();
    const mid = map.surface!.latLngToPoint([20.02, 77.045]);
    el.dispatchEvent(new MouseEvent("click", { bubbles: true, clientX: mid.x, clientY: mid.y }));
    expect(cc).toHaveBeenCalledWith(expect.objectContaining({ count: expect.any(Number) }));
    await until(() => map!.view.getZoom() > 8);
  });
  it("falls back to canvas when WebGL is unavailable", () => {
    const info = vi.spyOn(console, "info").mockImplementation(() => {});
    const el = sized();
    map = createMap({ container: el, center: [20, 77], zoom: 8 });
    const layer = createPointLayer(map, { renderer: "webgl" });
    layer.setData(grid(5));
    expect(layer.renderer).toBe("canvas");
    expect(info).toHaveBeenCalled();
  });
  it("can be hidden and shown", () => {
    const el = sized();
    map = createMap({ container: el, center: [20, 77], zoom: 8 });
    const layer = createPointLayer(map, { renderer: "canvas" });
    layer.setVisible(false);
    expect(el.querySelector<HTMLElement>(".tuimap-point-layer")!.style.display).toBe("none");
    layer.setVisible(true);
    expect(el.querySelector<HTMLElement>(".tuimap-point-layer")!.style.display).toBe("");
  });
});
