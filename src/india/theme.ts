// Themes for the India map: a theme is a plain object that is turned into CSS custom properties on the map element.
// Pick a preset by name, pass your own object, or start from a preset: { extends: "dark", stateStroke: "#fff" }.
export interface IndiaTheme {
  /** A preset to start from ("light", "dark", ...; or "auto" to start from nothing); the other keys then override it. Default: "light". */
  extends?: string;
  /** Map background. "transparent" lets the page show through. */
  background?: string;
  /** Region fill when there is no chart data, and its opacity */
  fill?: string;
  /** How opaque region fills are, 0 to 1. Below 1 the street map shows through. */
  fillOpacity?: number;
  /** Fill of regions that have no value in the chart */
  noData?: string;
  /** Chart colors from low to high (hex), used when `scale.colors` is not given */
  colors?: readonly string[];
  /** State border color. */
  stateStroke?: string;
  /** State border width in pixels. */
  stateWidth?: number;
  /** District border color. */
  districtStroke?: string;
  /** District border width in pixels. */
  districtWidth?: number;
  /** Pincode border color. */
  pincodeStroke?: string;
  /** Pincode border width in pixels. */
  pincodeWidth?: number;
  /** Border of the selected region (only the border is drawn, no fill) */
  selected?: string;
  /** Selected border width in pixels. */
  selectedWidth?: number;
  /** How much the fill darkens or lightens under the pointer (0 to 1, a fill-opacity) */
  hoverOpacity?: number;
  /** Fill of strips two states both claim. */
  disputedFill?: string;
  /** Border of those strips. */
  disputedStroke?: string;
  /** Name color, outline around names, font family and weights */
  label?: string;
  /** Outline color around names. */
  labelHalo?: string;
  /** Font family of names. */
  labelFont?: string;
  /** Font weight of state names. */
  stateLabelWeight?: number;
  /** Font weight of district and pincode names. */
  districtLabelWeight?: number;
  /** Background of the panel, search box, dropdowns, tooltip and popup. */
  surface?: string;
  /** Text color on those surfaces. */
  text?: string;
  /** Corner radius in pixels of those cards. */
  radius?: number;
  /** Border color of those cards. */
  border?: string;
  /** Shadow of those cards (a CSS box-shadow). */
  shadow?: string;
}
export const INDIA_THEMES: Readonly<Record<string, IndiaTheme>> = {
  light: { background: "transparent", fill: "#e0e7ff", fillOpacity: 1, noData: "#e5e7eb", colors: ["#eef2ff", "#c7d2fe", "#818cf8", "#4f46e5", "#312e81"], stateStroke: "#334155", stateWidth: 1.4, districtStroke: "#64748b", districtWidth: 0.6, pincodeStroke: "#94a3b8", pincodeWidth: 0.5, selected: "#4f46e5", selectedWidth: 3, hoverOpacity: 0.75, disputedFill: "#cbd5e1", disputedStroke: "#94a3b8", label: "#1e293b", labelHalo: "rgba(255,255,255,0.9)", surface: "#ffffff", text: "#1f2937", radius: 12, border: "rgba(15,23,42,0.08)", shadow: "0 2px 12px rgba(15,23,42,0.22)" },
  dark: { background: "#0b1220", fill: "#1e293b", fillOpacity: 1, noData: "#1f2937", colors: ["#1e293b", "#1d4ed8", "#38bdf8", "#a5f3fc", "#f0fdfa"], stateStroke: "#cbd5e1", stateWidth: 1.2, districtStroke: "#475569", districtWidth: 0.6, pincodeStroke: "#475569", pincodeWidth: 0.5, selected: "#fbbf24", selectedWidth: 3, hoverOpacity: 0.7, disputedFill: "#334155", disputedStroke: "#64748b", label: "#e2e8f0", labelHalo: "rgba(11,18,32,0.9)", surface: "#111827", text: "#f1f5f9", radius: 12, border: "rgba(255,255,255,0.1)", shadow: "0 2px 14px rgba(0,0,0,0.6)" },
  ocean: { background: "#ecfeff", fill: "#a5f3fc", fillOpacity: 1, noData: "#e2e8f0", colors: ["#ecfeff", "#a5f3fc", "#22d3ee", "#0891b2", "#164e63"], stateStroke: "#155e75", stateWidth: 1.4, districtStroke: "#67a3b5", districtWidth: 0.6, pincodeStroke: "#7fb5c4", pincodeWidth: 0.5, selected: "#0e7490", selectedWidth: 3, hoverOpacity: 0.75, disputedFill: "#cffafe", disputedStroke: "#67e8f9", label: "#083344", labelHalo: "rgba(236,254,255,0.9)", surface: "#ffffff", text: "#083344", radius: 14, border: "rgba(8,51,68,0.1)", shadow: "0 2px 12px rgba(8,51,68,0.25)" },
  forest: { background: "#f0fdf4", fill: "#bbf7d0", fillOpacity: 1, noData: "#e7e5e4", colors: ["#f0fdf4", "#bbf7d0", "#4ade80", "#16a34a", "#14532d"], stateStroke: "#14532d", stateWidth: 1.4, districtStroke: "#6b9a7d", districtWidth: 0.6, pincodeStroke: "#86b09a", pincodeWidth: 0.5, selected: "#15803d", selectedWidth: 3, hoverOpacity: 0.75, disputedFill: "#d9f99d", disputedStroke: "#a3b18a", label: "#052e16", labelHalo: "rgba(240,253,244,0.9)", surface: "#ffffff", text: "#14301f", radius: 10, border: "rgba(20,83,45,0.1)", shadow: "0 2px 12px rgba(20,83,45,0.25)" },
  sunset: { background: "#fff7ed", fill: "#fed7aa", fillOpacity: 1, noData: "#f5f5f4", colors: ["#fef9c3", "#fdba74", "#f97316", "#dc2626", "#7f1d1d"], stateStroke: "#7c2d12", stateWidth: 1.4, districtStroke: "#c08a6b", districtWidth: 0.6, pincodeStroke: "#d4a98f", pincodeWidth: 0.5, selected: "#be123c", selectedWidth: 3, hoverOpacity: 0.75, disputedFill: "#fde68a", disputedStroke: "#d6a56a", label: "#431407", labelHalo: "rgba(255,247,237,0.9)", surface: "#fffaf5", text: "#431407", radius: 16, border: "rgba(124,45,18,0.1)", shadow: "0 2px 12px rgba(124,45,18,0.25)" },
  mono: { background: "#ffffff", fill: "#f1f5f9", fillOpacity: 1, noData: "#f4f4f5", colors: ["#f4f4f5", "#d4d4d8", "#a1a1aa", "#52525b", "#18181b"], stateStroke: "#18181b", stateWidth: 1.2, districtStroke: "#a1a1aa", districtWidth: 0.5, pincodeStroke: "#c4c4cc", pincodeWidth: 0.5, selected: "#000000", selectedWidth: 3, hoverOpacity: 0.7, disputedFill: "#e4e4e7", disputedStroke: "#a1a1aa", label: "#09090b", labelHalo: "rgba(255,255,255,0.95)", surface: "#ffffff", text: "#09090b", radius: 4, border: "rgba(0,0,0,0.15)", shadow: "0 1px 4px rgba(0,0,0,0.25)" },
  blueprint: { background: "#0b3d91", fill: "#1456b8", fillOpacity: 0.8, noData: "#1d4ea3", colors: ["#1d4ea3", "#3b82f6", "#93c5fd", "#dbeafe", "#ffffff"], stateStroke: "#ffffff", stateWidth: 1.4, districtStroke: "#bfdbfe", districtWidth: 0.5, pincodeStroke: "#93c5fd", pincodeWidth: 0.4, selected: "#fde047", selectedWidth: 3, hoverOpacity: 0.65, disputedFill: "#1d4ea3", disputedStroke: "#93c5fd", label: "#ffffff", labelHalo: "rgba(11,61,145,0.9)", surface: "#0f3f94", text: "#ffffff", radius: 2, border: "rgba(255,255,255,0.4)", shadow: "0 2px 10px rgba(0,0,0,0.4)" },
  paper: { background: "#fbf6e9", fill: "#f3e8c8", fillOpacity: 1, noData: "#ece3cb", colors: ["#fdf6e3", "#f3d9a4", "#e0a458", "#b4531f", "#5c1d0a"], stateStroke: "#3b2a1a", stateWidth: 1.3, districtStroke: "#9c8a6b", districtWidth: 0.6, pincodeStroke: "#b5a584", pincodeWidth: 0.5, selected: "#9a3412", selectedWidth: 3, hoverOpacity: 0.75, disputedFill: "#e8dcb5", disputedStroke: "#a8946a", label: "#2b1d0e", labelHalo: "rgba(251,246,233,0.92)", labelFont: "Georgia, 'Times New Roman', serif", surface: "#fffdf6", text: "#2b1d0e", radius: 6, border: "rgba(59,42,26,0.2)", shadow: "0 2px 8px rgba(59,42,26,0.3)" },
};
/**
 * Resolve a preset name or a custom object into a theme. Unknown names throw.
 * "auto" (or no theme at all) is empty on purpose: nothing is written onto the map, so the map's own light or dark mode
 * (`theme: "dark"` on the map, or `data-theme="dark"`) and your CSS variables decide. `{ extends: "auto", radius: 20 }` changes only what you list.
 */
