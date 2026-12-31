// Directions: pick a start and a destination (by clicking the map, by dragging the A and B pins, or from code), pick a travel mode, see the route,
// its distance and time, and the turn-by-turn list. The routing service is pluggable; the default is OSRM.
import { Emitter } from "../emitter.js";
import { formatDistance } from "../geo/index.js";
import { OsrmRouter, formatDuration, showRoute, type RouteResult, type Router, type ShownRoute, type TravelMode } from "../services/routing.js";
import type { LatLng, MapController } from "../types.js";
import type { ContextMenuContext, ContextMenuItem } from "./context-menu.js";
import { CONTROL_ORDER, addControl, isControlVisible, setControlVisible, type ControlPosition } from "./stack.js";

export interface DirectionsOptions {
  /** Finds the route (default OSRM's public server: for real traffic use your own) */
  router?: Router;
  /** Corner of the map (default "top-left"). Ignored when `mount` is set. */
  position?: ControlPosition;
  /** The little panel with buttons, summary and steps (default true). false: control it from code only. */
  ui?: boolean;
  /** Put the panel inside your own element (a sidebar) instead of a corner of the map */
  mount?: HTMLElement;
  /** Starting travel mode (default "driving"). */
  mode?: TravelMode;
  /** Zoom to the route when it is found (default true) */
  fit?: boolean;
  /** Prefix of the map feature ids (default "dir-") */
  idPrefix?: string;
  /** Colors of the A and B pins (default green and red) */
  colors?: { start?: string; end?: string };
}
export interface DirectionsEvents {
  /** Start, destination or mode changed */
  change: { start: LatLng | null; end: LatLng | null; mode: TravelMode };
  /** A route was found */
  route: RouteResult;
  error: { message: string };
}
export interface DirectionsControl {
  /** The panel element. */
  readonly element: HTMLElement;
  /** The start point, or null. */
  readonly start: LatLng | null;
  /** The destination, or null. */
  readonly end: LatLng | null;
  /** The travel mode now. */
  readonly mode: TravelMode;
  /** The route on screen, or null */
  readonly route: RouteResult | null;
  /** Set (or clear with null) the start. The A pin appears and the route is found when both ends are set. */
  setStart(point: LatLng | null): void;
  /** Set (or clear with null) the destination. */
  setEnd(point: LatLng | null): void;
  /** The next click on the map sets this point (Escape cancels) */
  pick(which: "start" | "end"): void;
  /** Swap start and destination. */
  swap(): void;
  /** Change the travel mode and find the route again. */
  setMode(mode: TravelMode): void;
  /** Remove the pins and the route */
  clear(): void;
  /** Subscribe to change, route and error. Returns an unsubscribe function. */
  on<K extends keyof DirectionsEvents>(type: K, listener: (event: DirectionsEvents[K]) => void): () => void;
  /** Show or hide the panel. It keeps its slot unless `keepSpace` is false. */
  setVisible(visible: boolean, options?: { keepSpace?: boolean }): void;
  /** Whether the panel is shown. */
  readonly visible: boolean;
  /** Remove the panel, the pins and the route. */
  destroy(): void;
}
const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls = "", text?: string) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; };
const point = (p: LatLng | null) => (p ? `${p[0].toFixed(4)}, ${p[1].toFixed(4)}` : "not set");

