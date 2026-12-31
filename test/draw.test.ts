import { afterEach, describe, expect, it, vi } from "vitest";
import { createMap, type LatLng, type TantuMap } from "../src/index.js";
import { createDrawing, createDrawToolbar, type Drawing } from "../src/draw/index.js";
import { distance } from "../src/geo/index.js";
import { measure, shapeOf } from "../src/draw/model.js";

let map: TantuMap | undefined, el: HTMLElement, d: Drawing;
afterEach(() => { d?.dispose(); map?.destroy(); map = undefined; document.body.innerHTML = ""; });

function setup(opts: Parameters<typeof createDrawing>[1] = {}) {
  el = document.createElement("div");
  Object.defineProperty(el, "clientWidth", { value: 800, configurable: true });
  Object.defineProperty(el, "clientHeight", { value: 600, configurable: true });
  el.getBoundingClientRect = () => ({ left: 0, top: 0, right: 800, bottom: 600, width: 800, height: 600, x: 0, y: 0, toJSON() {} });
  document.body.append(el);
  map = createMap({ container: el, center: [28.6, 77.2], zoom: 14 });
  d = createDrawing(map, opts);
  return { map, d, el };
}
const ptr = (target: EventTarget, type: string, x: number, y: number, extra: MouseEventInit = {}) => {
  const e = new MouseEvent(type, { bubbles: true, cancelable: true, button: 0, clientX: x, clientY: y, ...extra });
  Object.defineProperty(e, "pointerId", { value: 1 });
  target.dispatchEvent(e);
};
const click = (x: number, y: number, extra: MouseEventInit = {}) => { ptr(el, "pointerdown", x, y, extra); ptr(el, "pointerup", x, y, extra); };
const key = (k: string, extra: KeyboardEventInit = {}) => el.dispatchEvent(new KeyboardEvent("keydown", { key: k, bubbles: true, cancelable: true, ...extra }));
const dragEl = (target: Element, from: [number, number], to: [number, number]) => {
  ptr(target, "pointerdown", ...from);
  ptr(document, "pointermove", Math.round((from[0] + to[0]) / 2), Math.round((from[1] + to[1]) / 2));
  ptr(document, "pointermove", ...to);
  ptr(document, "pointerup", ...to);
};
const handle = (role: string, i = 0) => el.querySelectorAll<SVGElement>(`[data-role="${role}"]`)[i]!;
const at = (ll: LatLng) => map!.surface!.latLngToPoint(ll);
const sq = [[300, 200], [500, 200], [500, 400], [300, 400]] as const;
const drawSquare = (..._a: unknown[]) => { d.setMode("polygon"); sq.forEach(([x, y]) => click(x, y)); key("Enter"); return map!.features.list().at(-1)!; };
const coords = (f: { geometry: { type: string; coordinates?: unknown } }) => (f.geometry.coordinates as number[][][])[0]!;

describe("drawing tools", () => {
  it("draws a polygon with clicks and Enter, then selects it for editing", () => {
    setup();
    const created = vi.fn();
    d.on("geometry:create", created);
    const f = drawSquare();
    expect(f.geometry.type).toBe("Polygon");
    expect(coords(f)).toHaveLength(5);
    expect(created).toHaveBeenCalledOnce();
    expect(d.mode).toBe("select");
    expect(d.selectedId).toBe(f.id);
    expect(handle("vertex", 3)).toBeTruthy();
    expect(el.querySelectorAll('[data-role="mid"]')).toHaveLength(4);
  });
  it("finishes a line by double-clicking the last point and shows a live measurement", () => {
    setup();
    d.setMode("line");
    click(300, 300); click(500, 300);
    ptr(el, "pointermove", 600, 300);
    expect(el.querySelector<HTMLElement>(".tuimap-draw-tip")!.textContent).toMatch(/\d+ m|km/);
    click(600, 300); click(600, 300);
    const f = map!.features.list()[0]!;
    expect(f.geometry.type).toBe("LineString");
    expect((f.geometry as { coordinates: unknown[] }).coordinates).toHaveLength(3);
  });
  it("places a marker, a rectangle and a circle with exact shape data", () => {
    setup();
    d.setMode("point"); click(400, 300);
    expect(map!.features.list()[0]!.geometry.type).toBe("Point");
    d.setMode("rectangle"); click(100, 100); click(300, 250);
    const rect = map!.features.list()[1]!;
    expect((rect.properties["shape"] as { kind: string }).kind).toBe("rectangle");
    expect(coords(rect)).toHaveLength(5);
    d.setMode("circle"); click(600, 400); click(700, 400);
    const circle = map!.features.list()[2]!;
    const shape = circle.properties["shape"] as { center: LatLng; radius: number };
    const c = map!.surface!.pointToLatLng({ x: 600, y: 400 }), e = map!.surface!.pointToLatLng({ x: 700, y: 400 });
    expect(shape.radius).toBeCloseTo(distance(c, e), 3);
    expect(coords(circle)).toHaveLength(65);
  });
  it("can reject a self-crossing polygon: it keeps the draft and lets Backspace fix it", () => {
    setup({ selfIntersection: "reject" });
    const invalid = vi.fn();
    d.on("invalid", invalid);
    d.setMode("polygon");
    click(300, 200); click(500, 400); click(500, 200); click(300, 400);
    key("Enter");
    expect(invalid).toHaveBeenCalledWith({ message: "The polygon crosses itself." });
    expect(map!.features.list()).toHaveLength(0);
    key("Backspace"); click(300, 400);
    key("Backspace");
    expect(map!.features.list()).toHaveLength(0);
    click(300, 400);
    key("Escape");
    expect(d.mode).toBe("polygon");
    key("Escape");
    expect(d.mode).toBe("select");
  });
  it("snaps to an existing vertex, and Alt bypasses snapping", () => {
    setup();
    drawSquare();
    const target = at([...map!.features.list()[0]!.geometry.coordinates as never] as never);
    void target;
    const corner = map!.surface!.pointToLatLng({ x: 300, y: 200 });
    d.setMode("point"); click(304, 203);
    const p = map!.features.list()[1]!.geometry.coordinates as number[];
    expect(p[1]).toBeCloseTo(corner[0], 9); expect(p[0]).toBeCloseTo(corner[1], 9);
    d.setMode("point"); click(304, 203, { altKey: true });
    const q = map!.features.list()[2]!.geometry.coordinates as number[];
    expect(q[1]).not.toBeCloseTo(corner[0], 6);
  });
  it("ignores clicks that were drags (so the map can still be panned while drawing)", () => {
    setup();
    d.setMode("point");
    ptr(el, "pointerdown", 100, 100); ptr(el, "pointerup", 160, 100);
    expect(map!.features.list()).toHaveLength(0);
  });
  it("supports single-key shortcuts", () => {
    setup();
    key("p"); expect(d.mode).toBe("polygon");
    key("c"); expect(d.mode).toBe("circle");
    key("v"); expect(d.mode).toBe("select");
  });
});

