import { decodePolyline } from "../geo/index.js";
import type { FeatureId, LatLng, LatLngBounds, MapController } from "../types.js";
import { assertLatLng } from "../validate.js";

export type TravelMode = "driving" | "walking" | "cycling";

export interface RouteStep {
  /** Plain-English instruction, e.g. "Turn left onto Kartavya Path" */
  instruction: string;
  /** Meters */
  distance: number;
  /** Seconds */
  duration: number;
  location: LatLng;
  road?: string;
}

export interface RouteResult {
  /** Meters */
  distance: number;
  /** Seconds */
  duration: number;
  /** The line to draw */
  geometry: LatLng[];
  /** Turn-by-turn instructions. */
  steps: RouteStep[];
  /** Where the waypoints were snapped to the road network */
  waypoints: LatLng[];
  /** The main road names, for example "via Ring Road". */
  summary?: string;
}

export interface RouteOptions {
  /** "driving", "walking" or "cycling". */
  mode?: TravelMode;
  /** An AbortSignal to cancel the request. */
  signal?: AbortSignal;
  /** Also return alternative routes. */
  alternatives?: boolean;
}

/** Anything that can find a route. Implement it for Google, Mapbox, GraphHopper or your own backend. */
export interface Router { route(points: readonly LatLng[], options?: RouteOptions): Promise<RouteResult[]> }

export interface OsrmOptions {
  /** Base URL per mode. Defaults: the public OSRM demo server for driving and openstreetmap.de for walking and cycling. They are for light use; run your own for production. */
  endpoints?: Partial<Record<TravelMode, string>>;
  /** Use your own fetch (headers, caching, tests). */
  fetch?: typeof fetch;
}

interface OsrmStep { distance: number; duration: number; name?: string; maneuver: { type: string; modifier?: string; location: [number, number]; exit?: number } }
interface OsrmRoute { distance: number; duration: number; geometry: string; legs: { steps: OsrmStep[]; summary?: string }[] }

const DEFAULT_ENDPOINTS: Record<TravelMode, string> = {
  driving: "https://router.project-osrm.org/route/v1/driving",
  walking: "https://routing.openstreetmap.de/routed-foot/route/v1/foot",
  cycling: "https://routing.openstreetmap.de/routed-bike/route/v1/bike",
};

/** Turn one OSRM maneuver into a sentence */
export function describeManeuver(step: OsrmStep): string {
  const { type, modifier, exit } = step.maneuver, road = step.name ? ` onto ${step.name}` : "", on = step.name ? ` on ${step.name}` : "";
  const dir = modifier ? modifier.replace("slight ", "slight ").replace("sharp ", "sharp ") : "";
  switch (type) {
    case "depart": return `Head ${dir || "out"}${on}`.replace("Head straight", "Head straight");
    case "arrive": return step.name ? `Arrive at ${step.name}` : "Arrive at your destination";
    case "turn": return `Turn ${dir}${road}`;
    case "new name": case "continue": return `Continue${dir && dir !== "straight" ? ` ${dir}` : ""}${on}`;
    case "merge": return `Merge${dir ? ` ${dir}` : ""}${road}`;
    case "on ramp": case "off ramp": return `Take the ramp${dir ? ` ${dir}` : ""}${road}`;
    case "fork": return `Keep ${dir || "straight"} at the fork${road}`;
    case "end of road": return `At the end of the road, turn ${dir}${road}`;
    case "roundabout": case "rotary": return `At the roundabout, take exit ${exit ?? ""}${road}`.trim();
    default: return `${type[0].toUpperCase()}${type.slice(1)}${dir ? ` ${dir}` : ""}${road}`;
  }
}

/** Router for OSRM servers */
export class OsrmRouter implements Router {
  constructor(private options: OsrmOptions = {}) {}

