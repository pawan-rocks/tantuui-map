// India boundary data: decoding, lookups and search. No map or DOM code here.
import type { Feature, FeatureCollection, MultiPolygon, Polygon } from "geojson";
import type { LatLng, LatLngBounds } from "../types.js";
import { INDIA_RAW } from "./data.generated.js";

export interface IndiaState {
  /** Two-letter code (ISO 3166-2:IN style), e.g. "KL" */
  readonly code: string;
  readonly name: string;
  /** A shorter name for tight spaces ("Andaman & Nicobar") */
  readonly short: string;
  /** "state" or "ut" (union territory) */
  readonly kind: "state" | "ut";
  /** Where the name is drawn: a point well inside the largest part */
  readonly label: LatLng;
  /** Free [width, height] in degrees through the label point: how large a name can be drawn */
  readonly room: readonly [number, number];
  readonly bounds: LatLngBounds;
  /** Area in square degrees (only good for ranking) */
  readonly area: number;
  readonly geometry: MultiPolygon;
  readonly districts: readonly IndiaDistrict[];
}
export interface IndiaDistrict {
  /** Unique code: the state code and the name, e.g. "KL-idukki" */
  readonly code: string;
  readonly name: string;
  readonly state: IndiaState;
  readonly label: LatLng;
  readonly room: readonly [number, number];
  readonly bounds: LatLngBounds;
  readonly area: number;
  readonly geometry: Polygon | MultiPolygon;
}
/** A strip of land that two states both claim in the source data. It belongs to neither. */
export interface IndiaDisputed {
  /** Codes of the states involved */
  readonly states: readonly string[];
  readonly name: string;
  readonly geometry: MultiPolygon;
}
/** [south, west, north, east] around all of India including the islands */
export const INDIA_BOUNDS: LatLngBounds = [6.5, 68, 37.5, 97.5];

interface RawRegion { c: string; n: string; l: number[]; b: number[]; a: number; r: number[]; g: number[][][] }
interface Raw {
  states: (RawRegion & { s: string; t: number })[];
  districts: (RawRegion & { t: string })[];
  disputed: { s: string[]; n: string; g: number[][][] }[];
}
export const decodeRings = (g: number[][][]): number[][][][] => g.map((poly) => poly.map((r) => { const out: number[][] = []; let x = 0, y = 0; for (let i = 0; i < r.length; i += 2) { x += r[i]; y += r[i + 1]; out.push([x / 1e4, y / 1e4]); } return out; }));
const ll = (p: number[]): LatLng => [p[1] / 1e4, p[0] / 1e4];
let cache: { states: IndiaState[]; districts: IndiaDistrict[]; disputed: IndiaDisputed[] } | null = null;
function load() {
  if (cache) return cache;
  const raw = JSON.parse(INDIA_RAW) as Raw;
  const byCode = new Map<string, IndiaState>();
  const states: IndiaState[] = raw.states.map((s) => {
    const districts: IndiaDistrict[] = [];
    const st: IndiaState = { code: s.c, name: s.n, short: s.s, kind: s.t ? "ut" : "state", label: ll(s.l), room: [s.r[0] / 1e4, s.r[1] / 1e4], bounds: s.b.map((v) => v / 1e4) as unknown as LatLngBounds, area: s.a / 1e4, geometry: { type: "MultiPolygon", coordinates: decodeRings(s.g) }, districts };
    byCode.set(s.c, st);
    return st;
  });
  const districts: IndiaDistrict[] = raw.districts.map((d) => {
    const st = byCode.get(d.t)!;
    const parts = decodeRings(d.g);
    const dist: IndiaDistrict = { code: d.c, name: d.n, state: st, label: ll(d.l), room: [d.r[0] / 1e4, d.r[1] / 1e4], bounds: d.b.map((v) => v / 1e4) as unknown as LatLngBounds, area: d.a / 1e4, geometry: parts.length === 1 ? { type: "Polygon", coordinates: parts[0] } : { type: "MultiPolygon", coordinates: parts } };
    (st.districts as IndiaDistrict[]).push(dist);
    return dist;
  });
  const disputed: IndiaDisputed[] = raw.disputed.map((d) => ({ states: d.s, name: d.n, geometry: { type: "MultiPolygon", coordinates: decodeRings(d.g) } }));
  return (cache = { states, districts, disputed });
}
/** All 36 states and union territories, sorted by name */
export function indiaStates(): readonly IndiaState[] { return load().states; }
/** All districts in the data */
export function indiaDistricts(): readonly IndiaDistrict[] { return load().districts; }
/** Disputed strips between states (drawn apart from every state) */
export function indiaDisputed(): readonly IndiaDisputed[] { return load().disputed; }
export interface IndiaCounts {
  states: number;
  unionTerritories: number;
  /** states + union territories */
  regions: number;
  districts: number;
  byState: Record<string, number>;
}
/** How many states, union territories and districts the data holds */
export function indiaCounts(): IndiaCounts {
  const d = load();
  return { states: d.states.filter((s) => s.kind === "state").length, unionTerritories: d.states.filter((s) => s.kind === "ut").length, regions: d.states.length, districts: d.districts.length, byState: Object.fromEntries(d.states.map((s) => [s.code, s.districts.length])) };
}
export const normName = (s: string) => s.toLowerCase().replace(/&/g, "and").replace(/[^a-z0-9]+/g, "");
/** Find a state by name ("Tamil Nadu", "tamilnadu") or two-letter code ("TN") */
export function findState(key: string): IndiaState | undefined {
  const k = normName(String(key));
  return load().states.find((s) => normName(s.code) === k || normName(s.name) === k || normName(s.short) === k);
}
/** Find a district by name or code ("KL-idukki"). Pass `state` when a name exists in more than one state. */
export function findDistrict(key: string, state?: string | IndiaState): IndiaDistrict | undefined {
  const k = normName(String(key));
  const st = typeof state === "string" ? findState(state) : state;
  if (state !== undefined && !st) return undefined;
  const list = st ? st.districts : load().districts;
  return list.find((d) => d.code.toLowerCase() === String(key).trim().toLowerCase()) ?? list.find((d) => normName(d.name) === k);
}
/** The data as GeoJSON, for any other map or tool. Properties: name, code, state, stateCode, level. */
export function indiaGeoJSON(level: "states" | "districts"): FeatureCollection<Polygon | MultiPolygon> {
  const d = load();
  return {
    type: "FeatureCollection",
    features: level === "states"
      ? d.states.map((s): Feature<MultiPolygon> => ({ type: "Feature", properties: { name: s.name, code: s.code, kind: s.kind, level: "state" }, geometry: s.geometry }))
      : d.districts.map((x): Feature<Polygon | MultiPolygon> => ({ type: "Feature", properties: { name: x.name, code: x.code, state: x.state.name, stateCode: x.state.code, level: "district" }, geometry: x.geometry })),
  };
}

