// Spatial helpers on a sphere. Coordinates are [latitude, longitude] in degrees, distances in meters.
// Everything sits behind the SpatialService interface so a different engine (for example Turf) can replace it.
import type { LatLng, LatLngBounds } from "../types.js";

export const EARTH_RADIUS = 6371008.8;
const rad = (d: number) => (d * Math.PI) / 180;
const deg = (r: number) => (r * 180) / Math.PI;

export interface SpatialService {
  distance(a: LatLng, b: LatLng): number;
  bearing(a: LatLng, b: LatLng): number;
  destination(from: LatLng, bearing: number, meters: number): LatLng;
  pathLength(path: readonly LatLng[]): number;
  ringArea(ring: readonly LatLng[]): number;
  pointInRing(point: LatLng, ring: readonly LatLng[]): boolean;
  distanceToRing(point: LatLng, ring: readonly LatLng[]): number;
  ringSelfIntersects(ring: readonly LatLng[]): boolean;
  circleRing(center: LatLng, radius: number, steps?: number): LatLng[];
  bounds(points: readonly LatLng[]): LatLngBounds;
}

/** Great-circle distance (haversine) */
export function distance(a: LatLng, b: LatLng): number {
  const dLat = rad(b[0] - a[0]), dLng = rad(b[1] - a[1]);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a[0])) * Math.cos(rad(b[0])) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_RADIUS * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** Initial bearing from a to b, 0..360 degrees clockwise from north */
export function bearing(a: LatLng, b: LatLng): number {
  const dLng = rad(b[1] - a[1]);
  const y = Math.sin(dLng) * Math.cos(rad(b[0]));
  const x = Math.cos(rad(a[0])) * Math.sin(rad(b[0])) - Math.sin(rad(a[0])) * Math.cos(rad(b[0])) * Math.cos(dLng);
  return (deg(Math.atan2(y, x)) + 360) % 360;
}

export function destination(from: LatLng, brg: number, meters: number): LatLng {
  const d = meters / EARTH_RADIUS, b = rad(brg), lat1 = rad(from[0]), lng1 = rad(from[1]);
  const lat2 = Math.asin(Math.sin(lat1) * Math.cos(d) + Math.cos(lat1) * Math.sin(d) * Math.cos(b));
  const lng2 = lng1 + Math.atan2(Math.sin(b) * Math.sin(d) * Math.cos(lat1), Math.cos(d) - Math.sin(lat1) * Math.sin(lat2));
  return [deg(lat2), ((deg(lng2) + 540) % 360) - 180];
}

export function pathLength(path: readonly LatLng[]): number {
  let total = 0;
  for (let i = 1; i < path.length; i++) total += distance(path[i - 1], path[i]);
  return total;
}

/** Area of a ring in square meters (spherical, Chamberlain-Duquette). The ring may be open or closed. */
export function ringArea(ring: readonly LatLng[]): number {
  const n = ring.length;
  if (n < 3) return 0;
  let sum = 0;
  for (let i = 0; i < n; i++) {
    const p1 = ring[i], p2 = ring[(i + 1) % n];
    sum += rad(p2[1] - p1[1]) * (2 + Math.sin(rad(p1[0])) + Math.sin(rad(p2[0])));
  }
  return Math.abs((sum * EARTH_RADIUS * EARTH_RADIUS) / 2);
}

/** Ray casting. Points on the edge may count either way. */
export function pointInRing(point: LatLng, ring: readonly LatLng[]): boolean {
  let inside = false;
  const [y, x] = point;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [yi, xi] = ring[i], [yj, xj] = ring[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/** Meters from a point to the nearest edge of a ring, using a local flat approximation */
export function distanceToRing(point: LatLng, ring: readonly LatLng[]): number {
  const kx = Math.cos(rad(point[0])) * EARTH_RADIUS * (Math.PI / 180), ky = EARTH_RADIUS * (Math.PI / 180);
  const px = 0, py = 0;
  let best = Infinity;
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i], b = ring[(i + 1) % ring.length];
    const ax = (a[1] - point[1]) * kx, ay = (a[0] - point[0]) * ky, bx = (b[1] - point[1]) * kx, by = (b[0] - point[0]) * ky;
    const dx = bx - ax, dy = by - ay, len2 = dx * dx + dy * dy;
    const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / len2));
    best = Math.min(best, Math.hypot(ax + t * dx - px, ay + t * dy - py));
  }
  return best;
}

const orient = (a: LatLng, b: LatLng, c: LatLng) => (b[1] - a[1]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[1] - a[1]);
export function segmentsCross(a: LatLng, b: LatLng, c: LatLng, d: LatLng): boolean {
  const o1 = orient(a, b, c), o2 = orient(a, b, d), o3 = orient(c, d, a), o4 = orient(c, d, b);
  return o1 * o2 < 0 && o3 * o4 < 0;
}

