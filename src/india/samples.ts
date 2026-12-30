// Sample data for charts, so an app (or a demo) does not have to type numbers in. Values are keyed the way `IndiaLayerOptions.data` expects.
import { indiaDistricts } from "./data.js";
import type { IndiaValues } from "./layer.js";

/** Census of India 2011, total population, by today's states and union territories (Telangana split from Andhra Pradesh, Ladakh from Jammu and Kashmir). Keyed by state code. */
export const INDIA_POPULATION_2011: Readonly<Record<string, number>> = {
  UP: 199812341, MH: 112374333, BR: 104099452, WB: 91276115, MP: 72626809, TN: 72147030, RJ: 68548437, KA: 61095297, GJ: 60439692, AP: 49577103, OD: 41974218, TG: 35003674,
  KL: 33406061, JH: 32988134, AS: 31205576, PB: 27743338, CG: 25545198, HR: 25351462, JK: 12267013, UT: 10086292, HP: 6864602, TR: 3673917, ML: 2966889, MN: 2855794,
  NL: 1978502, GA: 1458545, AR: 1383727, PY: 1247953, MZ: 1097206, CH: 1055450, SK: 610577, DL: 16787941, AN: 380581, DH: 586956, LA: 274289, LD: 64473,
};
export type IndiaSampleKind = "population" | "random-states" | "random-districts";
export interface IndiaSample {
  data: IndiaValues;
  /** A legend title for the data */
  title: string;
  /** Where the numbers come from */
  source: string;
}
/** Repeatable pseudo-random numbers: the same seed gives the same sequence on every machine */
function seeded(seed: number) { let s = seed >>> 0; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32); }
/**
 * Ready-made chart data.
 * - "population": Census 2011 totals for every state and union territory
 * - "random-states" / "random-districts": repeatable random scores from 0 to `max` (default 100), for trying out charts
 */
export function indiaSampleData(kind: IndiaSampleKind, options: { seed?: number; max?: number } = {}): IndiaSample {
  if (kind === "population") return { data: { states: { ...INDIA_POPULATION_2011 } }, title: "Population, Census 2011", source: "Census of India 2011" };
  const rnd = seeded(options.seed ?? 7), max = options.max ?? 100;
  if (kind === "random-states") {
    const states: Record<string, number> = {};
    for (const code of Object.keys(INDIA_POPULATION_2011)) states[code] = Math.round(rnd() ** 2 * max);
    return { data: { states }, title: "Sample score (random)", source: "generated" };
  }
  const districts: Record<string, number> = {};
  for (const d of indiaDistricts()) districts[d.code] = Math.round(rnd() ** 2 * max);
  return { data: { districts }, title: "Sample score (random)", source: "generated" };
}
