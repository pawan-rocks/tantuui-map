// Starts the built demo (vite preview) and headless Chrome, and returns a small DevTools-protocol client.
// Set CHROME=/path/to/chrome if Chrome is not in a default location.
import { spawn } from "node:child_process";
import { existsSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const CHROME = process.env.CHROME ?? ["/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", "/usr/bin/google-chrome", "/usr/bin/chromium", "/usr/bin/chromium-browser"].find(existsSync);

export async function waitFor(fn, ms, what) {
  const t = Date.now();
  for (;;) { try { const v = await fn(); if (v) return v; } catch { /* retry */ } if (Date.now() - t > ms) throw new Error(`timed out waiting for ${what}`); await sleep(250); }
}

export async function launch({ path, sitePort, cdpPort, width = 1400, height = 860 }) {
  if (!CHROME) { console.error("Chrome not found. Set CHROME=/path/to/chrome"); process.exit(2); }
  const procs = [];
  const close = () => procs.forEach((p) => { try { p.kill(); } catch { /* already gone */ } });
  process.on("exit", close);
  procs.push(spawn("npx", ["vite", "preview", "--config", "demo/vite.config.ts", "--host", "127.0.0.1", "--port", String(sitePort), "--strictPort"], { stdio: "ignore" }));
  procs.push(spawn(CHROME, ["--headless=new", `--remote-debugging-port=${cdpPort}`, `--user-data-dir=${mkdtempSync(join(tmpdir(), "tuimap-chrome-"))}`, `--window-size=${width},${height}`, "--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist", "--no-first-run", "about:blank"], { stdio: "ignore" }));
  await waitFor(() => fetch(`http://127.0.0.1:${sitePort}/studio.html`).then((r) => r.ok), 20000, "the preview server (run npm run demo:build first)");
  await waitFor(() => fetch(`http://127.0.0.1:${cdpPort}/json/version`).then((r) => r.ok), 20000, "Chrome");
  const target = await (await fetch(`http://127.0.0.1:${cdpPort}/json/new?${encodeURIComponent(`http://127.0.0.1:${sitePort}/${path}`)}`, { method: "PUT" })).json();
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
  let id = 0; const pending = new Map();
  ws.onmessage = (m) => { const d = JSON.parse(m.data); pending.get(d.id)?.(d); };
  const send = (method, params = {}) => new Promise((r) => { const i = ++id; pending.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
  await send("Page.enable"); await send("Page.bringToFront"); await send("Emulation.setFocusEmulationEnabled", { enabled: true });
  await send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile: false });
  const ev = async (expression) => {
    const r = await send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true });
    if (r.result?.exceptionDetails) throw new Error(r.result.exceptionDetails.exception?.description ?? "evaluation failed");
    return r.result?.result?.value;
  };
  return { send, ev, close };
}
