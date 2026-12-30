import { createContext, useContext, useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { createMap, type LatLng, type LatLngBounds, type MapController, type MapEventMap, type TantuMap, type TileProviderConfig } from "@tantuui/maps";

const MapContext = createContext<TantuMap | null>(null);

/** The controller of the nearest <TuiMapView>. Throws outside one. */
export function useTuiMap(): MapController {
  const map = useContext(MapContext);
  if (!map) throw new Error("useTuiMap must be used inside <TuiMapView>");
  return map;
}

export interface TuiMapViewProps {
  /** Where the map is, as [latitude, longitude]. Changing it moves the map. */
  center: LatLng;
  /** Zoom level. Changing it zooms the map. */
  zoom: number;
  /** Lowest zoom (read when the map is created). */
  minZoom?: number;
  /** Highest zoom (read when the map is created). */
  maxZoom?: number;
  theme?: "light" | "dark" | "custom";
  /** Show the tile credit line (read when the map is created; default true). */
  attributionControl?: boolean;
  /** Show the scale bar (default true). Read when the map is created. */
  scaleControl?: boolean;
  /** Keep the view inside [south, west, north, east]. Changes apply live; null removes the limit. */
  maxBounds?: LatLngBounds | null;
  /** "cooperative": the wheel zooms only with Ctrl/Cmd and one finger scrolls the page. Read when the map is created. */
  gestureHandling?: "greedy" | "cooperative";
  /** Preset name or config, added when the map is created */
  tiles?: string | TileProviderConfig;
  /** CSS class of the map box (it fills its parent). */
  className?: string;
  /** Inline style of the map box (it fills its parent). */
  style?: CSSProperties;
  /** Receives the controller once the map exists */
  onReady?: (controller: MapController) => void;
  /** Called when the map is clicked. */
  onClick?: (event: MapEventMap["map:click"]) => void;
  /** Called while the map moves. */
  onMove?: (event: MapEventMap["map:move"]) => void;
  /** Called on a double click. */
  onDoubleClick?: (event: MapEventMap["map:dblclick"]) => void;
  /** Called on a right click; call `preventDefault()` to suppress the built-in menu. */
  onContextMenu?: (event: MapEventMap["map:contextmenu"]) => void;
  /** `<TuiTileLayer>`, `<TuiMarker>`, `<TuiIndiaLayer>` and your own components that use `useTuiMap()`. */
  children?: ReactNode;
}

const same = (a: LatLng, b: LatLng) => a[0] === b[0] && a[1] === b[1];

export function TuiMapView(props: TuiMapViewProps) {
  const { center, zoom, minZoom, maxZoom, theme, attributionControl, scaleControl, maxBounds, gestureHandling, tiles, className, style, children } = props;
  const host = useRef<HTMLDivElement>(null);
  const [map, setMap] = useState<TantuMap | null>(null);
  const handlers = useRef(props);
  // Keep the newest handlers for the map events (set after each render, before the effects below run)
  useEffect(() => { handlers.current = props; });

  // Created once per mount. Strict Mode runs this twice: the first map is destroyed by its cleanup.
  useEffect(() => {
    const created = createMap({ container: host.current!, center, zoom, minZoom, maxZoom, theme, attributionControl, scaleControl, maxBounds: maxBounds ?? undefined, gestureHandling, tiles });
    created.events.on("map:click", (e) => handlers.current.onClick?.(e));
    created.events.on("map:move", (e) => handlers.current.onMove?.(e));
    created.events.on("map:dblclick", (e) => handlers.current.onDoubleClick?.(e));
    created.events.on("map:contextmenu", (e) => handlers.current.onContextMenu?.(e));
    setMap(created);
    handlers.current.onReady?.(created);
    return () => {
      setMap(null);
      created.destroy();
    };
    // Creation options are read once; center and zoom are synced by the effects below
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (map && !map.destroyed && !same(map.view.getCenter(), center)) map.view.setCenter(center);
  }, [map, center[0], center[1]]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (map && !map.destroyed && map.view.getZoom() !== zoom) map.view.setZoom(zoom);
  }, [map, zoom]);

  const boundsKey = maxBounds ? maxBounds.join(",") : "";
  useEffect(() => {
    if (map && !map.destroyed) map.view.setMaxBounds(maxBounds ?? null);
  }, [map, boundsKey]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <>
      <div ref={host} className={className} style={{ width: "100%", height: "100%", minHeight: 200, ...style }} />
      {map && <MapContext.Provider value={map}>{children}</MapContext.Provider>}
    </>
  );
}

export interface TuiTileLayerProps {
  /** A preset name ("osm", "topo", "satellite") or a TileProviderConfig. */
  provider: string | TileProviderConfig;
}

export function TuiTileLayer({ provider }: TuiTileLayerProps) {
  const map = useTuiMap();
  const key = typeof provider === "string" ? provider : provider.id;
  useEffect(() => {
    if (map.destroyed) return;
    const id = map.layers.addTiles(provider);
    return () => {
      if (!map.destroyed && map.layers.list().includes(id)) map.layers.remove(id);
    };
    // Re-added only when the provider identity changes
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [map, key]);
  return null;
}

const PopupContext = createContext<{ element: HTMLElement; register: () => void } | null>(null);

export interface TuiMarkerProps {
  /** Unique id of the marker. */
  id: string;
  /** Where it is, as [latitude, longitude]. Changing it moves the marker. */
  position: LatLng;
  /** Marker properties: icon, label, tooltip, draggable, opacity, zIndex, animation, className. */
  properties?: Record<string, unknown>;
  /** Called when the marker is clicked. */
  onClick?: () => void;
  /** A `<TuiPopup>` with the popup content. */
  children?: ReactNode;
}

export function TuiMarker({ id, position, properties, onClick, children }: TuiMarkerProps) {
  const map = useContext(MapContext);
  if (!map) throw new Error("<TuiMarker> must be used inside <TuiMapView>");
  const [element] = useState(() => document.createElement("div"));
  const [hasPopup, setHasPopup] = useState(false);
  const onClickRef = useRef(onClick);
  useEffect(() => { onClickRef.current = onClick; });
  const initial = useRef({ position, properties });

  useEffect(() => {
    if (map.destroyed) return;
    map.marker.add({ id, position: initial.current.position, properties: initial.current.properties });
    const off = map.events.on("feature:click", (e) => e.id === id && onClickRef.current?.());
    return () => {
      off();
      if (!map.destroyed && map.features.get(id)) map.marker.remove(id);
    };
  }, [map, id]);

  useEffect(() => {
    if (map.destroyed) return;
    const f = map.features.get(id);
    if (f && f.geometry.type === "Point" && (f.geometry.coordinates[1] !== position[0] || f.geometry.coordinates[0] !== position[1])) map.marker.move(id, position);
  }, [map, id, position[0], position[1]]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (map.destroyed || !map.features.get(id)) return;
    map.features.setPopup(id, hasPopup ? element : null);
  }, [map, id, element, hasPopup]);

  return <PopupContext.Provider value={{ element, register: () => setHasPopup(true) }}>{children}</PopupContext.Provider>;
}

/** TuiPopup content for the enclosing <TuiMarker>. Children are rendered by React into the popup. */
export function TuiPopup({ children }: { children?: ReactNode }) {
  const ctx = useContext(PopupContext);
  if (!ctx) throw new Error("<TuiPopup> must be used inside <TuiMarker>");
  useLayoutEffect(() => ctx.register(), []); // eslint-disable-line react-hooks/exhaustive-deps
  return createPortal(children, ctx.element);
}
