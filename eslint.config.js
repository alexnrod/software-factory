import eslint from "@eslint/js";
import { defineConfig } from "eslint/config";
import reactHooks from "eslint-plugin-react-hooks";
import tseslint from "typescript-eslint";

export default defineConfig(
  { ignores: [".npm-cache/", "**/dist/"] },
  eslint.configs.recommended,
  tseslint.configs.strictTypeChecked,
  { files: ["packages/web/**/*.{ts,tsx}"], extends: [reactHooks.configs.flat["recommended-latest"]] },
  { languageOptions: { parserOptions: { projectService: true, tsconfigRootDir: import.meta.dirname } } },
  // Root JS config files sit outside the package tsconfigs.
  { files: ["**/*.js"], extends: [tseslint.configs.disableTypeChecked] },
);
