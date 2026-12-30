import { Emitter } from "../emitter.js";
import { distance, distanceToRing, pointInRing } from "../geo/index.js";
import type { LatLng } from "../types.js";

export type TrackingStatus = "moving" | "idle" | "offline";

export interface TrackingPosition {
  /** The asset's id (vehicle, phone, ...). */
  id: string;
  /** Degrees north. */
  latitude: number;
  /** Degrees east. */
  longitude: number;
  /** Degrees clockwise from north, 0..360 */
  heading?: number;
  /** Meters per second */
  speed?: number;
  /** Milliseconds since the epoch */
  timestamp: number;
  /** Your own status text. */
  status?: TrackingStatus;
  /** Anything you want to keep with the asset. */
  properties?: Record<string, unknown>;
}

export interface TrackedAsset {
  id: string;
  latest: TrackingPosition;
  status: TrackingStatus;
  /** Wall-clock time (service clock) when the latest position arrived */
  lastSeen: number;
  history: TrackingPosition[];
}

export type GeofenceShape = { type: "circle"; center: LatLng; radius: number } | { type: "polygon"; ring: readonly LatLng[]; /** Cut-outs: an asset inside a hole is outside the geofence */ holes?: readonly (readonly LatLng[])[] };
export interface Geofence {
  /** Unique id. */
  id: string;
  /** A circle `{ type: "circle", center, radius }` or a polygon `{ type: "polygon", ring, holes? }`. */
  shape: GeofenceShape;
  /** Meters an asset must move past the boundary before it counts as having left (default 10) */
  hysteresis?: number;
  /** Consecutive fixes that must agree before enter/exit fires (default 2) */
  confirm?: number;
  /** Anything you want to keep with the geofence. */
  properties?: Record<string, unknown>;
}

export type RejectReason = "invalid" | "out-of-order" | "duplicate" | "jitter";
export type IngestResult = { ok: true; position: TrackingPosition } | { ok: false; reason: RejectReason; message: string };

export interface GeofenceEvent {
  geofenceId: string;
  assetId: string;
  position: TrackingPosition;
  /** True when the first fix already lies inside */
  initial: boolean;
}

export interface TrackingEvents {
  position: { position: TrackingPosition; asset: TrackedAsset; previous: TrackingPosition | null };
  stale: { id: string; lastSeen: number };
  online: { id: string };
  rejected: { reason: RejectReason; message: string; input: unknown };
  remove: { id: string };
  "geofence:enter": GeofenceEvent;
  "geofence:exit": GeofenceEvent;
}

export interface TrackingOptions {
  /** Most positions kept per asset (default 500). Set 0 to keep no history. */
  historyLimit?: number;
  /** Drop history older than this many ms behind the latest fix */
  retentionMs?: number;
  /** Mark an asset offline when nothing arrives for this long (default 30000, 0 disables) */
  staleAfterMs?: number;
  /** Below this speed (m/s) an asset without an explicit status is idle (default 0.5) */
  idleSpeed?: number;
  /** Ignore fixes that moved less than this many meters (GPS jitter, default 0) */
  minMoveMeters?: number;
  /** Clock used for staleness; replace in tests */
  now?: () => number;
}

const num = (v: unknown): number | undefined => (typeof v === "number" && Number.isFinite(v) ? v : undefined);

/** Turn loosely shaped input (lat/lng/lon aliases, ISO or second timestamps) into a TrackingPosition, or explain why not */
export function normalizePosition(input: unknown): { ok: true; position: TrackingPosition } | { ok: false; message: string } {
  if (!input || typeof input !== "object") return { ok: false, message: "position must be an object" };
  const o = input as Record<string, unknown>;
  const id = typeof o.id === "string" ? o.id : typeof o.id === "number" ? String(o.id) : "";
  if (!id) return { ok: false, message: "position needs an id" };
  const latitude = num(o.latitude) ?? num(o.lat), longitude = num(o.longitude) ?? num(o.lng) ?? num(o.lon);
  if (latitude === undefined || longitude === undefined) return { ok: false, message: "latitude and longitude must be finite numbers" };
  if (latitude < -90 || latitude > 90 || longitude < -180 || longitude > 180) return { ok: false, message: "coordinates are out of range" };
  let ts: number | undefined = num(o.timestamp);
  if (ts === undefined && typeof o.timestamp === "string") { const parsed = Date.parse(o.timestamp); ts = Number.isNaN(parsed) ? undefined : parsed; }
  if (ts === undefined) return { ok: false, message: "timestamp must be a number or an ISO date string" };
  if (ts < 1e11) ts *= 1000; // seconds
  const heading = num(o.heading), speed = num(o.speed);
  if (speed !== undefined && speed < 0) return { ok: false, message: "speed cannot be negative" };
  const status = o.status === "moving" || o.status === "idle" || o.status === "offline" ? o.status : undefined;
  const position: TrackingPosition = { id, latitude, longitude, timestamp: ts };
  if (heading !== undefined) position.heading = ((heading % 360) + 360) % 360;
  if (speed !== undefined) position.speed = speed;
  if (status) position.status = status;
  if (o.properties && typeof o.properties === "object") position.properties = o.properties as Record<string, unknown>;
  return { ok: true, position };
}

