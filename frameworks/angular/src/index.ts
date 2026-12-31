// Angular 17.2+ standalone bindings. Browser only (the map needs a DOM element); the map is created after render.
//
//   <tui-map [center]="[28.6139, 77.209]" [zoom]="12" tiles="osm">
//     <tui-marker id="delhi-hub" [position]="[28.6139, 77.209]">
//       <tui-popup>Delhi Hub</tui-popup>
//     </tui-marker>
//   </tui-map>
import {
  ChangeDetectionStrategy, Component, Directive, ElementRef, afterNextRender, computed, effect, inject, input, output, signal, untracked,
  type OnDestroy,
} from "@angular/core";
import type { IndiaInfo, IndiaLayer, IndiaLayerOptions } from "@tantuui/maps/india";
import { createMap, type LatLng, type LatLngBounds, type MapController, type MapEventMap, type TantuMap, type TileProviderConfig } from "@tantuui/maps";

@Component({
  selector: "tui-map",
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  // Child components are projected into a hidden box; popup content is moved into the map popup by the engine
  template: `<div #host class="tuimap-map-host" style="width:100%;height:100%;min-height:200px"></div><div style="display:none"><ng-content /></div>`,
  styles: [":host{display:block;width:100%;height:100%}"],
})
export class TuiMapComponent implements OnDestroy {
  /** Where the map is, as [latitude, longitude]. Changing it moves the map. */
  readonly center = input.required<LatLng>();
  /** Zoom level. Changing it zooms the map. */
  readonly zoom = input.required<number>();
  /** Lowest zoom (read when the map is created). */
  readonly minZoom = input<number>();
  /** Highest zoom (read when the map is created). */
  readonly maxZoom = input<number>();
  readonly theme = input<"light" | "dark" | "custom">();
  /** Show the tile credit line (read when the map is created; default true). */
  readonly attributionControl = input(true);
  /** Show the scale bar (default true). Read when the map is created. */
  readonly scaleControl = input(true);
  /** [south, west, north, east]; changes apply live, null removes the limit */
  readonly maxBounds = input<LatLngBounds | null>(null);
  /** "cooperative": the wheel zooms only with Ctrl/Cmd and one finger scrolls the page. Read when the map is created. */
  readonly gestureHandling = input<"greedy" | "cooperative">();
  /** Preset name or config, added when the map is created */
  readonly tiles = input<string | TileProviderConfig>();
  /** Emits the map controller once the map exists. */
  readonly ready = output<MapController>();
  /** Emits when the map is clicked. */
  readonly mapClick = output<MapEventMap["map:click"]>();
  /** Emits while the map moves. */
  readonly mapMove = output<MapEventMap["map:move"]>();
  /** Emits on a double click. */
  readonly mapDblClick = output<MapEventMap["map:dblclick"]>();
  /** Emits on a right click. */
  readonly mapContextMenu = output<MapEventMap["map:contextmenu"]>();

  private readonly el = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly _map = signal<TantuMap | null>(null);
  /** The controller, or null until the map is created (and after it is destroyed) */
  readonly controller = this._map.asReadonly();

  constructor() {
    afterNextRender(() => {
      const created = createMap({
        container: this.el.nativeElement.querySelector<HTMLElement>(".tuimap-map-host")!,
        center: this.center(), zoom: this.zoom(), minZoom: this.minZoom(), maxZoom: this.maxZoom(),
        theme: this.theme(), attributionControl: this.attributionControl(), scaleControl: this.scaleControl(), maxBounds: this.maxBounds() ?? undefined, gestureHandling: this.gestureHandling(), tiles: this.tiles(),
      });
      created.events.on("map:click", (e) => this.mapClick.emit(e));
      created.events.on("map:move", (e) => this.mapMove.emit(e));
      created.events.on("map:dblclick", (e) => this.mapDblClick.emit(e));
      created.events.on("map:contextmenu", (e) => this.mapContextMenu.emit(e));
      this._map.set(created);
      this.ready.emit(created);
    });
    effect(() => {
      const m = this._map(), c = this.center();
      if (m && !m.destroyed) { const cur = m.view.getCenter(); if (cur[0] !== c[0] || cur[1] !== c[1]) m.view.setCenter(c); }
    });
    effect(() => {
      const m = this._map(), b = this.maxBounds();
      if (m && !m.destroyed) m.view.setMaxBounds(b);
    });
    effect(() => {
      const m = this._map(), z = this.zoom();
      if (m && !m.destroyed && m.view.getZoom() !== z) m.view.setZoom(z);
    });
  }

