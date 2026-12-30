// Turn a drawn shape into geofences for the tracking service, so an app does not convert circles, rectangles and polygons itself.
import type { LatLng } from "../types.js";
import { rectangleRing, shapeOf, type Shape } from "./model.js";
import type { MapFeature } from "../types.js";

/** The shapes TrackingService geofences take */
export type FenceShape = { type: "circle"; center: LatLng; radius: number } | { type: "polygon"; ring: LatLng[]; holes?: LatLng[][] };
export interface FenceSpec { id: string; shape: FenceShape }
/** The part of TrackingService that is needed here */
export interface GeofenceHost { addGeofence(fence: { id: string; shape: FenceShape; hysteresis?: number; confirm?: number }): unknown; listGeofences(): readonly { id: string }[] }
/**
 * Geofence shapes for a drawn shape: one for a circle, rectangle or polygon (holes kept), one per part for a multi-polygon.
 * Points and lines have no inside, so they give an empty list. `shape` can be a feature from the map.
 */
export function geofencesFromShape(name: string, shape: Shape | Pick<MapFeature, "geometry" | "properties">): FenceSpec[] {
  const s: Shape | null = "kind" in shape ? shape : shapeOf(shape);
  if (!s) return [];
  switch (s.kind) {
    case "circle": return [{ id: name, shape: { type: "circle", center: s.center, radius: s.radius } }];
    case "rectangle": return [{ id: name, shape: { type: "polygon", ring: rectangleRing(s.a, s.b) } }];
    case "polygon": return [{ id: name, shape: { type: "polygon", ring: s.ring, ...(s.holes ? { holes: s.holes } : {}) } }];
    case "multipolygon": return s.polygons.map((p, i) => ({ id: `${name} (part ${i + 1})`, shape: { type: "polygon", ring: p.ring, ...(p.holes ? { holes: p.holes } : {}) } }));
    default: return [];
  }
}
/**
 * Add a drawn shape to the tracking service as geofence(s). Nothing is added if any of the ids is already a geofence.
 * `hysteresis` (meters, default 30) and `confirm` (readings, default 2) keep a vehicle on the line from flickering in and out.
 */
export function addGeofencesFromShape(service: GeofenceHost, name: string, shape: Shape | Pick<MapFeature, "geometry" | "properties">, options: { hysteresis?: number; confirm?: number } = {}): { added: string[]; taken?: string; reason?: string } {
  const fences = geofencesFromShape(name, shape);
  if (!fences.length) return { added: [], reason: "only areas (circle, rectangle, polygon) can be geofences" };
  const existing = new Set(service.listGeofences().map((g) => g.id));
  const taken = fences.find((f) => existing.has(f.id));
  if (taken) return { added: [], taken: taken.id, reason: `"${taken.id}" is already a geofence` };
  for (const f of fences) service.addGeofence({ ...f, hysteresis: options.hysteresis ?? 30, confirm: options.confirm ?? 2 });
  return { added: fences.map((f) => f.id) };
}
