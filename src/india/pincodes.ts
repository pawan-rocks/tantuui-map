// Pincode areas. The data is part of the library (src/india/pincode-data, written by scripts/build-india-pincodes.mjs): one module per state,
// imported lazily, so a bundler makes each state its own chunk and nothing is fetched until the map reaches that state.
// `baseUrl` is only for self-hosting the same data as JSON files (KL.json, index.json) instead.
import type { Feature, FeatureCollection, MultiPolygon } from "geojson";
import type { LatLng } from "../types.js";
import { decodeRings, findDistrict, findState, type IndiaDistrict, type IndiaState } from "./data.js";

export interface IndiaPincode {
  /** Six digits, e.g. "682001" */
  readonly code: string;
  /** The post office the area belongs to */
  readonly office: string;
  readonly state: IndiaState;
  readonly district?: IndiaDistrict;
  readonly label: LatLng;
  readonly room: readonly [number, number];
  readonly geometry: MultiPolygon;
}
export interface IndiaPincodeOptions {
  /** Load JSON files from this URL instead of the data that ships with the library (KL.json, ..., index.json) */
  baseUrl?: string;
  /** Zoom at which pincode areas replace districts in "auto" mode (default 9) */
  minZoom?: number;
  /** Draw the pincode numbers (default true) */
  labels?: boolean;
  /** Use your own fetch (headers, caching, tests) */
  fetch?: typeof fetch;
}
export interface PincodeIndexEntry { code: string; office: string; state: string; position: LatLng }
interface RawShard { v: number; state: string; pins: [string, string, string, number, number, number, number, number[][][]][] }
interface RawIndex { v: number; pins: [string, number, number, string, string][] }

export class PincodeStore {
  private shards = new Map<string, Promise<IndiaPincode[]>>();
  private idx: Promise<PincodeIndexEntry[]> | null = null;
  private readonly base: string | null;
  private readonly doFetch: typeof fetch;
  constructor(options: IndiaPincodeOptions = {}) {
    this.base = options.baseUrl ? options.baseUrl.replace(/\/+$/, "") : null;
    this.doFetch = options.fetch ?? ((...a) => fetch(...a));
  }
  private async json<T>(name: string): Promise<T> {
    if (!this.base) {
      // The data that ships with the library
      const { PINCODE_SHARDS, PINCODE_INDEX } = await import("./pincode-data/loaders.js");
      const loader = name === "index" ? PINCODE_INDEX : PINCODE_SHARDS[name];
      if (!loader) throw new Error(`there is no pincode data for ${name}`);
      return JSON.parse((await loader()).RAW) as T;
    }
    const res = await this.doFetch(`${this.base}/${encodeURIComponent(name)}.json`, { headers: { Accept: "application/json" } });
    if (!res.ok) throw new Error(`could not load pincodes ${name}: HTTP ${res.status}`);
    try { return (await res.json()) as T; } catch { throw new Error(`pincodes ${name} is not valid JSON`); }
  }
  /** The pincode areas of one state (cached). Rejects when the data is missing. */
  shard(stateCode: string): Promise<IndiaPincode[]> {
    let p = this.shards.get(stateCode);
    if (!p) {
      p = this.json<RawShard>(stateCode).then((raw) => {
        const st = findState(raw.state);
        if (raw.v !== 1 || !st || !Array.isArray(raw.pins)) throw new Error(`pincodes ${stateCode} has an unknown format`);
        return raw.pins.map(([code, office, district, lx, ly, rw, rh, g]): IndiaPincode => {
          const d = findDistrict(district);
          return { code, office, state: st, ...(d ? { district: d } : {}), label: [ly / 1e4, lx / 1e4], room: [rw / 1e4, rh / 1e4], geometry: { type: "MultiPolygon", coordinates: decodeRings(g) } };
        });
      });
      this.shards.set(stateCode, p);
      p.catch(() => this.shards.delete(stateCode));
    }
    return p;
  }
  /** Every pincode with its post office and a position, for searching */
  index(): Promise<PincodeIndexEntry[]> {
    if (!this.idx) {
      this.idx = this.json<RawIndex>("index").then((raw) => {
        if (raw.v !== 1 || !Array.isArray(raw.pins)) throw new Error("pincodes index has an unknown format");
        return raw.pins.map(([code, x, y, state, office]) => ({ code, office, state, position: [y / 1e4, x / 1e4] as LatLng }));
      });
      this.idx.catch(() => { this.idx = null; });
    }
    return this.idx;
  }
}
let shared: PincodeStore | null = null;
/** The pincode areas of one state (a code like "KL" or a name) as GeoJSON, from the data that ships with the library. Properties: pincode, office, district, districtCode, state, stateCode. */
export async function indiaPincodeGeoJSON(state: string): Promise<FeatureCollection<MultiPolygon>> {
  const st = findState(state);
  if (!st) throw new Error(`unknown state "${state}"`);
  shared ??= new PincodeStore();
  const list = await shared.shard(st.code);
  return { type: "FeatureCollection", features: list.map((p): Feature<MultiPolygon> => ({ type: "Feature", properties: { pincode: p.code, office: p.office, district: p.district?.name ?? null, districtCode: p.district?.code ?? null, state: st.name, stateCode: st.code }, geometry: p.geometry })) };
}
/** All pincodes (code, post office, state code, position) for your own search or lookup, from the data that ships with the library */
export function indiaPincodeIndex(): Promise<PincodeIndexEntry[]> { shared ??= new PincodeStore(); return shared.index(); }
