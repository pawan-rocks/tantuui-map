# @tantuui/maps

One package, one framework-neutral engine, bindings for React, Vue, Angular and plain JavaScript. The map renderer is TantuUI's own (Web Mercator tiles, SVG vectors, DOM markers, Canvas and WebGL point layers), with no third-party map library.

```
npm i @tantuui/maps
```

| Import | Use |
|---|---|
| `@tantuui/maps` | `createMap()`, controller, `TuiMapEngine`, types |
| `@tantuui/maps/core` | Controller, validation and types without the built-in engine (tests, custom engines) |
| `@tantuui/maps/draw` | Drawing and editing: `createDrawing`, `createDrawToolbar` |
| `@tantuui/maps/tracking` | `TrackingService`, `TrackingLayer`, `TrackPlayback`, `WebSocketTransport` |
| `@tantuui/maps/layers` | `createPointLayer` (Canvas or WebGL, clustering) |
| `@tantuui/maps/geo` | Distance, bearing, area, point-in-polygon, circles |
| `@tantuui/maps/react` | `TuiMapView`, `TuiTileLayer`, `TuiMarker`, `TuiPopup`, `useTuiMap` |
| `@tantuui/maps/vue` | Same names, Vue 3 |
| `@tantuui/maps/angular` | `TuiMapComponent`, `TuiTileLayerDirective`, `TuiMarkerComponent`, `TuiPopupComponent` (`<tui-map>`, `<tui-marker>`, ...) |
| `@tantuui/maps/maps.css` | Styles. Import it once. |

Only install the framework you use; the others are optional peers. The package is import-safe on the server; creating a map needs a DOM element, so do that in client-only code.

## Quick start

```ts
import { createMap } from "@tantuui/maps";
import "@tantuui/maps/maps.css";
const map = createMap({ container: "#map", center: [28.6139, 77.209], zoom: 12, tiles: "osm" });
map.marker.add({ id: "delhi-hub", position: [28.6139, 77.209], popup: { content: "Delhi Hub" } });
map.view.setView([19.076, 72.8777], 10, { animate: true }); // smooth fly-to
map.events.on("feature:click", (e) => console.log(e.id));
map.destroy(); // when the page or component goes away
```

```tsx
import { TuiMapView, TuiTileLayer, TuiMarker, TuiPopup } from "@tantuui/maps/react";
<TuiMapView center={[28.6139, 77.209]} zoom={12}>
  <TuiTileLayer provider="osm" />
  <TuiMarker id="delhi-hub" position={[28.6139, 77.209]}><TuiPopup>Delhi Hub</TuiPopup></TuiMarker>
</TuiMapView>
```

The map fills its parent: give the parent a height. Add-ons take the controller, so in React use `useTuiMap()`, in Angular `component.controller()`, and in Vue the `ready` event.

## Navigation

Continuous zoom (fractional levels). Drag with momentum, mouse wheel and trackpad pinch zoom around the cursor, two-finger pinch on touch, double-click, arrow keys, `+`/`-` and zoom buttons. Programmatic calls take `{ animate: true, duration }`; user gestures always animate. Animations are skipped when the user prefers reduced motion.

## Drawing and editing

```ts
import { createDrawing, createDrawToolbar } from "@tantuui/maps/draw";
const drawing = createDrawing(map);
createDrawToolbar(map, drawing);
drawing.on("geometry:create", ({ feature }) => save(feature));
```

Point, line, polygon, rectangle and circle. Live measurements while drawing, snapping to existing vertices (Alt to bypass), self-intersection checks, drag vertices, drag an edge's midpoint dot to add a vertex, double-click a vertex to remove it, drag a shape to move it, resize rectangles and circles, undo/redo (`Ctrl+Z`, `Ctrl+Shift+Z`), `Delete`, `Esc`, `Enter`. Every change is one undo step. `exportGeoJSON()` / `importGeoJSON()` round-trip without changing a coordinate; circles are 64-point polygons plus `properties.shape = { kind: "circle", center, radius }`.

## Tracking

