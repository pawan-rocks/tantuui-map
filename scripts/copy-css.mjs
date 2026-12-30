import { cpSync, existsSync } from "node:fs";
cpSync("src/styles/maps.css", "dist/maps.css");
console.log("copied maps.css -> dist/");
// Pincode area files (not part of the JS): dist/india-pincodes/KL.json, index.json, ... Serve this folder and pass its URL as `pincodes.baseUrl`.
if (existsSync("assets/india-pincodes")) { cpSync("assets/india-pincodes", "dist/india-pincodes", { recursive: true }); console.log("copied india-pincodes -> dist/"); }
