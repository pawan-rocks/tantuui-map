import type { Geometry } from "geojson";

/** [latitude, longitude] in degrees */
export type LatLng = readonly [latitude: number, longitude: number];
/** [south, west, north, east] in degrees */
export type LatLngBounds = readonly [south: number, west: number, north: number, east: number];
export type FeatureId = string;
export type Unsubscribe = () => void;
/** A point in container pixels (0,0 is the top-left of the map element) */
export interface ScreenPoint { x: number; y: number }

export interface ViewOptions {
  /** Animate the change. Off by default for programmatic calls; user gestures always animate. */
  animate?: boolean;
  /** Animation length in ms. Chosen from the distance when omitted. */
  duration?: number;
}
export interface FitBoundsOptions extends ViewOptions {
  /** Pixels kept free around the bounds */
  padding?: number;
}

export interface MapOptions {
  center: LatLng;
  zoom: number;
  minZoom?: number;
  maxZoom?: number;
  theme?: "light" | "dark" | "custom";
  attributionControl?: boolean;
  /** Show a metric scale bar (default true) */
  scaleControl?: boolean;
  /** Keep the view inside [south, west, north, east]. Panning and zooming out stop at the edge. */
  maxBounds?: LatLngBounds;
  /**
   * "greedy" (default): the wheel always zooms and one finger always pans.
   * "cooperative": for maps embedded in a scrolling page. The wheel zooms only with Ctrl/Cmd held, and one finger scrolls the page;
   * a short hint explains how to move the map.
   */
  gestureHandling?: "greedy" | "cooperative";
}

export interface MapFeature<P = Record<string, unknown>> {
  id: FeatureId;
  geometry: Geometry;
  properties: P;
  /** Starts at 1 and increases by 1 on every update */
  version: number;
  visible?: boolean;
  interactive?: boolean;
}

/** What a caller passes to features.add: version is assigned by the store */
export type NewMapFeature<P = Record<string, unknown>> = Omit<MapFeature<P>, "version" | "properties"> & {
  properties?: P;
  version?: number;
};

/**
 * Optional `properties` of a Point feature that change how its marker looks and behaves.
 * Unknown keys are kept and can be used by your own code.
 */
export interface MarkerProperties {
  /** Custom look: an image (`url`, http(s) / data:image / relative), or a badge with `emoji` or short `text`; `color` recolors the pin or badge */
  icon?: { url?: string; emoji?: string; text?: string; color?: string; size?: number; anchor?: [x: number, y: number] };
  /** Up to 3 characters drawn inside the default pin (like Google Maps marker labels) */
  label?: string;
  /** Text shown when the pointer rests on the marker (or it has keyboard focus). Never parsed as HTML. */
  tooltip?: string;
  /** The user can drag the marker; on drop the feature's geometry is updated and feature:dragend fires */
  draggable?: boolean;
  opacity?: number;
  zIndex?: number;
  /** "drop" plays the drop-in animation, "bounce" bounces until removed */
  animation?: "drop" | "bounce";
  /** Extra CSS classes for the marker element */
  className?: string;
  [key: string]: unknown;
}

export type FeaturePatch = Partial<Omit<MapFeature, "id" | "version">>;

export interface TileProviderConfig {
  id: string;
  url: string;
  attribution: string;
  maxZoom?: number;
  subdomains?: string[];
}

/** Popup content: plain text (never parsed as HTML) or a DOM element you own */
export type PopupContent = string | HTMLElement;

export interface MapEventMap {
  "map:ready": { timestamp: number };
  "map:click": { latlng: LatLng; timestamp: number };
  "map:move": { center: LatLng; zoom: number; timestamp: number };
  "map:zoom": { zoom: number; timestamp: number };
  /** Fires on every rendered frame while the view changes (drag, zoom animation). Keep listeners cheap. */
  "map:viewchange": { center: LatLng; zoom: number; timestamp: number };
  "feature:add": { feature: MapFeature; timestamp: number };
  "feature:update": { before: MapFeature; after: MapFeature; timestamp: number };
  "feature:remove": { feature: MapFeature; timestamp: number };
  "feature:click": { id: FeatureId; timestamp: number };
  "layer:add": { id: string; timestamp: number };
  "layer:remove": { id: string; timestamp: number };
  "layer:visibility": { id: string; visible: boolean; timestamp: number };
  "map:destroy": { timestamp: number };
  "map:dblclick": { latlng: LatLng; timestamp: number };
  /** Right click or long press. Call preventDefault() to suppress the browser's own menu (createContextMenu does this for you). */
  "map:contextmenu": { latlng: LatLng; point: ScreenPoint; preventDefault(): void; timestamp: number };
  "feature:contextmenu": { id: FeatureId; latlng: LatLng; point: ScreenPoint; preventDefault(): void; timestamp: number };
  /** The pointer entered a feature (id) or left it (null) */
  "feature:hover": { id: FeatureId | null; timestamp: number };
  /** A marker with properties.draggable was picked up, moved, or dropped. On drop the feature's geometry is updated. */
  "feature:dragstart": { id: FeatureId; latlng: LatLng; timestamp: number };
  "feature:drag": { id: FeatureId; latlng: LatLng; timestamp: number };
  "feature:dragend": { id: FeatureId; latlng: LatLng; timestamp: number };
}

