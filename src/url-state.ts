import type { LatLng, MapController } from "./types.js";

export interface UrlStateOptions {
  /** Hash key (default "map"): the URL looks like `#map=12.40/28.6139/77.2090` */
  key?: string;
  /** Replace the history entry (default) or push a new one for every settled move */
  history?: "replace" | "push";
  /** Digits of zoom and coordinate precision (default 2 and 5) */
  zoomDigits?: number;
  coordDigits?: number;
}

/** Parse `#map=zoom/lat/lng` (or `zoom/lat/lng`) from a hash, or null if it is not a valid view */
export function parseUrlView(hash: string, key = "map"): { center: LatLng; zoom: number } | null {
  const raw = hash.replace(/^#/, "");
  const part = raw.split("&").map((s) => s.split("=")).find((kv) => kv[0] === key);
  const value = part ? part[1] : /^[\d.]+\/-?[\d.]+\/-?[\d.]+$/.test(raw) ? raw : undefined;
  const m = value && /^(\d+(?:\.\d+)?)\/(-?\d+(?:\.\d+)?)\/(-?\d+(?:\.\d+)?)$/.exec(value);
  if (!m) return null;
  const zoom = +m[1]!, lat = +m[2]!, lng = +m[3]!;
  return zoom >= 0 && zoom <= 30 && Math.abs(lat) <= 90 && Math.abs(lng) <= 180 ? { center: [lat, lng], zoom } : null;
}

/**
 * Keep the view in the page address so a link opens the same place, like Google Maps does. The map jumps to the hash when it
 * is present at start and when the user edits it (back/forward). Browser only; returns a function that stops syncing.
 */
export function bindUrlState(map: MapController, options: UrlStateOptions = {}): () => void {
  const key = options.key ?? "map", zd = options.zoomDigits ?? 2, cd = options.coordDigits ?? 5;
  const read = () => parseUrlView(location.hash, key);
  const initial = read();
  if (initial) map.view.setView(initial.center, initial.zoom, { animate: false });
  let writing = false;
  const write = () => {
    const c = map.view.getCenter(), v = `${map.view.getZoom().toFixed(zd)}/${c[0].toFixed(cd)}/${c[1].toFixed(cd)}`;
    const others = location.hash.replace(/^#/, "").split("&").filter((s) => s && !s.startsWith(`${key}=`) && !/^[\d.]+\/-?[\d.]+\/-?[\d.]+$/.test(s));
    const url = `${location.pathname}${location.search}#${[...others, `${key}=${v}`].join("&")}`;
    writing = true;
    if (options.history === "push") history.pushState(null, "", url); else history.replaceState(null, "", url);
    writing = false;
  };
  const off = map.events.on("map:move", write);
  const onHash = () => {
    if (writing) return;
    const v = read();
    if (!v) return;
    const c = map.view.getCenter();
    if (Math.abs(c[0] - v.center[0]) > 1e-6 || Math.abs(c[1] - v.center[1]) > 1e-6 || Math.abs(map.view.getZoom() - v.zoom) > 0.01) map.view.setView(v.center, v.zoom, { animate: true });
  };
  window.addEventListener("hashchange", onHash);
  window.addEventListener("popstate", onHash);
  return () => { off(); window.removeEventListener("hashchange", onHash); window.removeEventListener("popstate", onHash); };
}
