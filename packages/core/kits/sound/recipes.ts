import type { Recipe } from "./synth.ts";

/** Only here so that the other files can be checked on their own. The real recipes are written from a study. */
export const RECIPES = {
  tick: { ms: 40, layers: [{ kind: "tone", at: 0, from: 1500, to: 1500, glideMs: 0, attackMs: 0.5, holdMs: 0, decayMs: 28, level: 0.5 }] },
} satisfies Record<string, Recipe>;
export type SoundName = keyof typeof RECIPES;