  ngOnDestroy() {
    const m = this._map();
    this._map.set(null);
    m?.destroy();
  }
}

@Directive({ selector: "tui-tile-layer", standalone: true })
export class TuiTileLayerDirective {
  /** A preset name ("osm", "topo", "satellite") or a TileProviderConfig. */
  readonly provider = input.required<string | TileProviderConfig>();
  constructor() {
    const map = inject(TuiMapComponent);
    effect((onCleanup) => {
      const m = map.controller();
      const provider = this.provider();
      if (!m || m.destroyed) return;
      const id = m.layers.addTiles(provider);
      onCleanup(() => { if (!m.destroyed && m.layers.list().includes(id)) m.layers.remove(id); });
    });
  }
}

@Component({ selector: "tui-marker", standalone: true, changeDetection: ChangeDetectionStrategy.OnPush, template: `<ng-content />` })
export class TuiMarkerComponent {
  /** Unique id of the marker. */
  readonly id = input.required<string>();
  /** Where it is, as [latitude, longitude]. Changing it moves the marker. */
  readonly position = input.required<LatLng>();
  /** Marker properties: icon, label, tooltip, draggable, opacity, zIndex, animation, className. */
  readonly properties = input<Record<string, unknown>>();
  /** Emits when the marker is clicked. */
  readonly markerClick = output<void>();
  /** Set by <tui-popup> */
  readonly popupElement = signal<HTMLElement | null>(null);

  constructor() {
    const map = inject(TuiMapComponent);
    effect((onCleanup) => {
      const m = map.controller();
      const id = this.id();
      if (!m || m.destroyed) return;
      const { position, properties } = untracked(() => ({ position: this.position(), properties: this.properties() }));
      m.marker.add({ id, position, properties });
      const off = m.events.on("feature:click", (e) => e.id === id && this.markerClick.emit());
      onCleanup(() => { off(); if (!m.destroyed && m.features.get(id)) m.marker.remove(id); });
    });
    effect(() => {
      const m = map.controller(), id = this.id(), p = this.position();
      const f = m?.features.get(id);
      if (m && !m.destroyed && f && f.geometry.type === "Point" && (f.geometry.coordinates[1] !== p[0] || f.geometry.coordinates[0] !== p[1])) m.marker.move(id, p);
    });
    effect(() => {
      const m = map.controller(), id = this.id(), el = this.popupElement();
      if (m && !m.destroyed && m.features.get(id)) m.features.setPopup(id, el);
    });
  }
}

/** Popup content for the enclosing <tui-marker>; Angular renders the content, the engine shows it. */
@Component({ selector: "tui-popup", standalone: true, changeDetection: ChangeDetectionStrategy.OnPush, template: `<ng-content />` })
export class TuiPopupComponent implements OnDestroy {
  private readonly marker = inject(TuiMarkerComponent);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  constructor() {
    afterNextRender(() => this.marker.popupElement.set(this.host.nativeElement));
  }
  ngOnDestroy() { this.marker.popupElement.set(null); }
}


// ---------------------------------------------------------------- India map
/**
 * The India layer inside a <tui-map>:  <tui-map [center]="[22.5, 80]" [zoom]="4.5"><tui-india-layer theme="ocean" [data]="values" /></tui-map>
 * The boundary data loads on first use, as its own chunk. `data`, `theme`, `labels` and `level` update live; the other inputs are read when the layer is
 * created, and changing one creates it again.
 */
