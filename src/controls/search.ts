import type { LatLng, MapController } from "../types.js";
import type { GeocodeResult, Geocoder } from "../services/geocoding.js";
import { Emitter } from "../emitter.js";
import { CONTROL_ORDER, addControl, controlIcon, isControlVisible, setControlVisible, type ControlPosition } from "./stack.js";

export interface SearchControlOptions {
  /** The search provider: `new NominatimGeocoder()` or your own object with `search(query)`. */
  geocoder: Geocoder;
  /** Corner of the map (default "top-left"). */
  position?: ControlPosition;
  /** Text shown in the empty box. */
  placeholder?: string;
  /** Most results listed (default 5) */
  limit?: number;
  /** Drop a pin with a popup on the chosen place (default true) */
  marker?: boolean;
  /** Zoom used for a place without a bounding box (default 16) */
  zoom?: number;
  /**
   * Search while typing. Off by default: the public OpenStreetMap geocoder forbids type-ahead use. Turn it on for geocoders
   * that allow it, e.g. `{ minChars: 3, delayMs: 300 }`.
   */
  suggest?: false | { minChars?: number; delayMs?: number };
  /** Preferred language of the results (a language code such as "en"). */
  language?: string;
  /**
   * Your own text box, for example the input from your design system. The control adds its listeners and its accessibility attributes to it
   * (and a placeholder, unless it already has one), and keeps your classes and styles. Default: the built-in `tuimap-input` look.
   */
  input?: HTMLInputElement;
  /** Extra CSS class(es) on the search box, to style it from your own stylesheet. */
  className?: string;
}

export interface SearchEvents {
  results: { query: string; results: GeocodeResult[] };
  select: { result: GeocodeResult };
  error: { message: string };
}

