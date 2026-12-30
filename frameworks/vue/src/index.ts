// Vue 3 bindings: <TuiMapView>, <TuiTileLayer>, <TuiMarker>, <TuiPopup>, useTuiMap(). Browser only (the map needs a DOM element):
// in Nuxt, wrap the map in <ClientOnly>.
import { defineComponent, h, inject, onBeforeUnmount, onMounted, provide, shallowRef, Teleport, watch, type InjectionKey, type PropType, type ShallowRef } from "vue";
import type { IndiaInfo, IndiaLayer, IndiaLayerOptions } from "@tantuui/maps/india";
import { createMap, type LatLng, type LatLngBounds, type MapController, type TantuMap, type TileProviderConfig } from "@tantuui/maps";

const MAP_KEY: InjectionKey<ShallowRef<TantuMap | null>> = Symbol("tantuui-map");
const POPUP_KEY: InjectionKey<{ element: HTMLElement; register: () => void }> = Symbol("tantuui-popup");

/** Reactive controller of the nearest <TuiMapView>; `.value` is null until the map is mounted. */
export function useTuiMap(): ShallowRef<MapController | null> {
  const map = inject(MAP_KEY, null);
  if (!map) throw new Error("useTuiMap must be used inside <TuiMapView>");
  return map;
}

const requireMap = (name: string) => {
  const map = inject(MAP_KEY, null);
  if (!map) throw new Error(`<${name}> must be used inside <TuiMapView>`);
  return map;
};

export const TuiMapView = defineComponent({
  name: "TuiMapView",
  props: {
    center: { type: Array as unknown as PropType<LatLng>, required: true },
    zoom: { type: Number, required: true },
    minZoom: Number,
    maxZoom: Number,
    theme: String as PropType<"light" | "dark" | "custom">,
    attributionControl: { type: Boolean, default: true },
    /** Show the scale bar (default true). Read when the map is created. */
    scaleControl: { type: Boolean, default: true },
    /** [south, west, north, east]; changes apply live, null removes the limit */
    maxBounds: Array as unknown as PropType<LatLngBounds | null>,
    /** "cooperative": the wheel zooms only with Ctrl/Cmd and one finger scrolls the page. Read when the map is created. */
    gestureHandling: String as PropType<"greedy" | "cooperative">,
    tiles: [String, Object] as PropType<string | TileProviderConfig>,
  },
  emits: ["ready", "click", "move", "dblclick", "contextmenu"],
  setup(props, { emit, slots }) {
    const host = shallowRef<HTMLElement | null>(null);
    const map = shallowRef<TantuMap | null>(null);
    provide(MAP_KEY, map);
    onMounted(() => {
      const created = createMap({
        container: host.value!, center: props.center, zoom: props.zoom, minZoom: props.minZoom, maxZoom: props.maxZoom,
        theme: props.theme, attributionControl: props.attributionControl, scaleControl: props.scaleControl, maxBounds: props.maxBounds ?? undefined, gestureHandling: props.gestureHandling, tiles: props.tiles,
      });
      created.events.on("map:click", (e) => emit("click", e));
      created.events.on("map:move", (e) => emit("move", e));
      created.events.on("map:dblclick", (e) => emit("dblclick", e));
      created.events.on("map:contextmenu", (e) => emit("contextmenu", e));
      map.value = created;
      emit("ready", created);
    });
    onBeforeUnmount(() => {
      const m = map.value;
      map.value = null;
      m?.destroy();
    });
    watch(() => [props.center[0], props.center[1]] as const, ([lat, lng]) => {
      const m = map.value;
      if (m && !m.destroyed) { const c = m.view.getCenter(); if (c[0] !== lat || c[1] !== lng) m.view.setCenter([lat, lng]); }
    });
    watch(() => (props.maxBounds ? props.maxBounds.join(",") : ""), () => {
      const m = map.value;
      if (m && !m.destroyed) m.view.setMaxBounds(props.maxBounds ?? null);
    });
    watch(() => props.zoom, (z) => {
      const m = map.value;
      if (m && !m.destroyed && m.view.getZoom() !== z) m.view.setZoom(z);
    });
    // Children render only once the map exists, beside (not inside) the map element
    return () => [
      h("div", { ref: host, style: { width: "100%", height: "100%", minHeight: "200px" } }),
      map.value ? slots.default?.() : null,
    ];
  },
});