@Component({ selector: "tui-india-layer", standalone: true, changeDetection: ChangeDetectionStrategy.OnPush, template: `` })
export class TuiIndiaLayerComponent implements OnDestroy {
  readonly level = input<IndiaLayerOptions["level"]>();
  readonly districtZoom = input<number>();
  readonly labels = input<IndiaLayerOptions["labels"]>();
  readonly data = input<IndiaLayerOptions["data"]>();
  readonly scale = input<IndiaLayerOptions["scale"]>();
  readonly theme = input<IndiaLayerOptions["theme"]>();
  readonly panel = input<IndiaLayerOptions["panel"]>();
  readonly legend = input<IndiaLayerOptions["legend"]>();
  readonly format = input<IndiaLayerOptions["format"]>();
  readonly search = input<IndiaLayerOptions["search"]>();
  readonly tooltip = input<IndiaLayerOptions["tooltip"]>();
  readonly popup = input<IndiaLayerOptions["popup"]>();
  readonly zoomOnClick = input<boolean>();
  readonly states = input<readonly string[]>();
  readonly disputed = input<boolean>();
  readonly pincodes = input<IndiaLayerOptions["pincodes"]>();
  readonly basemap = input<boolean>();
  readonly fit = input<boolean>();
  readonly restrict = input<boolean>();
  readonly idPrefix = input<string>();
  /** Emits the layer once it has loaded. */
  readonly layerReady = output<IndiaLayer>();
  /** Emits the selected region, or null when the selection is cleared. */
  readonly regionSelect = output<IndiaInfo | null>();
  /** Emits the region that was clicked. */
  readonly regionClick = output<IndiaInfo>();
  /** Emits the region under the pointer, or null. */
  readonly regionHover = output<IndiaInfo | null>();
  /** Emits "states", "districts" or "pincodes" when the map switches level. */
  readonly levelChange = output<"states" | "districts" | "pincodes">();
  /** Emits a message when something fails to load. */
  readonly layerError = output<string>();
  private readonly _layer = signal<IndiaLayer | null>(null);
  /** The layer, or null until it has loaded */
  readonly layer = this._layer.asReadonly();
  private token = 0;
  constructor() {
    const map = inject(TuiMapComponent);
    const options = () => {
      const all: Record<string, unknown> = { level: this.level(), districtZoom: this.districtZoom(), labels: this.labels(), data: this.data(), scale: this.scale(), theme: this.theme(), panel: this.panel(), legend: this.legend(), format: this.format(), search: this.search(), tooltip: this.tooltip(), popup: this.popup(), zoomOnClick: this.zoomOnClick(), states: this.states(), disputed: this.disputed(), pincodes: this.pincodes(), basemap: this.basemap(), fit: this.fit(), restrict: this.restrict(), idPrefix: this.idPrefix() };
      return Object.fromEntries(Object.entries(all).filter(([, v]) => v !== undefined)) as IndiaLayerOptions;
    };
    // Structural options (everything but the live ones) as one string: the layer is created again only when it changes
    const structural = computed(() => JSON.stringify({ ...options(), data: undefined, theme: undefined, labels: undefined, level: undefined }, (_k, v) => (typeof v === "function" ? "[fn]" : v)));
    effect((onCleanup) => {
      const m = map.controller();
      structural();
      if (!m || m.destroyed) return;
      const mine = ++this.token;
      let created: IndiaLayer | null = null;
      const opts = untracked(options);
      void import("@tantuui/maps/india").then(({ createIndiaLayer }) => {
        if (mine !== this.token || m.destroyed) return;
        created = createIndiaLayer(m, opts);
        created.on("select", (i) => this.regionSelect.emit(i)); created.on("click", (i) => this.regionClick.emit(i)); created.on("hover", (i) => this.regionHover.emit(i));
        created.on("levelchange", (e) => this.levelChange.emit(e.level)); created.on("error", (e) => this.layerError.emit(e.message));
        this._layer.set(created); this.layerReady.emit(created);
      });
      onCleanup(() => { this.token++; created?.destroy(); this._layer.set(null); });
    });
    effect(() => { const l = this._layer(), d = this.data(); l?.setData(d ?? null); });
    effect(() => { const l = this._layer(), t = this.theme(); if (l && t !== undefined) l.setTheme(t); });
    effect(() => { const l = this._layer(), v = this.labels(); if (l && v !== undefined) l.setLabels(v); });
    effect(() => { const l = this._layer(), v = this.level(); if (l && v) l.setLevel(v); });
  }
  ngOnDestroy() { this.token++; this._layer()?.destroy(); this._layer.set(null); }
}
/** A complete India map with no street layer:  <tui-india-map theme="dark" [data]="values" (regionSelect)="onPick($event)" style="height:520px" /> */
@Component({
  selector: "tui-india-map",
  standalone: true,
  imports: [TuiMapComponent, TuiIndiaLayerComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<tui-map [center]="center()" [zoom]="zoom()" [minZoom]="minZoom()" [maxZoom]="maxZoom()" theme="custom" [attributionControl]="!!tiles()" [scaleControl]="!!tiles()" [tiles]="tiles()">
    <tui-india-layer [level]="level()" [districtZoom]="districtZoom()" [labels]="labels()" [data]="data()" [scale]="scale()" [theme]="theme()" [panel]="panel()" [legend]="legend()" [format]="format()" [search]="search()" [tooltip]="tooltip()" [popup]="popup()" [zoomOnClick]="zoomOnClick()" [states]="states()" [disputed]="disputed()" [pincodes]="pincodes()" [basemap]="basemap()" [fit]="fit()" [restrict]="restrict()" [idPrefix]="idPrefix()"
      (layerReady)="layerReady.emit($event)" (regionSelect)="regionSelect.emit($event)" (regionClick)="regionClick.emit($event)" (regionHover)="regionHover.emit($event)" (levelChange)="levelChange.emit($event)" (layerError)="layerError.emit($event)" />
  </tui-map>`,
  styles: [":host{display:block;width:100%;height:100%}"],
})
export class TuiIndiaMapComponent {
  /** A street map under the regions: a preset name or a TileProviderConfig. Default: none. */
  readonly tiles = input<string | TileProviderConfig>();
  /** Starting center (default [22.5, 80]). */
  readonly center = input<LatLng>([22.5, 80]);
  /** Starting zoom (default 4.5). */
  readonly zoom = input(4.5);
  /** Lowest zoom (default 3). */
  readonly minZoom = input(3);
  /** Highest zoom (default 19). */
  readonly maxZoom = input(19);
  readonly level = input<IndiaLayerOptions["level"]>();
  readonly districtZoom = input<number>();
  readonly labels = input<IndiaLayerOptions["labels"]>();
  readonly data = input<IndiaLayerOptions["data"]>();
  readonly scale = input<IndiaLayerOptions["scale"]>();
  readonly theme = input<IndiaLayerOptions["theme"]>();
  readonly panel = input<IndiaLayerOptions["panel"]>();
  readonly legend = input<IndiaLayerOptions["legend"]>();
  readonly format = input<IndiaLayerOptions["format"]>();
  readonly search = input<IndiaLayerOptions["search"]>();
  readonly tooltip = input<IndiaLayerOptions["tooltip"]>();
  readonly popup = input<IndiaLayerOptions["popup"]>();
  readonly zoomOnClick = input<boolean>();
  readonly states = input<readonly string[]>();
  readonly disputed = input<boolean>();
  readonly pincodes = input<IndiaLayerOptions["pincodes"]>();
  readonly basemap = input<boolean>();
  readonly fit = input<boolean>();
  readonly restrict = input<boolean>();
  readonly idPrefix = input<string>();
  /** Emits the layer once it has loaded. */
  readonly layerReady = output<IndiaLayer>();
  /** Emits the selected region, or null when the selection is cleared. */
  readonly regionSelect = output<IndiaInfo | null>();
  /** Emits the region that was clicked. */
  readonly regionClick = output<IndiaInfo>();
  /** Emits the region under the pointer, or null. */
  readonly regionHover = output<IndiaInfo | null>();
  /** Emits "states", "districts" or "pincodes" when the map switches level. */
  readonly levelChange = output<"states" | "districts" | "pincodes">();
  /** Emits a message when something fails to load. */
  readonly layerError = output<string>();
}

export type { MapController, LatLng, TileProviderConfig };
