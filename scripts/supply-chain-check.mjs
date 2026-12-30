#!/usr/bin/env node
// Supply chain check for this repository and for the package it publishes. Every line below is a yes or no answer; the exit code is 1 if any is "no".
//   node scripts/supply-chain-check.mjs              all checks (needs the network for `npm audit`, and a built package: npm run build && node scripts/pack.mjs)
//   node scripts/supply-chain-check.mjs --offline    skip `npm audit`
//   node scripts/supply-chain-check.mjs --no-package skip the checks of the built package
// This is a checklist of what can be verified here. It is not a score from an outside service (OpenSSF Scorecard, Socket, Snyk run their own).
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";

const offline = process.argv.includes("--offline"), noPackage = process.argv.includes("--no-package");
const read = (f) => readFileSync(f, "utf8");
const json = (f) => JSON.parse(read(f));
const walk = (dir) => (existsSync(dir) ? readdirSync(dir).flatMap((f) => (statSync(join(dir, f)).isDirectory() ? walk(join(dir, f)) : [join(dir, f)])) : []);
const results = [];
const check = (group, name, fn) => {
  try { const r = fn(); results.push({ group, name, ok: r === undefined || r === true || (typeof r === "string"), note: typeof r === "string" ? r : "" }); }
  catch (e) { results.push({ group, name, ok: false, note: e.message.split("\n")[0] }); }
};
const assert = (c, msg) => { if (!c) throw new Error(msg); return true; };

const pkg = json("package.json"), lock = existsSync("package-lock.json") ? json("package-lock.json") : null;
const lockPkgs = lock ? Object.entries(lock.packages).filter(([k]) => k) : [];
const EXACT = /^\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?$/;
const ALLOWED_LICENSES = new Set(["MIT", "ISC", "Apache-2.0", "BSD-2-Clause", "BSD-3-Clause", "0BSD", "CC0-1.0", "BlueOak-1.0.0", "Unlicense", "Python-2.0", "CC-BY-4.0"]);

