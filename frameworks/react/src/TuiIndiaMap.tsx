import { useEffect, useRef, useState, type CSSProperties } from "react";
import type { IndiaInfo, IndiaLayer, IndiaLayerOptions } from "@tantuui/maps/india";
import type { TileProviderConfig } from "@tantuui/maps";
import { TuiMapView, useTuiMap } from "./TuiMapView.js";

export interface TuiIndiaLayerProps extends IndiaLayerOptions {
  /** Called with the layer once it has loaded. */
  onReady?: (layer: IndiaLayer) => void;
  /** Called when a region is selected, or with null when the selection is cleared. */
  onSelect?: (info: IndiaInfo | null) => void;
  /** Called when a region is clicked. */
  onClick?: (info: IndiaInfo) => void;
  /** Called when the pointer enters a region, or with null when it leaves. */
  onHover?: (info: IndiaInfo | null) => void;
  /** Called when the map switches between states, districts and pincodes. */
  onLevelChange?: (level: "states" | "districts" | "pincodes") => void;
  /** Called with a message when something fails to load. */
  onError?: (message: string) => void;
}
/**
 * The India layer inside a <TuiMapView>. The boundary data loads on first use, as its own chunk.
 * `data`, `theme`, `labels` and `level` update the layer live. Other options (and function options such as `tooltip`) are read when the layer is created;
 * changing a plain-value option creates the layer again.
 */
export function TuiIndiaLayer(props: TuiIndiaLayerProps) {
  const map = useTuiMap();
  const [layer, setLayer] = useState<IndiaLayer | null>(null);
  const latest = useRef(props);
  // Keep the newest props for the event handlers (set after each render, before the layer effects below run)
  useEffect(() => { latest.current = props; });
  const { data, theme, labels, level, onReady, onSelect, onClick, onHover, onLevelChange, onError, ...rest } = props;
  void onReady; void onSelect; void onClick; void onHover; void onLevelChange; void onError;
  const key = JSON.stringify(rest, (_k, v) => (typeof v === "function" ? "[fn]" : v));
  useEffect(() => {
    let dead = false;
    let created: IndiaLayer | null = null;
    void import("@tantuui/maps/india").then(({ createIndiaLayer }) => {
      if (dead || map.destroyed) return;
      const { onReady: ready, onSelect: sel, onClick: click, onHover: hover, onLevelChange: lvl, onError: err, ...options } = latest.current;
      created = createIndiaLayer(map, options);
      created.on("select", (i) => latest.current.onSelect?.(i));
      created.on("click", (i) => latest.current.onClick?.(i));
      created.on("hover", (i) => latest.current.onHover?.(i));
      created.on("levelchange", (e) => latest.current.onLevelChange?.(e.level));
      created.on("error", (e) => latest.current.onError?.(e.message));
      void ready; void sel; void click; void hover; void lvl; void err;
      setLayer(created);
      latest.current.onReady?.(created);
    });
    return () => { dead = true; created?.destroy(); setLayer(null); };
  }, [map, key]);
  useEffect(() => { if (layer) layer.setData(data ?? null); }, [layer, JSON.stringify(data)]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (layer && theme !== undefined) layer.setTheme(theme); }, [layer, JSON.stringify(theme)]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (layer && labels !== undefined) layer.setLabels(labels); }, [layer, JSON.stringify(labels)]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (layer && level !== undefined) layer.setLevel(level); }, [layer, level]);
  return null;
}
export interface TuiIndiaMapProps extends TuiIndiaLayerProps {
  /** CSS class of the map box. */
  className?: string;
  /** Inline style of the map box (it fills its parent). */
  style?: CSSProperties;
  /** A street map under the regions. Default: none (a plain chart on your page). */
  tiles?: string | TileProviderConfig;
  /** Starting center (default [22.5, 80]). */
  center?: [number, number];
  /** Starting zoom (default 4.5). */
  zoom?: number;
  /** Lowest zoom (default 3). */
  minZoom?: number;
  /** Highest zoom (default 19). */
  maxZoom?: number;
}
/** A complete India map: a map with no street layer and the India layer on it. Size it with `className` or `style` (it fills its parent). */
export function TuiIndiaMap({ className, style, tiles, center = [22.5, 80], zoom = 4.5, minZoom = 3, maxZoom = 19, ...layer }: TuiIndiaMapProps) {
  return (
    <TuiMapView center={center} zoom={zoom} minZoom={minZoom} maxZoom={maxZoom} theme="custom" attributionControl={Boolean(tiles)} scaleControl={Boolean(tiles)} tiles={tiles} className={className} style={style}>
      <TuiIndiaLayer {...layer} />
    </TuiMapView>
  );
}
