import { describe, expect, it } from "vitest";
import { asPolygon, checkShape, explodeGeometry, insertPoint, mapShape, measure, movePoint, partsOf, removePoint, shapeOf, shapeProperty, toGeometry, validateShape, verticesOf, type Shape } from "../src/draw/model.js";
import { distance } from "../src/geo/index.js";

describe("draw model", () => {
  it("builds GeoJSON in [lng, lat] order and closes polygon rings", () => {
    expect(toGeometry({ kind: "point", at: [10, 20] })).toEqual({ type: "Point", coordinates: [20, 10] });
    const g = toGeometry({ kind: "polygon", ring: [[0, 0], [0, 1], [1, 1]] });
    expect(g.type === "Polygon" && g.coordinates[0]).toEqual([[0, 0], [1, 0], [1, 1], [0, 0]]);
  });
  it("round-trips shapes through a feature without changing coordinates", () => {
    const shapes: Shape[] = [
      { kind: "point", at: [28.6139, 77.209] },
      { kind: "line", points: [[1, 2], [3, 4], [5, 6.5]] },
      { kind: "polygon", ring: [[0, 0], [0, 1], [1, 1], [1, 0]] },
      { kind: "rectangle", a: [10, 20], b: [12, 25] },
      { kind: "circle", center: [28.6, 77.2], radius: 1234.5 },
    ];
    for (const s of shapes) {
      const back = shapeOf({ geometry: toGeometry(s), properties: shapeProperty(s) });
      expect(back).toEqual(s);
    }
  });
  it("circles are 64-point polygons at the right radius", () => {
    const s: Shape = { kind: "circle", center: [28.6, 77.2], radius: 500 };
    const g = toGeometry(s);
    const ring = g.type === "Polygon" ? g.coordinates[0]! : [];
    expect(ring).toHaveLength(65);
    expect(distance([28.6, 77.2], [ring[10]![1]!, ring[10]![0]!])).toBeCloseTo(500, 0);
  });
  it("reads every GeoJSON geometry, including holes and multi-part shapes", () => {
    expect(shapeOf({ geometry: { type: "LineString", coordinates: [[1, 2], [3, 4]] }, properties: {} })).toEqual({ kind: "line", points: [[2, 1], [4, 3]] });
    const holed = { type: "Polygon" as const, coordinates: [[[0, 0], [4, 0], [4, 4], [0, 0]], [[1, 1], [2, 1], [2, 2], [1, 1]]] };
    expect(shapeOf({ geometry: holed, properties: {} })).toEqual({ kind: "polygon", ring: [[0, 0], [0, 4], [4, 4]], holes: [[[1, 1], [1, 2], [2, 2]]] });
    expect(shapeOf({ geometry: { type: "MultiPoint", coordinates: [[0, 0], [1, 2]] }, properties: {} })).toEqual({ kind: "multipoint", points: [[0, 0], [2, 1]] });
    expect(shapeOf({ geometry: { type: "MultiLineString", coordinates: [[[0, 0], [1, 1]], [[2, 2], [3, 3]]] }, properties: {} })?.kind).toBe("multiline");
    expect(shapeOf({ geometry: { type: "MultiPolygon", coordinates: [[[[0, 0], [1, 0], [1, 1], [0, 0]]], [[[5, 5], [6, 5], [6, 6], [5, 5]]]] }, properties: {} })?.kind).toBe("multipolygon");
    expect(shapeOf({ geometry: { type: "GeometryCollection", geometries: [] }, properties: {} })).toBeNull();
    expect(explodeGeometry({ type: "GeometryCollection", geometries: [{ type: "Point", coordinates: [0, 0] }, { type: "GeometryCollection", geometries: [{ type: "LineString", coordinates: [[0, 0], [1, 1]] }] }] }).map((g) => g.type)).toEqual(["Point", "LineString"]);
  });
  it("round-trips holes and multi-part shapes through GeoJSON without changing a coordinate", () => {
    const shapes: Shape[] = [
      { kind: "polygon", ring: [[0, 0], [0, 10], [10, 10], [10, 0]], holes: [[[2, 2], [2, 4], [4, 4]], [[6, 6], [6, 8], [8, 8]]] },
      { kind: "multipolygon", polygons: [{ ring: [[0, 0], [0, 1], [1, 1]] }, { ring: [[5, 5], [5, 9], [9, 9], [9, 5]], holes: [[[6, 6], [6, 7], [7, 7]]] }] },
      { kind: "multiline", lines: [[[0, 0], [1, 1]], [[2, 2], [3, 3], [4, 3]]] },
      { kind: "multipoint", points: [[1, 2], [3, 4], [5, 6]] },
    ];
    for (const s of shapes) expect(shapeOf({ geometry: toGeometry(s), properties: {} })).toEqual(s);
  });
  it("edits any part of any shape: move, insert, remove (holes and parts that get too small go away)", () => {
    const poly: Shape = { kind: "polygon", ring: [[0, 0], [0, 10], [10, 10], [10, 0]], holes: [[[2, 2], [2, 4], [4, 4]]] };
    expect(movePoint(poly, [0, 1], 2, [3, 5])).toMatchObject({ holes: [[[2, 2], [2, 4], [3, 5]]] });
    expect((insertPoint(poly, [0, 0], 3, [5, 0]) as { ring: unknown[] }).ring).toHaveLength(5);                 // the closing edge wraps around
    expect((removePoint(poly, [0, 1], 0) as { holes?: unknown[] }).holes ?? []).toHaveLength(0);                // a hole with 2 points left disappears
    expect(removePoint({ kind: "polygon", ring: [[0, 0], [0, 1], [1, 1]] }, [0, 0], 0)).toBeNull();            // the last outside ring cannot shrink
    const multi: Shape = { kind: "multipolygon", polygons: [{ ring: [[0, 0], [0, 1], [1, 1]] }, { ring: [[5, 5], [5, 9], [9, 9]] }] };
    expect((removePoint(multi, [1, 0], 0) as { polygons: unknown[] }).polygons).toHaveLength(1);                // a whole part can go if another remains
    const mp: Shape = { kind: "multipoint", points: [[0, 0], [1, 1]] };
    expect((removePoint(mp, [1, 0], 0) as { points: unknown[] }).points).toHaveLength(1);
    expect(removePoint({ kind: "point", at: [0, 0] }, [0, 0], 0)).toBeNull();
    expect(partsOf(poly).map((p) => p.id.join("-"))).toEqual(["0-0", "0-1"]);
    expect(asPolygon({ kind: "rectangle", a: [0, 0], b: [1, 1] }).kind).toBe("polygon");
  });
  it("validates", () => {
    expect(validateShape({ kind: "line", points: [[0, 0], [0, 0]] })).toMatch(/two different/);
    expect(validateShape({ kind: "polygon", ring: [[0, 0], [0, 1]] })).toMatch(/three/);
    expect(validateShape({ kind: "polygon", ring: [[0, 0], [1, 1], [0, 1], [1, 0]] })).toMatch(/crosses/);
    expect(validateShape({ kind: "polygon", ring: [[0, 0], [0, 1], [1, 1], [1, 0]] })).toBeNull();
    expect(validateShape({ kind: "rectangle", a: [1, 1], b: [1, 5] })).toMatch(/no area/);
    expect(validateShape({ kind: "circle", center: [0, 0], radius: 0 })).toMatch(/radius/);
    expect(validateShape({ kind: "circle", center: [0, 0], radius: 1e9 })).toMatch(/larger/);
  });
  it("validates holes, crossings and multi-part shapes; crossings can be a warning instead of an error", () => {
    const outer: [number, number][] = [[0, 0], [0, 10], [10, 10], [10, 0]];
    expect(checkShape({ kind: "polygon", ring: outer, holes: [[[2, 2], [2, 4], [4, 4]]] })).toEqual({ errors: [], warnings: [] });
    expect(checkShape({ kind: "polygon", ring: outer, holes: [[[12, 12], [12, 14], [14, 14]]] }).errors[0]).toMatch(/hole must lie inside/);
    expect(checkShape({ kind: "polygon", ring: outer, holes: [[[5, 5], [5, 15], [8, 8]]] }).errors[0]).toMatch(/hole must lie inside/);
    expect(checkShape({ kind: "polygon", ring: outer, holes: [[[1, 1], [1, 6], [6, 6]], [[3, 1], [3, 8], [8, 8]]] }).warnings).toContain("Two holes overlap.");
    const bow: Shape = { kind: "polygon", ring: [[0, 0], [1, 1], [0, 1], [1, 0]] };
    expect(checkShape(bow).warnings).toContain("The polygon crosses itself.");
    expect(validateShape(bow)).toMatch(/crosses/);
    expect(validateShape(bow, { selfIntersection: "allow" })).toBeNull();
    expect(checkShape({ kind: "multipolygon", polygons: [{ ring: [[0, 0], [0, 5], [5, 5], [5, 0]] }, { ring: [[3, 3], [3, 8], [8, 8], [8, 3]] }] }).warnings).toContain("Two parts overlap.");
    expect(checkShape({ kind: "multiline", lines: [[[0, 0], [0, 0]]] }).errors.length).toBe(1);
    expect(checkShape({ kind: "multipoint", points: [] }).errors.length).toBe(1);
  });
  it("measures holes and multi-part shapes", () => {
    const full = measure({ kind: "polygon", ring: [[0, 0], [0, 1], [1, 1], [1, 0]] }).area!;
    const holed = measure({ kind: "polygon", ring: [[0, 0], [0, 1], [1, 1], [1, 0]], holes: [[[0.25, 0.25], [0.25, 0.75], [0.75, 0.75], [0.75, 0.25]]] });
    expect(holed.area! / full).toBeCloseTo(0.75, 2);
    expect(holed.label).toContain("1 hole");
    expect(measure({ kind: "multipolygon", polygons: [{ ring: [[0, 0], [0, 1], [1, 1], [1, 0]] }, { ring: [[5, 5], [5, 6], [6, 6], [6, 5]] }] }).label).toMatch(/^2 parts/);
    expect(measure({ kind: "multiline", lines: [[[0, 0], [0, 1]], [[1, 0], [1, 1]]] }).length).toBeGreaterThan(200000);
    expect(measure({ kind: "multipoint", points: [[0, 0], [1, 1]] }).label).toBe("2 points");
  });
  it("measures", () => {
    expect(measure({ kind: "line", points: [[0, 0], [0, 1]] }).length).toBeCloseTo(111195, -2);
    expect(measure({ kind: "circle", center: [0, 0], radius: 1000 }).label).toBe("r 1.00 km \u00b7 3.14 km\u00b2");
    const r = measure({ kind: "rectangle", a: [0, 0], b: [1, 1] });
    expect(r.width).toBeCloseTo(111195, -2);
    expect(r.area! / 1e6).toBeCloseTo(12364, -2);
  });
  it("lists handles and maps shapes", () => {
    expect(verticesOf({ kind: "rectangle", a: [0, 0], b: [2, 3] })).toEqual([[0, 0], [0, 3], [2, 3], [2, 0]]);
    expect(verticesOf({ kind: "circle", center: [5, 5], radius: 1 })).toEqual([[5, 5]]);
    expect(mapShape({ kind: "circle", center: [1, 1], radius: 7 }, (p) => [p[0] + 1, p[1] + 1])).toEqual({ kind: "circle", center: [2, 2], radius: 7 });
  });
});