export type MapEventType = keyof MapEventMap;

/** Events the engine reports; the controller adds timestamps and republishes them */
export interface EngineEvents {
  click(latlng: LatLng): void;
  move(center: LatLng, zoom: number): void;
  zoom(zoom: number): void;
  featureClick(id: FeatureId): void;
  viewChange(center: LatLng, zoom: number): void;
  dblClick(latlng: LatLng): void;
  contextMenu(latlng: LatLng, point: ScreenPoint, preventDefault: () => void): void;
  featureContextMenu(id: FeatureId, latlng: LatLng, point: ScreenPoint, preventDefault: () => void): void;
  featureHover(id: FeatureId | null): void;
  featureDrag(id: FeatureId, latlng: LatLng, phase: "start" | "move" | "end"): void;
}

/**
 * What an engine offers to add-ons (drawing, tracking, point layers): screen/geo conversion,
 * overlay mounting, and a way to pause map gestures. Optional because a headless engine has no screen.
 */
export interface MapSurface {
  readonly container: HTMLElement;
  getSize(): { width: number; height: number };
  latLngToPoint(latlng: LatLng): ScreenPoint;
  pointToLatLng(point: ScreenPoint): LatLng;
  /** Called after every rendered frame in which the view changed, and once when it settles */
  onViewChange(listener: () => void): Unsubscribe;
  /** Add an element above the tiles. Returns a function that removes it. */
  addOverlay(element: HTMLElement, zIndex?: number): () => void;
  /** Pause drag, wheel, pinch and double-click zoom. Returns the resume function. */
  suspendNavigation(): () => void;
}

/** The only thing the core knows about the map renderer. The built-in TuiMapEngine implements it. */
export interface MapEngineAdapter {
  readonly surface?: MapSurface;
  mount(container: HTMLElement, options: MapOptions, events: EngineEvents): void;
  destroy(): void;
  setCenter(center: LatLng, options?: ViewOptions): void;
  setZoom(zoom: number, options?: ViewOptions): void;
  setView(center: LatLng, zoom: number, options?: ViewOptions): void;
  /** Move the view by a number of screen pixels (positive x moves the map content right, i.e. the view left) */
  panBy(dx: number, dy: number, options?: ViewOptions): void;
  fitBounds(bounds: LatLngBounds, options?: FitBoundsOptions): void;
  setMaxBounds(bounds: LatLngBounds | null): void;
  invalidateSize(): void;
  getCenter(): LatLng;
  getZoom(): number;
  getBounds(): LatLngBounds;
  addTileLayer(config: TileProviderConfig, zIndex: number): void;
  removeTileLayer(id: string): void;
  setTileLayerVisible(id: string, visible: boolean): void;
  setTileLayerZIndex(id: string, zIndex: number): void;
  addFeature(feature: MapFeature): void;
  updateFeature(feature: MapFeature): void;
  removeFeature(id: FeatureId): void;
  setPopup(id: FeatureId, content: PopupContent | null): void;
}

export interface MapController {
  readonly view: {
    setCenter(center: LatLng, options?: ViewOptions): void;
    setZoom(zoom: number, options?: ViewOptions): void;
    /** Move and zoom together; animates by default (a "fly to") */
    setView(center: LatLng, zoom: number, options?: ViewOptions): void;
    /** Move the view by screen pixels */
    panBy(dx: number, dy: number, options?: ViewOptions): void;
    fitBounds(bounds: LatLngBounds, options?: FitBoundsOptions): void;
    /** Keep the view inside these bounds, or pass null to remove the limit */
    setMaxBounds(bounds: LatLngBounds | null): void;
    invalidateSize(): void;
    getCenter(): LatLng;
    getZoom(): number;
    getBounds(): LatLngBounds;
  };
  /** Screen access for add-ons. Null with an engine that has no screen. */
  readonly surface: MapSurface | null;
  readonly features: {
    add(feature: NewMapFeature): MapFeature;
    update(id: FeatureId, patch: FeaturePatch): MapFeature;
    remove(id: FeatureId): void;
    get(id: FeatureId): MapFeature | undefined;
    list(): readonly MapFeature[];
    /** Set or clear (null) the popup for a feature */
    setPopup(id: FeatureId, content: PopupContent | null): void;
  };
  readonly layers: {
    /** Add a tile layer from a preset name ("osm", "carto-light", "carto-dark") or a custom config */
    addTiles(provider: string | TileProviderConfig): string;
    setVisible(id: string, visible: boolean): void;
    setOrder(ids: readonly string[]): void;
    remove(id: string): void;
    list(): readonly string[];
  };
  readonly events: {
    on<K extends MapEventType>(type: K, listener: (event: MapEventMap[K]) => void): Unsubscribe;
  };
  readonly destroyed: boolean;
  destroy(): void;
}