// ---------------------------------------------------------------- dependencies
check("Dependencies", "a lockfile is committed (lockfileVersion 3 or newer)", () => assert(lock && lock.lockfileVersion >= 3, "package-lock.json is missing or old"));
check("Dependencies", "every locked package has an integrity hash and comes from the npm registry", () => {
  const bad = lockPkgs.filter(([, v]) => !v.link && (!v.integrity || !/^https:\/\/registry\.npmjs\.org\//.test(v.resolved ?? ""))).map(([k]) => k);
  assert(!bad.length, `${bad.length} without: ${bad.slice(0, 3).join(", ")}`); return `${lockPkgs.length} packages`;
});
check("Dependencies", "no dependency comes from git, a URL or a local path", () => {
  const bad = []; for (const f of ["dependencies", "devDependencies", "optionalDependencies"]) for (const [n, v] of Object.entries(pkg[f] ?? {})) if (/^(git|github|http|file|link):|\//.test(v) && !v.startsWith("npm:")) bad.push(`${n}@${v}`);
  assert(!bad.length, bad.join(", "));
});
check("Dependencies", "dependencies and devDependencies use exact versions (no ^, ~, * or tags)", () => {
  const bad = []; for (const f of ["dependencies", "devDependencies"]) for (const [n, v] of Object.entries(pkg[f] ?? {})) if (!EXACT.test(v)) bad.push(`${n}@${v}`);
  assert(!bad.length, bad.join(", "));
});
check("Dependencies", "package.json versions equal what the lockfile installs", () => {
  const bad = []; for (const f of ["dependencies", "devDependencies"]) for (const [n, v] of Object.entries(pkg[f] ?? {})) if (lock.packages[`node_modules/${n}`]?.version !== v) bad.push(n);
  assert(!bad.length, `differ: ${bad.join(", ")}`);
});
check("Dependencies", "the installed tree is consistent (npm ls finds nothing missing, invalid or extraneous)", () => { execFileSync("npm", ["ls", "--all"], { stdio: "pipe" }); });
check("Dependencies", "the published package has very few runtime dependencies", () => { const n = Object.keys(pkg.dependencies ?? {}).length; assert(n <= 3, `${n} runtime dependencies`); return `${n}: ${Object.keys(pkg.dependencies ?? {}).join(", ")}`; });
check("Dependencies", "no package in the runtime tree runs an install script", () => {
  const prod = JSON.parse(execFileSync("npm", ["ls", "--omit=dev", "--all", "--json"], { stdio: ["ignore", "pipe", "ignore"] }).toString());
  const names = new Set(); (function w(d) { for (const [n, v] of Object.entries(d.dependencies ?? {})) { names.add(n); w(v); } })(prod);
  const bad = [...names].filter((n) => lock.packages[`node_modules/${n}`]?.hasInstallScript);
  assert(!bad.length, bad.join(", ")); return `${names.size} runtime packages`;
});
check("Dependencies", "every runtime package has an allowed open source license", () => {
  const prod = JSON.parse(execFileSync("npm", ["ls", "--omit=dev", "--all", "--json"], { stdio: ["ignore", "pipe", "ignore"] }).toString());
  const names = new Set(); (function w(d) { for (const [n, v] of Object.entries(d.dependencies ?? {})) { names.add(n); w(v); } })(prod);
  const bad = [...names].filter((n) => { const l = lock.packages[`node_modules/${n}`]?.license; return !l || !String(l).split(/ OR |[()]/).map((x) => x.trim()).filter(Boolean).some((x) => ALLOWED_LICENSES.has(x)); });
  assert(!bad.length, `not allowed: ${bad.join(", ")}`);
});
if (!offline) check("Dependencies", "npm audit reports no known vulnerability (runtime and development, any severity)", () => {
  try { execFileSync("npm", ["audit", "--audit-level=low"], { stdio: "pipe" }); } catch (e) { throw new Error(`npm audit: ${String(e.stdout).split("\n").find((l) => /vulnerabilit/.test(l)) ?? "failed"}`, { cause: e }); }
});

// ---------------------------------------------------------------- install configuration
const npmrc = existsSync(".npmrc") ? read(".npmrc") : "";
check("Install settings", ".npmrc turns off install scripts, saves exact versions and enforces engines", () => {
  for (const line of ["ignore-scripts=true", "save-exact=true", "engine-strict=true", "package-lock=true"]) assert(new RegExp(`^${line}$`, "m").test(npmrc), `missing ${line}`);
});
check("Install settings", ".npmrc uses only the public npm registry", () => assert(/^registry=https:\/\/registry\.npmjs\.org\/$/m.test(npmrc) && !/_authToken|_auth=/.test(npmrc), "registry line missing, or a token is stored in .npmrc"));
check("Install settings", "package.json declares the Node versions it supports (engines)", () => assert(pkg.engines?.node, "no engines.node"));
check("Install settings", "no secret-looking file is committed or waiting to be (.env, keys, tokens)", () => {
  const tracked = execFileSync("git", ["ls-files", "--cached", "--others", "--exclude-standard"], { stdio: ["ignore", "pipe", "ignore"] }).toString().split("\n").filter(Boolean);
  const bad = tracked.filter((f) => /(^|\/)(\.env(\..*)?|.*\.(pem|key|jwk|p12|pfx)|\.secrets)$/i.test(f) && !/\.env\.example$/.test(f));
  assert(!bad.length, bad.join(", "));
});

// ---------------------------------------------------------------- automation and policy
const workflows = walk(".github/workflows").filter((f) => /\.ya?ml$/.test(f));
check("Automation", "CI, publish, CodeQL, dependency review and Scorecard workflows exist", () => { for (const n of ["ci", "publish", "codeql", "dependency-review", "scorecard"]) assert(workflows.some((f) => f.endsWith(`${n}.yml`)), `missing ${n}.yml`); });
check("Automation", "every GitHub Action is pinned to a full commit SHA", () => {
  const bad = []; for (const f of workflows) for (const m of read(f).matchAll(/^\s*-?\s*uses:\s*(\S+)/gm)) if (!/^\.\//.test(m[1]) && !/@[0-9a-f]{40}$/.test(m[1])) bad.push(`${f}: ${m[1]}`);
  assert(!bad.length, bad.slice(0, 2).join("; "));
});
check("Automation", "every workflow limits the token (top-level permissions) and none uses pull_request_target", () => {
  for (const f of workflows) { const t = read(f); assert(/^permissions:/m.test(t), `${f} has no top-level permissions`); assert(!/pull_request_target/.test(t), `${f} uses pull_request_target`); }
});
check("Automation", "checkout does not keep the token in the repository (persist-credentials: false)", () => {
  for (const f of workflows) { const t = read(f); const n = (t.match(/actions\/checkout@/g) ?? []).length, k = (t.match(/persist-credentials:\s*false/g) ?? []).length; assert(n === k, `${f}: ${n - k} checkout step(s) keep credentials`); }
});
check("Automation", "the publish workflow signs a provenance statement (id-token + --provenance) and installs without scripts", () => {
  const t = read(".github/workflows/publish.yml"); assert(/id-token:\s*write/.test(t) && /--provenance/.test(t), "no provenance"); assert(/npm ci/.test(t), "no npm ci");
});
check("Automation", "Dependabot watches npm packages and GitHub Actions", () => { const t = read(".github/dependabot.yml"); assert(/package-ecosystem:\s*"?npm/.test(t) && /package-ecosystem:\s*"?github-actions/.test(t), "missing an ecosystem"); });
check("Automation", "a security policy (SECURITY.md) says how to report a problem", () => assert(existsSync("SECURITY.md") && /report/i.test(read("SECURITY.md")), "SECURITY.md is missing"));
check("Automation", "a license file is present", () => assert(existsSync("LICENSE"), "LICENSE is missing"));

// ---------------------------------------------------------------- data provenance
const sources = existsSync("scripts/data-sources.json") ? json("scripts/data-sources.json") : {};
check("Data", "every downloaded data source is pinned to an exact commit and a SHA-256", () => {
  const entries = Object.entries(sources).filter(([k]) => !k.startsWith("_")); assert(entries.length >= 3, "sources missing");
  for (const [k, v] of entries) { assert(/^[0-9a-f]{7,40}$/.test(v.commit), `${k}: commit`); assert(v.url.includes(v.commit), `${k}: url is not pinned to the commit`); assert(/^[0-9a-f]{64}$/.test(v.sha256), `${k}: sha256`); assert(v.license, `${k}: license`); }
  return `${entries.length} sources`;
});
check("Data", "the generated data is in the repository and says where it came from", () => {
  assert(/Generated by scripts\/build-india-data\.mjs/.test(read("src/india/data.generated.ts").slice(0, 300)), "header missing");
  assert(existsSync("src/india/pincode-data/loaders.ts") && walk("src/india/pincode-data").length >= 38, "pincode data missing");
});

// ---------------------------------------------------------------- the published package
const out = "build/packages/tantuui-maps";
if (!noPackage) {
  const ready = existsSync(join(out, "package.json"));
  check("Published package", "the package was built (run: npm run build && node scripts/pack.mjs)", () => assert(ready, `${out} is missing`));
  if (ready) {
    const p = json(join(out, "package.json"));
    check("Published package", "it has no scripts, no bin and no install hooks", () => { assert(!p.scripts && !p.bin, "scripts or bin present"); });
    check("Published package", "it publishes publicly with provenance", () => assert(p.publishConfig?.access === "public" && p.publishConfig?.provenance === true, "publishConfig"));
    check("Published package", "its runtime dependencies are exactly the repository's", () => assert(JSON.stringify(p.dependencies) === JSON.stringify(pkg.dependencies), "dependencies differ"));
    check("Published package", "it ships only dist, README, LICENSE and package.json", () => {
      const list = JSON.parse(execFileSync("npm", ["pack", "--dry-run", "--json", "--ignore-scripts"], { cwd: out, stdio: ["ignore", "pipe", "ignore"] }).toString())[0].files.map((f) => f.path);
      const bad = list.filter((f) => !(/^dist\//.test(f) || ["package.json", "LICENSE", "README.md"].includes(f))); assert(!bad.length, bad.slice(0, 3).join(", ")); return `${list.length} files`;
    });
    check("Published package", "it contains no secret-looking file and no source maps", () => {
      const bad = walk(out).filter((f) => /(^|\/)(\.env.*|.*\.(pem|key|jwk|map))$/i.test(f)); assert(!bad.length, bad.slice(0, 3).join(", "));
    });
    const js = walk(join(out, "dist")).filter((f) => f.endsWith(".js"));
    check("Published package", "its code never evaluates strings or writes raw HTML (eval, new Function, document.write, innerHTML)", () => {
      const bad = js.filter((f) => !/pincode-data|data\.generated/.test(f) && /\beval\s*\(|new Function\s*\(|document\.write\s*\(|\.innerHTML\s*=|\.outerHTML\s*=|insertAdjacentHTML/.test(read(f)));
      assert(!bad.length, bad.slice(0, 3).join(", "));
    });
    check("Published package", "its code makes no request to a host outside the documented list (tiles, search, routing)", () => {
      const allowed = new Set(["www.w3.org", "nominatim.openstreetmap.org", "router.project-osrm.org", "routing.openstreetmap.de", "www.openstreetmap.org", "tile.openstreetmap.org", "{s}.tile.opentopomap.org", "opentopomap.org", "server.arcgisonline.com"]);
      const found = new Set(); for (const f of js) for (const m of read(f).matchAll(/https?:\/\/([^/\s"'`)<>\\:]+)/g)) found.add(m[1]);
      const bad = [...found].filter((h) => !allowed.has(h)); assert(!bad.length, `unlisted host: ${bad.join(", ")}`); return `${found.size} hosts, all listed`;
    });
    check("Published package", "its code does not use child_process, fs, net or other Node modules", () => {
      const bad = js.filter((f) => /from\s+["']node:|require\(["'](fs|net|http|https|child_process|os)["']\)/.test(read(f))); assert(!bad.length, bad.slice(0, 3).join(", "));
    });
  }
  check("Published package", "an SBOM (CycloneDX) lists the runtime dependencies with hashes and licenses", () => {
    execFileSync(process.execPath, ["scripts/gen-sbom.mjs", "--out", "build/sbom.cdx.json"], { stdio: "pipe" });
    const sbom = json("build/sbom.cdx.json");
    const names = Object.keys(pkg.dependencies ?? {});
    assert(sbom.bomFormat === "CycloneDX" && names.every((n) => sbom.components.some((c) => c.name === n)), "a runtime dependency is missing from the SBOM");
    assert(sbom.components.every((c) => c.hashes?.[0]?.content && c.licenses?.length), "a component has no hash or license");
    return `${sbom.components.length} components`;
  });
}

// ---------------------------------------------------------------- report
let group = "";
for (const r of results) { if (r.group !== group) { group = r.group; console.log(`\n${group}`); } console.log(`  ${r.ok ? "PASS" : "FAIL"}  ${r.name}${r.note ? `  (${r.note})` : ""}`); }
const passed = results.filter((r) => r.ok).length;
console.log(`\nSupply chain checks: ${passed} of ${results.length} pass (${Math.round((passed / results.length) * 100)}%)`);
if (passed !== results.length) process.exit(1);
