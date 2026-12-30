import type { LatLng, LatLngBounds } from "../types.js";

export interface GeocodeResult {
  /** Human-readable address or place name */
  label: string;
  position: LatLng;
  /** Suggested view for the result: [south, west, north, east] */
  bounds?: LatLngBounds;
  /** Kind of place as the provider names it (for example "city", "restaurant") */
  type?: string;
  raw?: unknown;
}

export interface GeocodeOptions {
  /** An AbortSignal to cancel the request. */
  signal?: AbortSignal;
  /** Most results to return. */
  limit?: number;
  /** Preferred language of the results. */
  language?: string;
  /** Prefer results near this point */
  near?: LatLng;
}

/** Anything that can turn text into places. Implement it to plug in Google, Mapbox, Pelias or your own backend. */
export interface Geocoder {
  search(query: string, options?: GeocodeOptions): Promise<GeocodeResult[]>;
  reverse?(position: LatLng, options?: GeocodeOptions): Promise<GeocodeResult | null>;
}

export interface NominatimOptions {
  /** Default: the public OpenStreetMap server. Its usage policy applies: about one request a second, no bulk or type-ahead use, identify your app. */
  baseUrl?: string;
  /** Contact address sent with requests, as the usage policy asks of apps */
  email?: string;
  /** Only return places in these countries (ISO codes such as ["in"]). */
  countryCodes?: string[];
  /** Custom fetch (tests, proxies) */
  fetch?: typeof fetch;
  /** Minimum ms between requests (default 1000) */
  minIntervalMs?: number;
}

interface NominatimItem { display_name: string; lat: string; lon: string; boundingbox?: [string, string, string, string]; type?: string; category?: string }

/** Geocoder for OpenStreetMap's Nominatim (or any server with the same API). Requests are spaced out and repeated queries are cached. */
export class NominatimGeocoder implements Geocoder {
  private last = 0;
  private cache = new Map<string, GeocodeResult[]>();
  private queue: Promise<unknown> = Promise.resolve();

  constructor(private options: NominatimOptions = {}) {}

  private async get(path: string, params: Record<string, string>, signal?: AbortSignal): Promise<unknown> {
    const base = (this.options.baseUrl ?? "https://nominatim.openstreetmap.org").replace(/\/$/, "");
    const q = new URLSearchParams({ format: "jsonv2", ...params });
    if (this.options.email) q.set("email", this.options.email);
    if (this.options.countryCodes?.length) q.set("countrycodes", this.options.countryCodes.join(","));
    // One request at a time, spaced by the minimum interval
    const run = this.queue.then(async () => {
      const wait = (this.options.minIntervalMs ?? 1000) - (Date.now() - this.last);
      if (wait > 0) await new Promise((r) => setTimeout(r, wait));
      if (signal?.aborted) throw new DOMException("aborted", "AbortError");
      this.last = Date.now();
      const res = await (this.options.fetch ?? fetch)(`${base}${path}?${q}`, { signal, headers: { Accept: "application/json" } });
      if (!res.ok) throw new Error(`geocoding failed: HTTP ${res.status}`);
      return res.json() as Promise<unknown>;
    });
    this.queue = run.catch(() => undefined);
    return run;
  }

  private toResult(i: NominatimItem): GeocodeResult | null {
    const lat = Number(i.lat), lng = Number(i.lon);
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
    const bb = i.boundingbox?.map(Number);
    return { label: i.display_name, position: [lat, lng], type: i.type, bounds: bb && bb.length === 4 && bb.every(Number.isFinite) ? [bb[0], bb[2], bb[1], bb[3]] : undefined, raw: i };
  }

  async search(query: string, o: GeocodeOptions = {}): Promise<GeocodeResult[]> {
    const text = query.trim();
    if (text.length < 2) return [];
    const key = `${text.toLowerCase()}|${o.limit ?? 5}|${o.language ?? ""}`;
    const hit = this.cache.get(key);
    if (hit) return hit;
    const params: Record<string, string> = { q: text, limit: String(o.limit ?? 5), addressdetails: "0" };
    if (o.language) params["accept-language"] = o.language;
    if (o.near) { const [la, ln] = o.near; params["viewbox"] = `${ln - 1},${la + 1},${ln + 1},${la - 1}`; }
    const data = (await this.get("/search", params, o.signal)) as NominatimItem[];
    const out = (Array.isArray(data) ? data : []).map((i) => this.toResult(i)).filter((r): r is GeocodeResult => !!r);
    if (this.cache.size > 50) this.cache.delete(this.cache.keys().next().value!);
    this.cache.set(key, out);
    return out;
  }

  async reverse(position: LatLng, o: GeocodeOptions = {}): Promise<GeocodeResult | null> {
    const params: Record<string, string> = { lat: String(position[0]), lon: String(position[1]), zoom: "18" };
    if (o.language) params["accept-language"] = o.language;
    const data = (await this.get("/reverse", params, o.signal)) as NominatimItem & { error?: string };
    return data && !data.error ? this.toResult(data) : null;
  }
}