  async route(points: readonly LatLng[], o: RouteOptions = {}): Promise<RouteResult[]> {
    if (points.length < 2) throw new Error("a route needs at least two points");
    points.forEach((p, i) => assertLatLng(p, `route point ${i + 1}`));
    const base = (this.options.endpoints?.[o.mode ?? "driving"] ?? DEFAULT_ENDPOINTS[o.mode ?? "driving"]).replace(/\/$/, "");
    const coords = points.map((p) => `${p[1]},${p[0]}`).join(";");
    const url = `${base}/${coords}?overview=full&geometries=polyline&steps=true&alternatives=${o.alternatives ? "true" : "false"}`;
    const res = await (this.options.fetch ?? fetch)(url, { signal: o.signal });
    if (!res.ok) throw new Error(`routing failed: HTTP ${res.status}`);
    const data = (await res.json()) as { code: string; message?: string; routes?: OsrmRoute[]; waypoints?: { location: [number, number] }[] };
    if (data.code !== "Ok" || !data.routes?.length) throw new Error(data.code === "NoRoute" ? "No route found between those points." : data.message ?? `routing failed: ${data.code}`);
    const waypoints = (data.waypoints ?? []).map((w): LatLng => [w.location[1], w.location[0]]);
    return data.routes.map((r) => ({
      distance: r.distance, duration: r.duration, geometry: decodePolyline(r.geometry), waypoints,
      summary: r.legs.map((l) => l.summary).filter(Boolean).join(", ") || undefined,
      steps: r.legs.flatMap((l) => l.steps).map((s) => ({ instruction: describeManeuver(s), distance: s.distance, duration: s.duration, location: [s.maneuver.location[1], s.maneuver.location[0]] as LatLng, road: s.name || undefined })),
    }));
  }
}

export function formatDuration(seconds: number): string {
  if (seconds < 45) return "less than a minute";
  const m = Math.max(1, Math.round(seconds / 60));
  if (m < 60) return `${m} min`;
  return `${Math.floor(m / 60)} h ${m % 60} min`;
}

export interface ShownRoute { ids: readonly FeatureId[]; bounds: LatLngBounds; fit(options?: { padding?: number; animate?: boolean }): void; remove(): void }

/** Draw a route on the map: the line, plus A and B markers. Style it with CSS (`.tuimap-route`) or the --tuimap-shape-* variables. */
export function showRoute(map: MapController, route: RouteResult, options: { id?: string; className?: string; markers?: boolean; style?: Record<string, unknown> } = {}): ShownRoute {
  const id = options.id ?? `route-${Date.now().toString(36)}`;
  const line = map.features.add({ id: `${id}-line`, geometry: { type: "LineString", coordinates: route.geometry.map((p) => [p[1], p[0]]) }, properties: { kind: "route", className: ["tuimap-route", options.className].filter(Boolean).join(" "), interactive: false, style: { strokeWidth: 5, ...options.style } }, interactive: false });
  const ids: FeatureId[] = [line.id];
  if (options.markers !== false && route.geometry.length) {
    const ends: [string, LatLng, string][] = [["A", route.geometry[0], "#16a34a"], ["B", route.geometry[route.geometry.length - 1], "#dc2626"]];
    for (const [label, p, color] of ends) { const m = map.features.add({ id: `${id}-${label}`, geometry: { type: "Point", coordinates: [p[1], p[0]] }, properties: { label, icon: { color }, tooltip: label === "A" ? "Start" : "Destination" } }); ids.push(m.id); }
  }
  let s = 90, w = 180, n = -90, e = -180;
  for (const [la, lo] of route.geometry) { s = Math.min(s, la); n = Math.max(n, la); w = Math.min(w, lo); e = Math.max(e, lo); }
  const bounds: LatLngBounds = [s, w, n, e];
  return {
    ids, bounds,
    fit: (o = {}) => map.view.fitBounds(bounds, { padding: o.padding ?? 90, animate: o.animate ?? true }),
    remove: () => { for (const i of ids) if (!map.destroyed && map.features.get(i)) map.features.remove(i); },
  };
}
