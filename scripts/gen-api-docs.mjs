#!/usr/bin/env node
// Writes the API reference (every option, prop, event and method with its type and description) from the TypeScript source, so it cannot drift.
// It fills the block between <!-- api:start --> and <!-- api:end --> in README.md and README.npm.md.
//   node scripts/gen-api-docs.mjs            write
//   node scripts/gen-api-docs.mjs --check    fail if the files are out of date (used by `npm run check` and CI)
import { readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import ts from "typescript";

const check = process.argv.includes("--check");
const walk = (d) => readdirSync(d).flatMap((f) => (statSync(join(d, f)).isDirectory() ? walk(join(d, f)) : [join(d, f)]));
const roots = [...walk("src"), ...["react", "vue", "angular"].flatMap((n) => walk(`frameworks/${n}/src`))].filter((f) => /\.tsx?$/.test(f) && !/data\.generated|pincode-data/.test(f));
const program = ts.createProgram(roots, { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext, moduleResolution: ts.ModuleResolutionKind.Bundler, jsx: ts.JsxEmit.ReactJSX, skipLibCheck: true, noEmit: true, experimentalDecorators: true, types: [] });
const checker = program.getTypeChecker();
const files = new Map(roots.map((f) => [f, program.getSourceFile(f)]));

const clean = (s) => s.replace(/\s+/g, " ").trim();
const esc = (s) => s.replace(/\|/g, "\\|").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const doc = (sym) => clean(ts.displayPartsToString(sym.getDocumentationComment(checker))).replace(/\n/g, " ");
const typeText = (node) => (node ? clean(node.getText()) : "");
const code = (s) => (s ? `\`${s.replace(/`/g, "'")}\`` : "");

function find(name, hint) {
  for (const [f, sf] of files) {
    if (hint && !f.includes(hint)) continue;
    let found = null;
    ts.forEachChild(sf, (n) => { if ((ts.isInterfaceDeclaration(n) || ts.isClassDeclaration(n) || ts.isTypeAliasDeclaration(n)) && n.name?.text === name) found = n; });
    if (found) return found;
  }
  throw new Error(`API docs: ${name} not found${hint ? ` in ${hint}` : ""}`);
}
/** Rows [name, type, description] for an interface (inherited members included), a class (public members), or an object type alias */
function rows(node) {
  const type = checker.getTypeAtLocation(node);
  const out = [];
  for (const sym of checker.getPropertiesOfType(type.isClass?.() ? checker.getDeclaredTypeOfSymbol(type.symbol) : type)) {
    const d = sym.valueDeclaration ?? sym.declarations?.[0];
    if (!d) continue;
    const mods = ts.canHaveModifiers(d) ? ts.getModifiers(d) ?? [] : [];
    if (mods.some((m) => m.kind === ts.SyntaxKind.PrivateKeyword || m.kind === ts.SyntaxKind.ProtectedKeyword) || sym.name.startsWith("_") || ts.isPrivateIdentifier(d.name ?? {})) continue;
    if (ts.isConstructorDeclaration(d)) continue;
    const optional = !!(sym.flags & ts.SymbolFlags.Optional);
    let t;
    if (ts.isMethodDeclaration(d) || ts.isMethodSignature(d)) {
      const body = ts.isMethodDeclaration(d) ? d.body : null;
      t = clean(d.getText().slice(0, body ? body.getStart() - d.getStart() : undefined)).replace(/^(public\s+|async\s+|static\s+)+/, "").replace(/;$/, "");
    } else if (ts.isPropertySignature(d) || ts.isPropertyDeclaration(d)) {
      t = typeText(d.type) || (d.initializer ? clean(checker.typeToString(checker.getTypeOfSymbolAtLocation(sym, d))) : "");
    } else if (ts.isGetAccessor(d)) t = typeText(d.type) || clean(checker.typeToString(checker.getTypeOfSymbolAtLocation(sym, d)));
    else t = clean(checker.typeToString(checker.getTypeOfSymbolAtLocation(sym, d)));
    const isMethod = ts.isMethodDeclaration(d) || ts.isMethodSignature(d);
    out.push([`${sym.name}${optional ? "?" : ""}`, isMethod ? t : t.replace(/^readonly\s+/, ""), doc(sym)]);
  }
  return out;
}
const table = (r, cols = ["Name", "Type", "Description"]) => (r.length ? `| ${cols.join(" | ")} |\n|${cols.map(() => "---").join("|")}|\n${r.map(([n, t, d]) => `| ${code(n)} | ${t ? code(t.replace(/\|/g, "\\|")) : ""} | ${esc(d)} |`).join("\n")}\n` : "_No members._\n");

