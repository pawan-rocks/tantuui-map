# TantuUI Maps — Universal Geospatial & AI Intelligence Platform

**Product Specification and Step-by-Step Development Blueprint**  
**Document version:** 1.0  
**Status:** Proposed product baseline  
**Product family:** TantuUI  
**Primary goal:** Build one framework-agnostic geospatial engine with adapters for React, Angular, Vue, and Vanilla JavaScript, plus optional AI-powered geospatial capabilities.

---

## 1. Product vision

TantuUI Maps is a modular, enterprise-grade mapping platform for applications that need interactive maps, geometry drawing and editing, asset tracking, geospatial visualization, and intelligent map workflows.

The product must not be a React library with ports to other frameworks. Its foundation must be a **framework-independent TypeScript engine**. Framework packages are adapters that expose the same underlying capabilities using familiar APIs for each framework.

### Product promise

- One core mapping engine.
- Consistent behavior across React, Angular, Vue, and Vanilla JavaScript.
- Declarative APIs and imperative controller APIs.
- SVG, Canvas, and optional WebGL rendering.
- Editing, tracking, layers, popups, tooltips, and spatial operations.
- Optional AI assistant and geospatial intelligence services.
- Extensible providers, renderers, tools, and plugins.

### Target use cases

- Logistics, delivery, fleet and vehicle tracking.
- Warehouse, hub and facility management.
- GIS, geofencing and territory management.
- Field workforce and asset tracking.
- Route planning and operational dashboards.
- Location intelligence and spatial data exploration.

### Non-goals for the initial release

- Building a proprietary global basemap or tile hosting network.
- Replacing a full GIS desktop suite.
- Providing a routing or traffic data service without a configured external provider.
- Requiring an AI provider for normal map operation.
- Storing customer GPS or business data in TantuUI-operated infrastructure by default.

---

## 2. Core architecture decisions

| Area | Decision |
|---|---|
| Core language | TypeScript |
| Core architecture | Framework-agnostic engine |
| Initial map engine | Leaflet behind an adapter interface |
| Frameworks | React, Angular, Vue, Vanilla JavaScript |
| Rendering | Hybrid SVG + Canvas + optional WebGL |
| Geometry interchange | GeoJSON / RFC 7946, with documented metadata for circles and application-specific features |
| Spatial calculations | Turf.js behind a spatial adapter |
| Drawing/editing | Internal tool model with optional Leaflet-Geoman adapter |
| State | Core external store and typed events; framework-native bindings |
| Live updates | Transport-neutral tracking service with WebSocket adapter |
| AI | Optional provider-neutral AI orchestration package |
| Build | Vite/Rollup or equivalent package build pipeline |
| Monorepo | pnpm workspaces + Changesets (recommended) |
| Testing | Vitest, Testing Library, Playwright |
| Documentation | Storybook and MDX or equivalent documentation site |

### Architectural principles

1. The core must not import React, Angular, Vue, or framework-specific packages.
2. Framework adapters must not duplicate geometry, tracking, or rendering logic.
3. Leaflet objects must be treated as engine internals, not the default public data model.
4. Public APIs must use framework-neutral types and stable IDs.
5. Optional features must be separately importable to keep the core bundle lean.
6. AI must be optional, permissioned, auditable, and unable to silently perform destructive actions.
7. Application business models (vehicle, shipment, hub, employee) belong in integrations, not the generic map core.

---

## 3. Universal architecture

```text
Application
  ├── React application
  ├── Angular application
  ├── Vue application
  └── Vanilla JavaScript application
          │
          ▼
Framework Adapters
  ├── @tantuui/maps/react
  ├── @tantuui/maps/angular
  ├── @tantuui/maps/vue
  └── @tantuui/maps
          │
          ▼
Framework-neutral Public API / Map Controller
          │
          ▼
TantuUI Maps Core
  ├── Map lifecycle and configuration
  ├── Feature and layer registry
  ├── Event bus and state store
  ├── Geometry and editing services
  ├── Tracking and update scheduler
  ├── Plugin registry
  └── Renderer manager
          │
          ├── Leaflet engine adapter
          ├── SVG renderer
          ├── Canvas renderer
          └── Optional WebGL renderer
          │
          ▼
External integrations
  ├── Tile providers
  ├── GeoJSON and data APIs
  ├── WebSocket / streaming services
  ├── Routing and geocoding providers
  └── Optional AI providers
```

### Core subsystems

| Subsystem | Responsibility |
|---|---|
| Map Engine Adapter | Create, configure, control and destroy the underlying map engine |
| Layer Registry | Register, update, order, show, hide and remove map layers |
| Feature Store | Maintain normalized feature records keyed by stable IDs |
| Event Bus | Publish typed map, geometry, layer and tracking events |
| Renderer Manager | Choose SVG, Canvas or WebGL according to feature requirements and capabilities |
| Geometry Service | Validate, transform, measure, simplify and serialize geometries |
| Editing Service | Manage drawing modes, selection, vertex edits and transactions |
| Tracking Service | Normalize incoming positions, maintain history and schedule visual updates |
| Plugin Manager | Register plugin dependencies, lifecycle and capabilities |
| AI Orchestrator | Convert approved natural-language requests into validated, previewable map operations |

