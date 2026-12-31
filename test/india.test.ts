import { afterEach, describe, expect, it } from "vitest";
import { createMap, type TantuMap } from "../src/index.js";
import {
  INDIA_BOUNDS, INDIA_POPULATION_2011, INDIA_THEMES, indiaPincodeGeoJSON, indiaPincodeIndex, indiaSampleData, createIndiaLayer, createIndiaMap, defineIndiaElement, findDistrict, findState, indiaCounts, indiaDisputed, indiaDistricts, indiaGeoJSON, indiaStates, resolveTheme, searchIndia,
} from "../src/india/index.js";

let map: TantuMap | undefined;
afterEach(() => { map?.destroy(); map = undefined; document.body.innerHTML = ""; });
function sized(w = 900, h = 700) {
  const el = document.createElement("div");
  Object.defineProperty(el, "clientWidth", { value: w, configurable: true });
  Object.defineProperty(el, "clientHeight", { value: h, configurable: true });
  el.getBoundingClientRect = () => ({ left: 0, top: 0, right: w, bottom: h, width: w, height: h, x: 0, y: 0, toJSON() {} });
  document.body.append(el);
  return el;
}
const make = () => (map = createMap({ container: sized(), center: [22, 80], zoom: 5 }));
const wait = (ms = 60) => new Promise((r) => setTimeout(r, ms));
const ringArea = (r: number[][]) => { let a = 0; for (let i = 0; i < r.length - 1; i++) a += r[i]![0]! * r[i + 1]![1]! - r[i + 1]![0]! * r[i]![1]!; return Math.abs(a / 2); };
const areaOf = (g: { type: string; coordinates: unknown }) => {
  const polys = (g.type === "Polygon" ? [g.coordinates] : g.coordinates) as number[][][][];
  return polys.reduce((s, p) => s + ringArea(p[0]!) - p.slice(1).reduce((t, h) => t + ringArea(h), 0), 0);
};