interface FenceState { inside: boolean; streak: number }

/**
 * Framework-neutral tracking store. It validates and orders incoming positions, keeps latest state and
 * bounded history, flags assets that go quiet, and reports geofence entry and exit. It does not touch the DOM.
 */
export class TrackingService {
  private assets = new Map<string, TrackedAsset>();
  private fences = new Map<string, Geofence>();
  private fenceState = new Map<string, FenceState>();
  private stale = new Set<string>();
  private timer: ReturnType<typeof setInterval> | null = null;
  private readonly emitter = new Emitter<TrackingEvents>();
  private readonly o: Required<Omit<TrackingOptions, "retentionMs">> & { retentionMs?: number };
  readonly on = this.emitter.on.bind(this.emitter);

  constructor(options: TrackingOptions = {}) {
    this.o = {
      historyLimit: options.historyLimit ?? 500, staleAfterMs: options.staleAfterMs ?? 30000, idleSpeed: options.idleSpeed ?? 0.5,
      minMoveMeters: options.minMoveMeters ?? 0, now: options.now ?? Date.now, retentionMs: options.retentionMs,
    };
    if (this.o.staleAfterMs > 0) this.timer = setInterval(() => this.checkStale(), Math.max(1000, this.o.staleAfterMs / 2));
  }

  ingest(input: unknown): IngestResult {
    const parsed = normalizePosition(input);
    if (!parsed.ok) return this.reject("invalid", parsed.message, input);
    const p = parsed.position;
    const asset = this.assets.get(p.id);
    const previous = asset?.latest ?? null;
    if (previous) {
      if (p.timestamp === previous.timestamp) return this.reject("duplicate", `already have a fix for ${p.id} at ${p.timestamp}`, input);
      if (p.timestamp < previous.timestamp) return this.reject("out-of-order", `fix for ${p.id} is older than the latest`, input);
      if (this.o.minMoveMeters > 0 && distance([previous.latitude, previous.longitude], [p.latitude, p.longitude]) < this.o.minMoveMeters) {
        // Not a move, but the asset is alive: refresh the clock without publishing a new position
        asset!.lastSeen = this.o.now();
        this.revive(p.id);
        return this.reject("jitter", "movement below the jitter threshold", input);
      }
    }
    const status = p.status ?? (p.speed !== undefined && p.speed < this.o.idleSpeed ? "idle" : "moving");
    const next: TrackedAsset = asset ?? { id: p.id, latest: p, status, lastSeen: 0, history: [] };
    next.latest = p; next.status = status; next.lastSeen = this.o.now();
    if (this.o.historyLimit > 0) {
      next.history.push(p);
      if (next.history.length > this.o.historyLimit) next.history.splice(0, next.history.length - this.o.historyLimit);
      if (this.o.retentionMs !== undefined) {
        const cutoff = p.timestamp - this.o.retentionMs;
        let drop = 0;
        while (drop < next.history.length - 1 && next.history[drop].timestamp < cutoff) drop++;
        if (drop) next.history.splice(0, drop);
      }
    }
    this.assets.set(p.id, next);
    this.revive(p.id);
    this.emitter.emit("position", { position: p, asset: next, previous });
    this.evaluateFences(p);
    return { ok: true, position: p };
  }

  ingestMany(inputs: readonly unknown[]): IngestResult[] { return inputs.map((i) => this.ingest(i)); }
  get(id: string): TrackedAsset | undefined { return this.assets.get(id); }
  list(): TrackedAsset[] { return [...this.assets.values()]; }
  history(id: string, range: { from?: number; to?: number } = {}): TrackingPosition[] {
    const h = this.assets.get(id)?.history ?? [];
    return h.filter((p) => (range.from === undefined || p.timestamp >= range.from) && (range.to === undefined || p.timestamp <= range.to));
  }
  remove(id: string) {
    if (!this.assets.delete(id)) return;
    this.stale.delete(id);
    for (const key of [...this.fenceState.keys()]) if (key.startsWith(`${id}\u0000`)) this.fenceState.delete(key);
    this.emitter.emit("remove", { id });
  }
  clear() { for (const id of [...this.assets.keys()]) this.remove(id); }

