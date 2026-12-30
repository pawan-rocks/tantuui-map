import { launch, sleep } from "./lib/browser.mjs";
const b = await launch({ path: "studio.html?geocoder=mock#checks", sitePort: 4392, cdpPort: 9392 });
await sleep(3000);
await b.ev(`window.__studio.runChecks("india-pincodes")`);
console.log(await b.ev(`document.body.dataset.checks`));
b.close(); process.exit(0);
