import type { Geometry } from "geojson";
import { circleRing, distance, formatArea, formatDistance, pathLength, pointInRing, ringArea, ringSelfIntersects, segmentsCross } from "../geo/index.js";
import type { LatLng, MapFeature } from "../types.js";

export type ShapeKind = "point" | "multipoint" | "line" | "multiline" | "polygon" | "multipolygon" | "rectangle" | "circle";

export interface PolygonParts { ring: LatLng[]; holes?: LatLng[][] }

/** What the user drew. The GeoJSON geometry is derived from it, never the other way round. */
export type Shape =
  | { kind: "point"; at: LatLng }
  | { kind: "multipoint"; points: LatLng[] }
  | { kind: "line"; points: LatLng[] }
  | { kind: "multiline"; lines: LatLng[][] }
  /** `ring` is the outside; each entry of `holes` is a cut-out. Rings are open (the first point is not repeated). */
  | { kind: "polygon"; ring: LatLng[]; holes?: LatLng[][] }
  | { kind: "multipolygon"; polygons: PolygonParts[] }
  /** Two opposite corners; edges follow latitude and longitude */
  | { kind: "rectangle"; a: LatLng; b: LatLng }
  | { kind: "circle"; center: LatLng; radius: number };

const pos = (p: LatLng): [number, number] => [p[1], p[0]];
const ll = (c: readonly number[]): LatLng => [c[1]!, c[0]!];
const closed = (ring: readonly LatLng[]) => [...ring, ring[0]!].map(pos);

export function rectangleRing(a: LatLng, b: LatLng): LatLng[] {
  const s = Math.min(a[0], b[0]), n = Math.max(a[0], b[0]), w = Math.min(a[1], b[1]), e = Math.max(a[1], b[1]);
  return [[s, w], [s, e], [n, e], [n, w]];
}

/** GeoJSON for a shape. Circles are polygons plus `properties.shape` with the exact center and radius. */
export function toGeometry(shape: Shape): Geometry {
  switch (shape.kind) {
    case "point": return { type: "Point", coordinates: pos(shape.at) };
    case "multipoint": return { type: "MultiPoint", coordinates: shape.points.map(pos) };
    case "line": return { type: "LineString", coordinates: shape.points.map(pos) };
    case "multiline": return { type: "MultiLineString", coordinates: shape.lines.map((l) => l.map(pos)) };
    case "polygon": return { type: "Polygon", coordinates: [closed(shape.ring), ...(shape.holes ?? []).map(closed)] };
    case "multipolygon": return { type: "MultiPolygon", coordinates: shape.polygons.map((p) => [closed(p.ring), ...(p.holes ?? []).map(closed)]) };
    case "rectangle": return { type: "Polygon", coordinates: [closed(rectangleRing(shape.a, shape.b))] };
    case "circle": return { type: "Polygon", coordinates: [closed(circleRing(shape.center, shape.radius, 64))] };
  }
}

const openRing = (coords: number[][]): LatLng[] => {
  const r = coords.map(ll);
  if (r.length > 1 && r[0]![0] === r[r.length - 1]![0] && r[0]![1] === r[r.length - 1]![1]) r.pop();
  return r;
};

/** Read a shape back from a feature: prefers `properties.shape`, falls back to the geometry type. GeometryCollection is not one shape (see explodeGeometry). */
export function shapeOf(f: Pick<MapFeature, "geometry" | "properties">): Shape | null {
  const s = f.properties["shape"] as Shape | undefined;
  if (s && typeof s === "object" && "kind" in s) {
    if (s.kind === "circle" && s.center && s.radius > 0) return { kind: "circle", center: [...s.center], radius: s.radius };
    if (s.kind === "rectangle" && s.a && s.b) return { kind: "rectangle", a: [...s.a], b: [...s.b] };
  }
  const g = f.geometry;
  switch (g.type) {
    case "Point": return { kind: "point", at: ll(g.coordinates) };
    case "MultiPoint": return { kind: "multipoint", points: g.coordinates.map(ll) };
    case "LineString": return { kind: "line", points: g.coordinates.map(ll) };
    case "MultiLineString": return { kind: "multiline", lines: g.coordinates.map((l) => l.map(ll)) };
    case "Polygon": return g.coordinates.length > 1 ? { kind: "polygon", ring: openRing(g.coordinates[0]!), holes: g.coordinates.slice(1).map(openRing) } : { kind: "polygon", ring: openRing(g.coordinates[0]!) };
    case "MultiPolygon": return { kind: "multipolygon", polygons: g.coordinates.map((p) => (p.length > 1 ? { ring: openRing(p[0]!), holes: p.slice(1).map(openRing) } : { ring: openRing(p[0]!) })) };
    default: return null;
  }
}