  /** Mark assets offline when nothing arrived for `staleAfterMs`. Runs on a timer; callable directly. */
  checkStale() {
    if (this.o.staleAfterMs <= 0) return;
    const t = this.o.now();
    for (const a of this.assets.values()) {
      if (!this.stale.has(a.id) && t - a.lastSeen >= this.o.staleAfterMs) {
        this.stale.add(a.id);
        a.status = "offline";
        this.emitter.emit("stale", { id: a.id, lastSeen: a.lastSeen });
      }
    }
  }

  private revive(id: string) {
    if (!this.stale.delete(id)) return;
    const a = this.assets.get(id)!;
    a.status = a.latest.status ?? (a.latest.speed !== undefined && a.latest.speed < this.o.idleSpeed ? "idle" : "moving");
    this.emitter.emit("online", { id });
  }

  private reject(reason: RejectReason, message: string, input: unknown): IngestResult {
    this.emitter.emit("rejected", { reason, message, input });
    return { ok: false, reason, message };
  }

  // ---------- geofences
  addGeofence(fence: Geofence) {
    if (this.fences.has(fence.id)) throw new Error(`geofence "${fence.id}" already exists`);
    if (fence.shape.type === "circle" && !(fence.shape.radius > 0)) throw new Error("circle geofence needs a positive radius");
    if (fence.shape.type === "polygon" && fence.shape.ring.length < 3) throw new Error("polygon geofence needs at least 3 points");
    this.fences.set(fence.id, fence);
    for (const a of this.assets.values()) this.evaluateFence(fence, a.latest);
  }
  removeGeofence(id: string) {
    this.fences.delete(id);
    for (const key of [...this.fenceState.keys()]) if (key.endsWith(`\u0000${id}`)) this.fenceState.delete(key);
  }
  listGeofences(): Geofence[] { return [...this.fences.values()]; }
  assetsInside(geofenceId: string): string[] {
    return [...this.fenceState].filter(([k, v]) => v.inside && k.endsWith(`\u0000${geofenceId}`)).map(([k]) => k.split("\u0000")[0]);
  }

  private evaluateFences(p: TrackingPosition) { for (const f of this.fences.values()) this.evaluateFence(f, p); }

  /** Signed distance to the boundary in meters: negative inside, positive outside */
  private signed(f: Geofence, p: TrackingPosition): number {
    const here: LatLng = [p.latitude, p.longitude];
    if (f.shape.type === "circle") return distance(f.shape.center, here) - f.shape.radius;
    const rings = [f.shape.ring, ...(f.shape.holes ?? [])];
    const d = Math.min(...rings.map((r) => distanceToRing(here, r)));
    const inside = pointInRing(here, f.shape.ring) && !(f.shape.holes ?? []).some((h) => pointInRing(here, h));
    return inside ? -d : d;
  }

  private evaluateFence(f: Geofence, p: TrackingPosition) {
    const key = `${p.id}\u0000${f.id}`;
    const s = this.signed(f, p), h = f.hysteresis ?? 10, confirm = Math.max(1, f.confirm ?? 2);
    const state = this.fenceState.get(key);
    if (!state) {
      const inside = s <= 0;
      this.fenceState.set(key, { inside, streak: 0 });
      if (inside) this.emitter.emit("geofence:enter", { geofenceId: f.id, assetId: p.id, position: p, initial: true });
      return;
    }
    // Entering needs the boundary crossed; leaving needs it crossed by `hysteresis` meters, so jitter on the edge does nothing
    const observedInside = state.inside ? s <= h : s <= 0;
    if (observedInside === state.inside) { state.streak = 0; return; }
    if (++state.streak < confirm) return;
    state.inside = observedInside; state.streak = 0;
    this.emitter.emit(observedInside ? "geofence:enter" : "geofence:exit", { geofenceId: f.id, assetId: p.id, position: p, initial: false });
  }

  dispose() {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    this.emitter.clear();
    this.assets.clear(); this.fences.clear(); this.fenceState.clear(); this.stale.clear();
  }
}
