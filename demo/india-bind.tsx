// The same India map through every binding: a plain HTML element, React and Vue (Angular is shown as code). One shared state drives all three,
// so the same props give the same map everywhere.
import "@tantuui/maps/maps.css";
import "./shared.css";
import { createRoot } from "react-dom/client";
import { createApp, h as vh, reactive } from "vue";
import { TuiIndiaMap } from "@tantuui/maps/react";
import { TuiIndiaMap as VueIndiaMap } from "@tantuui/maps/vue";
import { h as dh } from "./ui";
import { INDIA_THEMES, defineIndiaElement, type IndiaInfo } from "@tantuui/maps/india";

const POP = { UP: 199812341, MH: 112374333, BR: 104099452, WB: 91276115, MP: 72626809, TN: 72147030, RJ: 68548437, KA: 61095297, GJ: 60439692, AP: 49577103, OD: 41974218, TG: 35003674, KL: 33406061, JH: 32988134, AS: 31205576, PB: 27743338, CG: 25545198, HR: 25351462, DL: 16787941, JK: 12267013, UT: 10086292 };
const state = reactive({ theme: "ocean", level: "auto", labels: true, tooltip: true, popup: true, search: true, radius: 12, picked: "none" });
const themeOf = () => ({ extends: state.theme, radius: state.radius });
const labelsOf = () => ({ states: state.labels, districts: state.labels });
const legend = { title: "Population, Census 2011" };
const pick = (i: IndiaInfo | null) => { state.picked = i ? (i.district?.name ?? i.state.name) : "none"; };
// ---- controls
const bar = document.getElementById("bar")!;
const select = (label: string, opts: string[], value: string, on: (v: string) => void) => { const s = dh("select", {}, ...opts.map((o) => dh("option", { value: o, textContent: o }))); s.value = value; s.onchange = () => on(s.value); return dh("label", {}, `${label} `, s); };
const check = (label: string, value: boolean, on: (v: boolean) => void) => { const i = dh("input", { type: "checkbox", checked: value }); i.onchange = () => on(i.checked); return dh("label", {}, i, ` ${label}`); };
const radius = dh("input", { type: "range", min: "0", max: "28", value: String(state.radius) }); radius.oninput = () => { state.radius = Number(radius.value); };
const picked = dh("b", { textContent: "none" });
bar.append(select("theme", Object.keys(INDIA_THEMES), state.theme, (v) => (state.theme = v)), select("level", ["auto", "states", "districts"], state.level, (v) => (state.level = v)),
  check("names", state.labels, (v) => (state.labels = v)), check("tooltip", state.tooltip, (v) => (state.tooltip = v)), check("popup", state.popup, (v) => (state.popup = v)), check("search", state.search, (v) => (state.search = v)),
  dh("label", {}, "corner radius ", radius), dh("span", {}, "selected: ", picked));
// ---- HTML element
defineIndiaElement();
const htmlHost = document.getElementById("html")!;
const el = document.createElement("tui-india-map") as HTMLElement & { data: unknown; options: unknown };
el.style.height = "100%"; el.data = { states: POP }; el.options = { legend };
el.addEventListener("tui-select", (e) => pick((e as CustomEvent<IndiaInfo | null>).detail));
htmlHost.append(el);
const applyHtml = () => {
  el.setAttribute("theme", state.theme); el.setAttribute("level", state.level); el.setAttribute("labels", String(state.labels)); el.setAttribute("tooltip", String(state.tooltip)); el.setAttribute("popup", String(state.popup)); el.setAttribute("search", String(state.search));
  el.style.setProperty("--tuimap-india-radius", `${state.radius}px`);
};
// ---- React
const reactRoot = createRoot(document.getElementById("react")!);
const renderReact = () => reactRoot.render(<TuiIndiaMap theme={themeOf()} level={state.level as "auto"} labels={labelsOf()} data={{ states: POP }} legend={legend} tooltip={state.tooltip} popup={state.popup} search={state.search} onSelect={pick} />);
// ---- Vue (reads `state` directly, so it follows by itself)
createApp({ render: () => vh(VueIndiaMap, { theme: themeOf(), level: state.level as "auto", labels: labelsOf(), data: { states: POP }, legend, tooltip: state.tooltip, popup: state.popup, search: state.search, onSelect: pick }) }).mount("#vue");
// ---- Angular, as code
const code = document.querySelector("#angular pre")!;
const refresh = () => {
  picked.textContent = state.picked;
  code.textContent = `<tui-india-map\n  theme="${state.theme}"\n  level="${state.level}"\n  [labels]="{ states: ${state.labels}, districts: ${state.labels} }"\n  [data]="{ states: population }"\n  [legend]="{ title: 'Population, Census 2011' }"\n  [tooltip]="${state.tooltip}"\n  [popup]="${state.popup}"\n  [search]="${state.search}"\n  (regionSelect)="onPick($event)"\n  style="height: 520px"\n/>`;
};
let queued = false;
const sync = () => { if (queued) return; queued = true; queueMicrotask(() => { queued = false; applyHtml(); renderReact(); refresh(); }); };
import { watch } from "vue";
watch(state, sync, { deep: true, immediate: true });
(window as unknown as { __bind: unknown }).__bind = { state, el };
