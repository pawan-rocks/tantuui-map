// A fleet simulator and a pretend server, so an app can try tracking (and test its own UI) without a real feed.
// Vehicles roam around a center, turn a little every second, and head home when they stray too far. Nothing here touches the DOM.
import { bearing, destination, distance } from "../geo/index.js";
import type { LatLng } from "../types.js";
import type { TrackingPosition } from "./service.js";

export interface SimVehicle {
  id: string;
  at: LatLng;
  heading: number;
  /** meters per second */
  speed: number;
  /** ticks left in a pretend signal loss */
  mute: number;
}
export interface FleetSimulatorOptions {
  /** Vehicles roam around this point, as [latitude, longitude]. */
  center: LatLng;
  /** Number of vehicles (default 12) */
  count?: number;
  /** Vehicles start within this many meters of the center (default 6000) */
  spawnRadius?: number;
  /** Vehicles beyond this distance turn back to the center (default 8000) */
  roamRadius?: number;
  /** [slowest, fastest] in meters per second (default [6, 16]) */
  speed?: readonly [number, number];
  /** Ids are `${idPrefix}-01`, `-02`, ... (default "TRK") */
  idPrefix?: string;
  /** The most a vehicle turns in one second, in degrees (default 24) */
  turn?: number;
  /** Now and then one vehicle goes silent for a while (to see "offline"). true, or { every, ticks } (default every 20 ticks, for 25). */
  dropouts?: boolean | { every?: number; ticks?: number };
  /** Now and then an old message is sent again (a feed must reject it). true, or { every, ageMs } (default every 12 ticks, 60 s old). */
  lateMessages?: boolean | { every?: number; ageMs?: number };
  /** Random numbers, 0 up to 1 (default Math.random; pass `seededRandom(1)` for repeatable runs) */
  random?: () => number;
}
export class FleetSimulator {
  vehicles: SimVehicle[] = [];
  private ticks = 0;
  private timer = 0;
  private readonly o: Required<Pick<FleetSimulatorOptions, "spawnRadius" | "roamRadius" | "speed" | "idPrefix" | "turn">> & FleetSimulatorOptions;
  private readonly rnd: () => number;
  constructor(options: FleetSimulatorOptions) {
    this.o = { spawnRadius: 6000, roamRadius: 8000, speed: [6, 16], idPrefix: "TRK", turn: 24, ...options };
    this.rnd = options.random ?? Math.random;
    this.spawn(options.count ?? 12);
  }
  /** Replace the vehicles with `count` new ones */
  spawn(count: number): void {
    const [lo, hi] = this.o.speed;
    this.vehicles = Array.from({ length: count }, (_, i) => ({
      id: `${this.o.idPrefix}-${String(i + 1).padStart(2, "0")}`, at: destination(this.o.center, this.rnd() * 360, this.rnd() * this.o.spawnRadius), heading: this.rnd() * 360, speed: lo + this.rnd() * (hi - lo), mute: 0,
    }));
  }
  private move(v: SimVehicle, dt: number) {
    const far = distance(v.at, this.o.center) > this.o.roamRadius;
    v.heading = ((far ? bearing(v.at, this.o.center) : v.heading) + (this.rnd() - 0.5) * this.o.turn + 360) % 360;
    v.at = destination(v.at, v.heading, v.speed * dt);
  }
  private message(v: SimVehicle, timestamp: number): TrackingPosition { return { id: v.id, latitude: v.at[0], longitude: v.at[1], heading: v.heading, speed: v.speed, timestamp }; }
  /** Move every vehicle forward by `dt` seconds and return the messages to publish (silent vehicles and late messages included when switched on) */
  tick(now = Date.now(), dt = 1): TrackingPosition[] {
    this.ticks++;
    const batch: TrackingPosition[] = [];
    for (const v of this.vehicles) { this.move(v, dt); if (v.mute > 0) { v.mute--; continue; } batch.push(this.message(v, now)); }
    const drop = this.o.dropouts === true ? {} : this.o.dropouts || null;
    if (drop && this.vehicles.length && this.ticks % (drop.every ?? 20) === 0) this.vehicles[Math.floor(this.rnd() * this.vehicles.length)].mute = drop.ticks ?? 25;
    const late = this.o.lateMessages === true ? {} : this.o.lateMessages || null;
    if (late && this.vehicles[0] && this.ticks % (late.every ?? 12) === 0) batch.push(this.message(this.vehicles[0], now - (late.ageMs ?? 60_000)));
    return batch;
  }
  /** `seconds` of past movement, oldest first, ending at the vehicles' position now. Feed it to the service so trails and replay have something to show. */
  history(seconds = 150, now = Date.now()): TrackingPosition[] {
    const out: TrackingPosition[] = [];
    for (let k = seconds; k > 0; k--) for (const v of this.vehicles) { this.move(v, 1); out.push(this.message(v, now - k * 1000)); }
    return out;
  }
  get running() { return this.timer !== 0; }
  /** Call `publish` with a batch every `intervalMs` (default 1000). Starting twice restarts. */
  start(publish: (batch: TrackingPosition[]) => void, options: { intervalMs?: number; dt?: number } = {}): void {
    this.stop();
    const dt = options.dt ?? 1;
    this.timer = window.setInterval(() => publish(this.tick(Date.now(), dt)), options.intervalMs ?? 1000);
  }
  stop(): void { if (this.timer) { clearInterval(this.timer); this.timer = 0; } }
  dispose(): void { this.stop(); this.vehicles = []; }
}

/** The pieces of a WebSocket that WebSocketTransport uses */
export interface MockSocketLike {
  onopen: (() => void) | null; onclose: (() => void) | null; onerror: (() => void) | null; onmessage: ((e: { data: string }) => void) | null;
  close(): void;
}
/**
 * A pretend server for WebSocketTransport: give `server.WebSocket` as the transport's `WebSocket` option, then `send()` batches,
 * `drop()` the connection, or make the next connections fail with `fail(n)` to see reconnects.
 */
export class MockFleetServer {
  readonly sockets = new Set<MockSocketLike>();
  /** How many of the next connection attempts fail */
  failNext = 0;
  /** How long a connection takes to open, in milliseconds (default 350) */
  connectDelayMs = 350;
  readonly WebSocket: new (url: string) => MockSocketLike;
  constructor(options: { connectDelayMs?: number } = {}) {
    if (options.connectDelayMs !== undefined) this.connectDelayMs = options.connectDelayMs;
    const sockets = this.sockets, shouldFail = () => (this.failNext > 0 ? (this.failNext--, true) : false), delay = () => this.connectDelayMs;
    this.WebSocket = class implements MockSocketLike {
      onopen: (() => void) | null = null; onclose: (() => void) | null = null; onerror: (() => void) | null = null; onmessage: ((e: { data: string }) => void) | null = null;
      constructor(public url: string) {
        setTimeout(() => {
          if (shouldFail()) { this.onerror?.(); this.onclose?.(); }
          else { sockets.add(this); this.onopen?.(); }
        }, delay());
      }
      close() { sockets.delete(this); }
    };
  }
  /** Send a batch of positions (or any JSON) to every connected socket */
  send(batch: unknown): void { const data = JSON.stringify(batch); for (const s of this.sockets) s.onmessage?.({ data }); }
  /** Close every connection from the server side */
  drop(): void { for (const s of [...this.sockets]) { this.sockets.delete(s); s.onclose?.(); } }
  /** Drop the connection and refuse the next `attempts` reconnects */
  fail(attempts = 3): void { this.failNext = attempts; this.drop(); }
}