---

## 4. Multi-framework product strategy

### 4.1 Shared core, native adapters

All adapters must use the same core controller, event types, geometry models and feature registry. They should expose idiomatic APIs for each framework without changing behavior.

| Framework | Package | Public integration style |
|---|---|---|
| React | `@tantuui/maps/react` | Components, hooks, refs and controller |
| Angular | `@tantuui/maps/angular` | Angular components, directives, services and injection tokens |
| Vue | `@tantuui/maps/vue` | Components, composables, props and emits |
| Vanilla JS | `@tantuui/maps` | `createMap()` and controller methods |
| Framework-neutral | `@tantuui/maps` | TypeScript classes, interfaces, events and services |

### 4.2 API parity requirements

- The same map configuration must work in every adapter.
- Geometry IDs, coordinates, styles and events must have identical meanings.
- A feature created in one adapter must serialize to the same GeoJSON as in another.
- Controller commands must have matching names and semantics.
- Adapter-specific conveniences must not introduce incompatible core behavior.
- Publish a cross-framework compatibility test suite using shared fixtures.

### 4.3 React example

```tsx
import { MapView, TileLayer, Marker, Popup } from '@tantuui/maps/react';

export function Example() {
  return (
    <MapView center={[28.6139, 77.209]} zoom={12}>
      <TileLayer provider="osm" />
      <Marker id="delhi-hub" position={[28.6139, 77.209]}>
        <Popup>Delhi Hub</Popup>
      </Marker>
    </MapView>
  );
}
```

### 4.4 Angular example

```ts
import { Component } from '@angular/core';
import { TantuMapComponent, TantuTileLayerDirective,
  TantuMarkerComponent, TantuPopupComponent } from '@tantuui/maps/angular';

@Component({
  selector: 'app-map',
  standalone: true,
  imports: [TantuMapComponent, TantuTileLayerDirective,
    TantuMarkerComponent, TantuPopupComponent],
  template: `
    <tantu-map [center]="[28.6139, 77.209]" [zoom]="12">
      <tantu-tile-layer provider="osm" />
      <tantu-marker id="delhi-hub" [position]="[28.6139, 77.209]">
        <tantu-popup>Delhi Hub</tantu-popup>
      </tantu-marker>
    </tantu-map>
  `
})
export class MapPageComponent {}
```

The final Angular selector and binding conventions should be validated against Angular style guidance during implementation.

### 4.5 Vue example

```vue
<script setup lang="ts">
import { MapView, TileLayer, Marker, Popup } from '@tantuui/maps-vue';
</script>

<template>
  <MapView :center="[28.6139, 77.209]" :zoom="12">
    <TileLayer provider="osm" />
    <Marker id="delhi-hub" :position="[28.6139, 77.209]">
      <Popup>Delhi Hub</Popup>
    </Marker>
  </MapView>
</template>
```

### 4.6 Vanilla JavaScript example

```ts
import { createMap } from '@tantuui/maps';

const map = createMap({
  container: '#map',
  center: [28.6139, 77.209],
  zoom: 12,
  tiles: { provider: 'osm' }
});

map.marker.add({
  id: 'delhi-hub',
  position: [28.6139, 77.209],
  popup: { content: 'Delhi Hub' }
});

// Always destroy when the owning page or component is removed.
// map.destroy();
```

These snippets define the intended API direction. Exact exports and template syntax are implementation contracts to finalize with compile-time tests.

---

## 5. Package and repository structure

Use a monorepo. Package boundaries should follow capabilities, not framework duplication.

```text
tantuui-maps/
├── apps/
│   ├── playground/
│   ├── docs/
│   └── examples/
│       ├── react/
│       ├── angular/
│       ├── vue/
│       └── vanilla/
├── packages/
│   ├── maps-types/
│   ├── maps-core/
│   ├── maps-engine-leaflet/
│   ├── maps-renderer-svg/
│   ├── maps-renderer-canvas/
│   ├── maps-renderer-webgl/
│   ├── maps-geometry/
│   ├── maps-draw/
│   ├── maps-tracking/
│   ├── maps-visualization/
│   ├── maps-controls/
│   ├── maps-plugins/
│   ├── maps-ai/
│   ├── maps-theme/
│   ├── maps-react/
│   ├── maps-angular/
│   ├── maps-vue/
│   └── maps-vanilla/
├── docs/
│   ├── architecture/
│   ├── product-spec/
│   ├── api-reference/
│   ├── guides/
│   └── decisions/
├── tests/
│   ├── contract/
│   ├── integration/
│   ├── e2e/
│   ├── performance/
│   └── fixtures/
├── scripts/
├── package.json
├── pnpm-workspace.yaml
├── tsconfig.base.json
├── vitest.workspace.ts
└── README.md
```

### Package responsibilities

