// Builds src/india/pincode-data/: one module per state (pincode areas, delta-encoded), index-data.ts (pincode -> state and position for search)
// and loaders.ts (the lazy imports). They are part of the library: `createIndiaLayer(map, { pincodes: true })` needs no hosting and no URL.
// Bundlers split each state into its own chunk, so a state's data is fetched only when the map reaches it.
//   node scripts/build-india-pincodes.mjs
// Source: github.com/datta07/INDIAN-SHAPEFILES INDIAN_PINCODE_BOUNDARY.geojson (MIT). The areas are approximate service areas of post offices,
// not legal boundaries. This script needs the network once; the generated files are committed, so building the library does not.
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";

import { pinned } from "./lib/sources.mjs";
const SIMPLIFY = process.env.PIN_SIMPLIFY ?? "8%";
const outDir = "src/india/pincode-data"; mkdirSync(outDir, { recursive: true });
const file = await pinned("pincodes");   // pinned to an exact commit and checked against a SHA-256 (scripts/data-sources.json)
mkdirSync(".cache/india", { recursive: true });
const simplified = ".cache/india/pincode.simplified.json";
execFileSync(process.execPath, ["--max-old-space-size=8192", "node_modules/mapshaper/bin/mapshaper", file, "-simplify", "visvalingam", `percentage=${SIMPLIFY}`, "keep-shapes", "-o", simplified, "precision=0.0001", "format=geojson"], { stdio: "inherit" });
const feats = JSON.parse(readFileSync(simplified, "utf8")).features.filter((f) => f.geometry && /^\d{6}$/.test(String(f.properties.Pincode ?? "").trim()));

// our own regions, decoded from the generated data
const raw = readFileSync("src/india/data.generated.ts", "utf8").match(/INDIA_RAW: string = (.*);\n/)[1];
const data = JSON.parse(JSON.parse(raw));
const dec = (g) => g.map((poly) => poly.map((r) => { const o = []; let x = 0, y = 0; for (let i = 0; i < r.length; i += 2) { x += r[i]; y += r[i + 1]; o.push([x / 1e4, y / 1e4]); } return o; }));
const regions = data.districts.map((d) => ({ code: d.c, state: d.t, bbox: d.b.map((v) => v / 1e4), geom: dec(d.g) }));
const inRing = (x, y, r) => { let c = false; for (let i = 0, j = r.length - 1; i < r.length; j = i++) if ((r[i][1] > y) !== (r[j][1] > y) && x < ((r[j][0] - r[i][0]) * (y - r[i][1])) / (r[j][1] - r[i][1]) + r[i][0]) c = !c; return c; };
const inMulti = (x, y, mp) => mp.some((p) => inRing(x, y, p[0]) && !p.slice(1).some((h) => inRing(x, y, h)));
const polys = (g) => (g.type === "Polygon" ? [g.coordinates] : g.coordinates);
const Q = 1e4, q = (v) => Math.round(v * Q);
const ringArea = (r) => { let a = 0; for (let i = 0; i < r.length - 1; i++) a += r[i][0] * r[i + 1][1] - r[i + 1][0] * r[i][1]; return a / 2; };
const mainPart = (mp) => mp.reduce((a, b) => (Math.abs(ringArea(b[0])) > Math.abs(ringArea(a[0])) ? b : a));
function pointIn(mp) { const main = mainPart(mp), xs = main[0].map((p) => p[0]), ys = main[0].map((p) => p[1]); const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)]; for (let n = 1; n < 12; n++) for (let i = 1; i < n * 2; i += 2) for (let j = 1; j < n * 2; j += 2) { const x = x0 + ((x1 - x0) * i) / (n * 2), y = y0 + ((y1 - y0) * j) / (n * 2); if (inMulti(x, y, mp)) return [x, y]; } return [(x0 + x1) / 2, (y0 + y1) / 2]; }
function runs(mp, [px, py]) {
  const main = mainPart(mp);
  const along = (h) => { const cuts = []; for (const r of main) for (let i = 0; i < r.length - 1; i++) { const a = h ? [r[i][0], r[i][1]] : [r[i][1], r[i][0]], b = h ? [r[i + 1][0], r[i + 1][1]] : [r[i + 1][1], r[i + 1][0]], c = h ? py : px; if ((a[1] > c) !== (b[1] > c)) cuts.push(a[0] + ((c - a[1]) * (b[0] - a[0])) / (b[1] - a[1])); } cuts.sort((m, n) => m - n); const at = h ? px : py; for (let i = 0; i + 1 < cuts.length; i += 2) if (at >= cuts[i] && at <= cuts[i + 1]) return cuts[i + 1] - cuts[i]; return 0; };
  return [along(true), along(false)];
}
const enc = (mp) => mp.map((p) => p.map((r) => { const o = []; let px = 0, py = 0; for (const [x, y] of r) { const ix = q(x), iy = q(y); o.push(ix - px, iy - py); px = ix; py = iy; } return o; }));
const tidy = (s) => String(s ?? "").replace(/\s+/g, " ").trim();

const shards = new Map(), index = [];
let unmatched = 0;
for (const f of feats) {
  const mp = polys(f.geometry).map((p) => p.map((r) => r.map(([x, y]) => [x, y])));
  const [x, y] = pointIn(mp);
  let reg = regions.find((r) => x >= r.bbox[1] && x <= r.bbox[3] && y >= r.bbox[0] && y <= r.bbox[2] && inMulti(x, y, r.geom));
  if (!reg) { // outside every district (coast, islands, simplification): nearest district center
    let best = Infinity; for (const r of regions) { const d = Math.hypot((r.bbox[1] + r.bbox[3]) / 2 - x, (r.bbox[0] + r.bbox[2]) / 2 - y); if (d < best) { best = d; reg = r; } }
    unmatched++;
  }
  const pin = tidy(f.properties.Pincode);
  const rn = runs(mp, [x, y]);
  if (!shards.has(reg.state)) shards.set(reg.state, []);
  // [pincode, office, district code, label lng, label lat, free width, free height (1e-4 degrees), rings]
  shards.get(reg.state).push([pin, tidy(f.properties.Office_Name), reg.code, q(x), q(y), q(rn[0]), q(rn[1]), enc(mp)]);
  index.push([pin, q(x), q(y), reg.state, tidy(f.properties.Office_Name)]);
}
let total = 0;
const header = "// Generated by scripts/build-india-pincodes.mjs. Do not edit.\n";
const codes = [...shards.keys()].sort();
for (const state of codes) { const list = shards.get(state); list.sort((a, b) => a[0].localeCompare(b[0])); const json = JSON.stringify({ v: 1, state, pins: list }); total += json.length; writeFileSync(`${outDir}/${state}.ts`, `${header}export const RAW: string = ${JSON.stringify(json)};\n`); }
index.sort((a, b) => a[0].localeCompare(b[0]));
writeFileSync(`${outDir}/index-data.ts`, `${header}export const RAW: string = ${JSON.stringify(JSON.stringify({ v: 1, pins: index }))};\n`);
writeFileSync(`${outDir}/loaders.ts`, `${header}// One lazy import per state: a bundler makes each its own chunk.\nexport const PINCODE_SHARDS: Readonly<Record<string, () => Promise<{ RAW: string }>>> = {\n${codes.map((c) => `  ${c}: () => import("./${c}.js"),`).join("\n")}\n};\nexport const PINCODE_INDEX: () => Promise<{ RAW: string }> = () => import("./index-data.js");\n`);
console.log(`pincodes ${feats.length} in ${shards.size} state modules, ${(total / 1024 / 1024).toFixed(1)} MB, placed by nearest district: ${unmatched}`);
