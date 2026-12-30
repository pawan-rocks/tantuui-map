#!/usr/bin/env node
// Runs the Studio's in-browser feature checks in real (not virtual) time in headless Chrome and prints the result.
//   npm run demo:build && node scripts/run-checks.mjs            (exit code 1 if any check fails)
import { launch, waitFor } from "./lib/browser.mjs";

const b = await launch({ path: "studio.html?run=1", sitePort: 5190, cdpPort: 9333, width: 1400, height: 900 });
try {
  const raw = await waitFor(() => b.ev("document.body.dataset.checks || ''"), 150000, "the checks to finish");
  const s = JSON.parse(raw);
  const rows = await b.ev(`JSON.stringify([...document.querySelectorAll('.group')].map(g => [g.querySelector('h4 span').textContent, [...g.querySelectorAll('li')].map(li => [li.className, li.children[1].textContent + ' [' + li.children[2].textContent + ']', li.querySelector('small')?.textContent ?? ''])]))`);
  for (const [group, items] of JSON.parse(rows)) {
    console.log(`\n${group}`);
    for (const [cls, name, detail] of items) console.log(`  ${cls === "pass" ? "PASS" : cls === "skip" ? "SKIP" : "FAIL"}  ${name}${detail ? `  \u2014 ${detail}` : ""}`);
  }
  console.log(`\n${s.pass} passed, ${s.fail} failed, ${s.skip} skipped of ${s.total}`);
  b.close();
  process.exit(s.fail ? 1 : 0);
} catch (e) { console.error(e.message); b.close(); process.exit(2); }