describe("editing", () => {
  it("drags a vertex, one undo step per drag, with undo and redo", () => {
    setup();
    const f = drawSquare();
    const changed = vi.fn();
    d.on("geometry:change", changed);
    const before = JSON.stringify(coords(f));
    dragEl(handle("vertex", 1), [500, 200], [560, 160]);
    const moved = map!.features.get(f.id)!;
    expect(JSON.stringify(coords(moved))).not.toBe(before);
    const p = at([coords(moved)[1]![1]!, coords(moved)[1]![0]!]);
    expect(p.x).toBeCloseTo(560, 0); expect(p.y).toBeCloseTo(160, 0);
    expect(changed).toHaveBeenCalledTimes(1);
    d.undo();
    expect(JSON.stringify(coords(map!.features.get(f.id)!))).toBe(before);
    expect(d.canRedo).toBe(true);
    d.redo();
    expect(JSON.stringify(coords(map!.features.get(f.id)!))).not.toBe(before);
  });
  it("adds a vertex by dragging an edge midpoint; undo removes it again", () => {
    setup();
    const f = drawSquare();
    dragEl(handle("mid", 0), [400, 200], [400, 120]);
    expect(coords(map!.features.get(f.id)!)).toHaveLength(6);
    expect(el.querySelectorAll('[data-role="vertex"]')).toHaveLength(5);
    d.undo();
    expect(coords(map!.features.get(f.id)!)).toHaveLength(5);
    expect(el.querySelectorAll('[data-role="vertex"]')).toHaveLength(4);
  });
  it("removes a vertex on double-click, but never below a triangle", () => {
    setup();
    const f = drawSquare();
    handle("vertex", 0).dispatchEvent(new MouseEvent("dblclick", { bubbles: true }));
    expect(coords(map!.features.get(f.id)!)).toHaveLength(4);
    handle("vertex", 0).dispatchEvent(new MouseEvent("dblclick", { bubbles: true }));
    expect(coords(map!.features.get(f.id)!)).toHaveLength(4);
    expect(d.removeVertex(0)).toBe(false);
  });
  it("moves a whole shape by dragging its body", () => {
    setup();
    const f = drawSquare();
    const before = at([coords(f)[0]![1]!, coords(f)[0]![0]!]);
    dragEl(handle("body"), [400, 300], [450, 340]);
    const after = at([coords(map!.features.get(f.id)!)[0]![1]!, coords(map!.features.get(f.id)!)[0]![0]!]);
    expect(after.x - before.x).toBeCloseTo(50, 0);
    expect(after.y - before.y).toBeCloseTo(40, 0);
  });
  it("resizes a rectangle from a corner and a circle from its radius handle", () => {
    setup();
    d.setMode("rectangle"); click(300, 200); click(500, 400);
    const rect = map!.features.list()[0]!;
    dragEl(handle("vertex", 2), [500, 400], [600, 450]);
    const shape = map!.features.get(rect.id)!.properties["shape"] as { a: LatLng; b: LatLng };
    const a = at(shape.a), b = at(shape.b);
    expect(Math.max(a.x, b.x)).toBeCloseTo(600, 0); expect(Math.min(a.x, b.x)).toBeCloseTo(300, 0);
    d.setMode("circle"); click(150, 450); click(200, 450);
    const circle = map!.features.list()[1]!;
    const r0 = (circle.properties["shape"] as { radius: number }).radius;
    const rh = handle("radius");
    const hx = parseFloat(rh.getAttribute("cx")!), hy = parseFloat(rh.getAttribute("cy")!);
    dragEl(rh, [hx, hy], [hx + 50, hy]);
    expect((map!.features.get(circle.id)!.properties["shape"] as { radius: number }).radius).toBeGreaterThan(r0 * 1.5);
    expect(coords(map!.features.get(circle.id)!)).toHaveLength(65);
  });
  it("can put a shape back and report it when a drag would make it cross itself", () => {
    setup({ selfIntersection: "reject" });
    const f = drawSquare();
    const invalid = vi.fn();
    d.on("invalid", invalid);
    const before = JSON.stringify(coords(f));
    dragEl(handle("vertex", 0), [300, 200], [520, 300]); // pull a corner across the opposite edge
    expect(invalid).toHaveBeenCalled();
    expect(JSON.stringify(coords(map!.features.get(f.id)!))).toBe(before);
    expect(d.canUndo).toBe(true); // only the creation
    d.undo();
    expect(map!.features.list()).toHaveLength(0);
  });
  it("deletes the selection with the Delete key, and undo brings it back", () => {
    setup();
    const f = drawSquare();
    const deleted = vi.fn();
    d.on("geometry:delete", deleted);
    key("Delete");
    expect(map!.features.list()).toHaveLength(0);
    expect(deleted).toHaveBeenCalledOnce();
    expect(d.selectedId).toBeNull();
    key("z", { ctrlKey: true });
    expect(map!.features.get(f.id)).toBeDefined();
    key("z", { ctrlKey: true, shiftKey: true });
    expect(map!.features.list()).toHaveLength(0);
  });
  it("selects a shape by clicking it and clears the selection by clicking the map", async () => {
    setup();
    const a = drawSquare();
    d.setMode("point"); click(100, 100);
    expect(d.selectedId).not.toBe(a.id);
    await new Promise((r) => setTimeout(r, 80));
    el.querySelector<SVGGElement>(".tuimap-feature")!.dispatchEvent(new MouseEvent("click", { bubbles: true, clientX: 400, clientY: 300 }));
    expect(d.selectedId).toBe(a.id);
    click(50, 500);
    expect(d.selectedId).toBeNull();
  });
  it("changes style as an undoable step; new shapes carry no inline colors so CSS variables control them", () => {
    setup();
    const f = drawSquare();
    expect(f.properties["style"]).toBeUndefined();
    d.setStyle(f.id, { stroke: "#ff0000" });
    expect((map!.features.get(f.id)!.properties["style"] as { stroke: string }).stroke).toBe("#ff0000");
    expect(el.querySelector<SVGPathElement>(".tuimap-feature path")!.style.stroke).toBe("rgb(255, 0, 0)");
    d.undo();
    expect(map!.features.get(f.id)!.properties["style"]).toBeUndefined();
    expect(el.querySelector<SVGPathElement>(".tuimap-feature path")!.style.stroke).toBe("");
  });
  it("applies the style option to new shapes when the app asks for one", () => {
    setup({ style: { stroke: "#00aa00", fillOpacity: 0.5 } });
    const f = drawSquare();
    expect(f.properties["style"]).toEqual({ stroke: "#00aa00", fillOpacity: 0.5 });
  });
});

