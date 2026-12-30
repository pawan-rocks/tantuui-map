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

function icon(name: string): SVGSVGElement {
  const svg = document.createElementNS(SVG_NS, "svg");
  svg.setAttribute("viewBox", "0 0 24 24"); svg.setAttribute("width", "20"); svg.setAttribute("height", "20"); svg.setAttribute("aria-hidden", "true");
  svg.setAttribute("fill", "none"); svg.setAttribute("stroke", "currentColor"); svg.setAttribute("stroke-width", "1.8"); svg.setAttribute("stroke-linecap", "round"); svg.setAttribute("stroke-linejoin", "round");
  for (const d of ICONS[name]!) { const p = document.createElementNS(SVG_NS, "path"); p.setAttribute("d", d); svg.append(p); }
  return svg;
}

export interface DrawToolbarOptions {
  /** Where the bar sits on the map (default "top-center") */
  position?: "top-center" | "top-right" | "bottom-center";
  /** Show the one-line instruction under the bar (default true) */
  hints?: boolean;
  /** Show the second row with hole, part, merge and fix actions when they apply (default true) */
  actions?: boolean;
}

const AREA = new Set(["polygon", "multipolygon", "rectangle", "circle"]);

/** A floating toolbar for a Drawing: tools, undo/redo, delete, a row of context actions, and a live hint line. */
export function createDrawToolbar(map: MapController, drawing: Drawing, options: DrawToolbarOptions = {}): { element: HTMLElement; destroy(): void } {
  if (!map.surface) throw new Error("the draw toolbar needs an engine with a surface");
  const root = document.createElement("div");
  root.className = `tui-draw-toolbar tui-draw-toolbar--${options.position ?? "top-center"}`;
  const bar = document.createElement("div");
  bar.className = "tui-draw-bar";
  bar.setAttribute("role", "toolbar");
  bar.setAttribute("aria-label", "Drawing tools");
  const context = document.createElement("div");
  context.className = "tui-draw-bar tui-draw-context";
  context.setAttribute("role", "toolbar");
  context.setAttribute("aria-label", "Shape actions");
  const hint = document.createElement("div");
  hint.className = "tui-draw-hint";
  hint.setAttribute("role", "status");
  hint.hidden = options.hints === false;
  root.append(bar, context, hint);
  // Keep map gestures from starting on the toolbar
  for (const t of ["pointerdown", "dblclick", "wheel"]) root.addEventListener(t, (e) => e.stopPropagation());

  const button = (name: string, label: string, onClick: () => void, key?: string, text?: string) => {
    const b = document.createElement("button");
    b.type = "button"; b.className = text ? "tui-tool tui-tool--text" : "tui-tool";
    b.setAttribute("aria-label", label);
    b.title = key ? `${label} (${key})` : label;
    b.append(icon(name));
    if (text) b.append(Object.assign(document.createElement("span"), { textContent: text }));
    b.addEventListener("click", () => {
      onClick();
      // Actions re-render this bar and can remove the button that was pressed; keep the keyboard shortcuts (Ctrl+Z, Delete, Esc) working
      queueMicrotask(() => { const a = document.activeElement; if (!a || a === document.body) map.surface?.container.focus({ preventScroll: true }); });
    });
    return b;
  };
  const sep = () => Object.assign(document.createElement("span"), { className: "tui-tool-sep" });

  const toolButtons = new Map<DrawMode, HTMLButtonElement>();
  for (const t of TOOLS) { const b = button(t.mode, t.label, () => drawing.setMode(t.mode), t.key); toolButtons.set(t.mode, b); bar.append(b); }
  const undo = button("undo", "Undo", () => drawing.undo(), "Ctrl+Z");
  const redo = button("redo", "Redo", () => drawing.redo(), "Ctrl+Shift+Z");
  const del = button("trash", "Delete selected shape", () => drawing.delete(), "Delete");
  bar.append(sep(), undo, redo, sep(), del);

  let drafting = false, notice = "";
  /** Actions that apply to what is selected right now */
  const renderContext = () => {
    context.replaceChildren();
    if (options.actions === false) { context.hidden = true; return; }
    const ids = [...drawing.selection], target = drawing.target;
    const kinds = ids.map((id) => { const f = map.features.get(id); return f ? shapeOf(f)?.kind : undefined; });
    const items: HTMLElement[] = [];
    if (target) items.push(button("close", `Cancel adding a ${target.as}`, () => drawing.setMode("select"), "Esc", "Cancel"));
    else if (ids.length === 1 && kinds[0]) {
      if (AREA.has(kinds[0])) items.push(button("hole", "Cut a hole in the selected area", () => drawing.startHole(), undefined, "Add hole"));
      items.push(button("part", "Add another part to the selected shape", () => drawing.startPart(), undefined, "Add part"));
      if (drawing.check(ids[0]!).warnings.some((w) => /crosses/.test(w))) items.push(button("fix", "Split the crossing polygon into valid parts", () => drawing.fixCrossings(), undefined, "Fix crossings"));
    } else if (ids.length >= 2 && kinds.every((k) => k && AREA.has(k))) {
      items.push(
        button("union", "Merge the selected areas into one", () => drawing.combine("union"), undefined, "Merge"),
        button("intersect", "Keep only where the selected areas overlap", () => drawing.combine("intersection"), undefined, "Intersect"),
        button("subtract", "Cut the other selected areas out of the first", () => drawing.combine("difference"), undefined, "Subtract"),
        button("xor", "Keep everything except where they overlap", () => drawing.combine("xor"), undefined, "Exclude"),
      );
    }
    context.hidden = items.length === 0;
    context.append(...items);
  };

  const sync = () => {
    for (const [mode, b] of toolButtons) { const on = mode === drawing.mode; b.classList.toggle("tui-tool--active", on); b.setAttribute("aria-pressed", String(on)); }
    undo.disabled = !drawing.canUndo; redo.disabled = !drawing.canRedo; del.disabled = drawing.selection.length === 0;
    const t = drawing.target;
    hint.textContent = notice || (t?.as === "hole" ? "Click to outline the hole inside the shape. Enter finishes." : t?.as === "part" ? "Draw the new part. Enter finishes." : HINTS[drawing.mode][drafting ? 1 : 0] || HINTS[drawing.mode][0]);
    renderContext();
  };
  const flash = (msg: string, error: boolean) => {
    notice = msg; hint.classList.toggle("tui-draw-hint--error", error); sync();
    setTimeout(() => { notice = ""; hint.classList.remove("tui-draw-hint--error"); sync(); }, 2600);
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
  const remove = map.surface.addOverlay(root, 12);
  return { element: root, destroy() { offs.forEach((f) => f()); remove(); } };
}
