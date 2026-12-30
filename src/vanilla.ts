import { createController } from "./controller.js";
import { TuiMapEngine } from "./engine/tui/engine.js";
import { MapError } from "./errors.js";
import type { FeatureId, LatLng, MapController, MarkerProperties, MapEngineAdapter, MapOptions, PopupContent, TileProviderConfig } from "./types.js";
import { assertLatLng } from "./validate.js";

export interface CreateMapOptions extends MapOptions {
  /** An element or a CSS selector */
  container: HTMLElement | string;
  /** A tile layer to add at creation: a preset name ("osm", "topo", "satellite") or your own TileProviderConfig. Leave it out for a map without tiles. */
  tiles?: string | TileProviderConfig;
  /** Replace the default engine */
  engine?: MapEngineAdapter;
}

export interface MarkerInput extends Pick<MarkerProperties, "icon" | "label" | "tooltip" | "draggable" | "opacity" | "zIndex" | "animation" | "className"> {
  /** Unique id of the marker. */
  id: FeatureId;
  /** Where it is, as [latitude, longitude]. */
  position: LatLng;
  /** Content opened when the marker is clicked: text, or an element you built. */
  popup?: { content: PopupContent };
  /** Any other data to keep on the feature */
  properties?: Record<string, unknown>;
}

export interface TantuMap extends MapController {
  readonly marker: {
    add(input: MarkerInput): void;
    move(id: FeatureId, position: LatLng): void;
    remove(id: FeatureId): void;
  };
}

/** Browser only: the map needs a DOM element. Importing the package is safe on the server. */
export function createMap(options: CreateMapOptions): TantuMap {
  const { container, engine, ...rest } = options;
  const el = typeof container === "string" ? document.querySelector<HTMLElement>(container) : container;
  if (!el) throw new MapError("INVALID_OPTIONS", `map container not found: ${typeof container === "string" ? container : "(element)"}`);
  const controller = createController({ ...rest, container: el, engine: engine ?? new TuiMapEngine() });
  const marker: TantuMap["marker"] = {
    add({ id, position, popup, properties, ...look }) {
      assertLatLng(position, "marker position");
      controller.features.add({ id, geometry: { type: "Point", coordinates: [position[1], position[0]] }, properties: { ...properties, ...look } });
      if (popup) controller.features.setPopup(id, popup.content);
    },
    move(id, position) {
      assertLatLng(position, "marker position");
      controller.features.update(id, { geometry: { type: "Point", coordinates: [position[1], position[0]] } });
    },
    remove: (id) => controller.features.remove(id),
  };
  return Object.assign(Object.create(controller) as MapController, { marker });
}