/** True when two non-adjacent edges of the ring cross each other */
export function ringSelfIntersects(ring: readonly LatLng[]): boolean {
  const n = ring.length;
  if (n < 4) return false;
  for (let i = 0; i < n; i++) {
    const a = ring[i], b = ring[(i + 1) % n];
    for (let j = i + 2; j < n; j++) {
      if (i === 0 && j === n - 1) continue; // first and last edge share a vertex
      if (segmentsCross(a, b, ring[j], ring[(j + 1) % n])) return true;
    }
  }
  return false;
}

/** A closed-less ring approximating a circle (first point is not repeated) */
export function circleRing(center: LatLng, radius: number, steps = 64): LatLng[] {
  return Array.from({ length: steps }, (_, i) => destination(center, (360 * i) / steps, radius));
}

export function bounds(points: readonly LatLng[]): LatLngBounds {
  let s = 90, w = 180, n = -90, e = -180;
  for (const [lat, lng] of points) { s = Math.min(s, lat); n = Math.max(n, lat); w = Math.min(w, lng); e = Math.max(e, lng); }
  return [s, w, n, e];
}

export const spatial: SpatialService = { distance, bearing, destination, pathLength, ringArea, pointInRing, distanceToRing, ringSelfIntersects, circleRing, bounds };

export function formatDistance(meters: number): string {
  return meters >= 1000 ? `${(meters / 1000).toFixed(meters >= 100000 ? 0 : 2)} km` : `${Math.round(meters)} m`;
}
export function formatArea(sqm: number): string {
  if (sqm >= 1e6) return `${(sqm / 1e6).toFixed(sqm >= 1e8 ? 0 : 2)} km\u00b2`;
  if (sqm >= 1e4) return `${(sqm / 1e4).toFixed(2)} ha`;
  return `${Math.round(sqm)} m\u00b2`;
}

// ---------------------------------------------------------------- Google-Maps-style geometry helpers
/** Point a `fraction` (0..1) of the way along the great circle from a to b */
export function interpolate(a: LatLng, b: LatLng, fraction: number): LatLng {
  const d = distance(a, b) / EARTH_RADIUS;
  if (d < 1e-12) return [a[0], a[1]];
  const [la1, lo1, la2, lo2] = [rad(a[0]), rad(a[1]), rad(b[0]), rad(b[1])];
  const A = Math.sin((1 - fraction) * d) / Math.sin(d), B = Math.sin(fraction * d) / Math.sin(d);
  const x = A * Math.cos(la1) * Math.cos(lo1) + B * Math.cos(la2) * Math.cos(lo2);
  const y = A * Math.cos(la1) * Math.sin(lo1) + B * Math.cos(la2) * Math.sin(lo2);
  const z = A * Math.sin(la1) + B * Math.sin(la2);
  return [deg(Math.atan2(z, Math.hypot(x, y))), deg(Math.atan2(y, x))];
}

/** Add points along the great circle between neighbours so a line drawn on a flat map follows the curve of the Earth */
export function geodesicPath(points: readonly LatLng[], maxSegmentMeters = 100_000): LatLng[] {
  const out: LatLng[] = [];
  points.forEach((p, i) => {
    if (i === 0) { out.push(p); return; }
    const prev = points[i - 1], steps = Math.min(512, Math.ceil(distance(prev, p) / maxSegmentMeters));
    for (let k = 1; k < steps; k++) out.push(interpolate(prev, p, k / steps));
    out.push(p);
  });
  return out;
}

/** Google's encoded polyline format (precision 5), e.g. what routing services return */
export function encodePolyline(points: readonly LatLng[], precision = 5): string {
  const f = 10 ** precision;
  let last: [number, number] = [0, 0], out = "";
  const put = (v: number) => { v = v < 0 ? ~(v << 1) : v << 1; while (v >= 0x20) { out += String.fromCharCode((0x20 | (v & 0x1f)) + 63); v >>= 5; } out += String.fromCharCode(v + 63); };
  for (const [lat, lng] of points) {
    const la = Math.round(lat * f), lo = Math.round(lng * f);
    put(la - last[0]); put(lo - last[1]);
    last = [la, lo];
  }
  return out;
}
export function decodePolyline(encoded: string, precision = 5): LatLng[] {
  const f = 10 ** precision, out: LatLng[] = [];
  let i = 0, lat = 0, lng = 0;
  const get = () => { let shift = 0, result = 0, b: number; do { b = encoded.charCodeAt(i++) - 63; result |= (b & 0x1f) << shift; shift += 5; } while (b >= 0x20 && i < encoded.length + 1); return result & 1 ? ~(result >> 1) : result >> 1; };
  while (i < encoded.length) { lat += get(); lng += get(); out.push([lat / f, lng / f]); }
  return out;
}

