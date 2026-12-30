// The same add-ons in every framework page: drawing toolbar, a clustered point layer and a few moving vehicles.
import type { MapController } from "@tantuui/maps";
import { createDrawing, createDrawToolbar } from "@tantuui/maps/draw";
import { createPointLayer } from "@tantuui/maps/layers";
import { TrackingLayer, TrackingService } from "@tantuui/maps/tracking";
import { destination } from "@tantuui/maps/geo";

/** Mounts the add-ons on a map and returns the function that removes them again */
export function mountAddons(map: MapController): () => void {
  const drawing = createDrawing(map);
  const toolbar = createDrawToolbar(map, drawing, { position: "top-right" });

  const points = createPointLayer(map, { renderer: "auto", cluster: { radius: 55, maxZoom: 14 }, size: 8 });
  points.setData(Array.from({ length: 3000 }, (_, i) => ({ id: `p${i}`, position: destination([28.6139, 77.209], (i * 137.5) % 360, Math.sqrt(i) * 260), properties: { name: `Point ${i}` } })));

  const service = new TrackingService({ staleAfterMs: 0 });
  const layer = new TrackingLayer(map, service, { animationMs: 900 });
  const cars = Array.from({ length: 5 }, (_, i) => ({ id: `CAR-${i + 1}`, at: destination([28.6139, 77.209], i * 72, 1800), heading: i * 72 + 90 }));
  const tick = () => {
    const now = Date.now();
    for (const c of cars) {
      c.heading = (c.heading + 6 + Math.random() * 4) % 360;
      c.at = destination(c.at, c.heading, 120);
      service.ingest({ id: c.id, latitude: c.at[0], longitude: c.at[1], heading: c.heading, speed: 12, timestamp: now });
    }
  };
  tick();
  const timer = setInterval(tick, 1000);

  return () => { clearInterval(timer); layer.dispose(); service.dispose(); points.destroy(); toolbar.destroy(); drawing.dispose(); };
}