export function createDirectionsControl(map: MapController, options: DirectionsOptions = {}): DirectionsControl {
  const router = options.router ?? new OsrmRouter();
  const emitter = new Emitter<DirectionsEvents>();
  const prefix = options.idPrefix ?? "dir-";
  const container = map.surface!.container;
  const colors = { start: options.colors?.start ?? "#16a34a", end: options.colors?.end ?? "#dc2626" };
  let start: LatLng | null = null, end: LatLng | null = null, mode: TravelMode = options.mode ?? "driving";
  let picking: "start" | "end" | null = null, shown: ShownRoute | null = null, current: RouteResult | null = null, abort: AbortController | null = null;
  const startId = `${prefix}start`, endId = `${prefix}end`;

  // ---- pins
  const pin = (id: string, p: LatLng, label: string, color: string) => {
    const geometry = { type: "Point" as const, coordinates: [p[1], p[0]] };
    if (map.features.get(id)) map.features.update(id, { geometry });
    else map.features.add({ id, geometry, properties: { label, icon: { color }, draggable: true, tooltip: `${label === "A" ? "Start" : "Destination"} (drag to change)`, zIndex: 5 } });
  };
  const dropPin = (id: string) => { if (!map.destroyed && map.features.get(id)) map.features.remove(id); };

  // ---- panel
  const ui = options.ui !== false;
  const root = el("div", "tuimap-dir");
  const summary = el("div", "tuimap-dir-summary"); summary.hidden = true;
  const steps = el("ol", "tuimap-dir-steps"); steps.hidden = true;
  const points = el("div", "tuimap-dir-points");
  const btn = (text: string, on: () => void, cls = "") => { const b = el("button", `tuimap-dir-btn ${cls}`.trim(), text); b.type = "button"; b.addEventListener("click", on); return b; };
  const modes = el("div", "tuimap-dir-modes"); modes.setAttribute("role", "group"); modes.setAttribute("aria-label", "Travel mode");
  const modeButtons = (["driving", "walking", "cycling"] as const).map((m) => { const b = btn(m === "driving" ? "Drive" : m === "walking" ? "Walk" : "Cycle", () => setMode(m)); b.dataset["mode"] = m; return b; });
  modes.append(...modeButtons);
  const startBtn = btn("Set start", () => pickPoint("start")), endBtn = btn("Set destination", () => pickPoint("end"));
  if (ui) {
    const head = el("div", "tuimap-dir-head", "Directions");
    root.append(head, el("div", "tuimap-dir-row"), points, modes, summary, steps);
    root.children[1].append(startBtn, endBtn, btn("Swap", () => swap()), btn("Clear", () => clear(), "tuimap-dir-danger"));
  }
  if (options.mount) root.classList.add("tuimap-dir--embedded");
  let removeControl: (() => void) | null = !ui ? null : options.mount ? (options.mount.append(root), () => root.remove()) : addControl(map, root, options.position ?? "top-left", { order: CONTROL_ORDER.directions });
  for (const t of ["pointerdown", "wheel"] as const) root.addEventListener(t, (e) => e.stopPropagation());

  function paint() {
    points.textContent = `Start: ${point(start)}  \u2022  Destination: ${point(end)}`;
    for (const b of modeButtons) b.setAttribute("aria-pressed", String(b.dataset["mode"] === mode));
    startBtn.classList.toggle("on", picking === "start"); endBtn.classList.toggle("on", picking === "end");
  }
  async function compute() {
    abort?.abort();
    if (!start || !end) return;
    abort = new AbortController();
    summary.hidden = false; summary.textContent = "Finding a route\u2026"; steps.hidden = true;
    try {
      const [r] = await router.route([start, end], { mode, signal: abort.signal });
      if (!r) throw new Error("no route");
      current = r; shown?.remove();
      shown = showRoute(map, r, { id: `${prefix}route`, markers: false });
      if (options.fit !== false) shown.fit();
      summary.replaceChildren(el("b", "", formatDistance(r.distance)), document.createTextNode(` \u00b7 ${formatDuration(r.duration)}${r.summary ? ` \u00b7 via ${r.summary}` : ""}`));
      steps.replaceChildren(...r.steps.map((s) => { const li = el("li"); li.append(el("span", "", s.instruction), el("small", "", formatDistance(s.distance))); li.addEventListener("click", () => map.view.setView(s.location, 17, { animate: true })); return li; }));
      steps.hidden = false;
      emitter.emit("route", r);
    } catch (e) {
      if ((e as Error).name === "AbortError") return;
      summary.textContent = (e as Error).message; steps.hidden = true; shown?.remove(); shown = null; current = null;
      emitter.emit("error", { message: (e as Error).message });
    }
  }
  const changed = () => { paint(); emitter.emit("change", { start, end, mode }); };
  function setStart(p: LatLng | null) { start = p; if (p) pin(startId, p, "A", colors.start); else dropPin(startId); changed(); if (p) void compute(); else resetRoute(); }
  function setEnd(p: LatLng | null) { end = p; if (p) pin(endId, p, "B", colors.end); else dropPin(endId); changed(); if (p) void compute(); else resetRoute(); }
  function resetRoute() { abort?.abort(); shown?.remove(); shown = null; current = null; summary.hidden = true; steps.hidden = true; }
  function pickPoint(which: "start" | "end") { picking = which; container.style.cursor = "crosshair"; paint(); }
  function stopPicking() { picking = null; container.style.cursor = ""; paint(); }
  function swap() { const a = start, b = end; start = b; end = a; if (start) pin(startId, start, "A", colors.start); else dropPin(startId); if (end) pin(endId, end, "B", colors.end); else dropPin(endId); changed(); void compute(); }
  function setMode(m: TravelMode) { mode = m; changed(); void compute(); }
  function clear() { abort?.abort(); dropPin(startId); dropPin(endId); start = end = null; stopPicking(); resetRoute(); changed(); }

  const offs: (() => void)[] = [
    map.events.on("map:click", (e) => { if (picking) { const w = picking; stopPicking(); if (w === "start") setStart(e.latlng); else setEnd(e.latlng); } }),
    map.events.on("feature:dragend", (e) => { if (e.id === startId) { start = e.latlng; changed(); void compute(); } else if (e.id === endId) { end = e.latlng; changed(); void compute(); } }),
    map.events.on("map:destroy", () => destroy()),
  ];
  const onKey = (e: KeyboardEvent) => { if (e.key === "Escape" && picking) stopPicking(); };
  container.addEventListener("keydown", onKey);
  paint();
  function destroy() {
    if (!removeControl && !offs.length) return;
    abort?.abort(); offs.splice(0).forEach((f) => f()); container.removeEventListener("keydown", onKey); container.style.cursor = "";
    dropPin(startId); dropPin(endId); shown?.remove(); shown = null; removeControl?.(); removeControl = null; emitter.clear();
  }
  return {
    element: root, get start() { return start; }, get end() { return end; }, get mode() { return mode; }, get route() { return current; },
    setStart, setEnd, pick: pickPoint, swap, setMode, clear, on: (t, l) => emitter.on(t, l),
    setVisible: (v, o) => setControlVisible(root, v, o), get visible() { return isControlVisible(root); }, destroy,
  };
}
/** Ready-made right-click items: "Directions from here" and "Directions to here" */
export function directionsMenuItems(directions: DirectionsControl): (context: ContextMenuContext) => ContextMenuItem[] {
  return ({ latlng }) => [
    { label: "Directions from here", onSelect: () => directions.setStart(latlng) },
    { label: "Directions to here", onSelect: () => directions.setEnd(latlng) },
  ];
}