export const TuiTileLayer = defineComponent({
  name: "TuiTileLayer",
  props: { provider: { type: [String, Object] as PropType<string | TileProviderConfig>, required: true } },
  setup(props) {
    const map = requireMap("TuiTileLayer");
    let added: { map: TantuMap; id: string } | null = null;
    const remove = () => {
      if (added && !added.map.destroyed && added.map.layers.list().includes(added.id)) added.map.layers.remove(added.id);
      added = null;
    };
    watch([map, () => (typeof props.provider === "string" ? props.provider : props.provider.id)], () => {
      remove();
      if (map.value && !map.value.destroyed) added = { map: map.value, id: map.value.layers.addTiles(props.provider) };
    }, { immediate: true });
    onBeforeUnmount(remove);
    return () => null;
  },
});

export const TuiMarker = defineComponent({
  name: "TuiMarker",
  props: {
    id: { type: String, required: true },
    position: { type: Array as unknown as PropType<LatLng>, required: true },
    properties: Object as PropType<Record<string, unknown>>,
  },
  emits: ["click"],
  setup(props, { slots, emit }) {
    const map = requireMap("TuiMarker");
    const element = document.createElement("div");
    const hasPopup = shallowRef(false);
    provide(POPUP_KEY, { element, register: () => { hasPopup.value = true; } });
    let off: (() => void) | null = null;
    let current: TantuMap | null = null;
    const remove = () => {
      off?.();
      off = null;
      if (current && !current.destroyed && current.features.get(props.id)) current.marker.remove(props.id);
      current = null;
    };
    watch([map, () => props.id], () => {
      remove();
      const m = map.value;
      if (!m || m.destroyed) return;
      m.marker.add({ id: props.id, position: props.position, properties: props.properties });
      current = m;
      off = m.events.on("feature:click", (e) => e.id === props.id && emit("click"));
      if (hasPopup.value) m.features.setPopup(props.id, element);
    }, { immediate: true, flush: "post" });
    watch(() => [props.position[0], props.position[1]] as const, ([lat, lng]) => {
      const f = current?.features.get(props.id);
      if (current && f && f.geometry.type === "Point" && (f.geometry.coordinates[1] !== lat || f.geometry.coordinates[0] !== lng)) current.marker.move(props.id, [lat, lng]);
    });
    watch(hasPopup, (v) => {
      if (current && current.features.get(props.id)) current.features.setPopup(props.id, v ? element : null);
    });
    onBeforeUnmount(remove);
    return () => slots.default?.();
  },
});

/** TuiPopup content for the enclosing <TuiMarker>; the default slot is rendered by Vue into the popup. */
export const TuiPopup = defineComponent({
  name: "TuiPopup",
  setup(_props, { slots }) {
    const ctx = inject(POPUP_KEY, null);
    if (!ctx) throw new Error("<TuiPopup> must be used inside <TuiMarker>");
    ctx.register();
    return () => h(Teleport as any, { to: ctx.element }, slots.default?.());
  },
});

export type { MapController, LatLng, TileProviderConfig };

// ---------------------------------------------------------------- India map
type DefineComponentLike = new () => { $props: Record<string, unknown> };
const INDIA_PROPS = {
  level: String as PropType<"auto" | "states" | "districts" | "pincodes">,
  districtZoom: Number,
  labels: { type: [Boolean, Object] as PropType<IndiaLayerOptions["labels"]>, default: undefined },
  data: Object as PropType<IndiaLayerOptions["data"]>,
  scale: Object as PropType<IndiaLayerOptions["scale"]>,
  theme: [String, Object] as PropType<IndiaLayerOptions["theme"]>,
  panel: { type: [Boolean, Object] as PropType<IndiaLayerOptions["panel"]>, default: undefined },
  legend: { type: [Boolean, Object] as PropType<IndiaLayerOptions["legend"]>, default: undefined },
  format: Function as PropType<IndiaLayerOptions["format"]>,
  search: { type: [Boolean, Object] as PropType<IndiaLayerOptions["search"]>, default: undefined },
  tooltip: { type: [Boolean, Function, Object] as PropType<IndiaLayerOptions["tooltip"]>, default: undefined },
  popup: { type: [Boolean, Function, Object] as PropType<IndiaLayerOptions["popup"]>, default: undefined },
  zoomOnClick: { type: Boolean, default: undefined },
  states: Array as PropType<string[]>,
  disputed: { type: Boolean, default: undefined },
  pincodes: Object as PropType<IndiaLayerOptions["pincodes"]>,
  basemap: { type: Boolean, default: undefined },
  fit: { type: Boolean, default: undefined },
  restrict: { type: Boolean, default: undefined },
  idPrefix: String,
};
const INDIA_EMITS = ["ready", "select", "click", "hover", "levelchange", "error"];
/** The options of the India layer from component props: unset props stay unset so the library's defaults apply */
const indiaOptions = (props: Record<string, unknown>): IndiaLayerOptions => Object.fromEntries(Object.entries(props).filter(([, v]) => v !== undefined)) as IndiaLayerOptions;
/**
 * The India layer inside a <TuiMapView>. The boundary data loads on first use, as its own chunk.
 * `data`, `theme`, `labels` and `level` update live; other props are read when the layer is created, and changing one creates it again.
 */
