import { describe, expect, it, vi } from "vitest";
import { createController, MapError, MemoryEngine, type MapController } from "../src/core.js";

const make = (extra = {}) => {
  const engine = new MemoryEngine();
  const controller = createController({ container: document.createElement("div"), engine, center: [28.6139, 77.209], zoom: 12, ...extra });
  return { engine, controller };
};
const point = (id: string, lat = 28.6, lng = 77.2) => ({ id, geometry: { type: "Point" as const, coordinates: [lng, lat] } });

describe("options and view", () => {
  it("rejects bad options", () => {
    expect(() => make({ center: [91, 0] })).toThrow(MapError);
    expect(() => make({ center: [NaN, 0] })).toThrow(/finite/);
    expect(() => make({ zoom: -1 })).toThrow(MapError);
    expect(() => make({ minZoom: 5, maxZoom: 2 })).toThrow(/minZoom/);
  });
  it("applies view commands and validates input", () => {
    const { controller, engine } = make();
    controller.view.setCenter([10, 20]);
    controller.view.setZoom(5);
    expect(engine.center).toEqual([10, 20]);
    expect(controller.view.getZoom()).toBe(5);
    expect(() => controller.view.setCenter([0, 181])).toThrow(MapError);
    expect(() => controller.view.fitBounds([10, 0, 5, 1])).toThrow(/south/);
  });
});

describe("features", () => {
  it("adds, versions, updates, removes", () => {
    const { controller, engine } = make();
    const added = controller.features.add(point("a"));
    expect(added.version).toBe(1);
    const updated = controller.features.update("a", { properties: { name: "x" } });
    expect(updated.version).toBe(2);
    expect(engine.features.get("a")?.version).toBe(2);
    controller.features.remove("a");
    expect(controller.features.list()).toEqual([]);
    expect(engine.features.size).toBe(0);
  });
  it("rejects duplicates, unknown ids and invalid geometry", () => {
    const { controller } = make();
    controller.features.add(point("a"));
    expect(() => controller.features.add(point("a"))).toThrow(/already exists/);
    expect(() => controller.features.update("zz", {})).toThrow(/no feature/);
    expect(() => controller.features.add({ id: "b", geometry: { type: "Point", coordinates: [0, 95] } })).toThrow(MapError);
    expect(() => controller.features.add({ id: "", geometry: { type: "Point", coordinates: [0, 0] } })).toThrow(MapError);
  });
  it("cannot change id or version through a patch", () => {
    const { controller } = make();
    controller.features.add(point("a"));
    const u = controller.features.update("a", { id: "evil", version: 99 } as never);
    expect(u.id).toBe("a");
    expect(u.version).toBe(2);
  });
  it("keeps popups as text", () => {
    const { controller, engine } = make();
    controller.features.add(point("a"));
    controller.features.setPopup("a", "<img onerror=x>");
    expect(engine.popups.get("a")).toBe("<img onerror=x>");
    expect(() => controller.features.setPopup("nope", "x")).toThrow(MapError);
  });
});

describe("layers", () => {
  it("adds presets, orders, hides, removes", () => {
    const { controller, engine } = make({ tiles: "osm" });
    controller.layers.addTiles({ id: "carto-dark", url: "https://tiles.example/{z}/{x}/{y}.png", attribution: "x" });
    expect(controller.layers.list()).toEqual(["osm", "carto-dark"]);
    controller.layers.setOrder(["carto-dark", "osm"]);
    expect(engine.tiles.get("carto-dark")?.zIndex).toBe(0);
    expect(engine.tiles.get("osm")?.zIndex).toBe(1);
    controller.layers.setVisible("osm", false);
    expect(engine.tiles.get("osm")?.visible).toBe(false);
    controller.layers.remove("osm");
    expect(controller.layers.list()).toEqual(["carto-dark"]);
    expect(() => controller.layers.setOrder(["a"])).toThrow(MapError);
    expect(() => controller.layers.addTiles("nope")).toThrow(/unknown tile provider/);
    expect(() => controller.layers.addTiles({ id: "x", url: "javascript:alert(1)", attribution: "a" })).toThrow(/http/);
  });
});

describe("events and lifecycle", () => {
  it("emits typed events with timestamps and supports unsubscribe", () => {
    const { controller } = make();
    const add = vi.fn();
    const off = controller.events.on("feature:add", add);
    controller.features.add(point("a"));
    expect(add).toHaveBeenCalledOnce();
    expect(add.mock.calls[0]![0]).toMatchObject({ feature: { id: "a" }, timestamp: expect.any(Number) });
    off();
    controller.features.add(point("b"));
    expect(add).toHaveBeenCalledOnce();
  });
  it("forwards engine events and survives a throwing listener", () => {
    const { controller } = make();
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    const ok = vi.fn();
    controller.events.on("map:move", () => { throw new Error("boom"); });
    controller.events.on("map:move", ok);
    controller.view.setCenter([1, 1]);
    expect(ok).toHaveBeenCalled();
    err.mockRestore();
  });
  it("destroys once and rejects later use", () => {
    const { controller, engine } = make();
    const destroy = vi.fn();
    controller.events.on("map:destroy", destroy);
    controller.destroy();
    controller.destroy();
    expect(destroy).toHaveBeenCalledOnce();
    expect(engine.mounted).toBe(false);
    expect(controller.destroyed).toBe(true);
    expect(() => controller.features.add(point("a"))).toThrow(/destroyed/);
  });
  it("repeated mount/unmount leaves nothing behind", () => {
    for (let i = 0; i < 50; i++) {
      const { controller, engine } = make({ tiles: "osm" });
      controller.features.add(point("a"));
      controller.destroy();
      expect(engine.features.size + engine.tiles.size).toBe(0);
    }
  });
  it("core imports no framework", async () => {
    const { readFileSync, readdirSync } = await import("node:fs");
    const files = readdirSync("src", { recursive: true }).map(String).filter((f) => f.endsWith(".ts"));
    for (const f of files) expect(readFileSync(`src/${f}`, "utf8")).not.toMatch(/from "(react|vue|@angular)/);
  });
});

export type _Check = MapController;