describe("holes, parts, multi-selection and boolean operations", () => {
  const big = [[100, 100], [700, 100], [700, 500], [100, 500]] as const;
  const drawPoly = (pts: readonly (readonly [number, number])[]) => { d.setMode("polygon"); pts.forEach(([x, y]) => click(x, y)); key("Enter"); return map!.features.list().at(-1)!; };
  const geom = (id: string) => map!.features.get(id)!.geometry as { type: string; coordinates: any };

  it("keeps a crossing polygon by default (with a warning) and fixCrossings splits it into valid parts", () => {
    setup();
    const warnings: string[][] = []; d.on("warning", (e) => warnings.push(e.messages));
    const f = drawPoly([[250, 160], [450, 360], [450, 160], [250, 360]]);
    expect(map!.features.get(f.id)).toBeDefined();
    expect(warnings[0]).toContain("The polygon crosses itself.");
    expect(d.check(f.id).warnings.length).toBe(1);
    expect(d.fixCrossings(f.id)).toBe(true);
    expect(geom(f.id).type).toBe("MultiPolygon");
    expect(geom(f.id).coordinates).toHaveLength(2);
    expect(d.check(f.id).warnings).toEqual([]);
    d.undo();
    expect(geom(f.id).type).toBe("Polygon");
  });
  it("cuts a hole: draw it inside the selected polygon, with the tool, and edit its vertices", () => {
    setup();
    const f = drawPoly(big);
    expect(d.startHole()).toBe(true);
    expect(d.target).toEqual({ id: f.id, as: "hole" });
    [[300, 200], [500, 200], [500, 400], [300, 400]].forEach(([x, y]) => click(x!, y!)); key("Enter");
    expect(geom(f.id).coordinates).toHaveLength(2);                 // outside ring + 1 hole
    expect(d.target).toBeNull();
    expect(d.selectedId).toBe(f.id);
    expect(el.querySelectorAll('[data-role="vertex"]')).toHaveLength(8);
    expect(el.querySelectorAll('[data-role="mid"]')).toHaveLength(8);
    expect(d.mode).toBe("select");
    // drag a hole vertex, undo
    const before = JSON.stringify(geom(f.id).coordinates[1]);
    dragEl(handle("vertex", 5), [500, 200], [540, 160]);
    expect(JSON.stringify(geom(f.id).coordinates[1])).not.toBe(before);
    d.undo(); expect(JSON.stringify(geom(f.id).coordinates[1])).toBe(before);
    // double-click a hole vertex: the hole shrinks to a triangle, once more removes the hole
    handle("vertex", 4).dispatchEvent(new MouseEvent("dblclick", { bubbles: true }));
    expect(geom(f.id).coordinates[1]).toHaveLength(4);
    handle("vertex", 4).dispatchEvent(new MouseEvent("dblclick", { bubbles: true }));
    expect(geom(f.id).coordinates).toHaveLength(1);
  });
  it("refuses a hole outside the shape", () => {
    setup();
    const f = drawPoly([[100, 100], [300, 100], [300, 300], [100, 300]]);
    const invalid: string[] = []; d.on("invalid", (e) => invalid.push(e.message));
    d.startHole(f.id);
    [[500, 400], [650, 400], [650, 550], [500, 550]].forEach(([x, y]) => click(x!, y!)); key("Enter");
    expect(invalid[0]).toMatch(/hole must lie inside/);
    expect(geom(f.id).coordinates).toHaveLength(1);
  });
  it("adds parts: point to MultiPoint, line to MultiLineString, polygon to MultiPolygon, and edits every part", () => {
    setup();
    d.setMode("point"); click(100, 100);
    const p = map!.features.list()[0]!; d.startPart(p.id); click(200, 100);
    expect(geom(p.id).type).toBe("MultiPoint"); expect(geom(p.id).coordinates).toHaveLength(2);
    expect(el.querySelectorAll('[data-role="vertex"]')).toHaveLength(2);
    d.setMode("line"); click(100, 300); click(200, 350); click(200, 350);
    const l = map!.features.list().at(-1)!; d.startPart(l.id); click(300, 300); click(400, 350); click(400, 350);
    expect(geom(l.id).type).toBe("MultiLineString"); expect(geom(l.id).coordinates).toHaveLength(2);
    expect(el.querySelectorAll('[data-role="mid"]')).toHaveLength(2);
    const a = drawPoly([[450, 100], [550, 100], [550, 200], [450, 200]]);
    d.startPart(a.id); [[600, 300], [700, 300], [700, 400], [600, 400]].forEach(([x, y]) => click(x!, y!)); key("Enter");
    expect(geom(a.id).type).toBe("MultiPolygon"); expect(geom(a.id).coordinates).toHaveLength(2);
    expect(el.querySelectorAll('[data-role="vertex"]')).toHaveLength(8);
    // dragging a vertex of the second part moves only that part
    const second = JSON.stringify(geom(a.id).coordinates[0]);
    dragEl(handle("vertex", 5), [700, 300], [740, 260]);
    expect(JSON.stringify(geom(a.id).coordinates[0])).toBe(second);
    expect(geom(a.id).coordinates[1][0][0]).not.toBeUndefined();
    d.undo(); d.undo();
    expect(geom(a.id).type).toBe("Polygon");
  });
  it("selects several shapes with Shift/Ctrl/Cmd and merges, intersects, subtracts or excludes them in one undo step", async () => {
    setup();
    const a = drawPoly([[100, 100], [400, 100], [400, 400], [100, 400]]);
    const b = drawPoly([[300, 250], [600, 250], [600, 500], [300, 500]]);
    await new Promise((r) => setTimeout(r, 80));
    const g = (id: string) => el.querySelector<SVGGElement>(`.tuimap-feature[data-id="${id}"]`)!;
    el.dispatchEvent(Object.assign(new MouseEvent("pointerdown", { bubbles: true, clientX: 200, clientY: 200 }), { pointerId: 1 }));
    g(a.id).dispatchEvent(new MouseEvent("click", { bubbles: true, clientX: 200, clientY: 200 }));
    el.dispatchEvent(Object.assign(new MouseEvent("pointerdown", { bubbles: true, shiftKey: true, clientX: 500, clientY: 400 }), { pointerId: 1 }));
    g(b.id).dispatchEvent(new MouseEvent("click", { bubbles: true, shiftKey: true, clientX: 500, clientY: 400 }));
    expect(d.selection).toEqual([a.id, b.id]);
    expect(el.querySelectorAll('[data-role="vertex"]')).toHaveLength(0);          // no handles for a multi-selection
    expect(el.querySelectorAll(".tuimap-draw-outline--multi")).toHaveLength(2);
    const area = (id: string) => measure(shapeOf(map!.features.get(id)!)!).area!;
    const aArea = area(a.id), bArea = area(b.id);
    const merged = d.combine("union")!;
    expect(map!.features.get(a.id)).toBeUndefined(); expect(map!.features.get(b.id)).toBeUndefined();
    expect(area(merged.id)).toBeLessThan(aArea + bArea); expect(area(merged.id)).toBeGreaterThan(Math.max(aArea, bArea));
    d.undo();
    expect(map!.features.get(a.id)).toBeDefined(); expect(map!.features.get(b.id)).toBeDefined(); expect(map!.features.get(merged.id)).toBeUndefined();
    const inter = d.combine("intersection", [a.id, b.id])!;
    const interArea = area(inter.id);
    expect(interArea).toBeGreaterThan(0); expect(interArea).toBeLessThan(Math.min(aArea, bArea));
    d.undo();
    const diff = d.combine("difference", [a.id, b.id])!;
    expect(area(diff.id) / (aArea - interArea)).toBeCloseTo(1, 3);
    d.undo();
    const x = d.combine("xor", [a.id, b.id])!;
    expect(geom(x.id).type).toBe("MultiPolygon");                     // two L-shaped pieces that touch only at corners
    d.undo();
  });
  it("subtracting a shape from the middle of another leaves a polygon with a hole; disjoint areas merge into a MultiPolygon; lines cannot be combined", () => {
    setup();
    const outer = drawPoly([[100, 100], [700, 100], [700, 500], [100, 500]]);
    d.setMode("circle"); click(400, 300); click(480, 300);
    const circle = map!.features.list().at(-1)!;
    const hole = d.combine("difference", [outer.id, circle.id])!;
    expect(geom(hole.id).type).toBe("Polygon"); expect(geom(hole.id).coordinates).toHaveLength(2);
    const far = drawPoly([[720, 520], [780, 520], [780, 580], [720, 580]]);
    const two = d.combine("union", [hole.id, far.id])!;
    expect(geom(two.id).type).toBe("MultiPolygon"); expect(geom(two.id).coordinates).toHaveLength(2);
    d.setMode("line"); click(50, 50); click(90, 90); click(90, 90);
    const invalid: string[] = []; d.on("invalid", (e) => invalid.push(e.message));
    expect(d.combine("union", [two.id, map!.features.list().at(-1)!.id])).toBeNull();
    expect(invalid[0]).toMatch(/Only areas/);
    expect(d.combine("intersection", [two.id])).toBeNull();            // needs two shapes
  });
  it("toolbar shows hole, part, fix and merge actions only when they apply", async () => {
    setup();
    const bar = createDrawToolbar(map!, d); 
    const labels = () => [...el.querySelectorAll<HTMLButtonElement>(".tuimap-draw-context button")].map((b) => b.textContent);
    expect(el.querySelector<HTMLElement>(".tuimap-draw-context")!.hidden).toBe(true);
    const a = drawPoly([[100, 100], [400, 100], [400, 400], [100, 400]]);
    expect(labels()).toEqual(["Add hole", "Add part"]);
    el.querySelector<HTMLButtonElement>('[aria-label="Cut a hole in the selected area"]')!.click();
    expect(labels()).toEqual(["Cancel"]);
    expect(el.querySelector(".tuimap-draw-hint")!.textContent).toMatch(/outline the hole/);
    key("Escape"); key("Escape");
    d.select(a.id);
    const b = drawPoly([[300, 250], [600, 250], [600, 500], [300, 500]]);
    d.select(a.id); d.select(b.id, { additive: true });
    expect(labels()).toEqual(["Merge", "Intersect", "Subtract", "Exclude"]);
    el.querySelector<HTMLButtonElement>('[aria-label="Merge the selected areas into one"]')!.click();
    expect(map!.features.list()).toHaveLength(1);
    d.undo();
    const bow = drawPoly([[500, 100], [650, 250], [650, 100], [500, 250]]);
    expect(labels()).toContain("Fix crossings");
    el.querySelector<HTMLButtonElement>('[aria-label="Split the crossing polygon into valid parts"]')!.click();
    expect(geom(bow.id).type).toBe("MultiPolygon");
    bar.destroy();
  });
});