/** Split a GeometryCollection (recursively) into its members; any other geometry is returned as is */
export function explodeGeometry(g: Geometry): Geometry[] {
  return g.type === "GeometryCollection" ? g.geometries.flatMap(explodeGeometry) : [g];
}

/** The part of a shape that is stored in `properties.shape` (only circle and rectangle need it) */
export function shapeProperty(shape: Shape): Record<string, unknown> {
  if (shape.kind === "circle") return { shape: { kind: "circle", center: [...shape.center], radius: shape.radius } };
  if (shape.kind === "rectangle") return { shape: { kind: "rectangle", a: [...shape.a], b: [...shape.b] } };
  return {};
}

// ---------------------------------------------------------------- parts: one generic way to edit every kind of shape
/** A run of points the user can edit: a line, or one ring of a polygon. `id` is [group, ring]: group is the line/polygon index, ring 0 is the outside. */
export interface Part { pts: LatLng[]; closed: boolean; id: [number, number] }

export const partMin = (p: Part) => (p.closed ? 3 : 2);

/** Editable parts of a shape. Rectangles list their four corners and circles their center, but are edited by their own rules. */
export function partsOf(shape: Shape): Part[] {
  switch (shape.kind) {
    case "point": return [{ pts: [shape.at], closed: false, id: [0, 0] }];
    case "multipoint": return shape.points.map((p, i) => ({ pts: [p], closed: false, id: [i, 0] as [number, number] }));
    case "line": return [{ pts: shape.points, closed: false, id: [0, 0] }];
    case "multiline": return shape.lines.map((l, i) => ({ pts: l, closed: false, id: [i, 0] as [number, number] }));
    case "polygon": return [{ pts: shape.ring, closed: true, id: [0, 0] }, ...(shape.holes ?? []).map((h, k) => ({ pts: h, closed: true, id: [0, k + 1] as [number, number] }))];
    case "multipolygon": return shape.polygons.flatMap((p, i) => [{ pts: p.ring, closed: true, id: [i, 0] as [number, number] }, ...(p.holes ?? []).map((h, k) => ({ pts: h, closed: true, id: [i, k + 1] as [number, number] }))]);
    case "rectangle": return [{ pts: rectangleRing(shape.a, shape.b), closed: true, id: [0, 0] }];
    case "circle": return [{ pts: [shape.center], closed: false, id: [0, 0] }];
  }
}

/** Rebuild a shape of the same kind from edited parts. A hole or part that has too few points is dropped; null if nothing valid is left. */
export function withParts(shape: Shape, parts: Part[]): Shape | null {
  const groups = new Map<number, Part[]>();
  for (const p of parts) { if (p.pts.length >= (p.closed ? 3 : 1)) (groups.get(p.id[0]) ?? groups.set(p.id[0], []).get(p.id[0])!).push(p); }
  const ordered = [...groups.entries()].sort((a, b) => a[0] - b[0]).map(([, ps]) => ps.sort((a, b) => a.id[1] - b.id[1]));
  switch (shape.kind) {
    case "point": return parts[0] && parts[0].pts[0] ? { kind: "point", at: parts[0].pts[0] } : null;
    case "multipoint": { const pts = ordered.map((g) => g[0]!.pts[0]!); return pts.length ? { kind: "multipoint", points: pts } : null; }
    case "line": return parts[0] && parts[0].pts.length >= 2 ? { kind: "line", points: parts[0].pts } : null;
    case "multiline": { const lines = ordered.map((g) => g[0]!.pts).filter((l) => l.length >= 2); return lines.length ? { kind: "multiline", lines } : null; }
    case "polygon": { const g = ordered[0]; if (!g || g[0]!.id[1] !== 0) return null; const holes = g.slice(1).map((h) => h.pts); return holes.length ? { kind: "polygon", ring: g[0]!.pts, holes } : { kind: "polygon", ring: g[0]!.pts }; }
    case "multipolygon": {
      const polygons = ordered.filter((g) => g[0]!.id[1] === 0).map((g) => { const holes = g.slice(1).map((h) => h.pts); return holes.length ? { ring: g[0]!.pts, holes } : { ring: g[0]!.pts }; });
      return polygons.length ? { kind: "multipolygon", polygons } : null;
    }
    default: return null; // rectangle and circle are not edited vertex by vertex
  }
}

const cloneParts = (parts: Part[]): Part[] => parts.map((p) => ({ ...p, pts: [...p.pts] }));
const find = (parts: Part[], id: [number, number]) => parts.find((p) => p.id[0] === id[0] && p.id[1] === id[1]);

export function movePoint(shape: Shape, id: [number, number], index: number, at: LatLng): Shape | null {
  const parts = cloneParts(partsOf(shape)), p = find(parts, id);
  if (!p || index < 0 || index >= p.pts.length) return null;
  p.pts[index] = at;
  return withParts(shape, parts);
}

