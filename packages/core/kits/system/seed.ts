import type { Seed } from "./make.ts";

/** Stands in for the seed that CloneLab writes. */
export const SEED: Seed = {
  scheme: "light", background: "#f7f8f7", text: "#17242b", accent: "#0b6e75", font: "sans", headingFont: "sans",
  base: 16, ratio: 1.25, headingWeight: 650, bodyLine: 1.5, headingLine: 1.1, tracking: -0.02, unit: 4,
  radius: 8, cardRadius: 14, depth: 1, fastMs: 120, baseMs: 220, slowMs: 420, ease: [0.2, 0, 0, 1],
};