/** Angular: inputs and outputs are class fields initialised with input(), input.required() or output() */
function angularRows(className) {
  const node = find(className, "angular");
  const ins = [], outs = [];
  for (const m of node.members) {
    if (!ts.isPropertyDeclaration(m) || !m.initializer || !ts.isCallExpression(m.initializer)) continue;
    const callee = m.initializer.expression.getText();
    const name = m.name.getText(), sym = checker.getSymbolAtLocation(m.name);
    const gen = m.initializer.typeArguments?.[0]?.getText() ?? (m.initializer.arguments[0] ? checker.typeToString(checker.getBaseTypeOfLiteralType(checker.getTypeAtLocation(m.initializer.arguments[0]))) : "");
    const description = sym ? doc(sym) : "";
    if (/^input(\.required)?$/.test(callee)) ins.push([`${name}${callee.endsWith("required") ? "" : "?"}`, clean(gen), description]);
    else if (callee === "output") outs.push([name, clean(gen), description]);
  }
  return { ins, outs };
}
/** Vue: the props object (and emits array) of a defineComponent() call, following one level of spread */
function vueRows(componentName) {
  const sf = [...files.values()].find((s) => s.fileName.includes("frameworks/vue"));
  const consts = new Map();
  ts.forEachChild(sf, (n) => { if (ts.isVariableStatement(n)) for (const d of n.declarationList.declarations) if (d.initializer) consts.set(d.name.getText(), d.initializer); });
  let comp = null;
  const visit = (n) => { if (ts.isVariableDeclaration(n) && n.name.getText() === componentName && n.initializer) comp = n.initializer; ts.forEachChild(n, visit); };
  visit(sf);
  if (!comp) throw new Error(`API docs: Vue component ${componentName} not found`);
  const opts = comp.arguments[0];
  const props = [], emits = [];
  const readProps = (obj) => {
    for (const p of obj.properties) {
      if (ts.isSpreadAssignment(p)) { const t = consts.get(p.expression.getText()); if (t && ts.isObjectLiteralExpression(t)) readProps(t); continue; }
      if (!ts.isPropertyAssignment(p) && !ts.isShorthandPropertyAssignment(p)) continue;
      const name = p.name.getText(); const v = ts.isPropertyAssignment(p) ? p.initializer : null;
      let t = v ? clean(v.getText()) : "";
      const m = /PropType<(.+)>/.exec(t);
      let type = m ? m[1] : "";
      if (!type && v && ts.isObjectLiteralExpression(v)) { const tp = v.properties.find((x) => x.name?.getText() === "type"); type = tp ? clean(tp.initializer.getText()).replace(/\s+as\s+.*/, "") : ""; }
      if (!type) type = t.replace(/\s+as\s+.*/, "");
      const sym = checker.getSymbolAtLocation(p.name);
      props.push([name, type.replace(/^\[(.*)\]$/, "$1"), (sym && doc(sym)) || leading(p)]);
    }
  };
  const leading = (p) => { const text = sf.getFullText().slice(p.getFullStart(), p.getStart()); const m = /\/\*\*\s*([\s\S]*?)\s*\*\//.exec(text); return m ? clean(m[1].replace(/\n\s*\*/g, " ")) : ""; };
  for (const p of opts.properties) {
    if (p.name?.getText() === "props" && ts.isObjectLiteralExpression(p.initializer)) readProps(p.initializer);
    if (p.name?.getText() === "props" && ts.isIdentifier(p.initializer)) { const t = consts.get(p.initializer.getText()); if (t) readProps(t); }
    if (p.name?.getText() === "emits") { const arr = ts.isIdentifier(p.initializer) ? consts.get(p.initializer.getText()) : p.initializer; if (arr && ts.isArrayLiteralExpression(arr)) for (const e of arr.elements) emits.push(e.text); }
  }
  return { props, emits };
}

// Framework props repeat the options of the core API: when a prop has no description of its own, reuse the one the option has there
const known = new Map();
for (const [n, h] of [["MapOptions", "types.ts"], ["IndiaLayerOptions", "india/layer.ts"], ["IndiaMapOptions", "india/map.ts"], ["MarkerProperties", "types.ts"], ["TileProviderConfig", "types.ts"], ["IndiaTheme", "india/theme.ts"], ["IndiaLabelOptions", "india/layer.ts"], ["TuiMapViewProps", "TuiMapView.tsx"], ["TuiTileLayerProps", "TuiMapView.tsx"], ["TuiMarkerProps", "TuiMapView.tsx"], ["TuiIndiaLayerProps", "TuiIndiaMap.tsx"]]) for (const [name, , d] of rows(find(n, h))) { const k = name.replace(/\?$/, ""); if (d && !known.has(k)) known.set(k, d); }
const fill = (r) => r.map(([n, t, d]) => [n, t, d || known.get(n.replace(/\?$/, "")) || ""]);
const section = (title, body) => `### ${title}\n\n${body}\n`;
const iface = (name, hint, inherit = false) => table(inherit ? fill(rows(find(name, hint))) : rows(find(name, hint)));
function sectionFor(title, intro, names) { return section(title, `${intro ? `${intro}\n\n` : ""}${names.map(([n, hint, heading]) => `${heading ? `**${heading}**\n\n` : ""}${iface(n, hint)}`).join("\n")}`); }

const sections = [];
sections.push("## API reference\n\nGenerated from the TypeScript source by `npm run docs`, so it matches the code. `?` after a name means optional. Defaults are in the description.\n");
sections.push(sectionFor("Map", "Options of `createMap()` (vanilla JS) and the same options as React props, Vue props and Angular inputs (see Framework components below).", [["CreateMapOptions", "vanilla.ts", "createMap(options)"], ["TileProviderConfig", "types.ts", "A custom tile provider"], ["MapController", "types.ts", "The controller: map.view, map.features, map.layers, map.events"], ["MapFeature", "types.ts", "A feature on the map"]]));
sections.push(sectionFor("Markers and shapes", "Markers are Point features. Their `properties` change how they look and behave; unknown keys are kept for your own use. Shapes (polygons, lines, circles) take `properties.style` with `stroke`, `fill`, `strokeWidth`, `strokeOpacity`, `fillOpacity` and `strokeDasharray`, plus `className`, `tooltip`, `geodesic` and `kind`.", [["MarkerProperties", "types.ts", "Marker properties"], ["MarkerInput", "vanilla.ts", "map.marker.add(input)"]]));
sections.push(sectionFor("Layers", "", [["PointLayerOptions", "layers/points.ts", "createPointLayer(map, options)"], ["ClusterOptions", "layers/cluster.ts", "Clustering"], ["PointLayer", "layers/points.ts", "Point layer methods"], ["HeatmapOptions", "layers/heatmap.ts", "createHeatmapLayer(map, options)"], ["ImageOverlayOptions", "layers/image-overlay.ts", "createImageOverlay(map, options)"], ["GeoJsonLayerOptions", "layers/geojson.ts", "addGeoJson(map, data, options)"]]));
sections.push(sectionFor("Controls", "All controls share the six corner positions and fixed slots; `setVisible(visible, { keepSpace })` hides one without moving the others.", [["FullscreenOptions", "controls/fullscreen.ts", "createFullscreenControl(map, options)"], ["LocateOptions", "controls/locate.ts", "createLocateControl(map, options)"], ["BasemapControlOptions", "controls/basemap.ts", "createBasemapControl(map, options)"], ["BasemapOption", "controls/basemap.ts", "One base map choice"], ["SearchControlOptions", "controls/search.ts", "createSearchControl(map, options)"], ["ContextMenuOptions", "controls/context-menu.ts", "createContextMenu(map, options)"], ["ContextMenuItem", "controls/context-menu.ts", "A menu item"], ["DirectionsOptions", "controls/directions.ts", "createDirectionsControl(map, options)"], ["DirectionsControl", "controls/directions.ts", "Directions control methods"]]));
sections.push(sectionFor("Services", "Search and routing are pluggable: implement `Geocoder` or `Router` for your own provider.", [["NominatimOptions", "services/geocoding.ts", "new NominatimGeocoder(options)"], ["GeocodeOptions", "services/geocoding.ts", "geocoder.search(query, options)"], ["OsrmOptions", "services/routing.ts", "new OsrmRouter(options)"], ["RouteOptions", "services/routing.ts", "router.route(points, options)"], ["RouteResult", "services/routing.ts", "What a route looks like"]]));
sections.push(sectionFor("Drawing and editing", "", [["DrawingOptions", "draw/drawing.ts", "createDrawing(map, options)"], ["DrawStyle", "draw/drawing.ts", "Shape style"], ["Drawing", "draw/drawing.ts", "Drawing methods"]]));
sections.push(sectionFor("Tracking", "", [["TrackingOptions", "tracking/service.ts", "new TrackingService(options)"], ["TrackingPosition", "tracking/service.ts", "A position message"], ["Geofence", "tracking/service.ts", "A geofence"], ["TrackingLayerOptions", "tracking/layer.ts", "new TrackingLayer(map, service, options)"], ["PlaybackOptions", "tracking/playback.ts", "new TrackPlayback(track, options)"], ["WebSocketTransportOptions", "tracking/transport.ts", "new WebSocketTransport(options)"], ["FleetSimulatorOptions", "tracking/simulator.ts", "new FleetSimulator(options)"]]));
sections.push(sectionFor("India map", "`@tantuui/maps/india`. See the India map section above for how the pieces fit.", [["IndiaLayerOptions", "india/layer.ts", "createIndiaLayer(map, options)"], ["IndiaMapOptions", "india/map.ts", "createIndiaMap(options) (adds the map options)"], ["IndiaLabelOptions", "india/layer.ts", "labels"], ["IndiaBorders", "india/layer.ts", "borders"], ["IndiaTooltipOptions", "india/layer.ts", "tooltip"], ["IndiaPopupOptions", "india/layer.ts", "popup"], ["IndiaPanelOptions", "india/layer.ts", "panel"], ["IndiaLegendOptions", "india/layer.ts", "legend"], ["IndiaSearchBoxOptions", "india/layer.ts", "search"], ["IndiaPickerOptions", "india/layer.ts", "picker"], ["IndiaPincodeOptions", "india/pincodes.ts", "pincodes"], ["IndiaScale", "india/scale.ts", "scale"], ["IndiaTheme", "india/theme.ts", "theme (a preset name or this object)"], ["IndiaValues", "india/layer.ts", "data"], ["IndiaInfo", "india/layer.ts", "What events and tooltips receive"], ["IndiaLayer", "india/layer.ts", "Layer methods"]]));

// framework components
const react = [["TuiMapViewProps", "TuiMapView.tsx", "`<TuiMapView>`"], ["TuiTileLayerProps", "TuiMapView.tsx", "`<TuiTileLayer>`"], ["TuiMarkerProps", "TuiMapView.tsx", "`<TuiMarker>`"], ["TuiIndiaLayerProps", "TuiIndiaMap.tsx", "`<TuiIndiaLayer>` (all India layer options plus the callbacks below)"], ["TuiIndiaMapProps", "TuiIndiaMap.tsx", "`<TuiIndiaMap>` (adds map props)"]];
let fw = "";
fw += `**React** (\`@tantuui/maps/react\`)\n\n${react.map(([n, h, hd]) => `${hd}\n\n${iface(n, h, true)}`).join("\n")}`;
const vueDefs = [["TuiMapView", "`<TuiMapView>`"], ["TuiTileLayer", "`<TuiTileLayer>`"], ["TuiMarker", "`<TuiMarker>`"], ["TuiPopup", "`<TuiPopup>`"], ["TuiIndiaLayer", "`<TuiIndiaLayer>` (inside a `<TuiMapView>`)"], ["TuiIndiaMap", "`<TuiIndiaMap>`"]];
fw += `\n**Vue** (\`@tantuui/maps/vue\`). Props have the same names as the React props. Events are emitted as Vue events.\n\n`;
for (const [n, hd] of vueDefs) { const { props, emits } = vueRows(n); fw += `${hd}\n\n${props.length ? table(fill(props), ["Prop", "Type", "Description"]) : "_No props._\n"}${emits.length ? `\nEvents: ${emits.map((e) => code(e)).join(", ")}\n` : ""}\n`; }
const angDefs = [["TuiMapComponent", "`<tui-map>`"], ["TuiTileLayerDirective", "`<tui-tile-layer>`"], ["TuiMarkerComponent", "`<tui-marker>`"], ["TuiIndiaLayerComponent", "`<tui-india-layer>` (inside a `<tui-map>`)"], ["TuiIndiaMapComponent", "`<tui-india-map>`"]];
fw += `\n**Angular** (\`@tantuui/maps/angular\`, standalone components, Angular 17.2 or newer). Inputs have the same names as the React props; outputs are listed per component.\n\n`;
for (const [n, hd] of angDefs) { const { ins, outs } = angularRows(n); fw += `${hd}\n\n${ins.length ? table(fill(ins), ["Input", "Type", "Description"]) : "_No inputs._\n"}${outs.length ? `\n${table(outs, ["Output", "Payload", "Description"])}` : ""}\n`; }
fw += `\n**Plain HTML** (\`defineIndiaElement()\` from \`@tantuui/maps/india\`): \`<tui-india-map>\` with attributes \`level\`, \`district-zoom\`, \`theme\`, \`labels\`, \`search\`, \`panel\`, \`legend\`, \`tooltip\`, \`popup\`, \`zoom-on-click\`, \`states\`, \`tiles\`, \`background\`, \`pincodes\`, \`pincodes-url\`, \`borders-districts\`, \`borders-pincodes\`, \`picker\`, \`interactive\`, \`restrict\`. Boolean attributes: present means true, \`"false"\` means false. Properties \`data\` and \`options\` take objects. Events \`tuimap-ready\`, \`tuimap-select\`, \`tuimap-click\`, \`tuimap-hover\`, \`tuimap-levelchange\`, \`tuimap-error\` carry the payload in \`event.detail\`.\n`;
sections.push(section("Framework components", fw));

// CSS variables: every one is documented here, and the script fails if maps.css has one that is not (or this lists one that is gone)
const VARS = [
  ["Map and shapes", [
    ["--tuimap-map-primary", "#2563eb", "Accent color of controls, selection and keyboard focus."],
    ["--tuimap-map-surface", "#fff", "Background of controls, popups, tooltips and cards."],
    ["--tuimap-map-text", "#1f2937", "Text color on those surfaces."],
    ["--tuimap-map-border", "rgba(0, 0, 0, 0.2)", "Border color of small controls."],
    ["--tuimap-map-radius", "6px", "Corner radius of small controls."],
    ["--tuimap-map-shadow", "0 1px 4px rgba(0, 0, 0, 0.3)", "Shadow of small controls and pins."],
    ["--tuimap-map-bg", "#e5e3df", "Background where there are no tiles. `transparent` lets your page show through."],
    ["--tuimap-shape-stroke", "var(--tuimap-map-primary)", "Outline color of polygons, lines, circles and rectangles."],
    ["--tuimap-shape-fill", "var(--tuimap-shape-stroke)", "Fill color of areas."],
    ["--tuimap-shape-stroke-width", "3px", "Outline width."],
    ["--tuimap-shape-stroke-opacity", "0.9", "Outline opacity."],
    ["--tuimap-shape-fill-opacity", "0.2", "Fill opacity."],
    ["--tuimap-shape-fill-opacity-hover", "0.32", "Fill opacity under the pointer."],
    ["--tuimap-route", "#2563eb", "Color of a route line (set it on the route's element or the map)."],
  ]],
  ["Drawing", [
    ["--tuimap-draw-accent", "var(--tuimap-map-primary)", "Outline and handles of the selected shape, and the rubber band while drawing."],
    ["--tuimap-draw-draft-fill", "color-mix(in srgb, var(--tuimap-draw-accent) 7%, transparent)", "Fill preview while drawing. `transparent` turns it off."],
    ["--tuimap-draw-handle-fill", "#fff", "Fill of the vertex handles."],
    ["--tuimap-draw-handle-radius", "6px", "Size of the vertex handles."],
    ["--tuimap-draw-snap", "#f59e0b", "Color of the ring that shows where a point will snap."],
    ["--tuimap-draw-invalid", "#dc2626", "Color of a shape that is not allowed."],
    ["--tuimap-draw-warning", "#d97706", "Color of a shape that is allowed but suspicious (for example a polygon that crosses itself)."],
  ]],
  ["Markers, tracking and geofences", [
    ["--tuimap-pin-color", "var(--tuimap-map-primary)", "Color of the default marker pin."],
    ["--tuimap-vehicle-moving", "#16a34a", "Color of a moving vehicle."],
    ["--tuimap-vehicle-idle", "#f59e0b", "Color of a vehicle that has stopped."],
    ["--tuimap-vehicle-offline", "#9ca3af", "Color of a vehicle that stopped reporting."],
    ["--tuimap-geofence-stroke", "var(--tuimap-map-primary)", "Geofence outline."],
    ["--tuimap-geofence-fill", "color-mix(in srgb, var(--tuimap-geofence-stroke) 8%, transparent)", "Geofence fill."],
    ["--tuimap-geofence-occupied", "#16a34a", "Geofence color while a vehicle is inside."],
  ]],
  ["Form fields (`.tuimap-input`, `.tuimap-select`)", [
    ["--tuimap-field-bg", "var(--tuimap-map-surface)", "Background."],
    ["--tuimap-field-border", "var(--tuimap-map-border)", "Border color."],
    ["--tuimap-field-radius", "8px", "Corner radius."],
    ["--tuimap-field-height", "36px", "Height."],
    ["--tuimap-field-focus", "var(--tuimap-map-primary)", "Focus ring color."],
  ]],
  ["Popup and tooltip", [
    ["--tuimap-popup-bg", "var(--tuimap-map-surface)", "Popup background."],
    ["--tuimap-popup-color", "var(--tuimap-map-text)", "Popup text color."],
    ["--tuimap-popup-radius", "10px", "Popup corner radius."],
    ["--tuimap-popup-border", "0", "Popup border, for example `2px solid #4f46e5`."],
    ["--tuimap-popup-shadow", "0 6px 24px rgba(0, 0, 0, 0.25)", "Popup shadow."],
    ["--tuimap-popup-padding", "10px 30px 10px 14px", "Popup padding (the right side leaves room for the close button)."],
    ["--tuimap-popup-max-width", "280px", "Popup maximum width."],
    ["--tuimap-tooltip-bg", "rgba(17, 24, 39, 0.94)", "Marker tooltip background."],
    ["--tuimap-tooltip-color", "#fff", "Marker tooltip text color."],
    ["--tuimap-tooltip-radius", "7px", "Marker tooltip corner radius."],
    ["--tuimap-tooltip-padding", "4px 9px", "Marker tooltip padding."],
    ["--tuimap-tooltip-size", "12px", "Marker tooltip font size."],
    ["--tuimap-tooltip-max-width", "260px", "Marker tooltip maximum width."],
  ]],
  ["Directions panel (can be set on the panel itself)", [
    ["--tuimap-dir-accent", "var(--tuimap-map-primary, #2563eb)", "Selected mode, hover and focus color."],
    ["--tuimap-dir-border", "var(--tuimap-map-border, rgba(100, 116, 139, 0.45))", "Button border color."],
    ["--tuimap-dir-text", "var(--tuimap-map-text, #1f2937)", "Text color."],
    ["--tuimap-dir-bg", "var(--tuimap-map-surface, #fff)", "Background."],
    ["--tuimap-dir-radius", "8px", "Button corner radius."],
    ["--tuimap-dir-hover", "12% of the accent color", "Background of a hovered button or step."],
  ]],
  ["India map (set by the `theme` option, or in your CSS when no theme is given)", [
    ["--tuimap-india-fill", "#e0e7ff", "Region fill when there is no chart data."],
    ["--tuimap-india-fill-opacity", "1", "Region fill opacity. Below 1 the street map shows through."],
    ["--tuimap-india-no-data", "#e5e7eb", "Fill of regions without a value in the chart."],
    ["--tuimap-india-hover-opacity", "0.75", "Fill opacity under the pointer."],
    ["--tuimap-india-state-stroke", "#334155", "State border color."],
    ["--tuimap-india-state-width", "1.4px", "State border width."],
    ["--tuimap-india-district-stroke", "#64748b", "District border color."],
    ["--tuimap-india-district-width", "0.6px", "District border width."],
    ["--tuimap-india-pincode-stroke", "#94a3b8", "Pincode border color."],
    ["--tuimap-india-pincode-width", "0.5px", "Pincode border width."],
    ["--tuimap-india-selected", "var(--tuimap-map-primary)", "Border color of the selected region."],
    ["--tuimap-india-selected-width", "3px", "Border width of the selected region."],
    ["--tuimap-india-disputed-fill", "#cbd5e1", "Fill of strips two states both claim."],
    ["--tuimap-india-disputed-stroke", "#94a3b8", "Border of those strips."],
    ["--tuimap-india-label", "#1e293b", "Name color."],
    ["--tuimap-india-label-halo", "rgba(255, 255, 255, 0.9)", "Outline around names."],
    ["--tuimap-india-label-font", "system-ui, sans-serif", "Name font family."],
    ["--tuimap-india-label-weight", "(per kind)", "Name font weight for every kind (the `labels.weight` option sets it)."],
    ["--tuimap-india-state-label-weight", "800", "State name font weight."],
    ["--tuimap-india-district-label-weight", "500", "District name font weight."],
    ["--tuimap-india-radius", "12px", "Corner radius of the cards, search box, dropdowns and directions panel."],
    ["--tuimap-india-border", "transparent", "Border color of those cards."],
    ["--tuimap-india-shadow", "0 2px 12px rgba(0, 0, 0, 0.25)", "Shadow of those cards."],
    ["--tuimap-india-panel-bg", "var(--tuimap-map-surface)", "Background of the panel, search box and dropdowns."],
    ["--tuimap-india-panel-padding", "10px 12px", "Padding of the panel."],
    ["--tuimap-india-tip-bg", "var(--tuimap-map-surface)", "Tooltip background."],
    ["--tuimap-india-tip-color", "var(--tuimap-map-text)", "Tooltip text color."],
    ["--tuimap-india-tip-radius", "70% of --tuimap-india-radius", "Tooltip corner radius."],
    ["--tuimap-india-tip-padding", "8px 11px", "Tooltip padding."],
    ["--tuimap-india-tip-max-width", "280px", "Tooltip maximum width."],
  ]],
  ["Layout", [
    ["--tuimap-inset-left", "12px", "Space kept free on the left (for a side panel); controls and the zoom buttons move over."],
    ["--tuimap-inset-right", "12px", "Space kept free on the right."],
    ["--tuimap-inset-top-right", "12px", "Space kept free at the top of the right corner."],
    ["--tuimap-toolbar-inset-left", "0px", "Space on the left that the drawing toolbar keeps clear (for a side panel and the zoom buttons)."],
    ["--tuimap-toolbar-inset-right", "0px", "Space on the right that the drawing toolbar keeps clear (for search boxes). The toolbar is centered between this and `--tuimap-toolbar-inset-left`, and its buttons wrap when the space is narrow."],
  ]],
  ["Drawing toolbar", [
    ["--tuimap-toolbar-bg", "the map surface color", "Background of the drawing toolbar."],
    ["--tuimap-toolbar-color", "the map text color", "Text and icon color of the drawing toolbar."],
    ["--tuimap-toolbar-radius", "14px", "Corner radius of the drawing toolbar."],
    ["--tuimap-toolbar-shadow", "0 4px 18px rgba(0,0,0,.28)", "Shadow of the drawing toolbar."],
    ["--tuimap-toolbar-gap", "6px", "Gap between the bar and its hint when the toolbar is at the left or right."],
    ["--tuimap-tool-size", "36px", "Width and height of a tool button."],
    ["--tuimap-tool-radius", "10px", "Corner radius of a tool button."],
    ["--tuimap-tool-active-bg", "the map primary color", "Background of the active tool (and the hover tint)."],
    ["--tuimap-tool-active-color", "#fff", "Icon color of the active tool."],
    ["--tuimap-hint-bg", "rgba(17,24,39,.82)", "Background of the toolbar hint."],
    ["--tuimap-hint-color", "#fff", "Text color of the toolbar hint."],
  ]],
];
const cssNames = new Set([...readFileSync("src/styles/maps.css", "utf8").matchAll(/(--tuimap-[a-z0-9-]+)/g)].map((m) => m[1]));
const documented = new Set(VARS.flatMap(([, l]) => l.map((v) => v[0])));
const undocumented = [...cssNames].filter((n) => !documented.has(n)), gone = [...documented].filter((n) => !cssNames.has(n));
if (undocumented.length || gone.length) { console.error(`CSS variables out of step with the docs. Not documented: ${undocumented.join(", ") || "none"}. Documented but not in maps.css: ${gone.join(", ") || "none"}.`); process.exit(1); }
let cssDoc = "Set these on the map element (or any parent) from your own CSS. Defaults are in `maps.css`.\n\n";
for (const [title, list] of VARS) cssDoc += `**${title}**\n\n${table(list, ["Variable", "Default", "What it does"])}\n`;
sections.push(section("CSS variables", cssDoc));

const block = `<!-- api:start -->\n${sections.join("\n")}<!-- api:end -->`;
let bad = 0;
for (const file of ["README.md", "README.npm.md"]) {
  let text; try { text = readFileSync(file, "utf8"); } catch { continue; }
  if (!text.includes("<!-- api:start -->")) { console.error(`${file}: add <!-- api:start --> and <!-- api:end --> where the reference should go`); bad++; continue; }
  const next = text.replace(/<!-- api:start -->[\s\S]*?<!-- api:end -->/, () => block);
  if (check) { if (next !== text) { console.error(`${file}: the API reference is out of date. Run: npm run docs`); bad++; } }
  else if (next !== text) { writeFileSync(file, next); console.log(`updated ${file}`); }
}
if (bad) process.exit(1);
if (check) console.log("API docs are up to date");