describe("handle placement after edits (regression: handles sat at the corner until the next redraw)", () => {
  const where = () => [...el.querySelectorAll<SVGElement>('[data-role="vertex"]')].map((h) => [+h.getAttribute("cx")!, +h.getAttribute("cy")!]);
  it("handles are in place right after a vertex is removed, a hole is added, or crossings are fixed", () => {
    setup();
    const f = drawSquare();
    handle("vertex", 0).dispatchEvent(new MouseEvent("dblclick", { bubbles: true }));
    const verts = (id: string) => (map!.features.get(id)!.geometry as { coordinates: number[][][] }).coordinates[0]!.slice(0, -1).map((c) => map!.surface!.latLngToPoint([c[1]!, c[0]!]));
    const expected = verts(f.id);
    expect(where()).toHaveLength(expected.length);
    where().forEach(([x, y], i) => { expect(x).toBeCloseTo(expected[i]!.x, 0); expect(y).toBeCloseTo(expected[i]!.y, 0); });
    d.startHole(f.id); [[450, 350], [480, 350], [480, 380]].forEach(([x, y]) => click(x!, y!)); key("Enter");
    expect(where().every(([x, y]) => x! > 0 && y! > 0)).toBe(true);
    expect(where()).toHaveLength(6);
  });
  it("a right click on an edge dot does not add a vertex", () => {
    setup();
    const f = drawSquare();
    const before = JSON.stringify(map!.features.get(f.id)!.geometry);
    const mid = el.querySelector('[data-role="mid"]')!;
    const e = new MouseEvent("pointerdown", { bubbles: true, button: 2, clientX: 350, clientY: 160 }); Object.defineProperty(e, "pointerId", { value: 1 });
    mid.dispatchEvent(e);
    expect(JSON.stringify(map!.features.get(f.id)!.geometry)).toBe(before);
  });
  it("keyboard shortcuts keep working after a toolbar action removes the button that was pressed", async () => {
    setup();
    const bar = createDrawToolbar(map!, d);
    const a = drawSquare(); const b = (() => { d.setMode("rectangle"); click(500, 100); click(700, 250); return map!.features.list().at(-1)!; })();
    d.select(a.id); d.select(b.id, { additive: true });
    el.querySelector<HTMLButtonElement>('[aria-label="Merge the selected areas into one"]')!.focus();
    el.querySelector<HTMLButtonElement>('[aria-label="Merge the selected areas into one"]')!.click();
    await Promise.resolve();
    expect(el.contains(document.activeElement) || document.activeElement === el).toBe(true);
    bar.destroy();
  });
});

