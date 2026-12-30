import { describe, expect, it } from "vitest";
import { booleanOp, unkink, type BooleanOp, type PolyRings, type PolygonSet } from "../src/geo/ops.js";
import { seededRandom } from "../src/geo/index.js";
import type { LatLng } from "../src/types.js";

const OPS: BooleanOp[] = ["union", "intersection", "difference", "xor"];
const sq = (x: number, y: number, s: number): PolyRings => ({ ring: [[y, x], [y, x + s], [y + s, x + s], [y + s, x]], holes: [] });

/** Even-odd point test on one polygon with holes. Points are [lat, lng]. */
function inRing(p: LatLng, r: LatLng[]): boolean {
  let c = false;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
    if ((r[i][0] > p[0]) !== (r[j][0] > p[0]) && p[1] < ((r[j][1] - r[i][1]) * (p[0] - r[i][0])) / (r[j][0] - r[i][0]) + r[i][1]) c = !c;
  }
  return c;
}
const inPoly = (p: LatLng, q: PolyRings) => inRing(p, q.ring) && !q.holes.some((h) => inRing(p, h));
const inSet = (p: LatLng, s: PolygonSet) => s.some((q) => inPoly(p, q));
/** Distance from a point to the nearest ring edge (so points too near a boundary can be skipped). */
function edgeDistance(p: LatLng, sets: PolygonSet[]): number {
  let best = Infinity;
  for (const s of sets) for (const q of s) for (const r of [q.ring, ...q.holes]) for (let i = 0; i < r.length; i++) {
    const a = r[i], b = r[(i + 1) % r.length], dx = b[0] - a[0], dy = b[1] - a[1], l = dx * dx + dy * dy;
    const t = l ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l)) : 0;
    best = Math.min(best, Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy));
  }
  return best;
}
function expected(op: BooleanOp, p: LatLng, sets: PolygonSet[]): boolean {
  const ins = sets.map((s) => inSet(p, s));
  if (op === "union") return ins.some(Boolean);
  if (op === "intersection") return ins.every(Boolean);
  if (op === "difference") return ins[0] && !ins.slice(1).some(Boolean);
  return ins.filter(Boolean).length % 2 === 1;
}
/** A star-shaped polygon (never crosses itself), sometimes with a hole. */
function star(rand: () => number, cx: number, cy: number, r: number, n: number, hole: boolean): PolyRings {
  const ring = (k: number, scale: number): LatLng[] => Array.from({ length: k }, (_, i) => {
    const a = (i / k) * Math.PI * 2, rr = scale * (0.5 + 0.5 * rand());
    return [cy + rr * Math.sin(a), cx + rr * Math.cos(a)] as LatLng;
  });
  return { ring: ring(n, r), holes: hole ? [ring(Math.max(3, n >> 1), r * 0.25).reverse()] : [] };
}

describe("boolean operations", () => {
  it("combines overlapping, nested, touching and separate squares", () => {
    const a = sq(0, 0, 4);
    expect(booleanOp("union", [a], [sq(2, 2, 4)])).toHaveLength(1);
    expect(booleanOp("intersection", [a], [sq(2, 2, 4)])).toHaveLength(1);
    expect(booleanOp("union", [a], [sq(10, 10, 1)])).toHaveLength(2);
    expect(booleanOp("intersection", [a], [sq(20, 20, 1)])).toEqual([]);
    const cut = booleanOp("difference", [a], [sq(1, 1, 2)]);
    expect(cut).toHaveLength(1); expect(cut[0].holes).toHaveLength(1);
    expect(booleanOp("difference", [sq(1, 1, 2)], [a])).toEqual([]);
    expect(booleanOp("xor", [a], [a])).toEqual([]);
  });
  it("merges squares that share a whole edge into one rectangle with four corners", () => {
    for (const other of [sq(4, 0, 4), sq(0, 4, 4), sq(-4, 0, 4)]) {
      const r = booleanOp("union", [sq(0, 0, 4)], [other]);
      expect(r).toHaveLength(1); expect(r[0].ring).toHaveLength(4);
    }
  });
  it("keeps squares that only touch at a corner as two parts", () => {
    expect(booleanOp("union", [sq(0, 0, 2)], [sq(2, 2, 2)])).toHaveLength(2);
  });
  it("returns the same square for a union with itself", () => {
    const r = booleanOp("union", [sq(0, 0, 4)], [sq(0, 0, 4)]);
    expect(r).toHaveLength(1); expect(r[0].ring).toHaveLength(4);
  });
  it("splits a bow-tie into two triangles", () => {
    expect(unkink({ ring: [[0, 0], [2, 2], [0, 2], [2, 0]], holes: [] })).toHaveLength(2);
  });
  it("keeps real coordinates exactly (no drift from the grid)", () => {
    const r = booleanOp("union", [{ ring: [[12.971599, 77.594566], [12.98, 77.6], [12.97, 77.61]], holes: [] }]);
    expect(r[0].ring).toEqual(expect.arrayContaining([[12.971599, 77.594566], [12.98, 77.6], [12.97, 77.61]]));
  });
  it("accepts empty input", () => {
    expect(booleanOp("union", [])).toEqual([]);
    expect(booleanOp("difference", [], [sq(0, 0, 1)])).toEqual([]);
    expect(booleanOp("union", [], [sq(0, 0, 1)])).toHaveLength(1);
  });
  it("gives the right membership for random shapes with holes, for all four operations", () => {
    const rand = seededRandom(12345); let checked = 0;
    for (let round = 0; round < 60; round++) {
      const n = 3 + Math.floor(rand() * 3);
      const sets: PolygonSet[] = Array.from({ length: n > 4 ? 3 : 2 }, () => [star(rand, rand() * 4, rand() * 4, 1.5 + rand() * 2, 5 + Math.floor(rand() * 9), rand() < 0.5)]);
      for (const op of OPS) {
        const result = booleanOp(op, sets[0], ...sets.slice(1));
        for (let i = 0; i < 150; i++) {
          const p: LatLng = [-3 + rand() * 11, -3 + rand() * 11];
          if (edgeDistance(p, [...sets, result]) < 1e-6) continue;
          expect(inSet(p, result), `${op} round ${round} at ${p}`).toBe(expected(op, p, sets)); checked++;
        }
      }
    }
    expect(checked).toBeGreaterThan(10000);
  });
  it("gives the right membership when shapes share edges and corners on a grid", () => {
    const rand = seededRandom(777);
    for (let round = 0; round < 80; round++) {
      const mk = (): PolygonSet => Array.from({ length: 1 + Math.floor(rand() * 2) }, () => sq(Math.floor(rand() * 5), Math.floor(rand() * 5), 1 + Math.floor(rand() * 3)));
      const sets = [mk(), mk()];
      for (const op of OPS) {
        const result = booleanOp(op, sets[0], sets[1]);
        for (let i = 0; i < 100; i++) {
          const p: LatLng = [rand() * 9 - 1, rand() * 9 - 1];
          if (edgeDistance(p, [...sets, result]) < 1e-6) continue;
          expect(inSet(p, result), `${op} grid round ${round} at ${p}`).toBe(expected(op, p, sets));
        }
      }
    }
  });
  it("stays fast on a few hundred vertices", () => {
    const rand = seededRandom(9); const t = Date.now();
    const r = booleanOp("union", [star(rand, 0, 0, 5, 400, false)], [star(rand, 1, 1, 5, 400, false)]);
    expect(r.length).toBeGreaterThan(0); expect(Date.now() - t).toBeLessThan(3000);
  });
});