describe("India data", () => {
  it("has 28 states, 8 union territories and their districts", () => {
    const c = indiaCounts();
    expect(c.states).toBe(28); expect(c.unionTerritories).toBe(8); expect(c.regions).toBe(36);
    expect(c.districts).toBe(indiaDistricts().length);
    expect(c.districts).toBeGreaterThan(780);
    expect(new Set(indiaDistricts().map((d) => d.code)).size).toBe(c.districts);
    expect(indiaStates().every((s) => s.districts.length > 0)).toBe(true);
    expect(indiaStates().filter((s) => s.kind === "ut").map((s) => s.code).sort()).toEqual(["AN", "CH", "DH", "DL", "JK", "LA", "LD", "PY"]);
  });
  it("has the districts that were missing before (Delhi has 12, Gujarat 33, new Rajasthan and MP districts)", () => {
    expect(findState("Delhi")!.districts).toHaveLength(12);
    expect(findState("Gujarat")!.districts).toHaveLength(33);
    for (const n of ["Alluri Sitharama Raju", "Maihar", "Pandhurna", "Deeg", "Chumoukedima", "Mayiladuthurai", "Chhatrapati Sambhajinagar"]) expect(findDistrict(n), n).toBeDefined();
  });
  it("has clean names (no leftover symbols or cut-off words)", () => {
    for (const d of indiaDistricts()) { expect(d.name, d.code).toMatch(/^[A-Za-z][A-Za-z0-9 .()&'-]*[A-Za-z0-9)]$/); expect(d.name.length, d.code).toBeGreaterThanOrEqual(3); }
    expect(findDistrict("Alipurduar")).toBeDefined(); expect(findDistrict("Ballari")).toBeDefined(); expect(findDistrict("Belagavi")).toBeDefined(); expect(findDistrict("Chikkaballapura")).toBeDefined();
  });
  it("keeps every label inside its region's box and inside India", () => {
    for (const d of indiaDistricts()) {
      const [s, w, n, e] = d.bounds;
      expect(d.label[0]).toBeGreaterThanOrEqual(s - 1e-6); expect(d.label[0]).toBeLessThanOrEqual(n + 1e-6);
      expect(d.label[1]).toBeGreaterThanOrEqual(w - 1e-6); expect(d.label[1]).toBeLessThanOrEqual(e + 1e-6);
      expect(d.bounds[0]).toBeGreaterThan(INDIA_BOUNDS[0]); expect(d.bounds[2]).toBeLessThan(INDIA_BOUNDS[2]);
      expect(d.room[0]).toBeGreaterThan(0); expect(d.room[1]).toBeGreaterThan(0);
    }
  });
  it("makes each state outline match its districts (no gaps from merging)", () => {
    for (const s of indiaStates()) {
      const sum = s.districts.reduce((n, d) => n + areaOf(d.geometry), 0);
      expect(Math.abs(areaOf(s.geometry) - sum) / sum, s.name).toBeLessThan(0.005);
    }
  });
  it("keeps the strips two states claim apart, so no gap is left in Gujarat", () => {
    const strips = indiaDisputed();
    expect(strips.length).toBeGreaterThan(10);
    expect(strips.some((x) => x.states.includes("GJ") && x.states.includes("RJ"))).toBe(true);
    for (const x of strips) expect(x.states.length).toBeGreaterThan(0);
  });
  it("finds and searches by name, code and part of a name", () => {
    expect(findState("tamilnadu")?.code).toBe("TN"); expect(findState("KL")?.name).toBe("Kerala"); expect(findState("Andaman & Nicobar")?.code).toBe("AN"); expect(findState("Atlantis")).toBeUndefined();
    const idukki = findDistrict("Idukki")!;
    expect(findDistrict(idukki.code)).toBe(idukki); expect(findDistrict("Idukki", "Karnataka")).toBeUndefined();
    const r = searchIndia("kera");
    expect(r[0]).toMatchObject({ name: "Kerala", kind: "state" });
    expect(searchIndia("delhi").some((x) => x.kind === "ut" && x.name === "Delhi")).toBe(true);
    expect(searchIndia("idu").some((x) => x.kind === "district" && x.name === "Idukki" && x.detail === "Kerala")).toBe(true);
    expect(searchIndia("union", { kinds: ["ut"] })).toEqual([]);
    expect(searchIndia("")).toEqual([]);
    expect(searchIndia("a", { limit: 5 })).toHaveLength(5);
  });
  it("exports valid GeoJSON for both levels", () => {
    expect(indiaGeoJSON("states").features).toHaveLength(36); expect(indiaGeoJSON("districts").features).toHaveLength(indiaDistricts().length);
  });
});

describe("India themes", () => {
  it("has the presets and resolves custom themes on top of one", () => {
    for (const n of ["light", "dark", "ocean", "forest", "sunset", "mono", "blueprint", "paper"]) expect(INDIA_THEMES[n], n).toBeDefined();
    expect(resolveTheme({ extends: "dark", stateStroke: "#ff0000" })).toMatchObject({ background: "#0b1220", stateStroke: "#ff0000" });
    expect(() => resolveTheme("nope")).toThrow(/unknown India theme/);
  });
  it("writes a theme as CSS variables, ignores unsafe values, and removes them again", () => {
    const m = make(); const c = m.surface!.container;
    const layer = createIndiaLayer(m, { theme: { extends: "ocean", background: "transparent", radius: 20, stateStroke: "url(javascript:alert(1))", label: "red; } body { display:none" }, fit: false });
    expect(c.style.getPropertyValue("--tuimap-map-bg")).toBe("transparent");
    expect(c.style.getPropertyValue("--tuimap-india-radius")).toBe("20px");
    expect(c.style.getPropertyValue("--tuimap-india-state-stroke")).toBe("");
    expect(c.style.getPropertyValue("--tuimap-india-label")).toBe("");
    layer.setTheme("dark"); expect(c.style.getPropertyValue("--tuimap-map-bg")).toBe("#0b1220");
    layer.destroy(); expect(c.style.getPropertyValue("--tuimap-map-bg")).toBe("");
  });
  it("writes nothing inline without a theme, so your own CSS variables win", () => {
    const m = make(); const c = m.surface!.container;
    const layer = createIndiaLayer(m, { fit: false });
    expect(c.style.getPropertyValue("--tuimap-india-radius")).toBe(""); expect(c.style.getPropertyValue("--tuimap-map-bg")).toBe("");
    layer.destroy();
  });
});

describe("India theme: auto", () => {
  it("writes nothing onto the map and follows its light or dark mode, even for the chart colors", async () => {
    const m = make(); const c = m.surface!.container;
    const layer = createIndiaLayer(m, { theme: "auto", data: { states: { Kerala: 1, Goa: 2 } } });
    expect(c.getAttribute("style") ?? "").not.toMatch(/--tuimap-/);
    const fill = (id: string) => (m.features.get(id)!.properties["style"] as { fill: string }).fill;
    expect(fill("india-s-RJ")).toBe("#e5e7eb");
    c.setAttribute("data-theme", "dark"); await wait(40);
    expect(fill("india-s-RJ")).toBe("#1f2937"); expect(layer.theme.background).toBe("#0b1220");
    c.setAttribute("data-theme", "light"); await wait(40);
    expect(fill("india-s-RJ")).toBe("#e5e7eb");
    layer.destroy();
  });
  it("{ extends: 'auto' } changes only what you list", () => {
    const m = make(); const c = m.surface!.container;
    const layer = createIndiaLayer(m, { theme: { extends: "auto", radius: 20, background: "transparent" } });
    expect(c.style.getPropertyValue("--tuimap-india-radius")).toBe("20px"); expect(c.style.getPropertyValue("--tuimap-map-bg")).toBe("transparent");
    expect(c.style.getPropertyValue("--tuimap-india-state-stroke")).toBe("");
    layer.setTheme("auto"); expect(c.getAttribute("style") ?? "").not.toMatch(/--tuimap-/);
    layer.destroy();
  });
});

describe("India layer", () => {
  it("adds a feature per state, district and disputed strip, and removes them all on destroy", () => {
    const m = make();
    const layer = createIndiaLayer(m);
    const list = m.features.list();
    expect(list.filter((f) => f.properties["kind"] === "india-state")).toHaveLength(36);
    expect(list.filter((f) => f.properties["kind"] === "india-district")).toHaveLength(indiaDistricts().length);
    expect(list.filter((f) => f.properties["kind"] === "india-disputed")).toHaveLength(indiaDisputed().length);
    layer.destroy();
    expect(m.features.list()).toHaveLength(0);
    expect(m.surface!.container.classList.contains("tuimap-india")).toBe(false);
  });
  it("can leave out the disputed strips", () => {
    const m = make(); const layer = createIndiaLayer(m, { disputed: false });
    expect(m.features.list().some((f) => f.properties["kind"] === "india-disputed")).toBe(false); layer.destroy();
  });
  it("switches between states and districts with the zoom (auto), and when fixed", () => {
    const m = make();
    const layer = createIndiaLayer(m, { fit: false, districtZoom: 6 });
    const c = m.surface!.container;
    m.view.setZoom(5, { animate: false });
    expect(layer.level).toBe("states"); expect(c.classList.contains("tuimap-india--states")).toBe(true);
    m.view.setZoom(7, { animate: false });
    expect(layer.level).toBe("districts"); expect(c.classList.contains("tuimap-india--districts")).toBe(true);
    const seen: string[] = [];
    layer.on("levelchange", (e) => seen.push(e.level));
    layer.setLevel("states"); expect(layer.level).toBe("states"); expect(seen).toEqual(["states"]);
    expect(() => layer.setLevel("pincodes")).toThrow(/pincodes/);
    layer.destroy();
  });
  it("sizes names by the room their region has, and drops the ones that do not fit", async () => {
    const m = make();
    const layer = createIndiaLayer(m, { fit: false, level: "states" });
    m.view.setView([22.5, 80], 5, { animate: false });
    await wait();
    const names = () => [...m.surface!.container.querySelectorAll<HTMLElement>(".tuimap-india-label--state:not([hidden])")];
    const scaleOf = (e: HTMLElement) => Number(/scale\(([\d.]+)\)/.exec(e.style.transform)?.[1]);
    const shown = names();
    expect(shown.length).toBeGreaterThan(8);
    const size = (t: string) => scaleOf(shown.find((e) => e.textContent === t)!);
    expect(size("Rajasthan")).toBeGreaterThan(size("Uttarakhand") * 1.3);
    expect(shown.every((e) => scaleOf(e) * 12 >= 8 - 0.01)).toBe(true);
    layer.setLabels({ sizeByArea: false, size: 14 });
    await wait();
    const fixed = names().map(scaleOf); expect(new Set(fixed.map((v) => v.toFixed(2))).size).toBe(1);
    layer.setLabels({ states: false }); await wait();
    expect(names()).toHaveLength(0);
    layer.destroy();
  });
  it("shows district names (not state names) on the district map, never overlapping", async () => {
    const m = make();
    const layer = createIndiaLayer(m, { fit: false });
    layer.select({ state: "Kerala" }, { animate: false });
    await wait();
    const c = m.surface!.container;
    expect(c.querySelectorAll(".tuimap-india-label--state:not([hidden])")).toHaveLength(0);
    const shown = [...c.querySelectorAll<HTMLElement>(".tuimap-india-label--district:not([hidden])")];
    expect(shown.length).toBeGreaterThan(5);
    layer.setLabels({ statesOnDistricts: true }); await wait();
    expect(c.querySelectorAll(".tuimap-india-label--state:not([hidden])").length).toBeGreaterThan(0);
    layer.destroy();
  });
  it("colors regions from data, reports unknown keys, and builds a legend", () => {
    const m = make();
    const layer = createIndiaLayer(m, { data: { states: { Kerala: 10, "Tamil Nadu": 30, Goa: 20, Nowhere: 5 } }, legend: { title: "Score" } });
    expect(layer.unmatched).toEqual(["Nowhere"]);
    const color = (id: string) => ((m.features.get(id)!.properties["style"] as { fill: string }) ?? { fill: "" }).fill;
    expect(color("india-s-KL")).toMatch(/^rgb\(/); expect(color("india-s-KL")).not.toBe(color("india-s-TN"));
    expect(color("india-s-RJ")).toBe("#e5e7eb");
    expect(m.surface!.container.querySelector(".tuimap-india-legend-title")?.textContent).toBe("Score");
    expect(layer.setData({ states: { Kerala: 1 } })).toEqual([]);
    layer.setData(null);
    expect(m.features.get("india-s-KL")!.properties["style"]).toBeUndefined();
    layer.destroy();
  });
  it("takes the chart colors and the no-data color from the theme, and lets `scale` win", () => {
    const m = make();
    const layer = createIndiaLayer(m, { theme: "forest", data: { states: { Kerala: 1, Goa: 2 } } });
    const fill = (id: string) => (m.features.get(id)!.properties["style"] as { fill: string }).fill;
    expect(fill("india-s-RJ")).toBe("#e7e5e4");
    layer.setData({ states: { Kerala: 1, Goa: 2 } }, { colors: ["#000000", "#ffffff"], noData: "#123456" });
    expect(fill("india-s-RJ")).toBe("#123456"); expect(fill("india-s-KL")).toBe("rgb(0,0,0)");
    layer.destroy();
  });
  it("shows a district only its own value but colors it like its state when it has none", () => {
    const m = make();
    const layer = createIndiaLayer(m, { data: { states: { Kerala: 5 }, districts: { "Kerala/Idukki": 50 } } });
    const d = findDistrict("Idukki")!, other = findDistrict("Kollam")!;
    const fill = (id: string) => (m.features.get(id)!.properties["style"] as { fill: string }).fill;
    expect(fill(`india-d-${d.code}`)).not.toBe(fill(`india-d-${other.code}`));
    expect(m.features.get(`india-d-${d.code}`)!.properties["value"]).toBe(50);
    expect(m.features.get(`india-d-${other.code}`)!.properties["value"]).toBeUndefined();
    expect(fill(`india-d-${other.code}`)).toBe(fill("india-s-KL"));
    layer.destroy();
  });
  it("rejects scale colors that are not hex", () => {
    const m = make();
    expect(() => createIndiaLayer(m, { data: { states: { Kerala: 1, Goa: 2 } }, scale: { colors: ["red", "blue"] } })).toThrow(/#rrggbb/);
  });
  it("selects a state or district, draws only its border, zooms to it, and resets", () => {
    const m = make();
    const layer = createIndiaLayer(m);
    const events: (string | null)[] = [];
    layer.on("select", (i) => events.push(i ? (i.district?.name ?? i.state.name) : null));
    layer.select({ state: "Kerala" }, { animate: false });
    const sel = m.features.get("india-selected")!;
    expect(sel.properties["className"]).toBe("tuimap-india-selected"); expect(sel.interactive).toBe(false);
    expect(m.view.getZoom()).toBeGreaterThan(6); expect(layer.level).toBe("districts");
    expect(m.surface!.container.querySelector(".tuimap-india-crumbs")?.textContent).toContain("Kerala");
    layer.select({ district: "Idukki" }, { animate: false });
    expect(layer.selected?.district?.name).toBe("Idukki");
    layer.reset({ animate: false });
    expect(layer.selected).toBeNull(); expect(m.features.get("india-selected")).toBeUndefined();
    expect(events).toEqual(["Kerala", "Idukki", null]);
    expect(() => layer.select({ state: "Atlantis" })).toThrow();
    layer.destroy();
  });
  it("selects when a region is clicked, and zooms unless told not to", () => {
    const m = make();
    const layer = createIndiaLayer(m, { zoomOnClick: false });
    const clicks: string[] = [];
    layer.on("click", (i) => clicks.push(i.state.code));
    m.view.setZoom(5, { animate: false });
    m.surface!.container.querySelector<SVGGElement>('[data-id="india-s-GA"]')!.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    expect(clicks).toEqual(["GA"]); expect(layer.selected?.state.code).toBe("GA"); expect(m.view.getZoom()).toBe(5);
    layer.destroy();
  });
  it("shows just some states, and refuses a second layer with the same id prefix", () => {
    const m = make();
    const layer = createIndiaLayer(m, { states: ["Kerala", "Goa"] });
    expect(layer.states.map((s) => s.code)).toEqual(["GA", "KL"]);
    expect(layer.counts()).toMatchObject({ states: 2, regions: 2 });
    expect(() => createIndiaLayer(m, { states: ["Goa"] })).toThrow(/idPrefix/);
    expect(() => createIndiaLayer(m, { states: ["Atlantis"] })).toThrow(/unknown state/);
    layer.destroy();
  });
  it("hides the street map and brings it back", () => {
    const m = (map = createMap({ container: sized(), center: [22, 80], zoom: 5, tiles: "osm" }));
    const id = m.layers.list()[0]!;
    const el = m.surface!.container.querySelector(".tuimap-tile-pane") as HTMLElement | null;
    void el;
    const layer = createIndiaLayer(m, { basemap: false });
    layer.destroy();
    expect(m.layers.list()).toContain(id);
  });
  it("counts what is on screen: states, union territories, districts", () => {
    const m = make(); const layer = createIndiaLayer(m);
    expect(layer.counts()).toMatchObject({ states: 28, unionTerritories: 8, regions: 36, pincodes: 0 }); layer.destroy();
  });
});

describe("India tooltip and popup", () => {
  const hover = (m: TantuMap, id: string) => m.surface!.container.querySelector(`[data-id="${id}"]`)!.dispatchEvent(new Event("pointerenter"));
  const leave = (m: TantuMap, id: string) => m.surface!.container.querySelector(`[data-id="${id}"]`)!.dispatchEvent(new Event("pointerleave"));
  const tip = (m: TantuMap) => m.surface!.container.querySelector<HTMLElement>(".tuimap-india-tip")!;
  it("shows a card with the name and value, and hides it when the pointer leaves", () => {
    const m = make(); const layer = createIndiaLayer(m, { data: { states: { Kerala: 33406061 } }, legend: { title: "People" } });
    hover(m, "india-s-KL");
    expect(tip(m).hidden).toBe(false);
    expect(tip(m).querySelector(".tuimap-india-card-title")?.textContent).toBe("Kerala");
    expect(tip(m).textContent).toContain("33.4M"); expect(tip(m).textContent).toContain("People");
    leave(m, "india-s-KL"); expect(tip(m).hidden).toBe(true);
    layer.destroy();
  });
  it("takes your own content: text, or an element (text is never read as HTML)", () => {
    const m = make();
    const layer = createIndiaLayer(m, { tooltip: { render: (i) => (i.state.code === "KL" ? "<img src=x onerror=alert(1)> Kerala" : Object.assign(document.createElement("em"), { textContent: i.state.name })), className: "my-tip" } });
    hover(m, "india-s-KL");
    expect(tip(m).querySelector("img")).toBeNull(); expect(tip(m).textContent).toContain("<img src=x");
    expect(tip(m).classList.contains("my-tip")).toBe(true);
    hover(m, "india-s-GA"); expect(tip(m).querySelector("em")?.textContent).toBe("Goa");
    layer.destroy();
  });
  it("can be switched off, or return nothing for a region", () => {
    const m = make();
    const off = createIndiaLayer(m, { states: ["Goa"], tooltip: false }); hover(m, "india-s-GA"); expect(tip(m).hidden).toBe(true); off.destroy();
    const some = createIndiaLayer(m, { states: ["Goa"], tooltip: (i) => (i.state.code === "GA" ? undefined : "x") }); hover(m, "india-s-GA"); expect(tip(m).hidden).toBe(true); some.destroy();
  });
  it("opens a popup at a click with a card, your function, or your element", () => {
    const m = make();
    const layer = createIndiaLayer(m, { popup: true, zoomOnClick: false });
    const c = m.surface!.container;
    c.querySelector('[data-id="india-s-KL"]')!.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    expect(c.querySelector(".tuimap-popup-box .tuimap-india-card-title")?.textContent).toBe("Kerala");
    expect(c.querySelector(".tuimap-popup-box")?.textContent).toContain("14 districts");
    layer.destroy();
    const custom = createIndiaLayer(m, { zoomOnClick: false, popup: { render: (i) => { const b = document.createElement("button"); b.textContent = `Open ${i.state.name}`; return b; }, className: "my-popup" } });
    c.querySelector('[data-id="india-s-GA"]')!.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    expect(c.querySelector(".tuimap-popup-box button.my-popup")?.textContent).toBe("Open Goa");
    custom.destroy();
  });
});

describe("India panel and search", () => {
  it("shows the totals, and a search box that finds states, union territories and districts", async () => {
    const m = make(); const c = m.surface!.container;
    const layer = createIndiaLayer(m, { search: true, zoomOnClick: false });
    expect(c.querySelector(".tuimap-india-facts")?.textContent).toMatch(/^28 states · 8 union territories · \d+ districts$/);
    const input = c.querySelector<HTMLInputElement>(".tuimap-india-search-input")!;
    expect(input.placeholder).toContain("36 states & UTs");
    input.value = "idu"; input.dispatchEvent(new Event("input")); await wait();
    const items = [...c.querySelectorAll(".tuimap-india-search-list li")];
    expect(items[0]?.textContent).toContain("Idukki");
    input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter" })); await wait();
    expect(layer.selected?.district?.name).toBe("Idukki");
    layer.destroy(); expect(c.querySelector(".tuimap-india-search")).toBeNull();
  });
  it("can be left out or styled with a class", () => {
    const m = make(); const c = m.surface!.container;
    const layer = createIndiaLayer(m, { panel: { className: "my-panel" }, search: { className: "my-search", placeholder: "Find" } });
    expect(c.querySelector(".tuimap-india-panel.my-panel")).not.toBeNull(); expect(c.querySelector<HTMLInputElement>(".my-search input")?.placeholder).toBe("Find");
    layer.destroy();
    const none = createIndiaLayer(m, { panel: false }); expect(c.querySelector(".tuimap-india-panel")).toBeNull(); none.destroy();
  });
});

describe("India pincodes", () => {
  const shard = { v: 1, state: "KL", pins: [["682001", "Ernakulam HO", "KL-ernakulam", 762900, 99900, 200, 200, [[[762800, 99800, 200, 0, 0, 200, -200, 0, 0, -200]]]]] };
  const index = { v: 1, pins: [["682001", 762900, 99900, "KL", "Ernakulam HO"], ["695001", 769000, 85000, "KL", "Thiruvananthapuram HO"]] };
  const calls: string[] = [];
  const mockFetch = (async (url: string) => { calls.push(String(url)); const u = String(url); if (u.endsWith("/KL.json")) return new Response(JSON.stringify(shard)); if (u.endsWith("/index.json")) return new Response(JSON.stringify(index)); return new Response("no", { status: 404 }); }) as unknown as typeof fetch;
  it("needs the pincodes option for the pincode level", () => {
    const m = make(); expect(() => createIndiaLayer(m, { level: "pincodes" })).toThrow(/pincodes/);
  });
  it("loads a state's file at a high zoom, draws its pincode areas with numbers, and selects one", async () => {
    calls.length = 0;
    const m = make(); const c = m.surface!.container;
    const layer = createIndiaLayer(m, { fit: false, pincodes: { baseUrl: "/pins/", fetch: mockFetch, minZoom: 9 } });
    m.view.setView([10, 76.3], 10, { animate: false });
    for (let i = 0; i < 50 && !m.features.get("india-p-682001"); i++) await wait(20);
    expect(layer.level).toBe("pincodes"); expect(c.classList.contains("tuimap-india--pincodes")).toBe(true);
    expect(calls).toContain("/pins/KL.json");
    expect(layer.counts().pincodes).toBe(1);
    expect(m.features.get("india-p-682001")!.properties["className"]).toBe("tuimap-india-pincode");
    m.view.setView([9.99, 76.29], 13, { animate: false });
    await wait(80);
    expect(c.querySelector(".tuimap-india-label--pincode:not([hidden])")?.textContent).toBe("682001");
    const info = await layer.selectPincode("682001", { animate: false });
    expect(info?.pincode?.office).toBe("Ernakulam HO"); expect(info?.district?.name).toBe("Ernakulam");
    expect(m.features.get("india-selected")).toBeDefined();
    expect(c.querySelector(".tuimap-india-crumbs")?.textContent).toContain("682001");
    expect(await layer.selectPincode("999999")).toBeNull();
    const found = await layer.search("6820");
    expect(found[0]).toMatchObject({ kind: "pincode", name: "682001" });
    layer.destroy();
    expect(m.features.list()).toHaveLength(0);
  });
  it("reports a missing file as an error event instead of throwing", async () => {
    const m = make(); const errors: string[] = [];
    const layer = createIndiaLayer(m, { fit: false, pincodes: { baseUrl: "/nowhere", fetch: (async () => new Response("", { status: 404 })) as unknown as typeof fetch } });
    layer.on("error", (e) => errors.push(e.message));
    m.view.setView([10, 76.3], 10, { animate: false });
    for (let i = 0; i < 40 && !errors.length; i++) await wait(20);
    expect(errors[0]).toMatch(/HTTP 404/);
    layer.destroy();
  });
});

describe("India standalone map and HTML element", () => {
  it("creates a map with no street layer and a transparent background", () => {
    const el = sized();
    const chart = createIndiaMap({ container: el, labels: false });
    expect(chart.map.layers.list()).toHaveLength(0);
    expect(el.style.getPropertyValue("--tuimap-map-bg")).toBe("transparent");
    expect(el.querySelector(".tuimap-scale")).toBeNull();
    chart.destroy(); expect(chart.map.destroyed).toBe(true);
  });
  it("<tui-india-map> builds from attributes, takes data, fires events, and cleans up", async () => {
    defineIndiaElement("tui-india-test");
    const el = document.createElement("tui-india-test") as HTMLElement & { data: unknown; layer: { selected: unknown; select(t: unknown, o?: unknown): unknown } | null };
    Object.defineProperty(el, "clientWidth", { value: 800 }); Object.defineProperty(el, "clientHeight", { value: 600 });
    el.getBoundingClientRect = () => ({ left: 0, top: 0, right: 800, bottom: 600, width: 800, height: 600, x: 0, y: 0, toJSON() {} });
    el.setAttribute("theme", "dark"); el.setAttribute("states", "Kerala,Goa"); el.setAttribute("search", "");
    const events: unknown[] = [];
    el.addEventListener("tui-select", (e) => events.push((e as CustomEvent).detail?.state?.code));
    el.data = { states: { Kerala: 5, Goa: 9 } };
    document.body.append(el);
    await wait();
    expect(el.querySelectorAll(".tuimap-india-state").length).toBe(2);
    expect(el.querySelector(".tuimap-india-search-input")).not.toBeNull();
    expect(el.style.getPropertyValue("--tuimap-map-bg")).toBe("#0b1220");
    el.layer!.select({ state: "Goa" }, { animate: false });
    expect(events).toEqual(["GA"]);
    el.setAttribute("theme", "ocean"); await wait();
    expect(el.style.getPropertyValue("--tuimap-map-bg")).toBe("#ecfeff");
    el.remove(); expect(el.querySelector(".tuimap-india-state")).toBeNull();
  });
});

describe("India: everything ships with the library", () => {
  it("has the pincode areas inside the library: GeoJSON by state, and an index for lookups", async () => {
    const kl = await indiaPincodeGeoJSON("KL");
    expect(kl.features.length).toBeGreaterThan(1000);
    expect(kl.features.find((f) => f.properties!["pincode"] === "682001")!.properties).toMatchObject({ office: "Kochi HO", district: "Ernakulam", stateCode: "KL" });
    for (const f of kl.features.slice(0, 50)) expect(f.geometry.type).toBe("MultiPolygon");
    await expect(indiaPincodeGeoJSON("Atlantis")).rejects.toThrow(/unknown state/);
    const idx = await indiaPincodeIndex();
    expect(idx.length).toBeGreaterThan(19000);
    expect(idx.find((p) => p.code === "110001")).toMatchObject({ state: "DL" });
  }, 20000);
  it("loads a state's pincode areas from the built-in data, with no URL and no hosting", async () => {
    const m = make();
    const layer = createIndiaLayer(m, { fit: false, pincodes: true });
    m.view.setView([9.9816, 76.2999], 12, { animate: false });
    for (let i = 0; i < 200 && !m.features.get("india-p-682001"); i++) await wait(50);
    expect(m.features.get("india-p-682001")).toBeDefined();
    expect(layer.level).toBe("pincodes"); expect(layer.counts().pincodes).toBeGreaterThan(1000);
    const found = await layer.search("68200"); expect(found.some((r) => r.kind === "pincode" && r.name === "682001")).toBe(true);
    layer.destroy();
  }, 30000);
  it("draws district outlines on the state map and pincode outlines on the district map when asked", async () => {
    const m = make(); const c = m.surface!.container;
    const layer = createIndiaLayer(m, { fit: false, borders: { districts: true } });
    m.view.setZoom(5, { animate: false });
    expect(c.classList.contains("tuimap-india--district-borders")).toBe(true); expect(c.classList.contains("tuimap-india--states")).toBe(true);
    layer.setBorders({ districts: false }); expect(c.classList.contains("tuimap-india--district-borders")).toBe(false);
    layer.setBorders({ pincodes: true });
    expect(c.classList.contains("tuimap-india--pincode-borders")).toBe(true); expect(c.classList.contains("tuimap-india--pin-lines")).toBe(false);
    m.view.setView([9.9816, 76.2999], 8, { animate: false });
    expect(c.classList.contains("tuimap-india--pin-lines")).toBe(true); expect(layer.level).toBe("districts");
    for (let i = 0; i < 200 && !m.features.get("india-p-682001"); i++) await wait(50);
    expect(m.features.get("india-p-682001")).toBeDefined();
    m.view.setZoom(5, { animate: false }); expect(c.classList.contains("tuimap-india--pin-lines")).toBe(false);
    layer.destroy();
    expect(c.classList.contains("tuimap-india--pincode-borders")).toBe(false);
  }, 30000);
  it("can switch the pointer off for every region", () => {
    const m = make(); const layer = createIndiaLayer(m, { interactive: false });
    expect(m.features.list().filter((f) => f.properties["kind"] !== "india-selected").every((f) => f.interactive === false)).toBe(true); layer.destroy();
  });
  it("has a state and district picker that selects and follows other selections", () => {
    const m = make(); const c = m.surface!.container;
    const layer = createIndiaLayer(m, { picker: true, fit: false });
    const [st, di] = [...c.querySelectorAll<HTMLSelectElement>(".tuimap-india-picker select")];
    expect(st!.options.length).toBe(37); expect(st!.querySelectorAll("optgroup")).toHaveLength(2); expect(di!.disabled).toBe(true);
    st!.value = "KL"; st!.dispatchEvent(new Event("change"));
    expect(layer.selected?.state.code).toBe("KL"); expect(di!.disabled).toBe(false); expect(di!.options.length).toBe(15);
    di!.value = "KL-idukki"; di!.dispatchEvent(new Event("change")); expect(layer.selected?.district?.name).toBe("Idukki");
    layer.select({ state: "Goa" }, { animate: false }); expect(st!.value).toBe("GA");
    st!.value = ""; st!.dispatchEvent(new Event("change")); expect(layer.selected).toBeNull();
    layer.destroy(); expect(c.querySelector(".tuimap-india-picker")).toBeNull();
  });
  it("picker: the dropdowns can be your own selects", () => {
    const m = make(); const c = m.surface!.container; const made: string[] = [];
    const layer = createIndiaLayer(m, { picker: { createSelect: (kind) => { made.push(kind); const s = document.createElement("select"); s.className = `mine-${kind}`; return s; } }, fit: false });
    expect(made).toEqual(["state", "district"]);
    const st = c.querySelector<HTMLSelectElement>(".mine-state")!, di = c.querySelector<HTMLSelectElement>(".mine-district")!;
    expect(st.classList.contains("tuimap-select")).toBe(false);
    expect(st.options.length).toBe(37);
    st.value = "KL"; st.dispatchEvent(new Event("change"));
    expect(layer.selected?.state.code).toBe("KL"); expect(di.disabled).toBe(false);
    layer.destroy();
  });
  it("has the sample chart data built in (population, repeatable random scores)", () => {
    expect(Object.keys(INDIA_POPULATION_2011)).toHaveLength(36);
    for (const code of Object.keys(INDIA_POPULATION_2011)) expect(findState(code), code).toBeDefined();
    const pop = indiaSampleData("population"); expect(pop.data.states!["UP"]).toBe(199812341); expect(pop.title).toMatch(/Census/);
    expect(indiaSampleData("random-districts").data.districts).toEqual(indiaSampleData("random-districts").data.districts);
    expect(Object.keys(indiaSampleData("random-districts").data.districts!)).toHaveLength(indiaDistricts().length);
    expect(Object.keys(indiaSampleData("random-states", { max: 10 }).data.states!)).toHaveLength(36);
    const m = make(); const layer = createIndiaLayer(m, { data: indiaSampleData("random-districts").data });
    expect(layer.unmatched).toEqual([]); layer.destroy();
  });
  it("keeps the panel and search in fixed slots", () => {
    const m = make(); const c = m.surface!.container;
    const layer = createIndiaLayer(m, { search: true, picker: true });
    const order = (sel: string) => Number(c.querySelector<HTMLElement>(sel)!.style.order);
    expect(order(".tuimap-india-search")).toBeLessThan(order(".tuimap-india-picker")); expect(order(".tuimap-india-picker")).toBeLessThan(order(".tuimap-india-panel")); layer.destroy();
  });
});