describe("selection and cleanup", () => {
  it("selecting a shape selects only that shape: handles and outline belong to it alone", async () => {
    setup();
    const a = drawSquare();
    d.setMode("rectangle"); click(500, 100); click(700, 250);
    const b = map!.features.list().at(-1)!;
    await new Promise((r) => setTimeout(r, 80));
    el.querySelector<SVGGElement>(`.tuimap-feature[data-id="${a.id}"]`)!.dispatchEvent(new MouseEvent("click", { bubbles: true, clientX: 350, clientY: 260 }));
    expect(d.selectedId).toBe(a.id);
    expect(el.querySelectorAll('[data-role="vertex"]')).toHaveLength(4);
    expect(el.querySelectorAll('[data-role="outline"]')).toHaveLength(1);
    el.querySelector<SVGGElement>(`.tuimap-feature[data-id="${b.id}"]`)!.dispatchEvent(new MouseEvent("click", { bubbles: true, clientX: 600, clientY: 180 }));
    expect(d.selectedId).toBe(b.id);
    expect(el.querySelectorAll('[data-role="outline"]')).toHaveLength(1);
    // the other shape is untouched
    expect(map!.features.get(a.id)).toBeDefined();
    expect(d.list()).toEqual([a.id, b.id]);
  });
  it("clicking empty map hides the outline and handles; the shape itself stays", async () => {
    setup();
    const f = drawSquare();
    await new Promise((r) => setTimeout(r, 80));
    expect(el.querySelectorAll('[data-role="vertex"]').length).toBeGreaterThan(0);
    click(60, 520);
    expect(d.selectedId).toBeNull();
    expect(el.querySelectorAll('[data-role]')).toHaveLength(0);
    expect(map!.features.get(f.id)).toBeDefined();
    expect(el.querySelectorAll(".tuimap-feature")).toHaveLength(1);
  });
  it("hides the snap indicator once a shape is finished or the tool changes", () => {
    setup();
    drawSquare(el, d as never);
    d.setMode("polygon"); click(250, 160);               // start near an existing vertex so it snaps
    ptr(el, "pointermove", 252, 162);
    expect(el.querySelector<SVGElement>(".tuimap-draw-snap")!.style.display).toBe("");
    d.setMode("select");
    expect(el.querySelector<SVGElement>(".tuimap-draw-snap")!.style.display).toBe("none");
  });
});

