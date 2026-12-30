// Builds src/india/data.generated.ts: states, union territories, districts and disputed border areas of India.
//   node scripts/build-india-data.mjs                 downloads the pinned sources (cached in .cache/india)
//   INDIA_DISTRICTS=/path/districts.geojson node ...  uses a local copy
// Source: github.com/datta07/INDIAN-SHAPEFILES (MIT; compiled from public Survey of India / LGD based boundaries). Names are repaired here
// (the source stores some letters as ">", "|", "@", "#" and cuts others). A cleaner older set (udit-001/india-maps-data) fills names that are cut.
// Borders are simplified with mapshaper (topology-aware: shared borders stay shared, no gaps open). States are merged from their districts.
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import polygonClipping from "polygon-clipping";

const COMMIT = "master";
const SRC = `https://raw.githubusercontent.com/datta07/INDIAN-SHAPEFILES/${COMMIT}/INDIA/INDIA_DISTRICTS.geojson`;
const OLD = "https://cdn.jsdelivr.net/gh/udit-001/india-maps-data@e44e686/geojson/india.geojson";
const SIMPLIFY = process.env.INDIA_SIMPLIFY ?? "3%";
const cache = ".cache/india"; mkdirSync(cache, { recursive: true });
async function get(url, file) { if (!existsSync(file)) { console.log("downloading", url); writeFileSync(file, Buffer.from(await (await fetch(url)).arrayBuffer())); } return file; }
const districtsFile = process.env.INDIA_DISTRICTS ?? await get(SRC, `${cache}/districts.geojson`);
const oldFile = await get(OLD, `${cache}/old.geojson`);
const simplified = `${cache}/districts.simplified.json`;
execFileSync(process.execPath, ["--max-old-space-size=8192", "node_modules/mapshaper/bin/mapshaper", districtsFile, "-simplify", "visvalingam", `percentage=${SIMPLIFY}`, "keep-shapes", "-o", simplified, "precision=0.0001", "format=geojson"], { stdio: "inherit" });
const features = JSON.parse(readFileSync(simplified, "utf8")).features;
const oldFeatures = JSON.parse(readFileSync(oldFile, "utf8")).features.filter((f) => f.properties.district);

