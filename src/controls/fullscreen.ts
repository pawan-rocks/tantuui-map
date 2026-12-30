import type { MapController } from "../types.js";
import { CONTROL_ORDER, addControl, controlIcon, iconButton, isControlVisible, setControlVisible, type ControlPosition } from "./stack.js";

export interface FullscreenOptions {
  /** Corner of the map (default "top-right"). */
  position?: ControlPosition;
  /** Element to put in fullscreen. Default: the map element. Use a parent to keep your own UI (panels, toolbars) visible. */
  target?: HTMLElement;
}

/** A button that toggles the browser's fullscreen mode. It is hidden when the browser has no fullscreen support. */
export function createFullscreenControl(map: MapController, options: FullscreenOptions = {}): { element: HTMLElement; toggle(): Promise<void>; setVisible(visible: boolean, options?: { keepSpace?: boolean }): void; readonly visible: boolean; destroy(): void } {
  const target = options.target ?? map.surface!.container;
  const supported = typeof target.requestFullscreen === "function" && typeof document.exitFullscreen === "function";
  const button = iconButton("Enter fullscreen", "fullscreen", () => void toggle());
  const active = () => document.fullscreenElement === target;
  const sync = () => {
    const on = active();
    button.setAttribute("aria-label", on ? "Exit fullscreen" : "Enter fullscreen"); button.title = button.getAttribute("aria-label")!;
    button.replaceChildren(controlIcon(on ? "exitFullscreen" : "fullscreen"));
    button.setAttribute("aria-pressed", String(on));
    // The box changes size without a resize event on some browsers
    requestAnimationFrame(() => { if (!map.destroyed) map.view.invalidateSize(); });
  };
  async function toggle() { if (!supported) return; if (active()) await document.exitFullscreen(); else await target.requestFullscreen(); }
  document.addEventListener("fullscreenchange", sync);
  button.hidden = !supported;
  const remove = addControl(map, button, options.position ?? "top-right", { order: CONTROL_ORDER.fullscreen });
  return { element: button, toggle, setVisible: (v, o) => setControlVisible(button, v, o), get visible() { return isControlVisible(button); }, destroy() { document.removeEventListener("fullscreenchange", sync); remove(); } };
}
