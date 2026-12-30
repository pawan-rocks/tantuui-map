// createIndiaMap: a map and the India layer in one call, for pages that only want the India chart (no street map, transparent background).
import { createMap, type TantuMap } from "../vanilla.js";
import type { LatLng, TileProviderConfig } from "../types.js";
import { createIndiaLayer, type IndiaLayer, type IndiaLayerOptions } from "./layer.js";

export interface IndiaMapOptions extends IndiaLayerOptions {
  /** An element or a CSS selector */
  container: HTMLElement | string;
  /** A street map under the regions: a preset name ("osm", "topo", "satellite") or your own config. Default: none (a plain chart). */
  tiles?: string | TileProviderConfig;
  /** Starting center (default [22.5, 80]). */
  center?: LatLng;
  /** Starting zoom (default 4.5). */
  zoom?: number;
  /** Lowest zoom (default 3). */
  minZoom?: number;
  /** Highest zoom (default 19). */
  maxZoom?: number;
  /** "greedy" (default) or "cooperative" (the wheel zooms only with Ctrl or Cmd). */
  gestureHandling?: "greedy" | "cooperative";
  /** Show the scale bar (default: only when there are tiles). */
  scaleControl?: boolean;
  /** Show the tile credit (default: only when there are tiles). */
  attributionControl?: boolean;
}
export interface IndiaMap { readonly map: TantuMap; readonly layer: IndiaLayer; destroy(): void }
export function createIndiaMap(options: IndiaMapOptions): IndiaMap {
  const { container, tiles, center, zoom, minZoom, maxZoom, gestureHandling, scaleControl, attributionControl, ...layerOptions } = options;
  const map = createMap({
    container, center: center ?? [22.5, 80], zoom: zoom ?? 4.5, minZoom: minZoom ?? 3, maxZoom: maxZoom ?? 19, theme: "custom",
    attributionControl: attributionControl ?? Boolean(tiles), scaleControl: scaleControl ?? Boolean(tiles), ...(gestureHandling ? { gestureHandling } : {}), ...(tiles ? { tiles } : {}),
  });
  // A standalone chart gets the light theme (transparent background) unless you choose another
  const layer = createIndiaLayer(map, { theme: "light", ...layerOptions });
  return { map, layer, destroy() { layer.destroy(); map.destroy(); } };
}
