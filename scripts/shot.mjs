// Screenshot helper: node scripts/shot.mjs "<page path and query>" out.png ["<js to run first>"] [width] [height]
import { writeFileSync } from "node:fs";
import { launch, sleep } from "./lib/browser.mjs";
const [path = "studio.html", out = "/tmp/shot.png", js = "", w = "1400", h = "860"] = process.argv.slice(2);
const b = await launch({ path, sitePort: 4391, cdpPort: 9391, width: +w, height: +h });
await sleep(2500);
if (js) { await b.ev(js); await sleep(1500); }
const r = await b.send("Page.captureScreenshot", { format: "png" });
writeFileSync(out, Buffer.from(r.result.data, "base64"));
b.close(); console.log("saved", out); process.exit(0);
