// <tui-india-map>: the India map as an HTML element, for plain HTML pages and any framework that renders custom elements.
//   <tui-india-map theme="ocean" level="auto" search panel style="height:520px"></tui-india-map>
//   el.data = { states: { Kerala: 12 } };  el.addEventListener("tui-select", (e) => console.log(e.detail));
// Attributes: level, district-zoom, theme, labels, search, panel, legend, tooltip, popup, zoom-on-click, states ("Kerala,Goa"), tiles, background,
// pincodes, pincodes-url, borders-districts, borders-pincodes, picker, interactive, restrict. Boolean attributes: present = true, "false" = false. For anything else set the `options` property.
import { createIndiaMap, type IndiaMap } from "./map.js";
import type { IndiaInfo, IndiaLayer, IndiaLayerOptions, IndiaValues } from "./layer.js";
import type { TantuMap } from "../vanilla.js";

const OBSERVED = ["level", "district-zoom", "theme", "labels", "search", "panel", "legend", "tooltip", "popup", "zoom-on-click", "states", "tiles", "background", "pincodes", "pincodes-url", "borders-districts", "borders-pincodes", "picker", "interactive", "restrict"] as const;
const bool = (v: string | null, dflt: boolean) => (v === null ? dflt : v !== "false" && v !== "0");
export function defineIndiaElement(tag = "tui-india-map"): CustomElementConstructor {
  const existing = customElements.get(tag);
  if (existing) return existing;
  class TuiIndiaMapElement extends HTMLElement {
    static get observedAttributes() { return [...OBSERVED]; }
    private inst: IndiaMap | null = null;
    private pending = false;
    private _data: IndiaValues | null = null;
    private _options: IndiaLayerOptions = {};
    get map(): TantuMap | null { return this.inst?.map ?? null; }
    get layer(): IndiaLayer | null { return this.inst?.layer ?? null; }
    get data(): IndiaValues | null { return this._data; }
    set data(v: IndiaValues | null) { this._data = v; this.inst?.layer.setData(v); }
    get options(): IndiaLayerOptions { return this._options; }
    set options(v: IndiaLayerOptions) { this._options = v ?? {}; this.schedule(); }
    connectedCallback() { if (!this.style.display) this.style.display = "block"; if (!this.style.minHeight && !this.style.height) this.style.minHeight = "320px"; this.schedule(); }
    disconnectedCallback() { this.inst?.destroy(); this.inst = null; }
    attributeChangedCallback() { if (this.isConnected) this.schedule(); }
    private schedule() { if (this.pending) return; this.pending = true; queueMicrotask(() => { this.pending = false; if (this.isConnected) this.mount(); }); }
    private mount() {
      this.inst?.destroy(); this.inst = null;
      const a = (n: string) => this.getAttribute(n);
      const o: IndiaLayerOptions & { tiles?: string } = { ...this._options };
      if (a("level")) o.level = a("level") as "auto";
      if (a("district-zoom")) o.districtZoom = Number(a("district-zoom"));
      if (a("theme")) o.theme = a("theme")!;
      if (a("labels") !== null) o.labels = bool(a("labels"), true);
      if (a("search") !== null) o.search = bool(a("search"), false);
      if (a("panel") !== null) o.panel = bool(a("panel"), true);
      if (a("legend") !== null) o.legend = bool(a("legend"), true);
      if (a("tooltip") !== null) o.tooltip = bool(a("tooltip"), true);
      if (a("popup") !== null) o.popup = bool(a("popup"), false);
      if (a("zoom-on-click") !== null) o.zoomOnClick = bool(a("zoom-on-click"), true);
      if (a("restrict") !== null) o.restrict = bool(a("restrict"), false);
      if (a("states")) o.states = a("states")!.split(",").map((s) => s.trim()).filter(Boolean);
      if (a("pincodes") !== null) o.pincodes = bool(a("pincodes"), true);
      if (a("pincodes-url")) o.pincodes = { ...(typeof o.pincodes === "object" ? o.pincodes : {}), baseUrl: a("pincodes-url")! };
      if (a("borders-districts") !== null || a("borders-pincodes") !== null) o.borders = { ...(o.borders ?? {}), ...(a("borders-districts") !== null ? { districts: bool(a("borders-districts"), true) } : {}), ...(a("borders-pincodes") !== null ? { pincodes: bool(a("borders-pincodes"), true) } : {}) };
      if (a("picker") !== null) o.picker = bool(a("picker"), false);
      if (a("interactive") !== null) o.interactive = bool(a("interactive"), true);
      if (a("background")) o.theme = { extends: typeof o.theme === "string" ? o.theme : undefined, ...(typeof o.theme === "object" ? o.theme : {}), background: a("background")! };
      if (this._data) o.data = this._data;
      const inst = createIndiaMap({ ...o, container: this, ...(a("tiles") ? { tiles: a("tiles")! } : {}) });
      this.inst = inst;
      const fire = (name: string, detail: unknown) => this.dispatchEvent(new CustomEvent(name, { detail, bubbles: true }));
      inst.layer.on("select", (i: IndiaInfo | null) => fire("tui-select", i));
      inst.layer.on("click", (i) => fire("tui-click", i));
      inst.layer.on("hover", (i) => fire("tui-hover", i));
      inst.layer.on("levelchange", (e) => fire("tui-levelchange", e));
      inst.layer.on("error", (e) => fire("tui-error", e));
      fire("tui-ready", { map: inst.map, layer: inst.layer });
    }
  }
  customElements.define(tag, TuiIndiaMapElement);
  return TuiIndiaMapElement;
}
