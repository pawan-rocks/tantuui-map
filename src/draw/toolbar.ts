import type { MapController, Unsubscribe } from "../types.js";
import type { DrawMode, Drawing } from "./drawing.js";
import { shapeOf } from "./model.js";

const SVG_NS = "http://www.w3.org/2000/svg";
const ICONS: Record<string, string[]> = {
  select: ["M5 3l13 7-5.5 1.8L10 18z"],
  point: ["M12 21s-6.5-5.6-6.5-11a6.5 6.5 0 0 1 13 0c0 5.4-6.5 11-6.5 11z", "M12 7.5a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5z"],
  line: ["M4 19 9 8l6 7 5-10", "M4 19h.01M9 8h.01M15 15h.01M20 5h.01"],
  polygon: ["M5 18 4 8l8-4 8 6-3 9z"],
  rectangle: ["M4 6h16v12H4z"],
  circle: ["M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16z"],
  undo: ["M9 14 4 9l5-5", "M4 9h10a6 6 0 0 1 0 12h-3"],
  redo: ["M15 14l5-5-5-5", "M20 9H10a6 6 0 0 0 0 12h3"],
  trash: ["M4 7h16", "M9 7V4h6v3", "M6 7l1 13h10l1-13", "M10 11v6M14 11v6"],
  hole: ["M4 4h16v16H4z", "M9 9h6v6H9z"],
  part: ["M4 4h9v9H4z", "M15 15h5v5h-5z", "M17.5 7v5M15 9.5h5"],
  union: ["M4 4h10v10H4z", "M10 10h10v10H10z"],
  intersect: ["M4 4h10v10H4z", "M10 10h10v10H10z", "M10 10h4v4h-4z"],
  subtract: ["M4 4h10v10H4z", "M10 10h10v10H10z"],
  xor: ["M4 4h10v10H4z", "M10 10h10v10H10z", "M10 10l4 4M14 10l-4 4"],
  fix: ["M5 19 19 5", "M15 4l1 2 2 1-2 1-1 2-1-2-2-1 2-1z", "M5 11l.7 1.3L7 13l-1.3.7L5 15l-.7-1.3L3 13l1.3-.7z"],
  close: ["M18 6 6 18M6 6l12 12"],
};

const TOOLS: { mode: DrawMode; label: string; key: string }[] = [
  { mode: "select", label: "Select and edit", key: "V" },
  { mode: "point", label: "Add a marker", key: "M" },
  { mode: "line", label: "Draw a line", key: "L" },
  { mode: "polygon", label: "Draw a polygon", key: "P" },
  { mode: "rectangle", label: "Draw a rectangle", key: "R" },
  { mode: "circle", label: "Draw a circle", key: "C" },
];

const HINTS: Record<DrawMode, [idle: string, drawing: string]> = {
  select: ["Click a shape to edit it. Drag a handle to reshape, drag a small dot to add a point, double-click a handle to remove it. Shift+click selects more than one.", ""],
  point: ["Click the map to place a marker.", ""],
  line: ["Click to start a line.", "Click to add points. Double-click or press Enter to finish. Backspace removes the last point."],
  polygon: ["Click to start a polygon.", "Click to add corners. Click the first point, double-click or press Enter to close it."],
  rectangle: ["Click one corner of the rectangle.", "Click the opposite corner."],
  circle: ["Click the center of the circle.", "Click to set the radius."],
};

function icon(name: string, custom?: DrawToolbarOptions["icons"]): Element {
  const own = custom?.[name];
  if (typeof own === "function") return own();
  const paths = Array.isArray(own) ? own : ICONS[name];
  const svg = document.createElementNS(SVG_NS, "svg");
  svg.setAttribute("viewBox", "0 0 24 24"); svg.setAttribute("width", "20"); svg.setAttribute("height", "20"); svg.setAttribute("aria-hidden", "true");
  svg.setAttribute("fill", "none"); svg.setAttribute("stroke", "currentColor"); svg.setAttribute("stroke-width", "1.8"); svg.setAttribute("stroke-linecap", "round"); svg.setAttribute("stroke-linejoin", "round");
  for (const d of paths ?? []) { const p = document.createElementNS(SVG_NS, "path"); p.setAttribute("d", d); svg.append(p); }
  return svg;
}