```ts
import { TrackingService, TrackingLayer, WebSocketTransport } from "@tantuui/maps/tracking";
const service = new TrackingService({ staleAfterMs: 30000 });
const layer = new TrackingLayer(map, service);
service.addGeofence({ id: "depot", shape: { type: "circle", center: [28.61, 77.2], radius: 1500 } });
service.on("geofence:enter", (e) => console.log(e.assetId, "entered", e.geofenceId));
const feed = new WebSocketTransport({ url: () => `wss://example.com/feed?token=${token()}` });
feed.pipeTo(service);
feed.connect();
```

`TrackingService` has no DOM: it validates positions, rejects duplicates and out-of-order fixes, keeps bounded history, marks quiet assets offline, and reports geofence entry and exit with debounce and hysteresis. `TrackingLayer` draws heading-aware markers that glide between fixes, trails, status colors, an info card, follow mode (double-click a vehicle) and geofence outlines. `TrackPlayback` replays a recorded track with interpolation, speed control and seeking. `WebSocketTransport` reconnects with capped exponential backoff and gives up after `maxAttempts`; you supply the URL (and so the credentials).

## Large datasets

```ts
import { createPointLayer } from "@tantuui/maps/layers";
const layer = createPointLayer(map, { renderer: "auto", cluster: { radius: 60, maxZoom: 15 } });
layer.setData(points); // [{ id, position: [lat, lng], color?, size?, properties? }]
layer.on("click", (p) => ...);
```

`renderer: "auto"` uses WebGL from 25,000 points when the browser supports it and falls back to Canvas. Clusters are grid-based, computed once per zoom level; clicking a cluster zooms into it.

## India map

`@tantuui/maps/india` draws India with all 36 states and union territories and 724 districts: borders, names, a colored chart (choropleth), a legend, drill-down and zoom-aware detail. The boundary data ships in this subpath only.

```ts
import { createIndiaLayer } from "@tantuui/maps/india";

