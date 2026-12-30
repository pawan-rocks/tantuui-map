// Pincode areas. The data is not part of the JS: scripts/build-india-pincodes.mjs writes one small file per state (and index.json),
// and your app serves them. They load when the map shows a state at a high zoom.
import type { MultiPolygon } from "geojson";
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
  /** Folder (URL) that holds the files from `assets/india-pincodes` (KL.json, index.json, ...) */
  baseUrl: string;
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
  private readonly base: string;
  private readonly doFetch: typeof fetch;
  constructor(options: IndiaPincodeOptions) {
    if (!options.baseUrl) throw new Error("pincodes.baseUrl is required");
    this.base = options.baseUrl.replace(/\/+$/, "");
    this.doFetch = options.fetch ?? ((...a) => fetch(...a));
  }
  private async json<T>(name: string): Promise<T> {
    const res = await this.doFetch(`${this.base}/${name}`, { headers: { Accept: "application/json" } });
    if (!res.ok) throw new Error(`could not load pincodes ${name}: HTTP ${res.status}`);
    try { return (await res.json()) as T; } catch { throw new Error(`pincodes ${name} is not valid JSON`); }
  }
  /** The pincode areas of one state (cached). Rejects when the file is missing. */
  shard(stateCode: string): Promise<IndiaPincode[]> {
    let p = this.shards.get(stateCode);
    if (!p) {
      p = this.json<RawShard>(`${encodeURIComponent(stateCode)}.json`).then((raw) => {
        const st = findState(raw.state);
        if (raw.v !== 1 || !st || !Array.isArray(raw.pins)) throw new Error(`pincodes ${stateCode}.json has an unknown format`);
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
      this.idx = this.json<RawIndex>("index.json").then((raw) => {
        if (raw.v !== 1 || !Array.isArray(raw.pins)) throw new Error("pincodes index.json has an unknown format");
        return raw.pins.map(([code, x, y, state, office]) => ({ code, office, state, position: [y / 1e4, x / 1e4] as LatLng }));
      });
      this.idx.catch(() => { this.idx = null; });
    }
    return this.idx;
  }
}