/** Where the bar sits. "left" and "right" stand the bar up and center it on that edge. */
export type DrawToolbarPosition = "top-center" | "top-left" | "top-right" | "bottom-center" | "bottom-left" | "bottom-right" | "left" | "right";
/** One button, as it is handed to `renderButton` */
export interface DrawToolbarButton {
  /** "select", "point", "line", "polygon", "rectangle", "circle", "undo", "redo", "delete", or an action: "hole", "part", "fix", "merge", "intersect", "subtract", "exclude", "cancel" */
  id: string;
  /** The name of the button, used for its tooltip and screen readers */
  label: string;
  /** The keyboard shortcut, when it has one */
  shortcut?: string;
  /** Visible text, for the action buttons ("Add hole") */
  text?: string;
  /** The icon that is on the default button */
  icon: Element;
  /** The default button. Change it, or return your own element to use instead. */
  element: HTMLButtonElement;
}
export interface DrawToolbarOptions {
  /** Where the bar sits on the map (default "top-center") */
  position?: DrawToolbarPosition;
  /**
   * The one-line instruction for the current tool. "hover" (default): shown while the pointer or keyboard focus is on the bar, and for a few seconds when something needs your attention
   * (an invalid shape, a warning). "always": always visible. false (or `hints: false`): never.
   */
  hints?: boolean | "hover" | "always";
  /** Show the second row with hole, part, merge and fix actions when they apply (default true) */
  actions?: boolean;
  /** Extra CSS class(es) on the toolbar, to style it from your own stylesheet. */
  className?: string;
  /** Put the toolbar inside your own element (a side panel, a header) instead of on the map. `position` then only decides whether it is horizontal or vertical. */
  mount?: HTMLElement;
  /** Your own icons: SVG path data for a 24x24 box (`["M4 6h16"]`), or a function that returns an element. Keys are button ids. */
  icons?: Partial<Record<string, string[] | (() => Element)>>;
  /** Your own names for the buttons (translations). Keys are button ids. They become the tooltip and the accessible name. */
  labels?: Partial<Record<string, string>>;
  /**
   * Use your own button. It is called once per button, with the default one. Return an element (a button from your design system, built with your
   * framework) and the toolbar will use it: it listens for its click, sets `aria-pressed` on the active tool, and sets `disabled` (or `aria-disabled`) when
   * the action is not available. Return nothing to keep the default button, after changing it if you like.
   */
  renderButton?: (button: DrawToolbarButton) => HTMLElement | void;
}
const AREA = new Set(["polygon", "multipolygon", "rectangle", "circle"]);

