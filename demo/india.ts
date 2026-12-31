// The India chart panel (in the dock, so it works in every mode): the library's India layer with every option as a control.
// Nothing here draws a border or a name, holds a state list, or does a calculation: the library does, and this panel only sets options.
import type { TantuMap } from "@tantuui/maps";
import { INDIA_THEMES, createIndiaLayer, indiaCounts, indiaSampleData, type IndiaInfo, type IndiaLayer, type IndiaLayerOptions, type IndiaSampleKind, type IndiaTheme } from "@tantuui/maps/india";
import { btn, card, h, note, seg, stat, sw, toast } from "./ui";

const num = (n: number) => new Intl.NumberFormat().format(n);

export interface IndiaTabContext { map: TantuMap; root: HTMLElement; mapEl: HTMLElement }
export function mountIndia({ map, root, mapEl }: IndiaTabContext) {
  let layer: IndiaLayer | null = null;
  let enabled = false;
  const cfg = {
    level: "auto" as "auto" | "states" | "districts" | "pincodes", districtZoom: 6,
    theme: "auto", custom: {} as IndiaTheme, transparent: true,
    dataset: "population" as "none" | IndiaSampleKind, steps: 0, log: false,
    stateNames: true, districtNames: true, pincodeNames: true, statesOnDistricts: false, sizeByArea: true, minSize: 8, maxSize: 22, fixedSize: 12, sizeScale: 1, uppercase: true, districtNameZoom: 0,
    labelColor: "", basemap: true, restrict: false, zoomOnClick: true, disputed: true, interactive: true,
    districtBorders: true, pincodeBorders: false, pincodeLevel: false,
    tooltip: true, tooltipKind: "card", follow: true, offX: 14, offY: 16, popup: true, popupKind: "card",
    search: true, picker: true, panel: true, legend: true, backdrop: "none",
  };
  const style = (name: string, value: string | null) => { if (value) mapEl.style.setProperty(name, value); else mapEl.style.removeProperty(name); };

  // ---- content templates for the tooltip and the popup (the library accepts text or an element)
  const sample = () => (cfg.dataset === "none" ? null : indiaSampleData(cfg.dataset));
  const maxValue = () => { const d = sample()?.data; return Math.max(1, ...Object.values({ ...d?.states, ...d?.districts })); };
  const tipTemplates: Record<string, ((i: IndiaInfo) => string | HTMLElement) | undefined> = {
    card: undefined,
    name: (i) => i.pincode?.code ?? i.district?.name ?? i.state.name,
    bar: (i) => {
      const box = h("div", { class: "x-tip" }, h("b", { textContent: i.pincode?.code ?? i.district?.name ?? i.state.name }));
      if (i.value !== undefined) box.append(h("div", { class: "x-bar" }, h("i", { style: `width:${Math.max(3, Math.round((i.value / maxValue()) * 100))}%` })), h("small", { textContent: num(i.value) }));
      else box.append(h("small", { textContent: i.district ? i.state.name : `${i.state.districts.length} districts` }));
      return box;
    },
  };
  const popupTemplates: Record<string, ((i: IndiaInfo) => string | HTMLElement) | undefined> = {
    card: undefined,
    details: (i) => {
      const c = indiaCounts();
      const rows: [string, string][] = i.pincode ? [["Pincode", i.pincode.code], ["Post office", i.pincode.office], ["State", i.state.name]]
        : i.district ? [["District", i.district.name], ["State", i.state.name]] : [["Name", i.state.name], ["Type", i.state.kind === "ut" ? "Union territory" : "State"], ["Districts", String(i.state.districts.length)], ["India has", `${c.states} states, ${c.unionTerritories} UTs`]];
      if (i.value !== undefined) rows.push(["Value", num(i.value)]);
      const box = h("div", { class: "x-pop" }, ...rows.map(([k, v]) => h("div", {}, h("span", { textContent: k }), h("b", { textContent: v }))));
      box.append(btn("Zoom here", () => { layer?.select(i.district ? { district: i.district } : { state: i.state }); }, { cls: "sm primary" }));
      return box;
    },
    text: (i) => `${i.district ? `${i.district.name}, ` : ""}${i.state.name}`,
  };
  const themeObject = (): IndiaTheme => ({ extends: cfg.theme, ...(cfg.transparent ? { background: "transparent" } : {}), ...(cfg.basemap ? { fillOpacity: 0.72 } : {}), ...cfg.custom });
  const labelOptions = () => ({ states: cfg.stateNames, districts: cfg.districtNames, pincodes: cfg.pincodeNames, statesOnDistricts: cfg.statesOnDistricts, sizeByArea: cfg.sizeByArea, minSize: cfg.minSize, maxSize: cfg.maxSize, size: cfg.fixedSize, scale: cfg.sizeScale, uppercaseStates: cfg.uppercase, districtMinZoom: cfg.districtNameZoom, ...(cfg.labelColor ? { color: cfg.labelColor } : {}) });
  const options = (): IndiaLayerOptions => {
    const s = sample();
    return {
      level: cfg.level, districtZoom: cfg.districtZoom, theme: themeObject(), disputed: cfg.disputed, interactive: cfg.interactive, labels: labelOptions(),
      ...(s ? { data: s.data } : {}), scale: { steps: cfg.steps, scale: cfg.log ? "log" : "linear" },
      legend: cfg.legend ? { title: s?.title ?? "" } : false, panel: cfg.panel, search: cfg.search ? { position: "top-right" } : false, picker: cfg.picker ? { position: "top-right" } : false,
      borders: { districts: cfg.districtBorders, pincodes: cfg.pincodeBorders },
      ...(cfg.pincodeLevel ? { pincodes: true } : {}),
      tooltip: cfg.tooltip ? { follow: cfg.follow, offset: [cfg.offX, cfg.offY], ...(tipTemplates[cfg.tooltipKind] ? { render: tipTemplates[cfg.tooltipKind]! } : {}), className: "x-tip-wrap" } : false,
      popup: cfg.popup ? { ...(popupTemplates[cfg.popupKind] ? { render: popupTemplates[cfg.popupKind]! } : {}), className: "x-pop-wrap" } : false,
      zoomOnClick: cfg.zoomOnClick, restrict: cfg.restrict, basemap: cfg.basemap,
    };
  };

  const out = { level: h("b", { textContent: "\u2013" }), zoom: h("b", { textContent: "\u2013" }), picked: h("b", { textContent: "none" }), states: h("b"), uts: h("b"), districts: h("b"), pins: h("b", { textContent: "0" }), names: h("b") };
  const sync = () => {
    out.level.textContent = layer?.level ?? "\u2013"; out.zoom.textContent = map.view.getZoom().toFixed(1);
    out.picked.textContent = layer?.selected ? (layer.selected.pincode?.code ?? layer.selected.district?.name ?? layer.selected.state.name) : "none";
    const c = layer?.counts() ?? indiaCounts();
    out.states.textContent = String("states" in c ? c.states : 0); out.uts.textContent = String(c.unionTerritories); out.districts.textContent = String(c.districts);
    out.pins.textContent = String(layer?.counts().pincodes ?? 0);
    out.names.textContent = String(mapEl.querySelectorAll(".tuimap-india-label:not([hidden])").length);
  };
  function create() {
    layer?.destroy(); layer = null;
    if (!enabled) { sync(); return; }
    layer = createIndiaLayer(map, options());
    layer.on("select", sync); layer.on("levelchange", sync);
    layer.on("error", (e) => toast(e.message, "bad"));
    if (layer.unmatched.length) toast(`Unmatched keys: ${layer.unmatched.join(", ")}`, "bad");
    sync();
  }
  function setEnabled(on: boolean) { enabled = on; master.checked = on; create(); }
  map.events.on("map:move", sync);
  setInterval(() => { if (enabled) sync(); }, 800);

  // ---- control builders
  const range = (label: string, min: number, max: number, step: number, value: number, on: (v: number) => void, fmt = (v: number) => String(v)) => {
    const o = h("span", { class: "note val", textContent: fmt(value) });
    const input = h("input", { type: "range", min: String(min), max: String(max), step: String(step), value: String(value), "aria-label": label });
    input.oninput = () => { o.textContent = fmt(Number(input.value)); on(Number(input.value)); };
    return h("label", { class: "field" }, h("span", { class: "note", textContent: label }), h("span", { class: "rng" }, input, o));
  };
  const toggle = (label: string, initial: boolean, on: (v: boolean) => void) => { const i = h("input", { type: "checkbox", checked: initial }); i.onchange = () => on(i.checked); return sw(label, i); };
  const select = (label: string, opts: [string, string][], value: string, on: (v: string) => void) => {
    const s = h("select", { class: "tuimap-select", "aria-label": label }, ...opts.map(([v, t]) => h("option", { value: v, textContent: t }))); s.value = value; s.onchange = () => on(s.value);
    return h("label", { class: "field" }, h("span", { class: "note", textContent: label }), s);
  };
  const color = (label: string, initial: string, on: (v: string) => void) => { const i = h("input", { type: "color", value: initial, "aria-label": label }); i.oninput = () => on(i.value); return h("label", { class: "field" }, h("span", { class: "note", textContent: label }), i); };
  const labelRebuild = () => layer?.setLabels(labelOptions());
  const customTheme = (k: keyof IndiaTheme, v: unknown) => { (cfg.custom as Record<string, unknown>)[k] = v; layer?.setTheme(themeObject()); };
  const bordersNow = () => layer?.setBorders({ districts: cfg.districtBorders, pincodes: cfg.pincodeBorders });
  const themeNames = Object.keys(INDIA_THEMES);
  const stepsSeg = seg([["0", "Smooth"], ["5", "5 steps"], ["7", "7 steps"]], "0", (v) => { cfg.steps = Number(v); create(); });
  const levelSeg = seg([["auto", "Auto"], ["states", "States"], ["districts", "Districts"]], "auto", (v) => { cfg.level = v as typeof cfg.level; layer?.setLevel(cfg.level); sync(); });
  const px = (v: number) => `${v}px`;
  const backdrops: Record<string, string> = { none: "", grid: "linear-gradient(#0000 23px, #8884 24px), linear-gradient(90deg, #0000 23px, #8884 24px)", gradient: "linear-gradient(135deg, #fde68a, #fca5a5 45%, #a5b4fc)" };
  const master = h("input", { type: "checkbox", checked: false, "aria-label": "Show the India chart" });
  master.onchange = () => setEnabled(master.checked);

  root.append(
    card(null, sw("Show the India chart on the map", master), note("It sits on top of whatever the map shows, in any mode, so you can draw, track or add layers while it is on. Every name, border, color, tooltip, popup and card below is an option of the library layer, or a CSS variable.")),
    h("div", { class: "stats" }, stat("states", out.states), stat("union territories", out.uts), stat("districts", out.districts)),
    h("div", { class: "stats" }, stat("level", out.level), stat("zoom", out.zoom), stat("selected", out.picked)),
    card("Borders", note("Borders can be drawn at every level, not only at their own."),
      toggle("District borders on the state map", cfg.districtBorders, (v) => { cfg.districtBorders = v; bordersNow(); }),
      toggle("Pincode borders (from zoom 7, loads the state's pincode areas)", cfg.pincodeBorders, (v) => { cfg.pincodeBorders = v; bordersNow(); if (v) toast("Zoom into a state past 7 to see pincode borders", "ok"); }),
      toggle("Pincode level: click a pincode area, see its numbers (zoom 9+)", cfg.pincodeLevel, (v) => { cfg.pincodeLevel = v; create(); }),
      toggle("Strips two states both claim (disputed)", cfg.disputed, (v) => { cfg.disputed = v; create(); })),
    card("Theme", select("preset", [["auto", "auto (follows light / dark mode)"], ...themeNames.map((n): [string, string] => [n, n])], cfg.theme, (v) => { cfg.theme = v; cfg.custom = {}; layer?.setTheme(themeObject()); }),
      toggle("Street map underneath (fills let it show through)", cfg.basemap, (v) => { cfg.basemap = v; create(); }),
      toggle("Transparent map background", cfg.transparent, (v) => { cfg.transparent = v; layer?.setTheme(themeObject()); }),
      select("page behind the map", [["none", "plain"], ["grid", "grid"], ["gradient", "gradient"]], cfg.backdrop, (v) => { cfg.backdrop = v; document.body.style.backgroundImage = backdrops[v] ?? ""; document.body.style.backgroundSize = v === "grid" ? "24px 24px" : ""; }),
      note("Custom theme: any value you change here is added on top of the preset."),
      color("region fill", "#e0e7ff", (v) => customTheme("fill", v)), range("fill opacity", 0, 1, 0.05, 0.72, (v) => customTheme("fillOpacity", v), (v) => v.toFixed(2)),
      color("state border", "#334155", (v) => customTheme("stateStroke", v)), range("state border width", 0, 6, 0.1, 1.4, (v) => customTheme("stateWidth", v)),
      color("district border", "#64748b", (v) => customTheme("districtStroke", v)), range("district border width", 0, 4, 0.1, 0.6, (v) => customTheme("districtWidth", v)),
      color("pincode border", "#94a3b8", (v) => customTheme("pincodeStroke", v)), range("pincode border width", 0, 3, 0.1, 0.5, (v) => customTheme("pincodeWidth", v)),
      color("selected border", "#4f46e5", (v) => customTheme("selected", v)), range("selected border width", 1, 8, 0.5, 3, (v) => customTheme("selectedWidth", v)),
      range("hover strength", 0.3, 1, 0.05, 0.75, (v) => customTheme("hoverOpacity", v), (v) => v.toFixed(2)), range("corner radius (cards)", 0, 28, 1, 12, (v) => customTheme("radius", v), px)),
    card("Chart", select("data", [["population", "State population (Census 2011)"], ["random-states", "State scores (random sample)"], ["random-districts", "District scores (random sample)"], ["none", "No chart (plain map)"]], cfg.dataset, (v) => { cfg.dataset = v as typeof cfg.dataset; create(); }),
      stepsSeg, toggle("Log scale (for wide-ranging values)", cfg.log, (v) => { cfg.log = v; create(); }), toggle("Show the legend", cfg.legend, (v) => { cfg.legend = v; create(); })),
    card("Levels", levelSeg, range("Districts from zoom", 4, 9, 0.5, cfg.districtZoom, (v) => { cfg.districtZoom = v; create(); }, (v) => v.toFixed(1))),
    card("Names", toggle("State names", cfg.stateNames, (v) => { cfg.stateNames = v; labelRebuild(); }), toggle("District names", cfg.districtNames, (v) => { cfg.districtNames = v; labelRebuild(); }),
      toggle("Pincode numbers", cfg.pincodeNames, (v) => { cfg.pincodeNames = v; labelRebuild(); }), toggle("Keep state names on the district map", cfg.statesOnDistricts, (v) => { cfg.statesOnDistricts = v; labelRebuild(); }),
      toggle("Size follows the region's area", cfg.sizeByArea, (v) => { cfg.sizeByArea = v; labelRebuild(); }),
      range("smallest size", 5, 14, 1, cfg.minSize, (v) => { cfg.minSize = v; labelRebuild(); }, px), range("largest size", 12, 40, 1, cfg.maxSize, (v) => { cfg.maxSize = v; labelRebuild(); }, px),
      range("fixed size (when not by area)", 8, 24, 1, cfg.fixedSize, (v) => { cfg.fixedSize = v; labelRebuild(); }, px), range("scale all names", 0.5, 2, 0.05, cfg.sizeScale, (v) => { cfg.sizeScale = v; labelRebuild(); }, (v) => `\u00d7${v.toFixed(2)}`),
      range("district names from zoom", 0, 12, 0.5, cfg.districtNameZoom, (v) => { cfg.districtNameZoom = v; labelRebuild(); }, (v) => v.toFixed(1)),
      toggle("State names in capitals", cfg.uppercase, (v) => { cfg.uppercase = v; labelRebuild(); }), color("name color", "#1e293b", (v) => { cfg.labelColor = v; labelRebuild(); }),
      h("div", { class: "stats two" }, stat("names on screen", out.names), stat("pincode areas loaded", out.pins))),
    card("Tooltip", toggle("Show a tooltip on hover", cfg.tooltip, (v) => { cfg.tooltip = v; create(); }),
      select("content", [["card", "card (name, kind, value)"], ["name", "name only (text)"], ["bar", "custom element with a bar"]], cfg.tooltipKind, (v) => { cfg.tooltipKind = v; create(); }),
      toggle("Follow the pointer", cfg.follow, (v) => { cfg.follow = v; create(); }),
      range("offset x", -40, 60, 1, cfg.offX, (v) => { cfg.offX = v; create(); }, px), range("offset y", -40, 60, 1, cfg.offY, (v) => { cfg.offY = v; create(); }, px),
      note("Style it with CSS variables:"),
      color("background", "#ffffff", (v) => style("--tuimap-india-tip-bg", v)), color("text", "#1f2937", (v) => style("--tuimap-india-tip-color", v)),
      range("corner radius", 0, 24, 1, 8, (v) => style("--tuimap-india-tip-radius", px(v)), px), range("padding", 2, 24, 1, 10, (v) => style("--tuimap-india-tip-padding", px(v)), px)),
    card("Popup", toggle("Open a popup where a region is clicked", cfg.popup, (v) => { cfg.popup = v; create(); }),
      select("content", [["card", "card"], ["details", "details list with a button"], ["text", "plain text"]], cfg.popupKind, (v) => { cfg.popupKind = v; create(); }),
      color("background", "#ffffff", (v) => style("--tuimap-popup-bg", v)), color("text", "#1f2937", (v) => style("--tuimap-popup-color", v)),
      range("corner radius", 0, 28, 1, 10, (v) => style("--tuimap-popup-radius", px(v)), px), range("max width", 160, 420, 10, 280, (v) => style("--tuimap-popup-max-width", px(v)), px),
      toggle("Border and soft shadow", false, (v) => { style("--tuimap-popup-border", v ? "2px solid #4f46e5" : null); style("--tuimap-popup-shadow", v ? "0 10px 30px rgba(79,70,229,.35)" : null); })),
    card("Cards and search", toggle("Breadcrumb, totals and legend card", cfg.panel, (v) => { cfg.panel = v; create(); }), toggle("Search box (states, UTs, districts, pincodes)", cfg.search, (v) => { cfg.search = v; create(); }),
      toggle("State and district dropdowns", cfg.picker, (v) => { cfg.picker = v; create(); }), color("card background", "#ffffff", (v) => style("--tuimap-india-panel-bg", v))),
    card("Behavior", toggle("Regions react to the pointer (hover, click)", cfg.interactive, (v) => { cfg.interactive = v; create(); }), toggle("Zoom to a region when clicked", cfg.zoomOnClick, (v) => { cfg.zoomOnClick = v; create(); }),
      toggle("Keep the view inside India", cfg.restrict, (v) => { cfg.restrict = v; if (!v) map.view.setMaxBounds(null); create(); })),
    note("Boundaries come from the open dataset described in the README (\u201cIndia map\u201d) and ship inside the library. Check them against official sources before using them where the exact boundary matters. Population is from Census 2011."),
  );
  sync();
  return {
    setEnabled,
    get enabled() { return enabled; },
    get layer() { return layer; },
    get config() { return cfg; },
    rebuild: create,
  };
}
