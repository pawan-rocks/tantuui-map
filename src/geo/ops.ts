// Polygon boolean operations (union, intersection, difference, xor) on [latitude, longitude] shapes,
// backed by the `polygon-clipping` package. Holes and multi-part results are handled.
import polygonClipping from "polygon-clipping";
import type { LatLng } from "../types.js";

/** One polygon: the outside ring then any holes. Rings are open (first point not repeated). */
export interface PolyRings { ring: LatLng[]; holes: LatLng[][] }
export type BooleanOp = "union" | "intersection" | "difference" | "xor";

type Pair = [number, number];
type Ring = Pair[];
type Poly = Ring[];

const closeRing = (r: readonly LatLng[]): Ring => [...r, r[0]!].map((p): Pair => [p[1], p[0]]);
const toPoly = (p: PolyRings): Poly => [closeRing(p.ring), ...p.holes.map(closeRing)];
const openRing = (r: Ring): LatLng[] => r.slice(0, -1).map((c): LatLng => [c[1], c[0]]);

/**
 * Combine polygons. `subject` is the first operand, `others` the rest (for "difference" they are cut out of the subject).
 * The result may be empty, one polygon, or several separate parts, each with holes.
 */
export function booleanOp(op: BooleanOp, subject: PolygonSet, ...others: PolygonSet[]): PolyRings[] {
  const a = subject.map(toPoly), rest = others.map((o) => o.map(toPoly));
  const out = polygonClipping[op](a, ...rest) as Poly[];
  return out.map((p) => ({ ring: openRing(p[0]!), holes: p.slice(1).map(openRing) }));
}
export type PolygonSet = PolyRings[];

/** Split a polygon whose edges cross itself into the separate valid parts it is made of (a bow-tie becomes two triangles) */
export function unkink(p: PolyRings): PolyRings[] { return booleanOp("union", [p]); }
