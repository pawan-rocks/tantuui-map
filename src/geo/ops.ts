// Polygon boolean operations (union, intersection, difference, xor) on [latitude, longitude] shapes.
// Written for this package, with no dependencies. Holes and multi-part results are handled.
//
// How it works:
//   1. Every ring edge is put on an integer grid of 1e-9 degrees (about 0.1 mm). Edges are cut at every
//      crossing, touch and overlap until no two edges meet except at shared end points.
//   2. Without crossings, the edges between two neighbouring x values keep a fixed bottom-to-top order.
//      Counting the edges below a point (even-odd rule, per input polygon) tells which polygons contain it.
//   3. An edge is kept when the chosen operation says "inside" on one side and "outside" on the other.
//   4. Kept edges are chained into rings (inside on the left), tidied, and holes are matched to their outer ring.
import type { LatLng } from "../types.js";
/** One polygon: the outside ring then any holes. Rings are open (first point not repeated). */
export interface PolyRings { ring: LatLng[]; holes: LatLng[][] }
export type BooleanOp = "union" | "intersection" | "difference" | "xor";
export type PolygonSet = PolyRings[];

const SCALE = 1e9;      // grid steps per degree
const NEAR = 3;         // grid steps within which a point counts as lying on an edge
const MAX_PASSES = 8;   // limit for the "cut until nothing crosses" loop
const TAU = Math.PI * 2;

/** An edge between two grid vertices. `a` sorts before `b` (by x, then y). `owners` lists the input polygons that own it. */
interface Edge { a: number; b: number; owners: number[] }

class Grid {
  x: number[] = []; y: number[] = [];
  private ids = new Map<string, number>();
  id(gx: number, gy: number): number {
    const key = `${gx},${gy}`; let i = this.ids.get(key);
    if (i === undefined) { i = this.x.length; this.x.push(gx); this.y.push(gy); this.ids.set(key, i); }
    return i;
  }
  /** Lowest-first order: by x, then y. */
  before(i: number, j: number): boolean { return this.x[i] < this.x[j] || (this.x[i] === this.x[j] && this.y[i] < this.y[j]); }
}

/** Distance test: does vertex `p` lie on the inside of segment s1-s2 (not at an end), within NEAR steps? */
function onSegment(g: Grid, p: number, s1: number, s2: number): boolean {
  if (p === s1 || p === s2) return false;
  const dx = g.x[s2] - g.x[s1], dy = g.y[s2] - g.y[s1], len2 = dx * dx + dy * dy;
  if (len2 === 0) return false;
  const px = g.x[p] - g.x[s1], py = g.y[p] - g.y[s1];
  const t = (px * dx + py * dy) / len2;
  if (t <= 0 || t >= 1) return false;
  return Math.abs(px * dy - py * dx) / Math.sqrt(len2) <= NEAR;
}

/** One pass: cut edges where they touch or cross. Returns the new edge list and whether anything was cut. */
function cutPass(g: Grid, edges: Edge[]): { edges: Edge[]; changed: boolean } {
  const order = edges.map((_, i) => i).sort((i, j) => g.x[edges[i].a] - g.x[edges[j].a]);
  const cuts = new Map<number, Set<number>>();
  const add = (e: number, v: number) => { let s = cuts.get(e); if (!s) cuts.set(e, s = new Set()); s.add(v); };
  for (let oi = 0; oi < order.length; oi++) {
    const i = order[oi], ei = edges[i];
    const iMaxX = g.x[ei.b], iMinY = Math.min(g.y[ei.a], g.y[ei.b]), iMaxY = Math.max(g.y[ei.a], g.y[ei.b]);
    for (let oj = oi + 1; oj < order.length; oj++) {
      const j = order[oj], ej = edges[j];
      if (g.x[ej.a] > iMaxX + NEAR) break;
      if (Math.max(g.y[ej.a], g.y[ej.b]) < iMinY - NEAR || Math.min(g.y[ej.a], g.y[ej.b]) > iMaxY + NEAR) continue;
      let touched = false;
      if (onSegment(g, ej.a, ei.a, ei.b)) { add(i, ej.a); touched = true; }
      if (onSegment(g, ej.b, ei.a, ei.b)) { add(i, ej.b); touched = true; }
      if (onSegment(g, ei.a, ej.a, ej.b)) { add(j, ei.a); touched = true; }
      if (onSegment(g, ei.b, ej.a, ej.b)) { add(j, ei.b); touched = true; }
      if (touched) continue;
      const rx = g.x[ei.b] - g.x[ei.a], ry = g.y[ei.b] - g.y[ei.a];
      const sx = g.x[ej.b] - g.x[ej.a], sy = g.y[ej.b] - g.y[ej.a];
      const denom = rx * sy - ry * sx;
      if (denom === 0) continue;
      const qx = g.x[ej.a] - g.x[ei.a], qy = g.y[ej.a] - g.y[ei.a];
      const t = (qx * sy - qy * sx) / denom, u = (qx * ry - qy * rx) / denom;
      if (!(t > 0 && t < 1 && u > 0 && u < 1)) continue;
      const v = g.id(Math.round(g.x[ei.a] + t * rx), Math.round(g.y[ei.a] + t * ry));
      if (v !== ei.a && v !== ei.b) add(i, v);
      if (v !== ej.a && v !== ej.b) add(j, v);
    }
  }
  if (!cuts.size) return { edges, changed: false };
  const next: Edge[] = [];
  edges.forEach((e, i) => {
    const c = cuts.get(i);
    if (!c) { next.push(e); return; }
    const chain = [e.a, ...[...c].sort((p, q) => (g.before(p, q) ? -1 : 1)), e.b];
    for (let k = 0; k + 1 < chain.length; k++) if (chain[k] !== chain[k + 1]) next.push({ a: chain[k], b: chain[k + 1], owners: e.owners });
  });
  return { edges: merge(next), changed: true };
}

