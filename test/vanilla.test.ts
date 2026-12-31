import { afterEach, describe, expect, it } from "vitest";
import { createMap, MapError, type TantuMap } from "../src/index.js";

let map: TantuMap | undefined;
afterEach(() => { map?.destroy(); map = undefined; document.body.innerHTML = ""; });

describe("createMap (Leaflet in jsdom)", () => {
  it("creates, adds a marker, updates it, receives events and destroys", () => {
    document.body.innerHTML = '<div id="map" style="width:400px;height:300px"></div>';
    map = createMap({ container: "#map", center: [28.6139, 77.209], zoom: 12, tiles: "osm" });
    const el = document.querySelector("#map")!;
    expect(el.querySelector(".tuimap-tile-pane")).not.toBeNull();
    const seen: string[] = [];
    map.events.on("feature:update", (e) => seen.push(`${e.before.version}->${e.after.version}`));
    map.marker.add({ id: "delhi-hub", position: [28.6139, 77.209], popup: { content: "Delhi Hub" } });
    expect(el.querySelectorAll(".tuimap-marker")).toHaveLength(1);
    map.marker.move("delhi-hub", [19.07, 72.87]);
    expect(el.querySelectorAll(".tuimap-marker")).toHaveLength(1);
    expect(seen).toEqual(["1->2"]);
    map.marker.remove("delhi-hub");
    expect(el.querySelectorAll(".tuimap-marker")).toHaveLength(0);
    map.destroy();
    expect(el.children).toHaveLength(0);
    expect(map.destroyed).toBe(true);
    expect(() => map!.marker.add({ id: "x", position: [0, 0] })).toThrow(MapError);
  });
  it("mounts and unmounts repeatedly", () => {
    for (let i = 0; i < 20; i++) {
      const el = document.createElement("div");
      document.body.append(el);
      const m = createMap({ container: el, center: [0, 0], zoom: 2, tiles: "osm" });
      m.marker.add({ id: "a", position: [1, 1] });
      m.destroy();
      expect(el.children).toHaveLength(0);
    }
  });
  it("rejects a missing container and bad marker coordinates", () => {
    expect(() => createMap({ container: "#nope", center: [0, 0], zoom: 1 })).toThrow(/container not found/);
    document.body.innerHTML = '<div id="m"></div>';
    map = createMap({ container: "#m", center: [0, 0], zoom: 1 });
    expect(() => map!.marker.add({ id: "a", position: [200, 0] })).toThrow(MapError);
  });
});