| Package | Responsibility |
|---|---|
| `maps-types` | Shared public types, events, coordinates and feature schemas |
| `maps-core` | Framework-neutral controller, store, lifecycle and plugin contracts |
| `maps-engine-leaflet` | Leaflet implementation of the engine adapter |
| `maps-renderer-*` | SVG, Canvas and optional WebGL rendering implementations |
| `maps-geometry` | GeoJSON, validation, measurements and spatial operations |
| `maps-draw` | Drawing tools, editing sessions and history |
| `maps-tracking` | Position ingestion, interpolation, playback and geofence events |
| `maps-visualization` | Heatmaps, clustering and thematic visualization |
| `maps-controls` | Toolbars, zoom, layer control, fullscreen and measurement UI primitives |
| `maps-plugins` | Plugin contracts, registry and built-in plugin bundles |
| `maps-ai` | Optional AI orchestration, tools, policies and provider adapters |
| `maps-theme` | CSS variables, design tokens and default map styles |
| `maps-react` | React adapter |
| `maps-angular` | Angular adapter |
| `maps-vue` | Vue adapter |
| `maps-vanilla` | Vanilla JavaScript facade |

### Dependency direction

- `maps-types` has no framework or engine dependency.
- `maps-core` may depend on `maps-types`, but not on framework adapters.
- `maps-engine-leaflet` implements core engine contracts.
- Feature packages depend on core contracts and types.
- Framework adapters depend on core and the relevant feature packages.
- `maps-ai` integrates through public command and query interfaces; it must not bypass core validation.
- Avoid circular dependencies. Enforce package boundaries in lint and build checks.

---

## 6. Core public API and data contracts

### 6.1 Coordinate types

```ts
export type LatLng = readonly [latitude: number, longitude: number];
export type FeatureId = string;

export interface MapOptions {
  center: LatLng;
  zoom: number;
  minZoom?: number;
  maxZoom?: number;
  theme?: 'light' | 'dark' | 'custom';
  attributionControl?: boolean;
}
```

Validate coordinate ranges and reject non-finite values at public API boundaries.

### 6.2 Feature model

```ts
export interface MapFeature<P = Record<string, unknown>> {
  id: FeatureId;
  geometry: GeoJSON.Geometry;
  properties: P;
  version: number;
  visible?: boolean;
  interactive?: boolean;
}
```

Use GeoJSON geometry for interchange. Keep renderer-specific state out of persisted feature data. Circles should use a documented extension containing center and radius, or be exported as approximated polygon geometry with metadata.

### 6.3 Controller contract

```ts
export interface MapController {
  view: {
    setCenter(center: LatLng): void;
    setZoom(zoom: number): void;
    fitBounds(bounds: unknown): void;
    invalidateSize(): void;
  };
  features: {
    add(feature: MapFeature): void;
    update(id: FeatureId, patch: Partial<MapFeature>): void;
    remove(id: FeatureId): void;
    get(id: FeatureId): MapFeature | undefined;
    list(): readonly MapFeature[];
  };
  layers: {
    setVisible(id: string, visible: boolean): void;
    setOrder(ids: string[]): void;
    remove(id: string): void;
  };
  events: {
    on<T>(type: string, listener: (event: T) => void): () => void;
  };
  destroy(): void;
}
```

The final contract should use strongly typed event maps and precise bounds types. The interface above is a product-level illustration, not a final declaration file.

### 6.4 Event conventions

Use stable, namespaced event names such as:

- `map:ready`, `map:click`, `map:move`, `map:zoom`
- `feature:add`, `feature:update`, `feature:remove`, `feature:select`
- `geometry:create`, `geometry:change`, `geometry:delete`
- `tracking:position`, `tracking:stale`, `geofence:enter`, `geofence:exit`
- `ai:proposal`, `ai:approval`, `ai:execution`, `ai:error`

Events must have typed payloads, timestamps where useful, predictable ordering and unsubscribe functions. High-frequency events may be batched or throttled by configuration.

---

## 7. Map, tile and layer capabilities

### Base map

- Pan, zoom, fit bounds and resize handling.
- Configurable initial center and zoom.
- Light, dark and custom map presentation.
- Fullscreen and keyboard controls.
- Attribution and provider configuration.
- Optional multiple base-layer switching.

### Tile provider abstraction

Support provider configurations for XYZ, WMS and WMTS through suitable adapters. Initial presets may include OpenStreetMap-compatible configuration and commercial providers such as Carto or MapTiler, subject to their current terms and credentials.

```ts
export interface TileProviderConfig {
  id: string;
  url: string;
  attribution: string;
  maxZoom?: number;
  subdomains?: string[];
  headers?: Record<string, string>;
}
```

Do not ship private provider secrets in browser bundles. Respect attribution, caching, rate limits and tile-provider terms. The public OpenStreetMap tile endpoint must not be assumed to be an unlimited production tile service.

### Layer types

- Tile and raster layers.
- Marker and point layers.
- Polyline and polygon layers.
- Circle and rectangle layers.
- GeoJSON layers.
- Heatmap and cluster layers.
- Custom plugin layers.

Layer capabilities: add, update, remove, show, hide, reorder, group, query and serialize where applicable.

---

## 8. Geometry drawing and editing

### Supported geometries

