import type { MapController, TileProviderConfig } from "../types.js";
import { Emitter } from "../emitter.js";
import { CONTROL_ORDER, addControl, controlIcon, iconButton, isControlVisible, setControlVisible, type ControlPosition } from "./stack.js";

export interface BasemapOption {
  /** A name for this choice. */
  id: string;
  /** Text shown in the list. */
  label: string;
  /** A preset name ("osm", "topo", "satellite") or your own tile config */
  tiles: string | TileProviderConfig;
  /** "dark" re-colors the tiles for night use and switches the map's dark theme; default "light" */
  theme?: "light" | "dark";
  /** Optional small preview image (http(s) or data:image URL) */
  thumbnail?: string;
}

export interface BasemapControlOptions {
  /** The base maps to choose from. */
  options: readonly BasemapOption[];
  /** Id of the one to show first (default: the first) */
  initial?: string;
  /** Corner of the map (default "top-right"). */
  position?: ControlPosition;
}

/** A layer switcher like Google Maps' "Layers" button: a button that opens a small list of base maps. */
export function createBasemapControl(map: MapController, o: BasemapControlOptions) {
  if (!o.options.length) throw new Error("a basemap control needs at least one option");
  const emitter = new Emitter<{ change: { id: string } }>();
  const container = map.surface!.container;
  const root = document.createElement("div");
  root.className = "tuimap-basemap";
  const panel = document.createElement("div");
  panel.className = "tuimap-basemap-panel"; panel.hidden = true; panel.setAttribute("role", "listbox"); panel.setAttribute("aria-label", "Base map");
  const toggle = iconButton("Choose base map", "layers", () => { panel.hidden = !panel.hidden; toggle.setAttribute("aria-expanded", String(!panel.hidden)); });
  toggle.setAttribute("aria-haspopup", "listbox"); toggle.setAttribute("aria-expanded", "false");
  root.append(toggle, panel);
  let current: string | null = null, layerId: string | null = null;

  const buttons = new Map<string, HTMLButtonElement>();
  for (const opt of o.options) {
    const b = document.createElement("button");
    b.type = "button"; b.className = "tuimap-basemap-item"; b.setAttribute("role", "option");
    if (opt.thumbnail && /^(https?:\/\/|data:image\/)/i.test(opt.thumbnail)) { const img = document.createElement("img"); img.src = opt.thumbnail; img.alt = ""; b.append(img); }
    b.append(Object.assign(document.createElement("span"), { textContent: opt.label }));
    b.addEventListener("click", () => { select(opt.id); panel.hidden = true; toggle.setAttribute("aria-expanded", "false"); });
    buttons.set(opt.id, b); panel.append(b);
  }

  function select(id: string) {
    const opt = o.options.find((x) => x.id === id);
    if (!opt || id === current || map.destroyed) return;
    if (layerId && map.layers.list().includes(layerId)) map.layers.remove(layerId);
    layerId = map.layers.addTiles(opt.tiles);
    container.dataset["theme"] = opt.theme ?? "light";
    current = id;
    for (const [k, b] of buttons) { b.setAttribute("aria-selected", String(k === id)); b.classList.toggle("tuimap-basemap-item--on", k === id); }
    emitter.emit("change", { id });
  }
  const closeOutside = (e: PointerEvent) => { if (!panel.hidden && !root.contains(e.target as Node)) { panel.hidden = true; toggle.setAttribute("aria-expanded", "false"); } };
  document.addEventListener("pointerdown", closeOutside);
  // The initial choice replaces whatever base layer was created with the map
  for (const id of map.layers.list()) map.layers.remove(id);
  select(o.initial ?? o.options[0].id);
  const remove = addControl(map, root, o.position ?? "top-right", { order: CONTROL_ORDER.basemap });
  const off = map.events.on("map:destroy", () => destroy());
  function destroy() { off(); document.removeEventListener("pointerdown", closeOutside); remove(); emitter.clear(); }
  void controlIcon;
  return { element: root, select, setVisible: (v: boolean, opt?: { keepSpace?: boolean }) => { setControlVisible(root, v, opt); if (!v) panel.hidden = true; }, get visible() { return isControlVisible(root); }, get current() { return current; }, on: emitter.on.bind(emitter), destroy };
}
