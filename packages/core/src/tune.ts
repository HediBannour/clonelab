import { springSettleMs } from "./easing.ts";
import { curveOfSpec } from "./describe.ts";
import type { Bezier, ComponentSpec, Spring } from "./schema.ts";

/** A movement being changed by hand. Both ways of writing it are kept, so switching between them loses nothing. */
export interface Tune { mode: "bezier" | "spring"; bezier: Bezier; durationMs: number; spring: Spring }

/** Where the editor starts: the movement as it is written now, and its closest equivalent the other way. */
export function tuneOf(spec: Pick<ComponentSpec, "motion">): Tune {
  const { motion } = spec;
  const curve = curveOfSpec(spec);
  return {
    mode: motion.spring ? "spring" : "bezier",
    bezier: motion.spring || motion.points ? curve.bezier.value : motion.bezier,
    durationMs: Math.max(50, curve.durationMs),
    spring: motion.spring ?? curve.spring.value,
  };
}

export const tuneMs = ({ mode, spring, durationMs }: Tune): number => (mode === "spring" ? springSettleMs(spring) : durationMs);