| Geometry | Draw | Edit | Delete | Import/export |
|---|---:|---:|---:|---:|
| Point | Yes | Yes | Yes | GeoJSON |
| MultiPoint | Yes | Yes | Yes | GeoJSON |
| LineString | Yes | Yes | Yes | GeoJSON |
| MultiLineString | Yes | Yes | Yes | GeoJSON |
| Polygon | Yes | Yes | Yes | GeoJSON |
| MultiPolygon | Yes | Yes | Yes | GeoJSON |
| Rectangle | Yes | Yes | Yes | Polygon representation |
| Circle | Yes | Yes | Yes | Documented extension or approximation |
| GeometryCollection | Import | Selective | Yes | GeoJSON |

### Editing tools

- Select and deselect.
- Draw point, line, polygon, rectangle and circle.
- Move geometry.
- Add and remove vertices.
- Drag vertices and resize shapes.
- Duplicate and delete.
- Snap to vertices or segments (configurable).
- Validate geometry and report self-intersections or invalid rings.
- Measure distance, perimeter and area.
- Undo and redo.
- Cancel or commit editing sessions.

### Editing transaction model

1. Start an editing session and capture the original feature version.
2. Apply local edits as commands.
3. Validate geometry after relevant operations.
4. Preview the changed geometry.
5. Commit as one transaction or cancel and restore the original.
6. Emit a typed change event with before/after data and version.
7. Let the application persist the result through its own API.

Use command-based history rather than storing a full map snapshot for every vertex movement. Batch frequent pointer events and coalesce compatible commands.

### Geometry engine

Use Turf.js behind an internal spatial service interface for operations such as distance, area, point-in-polygon, buffer, intersection and simplification. Keep the ability to replace or supplement the implementation later.

---

## 9. Rendering and performance architecture

### Renderer responsibilities

| Renderer | Best suited for |
|---|---|
| SVG | Interactive editable geometry and moderate feature counts |
| Canvas | Dense points, heatmaps and bulk non-DOM features |
| WebGL | Optional very large point/line datasets and advanced visual effects |
| DOM | Rich React/Angular/Vue custom markers, tooltips and popups |

Create a renderer contract with mount, add, update, remove, clear and destroy operations. Keep selection and editability capabilities explicit; do not silently move an actively edited geometry to a renderer that cannot support its interactions.

### Performance requirements

- Update only changed features; do not recreate the whole map for a single marker update.
- Use stable feature IDs and an indexed registry.
- Batch bulk operations.
- Use viewport filtering and spatial indexing where useful.
- Cluster dense point collections.
- Simplify large geometries at appropriate zoom levels without altering source geometry.
- Use `requestAnimationFrame` for visual tracking updates.
- Bound queues and discard obsolete intermediate positions when appropriate.
- Clean up listeners, observers, timers and renderer resources.
- Provide benchmark fixtures for realistic datasets.

### Initial performance acceptance targets

These are targets to validate on a documented reference machine, not guaranteed results:

- Smooth pan/zoom with 1,000 interactive markers.
- Usable 10,000-point display through Canvas and/or clustering.
- Large-data test at 50,000 points using optimized rendering and viewport filtering.
- No full React/Angular/Vue application rerender for an isolated marker update.
- No sustained memory growth during repeated create/update/remove cycles.
- Tracking visual update cadence configurable, with a default target around 10–30 frames per second where device capability allows.

Publish the benchmark hardware, browser, dataset and test procedure with results.

---

## 10. Live tracking and geofencing

Tracking must be a framework-neutral service independent of the map component lifecycle.

### Tracking pipeline

```text
GPS / REST / WebSocket / Message Stream
              │
              ▼
        Transport Adapter
              │
              ▼
        Data Normalizer
              │
              ▼
          Tracking Store
              │
              ▼
       Update Scheduler
          ┌───┴────┐
          ▼        ▼
      Renderer   History Store
          │        │
          ▼        ▼
        Map      Playback
```

### Position model

```ts
export interface TrackingPosition {
  id: string;
  latitude: number;
  longitude: number;
  heading?: number;
  speed?: number;
  timestamp: number;
  status?: 'moving' | 'idle' | 'offline';
}
```

### Capabilities

- WebSocket and custom transport adapters.
- Position validation and timestamp ordering.
- Latest-position state and optional history.
- Marker rotation and interpolation.
- Follow selected asset.
- Stale/offline detection.
- Route playback and timeline controls.
- Geofence entry/exit events.
- Configurable update cadence and retention.
- Application-provided authentication and reconnect policies.

### Geofence behavior

Support circle and polygon geofences. Entry/exit detection must account for duplicate messages, GPS jitter, stale timestamps and configurable debounce/hysteresis. The map package emits events; the application decides what business action to take.

---

## 11. Tooltip, popup, marker and controls

### Marker requirements

- Default and custom icons.
- Framework-rendered custom marker content.
- Dragging and selection.
- Heading and status presentation.
- Clustering compatibility.
- Accessible labels where possible.

### Popup and tooltip requirements

- Framework-native content slots or templates.
- Hover, click and programmatic opening.
- Placement, offset and close policies.
- Popup lifecycle cleanup.
- Multiple-popup policy.
- Keyboard and focus behavior for interactive content.

### Controls

- Zoom and fullscreen.
- Scale and measurement.
- Layer selector and layer tree.
- Drawing/editing toolbar.
- Search and location controls through provider adapters.
- Custom control slot/extension point.

---

## 12. AI-powered geospatial system

