import type { Geometry, Position } from "geojson";
import { MapError } from "./errors.js";
import type { LatLng, LatLngBounds, MapOptions } from "./types.js";

const finite = (n: unknown): n is number => typeof n === "number" && Number.isFinite(n);

export function assertLatLng(value: unknown, label = "coordinate"): asserts value is LatLng {
  if (!Array.isArray(value) || value.length !== 2 || !finite(value[0]) || !finite(value[1])) {
    throw new MapError("INVALID_COORDINATE", `${label} must be [latitude, longitude] with finite numbers`);
  }
  if (value[0] < -90 || value[0] > 90) throw new MapError("INVALID_COORDINATE", `${label}: latitude ${value[0]} is outside -90..90`);
  if (value[1] < -180 || value[1] > 180) throw new MapError("INVALID_COORDINATE", `${label}: longitude ${value[1]} is outside -180..180`);
}

export function assertBounds(value: unknown): asserts value is LatLngBounds {
  if (!Array.isArray(value) || value.length !== 4) throw new MapError("INVALID_COORDINATE", "bounds must be [south, west, north, east]");
  assertLatLng([value[0], value[1]], "bounds south-west");
  assertLatLng([value[2], value[3]], "bounds north-east");
  if ((value[0] as number) > (value[2] as number)) throw new MapError("INVALID_COORDINATE", "bounds south must not exceed north");
}

export function assertZoom(zoom: unknown, label = "zoom"): asserts zoom is number {
  if (!finite(zoom) || zoom < 0 || zoom > 30) throw new MapError("INVALID_OPTIONS", `${label} must be a finite number between 0 and 30`);
}

export function assertMapOptions(options: MapOptions): void {
  assertLatLng(options.center, "center");
  assertZoom(options.zoom);
  if (options.minZoom !== undefined) assertZoom(options.minZoom, "minZoom");
  if (options.maxZoom !== undefined) assertZoom(options.maxZoom, "maxZoom");
  if (options.minZoom !== undefined && options.maxZoom !== undefined && options.minZoom > options.maxZoom) {
    throw new MapError("INVALID_OPTIONS", "minZoom must not exceed maxZoom");
  }
}

function assertPosition(p: unknown): asserts p is Position {
  if (!Array.isArray(p) || p.length < 2 || !finite(p[0]) || !finite(p[1])) throw new MapError("INVALID_FEATURE", "GeoJSON position must be [longitude, latitude] with finite numbers");
  assertLatLng([p[1], p[0]], "geometry position");
}

function assertCoords(coords: unknown, depth: number): void {
  if (depth === 0) return assertPosition(coords);
  if (!Array.isArray(coords)) throw new MapError("INVALID_FEATURE", "GeoJSON coordinates must be an array");
  for (const c of coords) assertCoords(c, depth - 1);
}

const DEPTH: Record<string, number> = { Point: 0, MultiPoint: 1, LineString: 1, MultiLineString: 2, Polygon: 2, MultiPolygon: 3 };

export function assertGeometry(g: Geometry): void {
  if (!g || typeof g !== "object") throw new MapError("INVALID_FEATURE", "geometry is required");
  if (g.type === "GeometryCollection") {
    if (!Array.isArray(g.geometries)) throw new MapError("INVALID_FEATURE", "GeometryCollection needs geometries");
    g.geometries.forEach(assertGeometry);
    return;
  }
  const depth = DEPTH[g.type];
  if (depth === undefined) throw new MapError("INVALID_FEATURE", `unsupported geometry type ${String((g as { type: unknown }).type)}`);
  assertCoords(g.coordinates, depth);
}
