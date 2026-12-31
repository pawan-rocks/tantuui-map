import { StrictMode, act } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it } from "vitest";
import { TuiIndiaMap, TuiMapView, TuiMarker, TuiPopup, TuiTileLayer } from "../src/index.js";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe("React adapter", () => {
  it("renders map, tile layer, marker with popup; updates; unmounts cleanly (Strict Mode)", async () => {
    const host = document.createElement("div");
    document.body.append(host);
    const root = createRoot(host);
    const app = (pos: [number, number], show = true) => (
      <StrictMode>
        <TuiMapView center={[28.6139, 77.209]} zoom={12}>
          <TuiTileLayer provider="osm" />
          {show && (
            <TuiMarker id="delhi-hub" position={pos}>
              <TuiPopup>Delhi Hub</TuiPopup>
            </TuiMarker>
          )}
        </TuiMapView>
      </StrictMode>
    );
    await act(async () => root.render(app([28.6139, 77.209])));
    expect(host.querySelectorAll(".tuimap-tile-pane").length).toBe(1);
    expect(host.querySelectorAll(".tuimap-marker")).toHaveLength(1);
    await act(async () => root.render(app([19.07, 72.87])));
    expect(host.querySelectorAll(".tuimap-marker")).toHaveLength(1);
    await act(async () => root.render(app([19.07, 72.87], false)));
    expect(host.querySelectorAll(".tuimap-marker")).toHaveLength(0);
    await act(async () => root.unmount());
    expect(host.innerHTML).toBe("");
  });
});

describe("React India map", () => {
  it("loads the layer, follows theme and data props live, reports events, and cleans up", async () => {
    const size = (name: string, v: number) => Object.defineProperty(HTMLElement.prototype, name, { configurable: true, get: () => v });
    size("clientWidth", 800); size("clientHeight", 600);
    HTMLElement.prototype.getBoundingClientRect = () => ({ left: 0, top: 0, right: 800, bottom: 600, width: 800, height: 600, x: 0, y: 0, toJSON() {} });
    const host = document.createElement("div");
    document.body.append(host);
    const root = createRoot(host);
    const picked: (string | null)[] = [];
    const app = (theme: string, data: Record<string, number>) => <TuiIndiaMap theme={theme} data={{ states: data }} states={["Kerala", "Goa"]} search onSelect={(i) => picked.push(i ? i.state.code : null)} />;
    await act(async () => root.render(app("ocean", { Kerala: 1, Goa: 2 })));
    for (let i = 0; i < 40 && !host.querySelector(".tuimap-india-state"); i++) await act(async () => { await new Promise((r) => setTimeout(r, 20)); });
    expect(host.querySelectorAll(".tuimap-india-state")).toHaveLength(2);
    expect(host.querySelector(".tuimap-india-search-input")).not.toBeNull();
    const box = host.querySelector<HTMLElement>(".tuimap-map")!;
    expect(box.style.getPropertyValue("--tuimap-map-bg")).toBe("#ecfeff");
    await act(async () => root.render(app("dark", { Kerala: 5, Goa: 1 })));
    expect(box.style.getPropertyValue("--tuimap-map-bg")).toBe("#0b1220");
    host.querySelector('[data-id="india-s-GA"]')!.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    expect(picked).toEqual(["GA"]);
    await act(async () => root.unmount());
    expect(host.innerHTML).toBe("");
  });
});
