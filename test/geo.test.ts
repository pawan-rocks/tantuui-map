import { describe, expect, it } from "vitest";
import { bearing, bounds, circleRing, destination, distance, distanceToRing, formatArea, formatDistance, pathLength, pointInRing, ringArea, ringSelfIntersects } from "../src/geo/index.js";

describe("geo", () => {
  it("distance and bearing match known values", () => {
    expect(distance([28.6139, 77.209], [19.076, 72.8777]) / 1000).toBeCloseTo(1153, -1); // Delhi to Mumbai, about 1150 km
    expect(distance([0, 0], [0, 0])).toBe(0);
    expect(bearing([0, 0], [1, 0])).toBeCloseTo(0, 5);
    expect(bearing([0, 0], [0, 1])).toBeCloseTo(90, 5);
  });
  it("destination inverts distance and bearing", () => {
    const d = destination([10, 20], 45, 5000);
    expect(distance([10, 20], d)).toBeCloseTo(5000, 1);
    expect(bearing([10, 20], d)).toBeCloseTo(45, 1);
  });
  it("measures paths and areas", () => {
    expect(pathLength([[0, 0], [0, 1], [0, 2]])).toBeCloseTo(distance([0, 0], [0, 2]), 3);
    // 1 degree square at the equator is about 12,364 km2
    expect(ringArea([[0, 0], [0, 1], [1, 1], [1, 0]]) / 1e6).toBeCloseTo(12364, -2);
    expect(ringArea([[0, 0], [1, 1]])).toBe(0);
  });
  it("circle ring has the right radius and area", () => {
    const ring = circleRing([28, 77], 1000, 90);
    expect(ring).toHaveLength(90);
    for (const p of ring) expect(distance([28, 77], p)).toBeCloseTo(1000, 0);
    expect(ringArea(ring) / (Math.PI * 1000 ** 2)).toBeCloseTo(1, 2);
  });
  it("point in ring and distance to ring", () => {
    const sq: [number, number][] = [[0, 0], [0, 1], [1, 1], [1, 0]];
    expect(pointInRing([0.5, 0.5], sq)).toBe(true);
    expect(pointInRing([1.5, 0.5], sq)).toBe(false);
    expect(distanceToRing([0.5, 1.001], sq)).toBeCloseTo(distance([0.5, 1], [0.5, 1.001]), -1);
  });
  it("detects self-intersection (bow tie) but not simple rings", () => {
    expect(ringSelfIntersects([[0, 0], [1, 1], [0, 1], [1, 0]])).toBe(true);
    expect(ringSelfIntersects([[0, 0], [0, 1], [1, 1], [1, 0]])).toBe(false);
    expect(ringSelfIntersects([[0, 0], [0, 1], [1, 1]])).toBe(false);
  });
  it("bounds and formatting", () => {
    expect(bounds([[1, 2], [5, -3], [4, 9]])).toEqual([1, -3, 5, 9]);
    expect(formatDistance(420)).toBe("420 m");
    expect(formatDistance(1530)).toBe("1.53 km");
    expect(formatArea(250)).toBe("250 m\u00b2");
    expect(formatArea(2_500_000)).toBe("2.50 km\u00b2");
  });
});
