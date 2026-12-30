// The India layer: states, union territories, districts and (optionally) pincode areas as map features, with names that fit their region,
// a chart (choropleth), themes, selection, search, tooltip and popup. Everything is a normal map feature, so CSS and the rest of the API work with it.
import { Emitter } from "../emitter.js";
import { addControl, type ControlPosition } from "../controls/stack.js";
import type { FeatureId, LatLng, LatLngBounds, MapController, Unsubscribe } from "../types.js";
import { INDIA_BOUNDS, findDistrict, findState, indiaCounts, indiaDisputed, indiaStates, searchIndia, type IndiaDistrict, type IndiaSearchResult, type IndiaState } from "./data.js";
import { PincodeStore, type IndiaPincode, type IndiaPincodeOptions } from "./pincodes.js";
import { makeScale, type BuiltScale, type IndiaScale } from "./scale.js";
import { applyTheme, resolveTheme, type IndiaTheme } from "./theme.js";

export type IndiaLevel = "states" | "districts" | "pincodes";
export type IndiaContent = string | HTMLElement | null | undefined;
export interface IndiaValues {
  /** Keyed by state name or two-letter code */
  states?: Record<string, number>;
  /** Keyed by district name ("Idukki") or code ("KL-idukki"). Use "State/District" when a name repeats. A district without its own value is colored like its state. */
  districts?: Record<string, number>;
  /** Keyed by pincode ("682001") */
  pincodes?: Record<string, number>;
}
export interface IndiaInfo {
  level: IndiaLevel;
  state: IndiaState;
  district?: IndiaDistrict;
  pincode?: IndiaPincode;
  /** The value from `data`, when there is one */
  value?: number;
}
export interface IndiaLabelOptions {
  states?: boolean;
  districts?: boolean;
  pincodes?: boolean;
  /** Keep state names visible on the district map (default false) */
  statesOnDistricts?: boolean;
  /** Lowest zoom at which state / district names appear (default 0: as soon as the name fits) */
  stateMinZoom?: number;
  districtMinZoom?: number;
  /** Size follows the room a region has (default true). false: every name is `size` pixels. */
  sizeByArea?: boolean;
  /** Smallest and largest name size in pixels when sized by area (default 8 and 22). A name that would be smaller than `minSize` is not drawn. */
  minSize?: number;
  maxSize?: number;
  /** Size in pixels when `sizeByArea` is false (default 12) */
  size?: number;
  /** Multiplies every name size (default 1) */
  scale?: number;
  /** State names in capitals with letter spacing (default true) */
  uppercaseStates?: boolean;
  color?: string;
  halo?: string;
  weight?: number;
  family?: string;
}
export interface IndiaPanelOptions { position?: ControlPosition; className?: string }
export interface IndiaLegendOptions { title?: string; format?: (value: number) => string }
export interface IndiaSearchBoxOptions { position?: ControlPosition; placeholder?: string; limit?: number; className?: string }
export interface IndiaTooltipOptions {
  /** Content for a region: text, or an element you built (never parsed as HTML). Return nothing for no tooltip. */
  render?: (info: IndiaInfo) => IndiaContent;
  className?: string;
  /** [x, y] pixels from the pointer (default [14, 16]) */
  offset?: readonly [number, number];
  /** Follow the pointer (default true). false pins it to the region's name position. */
  follow?: boolean;
}
export interface IndiaPopupOptions {
  render?: (info: IndiaInfo) => IndiaContent;
  className?: string;
}
export interface IndiaLayerOptions {
  /** "auto" (default): states, then districts from `districtZoom`, then pincodes from `pincodes.minZoom` when pincodes are configured. Or fix one. */
  level?: "auto" | IndiaLevel;
  /** Zoom at which districts take over from states in "auto" mode (default 6) */
  districtZoom?: number;
  labels?: boolean | IndiaLabelOptions;
  /** Values to color the regions by (a choropleth chart) */
  data?: IndiaValues;
  scale?: IndiaScale;
  /** A preset name ("light", "dark", "ocean", "forest", "sunset", "mono", "blueprint", "paper") or your own theme object */
  theme?: string | IndiaTheme;
  /** The card with the breadcrumb, totals and legend (default true), or where to put it */
  panel?: boolean | IndiaPanelOptions;
  /** The color bar of the chart (default true when there is data) */
  legend?: boolean | IndiaLegendOptions;
  /** How numbers are written in the tooltip, popup, panel and legend (default compact: 1.2M) */
  format?: (value: number) => string;
  /** A search box for states, union territories, districts and pincodes (default false) */
  search?: boolean | IndiaSearchBoxOptions;
  /** Hover text. true (default), false, a function, or options. */
  tooltip?: boolean | ((info: IndiaInfo) => IndiaContent) | IndiaTooltipOptions;
  /** A popup that opens where a region is clicked. false (default), true (a card), a function, or options. */
  popup?: boolean | ((info: IndiaInfo) => IndiaContent) | IndiaPopupOptions;
  /** Zoom to a region when it is clicked (default true). A click always selects it. */
  zoomOnClick?: boolean;
  /** Only these states (names or codes), e.g. ["Kerala"] */
  states?: readonly string[];
  /** Draw the strips that two states both claim (default true) */
  disputed?: boolean;
  /** Pincode areas: where the files are and when they show. Without this there is no pincode level. */
  pincodes?: IndiaPincodeOptions;
  /** false hides the map's tile layers (a plain chart on your page background); they come back when the layer is removed */
  basemap?: boolean;
  /** Zoom the map to India (or to `states`) when the layer is created (default true) */
  fit?: boolean;
  /** Keep the view inside India (default false) */
  restrict?: boolean;
  /** Prefix for the map feature ids (default "india-") */
  idPrefix?: string;
}
export type IndiaTarget = { state: string | IndiaState } | { district: string | IndiaDistrict; state?: string | IndiaState };
export interface IndiaEvents {
  /** A region was selected (info) or the selection was cleared (null) */
  select: IndiaInfo | null;
  click: IndiaInfo;
  /** The pointer entered a region (info) or left (null) */
  hover: IndiaInfo | null;
  levelchange: { level: IndiaLevel };
  /** Pincode files or other loading failed */
  error: { message: string };
}
export interface IndiaLayer {
  /** The level on screen now */
  readonly level: IndiaLevel;
  readonly selected: IndiaInfo | null;
  readonly states: readonly IndiaState[];
  /** Keys of `data` that matched no region (typos, old names) */
  readonly unmatched: readonly string[];
  readonly theme: IndiaTheme;
  /** Numbers shown on screen: states, union territories, districts, loaded pincode areas */
  counts(): { states: number; unionTerritories: number; regions: number; districts: number; pincodes: number };
  /** Replace the chart values. Returns the keys that matched nothing. */
  setData(data: IndiaValues | null, scale?: IndiaScale): string[];
  setTheme(theme: string | IndiaTheme): void;
  setLevel(level: "auto" | IndiaLevel): void;
  setLabels(labels: boolean | IndiaLabelOptions): void;
  /** Search states, union territories, districts and (when the pincode files are set up) pincodes */
  search(query: string, options?: { limit?: number }): Promise<IndiaSearchResult[]>;
  /** Select a state or a district and zoom to it. Pass null to clear. */
  select(target: IndiaTarget | null, options?: { zoom?: boolean; animate?: boolean }): IndiaInfo | null;
  /** Go to a search result (a state, district or pincode) */
  goTo(result: IndiaSearchResult, options?: { animate?: boolean }): Promise<IndiaInfo | null>;
  /** Select and zoom to one pincode area (loads its state's file) */
  selectPincode(code: string, options?: { animate?: boolean }): Promise<IndiaInfo | null>;
  /** Clear the selection and show all of India (or all of `states`) */
  reset(options?: { animate?: boolean }): void;
  setVisible(visible: boolean): void;
  on<K extends keyof IndiaEvents>(type: K, listener: (event: IndiaEvents[K]) => void): Unsubscribe;
  destroy(): void;
}