// ---------------------------------------------------------------- search
export interface IndiaSearchResult {
  kind: "state" | "ut" | "district" | "pincode";
  /** What to show: "Kerala", "Idukki", "110001" */
  name: string;
  /** Second line: "Kerala" for a district, the post office for a pincode */
  detail: string;
  state: IndiaState;
  district?: IndiaDistrict;
  /** Set for a pincode result */
  pincode?: string;
  score: number;
}
const score = (name: string, q: string): number => {
  const n = normName(name);
  if (n === q) return 100;
  if (n.startsWith(q)) return 80 - Math.min(20, n.length - q.length);
  if (name.toLowerCase().split(/[\s-]+/).some((w) => normName(w).startsWith(q))) return 60;
  if (n.includes(q)) return 40;
  return 0;
};
/** Search states, union territories and districts by name (case, spaces and punctuation do not matter). Best matches first. */
export function searchIndia(query: string, options: { limit?: number; kinds?: readonly ("state" | "ut" | "district")[] } = {}): IndiaSearchResult[] {
  const q = normName(query);
  if (!q) return [];
  const kinds = options.kinds ?? ["state", "ut", "district"];
  const out: IndiaSearchResult[] = [];
  const d = load();
  for (const s of d.states) {
    if (!kinds.includes(s.kind)) continue;
    const sc = Math.max(score(s.name, q), score(s.short, q), normName(s.code) === q ? 95 : 0);
    if (sc) out.push({ kind: s.kind, name: s.name, detail: s.kind === "ut" ? "Union territory" : "State", state: s, score: sc + 5 });
  }
  if (kinds.includes("district")) for (const x of d.districts) { const sc = score(x.name, q); if (sc) out.push({ kind: "district", name: x.name, detail: x.state.name, state: x.state, district: x, score: sc }); }
  out.sort((a, b) => b.score - a.score || a.name.localeCompare(b.name));
  return out.slice(0, options.limit ?? 12);
}