export function resolveTheme(theme: string | IndiaTheme | undefined): IndiaTheme {
  if (theme === undefined || theme === "auto") return {};
  if (typeof theme === "string") { const t = INDIA_THEMES[theme]; if (!t) throw new Error(`unknown India theme "${theme}" (presets: ${Object.keys(INDIA_THEMES).join(", ")})`); return { ...t }; }
  const base = theme.extends ? resolveTheme(theme.extends) : { ...INDIA_THEMES["light"] };
  const { extends: _x, ...own } = theme; void _x;
  return { ...base, ...Object.fromEntries(Object.entries(own).filter(([, v]) => v !== undefined)) };
}
const VARS: Record<string, [string, string?]> = {
  background: ["--tuimap-map-bg"], fill: ["--tuimap-india-fill"], fillOpacity: ["--tuimap-india-fill-opacity"], noData: ["--tuimap-india-no-data"],
  stateStroke: ["--tuimap-india-state-stroke"], stateWidth: ["--tuimap-india-state-width", "px"], districtStroke: ["--tuimap-india-district-stroke"], districtWidth: ["--tuimap-india-district-width", "px"],
  pincodeStroke: ["--tuimap-india-pincode-stroke"], pincodeWidth: ["--tuimap-india-pincode-width", "px"], selected: ["--tuimap-india-selected"], selectedWidth: ["--tuimap-india-selected-width", "px"],
  hoverOpacity: ["--tuimap-india-hover-opacity"], disputedFill: ["--tuimap-india-disputed-fill"], disputedStroke: ["--tuimap-india-disputed-stroke"],
  label: ["--tuimap-india-label"], labelHalo: ["--tuimap-india-label-halo"], labelFont: ["--tuimap-india-label-font"], stateLabelWeight: ["--tuimap-india-state-label-weight"], districtLabelWeight: ["--tuimap-india-district-label-weight"],
  surface: ["--tuimap-map-surface"], text: ["--tuimap-map-text"], radius: ["--tuimap-india-radius", "px"], border: ["--tuimap-india-border"], shadow: ["--tuimap-india-shadow"],
};
const SAFE = /^[#\w\s().,%'"\-/+*]+$/;
/** Write a theme onto an element as CSS custom properties. Values are checked; anything that could break out of a declaration is ignored. */
export function applyTheme(el: HTMLElement, theme: IndiaTheme): () => void {
  const set: string[] = [];
  for (const [key, [name, unit]] of Object.entries(VARS)) {
    const v = (theme as Record<string, unknown>)[key];
    if (v === undefined || v === null) continue;
    const text = typeof v === "number" ? `${v}${unit ?? ""}` : typeof v === "string" ? v : "";
    if (!SAFE.test(text) || /url\s*\(|expression\s*\(|@|\\/i.test(text)) continue;
    el.style.setProperty(name, text); set.push(name);
  }
  return () => { for (const n of set) el.style.removeProperty(n); };
}