describe("click-through and layering", () => {
  it("a press on a selected shape that never moves still reaches the shape (popup toggles)", async () => {
    setup();
    const f = drawSquare();
    await new Promise((r) => setTimeout(r, 80)); // clicks right after a tool placed something are swallowed on purpose
    map!.features.setPopup(f.id, "Zone");
    const clicks: string[] = []; map!.events.on("feature:click", (e) => clicks.push(e.id));
    ptr(handle("body"), "pointerdown", 400, 300); ptr(document, "pointerup", 400, 300);
    expect(clicks).toEqual([f.id]);
    expect(el.querySelector(".tuimap-popup")).not.toBeNull();
    ptr(handle("body"), "pointerdown", 400, 300); ptr(document, "pointerup", 400, 300);
    expect(el.querySelector(".tuimap-popup")).toBeNull();
  });
  it("ignores right and middle button presses on handles", () => {
    setup();
    const f = drawSquare(); const before = JSON.stringify(coords(f));
    const h = handle("vertex", 0);
    ptr(h, "pointerdown", 250, 160, { button: 2 }); ptr(document, "pointermove", 300, 200); ptr(document, "pointerup", 300, 200, { button: 2 });
    expect(JSON.stringify(coords(map!.features.get(f.id)!))).toBe(before);
  });
  it("drawing tools see through markers, vehicles and shapes", () => {
    setup();
    d.setMode("polygon");
    expect(el.classList.contains("tuimap-drawing")).toBe(true);
    d.setMode("select");
    expect(el.classList.contains("tuimap-drawing")).toBe(false);
  });
});