/** Insert a point on the edge that starts at `edge` (for a closed ring the last edge wraps to the first point) */
export function insertPoint(shape: Shape, id: [number, number], edge: number, at: LatLng): Shape | null {
  const parts = cloneParts(partsOf(shape)), p = find(parts, id);
  if (!p || edge < 0 || edge >= p.pts.length || (!p.closed && edge >= p.pts.length - 1)) return null;
  p.pts.splice(edge + 1, 0, at);
  return withParts(shape, parts);
}

/** Remove a point. Holes and extra parts that fall below their minimum disappear; the last outside ring or line cannot. */
export function removePoint(shape: Shape, id: [number, number], index: number): Shape | null {
  const parts = cloneParts(partsOf(shape)), p = find(parts, id);
  if (!p || index < 0 || index >= p.pts.length) return null;
  if (p.pts.length > partMin(p)) { p.pts.splice(index, 1); return withParts(shape, parts); }
  if (shape.kind === "point" || shape.kind === "rectangle" || shape.kind === "circle") return null;
  if (shape.kind === "multipoint" && parts.length > 1) return withParts(shape, parts.filter((x) => x !== p));
  const isOutside = id[1] === 0;
  const groupsLeft = new Set(parts.filter((x) => x.id[1] === 0).map((x) => x.id[0])).size;
  if (!isOutside) return withParts(shape, parts.filter((x) => x !== p));                 // a hole with too few points just goes away
  if ((shape.kind === "multiline" || shape.kind === "multipolygon") && groupsLeft > 1) return withParts(shape, parts.filter((x) => x.id[0] !== id[0]));
  return null;
}

/** Every vertex, for snapping and handles */
export function verticesOf(shape: Shape): LatLng[] { return partsOf(shape).flatMap((p) => p.pts); }

/** Apply a function to every coordinate (used to move a whole shape) */
export function mapShape(shape: Shape, fn: (p: LatLng) => LatLng): Shape {
  switch (shape.kind) {
    case "point": return { kind: "point", at: fn(shape.at) };
    case "multipoint": return { kind: "multipoint", points: shape.points.map(fn) };
    case "line": return { kind: "line", points: shape.points.map(fn) };
    case "multiline": return { kind: "multiline", lines: shape.lines.map((l) => l.map(fn)) };
    case "polygon": return shape.holes?.length ? { kind: "polygon", ring: shape.ring.map(fn), holes: shape.holes.map((h) => h.map(fn)) } : { kind: "polygon", ring: shape.ring.map(fn) };
    case "multipolygon": return { kind: "multipolygon", polygons: shape.polygons.map((p) => (p.holes?.length ? { ring: p.ring.map(fn), holes: p.holes.map((h) => h.map(fn)) } : { ring: p.ring.map(fn) })) };
    case "rectangle": return { kind: "rectangle", a: fn(shape.a), b: fn(shape.b) };
    case "circle": return { kind: "circle", center: fn(shape.center), radius: shape.radius };
  }
}

/** Turn a shape with an exact definition (circle, rectangle) into a plain polygon so it can take holes or vertex edits */
export function asPolygon(shape: Shape): Shape {
  if (shape.kind === "rectangle") return { kind: "polygon", ring: rectangleRing(shape.a, shape.b) };
  if (shape.kind === "circle") return { kind: "polygon", ring: circleRing(shape.center, shape.radius, 64) };
  return shape;
}

// ---------------------------------------------------------------- validation
export interface ValidateOptions {
  /** What to do with a polygon whose edges cross each other: "reject" it, or "allow" it and only report a warning (default "reject" here; Drawing defaults to "allow") */
  selfIntersection?: "reject" | "allow";
}

const ringsCross = (a: readonly LatLng[], b: readonly LatLng[]): boolean => {
  for (let i = 0; i < a.length; i++) for (let j = 0; j < b.length; j++) if (segmentsCross(a[i]!, a[(i + 1) % a.length]!, b[j]!, b[(j + 1) % b.length]!)) return true;
  return false;
};

function polygonIssues(p: PolygonParts): { errors: string[]; warnings: string[] } {
  const errors: string[] = [], warnings: string[] = [];
  const rings = [p.ring, ...(p.holes ?? [])];
  if (rings.some((r) => r.length < 3)) errors.push("A polygon needs at least three points.");
  else {
    if (rings.some(ringSelfIntersects)) warnings.push("The polygon crosses itself.");
    else if (ringArea(p.ring) < 1e-3) errors.push("The polygon has no area.");
    for (const h of p.holes ?? []) {
      if (h.some((pt) => !pointInRing(pt, p.ring)) || ringsCross(h, p.ring)) errors.push("A hole must lie inside the polygon.");
    }
    const holes = p.holes ?? [];
    for (let i = 0; i < holes.length; i++) for (let j = i + 1; j < holes.length; j++) if (ringsCross(holes[i]!, holes[j]!)) warnings.push("Two holes overlap.");
  }
  return { errors, warnings };
}

