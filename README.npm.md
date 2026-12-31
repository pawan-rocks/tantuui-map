# @tantuui/maps

A map for the web in one package: its own engine (Web Mercator tiles, SVG vectors, DOM markers, Canvas and WebGL point layers, no third-party map library), with bindings for **React, Vue, Angular, plain HTML and plain JavaScript**.

- Smooth zoom, drag with momentum, pinch, keyboard. Markers with icons, labels, tooltips and popups. Clustering and 250,000 points on Canvas or WebGL. Heatmap, image overlay, GeoJSON.
- Drawing and editing (polygons with holes, multi-polygons, circles, lines, undo, snapping, boolean operations), vehicle tracking with geofences and replay.
- Search, directions, fullscreen, "my location", base map switcher and right-click menu, as ready-made controls.
- **India map:** 28 states, 8 union territories, 790 districts and 19,312 pincode areas, with borders, names sized to fit, a chart, themes, search and drill-down. All the data ships inside the package.
- Everything is styled with CSS variables. Text is never parsed as HTML.

## Install

```
npm i @tantuui/maps
```

You need a bundler that understands ES modules (Vite, webpack, esbuild, Angular CLI, Next.js). React 18+, Vue 3.3+ and Angular 17.2+ are optional peers: install only the one you use. Importing the package is safe on the server; create the map in client-only code, because it needs a DOM element. Import the stylesheet once:

```ts
import "@tantuui/maps/maps.css";
```

| Import | Use |
|---|---|
| `@tantuui/maps` | `createMap()`, the controller, types |
| `@tantuui/maps/react`, `/vue`, `/angular` | Components for each framework |
| `@tantuui/maps/draw` | Drawing and editing |
| `@tantuui/maps/tracking` | Vehicle tracking, geofences, replay, simulator |
| `@tantuui/maps/layers` | Point layer (Canvas or WebGL), heatmap, image overlay, GeoJSON |
| `@tantuui/maps/controls` | Search, directions, fullscreen, location, base maps, context menu |
| `@tantuui/maps/services` | Geocoding and routing (OpenStreetMap services by default, replaceable) |
| `@tantuui/maps/geo` | Distance, bearing, area, polylines, sample points |
| `@tantuui/maps/india` | The India map |
| `@tantuui/maps/core` | The controller without the built-in engine (tests, custom engines) |

## Quick start

The map fills its parent, so give the parent a height.

```ts
import { createMap } from "@tantuui/maps";
import "@tantuui/maps/maps.css";

const map = createMap({ container: "#map", center: [28.6139, 77.209], zoom: 12, tiles: "osm" });
map.marker.add({ id: "hub", position: [28.6139, 77.209], label: "A", tooltip: "Delhi hub", popup: { content: "Delhi Hub" } });
map.view.setView([19.076, 72.8777], 10, { animate: true });
map.events.on("feature:click", (e) => console.log(e.id));
map.destroy(); // when the page or component goes away
```

**React**

```tsx
import { TuiMapView, TuiTileLayer, TuiMarker, TuiPopup } from "@tantuui/maps/react";

<TuiMapView center={[28.6139, 77.209]} zoom={12} scaleControl maxBounds={[6.5, 68, 37.5, 97.5]}>
  <TuiTileLayer provider="osm" />
  <TuiMarker id="hub" position={[28.6139, 77.209]}><TuiPopup>Delhi Hub</TuiPopup></TuiMarker>
</TuiMapView>
```

**Vue**

```vue
<TuiMapView :center="[28.6139, 77.209]" :zoom="12">
  <TuiTileLayer provider="osm" />
  <TuiMarker id="hub" :position="[28.6139, 77.209]"><TuiPopup>Delhi Hub</TuiPopup></TuiMarker>
</TuiMapView>
```

**Angular** (standalone components: import `TuiMapComponent`, `TuiTileLayerDirective`, `TuiMarkerComponent`, `TuiPopupComponent`)

```html
<tui-map [center]="[28.6139, 77.209]" [zoom]="12">
  <tui-tile-layer provider="osm" />
  <tui-marker id="hub" [position]="[28.6139, 77.209]"><tui-popup>Delhi Hub</tui-popup></tui-marker>
</tui-map>
```

Add-ons (drawing, tracking, layers, controls) take the controller: `useTuiMap()` in React and Vue, `component.controller()` in Angular, and the `ready` event or output in all three.

## Custom tile layers (your own, Google-style, private)

`provider` takes a preset name (`"osm"`, `"topo"`, `"satellite"`) **or your own tile layer object**, in every binding. Any server that serves 256-pixel XYZ tiles works: your own tile server, MapTiler, Mapbox, Stadia, a WMTS/XYZ endpoint, a Bing or Google tile endpoint you are licensed to use, tiles from your own storage.

```ts
const mine = {
  id: "company-streets",                                   // a name; change it when you change the URL
  url: "https://tiles.example.com/streets/{z}/{x}/{y}.png?key=YOUR_KEY",
  attribution: "&copy; Example Maps",                      // required; "" is allowed for a private layer
  maxZoom: 20,                                             // optional: minZoom, subdomains too
};
```