/** True when the point lies within `toleranceMeters` of the path (or of the ring's outline if `closed`) */
export function isLocationOnEdge(point: LatLng, path: readonly LatLng[], toleranceMeters = 1, closed = false): boolean {
  const n = closed ? path.length : path.length - 1;
  const kx = Math.cos(rad(point[0])) * EARTH_RADIUS * (Math.PI / 180), ky = EARTH_RADIUS * (Math.PI / 180);
  for (let i = 0; i < n; i++) {
    const a = path[i], b = path[(i + 1) % path.length];
    const ax = (a[1] - point[1]) * kx, ay = (a[0] - point[0]) * ky, bx = (b[1] - point[1]) * kx, by = (b[0] - point[0]) * ky;
    const dx = bx - ax, dy = by - ay, len2 = dx * dx + dy * dy;
    const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, (-ax * dx - ay * dy) / len2));
    if (Math.hypot(ax + t * dx, ay + t * dy) <= toleranceMeters) return true;
  }
  return false;
}

/** Point in a polygon with holes: inside the outer ring and outside every hole */
export function containsLocation(point: LatLng, polygon: { ring: readonly LatLng[]; holes?: readonly (readonly LatLng[])[] }): boolean {
  return pointInRing(point, polygon.ring) && !(polygon.holes ?? []).some((h) => pointInRing(point, h));
}

export function boundsContain(b: LatLngBounds, p: LatLng): boolean { return p[0] >= b[0] && p[0] <= b[2] && p[1] >= b[1] && p[1] <= b[3]; }
export function extendBounds(b: LatLngBounds, p: LatLng): LatLngBounds { return [Math.min(b[0], p[0]), Math.min(b[1], p[1]), Math.max(b[2], p[0]), Math.max(b[3], p[1])]; }

/** The same calculations under the names Google Maps' geometry library uses, for people moving code over */
export const spherical = {
  computeDistanceBetween: distance,
  computeHeading: bearing,
  computeOffset: destination,
  computeLength: pathLength,
  /** Area of a ring in square meters */
  computeArea: ringArea,
  interpolate,
};

// ---------------------------------------------------------------- positions and sample points
/** Every position of a GeoJSON geometry (or of anything with `coordinates`) as [lat, lng], in order */
export function positionsOf(geometry: { coordinates?: unknown; geometries?: unknown[] } | null | undefined): LatLng[] {
  const out: LatLng[] = [];
  const walk = (c: unknown): void => { if (Array.isArray(c) && typeof c[0] === "number") out.push([c[1] as number, c[0]]); else if (Array.isArray(c)) c.forEach(walk); };
  if (geometry?.geometries) for (const g of geometry.geometries) out.push(...positionsOf(g as { coordinates?: unknown }));
  else walk(geometry?.coordinates);
  return out;
}
/** A repeatable random number generator (0 up to 1): the same seed gives the same numbers on every machine */
export function seededRandom(seed = 1): () => number { let s = seed >>> 0; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32); }
/** `count` points in a bell-shaped cloud around a center; `spread` is the standard deviation in degrees. Handy for sample data. */
export function gaussianPoints(center: LatLng, count: number, spread = 0.05, random: () => number = Math.random): LatLng[] {
  const g = () => Math.sqrt(-2 * Math.log(1 - random())) * Math.cos(2 * Math.PI * random());
  return Array.from({ length: count }, () => [center[0] + g() * spread, center[1] + g() * spread] as LatLng);
}
/** `count` points spread evenly over a disc of `radius` meters (a sunflower spiral, so they never overlap) */
export function spiralPoints(center: LatLng, count: number, radius = 5000): LatLng[] {
  return Array.from({ length: count }, (_, i) => destination(center, (i * 137.508) % 360, Math.sqrt((i + 0.5) / count) * radius));
}
/** `count` points on a circle of `radius` meters, the first at bearing `start` (degrees from north, clockwise) */
export function ringPoints(center: LatLng, count: number, radius: number, start = 0): LatLng[] {
  return Array.from({ length: count }, (_, i) => destination(center, (start + (360 * i) / count) % 360, radius));
}
/** `count` random points inside a disc of `radius` meters */
export function scatterPoints(center: LatLng, count: number, radius: number, random: () => number = Math.random): LatLng[] {
  return Array.from({ length: count }, () => destination(center, random() * 360, Math.sqrt(random()) * radius));
}
