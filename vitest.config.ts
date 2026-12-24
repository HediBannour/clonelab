import { availableParallelism } from "node:os";
import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["packages/*/tests/**/*.test.ts", "apps/*/tests/**/*.test.ts"],
    // This only catches what never ends. A busy computer can be ten times slower than a quiet one.
    testTimeout: 180_000,
    hookTimeout: 180_000,
    expect: { poll: { timeout: 10_000 } },
    // Browser and ffmpeg tests are heavy: a small pool keeps a laptop usable.
    maxWorkers: Math.max(2, Math.min(4, Math.floor(availableParallelism() / 2))),
    maxConcurrency: 4,
  },
});
