// India map: every state and union territory and every district with borders and names that fit, a chart (choropleth), themes, search,
// tooltip and popup, drill-down, and optional pincode areas. The boundary data ships in this subpath only.
export { createIndiaLayer, type IndiaLayer, type IndiaLayerOptions, type IndiaInfo, type IndiaValues, type IndiaLevel, type IndiaTarget, type IndiaEvents, type IndiaContent, type IndiaLabelOptions, type IndiaPanelOptions, type IndiaBorders, type IndiaPickerOptions, type IndiaLegendOptions, type IndiaSearchBoxOptions, type IndiaTooltipOptions, type IndiaPopupOptions } from "./layer.js";
export { createIndiaMap, type IndiaMap, type IndiaMapOptions } from "./map.js";
export { defineIndiaElement } from "./element.js";
export { INDIA_THEMES, resolveTheme, type IndiaTheme } from "./theme.js";
export type { IndiaScale } from "./scale.js";
export { INDIA_POPULATION_2011, indiaSampleData, type IndiaSample, type IndiaSampleKind } from "./samples.js";
export { indiaPincodeGeoJSON, indiaPincodeIndex, type IndiaPincode, type IndiaPincodeOptions, type PincodeIndexEntry } from "./pincodes.js";
export {
  INDIA_BOUNDS, indiaStates, indiaDistricts, indiaDisputed, indiaCounts, findState, findDistrict, indiaGeoJSON, searchIndia,
  type IndiaState, type IndiaDistrict, type IndiaDisputed, type IndiaCounts, type IndiaSearchResult,
} from "./data.js";