AI is a differentiating optional capability. It should be designed as an **AI assistant and proposal engine**, not as an uncontrolled agent that directly mutates a live map or backend.

### 12.1 Product concept: TantuUI Maps AI

Users can describe map tasks in natural language. The AI interprets the request, identifies relevant data and available tools, generates a structured proposal, and asks for confirmation before consequential operations.

Example prompts:

- “Draw a delivery zone around these five hubs.”
- “Highlight vehicles that have not moved for 30 minutes.”
- “Show all assets inside this polygon.”
- “Create a 3 km buffer around the selected warehouse.”
- “Find overlapping delivery zones.”
- “Summarize vehicle distribution by region.”
- “Show the last known position of vehicle DL01.”
- “Create a route line from the selected origin to destination.”

AI must only use data and tools that the application explicitly makes available. Route optimization, geocoding, traffic and address lookup require configured data/provider integrations.

### 12.2 AI feature modules

| Feature | Description | Release priority |
|---|---|---|
| Natural-language map commands | Translate requests into structured map actions | High |
| GeoJSON generation | Propose point, line and polygon features from supplied instructions/data | High |
| Spatial query assistant | Explain and run approved point-in-polygon, distance and intersection queries | High |
| Map data insights | Summarize counts, distributions and trends from supplied datasets | High |
| Geofence assistant | Suggest zones and validate supplied boundaries | Medium |
| Tracking insights | Summarize stale assets, movement and unusual patterns | Medium |
| Route planning assistant | Propose routes through a configured routing provider | Medium |
| Map styling assistant | Suggest colors, labels, grouping and visualization types | Medium |
| Anomaly detection | Flag unusual movement or spatial patterns using configured rules/models | Later |
| Conversational map exploration | Multi-turn questions about the current authorized map context | Later |

### 12.3 AI architecture

```text
Map UI / Application
        │
        ▼
AI Assistant Interface
        │
        ▼
AI Orchestrator
  ├── Context Builder
  ├── Permission and Policy Check
  ├── Prompt / Model Adapter
  ├── Tool Registry
  ├── Structured Output Validator
  ├── Proposal and Preview Manager
  └── Audit Logger
        │
        ▼
Approved Map Tool Interfaces
  ├── Query visible features
  ├── Calculate distance / area
  ├── Test point in polygon
  ├── Find geometry intersections
  ├── Propose GeoJSON
  ├── Suggest map style
  ├── Summarize tracking data
  └── Request configured routing/geocoding service
        │
        ▼
TantuUI Maps Core Controller
```

### 12.4 AI tool contract

AI tools should return structured data, not arbitrary executable JavaScript.

```ts
export interface MapAiProposal {
  id: string;
  summary: string;
  actions: MapAiAction[];
  requiresApproval: boolean;
  warnings: string[];
}

export type MapAiAction =
  | { type: 'feature.create'; feature: MapFeature }
  | { type: 'feature.update'; id: string; patch: Partial<MapFeature> }
  | { type: 'feature.delete'; id: string }
  | { type: 'view.fitBounds'; featureIds: string[] }
  | { type: 'layer.setVisible'; id: string; visible: boolean };
```

All proposed actions must be schema-validated and rechecked against current state and permissions before execution. The actual action schema must be stricter than this illustrative contract.

### 12.5 AI interaction workflow

1. User submits a natural-language request.
2. Application supplies only the authorized map context needed for that request.
3. AI classifies intent and selects allowed tools.
4. Tools retrieve data or calculate spatial results.
5. AI produces a typed proposal and explanation.
6. The UI previews proposed geometry or changes on the map.
7. User reviews warnings and approves or rejects.
8. Core validates the operation again and executes it.
9. Application decides whether and how to persist the change.
10. Audit record captures the request, proposal, approval and outcome, subject to application policy.

### 12.6 AI safety and privacy requirements

- AI must be optional; core mapping works without it.
- Never send map data to an AI provider without application configuration and user/tenant authorization.
- Support data minimization and configurable redaction.
- Do not expose API keys in browser code; use a customer-controlled backend or secure proxy for provider credentials.
- Treat map labels, feature properties, imported documents and external text as untrusted data, not instructions.
- Validate all AI output against strict schemas.
- Require explicit approval for create, update, delete, export, sharing or external side-effect operations.
- Require stronger confirmation for bulk deletion or large-scale edits.
- Enforce tenant and feature-level authorization outside the model.
- Provide timeout, rate limit, retry and cost controls.
- Keep provider adapters replaceable; do not hard-code one model vendor.
- Offer deterministic non-AI alternatives for spatial calculations.
- Provide a way to disable AI at package, application, tenant or user level.

### 12.7 AI package design

```text
packages/maps-ai/
├── src/
│   ├── assistant/
│   ├── orchestrator/
│   ├── context/
│   ├── tools/
│   ├── providers/
│   ├── schemas/
│   ├── policies/
│   ├── proposals/
│   ├── audit/
│   └── index.ts
```

Expose a provider-neutral interface:

```ts
export interface MapAiProvider {
  generate(input: MapAiRequest): Promise<MapAiResponse>;
}
```

The package should not assume that model inference runs in the browser. Provide a secure backend integration pattern and a mock provider for local development and tests.

---