/** A search box like Google Maps': type a place, pick a result, the map flies there. Results are shown as text. */
export function createSearchControl(map: MapController, o: SearchControlOptions) {
  const emitter = new Emitter<SearchEvents>();
  const pinId = `search-result-${Math.random().toString(36).slice(2, 7)}`;
  const root = document.createElement("div");
  root.className = o.className ? `tuimap-search ${o.className}` : "tuimap-search";
  const form = document.createElement("form");
  form.className = "tuimap-search-form"; form.setAttribute("role", "search");
  const input = o.input ?? document.createElement("input");
  input.type = "search"; input.classList.add(o.input ? "tuimap-search-input-own" : "tuimap-search-input"); if (!o.input || o.placeholder || !input.placeholder) input.placeholder = o.placeholder ?? "Search places"; input.autocomplete = "off";
  input.setAttribute("role", "combobox"); input.setAttribute("aria-expanded", "false"); input.setAttribute("aria-label", o.placeholder ?? "Search places");
  const submit = document.createElement("button");
  submit.type = "submit"; submit.className = "tuimap-search-go"; submit.setAttribute("aria-label", "Search"); submit.append(controlIcon("search"));
  const clear = document.createElement("button");
  clear.type = "button"; clear.className = "tuimap-search-clear"; clear.setAttribute("aria-label", "Clear search"); clear.hidden = true; clear.append(controlIcon("close"));
  const list = document.createElement("ul");
  list.className = "tuimap-search-results"; list.setAttribute("role", "listbox"); list.hidden = true;
  const status = document.createElement("div");
  status.className = "tuimap-search-status"; status.setAttribute("role", "status"); status.hidden = true;
  form.append(submit, input, clear);
  root.append(form, list, status);

  let results: GeocodeResult[] = [], active = -1, abort: AbortController | null = null, timer = 0, token = 0;

  const showStatus = (msg: string) => { status.textContent = msg; status.hidden = !msg; };
  const render = () => {
    list.replaceChildren(...results.map((r, i) => {
      const li = document.createElement("li");
      li.setAttribute("role", "option"); li.setAttribute("aria-selected", String(i === active)); li.tabIndex = -1;
      li.append(Object.assign(document.createElement("strong"), { textContent: r.label.split(",")[0] }), Object.assign(document.createElement("small"), { textContent: r.label.split(",").slice(1).join(",").trim() }));
      li.addEventListener("click", () => choose(r));
      li.addEventListener("mousemove", () => { if (active !== i) { active = i; render(); } });
      return li;
    }));
    list.hidden = results.length === 0;
    input.setAttribute("aria-expanded", String(results.length > 0));
  };

  async function search(query: string): Promise<GeocodeResult[]> {
    const q = query.trim();
    abort?.abort();
    results = []; active = -1; render();
    if (q.length < 2) { showStatus(""); return []; }
    const mine = ++token; abort = new AbortController();
    showStatus("Searching\u2026");
    try {
      const found = await o.geocoder.search(q, { signal: abort.signal, limit: o.limit ?? 5, language: o.language, near: map.view.getCenter() });
      if (mine !== token) return [];
      results = found; active = found.length ? 0 : -1; render();
      showStatus(found.length ? "" : "No places found.");
      emitter.emit("results", { query: q, results: found });
      return found;
    } catch (e) {
      if ((e as Error).name === "AbortError" || mine !== token) return [];
      showStatus("Search is unavailable right now.");
      emitter.emit("error", { message: (e as Error).message });
      return [];
    }
  }

  function choose(r: GeocodeResult) {
    results = []; render(); showStatus("");
    input.value = r.label.split(",")[0]!;
    clear.hidden = false;
    if (r.bounds && !(r.bounds[0] === r.bounds[2] && r.bounds[1] === r.bounds[3])) map.view.fitBounds(r.bounds, { animate: true, padding: 60 });
    else map.view.setView(r.position, o.zoom ?? 16, { animate: true });
    if (o.marker !== false) {
      const geometry = { type: "Point" as const, coordinates: [r.position[1], r.position[0]] };
      if (map.features.get(pinId)) map.features.update(pinId, { geometry }); else map.features.add({ id: pinId, geometry, properties: { className: "tuimap-search-pin", tooltip: r.label, icon: { color: "#dc2626" } } });
      map.features.setPopup(pinId, r.label);
    }
    emitter.emit("select", { result: r });
  }
  function clearAll() {
    abort?.abort(); token++; input.value = ""; results = []; active = -1; render(); showStatus(""); clear.hidden = true;
    if (!map.destroyed && map.features.get(pinId)) map.features.remove(pinId);
  }

  form.addEventListener("submit", (e) => { e.preventDefault(); void search(input.value).then((found) => { if (found.length === 1) choose(found[0]); }); });
  clear.addEventListener("click", () => { clearAll(); input.focus(); });
  input.addEventListener("input", () => {
    clear.hidden = input.value === "";
    if (!o.suggest) return;
    window.clearTimeout(timer);
    const { minChars = 3, delayMs = 300 } = o.suggest;
    if (input.value.trim().length >= minChars) timer = window.setTimeout(() => void search(input.value), delayMs); else { results = []; render(); }
  });
  input.addEventListener("keydown", (e) => {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") { if (!results.length) return; e.preventDefault(); active = (active + (e.key === "ArrowDown" ? 1 : -1) + results.length) % results.length; render(); }
    else if (e.key === "Enter" && results.length && active >= 0) { e.preventDefault(); choose(results[active]); }
    else if (e.key === "Escape") { if (results.length) { results = []; render(); } else if (input.value) clearAll(); e.stopPropagation(); }
  });
  const outside = (e: PointerEvent) => { if (!root.contains(e.target as Node) && results.length) { results = []; render(); } };
  document.addEventListener("pointerdown", outside);

  const remove = addControl(map, root, o.position ?? "top-left", { order: CONTROL_ORDER.search });
  const off = map.events.on("map:destroy", () => destroy());
  function destroy() { off(); abort?.abort(); window.clearTimeout(timer); document.removeEventListener("pointerdown", outside); if (!map.destroyed && map.features.get(pinId)) map.features.remove(pinId); remove(); emitter.clear(); }
  return { element: root, input, search, setVisible: (v: boolean, opt?: { keepSpace?: boolean }) => setControlVisible(root, v, opt), get visible() { return isControlVisible(root); }, clear: clearAll, choose, on: emitter.on.bind(emitter), destroy };
}

export type SearchControl = ReturnType<typeof createSearchControl>;
export type { LatLng };