The URL is a template. Placeholders work anywhere in it and any number of times: `{z}`, `{x}`, `{y}`, `{-y}` (flipped, for TMS servers), `{quadkey}` (Bing style, replaces all three), `{s}` (a subdomain from `subdomains`), `{r}` (`@2x` on high-density screens). A Google-style URL looks like this (check Google's terms first: use their official Map Tiles API with your key and session, not the public `mt` addresses):

```ts
{ id: "g", url: "https://tile.googleapis.com/v1/2dtiles/{z}/{x}/{y}?session=SESSION&key=KEY", attribution: "Map data &copy; Google" }
{ id: "mt", url: "https://mt{s}.example.com/vt?x={x}&y={y}&z={z}", subdomains: ["0", "1", "2", "3"], attribution: "" }
```

Use it in each binding:

```ts
// plain JavaScript: at creation, or any time later (add several, show and hide them, order them)
const map = createMap({ container: "#map", center: [28.6, 77.2], zoom: 10, tiles: mine });
const id = map.layers.addTiles({ id: "traffic", url: "https://t.example.com/{z}/{x}/{y}.png", attribution: "" });
map.layers.setVisible(id, false);
```
```tsx
// React
<TuiMapView center={[28.6, 77.2]} zoom={10}>
  <TuiTileLayer provider={mine} />
  <TuiTileLayer provider="topo" />          {/* several layers can be stacked */}
</TuiMapView>
```
```vue
<!-- Vue -->
<TuiMapView :center="[28.6, 77.2]" :zoom="10">
  <TuiTileLayer :provider="mine" />
</TuiMapView>
```
```html
<!-- Angular -->
<tui-map [center]="[28.6, 77.2]" [zoom]="10">
  <tui-tile-layer [provider]="mine" />
</tui-map>
```

Notes: tiles are plain `<img>` requests, so a private server must accept the key or token in the URL (a browser cannot add headers to an image request; use a signed URL or a small proxy). Only 256-pixel tiles are supported (for Mapbox use its 256 endpoint). A bad template (no `{z}`, `{x}` and `{y}`, or not http(s)) throws an error that says what is missing. The public OpenStreetMap, OpenTopoMap and Esri servers have usage policies; use your own provider for production traffic.

## Several maps on one page

Every map is independent: its own view, features, layers, controls and listeners. Nothing is global, so any mix works on one page: two plain maps, an India chart next to a street map with drawing, or two India charts with different themes. Give each its own element (each must have a height).

```tsx
// React: a street map with drawing next to an India chart
<div style={{ height: 400 }}><TuiMapView center={[28.6, 77.2]} zoom={11}><TuiTileLayer provider="osm" /></TuiMapView></div>
<div style={{ height: 400 }}><TuiIndiaMap theme="ocean" data={{ states: { Kerala: 12 } }} search /></div>
```
```vue
<!-- Vue -->
<div style="height: 400px"><TuiMapView :center="[28.6, 77.2]" :zoom="11"><TuiTileLayer provider="osm" /></TuiMapView></div>
<div style="height: 400px"><TuiIndiaMap theme="ocean" :data="{ states: { Kerala: 12 } }" search /></div>
```
```html
<!-- Angular -->
<div style="height: 400px"><tui-map [center]="[28.6, 77.2]" [zoom]="11"><tui-tile-layer provider="osm" /></tui-map></div>
<div style="height: 400px"><tui-india-map theme="ocean" [data]="{ states: { Kerala: 12 } }" [search]="true" /></div>
```
```ts
// plain JavaScript
const street = createMap({ container: "#street", center: [28.6, 77.2], zoom: 11, tiles: "osm" });
const chart = createIndiaMap({ container: "#chart", theme: "ocean", search: true });
```

Two things to know: an India layer on **one map** needs its own `idPrefix` if you add a second India layer to that same map (two maps never clash), and `<TuiMapView>` and `<TuiIndiaMap>` are different components: use `<TuiIndiaLayer>` inside a `<TuiMapView>` when you want the chart on a street map you already have. `/india.html` in the demo shows the HTML element, React and Vue versions side by side, and the Studio shows the chart over the map that also carries drawing, tracking and layers.

## Layer order

From bottom to top: tiles, image overlays, the India regions, **names**, shapes you add (polygons, lines, circles), markers, point layers and heatmaps, vehicles, the drawing layer, popups, controls. A name is always under your markers, pointers, shapes and clusters, and above the region it names. A feature can opt in to the bottom shape layer with `properties.pane: "base"`.

## India map

```ts
import { createIndiaMap } from "@tantuui/maps/india";

const chart = createIndiaMap({
  container: "#chart",                        // no street map, transparent background
  theme: "ocean",                             // auto (default: follows light/dark), light, dark, ocean, forest, sunset, mono, blueprint, paper, or your own object
  data: { states: { Kerala: 33406061, "Tamil Nadu": 72147030 } },
  legend: { title: "Population" },
  search: true, picker: true,                 // search box and state/district dropdowns
  borders: { districts: true },               // district lines on the state map
  pincodes: true,                             // pincode level (zoom 9+), loaded per state from inside the package
  popup: true,
});
chart.layer.on("select", (info) => console.log(info?.state.name, info?.district?.name));
chart.layer.select({ district: "Idukki" });   // highlights only its border, and zooms
```

On a map you already have: `createIndiaLayer(map, options)`. In a framework: `<TuiIndiaMap>` (React, Vue), `<tui-india-map>` (Angular), or the HTML element after `defineIndiaElement()`:

```html
<tui-india-map theme="dark" search picker pincodes borders-districts style="height: 520px"></tui-india-map>
<script type="module">
  import { defineIndiaElement } from "@tantuui/maps/india";
  defineIndiaElement();
  document.querySelector("tuimap-india-map").data = { states: { Kerala: 12 } };
</script>
```

Data helpers: `indiaStates()`, `indiaDistricts()`, `indiaCounts()`, `findState()`, `findDistrict()`, `searchIndia()`, `indiaGeoJSON("states" | "districts")`, `indiaPincodeGeoJSON("KL")`, `indiaPincodeIndex()`, `indiaSampleData()`.

**About the data.** Boundaries and pincode areas come from the open `datta07/INDIAN-SHAPEFILES` repository (MIT), simplified and repaired. They are not survey-grade, pincode areas are approximate post-office service areas, and India has rules about how its borders may be shown. Check the lines against official sources wherever the exact boundary matters, and confirm you may redistribute the data before you publish an app that includes it.

## Customizing

Everything visual is a CSS variable on the map element or a parent. A few examples:

```css
.my-map {
  --tuimap-map-primary: #4f46e5;       /* controls, selection */
  --tuimap-shape-stroke: #16a34a;      /* polygons and lines */
  --tuimap-shape-fill-opacity: 0.25;
  --tuimap-popup-radius: 14px;         /* popups */
  --tuimap-tooltip-bg: #111827;        /* tooltips */
  --tuimap-india-district-stroke: #94a3b8;
  --tuimap-india-radius: 16px;         /* cards, search box, dropdowns */
}
```

Style one feature differently with `properties.className` or inline `properties.style`. Every variable is listed at the end of the reference below.

Controls keep fixed slots: `control.setVisible(false)` hides one without moving the others (`{ keepSpace: false }` closes the gap).

<!-- api:start -->
## API reference

Generated from the TypeScript source by `npm run docs`, so it matches the code. `?` after a name means optional. Defaults are in the description.

### Map

Options of `createMap()` (vanilla JS) and the same options as React props, Vue props and Angular inputs (see Framework components below).

**createMap(options)**

| Name | Type | Description |
|---|---|---|
| `container` | `HTMLElement \| string` | An element or a CSS selector |
| `tiles?` | `string \| TileProviderConfig` | A tile layer to add at creation: a preset name ("osm", "topo", "satellite") or your own TileProviderConfig. Leave it out for a map without tiles. |
| `engine?` | `MapEngineAdapter` | Replace the default engine |
| `center` | `LatLng` | Where the map starts, as [latitude, longitude]. |
| `zoom` | `number` | Starting zoom. Fractional values such as 12.5 are fine. It is limited to `minZoom` and `maxZoom`. |
| `minZoom?` | `number` | Lowest zoom the user can reach (default 0; the map never zooms out further than the world fills the box). |
| `maxZoom?` | `number` | Highest zoom the user can reach (default: the highest zoom of the tile layers, usually 18 or 19). |
| `theme?` | `"light" \| "dark" \| "custom"` | "light" (default), "dark" (re-colors the tiles for night use) or "custom" (leaves every color to your CSS). |
| `attributionControl?` | `boolean` | Show the tile credit line (default true). Keep it on with OpenStreetMap tiles: their license requires the credit. |
| `scaleControl?` | `boolean` | Show a metric scale bar (default true) |
| `maxBounds?` | `LatLngBounds` | Keep the view inside [south, west, north, east]. Panning and zooming out stop at the edge. |
| `gestureHandling?` | `"greedy" \| "cooperative"` | "greedy" (default): the wheel always zooms and one finger always pans. "cooperative": for maps embedded in a scrolling page. The wheel zooms only with Ctrl/Cmd held, and one finger scrolls the page; a short hint explains how to move the map. |

**A custom tile provider**

| Name | Type | Description |
|---|---|---|
| `id` | `string` | A name for the layer. |
| `url` | `string` | URL template (http or https) with {z}, {x} and {y}. Also {-y} (flipped, for TMS servers), {quadkey} (Bing style), {s} (a subdomain) and {r} ("@2x" on high-density screens). Any placeholder may appear more than once. |
| `attribution` | `string` | Credit text shown on the map. Only http(s) links are kept. Required, but may be an empty string for a private layer (check your tile provider's terms first). |
| `minZoom?` | `number` | Lowest zoom the server has tiles for (default 0). |
| `maxZoom?` | `number` | Highest zoom the server has tiles for. |
| `subdomains?` | `string[]` | Values that replace {s} in the URL, for example ["a", "b", "c"]. |

**The controller: map.view, map.features, map.layers, map.events**

| Name | Type | Description |
|---|---|---|
| `view` | `{ setCenter(center: LatLng, options?: ViewOptions): void; setZoom(zoom: number, options?: ViewOptions): void; /** Move and zoom together; animates by default (a "fly to") */ setView(center: LatLng, zoom: number, options?: ViewOptions): void; /** Move the view by screen pixels */ panBy(dx: number, dy: number, options?: ViewOptions): void; fitBounds(bounds: LatLngBounds, options?: FitBoundsOptions): void; /** Show all of these positions. One position centers on it at 'maxZoom' (default 16); none does nothing. */ fitPoints(points: readonly LatLng[], options?: FitBoundsOptions & { maxZoom?: number }): void; /** Show the feature(s) with these ids. Unknown ids are ignored. */ fitFeatures(ids: FeatureId \| readonly FeatureId[], options?: FitBoundsOptions & { maxZoom?: number }): void; /** Keep the view inside these bounds, or pass null to remove the limit */ setMaxBounds(bounds: LatLngBounds \| null): void; invalidateSize(): void; getCenter(): LatLng; getZoom(): number; getBounds(): LatLngBounds; }` | Move and read the view: `setView`, `setCenter`, `setZoom`, `fitBounds`, `fitPoints`, `fitFeatures`, `panBy`, `setMaxBounds`, `getBounds`, `getCenter`, `getZoom`, `invalidateSize`. |
| `surface` | `MapSurface \| null` | Screen access for add-ons. Null with an engine that has no screen. |
| `features` | `{ add(feature: NewMapFeature): MapFeature; update(id: FeatureId, patch: FeaturePatch): MapFeature; remove(id: FeatureId): void; get(id: FeatureId): MapFeature \| undefined; list(): readonly MapFeature[]; /** Set or clear (null) the popup for a feature */ setPopup(id: FeatureId, content: PopupContent \| null): void; }` | Add, update, remove, get and list features, and set their popups. |
| `layers` | `{ /** Add a tile layer from a preset name ("osm", "carto-light", "carto-dark") or a custom config */ addTiles(provider: string \| TileProviderConfig): string; setVisible(id: string, visible: boolean): void; setOrder(ids: readonly string[]): void; remove(id: string): void; list(): readonly string[]; }` | Add, remove, show, hide and order tile layers. |
| `events` | `{ on<K extends MapEventType>(type: K, listener: (event: MapEventMap[K]) => void): Unsubscribe; }` | Subscribe to map and feature events with `events.on(type, listener)`; it returns a function that unsubscribes. Types include map:click, map:move, map:viewchange, map:dblclick, map:contextmenu, feature:click, feature:hover, feature:dragend. |
| `destroyed` | `boolean` | true after `destroy()`. |
| `destroy` | `destroy(): void` | Remove the map, its layers and every listener. |

**A feature on the map**

| Name | Type | Description |
|---|---|---|
| `id` | `FeatureId` | Unique id of the feature. |
| `geometry` | `Geometry` | A GeoJSON geometry (Point, LineString, Polygon, their Multi versions, or a GeometryCollection). |
| `properties` | `P` | Anything you want to keep with the feature. Some keys change how it looks: `style`, `className`, `tooltip`, `icon`, `label`, `draggable`, `geodesic`, `kind`, and `pane: "base"` (draw the shape in the bottom shape layer, under India names and under every other shape). |
| `version` | `number` | Starts at 1 and increases by 1 on every update |
| `visible?` | `boolean` | false hides the feature without removing it. |
| `interactive?` | `boolean` | false makes the feature ignore the pointer (no hover, click or popup). Default true. |


### Markers and shapes

Markers are Point features. Their `properties` change how they look and behave; unknown keys are kept for your own use. Shapes (polygons, lines, circles) take `properties.style` with `stroke`, `fill`, `strokeWidth`, `strokeOpacity`, `fillOpacity` and `strokeDasharray`, plus `className`, `tooltip`, `geodesic` and `kind`.

**Marker properties**

| Name | Type | Description |
|---|---|---|
| `icon?` | `{ url?: string; emoji?: string; text?: string; color?: string; size?: number; anchor?: [x: number, y: number] }` | Custom look: an image (`url`, http(s) / data:image / relative), or a badge with `emoji` or short `text`; `color` recolors the pin or badge |
| `label?` | `string` | Up to 3 characters drawn inside the default pin (like Google Maps marker labels) |
| `tooltip?` | `string` | Text shown when the pointer rests on the marker (or it has keyboard focus). Never parsed as HTML. |
| `draggable?` | `boolean` | The user can drag the marker; on drop the feature's geometry is updated and feature:dragend fires |
| `opacity?` | `number` | 0 (invisible) to 1 (default). |
| `zIndex?` | `number` | Stacking order among markers; higher is on top. |
| `animation?` | `"drop" \| "bounce"` | "drop" plays the drop-in animation, "bounce" bounces until removed |
| `className?` | `string` | Extra CSS classes for the marker element |

**map.marker.add(input)**

| Name | Type | Description |
|---|---|---|
| `id` | `FeatureId` | Unique id of the marker. |
| `position` | `LatLng` | Where it is, as [latitude, longitude]. |
| `popup?` | `{ content: PopupContent }` | Content opened when the marker is clicked: text, or an element you built. |
| `properties?` | `Record<string, unknown>` | Any other data to keep on the feature |
| `icon?` | `{ url?: string; emoji?: string; text?: string; color?: string; size?: number; anchor?: [x: number, y: number] }` | Custom look: an image (`url`, http(s) / data:image / relative), or a badge with `emoji` or short `text`; `color` recolors the pin or badge |
| `label?` | `string` | Up to 3 characters drawn inside the default pin (like Google Maps marker labels) |
| `tooltip?` | `string` | Text shown when the pointer rests on the marker (or it has keyboard focus). Never parsed as HTML. |
| `draggable?` | `boolean` | The user can drag the marker; on drop the feature's geometry is updated and feature:dragend fires |
| `opacity?` | `number` | 0 (invisible) to 1 (default). |
| `zIndex?` | `number` | Stacking order among markers; higher is on top. |
| `animation?` | `"drop" \| "bounce"` | "drop" plays the drop-in animation, "bounce" bounces until removed |
| `className?` | `string` | Extra CSS classes for the marker element |


### Layers

**createPointLayer(map, options)**

| Name | Type | Description |
|---|---|---|
| `renderer?` | `"auto" \| "canvas" \| "webgl"` | "auto" uses WebGL for 25,000+ points when the browser supports it, Canvas otherwise |
| `cluster?` | `boolean \| ClusterOptions` | true, or `{ radius, maxZoom }`: groups nearby points into numbered circles that split as you zoom in. |
| `color?` | `string` | Default point color (a CSS color). |
| `size?` | `number` | Default point size in pixels. |
| `zIndex?` | `number` | Stacking order among layers. |
| `clusterClick?` | `"zoom" \| "none"` | What a click on a cluster does: zoom into it (default) or nothing |

**Clustering**

| Name | Type | Description |
|---|---|---|
| `radius?` | `number` | Cluster radius in screen pixels (default 60) |
| `maxZoom?` | `number` | Highest zoom level that still clusters; above it every point is shown (default 16) |

**Point layer methods**

| Name | Type | Description |
|---|---|---|
| `setData` | `setData(points: readonly PointDatum[]): void` | Replace all points. |
| `setVisible` | `setVisible(visible: boolean): void` | Show or hide the layer. |
| `renderer` | `"canvas" \| "webgl"` | "canvas" or "webgl", whichever is drawing now |
| `count` | `number` | How many points the layer holds. |
| `stats` | `stats(): { total: number; drawn: number; lastFrameMs: number; renderer: "canvas" \| "webgl"; clustered: boolean }` | Numbers for the last frame: points total and drawn, renderer, frame time, whether clustered. |
| `on` | `on<K extends keyof PointLayerEvents>(type: K, listener: (event: PointLayerEvents[K]) => void): Unsubscribe` | Subscribe to click, hover and clusterclick. Returns an unsubscribe function. |
| `destroy` | `destroy(): void` | Remove the layer. |

**createHeatmapLayer(map, options)**

| Name | Type | Description |
|---|---|---|
| `radius?` | `number` | Radius of each point's glow in pixels (default 25) |
| `blur?` | `number` | Softness of the glow's edge in pixels (default 15) |
| `maxIntensity?` | `number` | Weight that counts as "full heat". Default: the largest weight in the data. |
| `gradient?` | `Record<number, string>` | Color stops from 0 (cold) to 1 (hot). Default: blue, cyan, lime, yellow, red. |
| `opacity?` | `number` | Whole-layer opacity, 0..1 (default 0.85) |
| `minOpacity?` | `number` | Faintest visible heat, 0..1 (default 0.05) |
| `zIndex?` | `number` | Stacking order among layers. |

**createImageOverlay(map, options)**

| Name | Type | Description |
|---|---|---|
| `url` | `string` | The image: an http(s) URL, a relative URL or a data:image URL. |
| `bounds` | `LatLngBounds` | [south, west, north, east] the image is stretched over |
| `opacity?` | `number` | 0..1 (default 1) |
| `zIndex?` | `number` | Stacking order among layers. |

**addGeoJson(map, data, options)**

| Name | Type | Description |
|---|---|---|
| `idPrefix?` | `string` | Prefix for the feature ids that are created (default "geojson-") |
| `filter?` | `(feature: Feature) => boolean` | Keep a feature? Return false to skip it. |
| `style?` | `(feature: Feature) => Record<string, unknown> \| undefined` | Style per feature: any of the feature properties the map understands (style, className, tooltip, icon, label, ...) |
| `popup?` | `(feature: Feature) => string \| undefined` | Text for a popup on the feature (shown as text, never HTML) |
| `onFeature?` | `(feature: Feature, added: MapFeature) => void` | Called for each feature that was added |


### Controls

All controls share the six corner positions and fixed slots; `setVisible(visible, { keepSpace })` hides one without moving the others.

**createFullscreenControl(map, options)**

| Name | Type | Description |
|---|---|---|
| `position?` | `ControlPosition` | Corner of the map (default "top-right"). |
| `target?` | `HTMLElement` | Element to put in fullscreen. Default: the map element. Use a parent to keep your own UI (panels, toolbars) visible. |

**createLocateControl(map, options)**

| Name | Type | Description |
|---|---|---|
| `position?` | `ControlPosition` | Corner of the map (default "top-right"). |
| `watch?` | `boolean` | Keep the blue dot and accuracy circle updating (default true) |
| `zoom?` | `number` | Zoom to at least this level when first found (default 16) |
| `accuracy?` | `boolean` | Draw the accuracy circle (default true) |
| `geolocation?` | `PositionOptions` | Passed to the browser (default: high accuracy, 10 s timeout) |

**createBasemapControl(map, options)**

| Name | Type | Description |
|---|---|---|
| `options` | `BasemapOption[]` | The base maps to choose from. |
| `initial?` | `string` | Id of the one to show first (default: the first) |
| `position?` | `ControlPosition` | Corner of the map (default "top-right"). |

**One base map choice**

| Name | Type | Description |
|---|---|---|
| `id` | `string` | A name for this choice. |
| `label` | `string` | Text shown in the list. |
| `tiles` | `string \| TileProviderConfig` | A preset name ("osm", "topo", "satellite") or your own tile config |
| `theme?` | `"light" \| "dark"` | "dark" re-colors the tiles for night use and switches the map's dark theme; default "light" |
| `thumbnail?` | `string` | Optional small preview image (http(s) or data:image URL) |

**createSearchControl(map, options)**

| Name | Type | Description |
|---|---|---|
| `geocoder` | `Geocoder` | The search provider: `new NominatimGeocoder()` or your own object with `search(query)`. |
| `position?` | `ControlPosition` | Corner of the map (default "top-left"). |
| `placeholder?` | `string` | Text shown in the empty box. |
| `limit?` | `number` | Most results listed (default 5) |
| `marker?` | `boolean` | Drop a pin with a popup on the chosen place (default true) |
| `zoom?` | `number` | Zoom used for a place without a bounding box (default 16) |
| `suggest?` | `false \| { minChars?: number; delayMs?: number }` | Search while typing. Off by default: the public OpenStreetMap geocoder forbids type-ahead use. Turn it on for geocoders that allow it, e.g. `{ minChars: 3, delayMs: 300 }`. |
| `language?` | `string` | Preferred language of the results (a language code such as "en"). |
| `input?` | `HTMLInputElement` | Your own text box, for example the input from your design system. The control adds its listeners and its accessibility attributes to it (and a placeholder, unless it already has one), and keeps your classes and styles. Default: the built-in `tuimap-input` look. |
| `className?` | `string` | Extra CSS class(es) on the search box, to style it from your own stylesheet. |

**createContextMenu(map, options)**

| Name | Type | Description |
|---|---|---|
| `items` | `ContextMenuItem[] \| ((context: ContextMenuContext) => readonly ContextMenuItem[])` | The items, or a function that chooses them for the place that was clicked |
| `features?` | `boolean` | Also open on right click of markers and shapes (default true) |

**A menu item**

| Name | Type | Description |
|---|---|---|
| `label` | `string` | Text of the item. |
| `hint?` | `string` | Small text on the right, such as a shortcut or a value |
| `disabled?` | `boolean` | Show the item but do not let it be chosen. |
| `separator?` | `boolean` | Draw a divider line instead of an item |
| `onSelect?` | `onSelect?(context: ContextMenuContext): void` | Called with the place that was clicked when the item is chosen. |

**createDirectionsControl(map, options)**

| Name | Type | Description |
|---|---|---|
| `router?` | `Router` | Finds the route (default OSRM's public server: for real traffic use your own) |
| `position?` | `ControlPosition` | Corner of the map (default "top-left"). Ignored when `mount` is set. |
| `ui?` | `boolean` | The little panel with buttons, summary and steps (default true). false: control it from code only. |
| `mount?` | `HTMLElement` | Put the panel inside your own element (a sidebar) instead of a corner of the map |
| `mode?` | `TravelMode` | Starting travel mode (default "driving"). |
| `fit?` | `boolean` | Zoom to the route when it is found (default true) |
| `idPrefix?` | `string` | Prefix of the map feature ids (default "dir-") |
| `colors?` | `{ start?: string; end?: string }` | Colors of the A and B pins (default green and red) |

**Directions control methods**

| Name | Type | Description |
|---|---|---|
| `element` | `HTMLElement` | The panel element. |
| `start` | `LatLng \| null` | The start point, or null. |
| `end` | `LatLng \| null` | The destination, or null. |
| `mode` | `TravelMode` | The travel mode now. |
| `route` | `RouteResult \| null` | The route on screen, or null |
| `setStart` | `setStart(point: LatLng \| null): void` | Set (or clear with null) the start. The A pin appears and the route is found when both ends are set. |
| `setEnd` | `setEnd(point: LatLng \| null): void` | Set (or clear with null) the destination. |
| `pick` | `pick(which: "start" \| "end"): void` | The next click on the map sets this point (Escape cancels) |
| `swap` | `swap(): void` | Swap start and destination. |
| `setMode` | `setMode(mode: TravelMode): void` | Change the travel mode and find the route again. |
| `clear` | `clear(): void` | Remove the pins and the route |
| `on` | `on<K extends keyof DirectionsEvents>(type: K, listener: (event: DirectionsEvents[K]) => void): () => void` | Subscribe to change, route and error. Returns an unsubscribe function. |
| `setVisible` | `setVisible(visible: boolean, options?: { keepSpace?: boolean }): void` | Show or hide the panel. It keeps its slot unless `keepSpace` is false. |
| `visible` | `boolean` | Whether the panel is shown. |
| `destroy` | `destroy(): void` | Remove the panel, the pins and the route. |


### Services

Search and routing are pluggable: implement `Geocoder` or `Router` for your own provider.

**new NominatimGeocoder(options)**

| Name | Type | Description |
|---|---|---|
| `baseUrl?` | `string` | Default: the public OpenStreetMap server. Its usage policy applies: about one request a second, no bulk or type-ahead use, identify your app. |
| `email?` | `string` | Contact address sent with requests, as the usage policy asks of apps |
| `countryCodes?` | `string[]` | Only return places in these countries (ISO codes such as ["in"]). |
| `fetch?` | `typeof fetch` | Custom fetch (tests, proxies) |
| `minIntervalMs?` | `number` | Minimum ms between requests (default 1000) |

**geocoder.search(query, options)**

| Name | Type | Description |
|---|---|---|
| `signal?` | `AbortSignal` | An AbortSignal to cancel the request. |
| `limit?` | `number` | Most results to return. |
| `language?` | `string` | Preferred language of the results. |
| `near?` | `LatLng` | Prefer results near this point |

**new OsrmRouter(options)**

| Name | Type | Description |
|---|---|---|
| `endpoints?` | `Partial<Record<TravelMode, string>>` | Base URL per mode. Defaults: the public OSRM demo server for driving and openstreetmap.de for walking and cycling. They are for light use; run your own for production. |
| `fetch?` | `typeof fetch` | Use your own fetch (headers, caching, tests). |

**router.route(points, options)**

| Name | Type | Description |
|---|---|---|
| `mode?` | `TravelMode` | "driving", "walking" or "cycling". |
| `signal?` | `AbortSignal` | An AbortSignal to cancel the request. |
| `alternatives?` | `boolean` | Also return alternative routes. |

**What a route looks like**

| Name | Type | Description |
|---|---|---|
| `distance` | `number` | Meters |
| `duration` | `number` | Seconds |
| `geometry` | `LatLng[]` | The line to draw |
| `steps` | `RouteStep[]` | Turn-by-turn instructions. |
| `waypoints` | `LatLng[]` | Where the waypoints were snapped to the road network |
| `summary?` | `string` | The main road names, for example "via Ring Road". |


### Drawing and editing

**createDrawing(map, options)**

| Name | Type | Description |
|---|---|---|
| `snap?` | `boolean \| { distance?: number }` | Snap to nearby vertices of drawn shapes (default on, 12 px). Hold Alt to bypass. |
| `style?` | `DrawStyle` | Default look of new shapes. |
| `idPrefix?` | `string` | Prefix of the ids of drawn shapes (default "draw-"). |
| `historyLimit?` | `number` | Undo steps kept (default 200) |
| `selfIntersection?` | `"allow" \| "reject"` | A polygon whose edges cross itself: "allow" keeps it and reports a warning (like Google Maps; fix it with fixCrossings()), "reject" refuses it. Default "allow". |
| `popups?` | `boolean \| { format?: (info: { name: string; kind: string; label: string }) => string }` | A popup on every shape that says its name and size ("Polygon 1: 2.4 km\u00b2"), kept up to date as it changes. true, or `{ format }` to write your own text (text only, never HTML). |

**Shape style**

| Name | Type | Description |
|---|---|---|
| `stroke?` | `string` | Line color. |
| `fill?` | `string` | Fill color. |
| `fillOpacity?` | `number` | 0 to 1. |
| `strokeWidth?` | `number` | Line width in pixels. |

**Drawing methods**

| Name | Type | Description |
|---|---|---|
| `on` | `any` | Subscribe to mode, draft, geometry:create, geometry:change, geometry:delete, select, history, warning, invalid and cancel. Returns an unsubscribe function. |
| `mode` | `DrawMode` | The current tool: "select", "point", "line", "polygon", "rectangle" or "circle". |
| `setSelfIntersection` | `setSelfIntersection(policy: "allow" \| "reject")` | Change how a polygon whose edges cross itself is treated from now on |
| `selfIntersection` | `"allow" \| "reject"` | How a polygon whose edges cross itself is treated now ("allow" or "reject"). |
| `selectedId` | `string \| null` | The shape the handles belong to: the one selected, or the most recently added to a multi-selection |
| `selection` | `string[]` | Every selected shape (Shift/Ctrl/Cmd+click adds to the selection) |
| `target` | `DrawTarget \| null` | Set while "add hole" / "add part" is waiting for you to draw |
| `canUndo` | `boolean` | Whether there is something to undo. |
| `canRedo` | `boolean` | Whether there is something to redo. |
| `list` | `list(): string[]` | Ids of the features this drawing manages |
| `check` | `check(id: string): { errors: string[]; warnings: string[] }` | Problems and warnings for one shape, e.g. to show them in your own UI |
| `setMode` | `setMode(mode: DrawMode)` | Pick a tool. |
| `select` | `select(id: string \| null, o: { additive?: boolean } = {})` | Select a shape (or several with `additive`), or pass null to clear the selection. |
| `adopt` | `adopt(id: string)` | Make a feature that already exists on the map editable |
| `create` | `create(shape: Shape, properties: Record<string, unknown> = {}): MapFeature \| null` | Draw a shape from code (also what the pointer tools call when they finish) |
| `edit` | `edit(id: string, shape: Shape): boolean` | Replace a shape (used by the editing handles; also available to apps). The shape may change kind, e.g. polygon to multipolygon. |
| `setStyle` | `setStyle(id: string, style: DrawStyle)` | Change the look of a shape. |
| `delete` | `delete(id?: string \| null)` | Delete one shape, or (with no argument) every selected shape as a single undo step |
| `removeVertex` | `removeVertex(index: number, part: PartId = [0, 0]): boolean` | Remove one vertex of the selected shape (a hole or extra part with too few points disappears). Returns false if the shape could not stay valid. |
| `startHole` | `startHole(id: string \| null = this.selectedId): boolean` | Start drawing a hole inside the selected polygon. Rectangles and circles become plain polygons when they get a hole. |
| `startPart` | `startPart(id: string \| null = this.selectedId): boolean` | Start drawing another part for the selected shape: a point becomes a MultiPoint, a line a MultiLineString, an area a MultiPolygon |
| `combine` | `combine(op: BooleanOp, ids: readonly string[] = this.sel): MapFeature \| null` | Combine the selected areas (or the given ids): "union" merges, "intersection" keeps the overlap, "difference" cuts the others out of the first, "xor" keeps what is not shared. The inputs are replaced by the result (one undo step). Holes and separate parts come out as polygon-with-holes or MultiPolygon. |
| `fixCrossings` | `fixCrossings(id: string \| null = this.selectedId): boolean` | Split a polygon whose edges cross itself into the separate valid parts it is made of (a bow-tie becomes two triangles), keeping the same feature |
| `undo` | `undo()` | Undo the last change. |
| `redo` | `redo()` | Redo the last undone change. |
| `finish` | `finish(): boolean` | Finish the shape being drawn. Returns false (and emits "invalid") if it is not valid yet. |
| `cancelDraft` | `cancelDraft(emit = true)` | Throw away the shape being drawn. |
| `nameOf` | `nameOf(id: string): string` | The name of a shape: "Polygon 1" unless you renamed it or imported it with a `name` |
| `rename` | `rename(id: string, name: string)` | Give a shape a new name (kept in `properties.name`, so it exports with the GeoJSON). Not an undo step. |
| `fit` | `fit(ids?: string \| readonly string[], options?: Parameters<MapController["view"]["fitFeatures"]>[1])` | Zoom to a shape, to several, or (no argument) to everything drawn |
| `download` | `download(filename = "tantuui-shapes.geojson")` | Save every shape as a GeoJSON file in the browser's downloads |
| `importFile` | `importFile(file: Blob): Promise<{ added: string[]; skipped: { index: number; reason: string }[] }>` | Read a GeoJSON file (from an &lt;input type=file&gt;, a drop, ...) and add its shapes. A file that is not JSON is reported in `skipped`. |
| `pickFile` | `pickFile(): Promise<{ added: string[]; skipped: { index: number; reason: string }[] } \| null>` | Open the browser's file chooser, import the GeoJSON file that is picked, and zoom to it. Resolves with null if nothing was picked. |
| `exportGeoJSON` | `exportGeoJSON(): FeatureCollection` | Every shape as a GeoJSON FeatureCollection. |
| `importGeoJSON` | `importGeoJSON(data: unknown): { added: string[]; skipped: { index: number; reason: string }[] }` | Add features from GeoJSON. Every geometry type works; a GeometryCollection is split into one editable shape per member. Features that cannot be used are skipped and listed. |
| `dispose` | `dispose()` | Remove the drawing layer and its listeners. |


### Tracking

**new TrackingService(options)**

| Name | Type | Description |
|---|---|---|
| `historyLimit?` | `number` | Most positions kept per asset (default 500). Set 0 to keep no history. |
| `retentionMs?` | `number` | Drop history older than this many ms behind the latest fix |
| `staleAfterMs?` | `number` | Mark an asset offline when nothing arrives for this long (default 30000, 0 disables) |
| `idleSpeed?` | `number` | Below this speed (m/s) an asset without an explicit status is idle (default 0.5) |
| `minMoveMeters?` | `number` | Ignore fixes that moved less than this many meters (GPS jitter, default 0) |
| `now?` | `() => number` | Clock used for staleness; replace in tests |

**A position message**

| Name | Type | Description |
|---|---|---|
| `id` | `string` | The asset's id (vehicle, phone, ...). |
| `latitude` | `number` | Degrees north. |
| `longitude` | `number` | Degrees east. |
| `heading?` | `number` | Degrees clockwise from north, 0..360 |
| `speed?` | `number` | Meters per second |
| `timestamp` | `number` | Milliseconds since the epoch |
| `status?` | `TrackingStatus` | Your own status text. |
| `properties?` | `Record<string, unknown>` | Anything you want to keep with the asset. |

**A geofence**

| Name | Type | Description |
|---|---|---|
| `id` | `string` | Unique id. |
| `shape` | `GeofenceShape` | A circle `{ type: "circle", center, radius }` or a polygon `{ type: "polygon", ring, holes? }`. |
| `hysteresis?` | `number` | Meters an asset must move past the boundary before it counts as having left (default 10) |
| `confirm?` | `number` | Consecutive fixes that must agree before enter/exit fires (default 2) |
| `properties?` | `Record<string, unknown>` | Anything you want to keep with the geofence. |

**new TrackingLayer(map, service, options)**

| Name | Type | Description |
|---|---|---|
| `animationMs?` | `number` | Longest glide between two fixes in ms (default 1500). Shorter real gaps glide for the gap. |
| `interpolate?` | `boolean` | Glide markers between fixes (default true; off when the user prefers reduced motion) |
| `trailLength?` | `number` | Points kept in each trail (default 40, 0 hides trails) |
| `labels?` | `boolean` | Show the asset id next to each marker (default true) |
| `showGeofences?` | `boolean` | Draw the service's geofences (default true) |
| `labelFor?` | `(asset: TrackedAsset) => string` | Text for the label (default: the id) |
| `zIndex?` | `number` | Stacking order among layers. |

**new TrackPlayback(track, options)**

| Name | Type | Description |
|---|---|---|
| `speed?` | `number` | Playback speed as a multiple of real time (default 1). |
| `loop?` | `boolean` | Start again at the end (default false). |
| `maxGapMs?` | `number` | Gaps between fixes longer than this are shortened to it, so a parked vehicle does not stall the replay (default 60000) |

**new WebSocketTransport(options)**

| Name | Type | Description |
|---|---|---|
| `url` | `string \| (() => string \| Promise<string>)` | URL, or a function returning one (use it to attach a fresh auth token on every connect) |
| `protocols?` | `string \| string[]` | WebSocket sub-protocols. |
| `parse?` | `(data: unknown) => unknown` | Turn a raw message into position objects (default: JSON, single object or array) |
| `backoff?` | `{ initial?: number; max?: number; factor?: number; jitter?: number; maxAttempts?: number }` | Delay before reconnect attempts: initial * factor^attempt, capped at max, with +/- jitter (a 0..1 share) |
| `WebSocket?` | `typeof WebSocket` | Replace for tests or non-browser runtimes |
| `random?` | `() => number` | Random numbers 0 to 1 for the reconnect jitter (default Math.random; set for repeatable tests). |

**new FleetSimulator(options)**

| Name | Type | Description |
|---|---|---|
| `center` | `LatLng` | Vehicles roam around this point, as [latitude, longitude]. |
| `count?` | `number` | Number of vehicles (default 12) |
| `spawnRadius?` | `number` | Vehicles start within this many meters of the center (default 6000) |
| `roamRadius?` | `number` | Vehicles beyond this distance turn back to the center (default 8000) |
| `speed?` | `[number, number]` | [slowest, fastest] in meters per second (default [6, 16]) |
| `idPrefix?` | `string` | Ids are `${idPrefix}-01`, `-02`, ... (default "TRK") |
| `turn?` | `number` | The most a vehicle turns in one second, in degrees (default 24) |
| `dropouts?` | `boolean \| { every?: number; ticks?: number }` | Now and then one vehicle goes silent for a while (to see "offline"). true, or { every, ticks } (default every 20 ticks, for 25). |
| `lateMessages?` | `boolean \| { every?: number; ageMs?: number }` | Now and then an old message is sent again (a feed must reject it). true, or { every, ageMs } (default every 12 ticks, 60 s old). |
| `random?` | `() => number` | Random numbers, 0 up to 1 (default Math.random; pass `seededRandom(1)` for repeatable runs) |


### India map

`@tantuui/maps/india`. See the India map section above for how the pieces fit.

**createIndiaLayer(map, options)**

| Name | Type | Description |
|---|---|---|
| `level?` | `"auto" \| IndiaLevel` | "auto" (default): states, then districts from `districtZoom`, then pincodes from `pincodes.minZoom` when pincodes are configured. Or fix one. |
| `districtZoom?` | `number` | Zoom at which districts take over from states in "auto" mode (default 6) |
| `labels?` | `boolean \| IndiaLabelOptions` | Names on the map: true (default), false, or an options object. |
| `data?` | `IndiaValues` | Values to color the regions by (a choropleth chart) |
| `scale?` | `IndiaScale` | How values become colors: `colors`, `steps`, `domain`, `scale: "log"`, `noData`. |
| `theme?` | `string \| IndiaTheme` | A preset name ("light", "dark", "ocean", "forest", "sunset", "mono", "blueprint", "paper"), your own theme object, or "auto" (the default: follow the map's light or dark mode and your CSS) |
| `panel?` | `boolean \| IndiaPanelOptions` | The card with the breadcrumb, totals and legend (default true), or where to put it |
| `legend?` | `boolean \| IndiaLegendOptions` | The color bar of the chart (default true when there is data) |
| `format?` | `(value: number) => string` | How numbers are written in the tooltip, popup, panel and legend (default compact: 1.2M) |
| `search?` | `boolean \| IndiaSearchBoxOptions` | A search box for states, union territories, districts and pincodes (default false) |
| `tooltip?` | `boolean \| ((info: IndiaInfo) => IndiaContent) \| IndiaTooltipOptions` | Hover text. true (default), false, a function, or options. |
| `popup?` | `boolean \| ((info: IndiaInfo) => IndiaContent) \| IndiaPopupOptions` | A popup that opens where a region is clicked. false (default), true (a card), a function, or options. |
| `zoomOnClick?` | `boolean` | Zoom to a region when it is clicked (default true). A click always selects it. |
| `states?` | `string[]` | Only these states (names or codes), e.g. ["Kerala"] |
| `disputed?` | `boolean` | Draw the strips that two states both claim (default true) |
| `pincodes?` | `boolean \| IndiaPincodeOptions` | Pincode areas (19,312, shipped with the library and loaded one state at a time). true, or options. Adds the pincode level (from `minZoom`, default 9) and pincode search. Without this there is no pincode level. |
| `borders?` | `IndiaBorders` | Borders to draw at every level, not only at their own. `districts: true` outlines districts on the state map. `pincodes: true` outlines pincode areas from zoom 7 (or `{ minZoom }`) on the state and district maps; this loads pincode data (it does not need `pincodes`). |
| `interactive?` | `boolean` | false: regions ignore the pointer (no hover, tooltip, popup, click). Default true. |
| `picker?` | `boolean \| IndiaPickerOptions` | Two dropdowns (state or union territory, then district) that select and zoom. false (default), true, or where to put them. |
| `basemap?` | `boolean` | false hides the map's tile layers (a plain chart on your page background); they come back when the layer is removed |
| `fit?` | `boolean` | Zoom the map to India (or to `states`) when the layer is created (default true) |
| `restrict?` | `boolean` | Keep the view inside India (default false) |
| `idPrefix?` | `string` | Prefix for the map feature ids (default "india-") |

**createIndiaMap(options) (adds the map options)**

| Name | Type | Description |
|---|---|---|
| `container` | `HTMLElement \| string` | An element or a CSS selector |
| `tiles?` | `string \| TileProviderConfig` | A street map under the regions: a preset name ("osm", "topo", "satellite") or your own config. Default: none (a plain chart). |
| `center?` | `LatLng` | Starting center (default [22.5, 80]). |
| `zoom?` | `number` | Starting zoom (default 4.5). |
| `minZoom?` | `number` | Lowest zoom (default 3). |
| `maxZoom?` | `number` | Highest zoom (default 19). |
| `gestureHandling?` | `"greedy" \| "cooperative"` | "greedy" (default) or "cooperative" (the wheel zooms only with Ctrl or Cmd). |
| `scaleControl?` | `boolean` | Show the scale bar (default: only when there are tiles). |
| `attributionControl?` | `boolean` | Show the tile credit (default: only when there are tiles). |
| `level?` | `"auto" \| IndiaLevel` | "auto" (default): states, then districts from `districtZoom`, then pincodes from `pincodes.minZoom` when pincodes are configured. Or fix one. |
| `districtZoom?` | `number` | Zoom at which districts take over from states in "auto" mode (default 6) |
| `labels?` | `boolean \| IndiaLabelOptions` | Names on the map: true (default), false, or an options object. |
| `data?` | `IndiaValues` | Values to color the regions by (a choropleth chart) |
| `scale?` | `IndiaScale` | How values become colors: `colors`, `steps`, `domain`, `scale: "log"`, `noData`. |
| `theme?` | `string \| IndiaTheme` | A preset name ("light", "dark", "ocean", "forest", "sunset", "mono", "blueprint", "paper"), your own theme object, or "auto" (the default: follow the map's light or dark mode and your CSS) |
| `panel?` | `boolean \| IndiaPanelOptions` | The card with the breadcrumb, totals and legend (default true), or where to put it |
| `legend?` | `boolean \| IndiaLegendOptions` | The color bar of the chart (default true when there is data) |
| `format?` | `(value: number) => string` | How numbers are written in the tooltip, popup, panel and legend (default compact: 1.2M) |
| `search?` | `boolean \| IndiaSearchBoxOptions` | A search box for states, union territories, districts and pincodes (default false) |
| `tooltip?` | `boolean \| ((info: IndiaInfo) => IndiaContent) \| IndiaTooltipOptions` | Hover text. true (default), false, a function, or options. |
| `popup?` | `boolean \| ((info: IndiaInfo) => IndiaContent) \| IndiaPopupOptions` | A popup that opens where a region is clicked. false (default), true (a card), a function, or options. |
| `zoomOnClick?` | `boolean` | Zoom to a region when it is clicked (default true). A click always selects it. |
| `states?` | `string[]` | Only these states (names or codes), e.g. ["Kerala"] |
| `disputed?` | `boolean` | Draw the strips that two states both claim (default true) |
| `pincodes?` | `boolean \| IndiaPincodeOptions` | Pincode areas (19,312, shipped with the library and loaded one state at a time). true, or options. Adds the pincode level (from `minZoom`, default 9) and pincode search. Without this there is no pincode level. |
| `borders?` | `IndiaBorders` | Borders to draw at every level, not only at their own. `districts: true` outlines districts on the state map. `pincodes: true` outlines pincode areas from zoom 7 (or `{ minZoom }`) on the state and district maps; this loads pincode data (it does not need `pincodes`). |
| `interactive?` | `boolean` | false: regions ignore the pointer (no hover, tooltip, popup, click). Default true. |
| `picker?` | `boolean \| IndiaPickerOptions` | Two dropdowns (state or union territory, then district) that select and zoom. false (default), true, or where to put them. |
| `basemap?` | `boolean` | false hides the map's tile layers (a plain chart on your page background); they come back when the layer is removed |
| `fit?` | `boolean` | Zoom the map to India (or to `states`) when the layer is created (default true) |
| `restrict?` | `boolean` | Keep the view inside India (default false) |
| `idPrefix?` | `string` | Prefix for the map feature ids (default "india-") |

**labels**

| Name | Type | Description |
|---|---|---|
| `states?` | `boolean` | Show state and union territory names (default true). |
| `districts?` | `boolean` | Show district names (default true). |
| `pincodes?` | `boolean` | Show pincode numbers (default true). |
| `statesOnDistricts?` | `boolean` | Keep state names visible on the district map (default false) |
| `stateMinZoom?` | `number` | Lowest zoom at which state / district names appear (default 0: as soon as the name fits) |
| `districtMinZoom?` | `number` | Lowest zoom at which district names appear (default 0: as soon as the name fits). |
| `sizeByArea?` | `boolean` | Size follows the room a region has (default true). false: every name is `size` pixels. |
| `minSize?` | `number` | Smallest and largest name size in pixels when sized by area (default 8 and 22). A name that would be smaller than `minSize` is not drawn. |
| `maxSize?` | `number` | Largest name size in pixels when sized by area (default 22). |
| `size?` | `number` | Size in pixels when `sizeByArea` is false (default 12) |
| `scale?` | `number` | Multiplies every name size (default 1) |
| `uppercaseStates?` | `boolean` | State names in capitals with letter spacing (default true) |
| `color?` | `string` | Name color (a CSS color). |
| `halo?` | `string` | Color of the outline around names that keeps them readable. |
| `weight?` | `number` | Font weight of names (100 to 900). |
| `family?` | `string` | Font family of names. |

**borders**

| Name | Type | Description |
|---|---|---|
| `districts?` | `boolean` | Draw district outlines on the state map. |
| `pincodes?` | `boolean \| { minZoom?: number }` | Draw pincode outlines on the state and district maps from zoom 7 (or `{ minZoom }`). Loads pincode data. |

**tooltip**

| Name | Type | Description |
|---|---|---|
| `render?` | `(info: IndiaInfo) => IndiaContent` | Content for a region: text, or an element you built (never parsed as HTML). Return nothing for no tooltip. |
| `className?` | `string` | Extra CSS class(es) on the tooltip. |
| `offset?` | `[number, number]` | [x, y] pixels from the pointer (default [14, 16]) |
| `follow?` | `boolean` | Follow the pointer (default true). false pins it to the region's name position. |

**popup**

| Name | Type | Description |
|---|---|---|
| `render?` | `(info: IndiaInfo) => IndiaContent` | Content for a region: text, or an element you built. Return nothing for no popup. |
| `className?` | `string` | Extra CSS class(es) on the popup content. |

**panel**

| Name | Type | Description |
|---|---|---|
| `position?` | `ControlPosition` | Corner of the map (default "bottom-left"). |
| `className?` | `string` | Extra CSS class(es) on the panel. |

**legend**

| Name | Type | Description |
|---|---|---|
| `title?` | `string` | Heading of the color bar. |
| `format?` | `(value: number) => string` | How numbers are written (default compact: 1.2M). |

**search**

| Name | Type | Description |
|---|---|---|
| `position?` | `ControlPosition` | Corner of the map (default "top-left"). |
| `placeholder?` | `string` | Text shown in the empty box. |
| `limit?` | `number` | Most results to list (default 8). |
| `className?` | `string` | Extra CSS class(es) on the box. |

**picker**

| Name | Type | Description |
|---|---|---|
| `position?` | `ControlPosition` | Corner of the map (default "top-left"). |
| `className?` | `string` | Extra CSS class(es) on the dropdowns. |
| `createSelect?` | `(kind: "state" \| "district") => HTMLSelectElement` | Make the dropdowns yourself, for example with your design system's select. Called twice, with "state" and then "district", and must return a `&lt;select&gt;` element; the layer fills it with options and listens for its `change` event. Default: the built-in `tuimap-select`. |

**pincodes**

| Name | Type | Description |
|---|---|---|
| `baseUrl?` | `string` | Load JSON files from this URL instead of the data that ships with the library (KL.json, ..., index.json) |
| `minZoom?` | `number` | Zoom at which pincode areas replace districts in "auto" mode (default 9) |
| `labels?` | `boolean` | Draw the pincode numbers (default true) |
| `fetch?` | `typeof fetch` | Use your own fetch (headers, caching, tests) |

**scale**

| Name | Type | Description |
|---|---|---|
| `colors?` | `string[]` | Hex colors from the lowest to the highest value (at least 2). Default: the theme's `colors`. |
| `domain?` | `[number, number]` | [min, max] of the values. Default: taken from the data. |
| `steps?` | `number` | Split into this many flat color steps instead of a smooth blend |
| `noData?` | `string` | Color for regions without a value. Default: the theme's `noData`. |
| `scale?` | `"linear" \| "log"` | "linear" (default) or "log" for data that spans orders of magnitude (values must be above 0) |

**theme (a preset name or this object)**

| Name | Type | Description |
|---|---|---|
| `extends?` | `string` | A preset to start from ("light", "dark", ...; or "auto" to start from nothing); the other keys then override it. Default: "light". |
| `background?` | `string` | Map background. "transparent" lets the page show through. |
| `fill?` | `string` | Region fill when there is no chart data, and its opacity |
| `fillOpacity?` | `number` | How opaque region fills are, 0 to 1. Below 1 the street map shows through. |
| `noData?` | `string` | Fill of regions that have no value in the chart |
| `colors?` | `string[]` | Chart colors from low to high (hex), used when `scale.colors` is not given |
| `stateStroke?` | `string` | State border color. |
| `stateWidth?` | `number` | State border width in pixels. |
| `districtStroke?` | `string` | District border color. |
| `districtWidth?` | `number` | District border width in pixels. |
| `pincodeStroke?` | `string` | Pincode border color. |
| `pincodeWidth?` | `number` | Pincode border width in pixels. |
| `selected?` | `string` | Border of the selected region (only the border is drawn, no fill) |
| `selectedWidth?` | `number` | Selected border width in pixels. |
| `hoverOpacity?` | `number` | How much the fill darkens or lightens under the pointer (0 to 1, a fill-opacity) |
| `disputedFill?` | `string` | Fill of strips two states both claim. |
| `disputedStroke?` | `string` | Border of those strips. |
| `label?` | `string` | Name color, outline around names, font family and weights |
| `labelHalo?` | `string` | Outline color around names. |
| `labelFont?` | `string` | Font family of names. |
| `stateLabelWeight?` | `number` | Font weight of state names. |
| `districtLabelWeight?` | `number` | Font weight of district and pincode names. |
| `surface?` | `string` | Background of the panel, search box, dropdowns, tooltip and popup. |
| `text?` | `string` | Text color on those surfaces. |
| `radius?` | `number` | Corner radius in pixels of those cards. |
| `border?` | `string` | Border color of those cards. |
| `shadow?` | `string` | Shadow of those cards (a CSS box-shadow). |

**data**

| Name | Type | Description |
|---|---|---|
| `states?` | `Record<string, number>` | Keyed by state name or two-letter code |
| `districts?` | `Record<string, number>` | Keyed by district name ("Idukki") or code ("KL-idukki"). Use "State/District" when a name repeats. A district without its own value is colored like its state. |
| `pincodes?` | `Record<string, number>` | Keyed by pincode ("682001") |

**What events and tooltips receive**

| Name | Type | Description |
|---|---|---|
| `level` | `IndiaLevel` | The level the region was on when it was picked: "states", "districts" or "pincodes". |
| `state` | `IndiaState` | The state or union territory. |
| `district?` | `IndiaDistrict` | The district, for a district or pincode. |
| `pincode?` | `IndiaPincode` | The pincode area, at the pincode level. |
| `value?` | `number` | The value from `data`, when there is one |

**Layer methods**

| Name | Type | Description |
|---|---|---|
| `level` | `IndiaLevel` | The level on screen now |
| `selected` | `IndiaInfo \| null` | What is selected now, or null. |
| `states` | `IndiaState[]` | The states and union territories on this layer. |
| `unmatched` | `string[]` | Keys of `data` that matched no region (typos, old names) |
| `theme` | `IndiaTheme` | The theme in use, fully resolved. |
| `counts` | `counts(): { states: number; unionTerritories: number; regions: number; districts: number; pincodes: number }` | Numbers shown on screen: states, union territories, districts, loaded pincode areas |
| `setData` | `setData(data: IndiaValues \| null, scale?: IndiaScale): string[]` | Replace the chart values. Returns the keys that matched nothing. |
| `setTheme` | `setTheme(theme: string \| IndiaTheme): void` | Switch theme (a preset name or an object) without rebuilding the layer. |
| `setLevel` | `setLevel(level: "auto" \| IndiaLevel): void` | Show "states", "districts" or "pincodes", or "auto" to follow the zoom. |
| `setBorders` | `setBorders(borders: IndiaBorders): void` | Turn the extra borders on or off (see `borders`). Pincode borders load pincode data the first time they are switched on. |
| `setLabels` | `setLabels(labels: boolean \| IndiaLabelOptions): void` | Change the name options, or pass true or false. |
| `search` | `search(query: string, options?: { limit?: number }): Promise<IndiaSearchResult[]>` | Search states, union territories, districts and (when the pincode files are set up) pincodes |
| `select` | `select(target: IndiaTarget \| null, options?: { zoom?: boolean; animate?: boolean }): IndiaInfo \| null` | Select a state or a district and zoom to it. Pass null to clear. |
| `goTo` | `goTo(result: IndiaSearchResult, options?: { animate?: boolean }): Promise<IndiaInfo \| null>` | Go to a search result (a state, district or pincode) |
| `selectPincode` | `selectPincode(code: string, options?: { animate?: boolean }): Promise<IndiaInfo \| null>` | Select and zoom to one pincode area (loads its state's file) |
| `reset` | `reset(options?: { animate?: boolean }): void` | Clear the selection and show all of India (or all of `states`) |
| `setVisible` | `setVisible(visible: boolean): void` | Show or hide everything the layer drew. |
| `on` | `on<K extends keyof IndiaEvents>(type: K, listener: (event: IndiaEvents[K]) => void): Unsubscribe` | Subscribe to select, click, hover, levelchange and error. Returns an unsubscribe function. |
| `destroy` | `destroy(): void` | Remove the layer, its names, cards and listeners. |


### Framework components

**React** (`@tantuui/maps/react`)

`<TuiMapView>`

| Name | Type | Description |
|---|---|---|
| `center` | `LatLng` | Where the map is, as [latitude, longitude]. Changing it moves the map. |
| `zoom` | `number` | Zoom level. Changing it zooms the map. |
| `minZoom?` | `number` | Lowest zoom (read when the map is created). |
| `maxZoom?` | `number` | Highest zoom (read when the map is created). |
| `theme?` | `"light" \| "dark" \| "custom"` | "light" (default), "dark" (re-colors the tiles for night use) or "custom" (leaves every color to your CSS). |
| `attributionControl?` | `boolean` | Show the tile credit line (read when the map is created; default true). |
| `scaleControl?` | `boolean` | Show the scale bar (default true). Read when the map is created. |
| `maxBounds?` | `LatLngBounds \| null` | Keep the view inside [south, west, north, east]. Changes apply live; null removes the limit. |
| `gestureHandling?` | `"greedy" \| "cooperative"` | "cooperative": the wheel zooms only with Ctrl/Cmd and one finger scrolls the page. Read when the map is created. |
| `tiles?` | `string \| TileProviderConfig` | Preset name or config, added when the map is created |
| `className?` | `string` | CSS class of the map box (it fills its parent). |
| `style?` | `CSSProperties` | Inline style of the map box (it fills its parent). |
| `onReady?` | `(controller: MapController) => void` | Receives the controller once the map exists |
| `onClick?` | `(event: MapEventMap["map:click"]) => void` | Called when the map is clicked. |
| `onMove?` | `(event: MapEventMap["map:move"]) => void` | Called while the map moves. |
| `onDoubleClick?` | `(event: MapEventMap["map:dblclick"]) => void` | Called on a double click. |
| `onContextMenu?` | `(event: MapEventMap["map:contextmenu"]) => void` | Called on a right click; call `preventDefault()` to suppress the built-in menu. |
| `children?` | `ReactNode` | `&lt;TuiTileLayer&gt;`, `&lt;TuiMarker&gt;`, `&lt;TuiIndiaLayer&gt;` and your own components that use `useTuiMap()`. |

`<TuiTileLayer>`

| Name | Type | Description |
|---|---|---|
| `provider` | `string \| TileProviderConfig` | A preset name ("osm", "topo", "satellite") or a TileProviderConfig. |

`<TuiMarker>`

| Name | Type | Description |
|---|---|---|
| `id` | `string` | Unique id of the marker. |
| `position` | `LatLng` | Where it is, as [latitude, longitude]. Changing it moves the marker. |
| `properties?` | `Record<string, unknown>` | Marker properties: icon, label, tooltip, draggable, opacity, zIndex, animation, className. |
| `onClick?` | `() => void` | Called when the marker is clicked. |
| `children?` | `ReactNode` | A `&lt;TuiPopup&gt;` with the popup content. |

`<TuiIndiaLayer>` (all India layer options plus the callbacks below)

| Name | Type | Description |
|---|---|---|
| `onReady?` | `(layer: IndiaLayer) => void` | Called with the layer once it has loaded. |
| `onSelect?` | `(info: IndiaInfo \| null) => void` | Called when a region is selected, or with null when the selection is cleared. |
| `onClick?` | `(info: IndiaInfo) => void` | Called when a region is clicked. |
| `onHover?` | `(info: IndiaInfo \| null) => void` | Called when the pointer enters a region, or with null when it leaves. |
| `onLevelChange?` | `(level: "states" \| "districts" \| "pincodes") => void` | Called when the map switches between states, districts and pincodes. |
| `onError?` | `(message: string) => void` | Called with a message when something fails to load. |

`<TuiIndiaMap>` (adds map props)

| Name | Type | Description |
|---|---|---|
| `className?` | `string` | CSS class of the map box. |
| `style?` | `CSSProperties` | Inline style of the map box (it fills its parent). |
| `tiles?` | `string \| TileProviderConfig` | A street map under the regions. Default: none (a plain chart on your page). |
| `center?` | `[number, number]` | Starting center (default [22.5, 80]). |
| `zoom?` | `number` | Starting zoom (default 4.5). |
| `minZoom?` | `number` | Lowest zoom (default 3). |
| `maxZoom?` | `number` | Highest zoom (default 19). |
| `onReady?` | `(layer: IndiaLayer) => void` | Called with the layer once it has loaded. |
| `onSelect?` | `(info: IndiaInfo \| null) => void` | Called when a region is selected, or with null when the selection is cleared. |
| `onClick?` | `(info: IndiaInfo) => void` | Called when a region is clicked. |
| `onHover?` | `(info: IndiaInfo \| null) => void` | Called when the pointer enters a region, or with null when it leaves. |
| `onLevelChange?` | `(level: "states" \| "districts" \| "pincodes") => void` | Called when the map switches between states, districts and pincodes. |
| `onError?` | `(message: string) => void` | Called with a message when something fails to load. |

**Vue** (`@tantuui/maps/vue`). Props have the same names as the React props. Events are emitted as Vue events.

`<TuiMapView>`

| Prop | Type | Description |
|---|---|---|
| `center` | `LatLng` | Where the map starts, as [latitude, longitude]. |
| `zoom` | `Number` | Starting zoom. Fractional values such as 12.5 are fine. It is limited to `minZoom` and `maxZoom`. |
| `minZoom` | `Number` | Lowest zoom the user can reach (default 0; the map never zooms out further than the world fills the box). |
| `maxZoom` | `Number` | Highest zoom the user can reach (default: the highest zoom of the tile layers, usually 18 or 19). |
| `theme` | `"light" \| "dark" \| "custom"` | "light" (default), "dark" (re-colors the tiles for night use) or "custom" (leaves every color to your CSS). |
| `attributionControl` | `Boolean` | Show the tile credit line (default true). Keep it on with OpenStreetMap tiles: their license requires the credit. |
| `scaleControl` | `Boolean` | Show the scale bar (default true). Read when the map is created. |
| `maxBounds` | `LatLngBounds \| null` | [south, west, north, east]; changes apply live, null removes the limit |
| `gestureHandling` | `"greedy" \| "cooperative"` | "cooperative": the wheel zooms only with Ctrl/Cmd and one finger scrolls the page. Read when the map is created. |
| `tiles` | `string \| TileProviderConfig` | A street map under the regions: a preset name ("osm", "topo", "satellite") or your own config. Default: none (a plain chart). |

Events: `ready`, `click`, `move`, `dblclick`, `contextmenu`

`<TuiTileLayer>`

| Prop | Type | Description |
|---|---|---|
| `provider` | `string \| TileProviderConfig` | A preset name ("osm", "topo", "satellite") or a TileProviderConfig. |

`<TuiMarker>`

| Prop | Type | Description |
|---|---|---|
| `id` | `String` | A name for the layer. |
| `position` | `LatLng` | Where it is, as [latitude, longitude]. Changing it moves the marker. |
| `properties` | `Record<string, unknown>` | Marker properties: icon, label, tooltip, draggable, opacity, zIndex, animation, className. |

Events: `click`

`<TuiPopup>`

_No props._

`<TuiIndiaLayer>` (inside a `<TuiMapView>`)

| Prop | Type | Description |
|---|---|---|
| `level` | `"auto" \| "states" \| "districts" \| "pincodes"` | "auto" (default): states, then districts from `districtZoom`, then pincodes from `pincodes.minZoom` when pincodes are configured. Or fix one. |
| `districtZoom` | `Number` | Zoom at which districts take over from states in "auto" mode (default 6) |
| `labels` | `IndiaLayerOptions["labels"]` | Names on the map: true (default), false, or an options object. |
| `data` | `IndiaLayerOptions["data"]` | Values to color the regions by (a choropleth chart) |
| `scale` | `IndiaLayerOptions["scale"]` | How values become colors: `colors`, `steps`, `domain`, `scale: "log"`, `noData`. |
| `theme` | `IndiaLayerOptions["theme"]` | "light" (default), "dark" (re-colors the tiles for night use) or "custom" (leaves every color to your CSS). |
| `panel` | `IndiaLayerOptions["panel"]` | The card with the breadcrumb, totals and legend (default true), or where to put it |
| `legend` | `IndiaLayerOptions["legend"]` | The color bar of the chart (default true when there is data) |
| `format` | `IndiaLayerOptions["format"]` | How numbers are written in the tooltip, popup, panel and legend (default compact: 1.2M) |
| `search` | `IndiaLayerOptions["search"]` | A search box for states, union territories, districts and pincodes (default false) |
| `tooltip` | `IndiaLayerOptions["tooltip"]` | Hover text. true (default), false, a function, or options. |
| `popup` | `IndiaLayerOptions["popup"]` | A popup that opens where a region is clicked. false (default), true (a card), a function, or options. |
| `zoomOnClick` | `Boolean` | Zoom to a region when it is clicked (default true). A click always selects it. |
| `states` | `string[]` | Only these states (names or codes), e.g. ["Kerala"] |
| `disputed` | `Boolean` | Draw the strips that two states both claim (default true) |
| `pincodes` | `IndiaLayerOptions["pincodes"]` | Pincode areas (19,312, shipped with the library and loaded one state at a time). true, or options. Adds the pincode level (from `minZoom`, default 9) and pincode search. Without this there is no pincode level. |
| `basemap` | `Boolean` | false hides the map's tile layers (a plain chart on your page background); they come back when the layer is removed |
| `fit` | `Boolean` | Zoom the map to India (or to `states`) when the layer is created (default true) |
| `restrict` | `Boolean` | Keep the view inside India (default false) |
| `idPrefix` | `String` | Prefix for the map feature ids (default "india-") |

Events: `ready`, `select`, `click`, `hover`, `levelchange`, `error`

`<TuiIndiaMap>`

| Prop | Type | Description |
|---|---|---|
| `level` | `"auto" \| "states" \| "districts" \| "pincodes"` | "auto" (default): states, then districts from `districtZoom`, then pincodes from `pincodes.minZoom` when pincodes are configured. Or fix one. |
| `districtZoom` | `Number` | Zoom at which districts take over from states in "auto" mode (default 6) |
| `labels` | `IndiaLayerOptions["labels"]` | Names on the map: true (default), false, or an options object. |
| `data` | `IndiaLayerOptions["data"]` | Values to color the regions by (a choropleth chart) |
| `scale` | `IndiaLayerOptions["scale"]` | How values become colors: `colors`, `steps`, `domain`, `scale: "log"`, `noData`. |
| `theme` | `IndiaLayerOptions["theme"]` | "light" (default), "dark" (re-colors the tiles for night use) or "custom" (leaves every color to your CSS). |
| `panel` | `IndiaLayerOptions["panel"]` | The card with the breadcrumb, totals and legend (default true), or where to put it |
| `legend` | `IndiaLayerOptions["legend"]` | The color bar of the chart (default true when there is data) |
| `format` | `IndiaLayerOptions["format"]` | How numbers are written in the tooltip, popup, panel and legend (default compact: 1.2M) |
| `search` | `IndiaLayerOptions["search"]` | A search box for states, union territories, districts and pincodes (default false) |
| `tooltip` | `IndiaLayerOptions["tooltip"]` | Hover text. true (default), false, a function, or options. |
| `popup` | `IndiaLayerOptions["popup"]` | A popup that opens where a region is clicked. false (default), true (a card), a function, or options. |
| `zoomOnClick` | `Boolean` | Zoom to a region when it is clicked (default true). A click always selects it. |
| `states` | `string[]` | Only these states (names or codes), e.g. ["Kerala"] |
| `disputed` | `Boolean` | Draw the strips that two states both claim (default true) |
| `pincodes` | `IndiaLayerOptions["pincodes"]` | Pincode areas (19,312, shipped with the library and loaded one state at a time). true, or options. Adds the pincode level (from `minZoom`, default 9) and pincode search. Without this there is no pincode level. |
| `basemap` | `Boolean` | false hides the map's tile layers (a plain chart on your page background); they come back when the layer is removed |
| `fit` | `Boolean` | Zoom the map to India (or to `states`) when the layer is created (default true) |
| `restrict` | `Boolean` | Keep the view inside India (default false) |
| `idPrefix` | `String` | Prefix for the map feature ids (default "india-") |
| `tiles` | `string \| TileProviderConfig` | A street map under the regions. Default: none (a plain chart on your page). |
| `center` | `LatLng>, default: () =` | Where the map starts, as [latitude, longitude]. |
| `zoom` | `Number` | Starting zoom. Fractional values such as 12.5 are fine. It is limited to `minZoom` and `maxZoom`. |
| `minZoom` | `Number` | Lowest zoom the user can reach (default 0; the map never zooms out further than the world fills the box). |
| `maxZoom` | `Number` | Highest zoom the user can reach (default: the highest zoom of the tile layers, usually 18 or 19). |

Events: `ready`, `select`, `click`, `hover`, `levelchange`, `error`


**Angular** (`@tantuui/maps/angular`, standalone components, Angular 17.2 or newer). Inputs have the same names as the React props; outputs are listed per component.

`<tui-map>`

| Input | Type | Description |
|---|---|---|
| `center` | `LatLng` | Where the map is, as [latitude, longitude]. Changing it moves the map. |
| `zoom` | `number` | Zoom level. Changing it zooms the map. |
| `minZoom?` | `number` | Lowest zoom (read when the map is created). |
| `maxZoom?` | `number` | Highest zoom (read when the map is created). |
| `theme?` | `"light" \| "dark" \| "custom"` | "light" (default), "dark" (re-colors the tiles for night use) or "custom" (leaves every color to your CSS). |
| `attributionControl?` | `boolean` | Show the tile credit line (read when the map is created; default true). |
| `scaleControl?` | `boolean` | Show the scale bar (default true). Read when the map is created. |
| `maxBounds?` | `LatLngBounds \| null` | [south, west, north, east]; changes apply live, null removes the limit |
| `gestureHandling?` | `"greedy" \| "cooperative"` | "cooperative": the wheel zooms only with Ctrl/Cmd and one finger scrolls the page. Read when the map is created. |
| `tiles?` | `string \| TileProviderConfig` | Preset name or config, added when the map is created |

| Output | Payload | Description |
|---|---|---|
| `ready` | `MapController` | Emits the map controller once the map exists. |
| `mapClick` | `MapEventMap["map:click"]` | Emits when the map is clicked. |
| `mapMove` | `MapEventMap["map:move"]` | Emits while the map moves. |
| `mapDblClick` | `MapEventMap["map:dblclick"]` | Emits on a double click. |
| `mapContextMenu` | `MapEventMap["map:contextmenu"]` | Emits on a right click. |

`<tui-tile-layer>`

| Input | Type | Description |
|---|---|---|
| `provider` | `string \| TileProviderConfig` | A preset name ("osm", "topo", "satellite") or a TileProviderConfig. |

`<tui-marker>`

| Input | Type | Description |
|---|---|---|
| `id` | `string` | Unique id of the marker. |
| `position` | `LatLng` | Where it is, as [latitude, longitude]. Changing it moves the marker. |
| `properties?` | `Record<string, unknown>` | Marker properties: icon, label, tooltip, draggable, opacity, zIndex, animation, className. |

| Output | Payload | Description |
|---|---|---|
| `markerClick` | `void` | Emits when the marker is clicked. |

`<tui-india-layer>` (inside a `<tui-map>`)

| Input | Type | Description |
|---|---|---|
| `level?` | `IndiaLayerOptions["level"]` | "auto" (default): states, then districts from `districtZoom`, then pincodes from `pincodes.minZoom` when pincodes are configured. Or fix one. |
| `districtZoom?` | `number` | Zoom at which districts take over from states in "auto" mode (default 6) |
| `labels?` | `IndiaLayerOptions["labels"]` | Names on the map: true (default), false, or an options object. |
| `data?` | `IndiaLayerOptions["data"]` | Values to color the regions by (a choropleth chart) |
| `scale?` | `IndiaLayerOptions["scale"]` | How values become colors: `colors`, `steps`, `domain`, `scale: "log"`, `noData`. |
| `theme?` | `IndiaLayerOptions["theme"]` | "light" (default), "dark" (re-colors the tiles for night use) or "custom" (leaves every color to your CSS). |
| `panel?` | `IndiaLayerOptions["panel"]` | The card with the breadcrumb, totals and legend (default true), or where to put it |
| `legend?` | `IndiaLayerOptions["legend"]` | The color bar of the chart (default true when there is data) |
| `format?` | `IndiaLayerOptions["format"]` | How numbers are written in the tooltip, popup, panel and legend (default compact: 1.2M) |
| `search?` | `IndiaLayerOptions["search"]` | A search box for states, union territories, districts and pincodes (default false) |
| `tooltip?` | `IndiaLayerOptions["tooltip"]` | Hover text. true (default), false, a function, or options. |
| `popup?` | `IndiaLayerOptions["popup"]` | A popup that opens where a region is clicked. false (default), true (a card), a function, or options. |
| `zoomOnClick?` | `boolean` | Zoom to a region when it is clicked (default true). A click always selects it. |
| `states?` | `readonly string[]` | Only these states (names or codes), e.g. ["Kerala"] |
| `disputed?` | `boolean` | Draw the strips that two states both claim (default true) |
| `pincodes?` | `IndiaLayerOptions["pincodes"]` | Pincode areas (19,312, shipped with the library and loaded one state at a time). true, or options. Adds the pincode level (from `minZoom`, default 9) and pincode search. Without this there is no pincode level. |
| `basemap?` | `boolean` | false hides the map's tile layers (a plain chart on your page background); they come back when the layer is removed |
| `fit?` | `boolean` | Zoom the map to India (or to `states`) when the layer is created (default true) |
| `restrict?` | `boolean` | Keep the view inside India (default false) |
| `idPrefix?` | `string` | Prefix for the map feature ids (default "india-") |

| Output | Payload | Description |
|---|---|---|
| `layerReady` | `IndiaLayer` | Emits the layer once it has loaded. |
| `regionSelect` | `IndiaInfo \| null` | Emits the selected region, or null when the selection is cleared. |
| `regionClick` | `IndiaInfo` | Emits the region that was clicked. |
| `regionHover` | `IndiaInfo \| null` | Emits the region under the pointer, or null. |
| `levelChange` | `"states" \| "districts" \| "pincodes"` | Emits "states", "districts" or "pincodes" when the map switches level. |
| `layerError` | `string` | Emits a message when something fails to load. |

`<tui-india-map>`

| Input | Type | Description |
|---|---|---|
| `tiles?` | `string \| TileProviderConfig` | A street map under the regions: a preset name or a TileProviderConfig. Default: none. |
| `center?` | `LatLng` | Starting center (default [22.5, 80]). |
| `zoom?` | `number` | Starting zoom (default 4.5). |
| `minZoom?` | `number` | Lowest zoom (default 3). |
| `maxZoom?` | `number` | Highest zoom (default 19). |
| `level?` | `IndiaLayerOptions["level"]` | "auto" (default): states, then districts from `districtZoom`, then pincodes from `pincodes.minZoom` when pincodes are configured. Or fix one. |
| `districtZoom?` | `number` | Zoom at which districts take over from states in "auto" mode (default 6) |
| `labels?` | `IndiaLayerOptions["labels"]` | Names on the map: true (default), false, or an options object. |
| `data?` | `IndiaLayerOptions["data"]` | Values to color the regions by (a choropleth chart) |
| `scale?` | `IndiaLayerOptions["scale"]` | How values become colors: `colors`, `steps`, `domain`, `scale: "log"`, `noData`. |
| `theme?` | `IndiaLayerOptions["theme"]` | "light" (default), "dark" (re-colors the tiles for night use) or "custom" (leaves every color to your CSS). |
| `panel?` | `IndiaLayerOptions["panel"]` | The card with the breadcrumb, totals and legend (default true), or where to put it |
| `legend?` | `IndiaLayerOptions["legend"]` | The color bar of the chart (default true when there is data) |
| `format?` | `IndiaLayerOptions["format"]` | How numbers are written in the tooltip, popup, panel and legend (default compact: 1.2M) |
| `search?` | `IndiaLayerOptions["search"]` | A search box for states, union territories, districts and pincodes (default false) |
| `tooltip?` | `IndiaLayerOptions["tooltip"]` | Hover text. true (default), false, a function, or options. |
| `popup?` | `IndiaLayerOptions["popup"]` | A popup that opens where a region is clicked. false (default), true (a card), a function, or options. |
| `zoomOnClick?` | `boolean` | Zoom to a region when it is clicked (default true). A click always selects it. |
| `states?` | `readonly string[]` | Only these states (names or codes), e.g. ["Kerala"] |
| `disputed?` | `boolean` | Draw the strips that two states both claim (default true) |
| `pincodes?` | `IndiaLayerOptions["pincodes"]` | Pincode areas (19,312, shipped with the library and loaded one state at a time). true, or options. Adds the pincode level (from `minZoom`, default 9) and pincode search. Without this there is no pincode level. |
| `basemap?` | `boolean` | false hides the map's tile layers (a plain chart on your page background); they come back when the layer is removed |
| `fit?` | `boolean` | Zoom the map to India (or to `states`) when the layer is created (default true) |
| `restrict?` | `boolean` | Keep the view inside India (default false) |
| `idPrefix?` | `string` | Prefix for the map feature ids (default "india-") |

| Output | Payload | Description |
|---|---|---|
| `layerReady` | `IndiaLayer` | Emits the layer once it has loaded. |
| `regionSelect` | `IndiaInfo \| null` | Emits the selected region, or null when the selection is cleared. |
| `regionClick` | `IndiaInfo` | Emits the region that was clicked. |
| `regionHover` | `IndiaInfo \| null` | Emits the region under the pointer, or null. |
| `levelChange` | `"states" \| "districts" \| "pincodes"` | Emits "states", "districts" or "pincodes" when the map switches level. |
| `layerError` | `string` | Emits a message when something fails to load. |


**Plain HTML** (`defineIndiaElement()` from `@tantuui/maps/india`): `<tui-india-map>` with attributes `level`, `district-zoom`, `theme`, `labels`, `search`, `panel`, `legend`, `tooltip`, `popup`, `zoom-on-click`, `states`, `tiles`, `background`, `pincodes`, `pincodes-url`, `borders-districts`, `borders-pincodes`, `picker`, `interactive`, `restrict`. Boolean attributes: present means true, `"false"` means false. Properties `data` and `options` take objects. Events `tuimap-ready`, `tuimap-select`, `tuimap-click`, `tuimap-hover`, `tuimap-levelchange`, `tuimap-error` carry the payload in `event.detail`.


### CSS variables

Set these on the map element (or any parent) from your own CSS. Defaults are in `maps.css`.

**Map and shapes**

| Variable | Default | What it does |
|---|---|---|
| `--tuimap-map-primary` | `#2563eb` | Accent color of controls, selection and keyboard focus. |
| `--tuimap-map-surface` | `#fff` | Background of controls, popups, tooltips and cards. |
| `--tuimap-map-text` | `#1f2937` | Text color on those surfaces. |
| `--tuimap-map-border` | `rgba(0, 0, 0, 0.2)` | Border color of small controls. |
| `--tuimap-map-radius` | `6px` | Corner radius of small controls. |
| `--tuimap-map-shadow` | `0 1px 4px rgba(0, 0, 0, 0.3)` | Shadow of small controls and pins. |
| `--tuimap-map-bg` | `#e5e3df` | Background where there are no tiles. `transparent` lets your page show through. |
| `--tuimap-shape-stroke` | `var(--tuimap-map-primary)` | Outline color of polygons, lines, circles and rectangles. |
| `--tuimap-shape-fill` | `var(--tuimap-shape-stroke)` | Fill color of areas. |
| `--tuimap-shape-stroke-width` | `3px` | Outline width. |
| `--tuimap-shape-stroke-opacity` | `0.9` | Outline opacity. |
| `--tuimap-shape-fill-opacity` | `0.2` | Fill opacity. |
| `--tuimap-shape-fill-opacity-hover` | `0.32` | Fill opacity under the pointer. |
| `--tuimap-route` | `#2563eb` | Color of a route line (set it on the route's element or the map). |

**Drawing**

| Variable | Default | What it does |
|---|---|---|
| `--tuimap-draw-accent` | `var(--tuimap-map-primary)` | Outline and handles of the selected shape, and the rubber band while drawing. |
| `--tuimap-draw-draft-fill` | `color-mix(in srgb, var(--tuimap-draw-accent) 7%, transparent)` | Fill preview while drawing. `transparent` turns it off. |
| `--tuimap-draw-handle-fill` | `#fff` | Fill of the vertex handles. |
| `--tuimap-draw-handle-radius` | `6px` | Size of the vertex handles. |
| `--tuimap-draw-snap` | `#f59e0b` | Color of the ring that shows where a point will snap. |
| `--tuimap-draw-invalid` | `#dc2626` | Color of a shape that is not allowed. |
| `--tuimap-draw-warning` | `#d97706` | Color of a shape that is allowed but suspicious (for example a polygon that crosses itself). |

**Markers, tracking and geofences**

| Variable | Default | What it does |
|---|---|---|
| `--tuimap-pin-color` | `var(--tuimap-map-primary)` | Color of the default marker pin. |
| `--tuimap-vehicle-moving` | `#16a34a` | Color of a moving vehicle. |
| `--tuimap-vehicle-idle` | `#f59e0b` | Color of a vehicle that has stopped. |
| `--tuimap-vehicle-offline` | `#9ca3af` | Color of a vehicle that stopped reporting. |
| `--tuimap-geofence-stroke` | `var(--tuimap-map-primary)` | Geofence outline. |
| `--tuimap-geofence-fill` | `color-mix(in srgb, var(--tuimap-geofence-stroke) 8%, transparent)` | Geofence fill. |
| `--tuimap-geofence-occupied` | `#16a34a` | Geofence color while a vehicle is inside. |

**Form fields (`.tuimap-input`, `.tuimap-select`)**

| Variable | Default | What it does |
|---|---|---|
| `--tuimap-field-bg` | `var(--tuimap-map-surface)` | Background. |
| `--tuimap-field-border` | `var(--tuimap-map-border)` | Border color. |
| `--tuimap-field-radius` | `8px` | Corner radius. |
| `--tuimap-field-height` | `36px` | Height. |
| `--tuimap-field-focus` | `var(--tuimap-map-primary)` | Focus ring color. |

**Popup and tooltip**

| Variable | Default | What it does |
|---|---|---|
| `--tuimap-popup-bg` | `var(--tuimap-map-surface)` | Popup background. |
| `--tuimap-popup-color` | `var(--tuimap-map-text)` | Popup text color. |
| `--tuimap-popup-radius` | `10px` | Popup corner radius. |
| `--tuimap-popup-border` | `0` | Popup border, for example `2px solid #4f46e5`. |
| `--tuimap-popup-shadow` | `0 6px 24px rgba(0, 0, 0, 0.25)` | Popup shadow. |
| `--tuimap-popup-padding` | `10px 30px 10px 14px` | Popup padding (the right side leaves room for the close button). |
| `--tuimap-popup-max-width` | `280px` | Popup maximum width. |
| `--tuimap-tooltip-bg` | `rgba(17, 24, 39, 0.94)` | Marker tooltip background. |
| `--tuimap-tooltip-color` | `#fff` | Marker tooltip text color. |
| `--tuimap-tooltip-radius` | `7px` | Marker tooltip corner radius. |
| `--tuimap-tooltip-padding` | `4px 9px` | Marker tooltip padding. |
| `--tuimap-tooltip-size` | `12px` | Marker tooltip font size. |
| `--tuimap-tooltip-max-width` | `260px` | Marker tooltip maximum width. |

**Directions panel (can be set on the panel itself)**

| Variable | Default | What it does |
|---|---|---|
| `--tuimap-dir-accent` | `var(--tuimap-map-primary, #2563eb)` | Selected mode, hover and focus color. |
| `--tuimap-dir-border` | `var(--tuimap-map-border, rgba(100, 116, 139, 0.45))` | Button border color. |
| `--tuimap-dir-text` | `var(--tuimap-map-text, #1f2937)` | Text color. |
| `--tuimap-dir-bg` | `var(--tuimap-map-surface, #fff)` | Background. |
| `--tuimap-dir-radius` | `8px` | Button corner radius. |
| `--tuimap-dir-hover` | `12% of the accent color` | Background of a hovered button or step. |

**India map (set by the `theme` option, or in your CSS when no theme is given)**

| Variable | Default | What it does |
|---|---|---|
| `--tuimap-india-fill` | `#e0e7ff` | Region fill when there is no chart data. |
| `--tuimap-india-fill-opacity` | `1` | Region fill opacity. Below 1 the street map shows through. |
| `--tuimap-india-no-data` | `#e5e7eb` | Fill of regions without a value in the chart. |
| `--tuimap-india-hover-opacity` | `0.75` | Fill opacity under the pointer. |
| `--tuimap-india-state-stroke` | `#334155` | State border color. |
| `--tuimap-india-state-width` | `1.4px` | State border width. |
| `--tuimap-india-district-stroke` | `#64748b` | District border color. |
| `--tuimap-india-district-width` | `0.6px` | District border width. |
| `--tuimap-india-pincode-stroke` | `#94a3b8` | Pincode border color. |
| `--tuimap-india-pincode-width` | `0.5px` | Pincode border width. |
| `--tuimap-india-selected` | `var(--tuimap-map-primary)` | Border color of the selected region. |
| `--tuimap-india-selected-width` | `3px` | Border width of the selected region. |
| `--tuimap-india-disputed-fill` | `#cbd5e1` | Fill of strips two states both claim. |
| `--tuimap-india-disputed-stroke` | `#94a3b8` | Border of those strips. |
| `--tuimap-india-label` | `#1e293b` | Name color. |
| `--tuimap-india-label-halo` | `rgba(255, 255, 255, 0.9)` | Outline around names. |
| `--tuimap-india-label-font` | `system-ui, sans-serif` | Name font family. |
| `--tuimap-india-label-weight` | `(per kind)` | Name font weight for every kind (the `labels.weight` option sets it). |
| `--tuimap-india-state-label-weight` | `800` | State name font weight. |
| `--tuimap-india-district-label-weight` | `500` | District name font weight. |
| `--tuimap-india-radius` | `12px` | Corner radius of the cards, search box, dropdowns and directions panel. |
| `--tuimap-india-border` | `transparent` | Border color of those cards. |
| `--tuimap-india-shadow` | `0 2px 12px rgba(0, 0, 0, 0.25)` | Shadow of those cards. |
| `--tuimap-india-panel-bg` | `var(--tuimap-map-surface)` | Background of the panel, search box and dropdowns. |
| `--tuimap-india-panel-padding` | `10px 12px` | Padding of the panel. |
| `--tuimap-india-tip-bg` | `var(--tuimap-map-surface)` | Tooltip background. |
| `--tuimap-india-tip-color` | `var(--tuimap-map-text)` | Tooltip text color. |
| `--tuimap-india-tip-radius` | `70% of --tuimap-india-radius` | Tooltip corner radius. |
| `--tuimap-india-tip-padding` | `8px 11px` | Tooltip padding. |
| `--tuimap-india-tip-max-width` | `280px` | Tooltip maximum width. |

**Layout**

| Variable | Default | What it does |
|---|---|---|
| `--tuimap-inset-left` | `12px` | Space kept free on the left (for a side panel); controls and the zoom buttons move over. |
| `--tuimap-inset-right` | `12px` | Space kept free on the right. |
| `--tuimap-inset-top-right` | `12px` | Space kept free at the top of the right corner. |
| `--tuimap-toolbar-inset-left` | `0px` | Space on the left that the drawing toolbar keeps clear (for a side panel and the zoom buttons). |
| `--tuimap-toolbar-inset-right` | `0px` | Space on the right that the drawing toolbar keeps clear (for search boxes). The toolbar is centered between this and `--tuimap-toolbar-inset-left`, and its buttons wrap when the space is narrow. |

**Drawing toolbar**

| Variable | Default | What it does |
|---|---|---|
| `--tuimap-toolbar-bg` | `the map surface color` | Background of the drawing toolbar. |
| `--tuimap-toolbar-color` | `the map text color` | Text and icon color of the drawing toolbar. |
| `--tuimap-toolbar-radius` | `14px` | Corner radius of the drawing toolbar. |
| `--tuimap-toolbar-shadow` | `0 4px 18px rgba(0,0,0,.28)` | Shadow of the drawing toolbar. |
| `--tuimap-toolbar-gap` | `6px` | Gap between the bar and its hint when the toolbar is at the left or right. |
| `--tuimap-tool-size` | `36px` | Width and height of a tool button. |
| `--tuimap-tool-radius` | `10px` | Corner radius of a tool button. |
| `--tuimap-tool-active-bg` | `the map primary color` | Background of the active tool (and the hover tint). |
| `--tuimap-tool-active-color` | `#fff` | Icon color of the active tool. |
| `--tuimap-hint-bg` | `rgba(17,24,39,.82)` | Background of the toolbar hint. |
| `--tuimap-hint-color` | `#fff` | Text color of the toolbar hint. |


<!-- api:end -->

## Security

Report problems privately (see `SECURITY.md` in the repository). The library never builds HTML from data, requests only the hosts you configure (tile servers, plus OpenStreetMap search and routing by default; all replaceable), has two small runtime dependencies, runs no install scripts, and is published with npm provenance and a software bill of materials.

## License

MIT