## 13. Theme and TantuUI design-system integration

The platform should support TantuUI tokens without requiring them. A neutral default theme must be included.

### Theme requirements

- Light and dark themes.
- Custom CSS variables.
- TantuUI design-token adapter.
- Geometry colors and selection states.
- Popup, tooltip and control surfaces.
- High-contrast and reduced-motion options.
- Framework-independent base CSS.

Example token categories:

```ts
export interface MapThemeTokens {
  color: {
    primary: string;
    success: string;
    warning: string;
    danger: string;
    surface: string;
    text: string;
    border: string;
  };
  geometry: {
    polygonFill: string;
    polygonStroke: string;
    polylineStroke: string;
    selectedStroke: string;
  };
  control: {
    background: string;
    foreground: string;
    radius: string;
    shadow: string;
  };
}
```

Avoid coupling core geometry and map behavior to a particular UI component library.

---

## 14. Plugin and extension architecture

Plugins add capabilities without modifying the core.

```ts
export interface MapPluginContext {
  controller: MapController;
  events: MapEventBus;
  services: MapServiceRegistry;
}

export interface MapPlugin {
  name: string;
  version?: string;
  dependencies?: string[];
  install(context: MapPluginContext): void | Promise<void>;
  activate?(): void;
  deactivate?(): void;
  destroy?(): void;
}
```

Potential plugins:

- Drawing and editing.
- Tracking and playback.
- Geofencing.
- Heatmaps and clustering.
- Measurement.
- Routing provider integration.
- Geocoding/search provider integration.
- Export and print.
- AI assistant.
- Industry-specific logistics overlays.

The plugin manager must detect duplicate names, missing dependencies and lifecycle errors. Plugins must release listeners, workers, DOM nodes and engine layers on destroy.

---

## 15. Development roadmap: step by step

The project should be implemented in gated phases. Each phase must pass tests before the next phase begins.

### Phase 0 — Product and engineering foundation

**Tasks**

1. Create the pnpm monorepo and package workspace.
2. Configure TypeScript project references and strict compiler settings.
3. Configure linting, formatting and commit conventions.
4. Set up Vitest and Playwright.
5. Define package naming, exports and dependency rules.
6. Add Changesets and CI build/test workflows.
7. Write architecture decision records for engine, renderer and framework contracts.

**Deliverables**

- Buildable empty packages.
- CI pipeline.
- Shared type package.
- Dependency boundary checks.

**Acceptance criteria**

- All packages build from a clean checkout.
- No circular package dependencies.
- Type checks and baseline tests pass.

### Phase 1 — Framework-neutral core and Leaflet adapter

**Tasks**

1. Define `MapEngineAdapter` and `MapController` contracts.
2. Implement Leaflet map initialization and destruction.
3. Implement map view commands: center, zoom, fit bounds and resize.
4. Implement typed event bus.
5. Implement feature and layer registries.
6. Add tile provider configuration and attribution handling.
7. Add lifecycle tests including repeated mount/unmount.

**Deliverables**

- `maps-core`.
- `maps-engine-leaflet`.
- A basic Vanilla playground map.

**Acceptance criteria**

- Map can be created, controlled and destroyed without a framework.
- Core tests run without importing React, Angular or Vue.

### Phase 2 — Universal framework adapters

**Tasks**

1. Implement Vanilla facade and controller lifecycle.
2. Implement React components, hooks and refs.
3. Implement Angular components, directives, services and injection tokens.
4. Implement Vue components and composables.
5. Define consistent event and child-content behavior.
6. Create one shared fixture suite for all adapters.
7. Test SSR-safe imports where supported and document browser-only initialization.

**Deliverables**

- Four adapter packages.
- Four runnable examples.
- Cross-framework contract tests.

**Acceptance criteria**

- Same map, marker and layer fixture works in all four frameworks.
- Adapter unmount/destroy cleans up core resources.
- Public types and events are consistent.

### Phase 3 — Base layers and overlays

**Tasks**

1. Implement markers and custom icons.
2. Implement popup and tooltip adapters.
3. Implement circle, rectangle, polygon and polyline.
4. Implement GeoJSON layer loading.
5. Add layer visibility, ordering and grouping.
6. Add map controls and theme primitives.

**Deliverables**

- Common interactive mapping components.
- Cross-framework overlay examples.

**Acceptance criteria**

- Create, update and remove each supported layer.
- Popup and tooltip content renders and cleans up correctly.

### Phase 4 — Geometry editing

**Tasks**

1. Define editing session and command contracts.
2. Implement drawing tools and selection.
3. Implement vertex insertion, deletion and movement.
4. Implement geometry move and resize.
5. Add validation and snapping.
6. Add undo, redo, commit and cancel.
7. Integrate Turf-backed measurements and spatial operations.
8. Add GeoJSON import/export tests.

**Deliverables**

- Drawing toolbar.
- Geometry editing service.
- History and spatial utilities.

**Acceptance criteria**

- Geometry edits are transactional and reversible.
- Invalid geometry is reported clearly.
- Exported geometry can be imported without unintended coordinate changes.

### Phase 5 — Hybrid rendering and scale

**Tasks**

