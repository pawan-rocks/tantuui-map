import "@tantuui/maps/maps.css";
import "./studio.css";
import { createMap, type LatLng, type MapFeature } from "@tantuui/maps";
import { addGeofencesFromShape, createDrawing, createDrawToolbar, measure, shapeOf, type Drawing } from "@tantuui/maps/draw";
import { FleetSimulator, MockFleetServer, TrackingLayer, TrackingService, TrackPlayback, WebSocketTransport, type TransportState } from "@tantuui/maps/tracking";
import { createPointLayer, type PointDatum, type PointLayer } from "@tantuui/maps/layers";
import { gaussianPoints } from "@tantuui/maps/geo";
import { CHECKS, runCheck, type Result } from "./checks";
import { mountTools } from "./tools";
import { mountIndia } from "./india";

import { $, btn, card, h, icon, note, row, seg, stat, sw, timeNow, toast, type Child } from "./ui";
void (null as unknown as Child);

// ================================================================ map + theme
const DELHI: LatLng = [28.6139, 77.209];
const mapEl = $("#map");
const map = createMap({ container: mapEl, center: DELHI, zoom: 11, tiles: "osm", gestureHandling: new URLSearchParams(location.search).get("gestures") === "cooperative" ? "cooperative" : "greedy" });
const readout = $("#readout");
map.events.on("map:viewchange", ({ center, zoom }) => { readout.textContent = `${center[0].toFixed(4)}, ${center[1].toFixed(4)}  \u00b7  z${zoom.toFixed(2)}`; });
const flyTo = (ll: LatLng, zoom = 14) => map.view.setView(ll, zoom, { animate: true });
const themeBtn = $("#theme");
function setTheme(t: "light" | "dark") {
  document.body.dataset.theme = t; mapEl.dataset.theme = t;
  themeBtn.replaceChildren(icon(t === "dark" ? "sun" : "moon"));
}
setTheme(matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light");
themeBtn.onclick = () => setTheme(document.body.dataset.theme === "dark" ? "light" : "dark");
$("#help").replaceChildren(icon("help"));
$("#search").append(icon("search"), h("span", { textContent: "Search or run a command" }), h("kbd", { textContent: navigator.platform.includes("Mac") ? "\u2318K" : "Ctrl K" }));

// panel collapse
const panel = $("#panel"), collapse = $("#collapse");
collapse.replaceChildren(icon("left"));
collapse.onclick = () => {
  const hidden = panel.classList.toggle("collapsed");
  collapse.setAttribute("aria-expanded", String(!hidden));
  collapse.setAttribute("aria-label", hidden ? "Show panel" : "Hide panel");
  mapEl.style.setProperty("--tuimap-inset-left", hidden ? "12px" : "396px");
  mapEl.style.setProperty("--tuimap-toolbar-inset-left", hidden ? "60px" : "444px");
};

// ================================================================ tabs
interface Tab { id: string; label: string; icon: string; el: HTMLElement; badge?: HTMLElement }
const tabs: Tab[] = ["draw:Draw:draw", "fleet:Fleet:fleet", "data:Big data:data", "checks:Checks:checks"].map((s) => {
  const [id, label, ic] = s.split(":") as [string, string, string];
  return { id, label, icon: ic, el: h("section", { hidden: id !== "draw" }) };
});
const tabBar = $("#tabs"), body = $("#panel-body");
for (const t of tabs) {
  t.el.dataset.panel = t.id;
  t.badge = h("span", { class: "badge", hidden: true });
  const b = h("button", { type: "button", role: "tab", "aria-selected": String(t.id === "draw"), onclick: () => showTab(t.id) }, icon(t.icon), t.label, t.badge);
  b.dataset.tab = t.id; tabBar.append(b); body.append(t.el);
}
const tabHooks: Record<string, () => void> = {};
function showTab(id: string) {
  if (id === "tools" || id === "india") return openDock(id);
  for (const t of tabs) t.el.hidden = t.id !== id;
  tabBar.querySelectorAll<HTMLElement>("button").forEach((b) => b.setAttribute("aria-selected", String(b.dataset.tab === id)));
  tabHooks[id]?.();
}
const T = (id: string) => tabs.find((t) => t.id === id)!;
// ---- the dock: map tools that work in every mode (they are not a tab, so any mode can be combined with them)
const dock = $("#dock"), dockTabs = $("#dock-tabs"), dockBody = $("#dock-body"), dockToggle = $("#dock-toggle");
const panes: Record<string, HTMLElement> = {};
for (const [id, label, ic] of [["tools", "Tools", "compass"], ["india", "India chart", "map"]] as const) {
  panes[id] = h("section", { hidden: true }); panes[id].dataset.panel = id; dockBody.append(panes[id]);
  const b = h("button", { type: "button", role: "tab", "aria-selected": "false", onclick: () => openDock(id) }, icon(ic), label); b.dataset.tab = id; dockTabs.append(b);
}
const P = (id: string) => panes[id]!;
let dockPane = "tools";
function openDock(id: string, open = true) {
  dockPane = id;
  dock.dataset.open = String(open); dockToggle.setAttribute("aria-expanded", String(open));
  for (const [k, el] of Object.entries(panes)) el.hidden = k !== id;
  dockTabs.querySelectorAll<HTMLElement>("button").forEach((b) => b.setAttribute("aria-selected", String(open && b.dataset.tab === id)));
}
dockToggle.onclick = () => openDock(dockPane, dock.dataset.open !== "true");
// ================================================================ shared tracking service (used by Draw -> geofence and by Fleet)
const service = new TrackingService({ staleAfterMs: 15000, historyLimit: 600 });
const trackLayer = new TrackingLayer(map, service, { animationMs: 1000, trailLength: 35 });
let addGeofenceFromShape: (name: string, f: MapFeature) => void = () => {};

// ================================================================ Draw
let drawing: Drawing;
{
  const root = T("draw").el;
  drawing = createDrawing(map, { popups: true });
  createDrawToolbar(map, drawing);
  const PALETTE = ["#4f46e5", "#0ea5e9", "#16a34a", "#f59e0b", "#ef4444", "#a855f7"];
  const nameOf = (f: MapFeature) => drawing.nameOf(f.id);
  const styleOf = (f: MapFeature) => (f.properties["style"] ?? {}) as { stroke?: string; fillOpacity?: number };
  const list = h("ul", { class: "list" });
  const count = h("span");
  const inspector = h("div", { class: "card", hidden: true });
  function renderInspector() {
    const id = drawing.selectedId, f = id ? map.features.get(id) : undefined, s = f && shapeOf(f);
    inspector.hidden = !f || !s;
    if (!f || !s) return;
    const name = h("input", { class: "tuimap-input", type: "text", value: nameOf(f), "aria-label": "Shape name" });
    name.onchange = () => { drawing.rename(f.id, name.value); renderList(); };
    const colors = h("div", { class: "colors" }, ...PALETTE.map((c) => { const b = h("button", { type: "button", "aria-label": `Color ${c}`, style: `background:${c}`, "aria-pressed": String(styleOf(f).stroke === c), onclick: () => drawing.setStyle(f.id, { stroke: c, fill: c }) }); return b; }));
    const op = h("input", { type: "range", min: "0", max: "0.8", step: "0.05", value: String(styleOf(f).fillOpacity ?? 0.2), "aria-label": "Fill opacity" });
    op.onchange = () => drawing.setStyle(f.id, { fillOpacity: Number(op.value) });
    const closed = s.kind === "polygon" || s.kind === "multipolygon" || s.kind === "rectangle" || s.kind === "circle";
    inspector.replaceChildren(...([
      h("h3", {}, "Selected", h("span", { textContent: measure(s).label, style: "text-transform:none;letter-spacing:0;font-weight:500" })),
      name,
      s.kind === "point" || s.kind === "multipoint" ? null : colors,
      closed ? row(h("span", { class: "note", textContent: "Fill" }), op) : null,
      row(btn("Zoom to", () => drawing.fit(f.id, { padding: 110 }), { icon: "locate", cls: "sm" }),
        closed ? btn("Use as geofence", () => addGeofenceFromShape(nameOf(f), f), { icon: "shield", cls: "sm" }) : null,
        btn("Delete", () => drawing.delete(f.id), { icon: "trash", cls: "sm danger" })),
    ].filter(Boolean) as Node[]));
  }
  function renderList() {
    list.replaceChildren();
    const ids = drawing.list();
    count.textContent = ids.length ? `${ids.length}` : "";
    T("draw").badge!.hidden = !ids.length; T("draw").badge!.textContent = String(ids.length);
    if (!ids.length) list.append(h("li", { class: "empty" }, icon("layers"), "Nothing drawn yet", h("small", { textContent: "Pick a tool in the bar on the map, or press P for polygon." })));
    for (const id of ids) {
      const f = map.features.get(id), s = f && shapeOf(f);
      if (!f || !s) continue;
      list.append(h("li", { class: drawing.selection.includes(id) ? "on" : "", onclick: (e: MouseEvent) => drawing.select(id, { additive: e.shiftKey || e.metaKey || e.ctrlKey }) },
        h("span", { class: "swatch", style: `background:${styleOf(f).stroke ?? "var(--tuimap-shape-stroke)"}` }),
        h("div", { class: "grow" }, h("span", { textContent: nameOf(f) }), h("small", { textContent: measure(s).label })),
        h("button", { class: "x", title: "Delete", "aria-label": `Delete ${nameOf(f)}`, onclick: (e: Event) => { e.stopPropagation(); drawing.delete(id); } }, icon("x"))));
    }
  }
  const refresh = () => { renderList(); renderInspector(); };
  for (const ev of ["geometry:create", "geometry:change", "geometry:delete", "select", "history"] as const) drawing.on(ev, refresh);
  drawing.on("invalid", (e) => toast(e.message, "bad"));
  drawing.on("warning", (e) => toast(`${e.messages[0]} Use \u201cFix crossings\u201d in the toolbar.`));

  const importFile = async () => {
    const r = await drawing.pickFile();
    if (r) toast(`Imported ${r.added.length} shape${r.added.length === 1 ? "" : "s"}${r.skipped.length ? `, skipped ${r.skipped.length} (${r.skipped[0]!.reason})` : ""}`, r.added.length ? "ok" : "bad");
  };
  const sample = () => {
    const r = drawing.importGeoJSON({ type: "FeatureCollection", features: [
      { type: "Feature", properties: {}, geometry: { type: "Polygon", coordinates: [[[77.15, 28.66], [77.25, 28.66], [77.27, 28.60], [77.21, 28.56], [77.15, 28.60], [77.15, 28.66]], [[77.19, 28.63], [77.22, 28.63], [77.22, 28.60], [77.19, 28.60], [77.19, 28.63]]] } },
      { type: "Feature", properties: {}, geometry: { type: "MultiPolygon", coordinates: [[[[77.28, 28.70], [77.33, 28.70], [77.33, 28.66], [77.28, 28.66], [77.28, 28.70]], [[77.295, 28.69], [77.315, 28.69], [77.315, 28.675], [77.295, 28.675], [77.295, 28.69]]], [[[77.29, 28.64], [77.34, 28.64], [77.315, 28.60], [77.29, 28.64]]]] } },
      { type: "Feature", properties: {}, geometry: { type: "Polygon", coordinates: [[[77.05, 28.62], [77.12, 28.55], [77.05, 28.55], [77.12, 28.62], [77.05, 28.62]]] } },
      { type: "Feature", properties: {}, geometry: { type: "MultiLineString", coordinates: [[[77.10, 28.51], [77.16, 28.53], [77.22, 28.52]], [[77.24, 28.52], [77.30, 28.54]]] } },
    ] });
    void r;
    toast("Added a polygon with a hole, a multi-polygon whose first part is a donut, a crossing polygon and a multi-line. Select one and try \u201cAdd hole\u201d, \u201cFix crossings\u201d or Shift+click two areas to merge.");
  };
  root.append(
    card(null, note("Use the toolbar on the map. Select a shape to reshape it: drag a handle, drag a small dot to add a point, drag the body to move it. Everything is undoable.")),
    card("Shapes", list, row(btn("Sample shapes", sample, { cls: "sm" }), btn("Clear all", () => { for (const id of drawing.list()) drawing.delete(id); }, { cls: "sm danger", icon: "trash" }))),
    inspector,
    card("Rules", sw("Allow polygons that cross themselves", Object.assign(h("input", { type: "checkbox", checked: true }), { onchange(this: HTMLInputElement) { drawing.setSelfIntersection(this.checked ? "allow" : "reject"); } })),
      note("Crossing polygons are kept with a warning \u201cFix crossings\u201d splits one into valid parts. Switch this off to refuse them.")),
    themingCard(),
    card("GeoJSON", row(btn("Export", () => drawing.download(), { icon: "download", cls: "primary" }), btn("Import", () => void importFile(), { icon: "upload" }),
      btn("Copy", async () => { await navigator.clipboard?.writeText(JSON.stringify(drawing.exportGeoJSON())).then(() => toast("Copied GeoJSON", "ok"), () => toast("Clipboard is blocked here", "bad")); }, { icon: "copy" }))),
  );
  /** Everything below is plain CSS custom properties set on the map element: the same names an app would put in its own stylesheet */
  function themingCard() {
    const set = (name: string, value: string) => mapEl.style.setProperty(name, value);
    const colorIn = h("input", { type: "color", value: "#4f46e5", "aria-label": "Shape color" });
    colorIn.oninput = () => { set("--tuimap-shape-stroke", colorIn.value); set("--tuimap-draw-accent", colorIn.value); };
    const range = (label: string, name: string, min: number, max: number, step: number, value: number, unit = "") => {
      const input = h("input", { type: "range", min: String(min), max: String(max), step: String(step), value: String(value), "aria-label": label });
      input.oninput = () => set(name, `${input.value}${unit}`);
      return h("label", { class: "row spread" }, h("span", { class: "note", textContent: label }), input);
    };
    const preview = h("input", { type: "checkbox", checked: true });
    preview.onchange = () => set("--tuimap-draw-draft-fill", preview.checked ? "color-mix(in srgb, var(--tuimap-draw-accent) 7%, transparent)" : "transparent");
    return card("Style with CSS variables",
      h("label", { class: "row spread" }, h("span", { class: "note", textContent: "Shape color" }), colorIn),
      range("Fill opacity", "--tuimap-shape-fill-opacity", 0, 0.8, 0.05, 0.2),
      range("Fill on hover", "--tuimap-shape-fill-opacity-hover", 0, 0.8, 0.05, 0.32),
      range("Line width", "--tuimap-shape-stroke-width", 1, 8, 0.5, 3, "px"),
      range("Handle size", "--tuimap-draw-handle-radius", 4, 12, 1, 6, "px"),
      sw("Fill preview while drawing", preview),
      h("p", { class: "note" }, "These are ", h("code", { textContent: "--tuimap-shape-*" }), " and ", h("code", { textContent: "--tuimap-draw-*" }), " on the map element. Set them in your own CSS, or give a feature a ", h("code", { textContent: "className" }), " to style it individually."),
    );
  }
  drawing.create({ kind: "circle", center: DELHI, radius: 2500 });
  drawing.select(null);
  refresh();

  addGeofenceFromShape = (name, f) => {
    const r = addGeofencesFromShape(service, name, f);
    if (r.reason) return toast(r.reason, "bad");
    toast(`"${name}" is now ${r.added.length > 1 ? `${r.added.length} geofences (one per part)` : "a geofence"}. See the Fleet tab.`, "ok");
    renderFences();
  };
}
// ================================================================ Fleet
let renderFences: () => void = () => {};
let fleetControl: { toggle(): void; running(): boolean };
{
  const root = T("fleet").el;
  const feed = h("div", { class: "feed" });
  const log = (cls: string, msg: string) => { feed.prepend(h("div", { class: cls, textContent: `${timeNow()}  ${msg}` })); while (feed.childElementCount > 40) feed.lastElementChild!.remove(); };
  let rejected = 0, received = 0, rate = 0;
  service.on("rejected", () => { rejected++; });
  service.on("position", () => { received++; });
  service.on("geofence:enter", (e) => { log("in", `${e.assetId} entered ${e.geofenceId}${e.initial ? " (was already inside)" : ""}`); renderFences(); });
  service.on("geofence:exit", (e) => { log("out", `${e.assetId} left ${e.geofenceId}`); renderFences(); });
  service.on("stale", (e) => log("warn", `${e.id} went offline`));
  service.on("online", (e) => log("in", `${e.id} is back online`));
  setInterval(() => { rate = received; received = 0; }, 1000);

  // ---- simulated vehicles and a pretend server: both are library classes (FleetSimulator, MockFleetServer)
  const sim = new FleetSimulator({ center: DELHI, count: 12, dropouts: true, lateMessages: true });
  const server = new MockFleetServer();
  const warmUp = () => service.ingestMany(sim.history(150));
  let source: "sim" | "ws" = "sim";
  let transport: WebSocketTransport | null = null;
  const statusDot = h("span", { class: "dot" }), statusText = h("span");
  const statusPill = h("span", { class: "status-pill" }, statusDot, statusText);
  const setStatus = (state: string, text: string) => { statusDot.className = `dot ${state}`; statusText.textContent = text; };
  const wsButtons = h("div", { class: "row", hidden: true },
    btn("Drop connection", () => server.drop(), { icon: "wifi", cls: "sm" }),
    btn("Simulate outage", () => { server.fail(3); toast("Server down for the next 3 reconnect attempts"); }, { cls: "sm" }),
    btn("Reconnect", () => { transport?.close(); transport?.connect(); }, { cls: "sm primary" }));
  const connect = () => {
    transport?.close();
    transport = new WebSocketTransport({ url: () => "wss://mock.tantuui.local/fleet?token=demo", WebSocket: server.WebSocket as never, backoff: { initial: 700, factor: 2, max: 5000, maxAttempts: 6, jitter: 0.2 } });
    transport.pipeTo(service);
    transport.on("state", ({ state, attempt, delayMs }: { state: TransportState; attempt: number; delayMs?: number }) => {
      setStatus(state, state === "retrying" ? `Reconnecting (attempt ${attempt}, in ${((delayMs ?? 0) / 1000).toFixed(1)} s)` : state === "failed" ? "Gave up. Use Reconnect." : state === "open" ? "Connected" : state === "connecting" ? "Connecting\u2026" : "Disconnected");
      log(state === "open" ? "in" : state === "failed" || state === "retrying" ? "warn" : "out", `socket ${state}${state === "retrying" ? ` #${attempt}` : ""}`);
    });
    transport.connect();
  };
  const useSource = (s: "sim" | "ws") => {
    source = s; wsButtons.hidden = s !== "ws";
    if (s === "ws") connect(); else { transport?.close(); transport = null; setStatus("open", "Direct from the simulator"); }
  };

  const run = () => {
    stop();
    sim.start((batch) => { if (source === "ws") server.send(batch); else service.ingestMany(batch); renderStats(); });
    startBtn.replaceChildren(icon("pause"), h("span", { textContent: "Pause" }));
  };
  const stop = () => { sim.stop(); startBtn.replaceChildren(icon("play"), h("span", { textContent: "Start" })); };
  const startBtn = btn("Start", () => (sim.running ? stop() : run()), { cls: "primary", icon: "play" });
  fleetControl = { toggle: () => (sim.running ? stop() : run()), running: () => sim.running };

  const st = { assets: h("b"), offline: h("b"), rejected: h("b"), rate: h("b") };
  const vehicles = h("ul", { class: "list" });
  const renderStats = () => {
    const all = service.list();
    st.assets.textContent = String(all.length); st.offline.textContent = String(all.filter((a) => a.status === "offline").length);
    st.rejected.textContent = String(rejected); st.rate.textContent = String(rate);
    T("fleet").badge!.hidden = false; T("fleet").badge!.textContent = String(all.length);
    vehicles.replaceChildren(...all.slice(0, 40).map((a) => h("li", { class: trackLayer.selectedId === a.id ? "on" : "", onclick: () => { trackLayer.select(a.id); flyTo([a.latest.latitude, a.latest.longitude], 14); } },
      h("span", { class: `dot ${a.status}` }), h("div", { class: "grow" }, h("span", { textContent: a.id }), h("small", { textContent: `${a.status}${a.latest.speed !== undefined ? ` \u00b7 ${(a.latest.speed * 3.6).toFixed(0)} km/h` : ""}` })))));
  };
  trackLayer.on("select", renderStats);

  const countSel = h("select", { class: "tuimap-select", "aria-label": "Vehicle count" }, ...[6, 12, 40, 150].map((n) => h("option", { value: String(n), textContent: `${n} vehicles` })));
  countSel.value = "12";
  countSel.onchange = () => { stop(); for (const a of service.list()) service.remove(a.id); rejected = 0; sim.spawn(Number(countSel.value)); warmUp(); renderStats(); trackLayer.fitAll(); run(); };

  // ---- geofences
  const fences = h("ul", { class: "list" });
  renderFences = () => {
    const gs = service.listGeofences();
    fences.replaceChildren();
    if (!gs.length) fences.append(h("li", { class: "empty" }, icon("shield"), "No geofences", h("small", { textContent: "Add one here, or select a drawn shape and press \u201cUse as geofence\u201d." })));
    for (const g of gs) fences.append(h("li", {}, icon("shield"), h("div", { class: "grow" }, h("span", { textContent: g.id }), h("small", { textContent: `${service.assetsInside(g.id).length} inside \u00b7 ${g.shape.type}` })),
      h("button", { class: "x", "aria-label": `Remove ${g.id}`, onclick: () => { service.removeGeofence(g.id); renderFences(); } }, icon("x"))));
  };
  const addDepot = btn("Geofence at map center", () => {
    const id = `Depot ${service.listGeofences().length + 1}`;
    service.addGeofence({ id, shape: { type: "circle", center: map.view.getCenter(), radius: 1500 }, hysteresis: 40, confirm: 2 });
    renderFences(); toast("Geofence added. Enter and exit events show up in the feed.", "ok");
  }, { icon: "shield", cls: "sm" });

  // ---- replay
  const replayService = new TrackingService({ staleAfterMs: 0, historyLimit: 0 });
  const replayLayer = new TrackingLayer(map, replayService, { trailLength: 0, labelFor: () => "Replay" });
  void replayLayer;
  const vehicleSel = h("select", { class: "tuimap-select", "aria-label": "Vehicle to replay" });
  const scrub = h("input", { type: "range", min: "0", max: "1000", value: "0", "aria-label": "Replay position" });
  const speedSel = h("select", { class: "tuimap-select", "aria-label": "Replay speed" }, ...[1, 4, 16, 60].map((s) => h("option", { value: String(s), textContent: `${s}\u00d7` })));
  speedSel.value = "16";
  let pb: TrackPlayback | null = null;
  const playBtn = btn("Play", () => {
    if (!pb) {
      const track = service.history(vehicleSel.value);
      if (track.length < 2) return toast("Not enough history yet", "bad");
      pb = new TrackPlayback(track, { speed: Number(speedSel.value) });
      pb.pipeTo(replayService, { id: "replay" });
      pb.on("frame", (f) => { scrub.value = String(Math.round(f.progress * 1000)); });
      pb.on("state", (s) => playBtn.replaceChildren(icon(s.playing ? "pause" : "play"), h("span", { textContent: s.playing ? "Pause" : "Play" })));
      pb.on("end", () => playBtn.replaceChildren(icon("play"), h("span", { textContent: "Play" })));
    }
    if (pb.playing) pb.pause(); else pb.play();
  }, { icon: "play", cls: "primary" });
  scrub.oninput = () => pb?.seek(Number(scrub.value) / 1000);
  speedSel.onchange = () => pb?.setSpeed(Number(speedSel.value));
  vehicleSel.onchange = () => { pb?.dispose(); pb = null; replayService.remove("replay"); };
  const fillVehicles = () => vehicleSel.replaceChildren(...service.list().map((a) => h("option", { value: a.id, textContent: a.id })));

  root.append(
    card("Live feed",
      row(seg([["sim", "Simulator"], ["ws", "WebSocket (mock)"]], "sim", (v) => useSource(v as "sim" | "ws")), statusPill),
      wsButtons, row(startBtn, countSel, btn("Show all", () => trackLayer.fitAll(), { cls: "sm", icon: "locate" })),
      note("Vehicles report each second. One drops its signal every 20 s and goes offline; a late message is sent every 12 s and rejected. In WebSocket mode, cut the connection to watch it retry with backoff while vehicles go offline, then recover."),
    ),
    h("div", { class: "stats" }, stat("tracked", st.assets), stat("offline", st.offline), stat("rejected", st.rejected)),
    card("Vehicles", vehicles),
    card("Geofences", fences, row(addDepot)),
    card("Events", feed),
    card("Replay a vehicle's last 2.5 minutes", row(vehicleSel, speedSel), row(playBtn, scrub)),
  );
  tabHooks["fleet"] = () => { trackLayer.fitAll(); };
  warmUp(); fillVehicles(); renderStats(); renderFences(); setStatus("open", "Direct from the simulator");
  service.on("position", () => { if (vehicleSel.options.length !== service.list().length) fillVehicles(); });
  run();
  setInterval(renderStats, 2000);
}

// ================================================================ Big data
let getPointLayer: () => PointLayer | null = () => null;
{
  const root = T("data").el;
  let layer: PointLayer | null = null;
  getPointLayer = () => layer;
  const CITIES: LatLng[] = [[28.61, 77.21], [19.08, 72.88], [12.97, 77.59], [13.08, 80.27], [22.57, 88.36], [17.39, 78.49], [18.52, 73.86], [23.02, 72.57], [26.91, 75.79], [26.85, 80.95]];
  const COLORS = ["#4f46e5", "#16a34a", "#f59e0b", "#dc2626", "#a855f7", "#0891b2"];
  const make = (n: number): PointDatum[] => {
    // a cloud around each city (the library's gaussianPoints), shuffled together
    const per = Math.ceil(n / CITIES.length), out: PointDatum[] = [];
    CITIES.forEach((c, k) => gaussianPoints(c, per, 0.35).forEach((position, j) => { const i = j * CITIES.length + k; if (i < n) out.push({ id: `a${i}`, position, color: COLORS[(i * 7 + (i >> 3)) % COLORS.length], size: 7, properties: { name: `Asset #${i + 1}` } }); }));
    return out;
  };
  const q = new URLSearchParams(location.search);
  const countSel = h("select", { class: "tuimap-select", "aria-label": "Point count" }, ...[1000, 10000, 50000, 100000, 250000].map((n) => h("option", { value: String(n), textContent: `${n.toLocaleString()} points` })));
  countSel.value = "10000";
  if (q.get("n")) { countSel.append(h("option", { value: q.get("n")!, textContent: `${Number(q.get("n")).toLocaleString()} points` })); countSel.value = q.get("n")!; }
  let renderer = q.get("renderer") ?? "auto";
  const rendSeg = seg([["auto", "Auto"], ["canvas", "Canvas"], ["webgl", "WebGL"]], renderer, (v) => { renderer = v; build(); });
  const cluster = h("input", { type: "checkbox", checked: q.get("cluster") !== "0" });
  const out = { renderer: h("b"), total: h("b"), drawn: h("b"), ms: h("b") };
  const tip = h("div", { class: "pt-tip", hidden: true });
  map.surface!.addOverlay(tip, 20);

  function build() {
    layer?.destroy();
    const n = Number(countSel.value), t0 = performance.now();
    layer = createPointLayer(map, { renderer: renderer as "auto", cluster: cluster.checked ? { radius: 60, maxZoom: 15 } : false, size: 7 });
    layer.setData(make(n));
    layer.on("hover", (e) => {
      if (!e) { tip.hidden = true; return; }
      const p = map.surface!.latLngToPoint(e.position);
      tip.textContent = String(e.properties["name"]); tip.style.transform = `translate(${p.x + 10}px,${p.y - 28}px)`; tip.hidden = false;
    });
    layer.on("click", (e) => toast(`${e.properties["name"]} \u00b7 ${e.position[0].toFixed(4)}, ${e.position[1].toFixed(4)}`));
    map.view.setView([22, 79], 5, { animate: true });
    toast(`Built ${n.toLocaleString()} points in ${Math.round(performance.now() - t0)} ms`, "ok");
    T("data").badge!.hidden = false; T("data").badge!.textContent = n >= 1000 ? `${Math.round(n / 1000)}k` : String(n);
  }
  countSel.onchange = build; cluster.onchange = build;
  setInterval(() => { if (!layer) return; const s = layer.stats(); out.renderer.textContent = s.renderer; out.total.textContent = s.total.toLocaleString(); out.drawn.textContent = s.drawn.toLocaleString(); out.ms.textContent = `${s.lastFrameMs.toFixed(1)} ms`; }, 400);

  root.append(
    card(null, note("Draw hundreds of thousands of points on a canvas or the GPU. Zoom in to split clusters, click a cluster to zoom into it, hover a point for its name.")),
    card("Dataset", row(countSel), row(rendSeg, sw("Cluster", cluster)), btn("Rebuild", build, { cls: "sm" })),
    h("div", { class: "stats" }, stat("renderer", out.renderer), stat("points", out.total), stat("drawn", out.drawn)),
    h("div", { class: "stats two" }, stat("last frame", out.ms)),
    h("div", { class: "legend" }, ...[["#3b82f6", "<10"], ["#8b5cf6", "<100"], ["#f59e0b", "<1k"], ["#ef4444", "1k+"]].map(([c, t]) => h("span", {}, h("i", { style: `background:${c}` }), t))),
  );
  tabHooks["data"] = () => { if (!layer) build(); };
  if (q.get("renderer") || q.get("n")) setTimeout(() => { if (!layer) build(); }, 0);
}

// ================================================================ Tools
const tools = mountTools({ map, root: P("tools"), mapEl });

// ================================================================ India
const india = mountIndia({ map, root: P("india"), mapEl });
// ================================================================ Checks
const results = new Map<string, Result>();
async function runChecks(only?: string) {
  const list = only ? CHECKS.filter((c) => c.id === only) : CHECKS;
  runBtn.disabled = true;
  for (const c of list) { rowState.set(c.id, "run"); renderChecks(); results.set(c.id, await runCheck(c)); rowState.delete(c.id); renderChecks(); }
  runBtn.disabled = false;
  const all = [...results.values()], failed = all.filter((r) => r.status === "fail").length;
  const summary = { pass: all.filter((r) => r.status === "pass").length, fail: failed, skip: all.filter((r) => r.status === "skip").length, total: CHECKS.length, failed: [...results].filter(([, r]) => r.status === "fail").map(([id, r]) => `${id}: ${r.detail}`) };
  document.body.dataset.checks = JSON.stringify(summary);
  if (!only) toast(failed ? `${failed} check${failed === 1 ? "" : "s"} failed` : `All ${summary.pass} checks passed${summary.skip ? ` (${summary.skip} skipped)` : ""}`, failed ? "bad" : "ok");
}
const rowState = new Map<string, string>();
const runBtn = btn("Run all checks", () => void runChecks(), { cls: "primary", icon: "play" });
const checkBody = h("div", { class: "card" });
const ring = h("div", { class: "ring" });
const checkText = h("div", {});
function renderChecks() {
  const vals = [...results.values()], pass = vals.filter((r) => r.status === "pass").length, fail = vals.filter((r) => r.status === "fail").length, skipN = vals.filter((r) => r.status === "skip").length;
  const done = vals.length;
  ring.style.setProperty("--p", String(done ? Math.round((pass / Math.max(1, done - skipN)) * 100) : 0));
  ring.dataset.label = done ? `${pass}/${done - skipN}` : "\u2013";
  checkText.replaceChildren(h("b", { textContent: done ? (fail ? `${fail} failing` : "Everything works") : "Not run yet" }), h("div", { class: "note", textContent: done ? `${pass} passed \u00b7 ${fail} failed \u00b7 ${skipN} skipped of ${CHECKS.length}` : `${CHECKS.length} checks run in this browser, using real clicks, drags, wheel and keys.` }));
  const b = T("checks").badge!; b.hidden = !done; b.textContent = fail ? String(fail) : "\u2713"; b.className = `badge ${fail ? "bad" : "ok"}`;
  const groups = [...new Set(CHECKS.map((c) => c.group))];
  checkBody.replaceChildren(...groups.map((g) => {
    const items = CHECKS.filter((c) => c.group === g), ok = items.filter((c) => results.get(c.id)?.status === "pass").length;
    return h("div", { class: "group" }, h("h4", {}, h("span", { textContent: g }), h("span", { textContent: `${ok}/${items.length}` })),
      h("ul", { class: "checks" }, ...items.map((c) => {
        const r = results.get(c.id), state = rowState.get(c.id) ?? r?.status ?? "";
        return h("li", { class: r?.status ?? "", title: "Run this check", onclick: () => void runChecks(c.id) },
          h("span", { class: `dot ${state}` }), h("span", { textContent: c.name }), h("span", { class: "ms", textContent: r ? `${Math.round(r.ms)} ms` : "" }),
          r?.detail ? h("small", { textContent: r.detail }) : null);
      })));
  }));
}
T("checks").el.append(
  card(null, h("div", { class: "check-summary" }, ring, checkText), row(runBtn,
    btn("Copy report", async () => { const rep = CHECKS.map((c) => { const r = results.get(c.id); return `${r ? r.status.toUpperCase().padEnd(4) : "----"}  ${c.group} / ${c.name}${r?.detail ? `  (${r.detail})` : ""}`; }).join("\n"); await navigator.clipboard?.writeText(rep).then(() => toast("Report copied", "ok"), () => toast("Clipboard is blocked here", "bad")); }, { icon: "copy", cls: "sm" }))),
  checkBody,
  note("Skipped means this browser cannot run that check (for example no WebGL). Click a row to run it again."),
);
renderChecks();

// ================================================================ command palette + shortcuts
const overlay = $("#overlay");
const closeOverlay = () => { overlay.hidden = true; overlay.replaceChildren(); (document.activeElement as HTMLElement | null)?.blur?.(); };
overlay.addEventListener("pointerdown", (e) => { if (e.target === overlay) closeOverlay(); });
interface Cmd { group: string; label: string; hint?: string; ic: string; run(): void }
function openPalette() {
  const cities: [string, LatLng][] = [["Delhi", [28.6139, 77.209]], ["Mumbai", [19.076, 72.8777]], ["Bengaluru", [12.9716, 77.5946]], ["Chennai", [13.0827, 80.2707]], ["Kolkata", [22.5726, 88.3639]], ["Hyderabad", [17.385, 78.4867]], ["Pune", [18.5204, 73.8567]], ["Ahmedabad", [23.0225, 72.5714]], ["Jaipur", [26.9124, 75.7873]], ["Lucknow", [26.8467, 80.9462]]];
  const cmds: Cmd[] = [
    ...(["draw", "fleet", "data", "checks"] as const).map((id): Cmd => ({ group: "Go to", label: T(id).label, ic: T(id).icon, run: () => showTab(id) })),
    { group: "Go to", label: "Map tools", ic: "compass", run: () => showTab("tools") }, { group: "Go to", label: "India chart", ic: "map", run: () => { showTab("india"); india.setEnabled(true); } },
    { group: "Actions", label: fleetControl.running() ? "Pause the simulation" : "Start the simulation", ic: "play", run: () => fleetControl.toggle() },
    { group: "Actions", label: "Show all vehicles", ic: "locate", run: () => trackLayer.fitAll() },
    { group: "Actions", label: "Run all checks", ic: "checks", run: () => { showTab("checks"); void runChecks(); } },
    { group: "Actions", label: "Toggle dark mode", ic: "moon", run: () => themeBtn.click() },
    { group: "Actions", label: "Keyboard shortcuts", ic: "help", hint: "?", run: () => openShortcuts() },
    ...(["point", "line", "polygon", "rectangle", "circle"] as const).map((k): Cmd => ({ group: "Draw", label: `Draw a ${k}`, hint: { point: "M", line: "L", polygon: "P", rectangle: "R", circle: "C" }[k], ic: "draw", run: () => { showTab("draw"); drawing.setMode(k); } })),
    ...cities.map(([n, ll]): Cmd => ({ group: "Places", label: n, ic: "city", run: () => flyTo(ll, 11) })),
    ...drawing.list().map((id): Cmd => ({ group: "Shapes", label: `${map.features.get(id)?.properties["kind"] ?? "shape"} (${id})`, ic: "layers", run: () => { drawing.select(id); drawing.fit(id, { padding: 110 }); } })),
    ...service.list().slice(0, 30).map((a): Cmd => ({ group: "Vehicles", label: a.id, hint: a.status, ic: "truck", run: () => { trackLayer.select(a.id); flyTo([a.latest.latitude, a.latest.longitude], 15); } })),
  ];
  const input = h("input", { type: "search", placeholder: "Search places, shapes, vehicles or commands\u2026", "aria-label": "Search", autocomplete: "off" });
  const ul = h("ul", { role: "listbox" });
  let shown: Cmd[] = [], sel = 0;
  const render = () => {
    const q = input.value.trim().toLowerCase();
    shown = cmds.filter((c) => !q || c.label.toLowerCase().includes(q) || c.group.toLowerCase().includes(q)).sort((a, b) => (+b.label.toLowerCase().startsWith(q)) - (+a.label.toLowerCase().startsWith(q))).slice(0, 40);
    sel = Math.min(sel, Math.max(0, shown.length - 1));
    ul.replaceChildren();
    let last = "";
    shown.forEach((c, i) => {
      if (c.group !== last) { last = c.group; ul.append(h("li", { class: "group-label", role: "presentation", textContent: c.group })); }
      ul.append(h("li", { role: "option", "aria-selected": String(i === sel), onclick: () => run(c), onmousemove: () => { if (sel !== i) { sel = i; render(); } } }, icon(c.ic), h("span", { textContent: c.label }), c.hint ? h("small", { textContent: c.hint }) : null));
    });
    if (!shown.length) ul.append(h("li", { class: "group-label", textContent: "No matches" }));
    ul.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: "nearest" });
  };
  const run = (c: Cmd) => { closeOverlay(); c.run(); };
  input.oninput = () => { sel = 0; render(); };
  input.onkeydown = (e) => {
    if (e.key === "ArrowDown") { e.preventDefault(); sel = Math.min(shown.length - 1, sel + 1); render(); }
    else if (e.key === "ArrowUp") { e.preventDefault(); sel = Math.max(0, sel - 1); render(); }
    else if (e.key === "Enter" && shown[sel]) run(shown[sel]!);
  };
  overlay.replaceChildren(h("div", { class: "sheet", role: "dialog", "aria-label": "Command palette" }, input, ul));
  overlay.hidden = false; render(); input.focus();
}
function openShortcuts() {
  const rows: [string, string][] = [["Command palette", "\u2318K / Ctrl K"], ["This sheet", "?"], ["Select tool", "V"], ["Marker", "M"], ["Line", "L"], ["Polygon", "P"], ["Rectangle", "R"], ["Circle", "C"], ["Finish a shape", "Enter or double-click"], ["Remove last point", "Backspace"], ["Cancel", "Esc"], ["Undo / Redo", "Ctrl Z / Ctrl Shift Z"], ["Skip snapping", "hold Alt"], ["Delete shape", "Delete"], ["Zoom", "wheel, pinch, + / \u2212"], ["Pan", "drag or arrow keys"], ["Follow a vehicle", "double-click it"]];
  overlay.replaceChildren(h("div", { class: "sheet", role: "dialog", "aria-label": "Keyboard shortcuts" }, h("h2", { textContent: "Keyboard shortcuts" }),
    h("div", { class: "body" }, ...rows.map(([a, k]) => h("div", { class: "kv" }, h("span", { textContent: a }), h("kbd", { textContent: k }))))));
  overlay.hidden = false;
}
$("#search").onclick = openPalette; $("#help").onclick = openShortcuts;
document.addEventListener("keydown", (e) => {
  const typing = (e.target as Element | null)?.closest?.("input,textarea,select");
  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") { e.preventDefault(); if (overlay.hidden) openPalette(); else closeOverlay(); }
  else if (e.key === "Escape" && !overlay.hidden) closeOverlay();
  else if (e.key === "?" && !typing) openShortcuts();
});

// ================================================================ deep links
const initial = location.hash.slice(1);
if (initial === "tools") showTab("tools");
else if (initial === "india") { showTab("india"); india.setEnabled(true); }
else if (initial && T(initial)) showTab(initial);
if (new URLSearchParams(location.search).get("run") === "1") { showTab("checks"); setTimeout(() => void runChecks(), 2500); } // let the page settle first: startup tile decoding would skew timing checks

// Hook for automated runs (scripts/run-checks.mjs and debugging)
(window as unknown as { __studio: unknown }).__studio = { runChecks, map, drawing, trackLayer, service, tools, india, pointLayer: () => getPointLayer() };
