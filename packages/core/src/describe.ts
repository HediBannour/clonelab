import { bezierCss, nearestName, springSettleMs } from "./easing.ts";
import { curveFromMotion } from "./physics.ts";
import type { ComponentSpec, Curve } from "./schema.ts";

export function describeMotion({ motion }: ComponentSpec): string {
  if (motion.spring) {
    const { stiffness, damping, mass } = motion.spring;
    return `spring, stiffness ${stiffness}, damping ${damping}, mass ${mass}`;
  }
  if (motion.points) return `${Math.round(motion.durationMs)} ms, along ${motion.points.length} measured points`;
  const name = nearestName(motion.bezier);
  return `${Math.round(motion.durationMs)} ms, ${bezierCss(motion.bezier)}${name === "custom" ? "" : ` (close to ${name})`}`;
}

/** What the generated component does, ready to draw. */
export const curveOfSpec = ({ motion }: Pick<ComponentSpec, "motion">): Curve => curveFromMotion(motion, motion.spring ? springSettleMs(motion.spring) : motion.durationMs);