describe("GeoJSON and lifecycle", () => {
  it("exports and re-imports without changing a coordinate, keeping circles exact", () => {
    setup();
    drawSquare();
    d.setMode("circle"); click(150, 450); click(200, 470);
    d.setMode("line"); click(100, 100); click(100, 150); click(100, 150);
    const exported = d.exportGeoJSON();
    expect(exported.features).toHaveLength(3);
    const json = JSON.parse(JSON.stringify(exported));
    d.dispose(); map!.destroy();
    setup();
    const result = d.importGeoJSON(json);
    expect(result.skipped).toEqual([]);
    expect(result.added).toHaveLength(3);
    const again = JSON.parse(JSON.stringify(d.exportGeoJSON()));
    expect(again.features.map((f: { geometry: unknown }) => f.geometry)).toEqual(json.features.map((f: { geometry: unknown }) => f.geometry));
    expect(again.features[1].properties.shape).toEqual(json.features[1].properties.shape);
    d.undo();
    expect(map!.features.list()).toHaveLength(0);
  });
  it("imports every geometry type, splits a GeometryCollection, and skips only what is unusable", () => {
    setup();
    const r = d.importGeoJSON({ type: "FeatureCollection", features: [
      { type: "Feature", properties: {}, geometry: { type: "MultiPoint", coordinates: [[0, 0], [1, 1]] } },
      { type: "Feature", properties: {}, geometry: { type: "Point", coordinates: [0, 95] } },
      { type: "Feature", properties: {}, geometry: { type: "Polygon", coordinates: [[[0, 0], [1, 1], [0, 1], [1, 0], [0, 0]]] } },
      { type: "Feature", id: 7, properties: {}, geometry: { type: "Point", coordinates: [10, 10] } },
      { type: "Feature", id: "gc", properties: { name: "mixed" }, geometry: { type: "GeometryCollection", geometries: [{ type: "Point", coordinates: [20, 20] }, { type: "LineString", coordinates: [[0, 0], [1, 1]] }] } },
      { type: "Feature", properties: {}, geometry: { type: "Polygon", coordinates: [[[0, 0], [10, 0], [10, 10], [0, 10], [0, 0]], [[2, 2], [4, 2], [4, 4], [2, 4], [2, 2]]] } },
    ] });
    expect(r.skipped.map((s) => s.index)).toEqual([1]);            // only the out-of-range coordinate; the bow-tie is kept (with a warning)
    expect(r.added).toHaveLength(6);                                // multipoint, bow-tie, point 7, two collection members, polygon with hole
    expect(r.added).toContain("gc-1"); expect(r.added).toContain("gc-2");
    expect(map!.features.get("gc-1")!.properties["name"]).toBe("mixed");
    expect(d.importGeoJSON({ nope: true }).skipped[0]!.index).toBe(-1);
  });
  it("adopts existing features and drops all listeners and DOM on dispose", () => {
    setup();
    map!.features.add({ id: "x", geometry: { type: "Point", coordinates: [77.2, 28.6] } });
    d.adopt("x");
    expect(d.list()).toEqual(["x"]);
    d.select("x");
    expect(d.selectedId).toBe("x");
    d.dispose();
    expect(el.querySelector(".tuimap-draw-layer")).toBeNull();
    key("p");
    expect(d.mode).toBe("select");
  });
});

