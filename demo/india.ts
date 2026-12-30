// The "India" tab: the library's India layer (@tantuui/maps/india) with every option as a control.
// Nothing here draws a border or a name; the library does. The panel only sets options and shows the result.
import type { TantuMap } from "@tantuui/maps";
import { INDIA_THEMES, createIndiaLayer, indiaCounts, indiaStates, type IndiaInfo, type IndiaLayer, type IndiaLayerOptions, type IndiaTheme, type IndiaValues } from "@tantuui/maps/india";
import { btn, card, h, note, row, seg, stat, sw, toast } from "./ui";

/** Census of India 2011, total population, by today's states and union territories (Telangana split from Andhra Pradesh, Ladakh from Jammu and Kashmir). */
const POPULATION_2011: Record<string, number> = {
  UP: 199812341, MH: 112374333, BR: 104099452, WB: 91276115, MP: 72626809, TN: 72147030, RJ: 68548437, KA: 61095297, GJ: 60439692, AP: 49577103, OD: 41974218, TG: 35003674,
  KL: 33406061, JH: 32988134, AS: 31205576, PB: 27743338, CG: 25545198, HR: 25351462, JK: 12267013, UT: 10086292, HP: 6864602, TR: 3673917, ML: 2966889, MN: 2855794,
  NL: 1978502, GA: 1458545, AR: 1383727, PY: 1247953, MZ: 1097206, CH: 1055450, SK: 610577, DL: 16787941, AN: 380581, DH: 586956, LA: 274289, LD: 64473,
};
/** Repeatable pseudo-random numbers, so the sample district values are the same on every load */
function seeded(seed: number) { let s = seed; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32); }
const num = (n: number) => new Intl.NumberFormat().format(n);

