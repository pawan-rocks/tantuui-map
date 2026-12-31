import { circleRing } from "../geo/index.js";
import type { LatLng, MapController } from "../types.js";
import { Emitter } from "../emitter.js";
import { addControl, iconButton, type ControlPosition, CONTROL_ORDER, isControlVisible, setControlVisible } from "./stack.js";

export interface LocateOptions {
  /** Corner of the map (default "top-right"). */
  position?: ControlPosition;
  /** Keep the blue dot and accuracy circle updating (default true) */
  watch?: boolean;
  /** Zoom to at least this level when first found (default 16) */
  zoom?: number;
  /** Draw the accuracy circle (default true) */
  accuracy?: boolean;
  /** Passed to the browser (default: high accuracy, 10 s timeout) */
  geolocation?: PositionOptions;
}

export interface LocateEvents {
  locate: { position: LatLng; accuracy: number };
  error: { message: string; code?: number };
  state: { state: "idle" | "locating" | "active" };
}

/** "Show my location", like the button in Google Maps: blue dot, accuracy circle, and the map flies there. Needs the user's permission and a secure page (HTTPS). */
export function createLocateControl(map: MapController, options: LocateOptions = {}) {
  const emitter = new Emitter<LocateEvents>();
  const dotId = `locate-dot-${Math.random().toString(36).slice(2, 7)}`, ringId = `${dotId}-accuracy`;
  type State = LocateEvents["state"]["state"];
  let watchId: number | null = null, state: State = "idle", first = true;
  const button = iconButton("Show my location", "locate", () => (state === "idle" ? locate() : stop()));
  const setState = (s: State) => { state = s; button.dataset["state"] = s; button.setAttribute("aria-pressed", String(s === "active")); emitter.emit("state", { state: s }); };

  const draw = (pos: GeolocationPosition) => {
    if (map.destroyed) return;
    const at: LatLng = [pos.coords.latitude, pos.coords.longitude], acc = pos.coords.accuracy;
    const point = { type: "Point" as const, coordinates: [at[1], at[0]] };
    if (map.features.get(dotId)) map.features.update(dotId, { geometry: point });
    else map.features.add({ id: dotId, geometry: point, properties: { className: "tuimap-locate-dot", tooltip: `You are within ${Math.round(acc)} m of this point`, label: "", icon: { color: "#2563eb" } } });
    if (options.accuracy !== false) {
      const ring = { type: "Polygon" as const, coordinates: [[...circleRing(at, Math.max(acc, 5), 48), circleRing(at, Math.max(acc, 5), 48)[0]].map((p) => [p[1], p[0]])] };
      if (map.features.get(ringId)) map.features.update(ringId, { geometry: ring });
      else map.features.add({ id: ringId, geometry: ring, interactive: false, properties: { className: "tuimap-locate-accuracy", interactive: false } });
    }
    if (first) { first = false; map.view.setView(at, Math.max(map.view.getZoom(), options.zoom ?? 16), { animate: true }); }
    setState("active");
    emitter.emit("locate", { position: at, accuracy: acc });
  };
  const fail = (e: GeolocationPositionError) => { stop(); emitter.emit("error", { message: e.code === 1 ? "Location permission was denied." : e.code === 3 ? "Finding your location took too long." : "Your location is not available.", code: e.code }); };

  function locate() {
    if (!navigator.geolocation) { emitter.emit("error", { message: "This browser cannot find your location." }); return; }
    first = true; setState("locating");
    const opts: PositionOptions = { enableHighAccuracy: true, timeout: 10000, maximumAge: 5000, ...options.geolocation };
    if (options.watch === false) navigator.geolocation.getCurrentPosition(draw, fail, opts);
    else watchId = navigator.geolocation.watchPosition(draw, fail, opts);
  }
  function stop() {
    if (watchId !== null) navigator.geolocation.clearWatch(watchId);
    watchId = null;
    for (const id of [dotId, ringId]) if (!map.destroyed && map.features.get(id)) map.features.remove(id);
    setState("idle");
  }
  button.dataset["state"] = "idle";
  const remove = addControl(map, button, options.position ?? "top-right", { order: CONTROL_ORDER.locate });
  const off = map.events.on("map:destroy", () => destroy());
  function destroy() { off(); stop(); remove(); emitter.clear(); }
  return { element: button, locate, stop, setVisible: (v: boolean, o?: { keepSpace?: boolean }) => setControlVisible(button, v, o), get visible() { return isControlVisible(button); }, get state() { return state; }, on: emitter.on.bind(emitter), destroy };
}