export const TuiIndiaLayer = defineComponent({
  name: "TuiIndiaLayer",
  props: INDIA_PROPS,
  emits: INDIA_EMITS,
  setup(props, { emit }) {
    const map = requireMap("TuiIndiaLayer");
    const layer = shallowRef<IndiaLayer | null>(null);
    let token = 0;
    const structural = () => JSON.stringify({ ...props, data: undefined, theme: undefined, labels: undefined, level: undefined }, (_k, v) => (typeof v === "function" ? "[fn]" : v));
    const create = async () => {
      const mine = ++token;
      layer.value?.destroy(); layer.value = null;
      const m = map.value;
      if (!m || m.destroyed) return;
      const { createIndiaLayer } = await import("@tantuui/maps/india");
      if (mine !== token || m.destroyed) return;
      const l = createIndiaLayer(m, indiaOptions({ ...props }));
      l.on("select", (i: IndiaInfo | null) => emit("select", i)); l.on("click", (i) => emit("click", i)); l.on("hover", (i) => emit("hover", i));
      l.on("levelchange", (e) => emit("levelchange", e.level)); l.on("error", (e) => emit("error", e.message));
      layer.value = l; emit("ready", l);
    };
    watch([map, structural], () => void create(), { immediate: true });
    watch(() => JSON.stringify(props.data ?? null), () => layer.value?.setData(props.data ?? null));
    watch(() => JSON.stringify(props.theme ?? null), () => { if (props.theme !== undefined) layer.value?.setTheme(props.theme); });
    watch(() => JSON.stringify(props.labels ?? null), () => { if (props.labels !== undefined) layer.value?.setLabels(props.labels); });
    watch(() => props.level, (l) => { if (l) layer.value?.setLevel(l); });
    onBeforeUnmount(() => { token++; layer.value?.destroy(); layer.value = null; });
    return () => null;
  },
});
/** A complete India map: a map with no street layer and the India layer on it. It fills its parent. */
export const TuiIndiaMap = defineComponent({
  name: "TuiIndiaMap",
  props: {
    ...INDIA_PROPS,
    /** A street map under the regions. Default: none (a plain chart on your page). */
    tiles: [String, Object] as PropType<string | TileProviderConfig>,
    center: { type: Array as unknown as PropType<LatLng>, default: () => [22.5, 80] as LatLng },
    zoom: { type: Number, default: 4.5 },
    minZoom: { type: Number, default: 3 },
    maxZoom: { type: Number, default: 19 },
  },
  emits: INDIA_EMITS,
  setup(props, { emit }) {
    return () => {
      const { tiles, center, zoom, minZoom, maxZoom, ...layerProps } = props;
      return h(TuiMapView, { center, zoom, minZoom, maxZoom, theme: "custom", attributionControl: Boolean(tiles), scaleControl: Boolean(tiles), tiles }, {
        default: () => h(TuiIndiaLayer as unknown as DefineComponentLike, {
          ...indiaOptions(layerProps),
          onReady: (l: IndiaLayer) => emit("ready", l), onSelect: (i: IndiaInfo | null) => emit("select", i), onClick: (i: IndiaInfo) => emit("click", i),
          onHover: (i: IndiaInfo | null) => emit("hover", i), onLevelchange: (l: string) => emit("levelchange", l), onError: (m: string) => emit("error", m),
        }),
      });
    };
  },
});