const CLASS = { states: "tui-india--states", districts: "tui-india--districts", pincodes: "tui-india--pincodes" } as const;
const CHART = "tui-india--chart";
const compact = (v: number) => new Intl.NumberFormat("en", { notation: "compact", maximumFractionDigits: 1 }).format(v);
const unionBounds = (list: readonly LatLngBounds[]): LatLngBounds => list.reduce((a, b) => [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[2], b[2]), Math.max(a[3], b[3])] as LatLngBounds);
const overlaps = (a: LatLngBounds, b: LatLngBounds) => a[0] <= b[2] && a[2] >= b[0] && a[1] <= b[3] && a[3] >= b[1];
const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls = "", text?: string) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; };
const classTokens = (s?: string) => (s ?? "").split(/\s+/).filter((t) => /^[\w-]+$/.test(t));

interface LabelItem { el: HTMLElement; at: LatLng; text: string; short?: string; kind: "state" | "district" | "pincode"; area: number; room: readonly [number, number]; level: number }

export function createIndiaLayer(map: MapController, options: IndiaLayerOptions = {}): IndiaLayer {
  const surface = map.surface;
  if (!surface) throw new Error("the India layer needs an engine with a surface (the default TuiMapEngine has one)");
  const container = surface.container;
  const prefix = options.idPrefix ?? "india-";
  const emitter = new Emitter<IndiaEvents>();
  let states = indiaStates();
  if (options.states?.length) {
    const picked = options.states.map((k) => { const s = findState(k); if (!s) throw new Error(`unknown state "${k}"`); return s; });
    states = states.filter((s) => picked.includes(s));
  }
  if (states.some((s) => map.features.get(`${prefix}s-${s.code}`))) throw new Error(`an India layer with the id prefix "${prefix}" already exists on this map; pass a different idPrefix`);
  const districtZoom = options.districtZoom ?? 6;
  const store = options.pincodes ? new PincodeStore(options.pincodes) : null;
  const pincodeZoom = options.pincodes?.minZoom ?? 9;
  let levelOption: "auto" | IndiaLevel = options.level ?? "auto";
  if (levelOption === "pincodes" && !store) throw new Error('level "pincodes" needs the `pincodes` option (where the pincode files are)');
  const fmt = options.format ?? ((typeof options.legend === "object" && options.legend.format) || compact);

  // ---- theme and basemap
  let theme = resolveTheme(options.theme);
  // Without a `theme` option nothing is written inline, so your own CSS variables (and the defaults in maps.css) apply
  let undoTheme = options.theme === undefined ? () => {} : applyTheme(container, theme);
  const hiddenTiles: string[] = [];
  if (options.basemap === false) for (const id of map.layers.list()) { map.layers.setVisible(id, false); hiddenTiles.push(id); }
  container.classList.add("tui-india");

  // ---- tooltip and popup options
  const tipOpt: IndiaTooltipOptions | null = options.tooltip === false ? null : typeof options.tooltip === "function" ? { render: options.tooltip } : typeof options.tooltip === "object" ? options.tooltip : {};
  const popOpt: IndiaPopupOptions | null = !options.popup ? null : typeof options.popup === "function" ? { render: options.popup } : typeof options.popup === "object" ? options.popup : {};

  // ---- values and chart
  let values: IndiaValues = options.data ?? {};
  let scaleOpt = options.scale ?? {};
  let scale: BuiltScale | null = null;
  let unmatched: string[] = [];
  const legendOpt: IndiaLegendOptions | null = options.legend === false ? null : typeof options.legend === "object" ? options.legend : {};
  const districtValue = (info: IndiaInfo): number | undefined => info.district ? (values.districts?.[`${info.state.name}/${info.district.name}`] ?? values.districts?.[info.district.code] ?? values.districts?.[info.district.name]) : undefined;
  const stateValue = (info: IndiaInfo): number | undefined => values.states?.[info.state.name] ?? values.states?.[info.state.code];
  /** The value shown for a region. A district shows only its own value; a state's number is not a district's. */
  const valueOf = (info: IndiaInfo): number | undefined => (info.pincode ? values.pincodes?.[info.pincode.code] : info.district ? districtValue(info) : stateValue(info));
  /** The value a region is colored by: a district without its own value takes its state's color, a pincode its district's */
  const colorValueOf = (info: IndiaInfo): number | undefined => (info.pincode ? values.pincodes?.[info.pincode.code] : undefined) ?? districtValue(info) ?? stateValue(info);
  function applyValues() {
    unmatched = [];
    const split = (k: string) => (k.includes("/") ? k.split("/") : [undefined, k]) as [string | undefined, string];
    for (const k of Object.keys(values.states ?? {})) if (!findState(k)) unmatched.push(k);
    for (const k of Object.keys(values.districts ?? {})) { const [a, b] = split(k); if (!(a ? findDistrict(b, a) : findDistrict(k))) unmatched.push(k); }
    for (const k of Object.keys(values.pincodes ?? {})) if (!/^\d{6}$/.test(k)) unmatched.push(k);
    const nums = [...Object.values(values.states ?? {}), ...Object.values(values.districts ?? {}), ...Object.values(values.pincodes ?? {})].filter((v) => Number.isFinite(v));
    scale = nums.length ? makeScale(nums, scaleOpt, theme.colors ?? ["#eef2ff", "#4f46e5"], theme.noData ?? "#e5e7eb") : null;
    container.classList.toggle(CHART, !!scale);
  }

  // ---- features
  const ids: FeatureId[] = [];
  const infoById = new Map<FeatureId, IndiaInfo>();
  const idOfState = (s: IndiaState) => `${prefix}s-${s.code}`;
  const idOfDistrict = (d: IndiaDistrict) => `${prefix}d-${d.code}`;
  const idOfPin = (p: IndiaPincode) => `${prefix}p-${p.code}`;
  const nameOf = (info: IndiaInfo) => info.pincode ? info.pincode.code : info.district ? info.district.name : info.state.name;
  const subOf = (info: IndiaInfo) => info.pincode ? [info.pincode.office, info.pincode.district?.name, info.state.name].filter(Boolean).join(", ")
    : info.district ? `District \u00b7 ${info.state.name}` : info.state.kind === "ut" ? "Union territory" : "State";
  function card(info: IndiaInfo, extended: boolean, cls: string): HTMLElement {
    const root = el("div", `tui-india-card ${cls}`.trim());
    root.append(el("div", "tui-india-card-title", nameOf(info)), el("div", "tui-india-card-sub", subOf(info)));
    if (info.value !== undefined) { const row = el("div", "tui-india-card-value"); row.append(el("span", "", legendOpt?.title ?? "Value"), el("b", "", fmt(info.value))); root.append(row); }
    if (extended && !info.district && !info.pincode) root.append(el("div", "tui-india-card-row", `${info.state.districts.length} district${info.state.districts.length === 1 ? "" : "s"}`));
    return root;
  }
  const withValue = (info: IndiaInfo): IndiaInfo => { const v = valueOf(info); return v === undefined ? info : { ...info, value: v }; };
  const propsFor = (info: IndiaInfo, kind: string) => {
    const cv = colorValueOf(info);
    const color = scale ? (cv !== undefined && Number.isFinite(cv) ? scale.color(cv) : scale.noData) : undefined;
    const props: Record<string, unknown> = { name: nameOf(info), kind, className: kind === "india-state" ? "tui-india-state" : kind === "india-pincode" ? "tui-india-pincode" : "tui-india-district", state: info.state.code };
    const v = valueOf(info); if (v !== undefined) props["value"] = v;
    if (color) props["style"] = { fill: color };
    return props;
  };
  const infoOf = (s: IndiaState, d?: IndiaDistrict, p?: IndiaPincode): IndiaInfo => ({ level: p ? "pincodes" : d ? "districts" : "states", state: s, ...(d ? { district: d } : {}), ...(p ? { pincode: p } : {}) });
  const labelItems: LabelItem[] = [];
  const labelHost = el("div", "tui-india-labels");
  const removeLabelHost = surface.addOverlay(labelHost, 6);
  const mkLabel = (kind: LabelItem["kind"], text: string, at: LatLng, area: number, room: readonly [number, number], short?: string): LabelItem => {
    const e = el("span", `tui-india-label tui-india-label--${kind}`, text); e.hidden = true; labelHost.append(e);
    return { el: e, at, text, kind, area, room, level: kind === "state" ? 0 : kind === "district" ? 1 : 2, ...(short ? { short } : {}) };
  };
  function build() {
    for (const s of states) for (const d of s.districts) {
      const id = idOfDistrict(d); ids.push(id);
      const info = infoOf(s, d); infoById.set(id, info);
      map.features.add({ id, geometry: d.geometry, properties: propsFor(info, "india-district") });
    }
    if (options.disputed !== false) indiaDisputed().forEach((x, i) => {
      if (!x.states.some((c) => states.some((s) => s.code === c))) return;
      const id = `${prefix}x-${i}`; ids.push(id);
      map.features.add({ id, geometry: x.geometry, interactive: false, properties: { kind: "india-disputed", className: "tui-india-disputed", name: x.name } });
    });
    for (const s of states) {
      const id = idOfState(s); ids.push(id);
      const info = infoOf(s); infoById.set(id, info);
      map.features.add({ id, geometry: s.geometry, properties: propsFor(info, "india-state") });
    }
    for (const s of states) {
      labelItems.push(mkLabel("state", s.name, s.label, s.area, s.room, s.short));
      for (const d of s.districts) labelItems.push(mkLabel("district", d.name, d.label, d.area, d.room));
    }
    labelItems.sort((a, b) => a.level - b.level || b.area - a.area);
  }
  function restyle() {
    for (const [id, info] of infoById) if (map.features.get(id)) map.features.update(id, { properties: propsFor(info, info.pincode ? "india-pincode" : info.district ? "india-district" : "india-state") });
    drawPanel();
  }
  applyValues();
  build();
  const areaBounds = unionBounds(states.map((s) => s.bounds));

  // ---- level
  let level: IndiaLevel = "states";
  const computeLevel = (): IndiaLevel => {
    if (levelOption !== "auto") return levelOption;
    const z = map.view.getZoom();
    return store && z >= pincodeZoom ? "pincodes" : z >= districtZoom ? "districts" : "states";
  };
  function syncLevel(force = false) {
    const next = computeLevel();
    if (!force && next === level) return;
    const changed = next !== level;
    level = next;
    for (const [k, c] of Object.entries(CLASS)) container.classList.toggle(c, k === level);
    if (changed) { drawPanel(); emitter.emit("levelchange", { level }); }
    if (level === "pincodes") void loadVisiblePincodes();
  }

  // ---- pincode areas
  const loaded = new Map<string, { ids: FeatureId[]; labels: LabelItem[]; at: number }>();
  const pinById = new Map<string, IndiaPincode>();
  let pinCount = 0;
  const loading = new Set<string>();
  async function ensureState(s: IndiaState) {
    if (!store || loaded.has(s.code) || loading.has(s.code)) { const l = loaded.get(s.code); if (l) l.at = Date.now(); return; }
    loading.add(s.code);
    try {
      const list = await store.shard(s.code);
      if (map.destroyed) return;
      const entry = { ids: [] as FeatureId[], labels: [] as LabelItem[], at: Date.now() };
      for (const p of list) {
        const id = idOfPin(p), info = infoOf(s, p.district, p); info.level = "pincodes";
        infoById.set(id, info); pinById.set(p.code, p);
        map.features.add({ id, geometry: p.geometry, properties: propsFor(info, "india-pincode") });
        entry.ids.push(id); ids.push(id);
        if (options.pincodes?.labels !== false) entry.labels.push(mkLabel("pincode", p.code, p.label, 0, p.room));
      }
      labelItems.push(...entry.labels); pinCount += list.length;
      loaded.set(s.code, entry);
      raiseSelection(); scheduleLabels();
    } catch (e) { emitter.emit("error", { message: (e as Error).message }); }
    finally { loading.delete(s.code); }
  }
  function evict(keep: IndiaState[]) {
    if (loaded.size <= 4) return;
    const keepCodes = new Set(keep.map((s) => s.code));
    const old = [...loaded].filter(([c]) => !keepCodes.has(c)).sort((a, b) => a[1].at - b[1].at);
    while (loaded.size > 4 && old.length) {
      const [code, e] = old.shift()!;
      for (const id of e.ids) { if (map.features.get(id)) map.features.remove(id); infoById.delete(id); const k = ids.indexOf(id); if (k >= 0) ids.splice(k, 1); }
      for (const l of e.labels) { l.el.remove(); const k = labelItems.indexOf(l); if (k >= 0) labelItems.splice(k, 1); }
      pinCount -= e.ids.length; loaded.delete(code);
    }
  }
  async function loadVisiblePincodes() {
    if (!store) return;
    const view = map.view.getBounds(), c = map.view.getCenter();
    const near = states.filter((s) => overlaps(s.bounds, view)).sort((a, b) => Math.hypot(a.label[0] - c[0], a.label[1] - c[1]) - Math.hypot(b.label[0] - c[0], b.label[1] - c[1])).slice(0, 3);
    await Promise.all(near.map(ensureState));
    evict(near);
  }

  // ---- names that fit their region
  let labelOpt: Required<Omit<IndiaLabelOptions, "color" | "halo" | "weight" | "family">> & Pick<IndiaLabelOptions, "color" | "halo" | "weight" | "family"> = {
    states: true, districts: true, pincodes: true, statesOnDistricts: false, stateMinZoom: 0, districtMinZoom: 0, sizeByArea: true, minSize: 8, maxSize: 22, size: 12, scale: 1, uppercaseStates: true,
  };
  function setLabelOpt(l: boolean | IndiaLabelOptions) {
    labelOpt = typeof l === "boolean" ? { ...labelOpt, states: l, districts: l, pincodes: l } : { ...labelOpt, ...Object.fromEntries(Object.entries(l).filter(([, v]) => v !== undefined)) };
    const set = (n: string, v: string | undefined) => { if (v === undefined) labelHost.style.removeProperty(n); else labelHost.style.setProperty(n, v); };
    set("--tui-india-label", labelOpt.color && /^[#\w\s().,%-]+$/.test(labelOpt.color) ? labelOpt.color : undefined);
    set("--tui-india-label-halo", labelOpt.halo && /^[#\w\s().,%-]+$/.test(labelOpt.halo) ? labelOpt.halo : undefined);
    set("--tui-india-label-weight", labelOpt.weight !== undefined ? String(Math.round(labelOpt.weight)) : undefined);
    set("--tui-india-label-font", labelOpt.family && /^[\w\s,'"-]+$/.test(labelOpt.family) ? labelOpt.family : undefined);
    labelHost.classList.toggle("tui-india-labels--plain", !labelOpt.uppercaseStates);
  }
  setLabelOpt(options.labels ?? true);
  const BASE = 12;
  let raf = 0;
  function placeLabels() {
    raf = 0;
    if (map.destroyed) return;
    const { width, height } = surface!.getSize();
    const z = map.view.getZoom(), ppd = (256 * 2 ** z) / 360;
    const taken: { x0: number; y0: number; x1: number; y1: number }[] = [];
    const o = labelOpt;
    for (const it of labelItems) {
      let show = false, k = 1;
      const kind = it.kind;
      if (kind === "state") show = o.states && z >= o.stateMinZoom && (level === "states" || (o.statesOnDistricts && level !== "pincodes"));
      else if (kind === "district") show = o.districts && z >= o.districtMinZoom && level === "districts";
      else show = o.pincodes && level === "pincodes";
      let text = it.text;
      let w = 0, h = 0;
      if (show) {
        const p = surface!.latLngToPoint(it.at);
        if (p.x < -60 || p.y < -30 || p.x > width + 60 || p.y > height + 30) show = false;
        else {
          const wide = kind === "state" && o.uppercaseStates ? 0.7 : 0.56;
          const roomW = it.room[0] * ppd, roomH = (it.room[1] * ppd) / Math.cos((it.at[0] * Math.PI) / 180);
          const cap = (kind === "state" ? o.maxSize * 1.15 : o.maxSize) * o.scale;
          const fit = (t: string) => Math.min(cap, roomW / (t.length * wide), roomH / 1.25);
          let size = o.sizeByArea ? fit(text) : o.size * o.scale;
          if (o.sizeByArea && it.short && it.short !== text && size < o.minSize * o.scale) { const s2 = fit(it.short); if (s2 > size) { size = s2; text = it.short; } }
          if (size < o.minSize * o.scale && o.sizeByArea) show = false;
          else if (!o.sizeByArea && (roomW < text.length * wide * size * 0.7 || roomH < size * 1.1)) show = false;
          else {
            k = size / BASE; w = text.length * wide * size + 6; h = size * 1.2;
            const r = { x0: p.x - w / 2, x1: p.x + w / 2, y0: p.y - h / 2, y1: p.y + h / 2 };
            if (taken.some((t) => r.x0 < t.x1 && r.x1 > t.x0 && r.y0 < t.y1 && r.y1 > t.y0)) show = false;
            else { taken.push(r); if (it.el.textContent !== text) it.el.textContent = text; it.el.style.transform = `translate(${p.x.toFixed(1)}px,${p.y.toFixed(1)}px) translate(-50%,-50%) scale(${k.toFixed(3)})`; }
          }
        }
      }
      if (it.el.hidden === show) it.el.hidden = !show;
    }
  }
  function scheduleLabels() { if (!raf) raf = requestAnimationFrame(placeLabels); }
  const offView = surface.onViewChange(() => { syncLevel(); scheduleLabels(); });

  // ---- selection: only the border of the region is drawn
  let selected: IndiaInfo | null = null;
  const SEL = `${prefix}selected`;
  const fit = (b: LatLngBounds, animate: boolean) => map.view.fitBounds(b, { padding: 56, animate });
  function drawSelection() {
    if (map.features.get(SEL)) map.features.remove(SEL);
    if (!selected) return;
    const geometry = (selected.pincode ?? selected.district ?? selected.state).geometry;
    map.features.add({ id: SEL, geometry, interactive: false, properties: { kind: "india-selected", className: "tui-india-selected" } });
  }
  function raiseSelection() { if (selected && map.features.get(SEL)) drawSelection(); }
  function select(target: IndiaTarget | null, o: { zoom?: boolean; animate?: boolean } = {}): IndiaInfo | null {
    if (!target) { selected = null; drawSelection(); drawPanel(); emitter.emit("select", null); return null; }
    let st: IndiaState | undefined, d: IndiaDistrict | undefined;
    if ("district" in target && target.district !== undefined) {
      d = typeof target.district === "string" ? findDistrict(target.district, target.state) : target.district;
      st = d?.state;
    } else if ("state" in target) st = typeof target.state === "string" ? findState(target.state) : target.state;
    if (!st || !states.includes(st)) throw new Error("that region is not part of this India layer");
    selected = withValue(infoOf(st, d));
    drawSelection();
    if (o.zoom !== false) fit((d ?? st).bounds, o.animate ?? true);
    drawPanel(); emitter.emit("select", selected);
    return selected;
  }
  /** Select a pincode area that is already loaded and (optionally) zoom to it */
  function pickPincode(pin: IndiaPincode, st: IndiaState, o: { zoom?: boolean; animate?: boolean } = {}): IndiaInfo {
    selected = withValue(infoOf(st, pin.district, pin));
    drawSelection();
    if (o.zoom !== false) {
      const g = pin.geometry.coordinates.flatMap((p) => p[0]!);
      fit([Math.min(...g.map((c) => c[1]!)), Math.min(...g.map((c) => c[0]!)), Math.max(...g.map((c) => c[1]!)), Math.max(...g.map((c) => c[0]!))], o.animate ?? true);
    }
    drawPanel(); emitter.emit("select", selected);
    return selected;
  }
  async function selectPincode(code: string, o: { animate?: boolean } = {}): Promise<IndiaInfo | null> {
    if (!store) throw new Error("pincodes are not set up: pass the `pincodes` option");
    const hit = (await store.index()).find((p) => p.code === code);
    const st = hit ? states.find((s) => s.code === hit.state) : undefined;
    if (!st) return null;
    await ensureState(st);
    const pin = pinById.get(code);
    return pin ? pickPincode(pin, st, o) : null;
  }
  const offHover = map.events.on("feature:hover", (e) => {
    const info = e.id ? infoById.get(e.id) : undefined;
    const full = info ? withValue(info) : null;
    emitter.emit("hover", full);
    showTip(full);
  });
  const offClick = map.events.on("feature:click", (e) => {
    const base = infoById.get(e.id);
    if (!base) return;
    const info = withValue(base);
    emitter.emit("click", info);
    // The engine opens the popup right after this event, so the content is set now (and built only for the region that was clicked)
    if (popOpt) { const c = (popOpt.render ?? ((i: IndiaInfo) => card(i, true, "tui-india-popup-card")))(info); const node = typeof c === "string" ? c : c ?? null; map.features.setPopup(e.id, node); if (node && typeof node !== "string" && popOpt.className) node.classList.add(...classTokens(popOpt.className)); }
    const zoom = options.zoomOnClick !== false;
    if (info.pincode) pickPincode(info.pincode, info.state, { zoom });
    else select(info.district ? { district: info.district } : { state: info.state }, { zoom });
  });

  // ---- tooltip (own element, so it can hold anything and be styled with CSS variables)
  const tip = el("div", `tui-india-tip ${classTokens(tipOpt?.className).join(" ")}`.trim()); tip.hidden = true; tip.setAttribute("role", "tooltip");
  const removeTip = surface.addOverlay(tip, 26);
  let pointer = { x: 0, y: 0 }, tipOn = false, tipAt: LatLng | null = null;
  const placeTip = () => {
    const [ox, oy] = tipOpt?.offset ?? [14, 16];
    const { width, height } = surface!.getSize();
    const at = tipOpt?.follow === false && tipAt ? surface!.latLngToPoint(tipAt) : pointer;
    const w = tip.offsetWidth, h = tip.offsetHeight;
    let x = at.x + ox, y = at.y + oy;
    if (x + w > width - 6) x = at.x - ox - w; if (y + h > height - 6) y = at.y - oy - h;
    tip.style.transform = `translate(${Math.max(4, x).toFixed(0)}px,${Math.max(4, y).toFixed(0)}px)`;
  };
  const onMove = (e: PointerEvent) => { const r = container.getBoundingClientRect(); pointer = { x: e.clientX - r.left, y: e.clientY - r.top }; if (tipOn) placeTip(); };
  container.addEventListener("pointermove", onMove);
  function showTip(info: IndiaInfo | null) {
    if (!tipOpt || !info) { tip.hidden = true; tipOn = false; return; }
    const c = (tipOpt.render ?? ((i: IndiaInfo) => card(i, false, "tui-india-tip-card")))(info);
    if (c === null || c === undefined || c === "") { tip.hidden = true; tipOn = false; return; }
    tip.replaceChildren(typeof c === "string" ? document.createTextNode(c) : c);
    tipAt = info.pincode?.label ?? info.district?.label ?? info.state.label;
    tip.hidden = false; tipOn = true; placeTip();
  }

  // ---- panel (breadcrumb, totals, legend) and search box
  const panelOpt: IndiaPanelOptions | null = options.panel === false ? null : typeof options.panel === "object" ? options.panel : {};
  let panel: HTMLElement | null = null, removePanel: (() => void) | null = null;
  const totals = () => { const c = indiaCounts(); return `${c.states} states \u00b7 ${c.unionTerritories} union territories \u00b7 ${c.districts} districts`; };
  function drawPanel() {
    if (!panelOpt) return;
    if (!panel) { panel = el("div", `tui-india-panel ${classTokens(panelOpt.className).join(" ")}`.trim()); removePanel = addControl(map, panel, panelOpt.position ?? "bottom-left"); }
    const crumbs = el("nav", "tui-india-crumbs"); crumbs.setAttribute("aria-label", "Region");
    const crumb = (text: string, on?: () => void) => { const b = el(on ? "button" : "span", "", text); if (on) { (b as HTMLButtonElement).type = "button"; b.addEventListener("click", on); } else b.setAttribute("aria-current", "true"); return b; };
    const sep = () => el("i", "", "\u203a");
    const top = options.states?.length === 1 ? states[0]!.name : "India";
    const s = selected;
    if (!s) crumbs.append(crumb(top));
    else {
      crumbs.append(crumb(top, () => reset()));
      crumbs.append(sep(), s.district || s.pincode ? crumb(s.state.name, () => select({ state: s.state })) : crumb(s.state.name));
      if (s.district) crumbs.append(sep(), s.pincode ? crumb(s.district.name, () => select({ district: s.district! })) : crumb(s.district.name));
      if (s.pincode) crumbs.append(sep(), crumb(s.pincode.code));
    }
    const kids: HTMLElement[] = [crumbs];
    const facts = el("div", "tui-india-facts");
    if (!s) facts.textContent = options.states?.length ? `${states.reduce((n, x) => n + x.districts.length, 0)} districts` : totals();
    else facts.textContent = [s.pincode ? s.pincode.office : s.district ? s.state.name : `${s.state.districts.length} district${s.state.districts.length === 1 ? "" : "s"}`, s.value !== undefined ? fmt(s.value) : ""].filter(Boolean).join(" \u00b7 ");
    kids.push(facts);
    if (scale && legendOpt) {
      const lg = el("div", "tui-india-legend");
      if (legendOpt.title) lg.append(el("div", "tui-india-legend-title", legendOpt.title));
      const bar = el("div", "tui-india-legend-bar");
      const n = scale.steps && scale.steps > 1 ? scale.steps : 0;
      bar.style.background = n
        ? `linear-gradient(to right, ${Array.from({ length: n }, (_, i) => `${scale!.color(scale!.min + ((scale!.max - scale!.min) * (i + 0.5)) / n)} ${(i / n) * 100}% ${((i + 1) / n) * 100}%`).join(",")})`
        : `linear-gradient(to right, ${scale.stops.join(",")})`;
      const lab = el("div", "tui-india-legend-labels"); lab.append(el("span", "", fmt(scale.min)), el("span", "", fmt(scale.max)));
      lg.append(bar, lab); kids.push(lg);
    }
    panel.replaceChildren(...kids);
  }
  function reset(o: { animate?: boolean } = {}) { select(null); fit(areaBounds, o.animate ?? true); }

  async function search(query: string, o: { limit?: number } = {}): Promise<IndiaSearchResult[]> {
    const limit = o.limit ?? 12;
    const q = query.trim();
    const own = searchIndia(q, { limit }).filter((r) => states.includes(r.state));
    if (store && /^\d{3,6}$/.test(q)) {
      try {
        const idx = await store.index();
        const pins = idx.filter((p) => p.code.startsWith(q) && states.some((s) => s.code === p.state)).slice(0, limit).map((p): IndiaSearchResult => { const st = findState(p.state)!; return { kind: "pincode", name: p.code, detail: `${p.office}, ${st.name}`, state: st, pincode: p.code, score: p.code === q ? 110 : 70 }; });
        return [...pins, ...own].slice(0, limit);
      } catch (e) { emitter.emit("error", { message: (e as Error).message }); }
    }
    return own;
  }
  async function goTo(r: IndiaSearchResult, o: { animate?: boolean } = {}): Promise<IndiaInfo | null> {
    if (r.kind === "pincode" && r.pincode) return selectPincode(r.pincode, o);
    return select(r.district ? { district: r.district } : { state: r.state }, { animate: o.animate ?? true });
  }
  const searchOpt: IndiaSearchBoxOptions | null = !options.search ? null : typeof options.search === "object" ? options.search : {};
  let removeSearch: (() => void) | null = null;
  if (searchOpt) {
    const root = el("div", `tui-india-search ${classTokens(searchOpt.className).join(" ")}`.trim());
    const input = el("input", "tui-input tui-india-search-input"); input.type = "search"; input.autocomplete = "off"; input.spellcheck = false;
    input.placeholder = searchOpt.placeholder ?? (store ? "Search state, district or pincode" : `Search ${indiaCounts().regions} states & UTs, ${indiaCounts().districts} districts`);
    input.setAttribute("aria-label", "Search regions"); input.setAttribute("role", "combobox"); input.setAttribute("aria-expanded", "false");
    const list = el("ul", "tui-india-search-list"); list.hidden = true; list.setAttribute("role", "listbox");
    root.append(input, list);
    let results: IndiaSearchResult[] = [], active = -1, seq = 0;
    const close = () => { list.hidden = true; input.setAttribute("aria-expanded", "false"); active = -1; };
    const paint = () => {
      list.replaceChildren(...results.map((r, i) => {
        const li = el("li", i === active ? "on" : ""); li.setAttribute("role", "option"); li.setAttribute("aria-selected", String(i === active));
        li.append(el("b", "", r.name), el("small", "", r.kind === "district" ? `District \u00b7 ${r.state.name}` : r.kind === "pincode" ? r.detail : r.detail));
        li.addEventListener("pointerdown", (e) => { e.preventDefault(); void choose(r); });
        return li;
      }));
      list.hidden = !results.length; input.setAttribute("aria-expanded", String(!!results.length));
    };
    const choose = async (r: IndiaSearchResult) => { close(); input.value = r.name; input.blur(); await goTo(r); };
    input.addEventListener("input", async () => {
      const my = ++seq; const r = await search(input.value, { limit: searchOpt.limit ?? 8 });
      if (my !== seq) return; results = r; active = r.length ? 0 : -1; paint();
    });
    input.addEventListener("keydown", (e) => {
      if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); if (results.length) { active = (active + (e.key === "ArrowDown" ? 1 : -1) + results.length) % results.length; paint(); } }
      else if (e.key === "Enter") { e.preventDefault(); const r = results[active] ?? results[0]; if (r) void choose(r); }
      else if (e.key === "Escape") { close(); input.value = ""; results = []; }
      e.stopPropagation();
    });
    input.addEventListener("blur", () => setTimeout(close, 120));
    removeSearch = addControl(map, root, searchOpt.position ?? "top-left");
  }

  // ---- start
  syncLevel(true);
  drawPanel();
  if (options.restrict) map.view.setMaxBounds([INDIA_BOUNDS[0] - 2, INDIA_BOUNDS[1] - 4, INDIA_BOUNDS[2] + 2, INDIA_BOUNDS[3] + 4]);
  if (options.fit !== false) { map.view.fitBounds(areaBounds, { padding: 40, animate: false }); syncLevel(); }
  scheduleLabels();

  return {
    get level() { return level; },
    get selected() { return selected; },
    states,
    get unmatched() { return unmatched; },
    get theme() { return theme; },
    counts() { return { states: states.filter((s) => s.kind === "state").length, unionTerritories: states.filter((s) => s.kind === "ut").length, regions: states.length, districts: states.reduce((n, s) => n + s.districts.length, 0), pincodes: pinCount }; },
    setData(data, s) {
      values = data ?? {};
      if (s) scaleOpt = s;
      applyValues(); restyle();
      if (selected) selected = withValue(selected);
      return [...unmatched];
    },
    setTheme(t) { undoTheme(); theme = resolveTheme(t); undoTheme = applyTheme(container, theme); applyValues(); restyle(); scheduleLabels(); },
    setLevel(l) { if (l === "pincodes" && !store) throw new Error('level "pincodes" needs the `pincodes` option'); levelOption = l; syncLevel(); scheduleLabels(); },
    setLabels(l) { setLabelOpt(l); scheduleLabels(); },
    search, select, goTo, selectPincode, reset,
    setVisible(visible) {
      for (const id of [...ids, SEL]) if (map.features.get(id)) map.features.update(id, { visible });
      labelHost.hidden = !visible; if (panel) panel.hidden = !visible; if (!visible) { tip.hidden = true; tipOn = false; }
    },
    on: (type, listener) => emitter.on(type, listener),
    destroy() {
      offView(); offHover(); offClick(); cancelAnimationFrame(raf); container.removeEventListener("pointermove", onMove);
      if (!map.destroyed) {
        for (const id of [...ids, SEL]) if (map.features.get(id)) map.features.remove(id);
        for (const id of hiddenTiles) if (map.layers.list().includes(id)) map.layers.setVisible(id, true);
      }
      removeLabelHost(); removeTip(); removePanel?.(); removeSearch?.(); undoTheme();
      container.classList.remove("tui-india", CHART, ...Object.values(CLASS));
      emitter.clear(); ids.length = 0; infoById.clear(); labelItems.length = 0;
    },
  };
}
