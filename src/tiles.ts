import { MapError } from "./errors.js";
import type { TileProviderConfig } from "./types.js";

const OSM_ATTR = '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors';

/**
 * Presets. The public OpenStreetMap server has a usage policy and is not meant for heavy production
 * traffic, and so are "topo" and "satellite": pass your own provider config (MapTiler, Stadia, self-hosted, ...) for that. CARTO's public
 * basemaps now need an API key, so they are not included; pass them as a config with your key.
 */
export const TILE_PRESETS: Readonly<Record<string, TileProviderConfig>> = {
  osm: { id: "osm", url: "https://tile.openstreetmap.org/{z}/{x}/{y}.png", attribution: OSM_ATTR, maxZoom: 19 },
  /** Terrain with contour lines and hill shading. Public server, light use only. */
  topo: { id: "topo", url: "https://{s}.tile.opentopomap.org/{z}/{x}/{y}.png", attribution: 'Map data: &copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors, SRTM | Style: &copy; <a href="https://opentopomap.org">OpenTopoMap</a> (CC-BY-SA)', maxZoom: 17, subdomains: ["a", "b", "c"] },
  /** Satellite imagery from Esri. Check Esri's terms for your use; attribution is required. */
  satellite: { id: "satellite", url: "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}", attribution: "Tiles &copy; Esri &mdash; Source: Esri, Maxar, Earthstar Geographics, and the GIS User Community", maxZoom: 19 },
};

/**
 * Check a custom tile layer. The URL is a template with {z}, {x} and {y} (or {-y} for TMS servers, or {quadkey}); {s} and {r} are optional.
 * Use it for your own tile server, MapTiler, Mapbox, Stadia, a Google or Bing tile endpoint you are licensed to use, a WMTS or XYZ source, and so on.
 */
export function resolveTileProvider(provider: string | TileProviderConfig): TileProviderConfig {
  if (typeof provider !== "string") {
    if (!provider || typeof provider !== "object") throw new MapError("INVALID_OPTIONS", "a tile provider is a preset name or an object { id, url, attribution }");
    if (!provider.id || typeof provider.id !== "string") throw new MapError("INVALID_OPTIONS", "tile provider needs an id");
    if (typeof provider.url !== "string" || !/^https?:\/\//i.test(provider.url)) throw new MapError("INVALID_OPTIONS", "tile provider url must be an http(s) URL template");
    if (!(/\{quadkey\}/.test(provider.url) || (/\{z\}/.test(provider.url) && /\{x\}/.test(provider.url) && /\{-?y\}/.test(provider.url)))) throw new MapError("INVALID_OPTIONS", "tile provider url needs {z}, {x} and {y} (or {-y}, or {quadkey}) in it");
    if (typeof provider.attribution !== "string") throw new MapError("INVALID_OPTIONS", "tile provider needs an attribution (use an empty string for a private layer)");
    if (provider.subdomains !== undefined && (!Array.isArray(provider.subdomains) || provider.subdomains.some((x) => typeof x !== "string"))) throw new MapError("INVALID_OPTIONS", "tile provider subdomains must be an array of strings");
    return provider;
  }
  const preset = TILE_PRESETS[provider];
  if (!preset) throw new MapError("UNKNOWN_PROVIDER", `unknown tile provider "${provider}". Presets: ${Object.keys(TILE_PRESETS).join(", ")}`);
  return preset;
}
