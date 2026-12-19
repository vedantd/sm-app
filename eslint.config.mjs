import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  {
    rules: {
      // New in eslint-config-next 16. Existing mount effects and Date.now() checks are
      // hydration-safe on purpose; reworking them is behaviour work, so keep them visible as warnings.
      "react-hooks/set-state-in-effect": "warn",
      "react-hooks/purity": "warn",
    },
  },
  globalIgnores([
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
    "public/engine/**",
    "test-results/**",
    "playwright-report/**",
    "backend/**",
  ]),
]);

export default eslintConfig;
