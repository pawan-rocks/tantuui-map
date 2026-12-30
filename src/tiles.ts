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

export function resolveTileProvider(provider: string | TileProviderConfig): TileProviderConfig {
  if (typeof provider !== "string") {
    if (!provider.id || !provider.url || !provider.attribution) throw new MapError("INVALID_OPTIONS", "tile provider needs id, url and attribution");
    if (!/^https?:\/\//i.test(provider.url)) throw new MapError("INVALID_OPTIONS", "tile provider url must be http(s)");
    return provider;
  }
  const preset = TILE_PRESETS[provider];
  if (!preset) throw new MapError("UNKNOWN_PROVIDER", `unknown tile provider "${provider}". Presets: ${Object.keys(TILE_PRESETS).join(", ")}`);
  return preset;
}
