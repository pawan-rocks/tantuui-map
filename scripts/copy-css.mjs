import { cpSync } from "node:fs";
cpSync("src/styles/maps.css", "dist/maps.css");
console.log("copied maps.css -> dist/");