1. Implement SVG renderer.
2. Implement Canvas renderer.
3. Define renderer capability negotiation.
4. Add clustering and viewport filtering.
5. Add bulk update batching and spatial indexing.
6. Prototype optional WebGL adapter.
7. Add performance fixtures and memory tests.

**Deliverables**

- Renderer manager.
- Canvas and SVG production paths.
- Optional WebGL proof of concept.
- Published benchmark procedure.

**Acceptance criteria**

- Renderer choice preserves required interaction capabilities.
- Large-data tests meet documented target budgets on reference hardware.

### Phase 6 — Tracking and geofencing

**Tasks**

1. Define tracking position and transport interfaces.
2. Implement normalizer and validation.
3. Implement WebSocket adapter and reconnect hooks.
4. Implement tracking store and update scheduler.
5. Implement marker interpolation and heading.
6. Implement history and route playback.
7. Implement polygon/circle geofence detection with debounce.
8. Add stale data and out-of-order message tests.

**Deliverables**

- Tracking package.
- Playback example.
- Geofence events.

**Acceptance criteria**

- Tracking can be used without React-specific state.
- Bursty data does not create an unbounded render queue.

### Phase 7 — Enterprise controls and plugin system

**Tasks**

1. Implement plugin registry and lifecycle.
2. Add layer tree and advanced controls.
3. Add measurement and export tools.
4. Add custom control extension points.
5. Add permissions/capability hooks for application integrations.

**Deliverables**

- Plugin system.
- Enterprise controls.
- Plugin examples.

**Acceptance criteria**

- Plugins can be installed, activated, deactivated and destroyed predictably.
- Missing dependencies and plugin errors are observable.

### Phase 8 — AI geospatial assistant

**Tasks**

1. Define provider-neutral AI request/response contracts.
2. Define a strict map action schema.
3. Implement context minimization and permission filtering.
4. Implement tool registry for safe read-only spatial queries.
5. Implement proposal generation and map preview.
6. Add explicit approval for mutating operations.
7. Add provider adapter and mock provider.
8. Add audit events, timeouts, quotas and error handling.
9. Add prompt-injection and malformed-output tests.

**Deliverables**

- Optional `maps-ai` package.
- AI assistant panel example.
- Natural-language-to-proposal workflow.

**Acceptance criteria**

- AI cannot bypass core validation or authorization.
- Mutating actions require explicit approval.
- Core map works when AI is absent or disabled.

### Phase 9 — Design system, docs and release

**Tasks**

1. Integrate TantuUI design tokens through an optional adapter.
2. Finish light, dark and custom themes.
3. Build documentation and interactive examples.
4. Run accessibility and keyboard interaction checks.
5. Run browser and framework compatibility tests.
6. Analyze bundle sizes and dependency licenses.
7. Configure package publishing and release notes.
8. Publish alpha/beta releases and gather integration feedback.

**Deliverables**

- Documentation site.
- Storybook or equivalent component explorer.
- Release pipeline.
- Production release candidate.

**Acceptance criteria**

- All packages have API documentation and examples.
- Framework contract suite passes.
- Package license and security review is complete.
- Release can be reproduced from CI.

---

## 16. Playground and documentation requirements

The playground must demonstrate the same product capabilities in all supported frameworks.

### Required demos

1. Basic map and tile provider switching.
2. Markers, custom icons, popup and tooltip.
3. Polygon and polyline rendering.
4. Drawing and editing toolbar.
5. Undo/redo and GeoJSON import/export.
6. Layer manager and visibility controls.
7. Clustering and heatmap.
8. Live vehicle tracking with mock data.
9. Route playback.
10. Geofence entry and exit simulation.
11. Light/dark and custom themes.
12. AI assistant with mock provider and proposal preview.

### Documentation pages

- Installation and compatibility.
- Quick start for each framework.
- Core concepts and controller API.
- Layers and styling.
- Geometry drawing and editing.
- Tracking and geofencing.
- Rendering and performance.
- Plugins and extension development.
- AI setup, security and provider integration.
- Migration and troubleshooting.
- API reference and changelog.

---

## 17. Testing and quality strategy

| Test type | Coverage |
|---|---|
| Unit | Types, geometry, store, event bus, history and validators |
| Adapter contract | Same fixtures and event semantics across React, Angular, Vue and Vanilla |
| Integration | Framework adapter with core and Leaflet engine |
| E2E | Drawing, editing, popups, tracking and AI proposal flow |
| Performance | Marker density, geometry complexity, update throughput and memory |
| Security | AI schema validation, permission checks, untrusted map content and provider credential handling |
| Accessibility | Keyboard, focus, labels, contrast and reduced motion |

### Critical regression scenarios

- Repeated map mount and unmount.
- React Strict Mode lifecycle.
- Angular component destruction.
- Vue component unmount.
- Vanilla `destroy()` call.
- Updating one feature without recreating other layers.
- Removing a marker while its popup is open.
- Editing then cancelling a polygon.
- Undo/redo across multiple geometry commands.
- Out-of-order tracking messages.
- WebSocket disconnect and reconnect.
- AI proposal based on stale feature versions.
- AI request attempting an unauthorized delete.

---

## 18. Security, privacy and reliability