/** Join edges that sit on the same two vertices; the owners add up. */
function merge(edges: Edge[]): Edge[] {
  const seen = new Map<string, Edge>(), out: Edge[] = [];
  for (const e of edges) {
    const key = `${e.a}:${e.b}`, prev = seen.get(key);
    if (prev) prev.owners = prev.owners.concat(e.owners);
    else { const copy = { a: e.a, b: e.b, owners: e.owners.slice() }; seen.set(key, copy); out.push(copy); }
  }
  return out;
}

function signedArea(g: Grid, ring: number[]): number {
  let s = 0;
  for (let i = 0; i < ring.length; i++) { const p = ring[i], q = ring[(i + 1) % ring.length]; s += g.x[p] * g.y[q] - g.x[q] * g.y[p]; }
  return s / 2;
}

/** Drop vertices that sit on a straight line between their neighbours. */
function tidy(g: Grid, ring: number[]): number[] {
  let pts = ring;
  for (let again = true; again && pts.length >= 3;) {
    again = false; const out: number[] = [];
    for (let i = 0; i < pts.length; i++) {
      const p = pts[(i + pts.length - 1) % pts.length], c = pts[i], n = pts[(i + 1) % pts.length];
      const ax = g.x[c] - g.x[p], ay = g.y[c] - g.y[p], bx = g.x[n] - g.x[c], by = g.y[n] - g.y[c];
      if (Math.abs(ax * by - ay * bx) <= 1e-9 * Math.hypot(ax, ay) * Math.hypot(bx, by)) again = true; else out.push(c);
    }
    pts = out;
  }
  return pts;
}

/** 1 inside, 0 on the boundary, -1 outside. */
function locate(g: Grid, v: number, ring: number[]): number {
  const px = g.x[v], py = g.y[v]; let inside = false;
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i], b = ring[(i + 1) % ring.length];
    const ax = g.x[a], ay = g.y[a], bx = g.x[b], by = g.y[b];
    const cross = (px - ax) * (by - ay) - (py - ay) * (bx - ax);
    if (Math.abs(cross) <= NEAR * Math.hypot(bx - ax, by - ay) && px >= Math.min(ax, bx) - NEAR && px <= Math.max(ax, bx) + NEAR && py >= Math.min(ay, by) - NEAR && py <= Math.max(ay, by) + NEAR) return 0;
    if ((ay > py) !== (by > py) && px < ax + ((py - ay) / (by - ay)) * (bx - ax)) inside = !inside;
  }
  return inside ? 1 : -1;
}

const toGrid = (g: Grid, p: LatLng): number => g.id(Math.round(p[1] * SCALE), Math.round(p[0] * SCALE));
const fromGrid = (g: Grid, v: number): LatLng => [g.y[v] / SCALE, g.x[v] / SCALE];

/**
 * Combine polygons. `subject` is the first operand, `others` the rest (for "difference" they are cut out of the subject).
 * The result may be empty, one polygon, or several separate parts, each with holes.
 */
