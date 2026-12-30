// Download a pinned data source (scripts/data-sources.json) once into .cache/india and refuse it unless its SHA-256 matches the pin.
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
const sources = JSON.parse(readFileSync(new URL("../data-sources.json", import.meta.url), "utf8"));
const sha256 = (buf) => createHash("sha256").update(buf).digest("hex");
export async function pinned(name, dir = ".cache/india") {
  const src = sources[name];
  if (!src) throw new Error(`unknown data source "${name}"`);
  mkdirSync(dir, { recursive: true });
  const file = `${dir}/${name}.geojson`;
  if (!existsSync(file)) { console.log("downloading", src.url); writeFileSync(file, Buffer.from(await (await fetch(src.url)).arrayBuffer())); }
  const got = sha256(readFileSync(file));
  if (got !== src.sha256) throw new Error(`${name}: the file does not match its pinned SHA-256 (${got} instead of ${src.sha256}). Delete ${file} and check ${src.url}.`);
  return file;
}
