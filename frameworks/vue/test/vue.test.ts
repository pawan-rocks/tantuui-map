import { createApp, defineComponent, h, nextTick, ref } from "vue";
import { describe, expect, it } from "vitest";
import { TuiIndiaMap, TuiMapView, TuiMarker, TuiPopup, TuiTileLayer } from "../src/index.js";

describe("Vue adapter", () => {
  it("renders map, tile layer, marker with popup; updates; unmounts cleanly", async () => {
    const host = document.createElement("div");
    document.body.append(host);
    const pos = ref<[number, number]>([28.6139, 77.209]);
    const show = ref(true);
    const App = defineComponent(() => () =>
      h(TuiMapView, { center: [28.6139, 77.209], zoom: 12 }, { default: () => [
        h(TuiTileLayer, { provider: "osm" }),
        show.value ? h(TuiMarker, { id: "delhi-hub", position: pos.value }, { default: () => h(TuiPopup, null, { default: () => "Delhi Hub" }) }) : null,
      ] }));
    const app = createApp(App);
    app.mount(host);
    await nextTick(); await nextTick();
    expect(host.querySelectorAll(".tuimap-tile-pane")).toHaveLength(1);
    expect(host.querySelectorAll(".tuimap-marker")).toHaveLength(1);
    pos.value = [19.07, 72.87];
    await nextTick();
    expect(host.querySelectorAll(".tuimap-marker")).toHaveLength(1);
    show.value = false;
    await nextTick();
    expect(host.querySelectorAll(".tuimap-marker")).toHaveLength(0);
    app.unmount();
    expect(host.innerHTML).toBe("");
  });
});

describe("Vue India map", () => {
  it("loads the layer, follows theme and data props live, reports events, and cleans up", async () => {
    const size = (name: string, v: number) => Object.defineProperty(HTMLElement.prototype, name, { configurable: true, get: () => v });
    size("clientWidth", 800); size("clientHeight", 600);
    HTMLElement.prototype.getBoundingClientRect = () => ({ left: 0, top: 0, right: 800, bottom: 600, width: 800, height: 600, x: 0, y: 0, toJSON() {} });
    const host = document.createElement("div");
    document.body.append(host);
    const theme = ref("ocean"), data = ref<Record<string, number>>({ Kerala: 1, Goa: 2 });
    const picked: (string | null)[] = [];
    const App = defineComponent(() => () => h(TuiIndiaMap, { theme: theme.value, data: { states: data.value }, states: ["Kerala", "Goa"], search: true, onSelect: (i: { state: { code: string } } | null) => picked.push(i ? i.state.code : null) }));
    const app = createApp(App);
    app.mount(host);
    for (let i = 0; i < 40 && !host.querySelector(".tuimap-india-state"); i++) await new Promise((r) => setTimeout(r, 20));
    expect(host.querySelectorAll(".tuimap-india-state")).toHaveLength(2);
    expect(host.querySelector(".tuimap-india-search-input")).not.toBeNull();
    const box = host.querySelector<HTMLElement>(".tuimap-map")!;
    expect(box.style.getPropertyValue("--tuimap-map-bg")).toBe("#ecfeff");
    theme.value = "dark"; for (let i = 0; i < 10; i++) await nextTick(); await new Promise((r) => setTimeout(r, 50));
    expect(box.style.getPropertyValue("--tuimap-map-bg")).toBe("#0b1220");
    host.querySelector('[data-id="india-s-GA"]')!.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    expect(picked).toEqual(["GA"]);
    app.unmount();
    expect(host.innerHTML).toBe("");
  });
});