describe("toolbar", () => {
  it("switches tools, reflects history and selection, and shows hints and errors", () => {
    setup();
    const bar = createDrawToolbar(map!, d);
    const btn = (label: string) => el.querySelector<HTMLButtonElement>(`[aria-label="${label}"]`)!;
    expect(btn("Select and edit").getAttribute("aria-pressed")).toBe("true");
    expect(btn("Undo").disabled).toBe(true);
    btn("Draw a polygon").click();
    expect(btn("Draw a polygon").getAttribute("aria-pressed")).toBe("true");
    expect(el.querySelector(".tuimap-draw-hint")!.textContent).toMatch(/start a polygon/);
    click(300, 200);
    expect(el.querySelector(".tuimap-draw-hint")!.textContent).toMatch(/Click to add corners/);
    key("Enter");
    expect(el.querySelector(".tuimap-draw-hint")!.textContent).toMatch(/Add more points/);
    key("Escape");
    sq.forEach(([x, y]) => click(x, y)); key("Enter");
    expect(btn("Undo").disabled).toBe(false);
    expect(btn("Delete selected shape").disabled).toBe(false);
    btn("Delete selected shape").click();
    expect(map!.features.list()).toHaveLength(0);
    btn("Undo").click();
    expect(map!.features.list()).toHaveLength(1);
    bar.destroy();
    expect(el.querySelector(".tuimap-draw-toolbar")).toBeNull();
  });
  it("can sit at the left, right and corners, with the hint opening only on hover or focus", () => {
    setup();
    for (const pos of ["top-left", "top-right", "bottom-left", "bottom-right", "bottom-center", "left", "right"] as const) {
      const bar = createDrawToolbar(map!, d, { position: pos });
      expect(el.querySelector(".tuimap-draw-toolbar")!.classList.contains(`tuimap-draw-toolbar--${pos}`)).toBe(true);
      bar.destroy();
    }
    const bar = createDrawToolbar(map!, d);
    const root = el.querySelector<HTMLElement>(".tuimap-draw-toolbar")!;
    expect(root.classList.contains("tuimap-draw-toolbar--hints-hover")).toBe(true);
    expect(root.classList.contains("tuimap-draw-toolbar--hint-open")).toBe(false);
    root.dispatchEvent(new Event("pointerenter"));
    expect(root.classList.contains("tuimap-draw-toolbar--hint-open")).toBe(true);
    root.dispatchEvent(new Event("pointerleave"));
    expect(root.classList.contains("tuimap-draw-toolbar--hint-open")).toBe(false);
    root.querySelector("button")!.dispatchEvent(new FocusEvent("focusin", { bubbles: true }));
    expect(root.classList.contains("tuimap-draw-toolbar--hint-open")).toBe(true);
    bar.destroy();
    const always = createDrawToolbar(map!, d, { hints: "always" });
    expect(el.querySelector(".tuimap-draw-toolbar")!.classList.contains("tuimap-draw-toolbar--hints-always")).toBe(true);
    always.destroy();
    const off = createDrawToolbar(map!, d, { hints: false });
    expect(el.querySelector<HTMLElement>(".tuimap-draw-hint")!.hidden).toBe(true);
    off.destroy();
  });
  it("opens the hint by itself when a shape is invalid, then closes it", () => {
    vi.useFakeTimers();
    try {
      setup();
      const bar = createDrawToolbar(map!, d);
      const root = el.querySelector<HTMLElement>(".tuimap-draw-toolbar")!;
      d.setMode("polygon"); click(300, 200); click(400, 200); key("Enter");
      expect(root.classList.contains("tuimap-draw-toolbar--hint-open")).toBe(true);
      vi.advanceTimersByTime(3000);
      expect(root.classList.contains("tuimap-draw-toolbar--hint-open")).toBe(false);
      bar.destroy();
    } finally { vi.useRealTimers(); }
  });
  it("takes your own buttons, icons, labels, class and mount element", () => {
    setup();
    const mount = document.createElement("section");
    document.body.append(mount);
    const seen: string[] = [];
    const bar = createDrawToolbar(map!, d, {
      mount, className: "my-bar", position: "left",
      labels: { polygon: "Polygone" },
      icons: { circle: ["M2 2h20v20H2z"], rectangle: () => Object.assign(document.createElement("i"), { className: "my-icon" }) },
      renderButton: (b) => {
        seen.push(b.id);
        if (b.id === "undo") { const own = document.createElement("a"); own.className = "own-undo"; own.setAttribute("role", "button"); return own; }
        if (b.id === "line") b.element.classList.add("tweaked");
      },
    });
    expect(mount.contains(bar.element)).toBe(true);
    expect(el.querySelector(".tuimap-draw-toolbar")).toBeNull();           // not on the map
    expect(bar.element.classList.contains("my-bar")).toBe(true);
    expect(seen).toEqual(expect.arrayContaining(["select", "point", "line", "polygon", "rectangle", "circle", "undo", "redo", "delete"]));
    expect(bar.element.querySelector('[aria-label="Polygone"]')).not.toBeNull();
    expect(bar.element.querySelector(".my-icon")).not.toBeNull();
    expect(bar.element.querySelector('[data-tuimap-tool="circle"] path')!.getAttribute("d")).toBe("M2 2h20v20H2z");
    expect(bar.element.querySelector('[data-tuimap-tool="line"]')!.classList.contains("tweaked")).toBe(true);
    const undo = bar.element.querySelector<HTMLElement>(".own-undo")!;
    expect(undo.getAttribute("aria-disabled")).toBe("true");              // nothing to undo yet
    undo.click();                                                          // ignored while disabled
    drawSquare();
    expect(undo.getAttribute("aria-disabled")).toBe("false");
    undo.click();
    expect(map!.features.list()).toHaveLength(0);
    bar.element.querySelector<HTMLElement>('[data-tuimap-tool="polygon"]')!.click();
    expect(bar.element.querySelector('[data-tuimap-tool="polygon"]')!.getAttribute("aria-pressed")).toBe("true");
    bar.destroy();
    expect(mount.querySelector(".tuimap-draw-toolbar")).toBeNull();
  });
});
