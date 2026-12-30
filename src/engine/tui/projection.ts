import type { LatLng } from "../../types.js";

export const TILE_SIZE = 256;
export const MAX_LAT = 85.0511287798;

export interface Point { x: number; y: number }

export const worldSize = (zoom: number) => TILE_SIZE * 2 ** zoom;

/** Web Mercator (EPSG:3857): lat/lng to world pixels at an integer zoom. Origin is the top-left of the world. */
export function project([lat, lng]: LatLng, zoom: number): Point {
  const size = worldSize(zoom);
  const s = Math.sin((Math.max(-MAX_LAT, Math.min(MAX_LAT, lat)) * Math.PI) / 180);
  return { x: ((lng + 180) / 360) * size, y: (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * size };
}

/** Inverse of project. Longitude is wrapped into -180..180. */
export function unproject(p: Point, zoom: number): LatLng {
  const size = worldSize(zoom);
  const lat = (Math.atan(Math.sinh(Math.PI - (2 * Math.PI * p.y) / size)) * 180) / Math.PI;
  const lng = (((p.x / size) * 360 - 180 + 540) % 360) - 180;
  return [lat, lng];
}
