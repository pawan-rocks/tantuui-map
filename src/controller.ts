import type { Geometry } from "geojson";
import { MapError } from "./errors.js";
import { EventBus } from "./events.js";
import { resolveTileProvider } from "./tiles.js";
import type {
  FeatureId, FeaturePatch, FitBoundsOptions, ViewOptions, LatLng, LatLngBounds, MapController, MapEngineAdapter, MapEventMap, MapEventType,
  MapFeature, MapOptions, NewMapFeature, PopupContent, TileProviderConfig,
} from "./types.js";
import { assertBounds, assertGeometry, assertLatLng, assertMapOptions, assertZoom } from "./validate.js";

export interface CreateControllerOptions extends MapOptions {
  container: HTMLElement;
  engine: MapEngineAdapter;
  /** Tile preset name or config added right after the map is ready */
  tiles?: string | TileProviderConfig;
}

/** Framework-neutral controller. Owns the feature store, layer order and event bus. */
export function createController(options: CreateControllerOptions): MapController {
  const { container, engine, tiles, ...mapOptions } = options;
  assertMapOptions(mapOptions);
  if (mapOptions.maxBounds) assertBounds(mapOptions.maxBounds);

  const bus = new EventBus();
  const features = new Map<FeatureId, MapFeature>();
  const layerOrder: string[] = [];
  const layerVisible = new Map<string, boolean>();
  let destroyed = false;

  const now = () => Date.now();
  const emit = <K extends MapEventType>(type: K, payload: Omit<MapEventMap[K], "timestamp">) =>
    bus.emit(type, { ...payload, timestamp: now() } as MapEventMap[K]);
  const live = () => {
    if (destroyed) throw new MapError("DESTROYED", "this map was destroyed");
  };
  const get = (id: FeatureId) => {
    const f = features.get(id);
    if (!f) throw new MapError("NOT_FOUND", `no feature with id "${id}"`);
    return f;
  };
  const applyLayerOrder = () => layerOrder.forEach((id, i) => engine.setTileLayerZIndex(id, i));

  engine.mount(container, mapOptions, {
    click: (latlng) => emit("map:click", { latlng }),
    move: (center, zoom) => emit("map:move", { center, zoom }),
    zoom: (zoom) => emit("map:zoom", { zoom }),
    featureClick: (id) => emit("feature:click", { id }),
    viewChange: (center, zoom) => emit("map:viewchange", { center, zoom }),
    dblClick: (latlng) => emit("map:dblclick", { latlng }),
    contextMenu: (latlng, point, preventDefault) => emit("map:contextmenu", { latlng, point, preventDefault }),
    featureContextMenu: (id, latlng, point, preventDefault) => emit("feature:contextmenu", { id, latlng, point, preventDefault }),
    featureHover: (id) => emit("feature:hover", { id }),
    featureDrag: (id, latlng, phase) => {
      // A dropped marker becomes the new geometry, so the store, other layers and saved data all agree
      if (phase === "end") {
        const f = features.get(id);
        if (f && f.geometry.type === "Point") controller.features.update(id, { geometry: { type: "Point", coordinates: [latlng[1], latlng[0]] } });
      }
      emit(phase === "start" ? "feature:dragstart" : phase === "move" ? "feature:drag" : "feature:dragend", { id, latlng });
    },
  });

  const controller: MapController = {
    view: {
      setCenter(center: LatLng, o?: ViewOptions) { live(); assertLatLng(center, "center"); engine.setCenter(center, o); },
      setZoom(zoom: number, o?: ViewOptions) { live(); assertZoom(zoom); engine.setZoom(zoom, o); },
      setView(center: LatLng, zoom: number, o?: ViewOptions) { live(); assertLatLng(center, "center"); assertZoom(zoom); engine.setView(center, zoom, { animate: true, ...o }); },
      fitBounds(bounds: LatLngBounds, o?: FitBoundsOptions) { live(); assertBounds(bounds); engine.fitBounds(bounds, o); },
      fitPoints(points: readonly LatLng[], o?: FitBoundsOptions & { maxZoom?: number }) {
        live();
        const pts = points.filter((p) => Array.isArray(p) && Number.isFinite(p[0]) && Number.isFinite(p[1]));
        if (!pts.length) return;
        const lat = pts.map((p) => p[0]), lng = pts.map((p) => p[1]);
        const b: LatLngBounds = [Math.min(...lat), Math.min(...lng), Math.max(...lat), Math.max(...lng)];
        if (b[0] === b[2] && b[1] === b[3]) engine.setView([b[0], b[1]], o?.maxZoom ?? 16, { animate: o?.animate ?? true });
        else { assertBounds(b); engine.fitBounds(b, { padding: 60, ...o }); }
      },
      fitFeatures(ids: FeatureId | readonly FeatureId[], o?: FitBoundsOptions & { maxZoom?: number }) {
        live();
        const pts: LatLng[] = [];
        const walk = (c: unknown): void => { if (Array.isArray(c) && typeof c[0] === "number") pts.push([c[1] as number, c[0]]); else if (Array.isArray(c)) c.forEach(walk); };
        const geom = (g: Geometry): void => { if (g.type === "GeometryCollection") g.geometries.forEach(geom); else walk(g.coordinates); };
        for (const id of typeof ids === "string" ? [ids] : ids) { const f = features.get(id); if (f) geom(f.geometry); }
        controller.view.fitPoints(pts, o);
      },
      panBy(dx: number, dy: number, o?: ViewOptions) {
        live();
        if (!Number.isFinite(dx) || !Number.isFinite(dy)) throw new MapError("INVALID_OPTIONS", "panBy needs finite pixel distances");
        engine.panBy(dx, dy, o);
      },
      setMaxBounds(bounds: LatLngBounds | null) { live(); if (bounds) assertBounds(bounds); engine.setMaxBounds(bounds); },
      invalidateSize() { live(); engine.invalidateSize(); },
      getCenter: () => (live(), engine.getCenter()),
      getZoom: () => (live(), engine.getZoom()),
      getBounds: () => (live(), engine.getBounds()),
    },
    get surface() { return engine.surface ?? null; },
    features: {
      add(input: NewMapFeature) {
        live();
        if (!input || typeof input.id !== "string" || input.id === "") throw new MapError("INVALID_FEATURE", "feature id must be a non-empty string");
        if (features.has(input.id)) throw new MapError("DUPLICATE_ID", `feature "${input.id}" already exists`);
        assertGeometry(input.geometry);
        const feature: MapFeature = { ...input, properties: input.properties ?? {}, version: 1 };
        features.set(feature.id, feature);
        engine.addFeature(feature);
        emit("feature:add", { feature });
        return feature;
      },
      update(id: FeatureId, patch: FeaturePatch) {
        live();
        const before = get(id);
        if (patch.geometry) assertGeometry(patch.geometry);
        const after: MapFeature = { ...before, ...patch, id, version: before.version + 1 };
        features.set(id, after);
        engine.updateFeature(after);
        emit("feature:update", { before, after });
        return after;
      },
      remove(id: FeatureId) {
        live();
        const feature = get(id);
        features.delete(id);
        engine.removeFeature(id);
        emit("feature:remove", { feature });
      },
      get: (id: FeatureId) => features.get(id),
      list: () => [...features.values()],
      setPopup(id: FeatureId, content: PopupContent | null) { live(); get(id); engine.setPopup(id, content); },
    },
    layers: {
      addTiles(provider) {
        live();
        const config = resolveTileProvider(provider);
        if (layerVisible.has(config.id)) throw new MapError("DUPLICATE_ID", `layer "${config.id}" already exists`);
        layerOrder.push(config.id);
        layerVisible.set(config.id, true);
        engine.addTileLayer(config, layerOrder.length - 1);
        emit("layer:add", { id: config.id });
        return config.id;
      },
      setVisible(id: string, visible: boolean) {
        live();
        if (!layerVisible.has(id)) throw new MapError("NOT_FOUND", `no layer "${id}"`);
        layerVisible.set(id, visible);
        engine.setTileLayerVisible(id, visible);
        emit("layer:visibility", { id, visible });
      },
      setOrder(ids: readonly string[]) {
        live();
        const same = ids.length === layerOrder.length && new Set(ids).size === ids.length && ids.every((i) => layerVisible.has(i));
        if (!same) throw new MapError("INVALID_OPTIONS", "setOrder needs every existing layer id exactly once");
        layerOrder.splice(0, layerOrder.length, ...ids);
        applyLayerOrder();
      },
      remove(id: string) {
        live();
        if (!layerVisible.has(id)) throw new MapError("NOT_FOUND", `no layer "${id}"`);
        layerVisible.delete(id);
        layerOrder.splice(layerOrder.indexOf(id), 1);
        engine.removeTileLayer(id);
        applyLayerOrder();
        emit("layer:remove", { id });
      },
      list: () => [...layerOrder],
    },
    events: { on: (type, listener) => bus.on(type, listener) },
    get destroyed() { return destroyed; },
    destroy() {
      if (destroyed) return;
      destroyed = true;
      emit("map:destroy", {});
      features.clear();
      layerOrder.length = 0;
      layerVisible.clear();
      engine.destroy();
      bus.clear();
    },
  };

  if (tiles) controller.layers.addTiles(tiles);
  emit("map:ready", {});
  return controller;
}