/** Everything wrong with a shape, split into hard errors (cannot be saved) and warnings (valid to draw, questionable as GeoJSON) */
export function checkShape(shape: Shape): { errors: string[]; warnings: string[] } {
  const errors: string[] = [], warnings: string[] = [];
  switch (shape.kind) {
    case "point": break;
    case "multipoint": if (!shape.points.length) errors.push("Add at least one point."); break;
    case "line": if (new Set(shape.points.map((p) => p.join(","))).size < 2) errors.push("A line needs at least two different points."); break;
    case "multiline":
      if (!shape.lines.length) errors.push("Add at least one line.");
      if (shape.lines.some((l) => new Set(l.map((p) => p.join(","))).size < 2)) errors.push("Every line needs at least two different points.");
      break;
    case "polygon": { const r = polygonIssues(shape); errors.push(...r.errors); warnings.push(...r.warnings); break; }
    case "multipolygon": {
      if (!shape.polygons.length) errors.push("Add at least one polygon.");
      shape.polygons.forEach((p) => { const r = polygonIssues(p); errors.push(...r.errors); warnings.push(...r.warnings); });
      for (let i = 0; i < shape.polygons.length; i++) for (let j = i + 1; j < shape.polygons.length; j++) if (ringsCross(shape.polygons[i]!.ring, shape.polygons[j]!.ring)) warnings.push("Two parts overlap.");
      break;
    }
    case "rectangle": if (shape.a[0] === shape.b[0] || shape.a[1] === shape.b[1]) errors.push("The rectangle has no area."); break;
    case "circle": if (!(shape.radius > 0)) errors.push("The circle needs a radius."); else if (shape.radius > 2e7) errors.push("The circle is larger than the Earth."); break;
  }
  return { errors: [...new Set(errors)], warnings: [...new Set(warnings)] };
}

/** Returns a message when the shape cannot be saved, or null */
export function validateShape(shape: Shape, options: ValidateOptions = {}): string | null {
  const { errors, warnings } = checkShape(shape);
  if (errors.length) return errors[0]!;
  if ((options.selfIntersection ?? "reject") === "reject" && warnings.some((w) => /crosses/.test(w))) return "The polygon crosses itself.";
  return null;
}

// ---------------------------------------------------------------- measurement
export interface Measurement { length?: number; perimeter?: number; area?: number; radius?: number; width?: number; height?: number; label: string }

const polygonArea = (p: PolygonParts) => Math.max(0, ringArea(p.ring) - (p.holes ?? []).reduce((s, h) => s + ringArea(h), 0));
const polygonPerimeter = (p: PolygonParts) => [p.ring, ...(p.holes ?? [])].reduce((s, r) => s + pathLength([...r, r[0]!]), 0);

export function measure(shape: Shape): Measurement {
  switch (shape.kind) {
    case "point": return { label: `${shape.at[0].toFixed(5)}, ${shape.at[1].toFixed(5)}` };
    case "multipoint": return { label: `${shape.points.length} points` };
    case "line": { const length = pathLength(shape.points); return { length, label: formatDistance(length) }; }
    case "multiline": { const length = shape.lines.reduce((s, l) => s + pathLength(l), 0); return { length, label: `${shape.lines.length} lines \u00b7 ${formatDistance(length)}` }; }
    case "polygon": {
      const area = polygonArea(shape), perimeter = polygonPerimeter(shape);
      return { area, perimeter, label: `${formatArea(area)} \u00b7 ${formatDistance(perimeter)}${shape.holes?.length ? ` \u00b7 ${shape.holes.length} hole${shape.holes.length === 1 ? "" : "s"}` : ""}` };
    }
    case "multipolygon": {
      const area = shape.polygons.reduce((s, p) => s + polygonArea(p), 0), perimeter = shape.polygons.reduce((s, p) => s + polygonPerimeter(p), 0);
      return { area, perimeter, label: `${shape.polygons.length} parts \u00b7 ${formatArea(area)}` };
    }
    case "rectangle": {
      const r = rectangleRing(shape.a, shape.b);
      const width = distance(r[0]!, r[1]!), height = distance(r[1]!, r[2]!), area = ringArea(r);
      return { width, height, area, perimeter: 2 * (width + height), label: `${formatDistance(width)} \u00d7 ${formatDistance(height)} \u00b7 ${formatArea(area)}` };
    }
    case "circle": { const area = Math.PI * shape.radius ** 2; return { radius: shape.radius, area, perimeter: 2 * Math.PI * shape.radius, label: `r ${formatDistance(shape.radius)} \u00b7 ${formatArea(area)}` }; }
  }
}
