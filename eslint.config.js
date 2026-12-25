import js from "@eslint/js";
import reactHooks from "eslint-plugin-react-hooks";
import globals from "globals";
import tseslint from "typescript-eslint";

export default tseslint.config(
  { ignores: ["**/dist/**", "**/node_modules/**", "**/.wrangler/**", "**/.clonelab/**", "apps/dashboard/frames/**", "apps/dashboard/public/**", "apps/dashboard/.ssr/**", "apps/dashboard/.film/**", "apps/dashboard/src/generated/**", "packages/core/tests/fixtures/**"] },
  js.configs.recommended,
  ...tseslint.configs.strict,
  ...tseslint.configs.stylistic,
  {
    languageOptions: { globals: { ...globals.node, ...globals.browser } },
    rules: {
      eqeqeq: ["error", "always"],
      "no-eval": "error",
      "no-implied-eval": "error",
      "no-new-func": "error",
      "no-control-regex": "off",
      "@typescript-eslint/no-unused-vars": ["error", { argsIgnorePattern: "^_", varsIgnorePattern: "^_", ignoreRestSiblings: true }],
    },
  },
  { files: ["apps/dashboard/**/*.{ts,tsx}"], ...reactHooks.configs.flat.recommended },
  { files: ["**/tests/**"], rules: { "@typescript-eslint/no-non-null-assertion": "off" } },
);
