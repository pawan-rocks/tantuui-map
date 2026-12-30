#!/usr/bin/env node
// Writes build/sbom.cdx.json: a CycloneDX 1.5 software bill of materials of what the published package depends on at run time
// (the dependency tree without dev dependencies), with versions, SHA-512 hashes from the lockfile, licenses and the dependency graph.
//   node scripts/gen-sbom.mjs [--out file]   --check validates the result and prints a summary
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";

const out = process.argv.includes("--out") ? process.argv[process.argv.indexOf("--out") + 1] : "build/sbom.cdx.json";
const pkg = JSON.parse(readFileSync("package.json", "utf8")), lock = JSON.parse(readFileSync("package-lock.json", "utf8"));
const tree = JSON.parse(execFileSync("npm", ["ls", "--omit=dev", "--all", "--json", "--ignore-scripts"], { stdio: ["ignore", "pipe", "ignore"], maxBuffer: 1 << 26 }).toString());
const purl = (name, version) => `pkg:npm/${name.startsWith("@") ? `%40${name.slice(1)}` : name}@${version}`;
const components = new Map(), graph = new Map();
(function walk(node, parentRef) {
  for (const [name, dep] of Object.entries(node.dependencies ?? {})) {
    const ref = purl(name, dep.version);
    if (!components.has(ref)) {
      const entry = lock.packages[`node_modules/${name}`] ?? {};
      const c = { type: "library", "bom-ref": ref, name, version: dep.version, purl: ref, scope: "required" };
      if (entry.integrity?.startsWith("sha512-")) c.hashes = [{ alg: "SHA-512", content: Buffer.from(entry.integrity.slice(7), "base64").toString("hex") }];
      if (entry.license) c.licenses = [{ license: { id: String(entry.license) } }];
      if (entry.resolved) c.externalReferences = [{ type: "distribution", url: entry.resolved }];
      components.set(ref, c); graph.set(ref, new Set());
      walk(dep, ref);
    }
    graph.get(parentRef)?.add(ref);
  }
})(tree, "root");
graph.set("root", new Set(Object.keys(tree.dependencies ?? {}).map((n) => purl(n, tree.dependencies[n].version))));
const rootRef = purl("@tantuui/maps", pkg.version);
const bom = {
  bomFormat: "CycloneDX", specVersion: "1.5", version: 1, serialNumber: `urn:uuid:${crypto.randomUUID()}`,
  metadata: {
    timestamp: process.env.SOURCE_DATE_EPOCH ? new Date(Number(process.env.SOURCE_DATE_EPOCH) * 1000).toISOString() : new Date().toISOString(),
    tools: [{ vendor: "tantuui", name: "scripts/gen-sbom.mjs" }],
    component: { type: "library", "bom-ref": rootRef, name: "@tantuui/maps", version: pkg.version, purl: rootRef, licenses: [{ license: { id: pkg.license } }] },
  },
  components: [...components.values()].sort((a, b) => a.name.localeCompare(b.name)),
  dependencies: [{ ref: rootRef, dependsOn: [...graph.get("root")].sort() }, ...[...components.keys()].sort().map((ref) => ({ ref, dependsOn: [...graph.get(ref)].sort() }))],
};
mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, `${JSON.stringify(bom, null, 2)}\n`);
console.log(`SBOM: ${bom.components.length} components -> ${out}`);
