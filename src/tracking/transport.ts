import { Emitter } from "../emitter.js";

export type TransportState = "connecting" | "open" | "closed" | "retrying" | "failed";

export interface WebSocketTransportOptions {
  /** URL, or a function returning one (use it to attach a fresh auth token on every connect) */
  url: string | (() => string | Promise<string>);
  /** WebSocket sub-protocols. */
  protocols?: string | string[];
  /** Turn a raw message into position objects (default: JSON, single object or array) */
  parse?: (data: unknown) => unknown;
  /** Delay before reconnect attempts: initial * factor^attempt, capped at max, with +/- jitter (a 0..1 share) */
  backoff?: { initial?: number; max?: number; factor?: number; jitter?: number; maxAttempts?: number };
  /** Replace for tests or non-browser runtimes */
  WebSocket?: typeof WebSocket;
  /** Random numbers 0 to 1 for the reconnect jitter (default Math.random; set for repeatable tests). */
  random?: () => number;
}

export interface TransportEvents {
  state: { state: TransportState; attempt: number; delayMs?: number };
  positions: { items: unknown[] };
  error: { message: string };
}

/**
 * Receives positions over a WebSocket and reconnects with bounded exponential backoff.
 * The application supplies the URL (and so the credentials); nothing is stored here.
 */
export class WebSocketTransport {
  private socket: WebSocket | null = null;
  private attempt = 0;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private wanted = false;
  private readonly emitter = new Emitter<TransportEvents>();
  readonly on = this.emitter.on.bind(this.emitter);
  state: TransportState = "closed";

  constructor(private options: WebSocketTransportOptions) {}

  connect() {
    if (this.wanted) return;
    this.wanted = true;
    this.attempt = 0;
    void this.open();
  }

  close() {
    this.wanted = false;
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    const s = this.socket;
    this.socket = null;
    if (s) { s.onclose = s.onerror = s.onmessage = s.onopen = null; try { s.close(); } catch { /* already closed */ } }
    this.set("closed");
  }

  /** Forward every received batch to a TrackingService-like sink */
  pipeTo(sink: { ingestMany(items: readonly unknown[]): unknown }) { return this.on("positions", (e) => void sink.ingestMany(e.items)); }

  private set(state: TransportState, delayMs?: number) {
    this.state = state;
    this.emitter.emit("state", { state, attempt: this.attempt, delayMs });
  }

  private async open() {
    const Impl = this.options.WebSocket ?? globalThis.WebSocket;
    if (!Impl) { this.emitter.emit("error", { message: "WebSocket is not available in this environment" }); this.set("failed"); this.wanted = false; return; }
    this.set("connecting");
    let url: string;
    try { url = typeof this.options.url === "function" ? await this.options.url() : this.options.url; }
    catch (e) { this.emitter.emit("error", { message: `could not get the socket URL: ${(e as Error).message}` }); return this.retry(); }
    if (!this.wanted) return;
    let socket: WebSocket;
    try { socket = new Impl(url, this.options.protocols); } catch (e) { this.emitter.emit("error", { message: (e as Error).message }); return this.retry(); }
    this.socket = socket;
    socket.onopen = () => { this.attempt = 0; this.set("open"); };
    socket.onmessage = (ev) => {
      try {
        const raw: unknown = this.options.parse ? ev.data : typeof ev.data === "string" ? JSON.parse(ev.data) : ev.data;
        const out = this.options.parse ? this.options.parse(raw) : raw;
        this.emitter.emit("positions", { items: Array.isArray(out) ? out : [out] });
      } catch (e) { this.emitter.emit("error", { message: `bad message: ${(e as Error).message}` }); }
    };
    socket.onerror = () => this.emitter.emit("error", { message: "socket error" });
    socket.onclose = () => { this.socket = null; if (this.wanted) this.retry(); };
  }

  private retry() {
    const b = this.options.backoff ?? {};
    const max = b.maxAttempts ?? 10;
    if (this.attempt >= max) { this.wanted = false; this.set("failed"); return; }
    const base = Math.min(b.max ?? 15000, (b.initial ?? 500) * (b.factor ?? 2) ** this.attempt);
    const jitter = b.jitter ?? 0.3, rnd = (this.options.random ?? Math.random)();
    const delay = Math.round(base * (1 + (rnd * 2 - 1) * jitter));
    this.attempt++;
    this.set("retrying", delay);
    this.timer = setTimeout(() => { this.timer = null; if (this.wanted) void this.open(); }, delay);
  }
}
