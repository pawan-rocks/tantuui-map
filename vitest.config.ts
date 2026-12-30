import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";
const src = (p: string) => fileURLToPath(new URL(`./src/${p}`, import.meta.url));
export default defineConfig({
  // Framework components import the library by name; in tests that resolves to the source
  resolve: {
    alias: [
      { find: /^@tantuui\/maps\/core$/, replacement: src("core.ts") },
      { find: /^@tantuui\/maps\/india$/, replacement: src("india/index.ts") },
      { find: /^@tantuui\/maps$/, replacement: src("index.ts") },
    ],
  },
  test: {
    include: ["test/**/*.test.ts", "frameworks/*/test/**/*.test.{ts,tsx}"],
    environment: "jsdom",
  },
});