export function booleanOp(op: BooleanOp, subject: PolygonSet, ...others: PolygonSet[]): PolyRings[] {
  const sets = [subject, ...others], g = new Grid();
  const setOf: number[] = []; let raw: Edge[] = [];
  sets.forEach((set, k) => set.forEach((poly) => {
    const owner = setOf.length; setOf.push(k);
    for (const r of [poly.ring, ...poly.holes]) {
      if (r.length < 3) continue;
      const ids = r.map((p) => toGrid(g, p));
      for (let i = 0; i < ids.length; i++) {
        const p = ids[i], q = ids[(i + 1) % ids.length];
        if (p !== q) raw.push(g.before(p, q) ? { a: p, b: q, owners: [owner] } : { a: q, b: p, owners: [owner] });
      }
    }
  }));
  let edges = merge(raw); raw = [];
  for (let pass = 0; pass < MAX_PASSES; pass++) { const r = cutPass(g, edges); edges = r.edges; if (!r.changed) break; }
  if (!edges.length) return [];

  // Non-vertical edges, and the sorted list of x values that slabs are built from.
  const slanted = edges.filter((e) => g.x[e.a] < g.x[e.b]);
  const xs = [...new Set(edges.flatMap((e) => [g.x[e.a], g.x[e.b]]))].sort((p, q) => p - q);
  const xIndex = new Map(xs.map((x, i) => [x, i]));
  const parity = new Uint8Array(setOf.length), insideSet = new Array<boolean>(sets.length).fill(false);

  /** Which operands contain the point (x, y)? `x` lies strictly inside a slab, so no edge ends there. */
  const scan = (x: number, y: number): void => {
    parity.fill(0);
    for (const f of slanted) {
      const x1 = g.x[f.a], x2 = g.x[f.b];
      if (x <= x1 || x >= x2) continue;
      const y1 = g.y[f.a];
      if (y1 + ((g.y[f.b] - y1) * (x - x1)) / (x2 - x1) < y) for (const o of f.owners) parity[o] ^= 1;
    }
  };
  const verdict = (flip?: number[]): boolean => {
    if (flip) for (const o of flip) parity[o] ^= 1;
    insideSet.fill(false);
    for (let o = 0; o < parity.length; o++) if (parity[o]) insideSet[setOf[o]] = true;
    if (flip) for (const o of flip) parity[o] ^= 1;
    switch (op) {
      case "union": return insideSet.some(Boolean);
      case "intersection": return insideSet.every(Boolean);
      case "difference": return insideSet[0] && !insideSet.slice(1).some(Boolean);
      default: return insideSet.filter(Boolean).length % 2 === 1;
    }
  };

  // Keep each edge that separates "inside" from "outside", directed so the inside is on its left.
  const kept: Array<[number, number]> = [];
  for (const e of edges) {
    const x1 = g.x[e.a], x2 = g.x[e.b], y1 = g.y[e.a], y2 = g.y[e.b];
    if (x1 < x2) {
      const x = (x1 + xs[xIndex.get(x1)! + 1]) / 2;
      scan(x, y1 + ((y2 - y1) * (x - x1)) / (x2 - x1));
      const below = verdict(), above = verdict(e.owners);
      if (below !== above) kept.push(above ? [e.a, e.b] : [e.b, e.a]);
    } else {
      const i = xIndex.get(x1)!, y = (y1 + y2) / 2;
      let left = false, right = false;
      if (i > 0) { scan((xs[i - 1] + x1) / 2, y); left = verdict(); }
      if (i + 1 < xs.length) { scan((x1 + xs[i + 1]) / 2, y); right = verdict(); }
      if (left !== right) kept.push(left ? [e.a, e.b] : [e.b, e.a]);
    }
  }
  if (!kept.length) return [];

  // Chain the kept edges into rings. At a vertex where several rings meet, turn to the edge that is
  // first when swinging clockwise from the way back, so touching parts come out as separate rings.
  const out = new Map<number, number[]>();
  kept.forEach(([from], i) => { const l = out.get(from); if (l) l.push(i); else out.set(from, [i]); });
  const used = new Array<boolean>(kept.length).fill(false);
  const angle = (i: number) => Math.atan2(g.y[kept[i][1]] - g.y[kept[i][0]], g.x[kept[i][1]] - g.x[kept[i][0]]);
  const rings: number[][] = [];
  for (let s = 0; s < kept.length; s++) {
    if (used[s]) continue;
    const ring: number[] = [kept[s][0]]; let cur = s, closed = false;
    for (let guard = 0; guard <= kept.length; guard++) {
      used[cur] = true; const at = kept[cur][1];
      const back = angle(cur) + Math.PI; let best = -1, bestTurn = Infinity;
      for (const c of out.get(at) ?? []) {
        if (used[c] && c !== s) continue;
        let turn = (((back - angle(c)) % TAU) + TAU) % TAU; if (turn < 1e-12) turn = TAU;
        if (turn < bestTurn) { bestTurn = turn; best = c; }
      }
      if (best < 0) break;
      if (best === s) { closed = true; break; }
      ring.push(at); cur = best;
    }
    if (closed) rings.push(ring);
  }

  // Outer rings run counter-clockwise, holes clockwise. Give each hole to the smallest outer ring around it.
  const outers: Array<{ ring: number[]; area: number; holes: number[][] }> = [], holes: Array<{ ring: number[]; area: number }> = [];
  for (const r of rings) {
    const ring = tidy(g, r); if (ring.length < 3) continue;
    const area = signedArea(g, ring);
    if (Math.abs(area) < 1) continue;
    if (area > 0) outers.push({ ring, area, holes: [] }); else holes.push({ ring, area: -area });
  }
  outers.sort((p, q) => p.area - q.area);
  for (const h of holes) {
    const home = outers.find((o) => o.area > h.area && h.ring.every((v) => locate(g, v, o.ring) >= 0));
    if (home) home.holes.push(h.ring);
  }
  return outers.reverse().map((o) => ({ ring: o.ring.map((v) => fromGrid(g, v)), holes: o.holes.map((h) => h.map((v) => fromGrid(g, v))) }));
}

/** Split a polygon whose edges cross itself into the separate valid parts it is made of (a bow-tie becomes two triangles) */
export function unkink(p: PolyRings): PolyRings[] { return booleanOp("union", [p]); }
