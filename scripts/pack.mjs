#!/usr/bin/env node
// Builds the single publishable package @tantuui/maps in build/packages/tantuui-maps (run `npm run build` first).
// Subpaths: "." (vanilla, controller, engine), "./core" (no engine), "./react", "./vue", "./angular", "./draw", "./tracking", "./layers", "./geo", "./controls", "./services", CSS.
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { join } from "node:path";
const root = JSON.parse(readFileSync("package.json", "utf8"));
if (!existsSync("dist/index.js")) { console.error("dist/ is missing. Run npm run build first."); process.exit(1); }
const pkg = "build/packages/tantuui-maps";
rmSync("build/packages", { recursive: true, force: true });
mkdirSync(pkg, { recursive: true });
cpSync("dist", join(pkg, "dist"), { recursive: true });
// The package page on npm shows README.npm.md (install and use); the repository README (setup and development) stays in the repo
if (existsSync("README.npm.md")) cpSync("README.npm.md", join(pkg, "README.md"));
else if (existsSync("README.md")) cpSync("README.md", join(pkg, "README.md"));
if (existsSync("LICENSE")) cpSync("LICENSE", join(pkg, "LICENSE"));
const repo = process.env.GITHUB_REPOSITORY;   // set by GitHub Actions: npm provenance needs the repository field to match
const sub = (n) => ({ types: `./dist/${n}.d.ts`, import: `./dist/${n}.js` });
writeFileSync(join(pkg, "package.json"), JSON.stringify({
  name: "@tantuui/maps", version: root.version, type: "module", description: root.description, license: root.license,
  author: root.author, keywords: root.keywords, publishConfig: { access: "public", provenance: true },
  ...(repo ? { repository: { type: "git", url: `git+https://github.com/${repo}.git` }, homepage: `https://github.com/${repo}#readme`, bugs: { url: `https://github.com/${repo}/issues` } } : {}),
  engines: { node: ">=18" },
  sideEffects: ["**/*.css"],
  main: "./dist/index.js", module: "./dist/index.js", types: "./dist/index.d.ts",
  exports: {
    ".": sub("index"), "./core": sub("core"), "./draw": sub("draw/index"), "./tracking": sub("tracking/index"), "./layers": sub("layers/index"), "./geo": sub("geo/index"), "./geo/ops": sub("geo/ops"), "./controls": sub("controls/index"), "./services": sub("services/index"), "./india": sub("india/index"), "./react": sub("react/index"), "./vue": sub("vue/index"), "./angular": sub("angular/index"),
    "./maps.css": "./dist/maps.css",
  },
  files: ["dist", "README.md", "LICENSE"],
  dependencies: root.dependencies, peerDependencies: root.peerDependencies, peerDependenciesMeta: root.peerDependenciesMeta,
}, null, 2) + "\n");
console.log(`Packed ${pkg}`);
if (process.argv.includes("--tarball")) execFileSync("npm", ["pack", "--pack-destination", ".."], { cwd: pkg, stdio: "inherit" });