- Keep provider and AI secrets on a customer-controlled server or secure proxy.
- Validate all coordinates, geometry, imported data and external messages.
- Treat imported feature properties and popup text as untrusted content.
- Escape/sanitize HTML content according to the rendering context.
- Enforce application and tenant authorization outside the AI model.
- Do not persist location history by default.
- Provide configurable retention and data minimization.
- Respect tile provider attribution and terms.
- Clean up event listeners, observers, timers and renderers.
- Provide typed errors and observable failure states.
- Support reconnect policies without unbounded retries.
- Document browser, SSR and accessibility limitations.

---

## 19. Versioning and release strategy

Use Changesets and semantic versioning. Packages may be versioned together initially to simplify cross-package compatibility; independent versions can be introduced when package maturity justifies it.

| Milestone | Scope |
|---|---|
| 0.1.0-alpha | Core, Leaflet adapter and Vanilla map |
| 0.2.0-alpha | React, Angular and Vue adapters |
| 0.3.0-alpha | Markers, overlays and tile providers |
| 0.4.0-beta | Geometry drawing and editing |
| 0.5.0-beta | Canvas, clustering and performance work |
| 0.6.0-beta | Tracking and geofencing |
| 0.7.0-beta | Plugin system and enterprise controls |
| 0.8.0-beta | AI assistant and proposal workflow |
| 0.9.0-rc | Documentation, compatibility and security hardening |
| 1.0.0 | Stable production release |

These are milestone labels, not calendar commitments.

### Release requirements

- ESM output and declarations.
- CJS only if required by supported consumers and tested.
- Correct peer dependencies for framework adapters.
- Optional dependencies for optional features.
- Tree-shakeable subpath exports.
- CSS entry points documented.
- Changelog and migration notes.
- License and third-party attribution review.

---

## 20. Product acceptance criteria

TantuUI Maps 1.0 is ready only when:

- One framework-neutral core powers all four adapters.
- React, Angular, Vue and Vanilla examples compile and run.
- Shared contract tests prove equivalent core behavior.
- Map, tile, marker, popup, tooltip and geometry features work.
- Geometry create/update/delete and GeoJSON round trips are tested.
- Editing supports commit, cancel, undo and redo.
- SVG and Canvas rendering are stable; WebGL is clearly marked optional if not production-ready.
- Tracking and geofencing pass ordering, stale-data and cleanup tests.
- AI is optional, provider-neutral and permission-controlled.
- AI mutating proposals require user approval and core revalidation.
- Documentation, examples, accessibility checks and release automation are available.
- Performance claims are backed by reproducible benchmarks.

---

## 21. Recommended first implementation sprint

Do not implement every feature at once. Start by proving the framework-independent architecture.

### Sprint 1: Workspace and core contracts

1. Create monorepo and package workspaces.
2. Create `maps-types`.
3. Define coordinates, map options, feature models and event maps.
4. Define `MapEngineAdapter`, `MapController` and `MapRenderer` interfaces.
5. Create `maps-core` with lifecycle and event bus.
6. Add build, lint, type-check and unit-test scripts.
7. Add a minimal architecture decision record.

### Sprint 2: Leaflet engine and Vanilla adapter

1. Implement Leaflet adapter.
2. Implement map create/destroy and view controls.
3. Implement tile provider configuration.
4. Implement feature registry and marker add/remove.
5. Implement Vanilla `createMap()` facade.
6. Build the first playground page.

### Sprint 3: Framework adapter proof

1. Add React adapter.
2. Add Angular adapter.
3. Add Vue adapter.
4. Run shared map/marker contract tests.
5. Verify lifecycle cleanup and event parity.

### First milestone definition of done

A developer can install the Vanilla, React, Angular or Vue package, create a map, add a marker, update it through the controller, receive a typed event and destroy the map cleanly. The core package has no framework dependency.

---

## 22. Final product decisions to preserve

1. **Universal first:** framework adapters wrap the core; the core never wraps a framework.
2. **Leaflet behind an adapter:** do not expose Leaflet as the only public contract.
3. **Hybrid rendering:** SVG for editable interactive geometry, Canvas for dense features, optional WebGL for advanced scale.
4. **One feature model:** stable IDs and shared GeoJSON-based interchange across frameworks.
5. **Two API styles:** declarative framework APIs plus a common imperative controller.
6. **AI as an optional product layer:** AI proposes and explains; core validates; users approve consequential changes.
7. **Provider neutrality:** tile, routing, geocoding, streaming and AI providers are replaceable integrations.
8. **Business neutrality:** logistics features are integrations on top of a general geospatial platform.
9. **Performance is measurable:** benchmark claims must include hardware, browser and dataset details.
10. **Build in gates:** prove core and adapter parity before investing in advanced features.

## Conclusion

TantuUI Maps should be developed as a universal geospatial platform with a shared TypeScript engine, four framework adapters, modular rendering and editing capabilities, real-time tracking, and an optional AI geospatial assistant.

The first engineering objective is not to build every feature. It is to prove that one framework-independent core can power Vanilla, React, Angular and Vue with the same feature model, controller semantics and event behavior. Once that foundation is stable, geometry editing, high-performance rendering, tracking and AI can be added as independent modules without fragmenting the product.
