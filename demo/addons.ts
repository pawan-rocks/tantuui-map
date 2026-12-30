// The same add-ons in every framework page: drawing toolbar, a clustered point layer and a few moving vehicles.
import type { MapController } from "@tantuui/maps";
import { createDrawing, createDrawToolbar } from "@tantuui/maps/draw";
import { createPointLayer } from "@tantuui/maps/layers";
import { FleetSimulator, TrackingLayer, TrackingService } from "@tantuui/maps/tracking";
import { spiralPoints } from "@tantuui/maps/geo";
const CENTER: [number, number] = [28.6139, 77.209];
/** Mounts the add-ons on a map and returns the function that removes them again */
export function mountAddons(map: MapController): () => void {
  const drawing = createDrawing(map);
  const toolbar = createDrawToolbar(map, drawing, { position: "top-right" });
  const points = createPointLayer(map, { renderer: "auto", cluster: { radius: 55, maxZoom: 14 }, size: 8 });
  points.setData(spiralPoints(CENTER, 3000, 14000).map((position, i) => ({ id: `p${i}`, position, properties: { name: `Point ${i}` } })));
  const service = new TrackingService({ staleAfterMs: 0 });
  const layer = new TrackingLayer(map, service, { animationMs: 900 });
  const cars = new FleetSimulator({ center: CENTER, count: 5, spawnRadius: 1800, roamRadius: 3500, speed: [10, 14], idPrefix: "CAR" });
  service.ingestMany(cars.tick());
  cars.start((batch) => service.ingestMany(batch));
  return () => { cars.dispose(); layer.dispose(); service.dispose(); points.destroy(); toolbar.destroy(); drawing.dispose(); };
}
