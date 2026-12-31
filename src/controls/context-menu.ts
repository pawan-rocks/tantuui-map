import type { LatLng, MapController, ScreenPoint } from "../types.js";

export interface ContextMenuContext {
  latlng: LatLng;
  point: ScreenPoint;
  /** Set when the right click was on a marker or shape */
  featureId?: string;
}
export interface ContextMenuItem {
  /** Text of the item. */
  label: string;
  /** Small text on the right, such as a shortcut or a value */
  hint?: string;
  /** Show the item but do not let it be chosen. */
  disabled?: boolean;
  /** Draw a divider line instead of an item */
  separator?: boolean;
  /** Called with the place that was clicked when the item is chosen. */
  onSelect?(context: ContextMenuContext): void;
}

export interface ContextMenuOptions {
  /** The items, or a function that chooses them for the place that was clicked */
  items: readonly ContextMenuItem[] | ((context: ContextMenuContext) => readonly ContextMenuItem[]);
  /** Also open on right click of markers and shapes (default true) */
  features?: boolean;
}

/** Ready-made items: copy coordinates, center here, zoom in/out here */
export function coordinateMenuItems(map: MapController): (context: ContextMenuContext) => ContextMenuItem[] {
  return ({ latlng, point }) => [
    { label: "Copy coordinates", hint: `${latlng[0].toFixed(5)}, ${latlng[1].toFixed(5)}`, onSelect: () => void navigator.clipboard?.writeText(`${latlng[0].toFixed(6)}, ${latlng[1].toFixed(6)}`).catch(() => undefined) },
    { label: "Center map here", onSelect: () => map.view.setCenter(latlng, { animate: true }) },
    { separator: true, label: "" },
    { label: "Zoom in here", onSelect: () => map.view.setView(latlng, map.view.getZoom() + 1, { animate: true }) },
    { label: "Zoom out here", onSelect: () => map.view.setView(latlng, map.view.getZoom() - 1, { animate: true }) },
    ...(point ? [] : []),
  ];
}

/** A right-click menu for the map and its features. Items can be a fixed list or chosen from where you clicked. Keyboard: arrows, Enter, Esc. */
export function createContextMenu(map: MapController, options: ContextMenuOptions) {
  if (!map.surface) throw new Error("the context menu needs an engine with a surface (the default TuiMapEngine has one)");
  const surface = map.surface;
  const menu = document.createElement("div");
  menu.className = "tuimap-menu"; menu.setAttribute("role", "menu"); menu.hidden = true; menu.tabIndex = -1;
  const remove = surface.addOverlay(menu, 30);
  let items: HTMLButtonElement[] = [], focus = -1;

  const close = () => { if (!menu.hidden) { menu.hidden = true; menu.replaceChildren(); items = []; focus = -1; surface.container.focus({ preventScroll: true }); } };
  const setFocus = (i: number) => { focus = i; items.forEach((b, k) => b.classList.toggle("tuimap-menu-item--on", k === i)); items[i]?.focus({ preventScroll: true }); };

  function open(context: ContextMenuContext) {
    const list = typeof options.items === "function" ? options.items(context) : options.items;
    menu.replaceChildren(); items = [];
    for (const item of list) {
      if (item.separator) { const hr = document.createElement("div"); hr.className = "tuimap-menu-sep"; hr.setAttribute("role", "separator"); menu.append(hr); continue; }
      const b = document.createElement("button");
      b.type = "button"; b.className = "tuimap-menu-item"; b.setAttribute("role", "menuitem"); b.disabled = !!item.disabled;
      b.append(Object.assign(document.createElement("span"), { textContent: item.label }));
      if (item.hint) b.append(Object.assign(document.createElement("small"), { textContent: item.hint }));
      b.addEventListener("click", () => { close(); item.onSelect?.(context); });
      menu.append(b); if (!item.disabled) items.push(b);
    }
    if (!items.length) return;
    menu.hidden = false;
    // Keep the menu on the map: open to the left/up when it would run past the edge
    const { width, height } = surface.getSize(), w = menu.offsetWidth, h = menu.offsetHeight;
    const x = context.point.x + w > width ? Math.max(4, context.point.x - w) : context.point.x;
    const y = context.point.y + h > height ? Math.max(4, context.point.y - h) : context.point.y;
    menu.style.transform = `translate(${Math.round(x)}px,${Math.round(y)}px)`;
    setFocus(0);
  }

  menu.addEventListener("keydown", (e) => {
    if (e.key === "ArrowDown") { e.preventDefault(); setFocus((focus + 1) % items.length); }
    else if (e.key === "ArrowUp") { e.preventDefault(); setFocus((focus - 1 + items.length) % items.length); }
    else if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); close(); }
    else if (e.key === "Tab") { e.preventDefault(); close(); }
  });
  for (const t of ["pointerdown", "dblclick", "wheel"]) menu.addEventListener(t, (e) => e.stopPropagation());
  menu.addEventListener("contextmenu", (e) => e.preventDefault());
  const outside = (e: PointerEvent) => { if (!menu.hidden && !menu.contains(e.target as Node)) close(); };
  document.addEventListener("pointerdown", outside, true);
  const offs = [
    map.events.on("map:contextmenu", (e) => { e.preventDefault(); open({ latlng: e.latlng, point: e.point }); }),
    ...(options.features === false ? [] : [map.events.on("feature:contextmenu", (e) => { e.preventDefault(); open({ latlng: e.latlng, point: e.point, featureId: e.id }); })]),
    map.events.on("map:move", close),
    map.events.on("map:destroy", () => destroy()),
  ];
  function destroy() { offs.forEach((f) => f()); document.removeEventListener("pointerdown", outside, true); remove(); }
  return { element: menu, open, close, destroy };
}
