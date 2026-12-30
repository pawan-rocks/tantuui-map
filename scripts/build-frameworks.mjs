#!/usr/bin/env node
// Compiles frameworks/* into dist/ so they ship in the one @tantuui/maps package as subpaths:
//   frameworks/react   -> dist/react    import { MapView } from "@tantuui/maps/react"
//   frameworks/vue     -> dist/vue      import { MapView } from "@tantuui/maps/vue"
//   frameworks/angular -> dist/angular  import { TantuMapComponent } from "@tantuui/maps/angular"
// React and Vue use tsc; Angular uses ngc in partial mode. Imports of the library by name are
// rewritten to relative paths so each subpath is self-contained.
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { dirname, join, relative } from "node:path";
const walk = (dir) => readdirSync(dir).flatMap((f) => (statSync(join(dir, f)).isDirectory() ? walk(join(dir, f)) : [join(dir, f)]));
const COMPILERS = { tsc: "node_modules/typescript/bin/tsc", ngc: "node_modules/@angular/compiler-cli/bundles/src/bin/ngc.js" };
for (const name of readdirSync("frameworks")) {
  const dir = join("frameworks", name);
  const tsconfig = join(dir, "tsconfig.json");
  if (!existsSync(tsconfig)) continue;
  const angular = "angularCompilerOptions" in JSON.parse(readFileSync(tsconfig, "utf8"));
  rmSync(join(dir, "dist"), { recursive: true, force: true });
  execFileSync(process.execPath, [angular ? COMPILERS.ngc : COMPILERS.tsc, "-p", tsconfig], { stdio: "inherit" });
  const out = join("dist", name);
  rmSync(out, { recursive: true, force: true });
  for (const file of walk(join(dir, "dist"))) {
    const rel = relative(join(dir, "dist"), file);
    const target = join(out, rel);
    mkdirSync(dirname(target), { recursive: true });
    if (!/\.(js|d\.ts)$/.test(file)) { cpSync(file, target); continue; }
    const up = "../".repeat(rel.split("/").length);
    // Imports of the library by name become relative paths: "@tantuui/maps" -> index.js, "@tantuui/maps/india" -> india/index.js
    const text = readFileSync(file, "utf8").replace(/(["'])@tantuui\/maps\1/g, `"${up}index.js"`).replace(/(["'])@tantuui\/maps\/india\1/g, `"${up}india/index.js"`);
    if (/["']@tantuui\/maps(\/[\w.-]+)?["']/.test(text)) throw new Error(`${file} still imports @tantuui/maps by name`);
    writeFileSync(target, text);
  }
  console.log(`built ${out}`);
}
