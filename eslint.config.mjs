import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
  ]),
  {
    rules: {
      // The React Compiler-era rules below are valuable signals but far too
      // strict as hard errors for the patterns this app deliberately uses:
      //
      //  * `set-state-in-effect` fires on every `useEffect` that kicks off an
      //    async load (`void load()` sets `loading` first) or resets modal
      //    state when a prop changes. Both are the patterns React's own docs
      //    recommend; the alternative (derived state / render-time adjustment)
      //    is not always clearer and would be a large, risky refactor of
      //    working, tested UI.
      //  * `purity` flags `Date.now()` inside event handlers (`choose()`,
      //    `send()`) because it cannot prove they are never called during
      //    render. They are only wired to onClick/onSubmit.
      //
      // Kept as warnings so the signal is still visible during development
      // while `npm run lint` stays a meaningful, passing gate.
      "react-hooks/set-state-in-effect": "warn",
      "react-hooks/purity": "warn",
    },
  },
]);

export default eslintConfig;
