import type { MapController } from "../types.js";

export type ControlPosition = "top-left" | "top-center" | "top-right" | "bottom-left" | "bottom-center" | "bottom-right";

const SVG_NS = "http://www.w3.org/2000/svg";
const ICONS: Record<string, string[]> = {
  fullscreen: ["M8 3H5a2 2 0 0 0-2 2v3", "M21 8V5a2 2 0 0 0-2-2h-3", "M3 16v3a2 2 0 0 0 2 2h3", "M16 21h3a2 2 0 0 0 2-2v-3"],
  exitFullscreen: ["M8 3v3a2 2 0 0 1-2 2H3", "M21 8h-3a2 2 0 0 1-2-2V3", "M3 16h3a2 2 0 0 1 2 2v3", "M16 21v-3a2 2 0 0 1 2-2h3"],
  locate: ["M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20z", "M22 12h-4M6 12H2M12 6V2M12 22v-4", "M12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6z"],
  layers: ["M12 2 2 7l10 5 10-5z", "M2 17l10 5 10-5", "M2 12l10 5 10-5"],
  search: ["M11 19a8 8 0 1 0 0-16 8 8 0 0 0 0 16z", "m21 21-4.3-4.3"],
  close: ["M18 6 6 18M6 6l12 12"],
};
export function controlIcon(name: keyof typeof ICONS  ): SVGSVGElement {
  const s = document.createElementNS(SVG_NS, "svg");
  s.setAttribute("viewBox", "0 0 24 24"); s.setAttribute("width", "18"); s.setAttribute("height", "18"); s.setAttribute("aria-hidden", "true");
  s.setAttribute("fill", "none"); s.setAttribute("stroke", "currentColor"); s.setAttribute("stroke-width", "1.9"); s.setAttribute("stroke-linecap", "round"); s.setAttribute("stroke-linejoin", "round");
  for (const d of ICONS[name] ?? []) { const p = document.createElementNS(SVG_NS, "path"); p.setAttribute("d", d); s.append(p); }
  return s;
}

interface Stack { root: HTMLElement; count: number; remove: () => void }
const stacks = new WeakMap<object, Map<ControlPosition, Stack>>();

/** Put a control element in one of the six map positions. Controls in the same position stack neatly. Returns a function that removes it. */
export function addControl(map: MapController, element: HTMLElement, position: ControlPosition = "top-right", options: { order?: number } = {}): () => void {
  const surface = map.surface;
  if (!surface) throw new Error("controls need an engine with a surface (the default TuiMapEngine has one)");
  let byPos = stacks.get(surface.container);
  if (!byPos) { byPos = new Map(); stacks.set(surface.container, byPos); }
  let stack = byPos.get(position);
  if (!stack) {
    const root = document.createElement("div");
    root.className = `tuimap-ctrl-stack tuimap-ctrl-stack--${position}`;
    stack = { root, count: 0, remove: surface.addOverlay(root, 21) };
    byPos.set(position, stack);
  }
  stack.root.append(element);
  element.classList.add("tuimap-ctrl");
  // A fixed slot: controls sort by `order` (then by when they were added), so showing or hiding one never moves another
  if (options.order !== undefined) element.style.order = String(options.order);
  for (const t of ["pointerdown", "dblclick", "wheel", "contextmenu"]) element.addEventListener(t, (e) => e.stopPropagation());
  stack.count++;
  const s = stack;
  return () => {
    element.remove();
    if (--s.count <= 0) { s.remove(); byPos.delete(position); }
  };
}

export function iconButton(label: string, icon: string, onClick: () => void): HTMLButtonElement {
  const b = document.createElement("button");
  b.type = "button"; b.className = "tuimap-ctrl-button";
  b.setAttribute("aria-label", label); b.title = label;
  b.append(controlIcon(icon));
  b.addEventListener("click", (e) => { e.stopPropagation(); onClick(); });
  return b;
}

/** Slots of the built-in controls in a corner, top first. Your own controls can use any number. */
export const CONTROL_ORDER = { search: 0, directions: 5, fullscreen: 10, locate: 20, basemap: 30, panel: 40 } as const;
/**
 * Show or hide a control without moving the others. By default its slot stays (an empty space); pass `keepSpace: false`
 * to let the controls after it move up. Hidden controls cannot be clicked or focused.
 */
export function setControlVisible(element: HTMLElement, visible: boolean, options: { keepSpace?: boolean } = {}): void {
  if (visible) { element.removeAttribute("data-hidden"); element.removeAttribute("inert"); return; }
  element.setAttribute("data-hidden", options.keepSpace === false ? "gone" : "space");
  element.setAttribute("inert", "");
}
export const isControlVisible = (element: HTMLElement) => !element.hasAttribute("data-hidden");