const india = createIndiaLayer(map, {
  data: { states: { Kerala: 33406061, "Tamil Nadu": 72147030 } },   // optional: color the regions
  legend: { title: "Population" },
});
india.on("select", (info) => console.log(info?.state.name, info?.district?.name));
india.select({ state: "Kerala" });        // highlight and zoom; click does the same
india.reset();
```

- **Zoom levels.** In `level: "auto"` (default) states show below `districtZoom` (default 6) and districts from there on. Names appear only where they fit and never overlap; district names start at zoom 7 (`labels.districtMinZoom`). Fix a level with `level: "states" | "districts"`.
- **Chart.** `data.states` / `data.districts` are keyed by name, code (`"KL"`, `"KL-idukki"`) or census code. A district without its own value takes its state's color. `scale` sets `colors` (hex ramp), `steps`, `domain`, `scale: "log"` and `noData`. `setData()` swaps the values and returns the keys that matched nothing (also `layer.unmatched`).
- **Other options.** `states: ["Kerala"]` (only some states), `tooltip` (true, false or a function), `popup`, `zoomOnClick`, `restrict` (keep the view in India), `fit`, `idPrefix`, `legend: false`.
- **Data helpers.** `indiaStates()`, `indiaDistricts()`, `findState()`, `findDistrict()`, `indiaGeoJSON("states" | "districts")`, `INDIA_BOUNDS`.
- **Styling.** Everything is a normal map feature with classes (`tui-india-state`, `tui-india-district`, `tui-india-selected`, `tui-india-label`). CSS variables on the map element: `--tui-india-fill`, `--tui-india-state-stroke`, `--tui-india-state-width`, `--tui-india-district-stroke`, `--tui-india-district-width`, `--tui-india-selected`, `--tui-india-label`, `--tui-india-label-halo`.
- **Street map.** Hide the base layers (`map.layers.setVisible(id, false)`) for a plain chart.

**Data source and limits. Read before shipping.**
- The boundaries come from [udit-001/india-maps-data](https://github.com/udit-001/india-maps-data) (build script: `scripts/build-india-data.mjs`, pinned to a commit). That repository has **no license file** and says its data was "curated from publicly available sources ... for personal usage". Its upstream is DataMeet / Survey of India data. **Confirm you may redistribute it, or replace it with a dataset you are licensed to use, before publishing a package that contains it.**
- The set is a mix of vintages: Telangana, Ladakh and the merged Dadra and Nagar Haveli and Daman and Diu are present, but Delhi is one district and some states list pre-2020 districts. Lakshadweep is a crude 4-point shape. Boundaries are simplified (about 11 m grid).
- India has rules about how its map and external boundaries may be shown. Check the boundaries against official Survey of India sources wherever the exact line matters.
- The demo's population values are the Census 2011 totals.

## Props playground

`/props.html` in the demo has a live control for every map option, marker property, shape style property, point-layer option and heatmap option, and shows the code (JS, React, Vue, Angular) for the current settings. React, Vue and Angular take the same options as props: `center`, `zoom`, `minZoom`, `maxZoom`, `theme`, `attributionControl`, `scaleControl`, `maxBounds`, `gestureHandling`, `tiles`, plus the click, move, double-click and context-menu events.

## Form fields

`.tui-input` and `.tui-select` style text inputs and dropdowns to match the map controls. They read `--tui-field-bg`, `--tui-field-border`, `--tui-field-radius`, `--tui-field-height` and `--tui-field-focus`. The map's own search box is protected from page CSS (`input[type=search] { ... }` rules in your app do not change it).

## Controller

`view` (setCenter, setZoom, setView, fitBounds, getBounds, invalidateSize), `features` (add, update, remove, get, list, setPopup), `layers` (addTiles, setVisible, setOrder, remove), `events.on(type, fn)` returning an unsubscribe function (including the per-frame `map:viewchange`), `surface` (screen/geo conversion and overlays for add-ons), `destroy()`. Features are GeoJSON with a stable `id` and a `version` that increases on each update. API coordinates are `[lat, lng]`; GeoJSON stays `[lng, lat]`. All are validated.

## Styling from your app

All built-in colors come from CSS custom properties on the map element (`.tui-map`), so you restyle by overriding them in your own stylesheet or inline. Nothing is hard-coded into the shapes.

```css
.my-map {
  --tui-map-primary: #0ea5e9;              /* accent for everything below */
  --tui-shape-stroke: #0369a1;             /* polygons, lines, circles, rectangles */
  --tui-shape-fill: #38bdf8;
  --tui-shape-fill-opacity: 0.15;
  --tui-shape-fill-opacity-hover: 0.28;
  --tui-shape-stroke-width: 2px;
  --tui-draw-accent: #0369a1;              /* selected outline, handles, rubber band */
  --tui-draw-draft-fill: transparent;      /* no fill while drawing */
  --tui-draw-handle-radius: 8px;
  --tui-pin-color: #e11d48;                /* marker pins */
  --tui-vehicle-moving: #16a34a;           /* also -idle, -offline */
  --tui-geofence-stroke: #7c3aed;
}
```

Style one feature differently with `properties.className` (added as a CSS class on its element) or inline `properties.style` (`stroke`, `fill`, `fillOpacity`, `strokeWidth`, ...). Shapes also get `data-kind="polygon|circle|..."` from `properties.kind`, so `.tui-feature[data-kind="circle"] path { ... }` works. `createDrawing(map, { style: { stroke: "#16a34a" } })` sets a default for new shapes; without it they follow the variables above. Light and dark are `data-theme="light|dark"` on the map element.

## Notes

- Popup strings, labels and info cards are shown as text, never parsed as HTML. Attribution allows only `http(s)` links.
- The public OpenStreetMap server has a usage policy: use your own tile provider for production traffic. CARTO's public basemaps now need an API key, so there is no CARTO preset; pass a custom `{ id, url, attribution }` config.
- Not built yet: heatmaps, framework components for drawing/tracking (use the controller from your component), plugin system, AI assistant.
- Add-ons need an engine with a `surface`; the built-in `TuiMapEngine` has one, `MemoryEngine` does not.

## Demo and feature checks

`npm run demo` serves everything on http://localhost:5174.

- **`studio.html`** is the full tour: drawing and editing (style picker, "use as geofence", popups on shapes, GeoJSON in and out), fleet tracking (simulator or a mock WebSocket server you can cut and watch reconnect, geofences, replay), 250,000-point layers on Canvas or WebGL, a command palette (Ctrl/Cmd+K), a shortcuts sheet, light and dark themes, and a phone layout.
- **`vanilla.html`, `react.html`, `vue.html`** show the framework bindings plus the same drawing, point-layer and tracking add-ons mounted through each framework.
- **Checks tab** in the Studio runs 55 feature checks in your browser with real pointer, wheel, touch-style and keyboard events and shows pass, fail or skip for each, with timings. `?run=1` runs them on load. `npm run demo:build && npm run demo:checks` runs the same checks in headless Chrome from the command line and exits non-zero on any failure. `npm run demo:real` drives the Studio with real mouse and keyboard input through the DevTools protocol (drawing, every kind of drag, double-click, right-click, popups and their close buttons, the info card, undo/redo). Synthetic events cannot find pointer-capture and layering bugs, real input can. `npm run demo:verify` builds and runs both.

There is no Angular demo page: the Angular binding is compiled with `ngc` but needs the Angular build pipeline to run, so it is not exercised in the browser.

## Develop

`npm run check` builds, typechecks (library, React, Vue, demo) and runs the unit tests. `npm run packages` writes the publishable folder to `build/packages/tantuui-maps`.
