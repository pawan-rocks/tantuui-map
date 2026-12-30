import { Emitter } from "../emitter.js";
import type { TrackingPosition } from "./service.js";

export interface PlaybackFrame {
  position: TrackingPosition;
  /** 0..1 */
  progress: number;
  /** Virtual ms from the start */
  time: number;
  index: number;
}
export interface PlaybackEvents { frame: PlaybackFrame; end: { loop: boolean }; state: { playing: boolean; speed: number } }
export interface PlaybackOptions {
  /** Playback speed as a multiple of real time (default 1). */
  speed?: number;
  /** Start again at the end (default false). */
  loop?: boolean;
  /** Gaps between fixes longer than this are shortened to it, so a parked vehicle does not stall the replay (default 60000) */
  maxGapMs?: number;
}

const shortestAngle = (a: number, b: number) => ((((b - a) % 360) + 540) % 360) - 180;

/** Replays a recorded track with interpolation. Drive it with play(), or call tick(ms) yourself (tests, custom loops). */
export class TrackPlayback {
  private readonly track: TrackingPosition[];
  private readonly virtual: number[] = [];
  private t = 0;
  private raf = 0;
  private last = 0;
  playing = false;
  speed: number;
  loop: boolean;
  private readonly emitter = new Emitter<PlaybackEvents>();
  readonly on = this.emitter.on.bind(this.emitter);
  /**
   * Send every frame to a tracking service as one vehicle (default id "replay"), so a TrackingLayer shows the replay like a live vehicle.
   * Timestamps always move forward (the service refuses older ones), so seeking backwards and replaying work. Returns a function that stops it.
   */
  pipeTo(service: { ingest(position: TrackingPosition): unknown; get(id: string): { latest: { timestamp: number } } | undefined }, options: { id?: string } = {}): () => void {
    const id = options.id ?? "replay";
    return this.emitter.on("frame", (f) => { service.ingest({ ...f.position, id, timestamp: Math.max(f.position.timestamp, (service.get(id)?.latest.timestamp ?? 0) + 1) }); });
  }

  constructor(track: readonly TrackingPosition[], options: PlaybackOptions = {}) {
    if (track.length === 0) throw new Error("a track needs at least one position");
    this.track = [...track].sort((a, b) => a.timestamp - b.timestamp);
    this.speed = options.speed ?? 1;
    this.loop = options.loop ?? false;
    const gap = options.maxGapMs ?? 60000;
    let v = 0;
    this.virtual.push(0);
    for (let i = 1; i < this.track.length; i++) { v += Math.min(this.track[i].timestamp - this.track[i - 1].timestamp, gap); this.virtual.push(v); }
  }

  /** Virtual length in ms */
  get duration() { return this.virtual[this.virtual.length - 1]; }
  get time() { return this.t; }
  get progress() { return this.duration === 0 ? 1 : this.t / this.duration; }

  /** Interpolated position at a virtual time */
  at(time: number): PlaybackFrame {
    const t = Math.max(0, Math.min(time, this.duration));
    let lo = 0, hi = this.virtual.length - 1;
    while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (this.virtual[mid] <= t) lo = mid; else hi = mid; }
    const a = this.track[lo], b = this.track[Math.min(lo + 1, this.track.length - 1)];
    const span = this.virtual[Math.min(lo + 1, this.virtual.length - 1)] - this.virtual[lo];
    const f = span > 0 ? (t - this.virtual[lo]) / span : 0;
    const heading = a.heading !== undefined && b.heading !== undefined ? (a.heading + shortestAngle(a.heading, b.heading) * f + 360) % 360 : (a.heading ?? b.heading);
    const position: TrackingPosition = {
      id: a.id, latitude: a.latitude + (b.latitude - a.latitude) * f, longitude: a.longitude + (b.longitude - a.longitude) * f,
      timestamp: Math.round(a.timestamp + (b.timestamp - a.timestamp) * f),
    };
    if (heading !== undefined) position.heading = heading;
    const speed = a.speed !== undefined && b.speed !== undefined ? a.speed + (b.speed - a.speed) * f : (a.speed ?? b.speed);
    if (speed !== undefined) position.speed = speed;
    return { position, progress: this.duration === 0 ? 1 : t / this.duration, time: t, index: lo };
  }

  seek(progress: number) {
    this.t = Math.max(0, Math.min(1, progress)) * this.duration;
    this.emitter.emit("frame", this.at(this.t));
  }

  setSpeed(speed: number) {
    if (!(speed > 0) || !Number.isFinite(speed)) throw new Error("speed must be a positive number");
    this.speed = speed;
    this.emitter.emit("state", { playing: this.playing, speed });
  }

  /** Advance by `ms` of real time (scaled by speed) */
  tick(ms: number) {
    this.t += ms * this.speed;
    if (this.t >= this.duration) {
      if (this.loop) this.t = this.duration === 0 ? 0 : this.t % this.duration;
      else { this.t = this.duration; this.emitter.emit("frame", this.at(this.t)); this.pause(); this.emitter.emit("end", { loop: false }); return; }
    }
    this.emitter.emit("frame", this.at(this.t));
  }

  play() {
    if (this.playing) return;
    if (this.t >= this.duration) this.t = 0;
    this.playing = true;
    this.last = performance.now();
    const loop = () => {
      if (!this.playing) return;
      const n = performance.now();
      this.tick(Math.min(n - this.last, 100));
      this.last = n;
      if (this.playing) this.raf = requestAnimationFrame(loop);
    };
    this.raf = requestAnimationFrame(loop);
    this.emitter.emit("state", { playing: true, speed: this.speed });
  }

  pause() {
    if (!this.playing) return;
    this.playing = false;
    cancelAnimationFrame(this.raf);
    this.emitter.emit("state", { playing: false, speed: this.speed });
  }

  dispose() { this.pause(); this.emitter.clear(); }
}