export interface IndiaTabContext { map: TantuMap; root: HTMLElement; mapEl: HTMLElement }
export function mountIndia({ map, root, mapEl }: IndiaTabContext) {
  let layer: IndiaLayer | null = null;
  const cfg = {
    level: "auto" as "auto" | "states" | "districts" | "pincodes", districtZoom: 6,
    theme: "light", custom: {} as IndiaTheme, transparent: true,
    dataset: "population" as "none" | "population" | "random", steps: 0, log: false,
    stateNames: true, districtNames: true, pincodeNames: true, statesOnDistricts: false, sizeByArea: true, minSize: 8, maxSize: 22, fixedSize: 12, sizeScale: 1, uppercase: true, districtNameZoom: 0,
    labelColor: "", basemap: false, restrict: false, zoomOnClick: true, disputed: true,
    tooltip: true, tooltipKind: "card", follow: true, offX: 14, offY: 16, popup: true, popupKind: "card",
    search: true, panel: true, legend: true, pincodes: false, backdrop: "none",
  };
  const style = (name: string, value: string | null) => { if (value) mapEl.style.setProperty(name, value); else mapEl.style.removeProperty(name); };

  // ---- content templates for the tooltip and the popup (the library accepts text or an element)
  const maxValue = () => Math.max(...Object.values(POPULATION_2011));
  const tipTemplates: Record<string, ((i: IndiaInfo) => string | HTMLElement) | undefined> = {
    card: undefined,
    name: (i) => i.pincode?.code ?? i.district?.name ?? i.state.name,
    bar: (i) => {
      const root2 = h("div", { class: "x-tip" }, h("b", { textContent: i.pincode?.code ?? i.district?.name ?? i.state.name }));
      if (i.value !== undefined) root2.append(h("div", { class: "x-bar" }, h("i", { style: `width:${Math.max(3, Math.round((i.value / maxValue()) * 100))}%` })), h("small", { textContent: num(i.value) }));
      else root2.append(h("small", { textContent: i.district ? i.state.name : `${i.state.districts.length} districts` }));
      return root2;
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

  const dataFor = (): { data?: IndiaValues; title: string } => {
    if (cfg.dataset === "population") return { data: { states: POPULATION_2011 }, title: "Population, Census 2011" };
    if (cfg.dataset === "random") {
      const rnd = seeded(7), districts: Record<string, number> = {};
      for (const s of indiaStates()) for (const d of s.districts) districts[d.code] = Math.round(rnd() ** 2 * 100);
      return { data: { districts }, title: "Sample score (random)" };
    }
    return { title: "" };
  };
  const themeObject = (): IndiaTheme => ({ extends: cfg.theme, ...(cfg.transparent ? { background: "transparent" } : {}), ...cfg.custom });
  const options = (): IndiaLayerOptions => {
    const { data, title } = dataFor();
    return {
      level: cfg.level, districtZoom: cfg.districtZoom, theme: themeObject(), disputed: cfg.disputed,
      labels: { states: cfg.stateNames, districts: cfg.districtNames, pincodes: cfg.pincodeNames, statesOnDistricts: cfg.statesOnDistricts, sizeByArea: cfg.sizeByArea, minSize: cfg.minSize, maxSize: cfg.maxSize, size: cfg.fixedSize, scale: cfg.sizeScale, uppercaseStates: cfg.uppercase, districtMinZoom: cfg.districtNameZoom, ...(cfg.labelColor ? { color: cfg.labelColor } : {}) },
      ...(data ? { data } : {}), scale: { steps: cfg.steps, scale: cfg.log ? "log" : "linear" },
      legend: cfg.legend ? { title } : false, panel: cfg.panel, search: cfg.search ? { position: "top-left" } : false,
      tooltip: cfg.tooltip ? { follow: cfg.follow, offset: [cfg.offX, cfg.offY], ...(tipTemplates[cfg.tooltipKind] ? { render: tipTemplates[cfg.tooltipKind]! } : {}), className: "x-tip-wrap" } : false,
      popup: cfg.popup ? { ...(popupTemplates[cfg.popupKind] ? { render: popupTemplates[cfg.popupKind]! } : {}), className: "x-pop-wrap" } : false,
      zoomOnClick: cfg.zoomOnClick, restrict: cfg.restrict, basemap: cfg.basemap,
      ...(cfg.pincodes ? { pincodes: { baseUrl: "/india-pincodes", minZoom: 9 } } : {}),
    };
  };

  const out = { level: h("b", { textContent: "\u2013" }), zoom: h("b", { textContent: "\u2013" }), picked: h("b", { textContent: "none" }), states: h("b"), uts: h("b"), districts: h("b"), pins: h("b", { textContent: "0" }), names: h("b") };
  const sync = () => {
    out.level.textContent = layer?.level ?? "\u2013"; out.zoom.textContent = map.view.getZoom().toFixed(1);
    out.picked.textContent = layer?.selected ? (layer.selected.pincode?.code ?? layer.selected.district?.name ?? layer.selected.state.name) : "none";
    const c = layer?.counts(); out.states.textContent = String(c?.states ?? 0); out.uts.textContent = String(c?.unionTerritories ?? 0); out.districts.textContent = String(c?.districts ?? 0); out.pins.textContent = String(c?.pincodes ?? 0); out.names.textContent = String(mapEl.querySelectorAll('.tui-india-label--district:not([hidden])').length);
  };
  const stateSel = h("select", { class: "tui-select", "aria-label": "State or union territory" }, h("option", { value: "", textContent: "All of India" }),
    h("optgroup", { label: "States" }, ...indiaStates().filter((s) => s.kind === "state").map((s) => h("option", { value: s.code, textContent: `${s.name} (${s.districts.length})` }))),
    h("optgroup", { label: "Union territories" }, ...indiaStates().filter((s) => s.kind === "ut").map((s) => h("option", { value: s.code, textContent: `${s.name} (${s.districts.length})` }))));
  const districtSel = h("select", { class: "tui-select", "aria-label": "District", disabled: true }, h("option", { value: "", textContent: "All districts" }));
  const fillDistricts = (code: string) => {
    const st = indiaStates().find((s) => s.code === code);
    districtSel.replaceChildren(h("option", { value: "", textContent: st ? `All ${st.districts.length} districts` : "All districts" }), ...(st?.districts ?? []).map((d) => h("option", { value: d.code, textContent: d.name })));
    districtSel.disabled = !st;
  };
  function create() {
    layer?.destroy();
    mapEl.dataset.indiaCustom = "1";
    layer = createIndiaLayer(map, options());
    layer.on("select", (i) => { stateSel.value = i?.state.code ?? ""; fillDistricts(i?.state.code ?? ""); districtSel.value = i?.district?.code ?? ""; sync(); });
    layer.on("levelchange", sync);
    layer.on("error", (e) => toast(e.message, "bad"));
    if (layer.unmatched.length) toast(`Unmatched keys: ${layer.unmatched.join(", ")}`, "bad");
    sync();
  }
  stateSel.onchange = () => { fillDistricts(stateSel.value); if (stateSel.value) layer?.select({ state: stateSel.value }); else layer?.reset(); };
  districtSel.onchange = () => { if (districtSel.value) layer?.select({ district: districtSel.value }); else if (stateSel.value) layer?.select({ state: stateSel.value }); };
  map.events.on("map:move", sync);

  // ---- control builders
  const range = (label: string, min: number, max: number, step: number, value: number, on: (v: number) => void, fmt = (v: number) => String(v)) => {
    const o = h("span", { class: "note val", textContent: fmt(value) });
    const input = h("input", { type: "range", min: String(min), max: String(max), step: String(step), value: String(value), "aria-label": label });
    input.oninput = () => { o.textContent = fmt(Number(input.value)); on(Number(input.value)); };
    return h("label", { class: "field" }, h("span", { class: "note", textContent: label }), h("span", { class: "rng" }, input, o));
  };
  const toggle = (label: string, initial: boolean, on: (v: boolean) => void) => { const i = h("input", { type: "checkbox", checked: initial }); i.onchange = () => on(i.checked); return sw(label, i); };
  const select = (label: string, opts: [string, string][], value: string, on: (v: string) => void) => {
    const s = h("select", { class: "tui-select", "aria-label": label }, ...opts.map(([v, t]) => h("option", { value: v, textContent: t }))); s.value = value; s.onchange = () => on(s.value);
    return h("label", { class: "field" }, h("span", { class: "note", textContent: label }), s);
  };
  const color = (label: string, initial: string, on: (v: string) => void) => { const i = h("input", { type: "color", value: initial, "aria-label": label }); i.oninput = () => on(i.value); return h("label", { class: "field" }, h("span", { class: "note", textContent: label }), i); };
  const labelRebuild = () => layer?.setLabels({ states: cfg.stateNames, districts: cfg.districtNames, pincodes: cfg.pincodeNames, statesOnDistricts: cfg.statesOnDistricts, sizeByArea: cfg.sizeByArea, minSize: cfg.minSize, maxSize: cfg.maxSize, size: cfg.fixedSize, scale: cfg.sizeScale, uppercaseStates: cfg.uppercase, districtMinZoom: cfg.districtNameZoom, ...(cfg.labelColor ? { color: cfg.labelColor } : {}) });
  const customTheme = (k: keyof IndiaTheme, v: unknown) => { (cfg.custom as Record<string, unknown>)[k] = v; layer?.setTheme(themeObject()); };
  const themeNames = Object.keys(INDIA_THEMES);
  const stepsSeg = seg([["0", "Smooth"], ["5", "5 steps"], ["7", "7 steps"]], "0", (v) => { cfg.steps = Number(v); create(); });
  const levelSeg = seg([["auto", "Auto"], ["states", "States"], ["districts", "Districts"]], "auto", (v) => { cfg.level = v as typeof cfg.level; layer?.setLevel(cfg.level); sync(); });
  const px = (v: number) => `${v}px`;
  const backdrops: Record<string, string> = { none: "", grid: "linear-gradient(#0000 23px, #8884 24px), linear-gradient(90deg, #0000 23px, #8884 24px)", gradient: "linear-gradient(135deg, #fde68a, #fca5a5 45%, #a5b4fc)" };

  const totalsRow = h("div", { class: "stats" }, stat("states", out.states), stat("union territories", out.uts), stat("districts", out.districts));

  root.append(
    card(null, note("The whole India map is one library layer. Every name, border, color, tooltip, popup and panel below is an option of that layer (or a CSS variable). Click a region to select it; the selection draws only its border.")),
    totalsRow,
    card("Where", row(stateSel), row(districtSel), note("Or use the search box on the map: states, union territories, districts, and pincodes when they are switched on."),
      row(btn("Show all of India", () => { stateSel.value = ""; fillDistricts(""); layer?.reset(); }, { cls: "sm", icon: "map" }))),
    h("div", { class: "stats" }, stat("level", out.level), stat("zoom", out.zoom), stat("selected", out.picked)),
    card("Theme", select("preset", themeNames.map((n) => [n, n]), cfg.theme, (v) => { cfg.theme = v; cfg.custom = {}; layer?.setTheme(themeObject()); }),
      toggle("Transparent map background", cfg.transparent, (v) => { cfg.transparent = v; layer?.setTheme(themeObject()); }),
      select("page behind the map", [["none", "plain"], ["grid", "grid"], ["gradient", "gradient"]], cfg.backdrop, (v) => { cfg.backdrop = v; document.body.style.backgroundImage = backdrops[v] ?? ""; document.body.style.backgroundSize = v === "grid" ? "24px 24px" : ""; }),
      note("Custom theme: any value you change here is added on top of the preset."),
      color("region fill", "#e0e7ff", (v) => customTheme("fill", v)), color("state border", "#334155", (v) => customTheme("stateStroke", v)),
      range("state border width", 0, 6, 0.1, 1.4, (v) => customTheme("stateWidth", v)), color("district border", "#64748b", (v) => customTheme("districtStroke", v)),
      range("district border width", 0, 4, 0.1, 0.6, (v) => customTheme("districtWidth", v)), color("selected border", "#4f46e5", (v) => customTheme("selected", v)),
      range("selected border width", 1, 8, 0.5, 3, (v) => customTheme("selectedWidth", v)), range("hover strength", 0.3, 1, 0.05, 0.75, (v) => customTheme("hoverOpacity", v), (v) => v.toFixed(2)),
      range("corner radius (cards)", 0, 28, 1, 12, (v) => customTheme("radius", v), px)),
    card("Chart", select("data", [["population", "State population (Census 2011)"], ["random", "District values (random sample)"], ["none", "No chart (plain map)"]], cfg.dataset, (v) => { cfg.dataset = v as typeof cfg.dataset; create(); }),
      stepsSeg, toggle("Log scale (for wide-ranging values)", cfg.log, (v) => { cfg.log = v; create(); }), toggle("Show the legend", cfg.legend, (v) => { cfg.legend = v; create(); })),
    card("Levels", levelSeg, range("Districts from zoom", 4, 9, 0.5, cfg.districtZoom, (v) => { cfg.districtZoom = v; create(); }, (v) => v.toFixed(1)),
      toggle("Pincode areas (loads files per state at zoom 9+)", cfg.pincodes, (v) => { cfg.pincodes = v; create(); if (v) toast("Zoom into a state past 9 to see pincode borders", "ok"); }),
      toggle("Strips two states both claim (disputed)", cfg.disputed, (v) => { cfg.disputed = v; create(); })),
    card("Names", toggle("State names", cfg.stateNames, (v) => { cfg.stateNames = v; labelRebuild(); }), toggle("District names", cfg.districtNames, (v) => { cfg.districtNames = v; labelRebuild(); }),
      toggle("Pincode numbers", cfg.pincodeNames, (v) => { cfg.pincodeNames = v; labelRebuild(); }), toggle("Keep state names on the district map", cfg.statesOnDistricts, (v) => { cfg.statesOnDistricts = v; labelRebuild(); }),
      toggle("Size follows the region's area", cfg.sizeByArea, (v) => { cfg.sizeByArea = v; labelRebuild(); }),
      range("smallest size", 5, 14, 1, cfg.minSize, (v) => { cfg.minSize = v; labelRebuild(); }, px), range("largest size", 12, 40, 1, cfg.maxSize, (v) => { cfg.maxSize = v; labelRebuild(); }, px),
      range("fixed size (when not by area)", 8, 24, 1, cfg.fixedSize, (v) => { cfg.fixedSize = v; labelRebuild(); }, px), range("scale all names", 0.5, 2, 0.05, cfg.sizeScale, (v) => { cfg.sizeScale = v; labelRebuild(); }, (v) => `\u00d7${v.toFixed(2)}`),
      range("district names from zoom", 0, 12, 0.5, cfg.districtNameZoom, (v) => { cfg.districtNameZoom = v; labelRebuild(); }, (v) => v.toFixed(1)),
      toggle("State names in capitals", cfg.uppercase, (v) => { cfg.uppercase = v; labelRebuild(); }), color("name color", "#1e293b", (v) => { cfg.labelColor = v; labelRebuild(); })),
    card("Tooltip", toggle("Show a tooltip on hover", cfg.tooltip, (v) => { cfg.tooltip = v; create(); }),
      select("content", [["card", "card (name, kind, value)"], ["name", "name only (text)"], ["bar", "custom element with a bar"]], cfg.tooltipKind, (v) => { cfg.tooltipKind = v; create(); }),
      toggle("Follow the pointer", cfg.follow, (v) => { cfg.follow = v; create(); }),
      range("offset x", -40, 60, 1, cfg.offX, (v) => { cfg.offX = v; create(); }, px), range("offset y", -40, 60, 1, cfg.offY, (v) => { cfg.offY = v; create(); }, px),
      note("Style it with CSS variables:"),
      color("background", "#ffffff", (v) => style("--tui-india-tip-bg", v)), color("text", "#1f2937", (v) => style("--tui-india-tip-color", v)),
      range("corner radius", 0, 24, 1, 8, (v) => style("--tui-india-tip-radius", px(v)), px), range("padding", 2, 24, 1, 10, (v) => style("--tui-india-tip-padding", px(v)), px)),
    card("Popup", toggle("Open a popup where a region is clicked", cfg.popup, (v) => { cfg.popup = v; create(); }),
      select("content", [["card", "card"], ["details", "details list with a button"], ["text", "plain text"]], cfg.popupKind, (v) => { cfg.popupKind = v; create(); }),
      color("background", "#ffffff", (v) => style("--tui-popup-bg", v)), color("text", "#1f2937", (v) => style("--tui-popup-color", v)),
      range("corner radius", 0, 28, 1, 10, (v) => style("--tui-popup-radius", px(v)), px), range("max width", 160, 420, 10, 280, (v) => style("--tui-popup-max-width", px(v)), px),
      toggle("Border and soft shadow", false, (v) => { style("--tui-popup-border", v ? "2px solid #4f46e5" : null); style("--tui-popup-shadow", v ? "0 10px 30px rgba(79,70,229,.35)" : null); })),
    card("Panel and search", toggle("Breadcrumb, totals and legend card", cfg.panel, (v) => { cfg.panel = v; create(); }), toggle("Search box (states, UTs, districts, pincodes)", cfg.search, (v) => { cfg.search = v; create(); }),
      color("card background", "#ffffff", (v) => style("--tui-india-panel-bg", v))),
    card("Behavior", toggle("Zoom to a region when clicked", cfg.zoomOnClick, (v) => { cfg.zoomOnClick = v; create(); }), toggle("Keep the view inside India", cfg.restrict, (v) => { cfg.restrict = v; if (!v) map.view.setMaxBounds(null); create(); }),
      toggle("Show the street map underneath", cfg.basemap, (v) => { cfg.basemap = v; create(); })),
    h("div", { class: "stats two" }, stat("pincode areas loaded", out.pins), stat("district names on screen", out.names)),
    note("Boundaries come from the open dataset described in the README (\u201cIndia map\u201d). Check them against official sources before using them where the exact boundary matters. Population is from Census 2011."),
  );
  let active = false;
  return {
    enter() { document.body.classList.add("india-mode"); if (!layer) create(); active = true; sync(); },
    leave() { document.body.classList.remove("india-mode"); if (!active) return; layer?.destroy(); layer = null; active = false; },
    get layer() { return layer; },
    get config() { return cfg; },
    rebuild: create,
  };
}