// ---------------------------------------------------------------- states
const STATES = {
  "Andaman and Nicobar Islands": ["AN", "ut", "Andaman & Nicobar"], "Andhra Pradesh": ["AP", "state"], "Arunachal Pradesh": ["AR", "state"], Assam: ["AS", "state"], Bihar: ["BR", "state"],
  Chandigarh: ["CH", "ut"], Chhattisgarh: ["CG", "state"], "Dadra and Nagar Haveli and Daman and Diu": ["DH", "ut", "DNH & DD"], Delhi: ["DL", "ut"], Goa: ["GA", "state"], Gujarat: ["GJ", "state"],
  Haryana: ["HR", "state"], "Himachal Pradesh": ["HP", "state"], "Jammu and Kashmir": ["JK", "ut", "J & K"], Jharkhand: ["JH", "state"], Karnataka: ["KA", "state"], Kerala: ["KL", "state"],
  Ladakh: ["LA", "ut"], Lakshadweep: ["LD", "ut"], "Madhya Pradesh": ["MP", "state"], Maharashtra: ["MH", "state"], Manipur: ["MN", "state"], Meghalaya: ["ML", "state"], Mizoram: ["MZ", "state"],
  Nagaland: ["NL", "state"], Odisha: ["OD", "state"], Puducherry: ["PY", "ut"], Punjab: ["PB", "state"], Rajasthan: ["RJ", "state"], Sikkim: ["SK", "state"], "Tamil Nadu": ["TN", "state"],
  Telangana: ["TG", "state"], Tripura: ["TR", "state"], "Uttar Pradesh": ["UP", "state"], Uttarakhand: ["UT", "state"], "West Bengal": ["WB", "state"],
};
const slug = (n) => n.toLowerCase().replace(/&/g, "and").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
const SMALL = new Set(["and", "of", "the"]);
const title = (s) => s.toLowerCase().replace(/\s*\(\s*/g, " (").replace(/\s+/g, " ").trim().split(" ")
  .map((w, i) => (i && SMALL.has(w) ? w : w.replace(/^(\(?)([a-z])/, (m, a, b) => a + b.toUpperCase()))).join(" ").replace(/-([a-z])/g, (m, c) => `-${c.toUpperCase()}`);
const stateKey = (s) => { const t = title(s.replace(/&/g, "and")).replace(/\s+/g, " "); return STATES[t] ? t : null; };

// ---------------------------------------------------------------- geometry helpers
const polys = (g) => (g.type === "Polygon" ? [g.coordinates] : g.coordinates);
const Q = 1e4, q = (v) => Math.round(v * Q);
const ringArea = (r) => { let a = 0; for (let i = 0; i < r.length - 1; i++) a += r[i][0] * r[i + 1][1] - r[i + 1][0] * r[i][1]; return a / 2; };
const clean = (mp) => mp.map((p) => p.map((r) => { const o = []; let last = ""; for (const [x, y] of r) { const k = `${q(x)},${q(y)}`; if (k !== last) o.push([q(x) / Q, q(y) / Q]); last = k; } if (o.length && (o[0][0] !== o.at(-1)[0] || o[0][1] !== o.at(-1)[1])) o.push(o[0]); return o; }).filter((r, i) => r.length >= 4 && (i === 0 || Math.abs(ringArea(r)) > 2e-6))).filter((p) => p.length && Math.abs(ringArea(p[0])) > 1e-7);
function inRing(x, y, r) { let c = false; for (let i = 0, j = r.length - 1; i < r.length; j = i++) if ((r[i][1] > y) !== (r[j][1] > y) && x < ((r[j][0] - r[i][0]) * (y - r[i][1])) / (r[j][1] - r[i][1]) + r[i][0]) c = !c; return c; }
const inMulti = (x, y, mp) => mp.some((p) => inRing(x, y, p[0]) && !p.slice(1).some((h) => inRing(x, y, h)));
const segDist = (x, y, a, b) => { const dx = b[0] - a[0], dy = b[1] - a[1], l = dx * dx + dy * dy; let t = l ? ((x - a[0]) * dx + (y - a[1]) * dy) / l : 0; t = Math.max(0, Math.min(1, t)); return Math.hypot(x - a[0] - t * dx, y - a[1] - t * dy); };
const mainPart = (mp) => mp.reduce((a, b) => (Math.abs(ringArea(b[0])) > Math.abs(ringArea(a[0])) ? b : a));
/** A point well inside the biggest part: the best of a fine grid by distance to the edge (a cheap pole of inaccessibility) */
function labelPoint(mp) {
  const main = mainPart(mp), xs = main[0].map((p) => p[0]), ys = main[0].map((p) => p[1]);
  const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  let best = null, bd = -1; const N = 30;
  for (let i = 1; i < N; i++) for (let j = 1; j < N; j++) {
    const x = x0 + ((x1 - x0) * i) / N, y = y0 + ((y1 - y0) * j) / N;
    if (!inRing(x, y, main[0]) || main.slice(1).some((h) => inRing(x, y, h))) continue;
    let d = Infinity; for (const r of main) for (let k = 0; k < r.length - 1; k++) d = Math.min(d, segDist(x, y, r[k], r[k + 1]));
    if (d > bd) { bd = d; best = [x, y]; }
  }
  return best ?? [(x0 + x1) / 2, (y0 + y1) / 2];
}
/** Free width and height of the region through a point (degrees): how big a name can be drawn there */
function runs(mp, [px, py]) {
  const main = mainPart(mp);
  const along = (horizontal) => {
    const cuts = [];
    for (const r of main) for (let i = 0; i < r.length - 1; i++) {
      const [a, b] = horizontal ? [[r[i][0], r[i][1]], [r[i + 1][0], r[i + 1][1]]] : [[r[i][1], r[i][0]], [r[i + 1][1], r[i + 1][0]]];
      const c = horizontal ? py : px;
      if ((a[1] > c) !== (b[1] > c)) cuts.push(a[0] + ((c - a[1]) * (b[0] - a[0])) / (b[1] - a[1]));
    }
    cuts.sort((m, n) => m - n);
    const at = horizontal ? px : py;
    for (let i = 0; i + 1 < cuts.length; i += 2) if (at >= cuts[i] && at <= cuts[i + 1]) return cuts[i + 1] - cuts[i];
    return 0;
  };
  return [along(true), along(false)];
}
const bboxOf = (mp) => { let s = 90, w = 180, n = -90, e = -180; for (const p of mp) for (const [x, y] of p[0]) { s = Math.min(s, y); n = Math.max(n, y); w = Math.min(w, x); e = Math.max(e, x); } return [s, w, n, e]; };
const areaOf = (mp) => mp.reduce((a, p) => a + Math.abs(ringArea(p[0])) - p.slice(1).reduce((b, h) => b + Math.abs(ringArea(h)), 0), 0);
function pointIn(mp) { const main = mainPart(mp), xs = main[0].map((p) => p[0]), ys = main[0].map((p) => p[1]); const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)]; for (let n = 1; n < 40; n++) for (let i = 1; i < n * 2; i += 2) for (let j = 1; j < n * 2; j += 2) { const x = x0 + ((x1 - x0) * i) / (n * 2), y = y0 + ((y1 - y0) * j) / (n * 2); if (inMulti(x, y, mp)) return [x, y]; } return [(x0 + x1) / 2, (y0 + y1) / 2]; }

