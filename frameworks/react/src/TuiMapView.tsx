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
  center: LatLng;
  zoom: number;
  minZoom?: number;
  maxZoom?: number;
  theme?: "light" | "dark" | "custom";
  attributionControl?: boolean;
  /** Show the scale bar (default true). Read when the map is created. */
  scaleControl?: boolean;
  /** Keep the view inside [south, west, north, east]. Changes apply live; null removes the limit. */
  maxBounds?: LatLngBounds | null;
  /** "cooperative": the wheel zooms only with Ctrl/Cmd and one finger scrolls the page. Read when the map is created. */
  gestureHandling?: "greedy" | "cooperative";
  /** Preset name or config, added when the map is created */
  tiles?: string | TileProviderConfig;
  className?: string;
  style?: CSSProperties;
  /** Receives the controller once the map exists */
  onReady?: (controller: MapController) => void;
  onClick?: (event: MapEventMap["map:click"]) => void;
  onMove?: (event: MapEventMap["map:move"]) => void;
  onDoubleClick?: (event: MapEventMap["map:dblclick"]) => void;
  onContextMenu?: (event: MapEventMap["map:contextmenu"]) => void;
  children?: ReactNode;
}

const same = (a: LatLng, b: LatLng) => a[0] === b[0] && a[1] === b[1];

export function TuiMapView(props: TuiMapViewProps) {
  const { center, zoom, minZoom, maxZoom, theme, attributionControl, scaleControl, maxBounds, gestureHandling, tiles, className, style, children } = props;
  const host = useRef<HTMLDivElement>(null);
  const [map, setMap] = useState<TantuMap | null>(null);
  const handlers = useRef(props);
  handlers.current = props;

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
  id: string;
  position: LatLng;
  properties?: Record<string, unknown>;
  onClick?: () => void;
  children?: ReactNode;
}

export function TuiMarker({ id, position, properties, onClick, children }: TuiMarkerProps) {
  const map = useContext(MapContext);
  if (!map) throw new Error("<TuiMarker> must be used inside <TuiMapView>");
  const [element] = useState(() => document.createElement("div"));
  const [hasPopup, setHasPopup] = useState(false);
  const onClickRef = useRef(onClick);
  onClickRef.current = onClick;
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