/** A floating toolbar for a Drawing: tools, undo/redo, delete, a row of context actions, and a live hint line. */
export function createDrawToolbar(map: MapController, drawing: Drawing, options: DrawToolbarOptions = {}): { element: HTMLElement; destroy(): void } {
  if (!map.surface) throw new Error("the draw toolbar needs an engine with a surface");
  const root = document.createElement("div");
  const position = options.position ?? "top-center";
  const hintMode = options.hints === false ? "off" : options.hints === true || options.hints === "always" ? "always" : "hover";
  root.className = `tuimap-draw-toolbar tuimap-draw-toolbar--${position} tuimap-draw-toolbar--hints-${hintMode}${options.mount ? " tuimap-draw-toolbar--mounted" : ""}${options.className ? ` ${options.className}` : ""}`;
  const bar = document.createElement("div");
  bar.className = "tuimap-draw-bar";
  bar.setAttribute("role", "toolbar");
  bar.setAttribute("aria-label", "Drawing tools");
  const context = document.createElement("div");
  context.className = "tuimap-draw-bar tuimap-draw-context";
  context.setAttribute("role", "toolbar");
  context.setAttribute("aria-label", "Shape actions");
  const hint = document.createElement("div");
  hint.className = "tuimap-draw-hint";
  hint.setAttribute("role", "status");
  hint.hidden = hintMode === "off";
  root.append(bar, context, hint);
  // "hover" hints: open while the pointer or the keyboard focus is on the bar
  let pointerIn = false, focusIn = false, flashing = false;
  const syncHint = () => root.classList.toggle("tuimap-draw-toolbar--hint-open", pointerIn || focusIn || flashing);
  root.addEventListener("pointerenter", () => { pointerIn = true; syncHint(); });
  root.addEventListener("pointerleave", () => { pointerIn = false; syncHint(); });
  root.addEventListener("focusin", () => { focusIn = true; syncHint(); });
  root.addEventListener("focusout", (e) => { if (!root.contains(e.relatedTarget as Node | null)) { focusIn = false; syncHint(); } });
  // Keep map gestures from starting on the toolbar
  for (const t of ["pointerdown", "dblclick", "wheel"]) root.addEventListener(t, (e) => e.stopPropagation());

  /** Show or hide the "not available" state on a button, whatever element the app gave us */
  const setDisabled = (el: HTMLElement, off: boolean) => {
    if ("disabled" in el) (el as HTMLButtonElement).disabled = off;
    el.setAttribute("aria-disabled", String(off)); el.toggleAttribute("data-disabled", off);
  };
  const button = (id: string, label: string, onClick: () => void, key?: string, text?: string, iconName = id): HTMLElement => {
    const name = options.labels?.[id] ?? label;
    const b = document.createElement("button");
    b.type = "button"; b.className = text ? "tuimap-tool tuimap-tool--text" : "tuimap-tool";
    b.setAttribute("aria-label", name);
    b.title = key ? `${name} (${key})` : name;
    const ic = icon(iconName, options.icons);
    b.append(ic);
    if (text) b.append(Object.assign(document.createElement("span"), { textContent: options.labels?.[`${id}:text`] ?? text }));
    const custom = options.renderButton?.({ id, label: name, shortcut: key, text, icon: ic, element: b });
    const el = custom instanceof HTMLElement ? custom : b;
    el.dataset["tuimapTool"] = id;
    el.addEventListener("click", () => {
      if (el.getAttribute("aria-disabled") === "true") return;
      onClick();
      // Actions re-render this bar and can remove the button that was pressed; keep the keyboard shortcuts (Ctrl+Z, Delete, Esc) working
      queueMicrotask(() => { const a = document.activeElement; if (!a || a === document.body) map.surface?.container.focus({ preventScroll: true }); });
    });
    return el;
  };
  const sep = () => Object.assign(document.createElement("span"), { className: "tuimap-tool-sep" });

  const toolButtons = new Map<DrawMode, HTMLElement>();
  for (const t of TOOLS) { const b = button(t.mode, t.label, () => drawing.setMode(t.mode), t.key); toolButtons.set(t.mode, b); bar.append(b); }
  const undo = button("undo", "Undo", () => drawing.undo(), "Ctrl+Z");
  const redo = button("redo", "Redo", () => drawing.redo(), "Ctrl+Shift+Z");
  const del = button("delete", "Delete selected shape", () => drawing.delete(), "Delete", undefined, "trash");
  bar.append(sep(), undo, redo, sep(), del);

  let drafting = false, notice = "", flashTimer: ReturnType<typeof setTimeout> | undefined;
  /** Actions that apply to what is selected right now */
  const renderContext = () => {
    context.replaceChildren();
    if (options.actions === false) { context.hidden = true; return; }
    const ids = [...drawing.selection], target = drawing.target;
    const kinds = ids.map((id) => { const f = map.features.get(id); return f ? shapeOf(f)?.kind : undefined; });
    const items: HTMLElement[] = [];
    if (target) items.push(button("cancel", `Cancel adding a ${target.as}`, () => drawing.setMode("select"), "Esc", "Cancel", "close"));
    else if (ids.length === 1 && kinds[0]) {
      if (AREA.has(kinds[0])) items.push(button("hole", "Cut a hole in the selected area", () => drawing.startHole(), undefined, "Add hole"));
      items.push(button("part", "Add another part to the selected shape", () => drawing.startPart(), undefined, "Add part"));
      if (drawing.check(ids[0]).warnings.some((w) => /crosses/.test(w))) items.push(button("fix", "Split the crossing polygon into valid parts", () => drawing.fixCrossings(), undefined, "Fix crossings"));
    } else if (ids.length >= 2 && kinds.every((k) => k && AREA.has(k))) {
      items.push(
        button("merge", "Merge the selected areas into one", () => drawing.combine("union"), undefined, "Merge", "union"),
        button("intersect", "Keep only where the selected areas overlap", () => drawing.combine("intersection"), undefined, "Intersect"),
        button("subtract", "Cut the other selected areas out of the first", () => drawing.combine("difference"), undefined, "Subtract"),
        button("exclude", "Keep everything except where they overlap", () => drawing.combine("xor"), undefined, "Exclude", "xor"),
      );
    }
    context.hidden = items.length === 0;
    context.append(...items);
  };

  const sync = () => {
    for (const [mode, b] of toolButtons) { const on = mode === drawing.mode; b.classList.toggle("tuimap-tool--active", on); b.setAttribute("aria-pressed", String(on)); }
    setDisabled(undo, !drawing.canUndo); setDisabled(redo, !drawing.canRedo); setDisabled(del, drawing.selection.length === 0);
    const t = drawing.target;
    hint.textContent = notice || (t?.as === "hole" ? "Click to outline the hole inside the shape. Enter finishes." : t?.as === "part" ? "Draw the new part. Enter finishes." : HINTS[drawing.mode][drafting ? 1 : 0] || HINTS[drawing.mode][0]);
    renderContext();
  };
  const flash = (msg: string, error: boolean) => {
    notice = msg; flashing = true; hint.classList.toggle("tuimap-draw-hint--error", error); syncHint(); sync();
    clearTimeout(flashTimer);
    flashTimer = setTimeout(() => { notice = ""; flashing = false; hint.classList.remove("tuimap-draw-hint--error"); syncHint(); sync(); }, 2600);
  };
  const offs: Unsubscribe[] = [
    drawing.on("mode", () => { drafting = false; sync(); }),
    drawing.on("draft", (e) => { drafting = e.points.length > 0; sync(); }),
    drawing.on("cancel", () => { drafting = false; sync(); }),
    drawing.on("geometry:create", () => { drafting = false; sync(); }),
    drawing.on("geometry:change", sync),
    drawing.on("select", sync),
    drawing.on("history", sync),
    drawing.on("invalid", (e) => flash(e.message, true)),
    drawing.on("warning", (e) => flash(`${e.messages[0]} Use \u201cFix crossings\u201d to split it into valid parts.`, false)),
  ];
  sync();
  let remove: () => void;
  if (options.mount) { options.mount.append(root); remove = () => root.remove(); }
  else remove = map.surface.addOverlay(root, 12);
  return { element: root, destroy() { clearTimeout(flashTimer); offs.forEach((f) => f()); remove(); } };
}
