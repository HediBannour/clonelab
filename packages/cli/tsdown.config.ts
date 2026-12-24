import { defineConfig } from "tsdown";

export default defineConfig({
  entry: { cli: "src/cli.ts", index: "src/index.ts" },
  format: "esm",
  platform: "node",
  target: "node22.13",
  outDir: "dist",
  tsconfig: "tsconfig.build.json",
  clean: true,
  dts: { entry: ["src/index.ts"] },
  outExtensions: () => ({ js: ".js", dts: ".d.ts" }),
  // The two internal packages are not on npm, so they travel inside this one. Everything else stays a normal dependency.
  deps: { alwaysBundle: [/^@clonelab\//] },
});
