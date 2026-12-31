# 0001: One package with subpath exports

Status: accepted. Supersedes the multi-package layout in section 5 of the product spec.

The other TantuUI libraries (calendar, file gallery) ship one package: a framework-neutral core plus React, Vue and Angular bindings as subpaths. Maps does the same: `@tantuui/maps`, `/core`, `/react`, `/vue`, `/angular`.

- The core never imports a framework. A test checks this.
- Frameworks are optional peer dependencies, so unused bindings cost nothing in an app bundle.
- Bindings import the library by name; `scripts/build-frameworks.mjs` rewrites that to relative paths in `dist/`.
- The map renderer is our own `TuiMapEngine` (`src/engine/tui/`) behind `MapEngineAdapter`; Leaflet was removed (supersedes the spec decision to start on Leaflet). `MemoryEngine` is the headless engine for tests.
- Later spec capabilities (drawing, tracking, renderers, AI) become more subpaths of the same package.
- Add-ons (`/draw`, `/tracking`, `/layers`, `/geo`) talk to the map only through the controller and the engine `surface` (screen/geo conversion, overlays, navigation pause). They never import the engine, so another engine can host them.
- Zoom is continuous (fractional). Tiles are drawn from the nearest whole level and scaled; older levels stay until the new one has loaded.
- CARTO presets were removed: their public basemap URLs now answer every request with an "API key required" tile.
- India map (`/india`): the boundaries are a separate subpath so other apps do not carry them. `scripts/build-india-data.mjs` writes `src/india/data.generated.ts` (delta-encoded, 4 decimals). Borders are simplified with mapshaper, which keeps shared borders shared, so merging districts into states leaves no gaps. District codes are our own (`KL-idukki`). Strips two states both claim are kept apart as `disputed`, not given to either state.
- Pincode areas (19k) are part of the library as one lazily imported module per state (`src/india/pincode-data`), so a bundler makes a chunk per state and the app hosts nothing. An index module serves pincode search. `baseUrl` stays as an override for self-hosting.
- Names are sized from the free width and height through each region's label point (computed at build time), so sizing costs a few multiplications per frame.
- Theme values become CSS variables on the map element, only when a `theme` option is given, so app CSS wins otherwise. Selection is a separate border-only feature; no SVG `filter` is used anywhere, because a filter is clipped to the shape's box and draws a rectangle.
- The tooltip is the layer's own element (it can hold elements); the popup uses the engine's popup with content set at click time.
- Framework components (React, Vue, Angular) import the India subpath dynamically so the data is its own chunk; `build-frameworks.mjs` rewrites `@tantuui/maps/india` to a relative path.
- States and districts are both map features. A CSS class on the map (`tuimap-india--states` / `--districts`) swaps which set is visible, so a zoom change costs one class toggle, not 700 updates.
- Form fields: library CSS defines `.tuimap-input` / `.tuimap-select`, and the controls' own inputs are written so page CSS cannot leak in.

- Demo code should only set options. Calculations the demo used to do (bounds from points, moving test vehicles, a mock server, geofences from shapes, shape names and popups, GeoJSON file save and open, directions, sample points and chart data, state lists) moved into the library with the demo calling them.
- Controls sort into fixed slots (`CONTROL_ORDER`). `setVisible()` hides a control but keeps its slot unless `keepSpace: false`, so toggling one never moves another.
- The Studio's Tools and India chart are a dock under the mode tabs, not modes, so they combine with any mode.
- Supply chain: exact versions for every dependency, lockfile integrity, `ignore-scripts=true`, pinned GitHub Actions, npm provenance, a CycloneDX SBOM written from the lockfile (`npm sbom` returns nothing for this project), data sources pinned by commit and SHA-256, and `npm run security` checking all of it plus the contents of the built package. It is a checklist of what can be verified here, not an outside score.
- ESLint (flat config, type-aware) forbids building HTML or evaluating strings in the library. Framework bindings lint against `tsconfig.lint.json`, which maps the library name to its source, so lint works on a fresh clone.
- The API reference in both READMEs is generated from the TypeScript source (`npm run docs`; `npm run check` fails if it is stale), and CSS variables must be documented or the generator fails.

