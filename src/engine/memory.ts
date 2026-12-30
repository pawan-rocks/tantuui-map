import type { EngineEvents, FitBoundsOptions, ViewOptions, FeatureId, LatLng, LatLngBounds, MapEngineAdapter, MapFeature, MapOptions, PopupContent, TileProviderConfig } from "../types.js";

/** Headless engine with no DOM or map library. Used for tests, SSR and contract fixtures. */
export class MemoryEngine implements MapEngineAdapter {
  center: LatLng = [0, 0];
  zoom = 0;
  mounted = false;
  readonly tiles = new Map<string, { config: TileProviderConfig; visible: boolean; zIndex: number }>();
  readonly features = new Map<FeatureId, MapFeature>();
  readonly popups = new Map<FeatureId, PopupContent>();
  events!: EngineEvents;
  mount(_container: HTMLElement, options: MapOptions, events: EngineEvents) {
    this.mounted = true;
    this.center = options.center;
    this.zoom = options.zoom;
    this.events = events;
  }
  destroy() { this.mounted = false; this.tiles.clear(); this.features.clear(); this.popups.clear(); }
  setCenter(c: LatLng, _o?: ViewOptions) { this.center = c; this.events.move(c, this.zoom); }
  setZoom(z: number, _o?: ViewOptions) { this.zoom = z; this.events.zoom(z); this.events.move(this.center, z); }
  setView(c: LatLng, z: number, _o?: ViewOptions) { this.center = c; this.zoom = z; this.events.zoom(z); this.events.move(c, z); }
  panBy(_dx: number, _dy: number, _o?: ViewOptions) {}
  setMaxBounds(_b: LatLngBounds | null) {}
  fitBounds(b: LatLngBounds, _o?: FitBoundsOptions) { this.setCenter([(b[0] + b[2]) / 2, (b[1] + b[3]) / 2]); }
  getBounds(): LatLngBounds { return [this.center[0] - 1, this.center[1] - 1, this.center[0] + 1, this.center[1] + 1]; }
  invalidateSize() {}
  getCenter() { return this.center; }
  getZoom() { return this.zoom; }
  addTileLayer(config: TileProviderConfig, zIndex: number) { this.tiles.set(config.id, { config, visible: true, zIndex }); }
  removeTileLayer(id: string) { this.tiles.delete(id); }
  setTileLayerVisible(id: string, visible: boolean) { this.tiles.get(id)!.visible = visible; }
  setTileLayerZIndex(id: string, zIndex: number) { const t = this.tiles.get(id); if (t) t.zIndex = zIndex; }
  addFeature(f: MapFeature) { this.features.set(f.id, f); }
  updateFeature(f: MapFeature) { this.features.set(f.id, f); }
  removeFeature(id: FeatureId) { this.features.delete(id); this.popups.delete(id); }
  setPopup(id: FeatureId, content: PopupContent | null) { if (content === null) this.popups.delete(id); else this.popups.set(id, content); }
}
