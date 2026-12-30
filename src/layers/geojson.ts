import type { Feature, FeatureCollection, Geometry } from "geojson";
import { explodeGeometry } from "../draw/model.js";
import { assertGeometry } from "../validate.js";
import type { FeatureId, LatLngBounds, MapController, MapFeature } from "../types.js";

export interface GeoJsonLayerOptions {
  /** Prefix for the feature ids that are created (default "geojson-") */
  idPrefix?: string;
  /** Keep a feature? Return false to skip it. */
  filter?: (feature: Feature) => boolean;
  /** Style per feature: any of the feature properties the map understands (style, className, tooltip, icon, label, ...) */
  style?: (feature: Feature) => Record<string, unknown> | undefined;
  /** Text for a popup on the feature (shown as text, never HTML) */
  popup?: (feature: Feature) => string | undefined;
  /** Called for each feature that was added */
  onFeature?: (feature: Feature, added: MapFeature) => void;
}

export interface GeoJsonLayer {
  /** Ids of the map features created for this data */
  readonly ids: readonly FeatureId[];
  /** Number of GeoJSON features that were skipped (filtered, or with an invalid geometry) and why */
  readonly skipped: readonly { index: number; reason: string }[];
  readonly bounds: LatLngBounds | null;
  setVisible(visible: boolean): void;
  /** Zoom the map to show all of it */
  fit(options?: { padding?: number; animate?: boolean }): void;
  remove(): void;
}

let layerCounter = 0;

/** Turn parsed GeoJSON (a FeatureCollection, a Feature or a bare geometry) into map features. Every geometry type works; GeometryCollections are split. */
export function addGeoJson(map: MapController, data: unknown, options: GeoJsonLayerOptions = {}): GeoJsonLayer {
  const prefix = options.idPrefix ?? `geojson-${++layerCounter}-`;
  const d = data as { type?: string };
  const list: Feature[] = d?.type === "FeatureCollection" ? (data as FeatureCollection).features
    : d?.type === "Feature" ? [data as Feature]
    : d && typeof d.type === "string" && "coordinates" in (d as object) || d?.type === "GeometryCollection" ? [{ type: "Feature", properties: {}, geometry: data as Geometry }]
    : [];
  const ids: FeatureId[] = [], skipped: { index: number; reason: string }[] = [];
  let bounds: LatLngBounds | null = null;
  const extend = (c: unknown): void => {
    if (Array.isArray(c) && typeof c[0] === "number") {
      const [lng, lat] = c as number[];
      bounds = bounds ? [Math.min(bounds[0], lat!), Math.min(bounds[1], lng!), Math.max(bounds[2], lat!), Math.max(bounds[3], lng!)] : [lat!, lng!, lat!, lng!];
    } else if (Array.isArray(c)) c.forEach(extend);
  };
  list.forEach((f, index) => {
    try {
      if (!f || f.type !== "Feature" || !f.geometry) throw new Error("not a Feature with a geometry");
      if (options.filter && !options.filter(f)) { skipped.push({ index, reason: "filtered out" }); return; }
      assertGeometry(f.geometry);
      const members = explodeGeometry(f.geometry);
      members.forEach((geometry, k) => {
        const id = `${prefix}${index}${members.length > 1 ? `-${k}` : ""}`;
        const properties = { ...(f.properties ?? {}), ...(options.style?.(f) ?? {}) };
        const added = map.features.add({ id, geometry, properties });
        const text = options.popup?.(f);
        if (text) map.features.setPopup(id, text);
        ids.push(id);
        extend((geometry as { coordinates?: unknown }).coordinates);
        options.onFeature?.(f, added);
      });
    } catch (e) { skipped.push({ index, reason: (e as Error).message }); }
  });
  return {
    ids, skipped, get bounds() { return bounds; },
    setVisible(visible) { for (const id of ids) if (map.features.get(id)) map.features.update(id, { visible }); },
    fit(o = {}) {
      const b = bounds as LatLngBounds | null;
      if (!b) return;
      if (b[0] === b[2] && b[1] === b[3]) map.view.setView([b[0], b[1]], Math.max(map.view.getZoom(), 14), { animate: o.animate ?? true });
      else map.view.fitBounds(b, { padding: o.padding ?? 60, animate: o.animate ?? true });
    },
    remove() { for (const id of ids) if (!map.destroyed && map.features.get(id)) map.features.remove(id); ids.length = 0; },
  };
}

/** Fetch GeoJSON from a URL and add it. Rejects on a network error, a non-OK status, or a response that is not JSON. */
export async function loadGeoJson(map: MapController, url: string, options?: GeoJsonLayerOptions & { signal?: AbortSignal }): Promise<GeoJsonLayer> {
  const res = await fetch(url, { signal: options?.signal, headers: { Accept: "application/geo+json, application/json" } });
  if (!res.ok) throw new Error(`could not load ${url}: HTTP ${res.status}`);
  let json: unknown;
  try { json = await res.json(); } catch { throw new Error(`${url} did not return JSON`); }
  return addGeoJson(map, json, options);
}
