import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";
const p = (x: string) => fileURLToPath(new URL(x, import.meta.url));
// The demo runs against the library source, so edits show up without a build
export default defineConfig({
  root: p("."),
  // /india-pincodes/*.json come from assets/ (built by scripts/build-india-pincodes.mjs)
  publicDir: p("../assets"),
  resolve: {
    alias: [
      { find: /^@tantuui\/maps\/react$/, replacement: p("../frameworks/react/src/index.ts") },
      { find: /^@tantuui\/maps\/vue$/, replacement: p("../frameworks/vue/src/index.ts") },
      { find: /^@tantuui\/maps\/core$/, replacement: p("../src/core.ts") },
      { find: /^@tantuui\/maps\/draw$/, replacement: p("../src/draw/index.ts") },
      { find: /^@tantuui\/maps\/tracking$/, replacement: p("../src/tracking/index.ts") },
      { find: /^@tantuui\/maps\/layers$/, replacement: p("../src/layers/index.ts") },
      { find: /^@tantuui\/maps\/geo$/, replacement: p("../src/geo/index.ts") },
      { find: /^@tantuui\/maps\/controls$/, replacement: p("../src/controls/index.ts") },
      { find: /^@tantuui\/maps\/services$/, replacement: p("../src/services/index.ts") },
      { find: /^@tantuui\/maps\/india$/, replacement: p("../src/india/index.ts") },
      { find: /^@tantuui\/maps\/maps\.css$/, replacement: p("../src/styles/maps.css") },
      { find: /^@tantuui\/maps$/, replacement: p("../src/index.ts") },
    ],
  },
  esbuild: { jsx: "automatic" },
  server: { port: 5174, fs: { allow: [p("..")] } },
  build: {
    outDir: p("../dist-demo"), emptyOutDir: true,
    rollupOptions: { input: { index: p("index.html"), vanilla: p("vanilla.html"), react: p("react.html"), vue: p("vue.html"), studio: p("studio.html"), props: p("props.html"), india: p("india.html") } },
  },
});
