import { bezierAt, type ComponentSpec, springAt, springSettleMs } from "@clonelab/core/light";

/** Position over time for the motion of a component, as an SVG path in a 0 to 1 box (1.2 high). */
export function curveOf({ motion }: Pick<ComponentSpec, "motion">, count = 60): { at: (t: number) => number; durationMs: number; points: [number, number][] } {
  const { spring, bezier } = motion;
  const durationMs = spring ? springSettleMs(spring) : motion.durationMs;
  const at = (t: number) => (spring ? springAt(spring, (t * durationMs) / 1000) : bezierAt(bezier, t));
  return { at, durationMs, points: Array.from({ length: count + 1 }, (_, i) => [i / count, at(i / count)]) };
}

export function CurveGlyph({ spec }: { spec: ComponentSpec }) {
  const { points, durationMs } = curveOf(spec);
  const path = points.map(([t, p], i) => `${i ? "L" : "M"}${(t * 116 + 2).toFixed(1)} ${(54 - p * 42).toFixed(1)}`).join("");
  return (
    <svg className="glyph" viewBox="0 0 120 60" role="img" aria-label={`Curve of the movement over ${Math.round(durationMs)} milliseconds`}>
      <path d="M2 54H118M2 12H118" className="guide" />
      <path d={path} className="line" />
    </svg>
  );
}