// ---------------------------------------------------------------- names
const FIX = { ">": "A", "|": "I", "@": "U", "#": "u", "\\": "i" };
const fixChars = (s) => s.replace(/[>|@#\\]/g, (c) => FIX[c]);
const looksBroken = (n) => n.replace(/[^A-Za-z]/g, "").length < 4 && !/^(NTR|UNA|MON|LEH|DIU|NUH|MAU)$/i.test(n.trim());
const oldNameAt = (mp, state) => { const [x, y] = pointIn(mp); const o = oldFeatures.find((f) => polys(f.geometry).some((p) => inRing(x, y, p[0])) && (!state || stateKey(f.properties.st_nm) === state)); return o?.properties.district; };
const NAME_FIX = { "Bengaluru (Rural)": "Bengaluru Rural", "Bengaluru (Urban)": "Bengaluru Urban", "South 24parganas": "South 24 Parganas", "Medchal_malkajgiri": "Medchal Malkajgiri", "Jaipur (Gramin)": "Jaipur Gramin", "Jodhpur (Gramin)": "Jodhpur Gramin", "Janjgir - Champa": "Janjgir-Champa", Ntr: "NTR", Ball: "Ballari", Belag: "Belagavi", Chikkaball: "Chikkaballapura", "Dr.b.r.ambedkar Konaseema": "Dr. B.R. Ambedkar Konaseema", "Medchal_Malkajgiri": "Medchal Malkajgiri" };

// ---------------------------------------------------------------- group
const byState = new Map(), disputed = [];
let repaired = 0;
for (const f of features) {
  const p = f.properties; let mp = clean(polys(f.geometry));
  if (!mp.length) continue;
  const remarks = p.remarks && /DISPUTED/i.test(p.remarks) ? p.remarks : null;
  let skey = p.state ? stateKey(p.state) : null;
  if (p.state && /GUJARAT and DNH/i.test(p.state)) skey = null;
  if (!skey) {
    const vs = (t) => t.toUpperCase().replace(/[^A-Z]/g, "").replace(/[AEIOU]/g, "");
    const codes = remarks ? remarks.replace(/^.*\(/, "").replace(/\)$/, "").split("&").map((t) => Object.entries(STATES).find(([k]) => vs(k) === vs(t))?.[1][0]).filter(Boolean) : [];
    disputed.push({ states: [...new Set(codes.length ? codes : ["GJ"])], remarks: remarks ?? "Islands without a district", geometry: mp });
    continue;
  }
  let name = fixChars(String(p.district ?? "").trim());
  if (looksBroken(name)) { const o = oldNameAt(mp, skey); if (o) { name = o; repaired++; } }
  if (name === name.toUpperCase()) name = title(name);
  name = NAME_FIX[name] ?? name;
  if (!byState.has(skey)) byState.set(skey, new Map());
  const m = byState.get(skey), k = slug(name);
  if (m.has(k)) m.get(k).geometry = [...m.get(k).geometry, ...mp]; else m.set(k, { name, geometry: mp });
}
const states = [], districts = [];
for (const [skey, list] of [...byState].sort((a, b) => a[0].localeCompare(b[0]))) {
  const [code, kind, short] = STATES[skey];
  const ds = [...list.values()].sort((a, b) => a.name.localeCompare(b.name)).map((d) => ({ code: `${code}-${slug(d.name)}`, name: d.name, state: code, geometry: d.geometry }));
  for (const d of ds) { d.label = labelPoint(d.geometry); d.bbox = bboxOf(d.geometry); d.area = areaOf(d.geometry); d.runs = runs(d.geometry, d.label); districts.push(d); }
  const merged = clean(polygonClipping.union(...ds.map((d) => d.geometry)));
  const label = labelPoint(merged);
  states.push({ code, kind, name: skey, short: short ?? skey, geometry: merged, label, bbox: bboxOf(merged), area: areaOf(merged), runs: runs(merged, label) });
}
for (const name of Object.keys(STATES)) if (!byState.has(name)) throw new Error(`no districts for ${name}`);

// ---------------------------------------------------------------- encode (delta, 1e-4 degrees)
const enc = (mp) => mp.map((p) => p.map((r) => { const o = []; let px = 0, py = 0; for (const [x, y] of r) { const ix = q(x), iy = q(y); o.push(ix - px, iy - py); px = ix; py = iy; } return o; }));
const lp = (p) => [q(p[0]), q(p[1])], bb = (b) => b.map(q);
const out = {
  v: 2,
  states: states.map((s) => ({ c: s.code, n: s.name, s: s.short, t: s.kind === "ut" ? 1 : 0, l: lp(s.label), b: bb(s.bbox), a: Math.round(s.area * 1e4), r: s.runs.map(q), g: enc(s.geometry) })),
  districts: districts.map((d) => ({ c: d.code, n: d.name, t: d.state, l: lp(d.label), b: bb(d.bbox), a: Math.round(d.area * 1e4), r: d.runs.map(q), g: enc(d.geometry) })),
  disputed: disputed.map((d) => ({ s: d.states, n: d.remarks.replace(/^DISPUTED \(/, "Disputed: ").replace(/\)$/, "").replace(/RAJSTHAN/g, "Rajasthan").replace(/GUJRAT/g, "Gujarat").replace(/MADHYA PRADESH/g, "Madhya Pradesh").replace(/MAHARASHTRA/g, "Maharashtra").replace(/UTTAR PRADESH/g, "Uttar Pradesh").replace(/JHARKHAND/g, "Jharkhand").replace(/BIHAR/g, "Bihar"), g: enc(d.geometry) })),
};
const json = JSON.stringify(out);
writeFileSync("src/india/data.generated.ts", `// Generated by scripts/build-india-data.mjs. Do not edit.\n// Source: datta07/INDIAN-SHAPEFILES (MIT); names repaired, borders simplified. See README, "India map".\nexport const INDIA_RAW: string = ${JSON.stringify(json)};\n`);
const nv = (mp) => mp.reduce((n, p) => n + p.reduce((m, r) => m + r.length, 0), 0);
console.log(`states ${states.filter((s) => s.kind === "state").length}, union territories ${states.filter((s) => s.kind === "ut").length}, districts ${districts.length}, disputed pieces ${disputed.length}, names repaired from the older set ${repaired}`);
console.log(`vertices ${districts.reduce((n, d) => n + nv(d.geometry), 0)}, ${(json.length / 1024).toFixed(0)} KB`);
