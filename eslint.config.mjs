// ESLint (flat config). Type-aware rules for the library source, plus rules that keep it from ever turning data into markup or code.
import js from "@eslint/js";
import angularPlugin from "@angular-eslint/eslint-plugin";
import angularTemplate from "@angular-eslint/eslint-plugin-template";
import reactHooks from "eslint-plugin-react-hooks";
import globals from "globals";
import tseslint from "typescript-eslint";

const TYPED = ["src/**/*.ts", "frameworks/*/src/**/*.{ts,tsx}"];
export default tseslint.config(
  { ignores: ["dist/**", "dist-demo/**", "build/**", "coverage/**", ".cache/**", "node_modules/**", "frameworks/*/dist/**", "src/india/data.generated.ts", "src/india/pincode-data/**"] },
  js.configs.recommended,
  {
    files: TYPED,
    extends: [...tseslint.configs.recommendedTypeChecked],
    // The library source uses tsconfig.json. The framework bindings import the library by name; tsconfig.lint.json maps that name to the source,
    // so linting works on a fresh checkout (no build needed first).
    languageOptions: { parserOptions: { projectService: false, project: ["./tsconfig.json", "./tsconfig.lint.json"], tsconfigRootDir: import.meta.dirname }, globals: globals.browser },
    rules: {
      "@typescript-eslint/no-unused-vars": ["error", { argsIgnorePattern: "^_", varsIgnorePattern: "^_", caughtErrors: "none" }],
      "@typescript-eslint/consistent-type-imports": ["error", { fixStyle: "inline-type-imports" }],
      // Event payloads and framework adapters are loosely typed on purpose
      "@typescript-eslint/no-explicit-any": "off",
      "@typescript-eslint/no-unsafe-assignment": "off",
      "@typescript-eslint/no-unsafe-member-access": "off",
      "@typescript-eslint/no-unsafe-call": "off",
      "@typescript-eslint/no-unsafe-return": "off",
      "@typescript-eslint/no-unsafe-argument": "off",
      "@typescript-eslint/unbound-method": "off",
      "@typescript-eslint/no-misused-promises": ["error", { checksVoidReturn: { attributes: false } }],
      eqeqeq: ["error", "always"],
      "no-console": ["error", { allow: ["warn", "error", "info"] }],
    },
  },
  // Security: the library must never turn feature data, names or URLs into markup or code. Text goes through textContent.
  {
    files: TYPED,
    rules: {
      "no-eval": "error", "no-implied-eval": "error", "no-new-func": "error", "no-script-url": "error",
      "no-restricted-properties": ["error",
        { property: "innerHTML", message: "Use textContent or DOM APIs. Never inject HTML." },
        { property: "outerHTML", message: "Use textContent or DOM APIs. Never inject HTML." },
        { property: "insertAdjacentHTML", message: "Use textContent or DOM APIs. Never inject HTML." },
        { object: "document", property: "write", message: "Never use document.write." },
      ],
      "no-restricted-globals": ["error", { name: "eval", message: "Never evaluate strings." }],
    },
  },
  // React bindings: hooks rules
  {
    files: ["frameworks/react/**/*.{ts,tsx}", "demo/**/*.tsx"],
    plugins: { "react-hooks": reactHooks },
    rules: { ...reactHooks.configs.recommended.rules },
  },
  // Angular bindings
  {
    files: ["frameworks/angular/**/*.ts"],
    plugins: { "@angular-eslint": angularPlugin, "@angular-eslint/template": angularTemplate },
    processor: angularTemplate.processors["extract-inline-html"],
    rules: {
      ...angularPlugin.configs.recommended.rules,
      "@angular-eslint/component-selector": ["error", { type: "element", prefix: "tui", style: "kebab-case" }],
      "@angular-eslint/directive-selector": ["error", { type: "element", prefix: "tui", style: "kebab-case" }],
    },
  },
  // Tests and demo: TypeScript syntax without type-aware rules
  {
    files: ["test/**/*.ts", "frameworks/*/test/**/*.{ts,tsx}", "demo/**/*.{ts,tsx}", "*.config.{ts,mjs}"],
    extends: [...tseslint.configs.recommended],
    languageOptions: { globals: { ...globals.node, ...globals.browser } },
    rules: {
      "@typescript-eslint/no-non-null-assertion": "off", "@typescript-eslint/no-explicit-any": "off", eqeqeq: ["error", "always"],
      "@typescript-eslint/no-unused-vars": ["error", { argsIgnorePattern: "^_", varsIgnorePattern: "^_", caughtErrors: "none" }],
      "@typescript-eslint/no-empty-function": "off", "@typescript-eslint/no-this-alias": "off",
    },
  },
  // Node scripts
  {
    files: ["scripts/**/*.mjs"],
    languageOptions: { globals: { ...globals.node, ...globals.browser }, ecmaVersion: 2023, sourceType: "module" },
    rules: { "no-unused-vars": ["error", { argsIgnorePattern: "^_", varsIgnorePattern: "^_", caughtErrors: "none" }], eqeqeq: ["error", "always"] },
  },
);
