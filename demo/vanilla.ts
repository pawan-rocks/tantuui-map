import "@tantuui/maps/maps.css";
import "./shared.css";
import { createMap } from "@tantuui/maps";
import { HUBS, PROVIDERS } from "./data";
import { mountAddons } from "./addons";

const panel = document.getElementById("panel")!;
const log = document.createElement("pre");
log.className = "log";
const say = (m: string) => { log.textContent = `${new Date().toLocaleTimeString()} ${m}\n${log.textContent}`; };

let unmount = () => {};
let map = start();
function start() {
  const m = createMap({ container: "#app", center: HUBS[0]!.position, zoom: 5, tiles: "osm" });
  for (const h of HUBS) m.marker.add({ id: h.id, position: h.position, popup: { content: h.name } });
  (["map:click", "feature:click", "feature:update", "layer:add", "map:destroy"] as const).forEach((t) => m.events.on(t, (e) => say(`${t} ${JSON.stringify(e, (k, v) => (k === "timestamp" || k === "geometry" ? undefined : v))}`)));
  unmount = mountAddons(m);
  return m;
}
const btn = (label: string, fn: () => void) => { const b = document.createElement("button"); b.textContent = label; b.onclick = fn; panel.append(b); };
const sel = document.createElement("select");
sel.innerHTML = PROVIDERS.map((p) => `<option>${p}</option>`).join("");
sel.onchange = () => { for (const id of map.layers.list()) map.layers.remove(id); map.layers.addTiles(sel.value); };
panel.append(sel);
btn("Fly to Mumbai", () => map.view.setCenter(HUBS[1]!.position));
btn("Move Delhi marker", () => map.marker.move("delhi", [28.7 + Math.random() / 5, 77.1 + Math.random() / 5]));
btn("Fit all hubs", () => map.view.fitBounds([12, 72, 29, 78]));
let tilesOn = true;
btn("Toggle tiles", () => { tilesOn = !tilesOn; for (const id of map.layers.list()) map.layers.setVisible(id, tilesOn); });
btn("Destroy and recreate", () => { unmount(); map.destroy(); map = start(); });
panel.append(log);
