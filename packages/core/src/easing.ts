import type { Bezier, EasingEstimate, Spring } from "./schema.ts";

export interface Sample { /** Time, 0 to 1. */ t: number; /** Progress, 0 at rest, 1 at destination. */ p: number }

export const NAMED_EASINGS: Record<string, Bezier> = {
  linear: [0, 0, 1, 1],
  ease: [0.25, 0.1, 0.25, 1],
  "ease-in": [0.42, 0, 1, 1],
  "ease-out": [0, 0, 0.58, 1],
  "ease-in-out": [0.42, 0, 0.58, 1],
  "ease-out-cubic": [0.33, 1, 0.68, 1],
  "ease-out-quart": [0.25, 1, 0.5, 1],
  "ease-out-expo": [0.16, 1, 0.3, 1],
  "ease-in-cubic": [0.32, 0, 0.67, 0],
  "ease-in-out-cubic": [0.65, 0, 0.35, 1],
  "ease-in-out-quart": [0.76, 0, 0.24, 1],
};

const round = (value: number, digits = 3) => Number(value.toFixed(digits));

/** Progress of a CSS cubic-bezier at time t, solved the way browsers do it. */
export function bezierAt([x1, y1, x2, y2]: Bezier, t: number): number {
  if (t <= 0) return 0;
  if (t >= 1) return 1;
  const curve = (a: number, b: number, s: number) => 3 * a * s * (1 - s) ** 2 + 3 * b * s * s * (1 - s) + s ** 3;
  let low = 0;
  let high = 1;
  let s = t;
  for (let i = 0; i < 40; i++) {
    const x = curve(x1, x2, s);
    if (Math.abs(x - t) < 1e-6) break;
    if (x < t) low = s;
    else high = s;
    s = (low + high) / 2;
  }
  return curve(y1, y2, s);
}

/** Position of a damped spring released from 0 towards 1, at `seconds`. */
export function springAt({ stiffness, damping, mass }: Spring, seconds: number): number {
  if (seconds <= 0) return 0;
  const w0 = Math.sqrt(stiffness / mass);
  const zeta = damping / (2 * Math.sqrt(stiffness * mass));
  if (zeta < 1) {
    const wd = w0 * Math.sqrt(1 - zeta * zeta);
    return 1 - Math.exp(-zeta * w0 * seconds) * (Math.cos(wd * seconds) + ((zeta * w0) / wd) * Math.sin(wd * seconds));
  }
  if (zeta === 1) return 1 - Math.exp(-w0 * seconds) * (1 + w0 * seconds);
  const root = w0 * Math.sqrt(zeta * zeta - 1);
  const r1 = -zeta * w0 + root;
  const r2 = -zeta * w0 - root;
  return 1 - (r2 * Math.exp(r1 * seconds) - r1 * Math.exp(r2 * seconds)) / (r2 - r1);
}

export const dampingRatio = ({ stiffness, damping, mass }: Spring) => damping / (2 * Math.sqrt(stiffness * mass));

/** Time after which the spring stays within `tolerance` of its destination, in ms. */
export function springSettleMs(spring: Spring, tolerance = 0.005, limitMs = 10_000): number {
  let last = 0;
  for (let ms = 0; ms <= limitMs; ms += 4) {
    if (Math.abs(springAt(spring, ms / 1000) - 1) > tolerance) last = ms;
  }
  return Math.min(limitMs, last + 4);
}

/** Largest amount a curve goes past its destination: 0.1 is 10 %. */
export function overshootOf(samples: Sample[]): number {
  return Math.max(0, ...samples.map((sample) => sample.p - 1));
}

/** Writes a spring as a CSS `linear()` easing, dropping the points a straight line already covers. */
export function springToLinear(spring: Spring, tolerance = 0.0025): { css: string; durationMs: number } {
  const durationMs = springSettleMs(spring);
  const count = 120;
  const points = Array.from({ length: count + 1 }, (_, i) => ({
    x: i / count,
    y: i === count ? 1 : springAt(spring, ((i / count) * durationMs) / 1000),
  }));
  const kept = simplify(points, tolerance);
  const css = kept
    .map((point, i) => {
      const y = String(round(point.y));
      return i === 0 || i === kept.length - 1 ? y : `${y} ${round(point.x * 100, 1)}%`;
    })
    .join(", ");
  return { css: `linear(${css})`, durationMs };
}

/** Ramer-Douglas-Peucker on the vertical distance, which is what an easing error is. */
function simplify(points: { x: number; y: number }[], tolerance: number): { x: number; y: number }[] {
  const first = points[0];
  const last = points[points.length - 1];
  if (!first || !last || points.length < 3) return points;
  let worst = 0;
  let index = 0;
  for (let i = 1; i < points.length - 1; i++) {
    const point = points[i];
    if (!point) continue;
    const onLine = first.y + ((last.y - first.y) * (point.x - first.x)) / (last.x - first.x);
    const distance = Math.abs(point.y - onLine);
    if (distance > worst) { worst = distance; index = i; }
  }
  if (worst <= tolerance) return [first, last];
  return [...simplify(points.slice(0, index + 1), tolerance).slice(0, -1), ...simplify(points.slice(index), tolerance)];
}

export const bezierCss = (bezier: Bezier) => `cubic-bezier(${bezier.map((v) => round(v)).join(", ")})`;

const rmse = (samples: Sample[], at: (t: number) => number) =>
  Math.sqrt(samples.reduce((sum, { t, p }) => sum + (at(t) - p) ** 2, 0) / Math.max(1, samples.length));

/** Small coordinate search. The curves are smooth, so it lands without a solver library. */
function descend(start: number[], steps: number[], bounds: [number, number][], cost: (v: number[]) => number): { value: number[]; cost: number } {
  let value = [...start];
  let best = cost(value);
  let step = [...steps];
  for (let round = 0; round < 60 && Math.max(...step.map((s, i) => s / (steps[i] ?? 1))) > 0.01; round++) {
    let moved = false;
    for (let i = 0; i < value.length; i++) {
      for (const direction of [1, -1]) {
        const next = [...value];
        const [low, high] = bounds[i] ?? [-Infinity, Infinity];
        next[i] = Math.min(high, Math.max(low, (value[i] ?? 0) + direction * (step[i] ?? 0)));
        const c = cost(next);
        if (c < best - 1e-9) { value = next; best = c; moved = true; }
      }
    }
    if (!moved) step = step.map((s) => s / 2);
  }
  return { value, cost: best };
}

/** Mean error of one curve, walking curve and samples together. Samples must be sorted by time. */
function bezierError(samples: Sample[], [x1 = 0, y1 = 0, x2 = 1, y2 = 1]: number[]): number {
  const steps = 48;
  let sum = 0;
  let i = 0;
  let px = 0;
  let py = 0;
  for (let step = 1; step <= steps; step++) {
    const s = step / steps;
    const a = 3 * s * (1 - s) ** 2;
    const b = 3 * s * s * (1 - s);
    const x = a * x1 + b * x2 + s ** 3;
    const y = a * y1 + b * y2 + s ** 3;
    for (; i < samples.length; i++) {
      const sample = samples[i];
      if (!sample || (sample.t > x && step < steps)) break;
      const expected = x === px ? y : py + ((y - py) * (Math.min(sample.t, 1) - px)) / (x - px);
      sum += (expected - sample.p) ** 2;
    }
    px = x;
    py = y;
  }
  return Math.sqrt(sum / Math.max(1, samples.length));
}

/** Enough points to describe any easing, few enough to fit in milliseconds. */
function thin(samples: Sample[], limit = 48): Sample[] {
  if (samples.length <= limit) return samples;
  return Array.from({ length: limit }, (_, i) => samples[Math.round((i * (samples.length - 1)) / (limit - 1))]).filter((s): s is Sample => s !== undefined);
}

export function fitBezier(input: Sample[]): { bezier: Bezier; error: number } {
  const samples = thin(input);
  // Starting from the closest known curves avoids both local minima and needless work.
  const starts = Object.values(NAMED_EASINGS)
    .map((start) => ({ start, error: bezierError(samples, start) }))
    .sort((a, b) => a.error - b.error)
    .slice(0, 3);
  let best: { bezier: Bezier; error: number } | null = null;
  for (const { start } of starts) {
    const { value, cost } = descend([...start], [0.12, 0.12, 0.12, 0.12], [[0, 1], [-0.5, 1.6], [0, 1], [-0.5, 1.6]], (v) => bezierError(samples, v));
    if (!best || cost < best.error) best = { bezier: value.map((v) => round(v, 2)) as Bezier, error: cost };
  }
  return best ?? { bezier: [0, 0, 1, 1], error: 1 };
}

export function fitSpring(input: Sample[], durationMs: number): { spring: Spring; error: number } {
  const samples = thin(input, 72);
  const seconds = durationMs / 1000;
  const peak = samples.reduce((a, b) => (b.p > a.p ? b : a), { t: 0.5, p: 1 });
  const over = Math.min(0.95, Math.max(0.002, peak.p - 1));
  const log = Math.log(over);
  const zeta = Math.min(0.99, -log / Math.sqrt(Math.PI ** 2 + log ** 2));
  const w0 = Math.PI / Math.max(0.01, peak.t * seconds) / Math.sqrt(1 - zeta * zeta);
  const toSpring = ([z = 1, w = 10]: number[]): Spring => ({ stiffness: w * w, damping: 2 * z * w, mass: 1 });
  const { value, cost } = descend([zeta, w0], [0.08, w0 * 0.15], [[0.05, 1.5], [1, 70]], (v) => rmse(samples, (t) => springAt(toSpring(v), t * seconds)));
  const spring = toSpring(value);
  return { spring: { stiffness: round(Math.min(5000, spring.stiffness), 0) || 1, damping: round(Math.min(500, spring.damping), 1), mass: 1 }, error: cost };
}

/**
 * Turns measured progress into something a developer can paste.
 * A curve that passes its destination is a spring; anything else is a cubic-bezier.
 */
export function estimateEasing(samples: Sample[], durationMs: number): EasingEstimate {
  if (samples.length < 4 || durationMs <= 0) {
    return { type: "cubic-bezier", css: bezierCss([0.25, 0.1, 0.25, 1]), bezier: [0.25, 0.1, 0.25, 1], nearest: "ease", overshoot: 0, error: 1, confidence: "low" };
  }
  const overshoot = overshootOf(samples);
  const grade = (error: number): EasingEstimate["confidence"] =>
    samples.length >= 12 && error < 0.02 ? "high" : samples.length >= 7 && error < 0.05 ? "medium" : "low";

  if (overshoot > 0.015) {
    const { spring, error } = fitSpring(samples, durationMs);
    return { type: "spring", css: springToLinear(spring).css, spring, nearest: "spring", overshoot: round(overshoot), error: round(error, 4), confidence: grade(error) };
  }

  const { bezier, error } = fitBezier(samples);
  let nearest = "custom";
  let nearestError = Infinity;
  for (const [name, candidate] of Object.entries(NAMED_EASINGS)) {
    const candidateError = rmse(samples, (t) => bezierAt(candidate, t));
    if (candidateError < nearestError) { nearestError = candidateError; nearest = name; }
  }
  if (nearest === "linear" && nearestError < 0.015) {
    return { type: "linear", css: "linear", bezier: [0, 0, 1, 1], nearest, overshoot: 0, error: round(nearestError, 4), confidence: grade(nearestError) };
  }
  return { type: "cubic-bezier", css: bezierCss(bezier), bezier, nearest: nearestError < 0.06 ? nearest : "custom", overshoot: round(overshoot), error: round(error, 4), confidence: grade(error) };
}

/**
 * Fits a curve to positions read frame by frame. Frames hide two things. A movement may start between two of
 * them: left aside, those few milliseconds make a spring look up to a third softer. And an ease-out ends in a
 * tail too slow to see, so the visible end comes before the real one. For a cubic-bezier both corrections
 * must explain the curve clearly better to be kept, because the curve alone can imitate them.
 */
export function fitMotion(points: { ms: number; p: number }[]): { easing: EasingEstimate; durationMs: number; lateMs: number } {
  const begin = points[0]?.ms ?? 0;
  const length = (points.at(-1)?.ms ?? 0) - begin;
  const gap = Math.max(0, (points[1]?.ms ?? 0) - begin);
  const fit = (lateMs: number, stretch = 1) => {
    const durationMs = (length - lateMs) * stretch;
    const samples = points.map(({ ms, p }): Sample => ({ t: Math.max(0, (ms - begin - lateMs) / durationMs), p }));
    return { easing: estimateEasing(samples, durationMs), durationMs, lateMs };
  };
  let best = fit(0);
  if (points.length < 5) return best;
  if (best.easing.type === "spring") {
    for (let step = gap / 4; step > gap / 40; step /= 2) {
      const from = best.lateMs;
      for (const late of step === gap / 4 ? [1, 2, 3, 4].map((n) => n * step) : [from - step, from + step]) {
        const next = fit(Math.min(gap, Math.max(0, late)));
        if (next.easing.error < best.easing.error) best = next;
      }
    }
    return best;
  }
  for (const late of [0.35, 0.7]) {
    const next = fit(late * gap);
    if (next.easing.error < best.easing.error * 0.75) best = next;
  }
  const { lateMs } = best;
  for (const stretch of [1.08, 1.18, 1.3, 1.45]) {
    const next = fit(lateMs, stretch);
    if (next.easing.type === "cubic-bezier" && next.easing.error < best.easing.error * 0.75) best = next;
  }
  return best;
}

/** Reads the easing part of a computed `transition-timing-function`. */
export function parseCssEasing(css: string): Bezier | null {
  const value = css.trim();
  if (Object.hasOwn(NAMED_EASINGS, value)) return NAMED_EASINGS[value] ?? null;
  const match = /^cubic-bezier\(([^)]+)\)$/.exec(value);
  const parts = match?.[1]?.split(",").map(Number);
  if (parts?.length !== 4 || parts.some(Number.isNaN)) return null;
  return parts as Bezier;
}

/** The function behind a CSS `linear()` easing. Points without a position are spread evenly, as in the specification. */
export function parseLinear(css: string): ((t: number) => number) | null {
  const inside = /^linear\(([^()]+)\)$/.exec(css.trim())?.[1];
  if (!inside) return null;
  const stops: { p: number; t: number | null }[] = [];
  for (const part of inside.split(",")) {
    const words = part.trim().split(/\s+/);
    const values = words.filter((word) => !word.endsWith("%")).map(Number);
    const places = words.filter((word) => word.endsWith("%")).map((word) => Number.parseFloat(word) / 100);
    const [p] = values;
    if (values.length !== 1 || places.length > 2 || p === undefined || !Number.isFinite(p) || places.some((place) => !Number.isFinite(place))) return null;
    if (!places.length) stops.push({ p, t: null });
    for (const t of places) stops.push({ p, t });
  }
  const first = stops[0];
  const last = stops.at(-1);
  if (!first || !last || stops.length < 2) return null;
  first.t ??= 0;
  last.t ??= 1;
  let furthest = first.t;
  for (const stop of stops) if (stop.t !== null) furthest = stop.t = Math.max(furthest, stop.t);
  const points = stops.map(({ p, t }, i) => {
    if (t !== null) return { p, t };
    const before = stops.findLastIndex((stop, j) => j < i && stop.t !== null);
    const after = stops.findIndex((stop, j) => j > i && stop.t !== null);
    const [from, to] = [stops[before]?.t ?? 0, stops[after]?.t ?? 1];
    return { p, t: from + ((to - from) * (i - before)) / (after - before) };
  });
  return (t) => {
    const next = points.findIndex((point) => point.t > t);
    const b = points[next < 0 ? points.length - 1 : Math.max(1, next)];
    const a = points[next < 0 ? points.length - 2 : Math.max(0, next - 1)];
    if (!a || !b || next < 0) return last.p;
    return a.p + ((b.p - a.p) * (Math.max(t, a.t) - a.t)) / (b.t - a.t || 1);
  };
}

export function nearestName(bezier: Bezier): string {
  const times = Array.from({ length: 21 }, (_, i) => i / 20);
  let best = "custom";
  let bestError = 0.03;
  for (const [name, candidate] of Object.entries(NAMED_EASINGS)) {
    const error = rmse(times.map((t) => ({ t, p: bezierAt(bezier, t) })), (t) => bezierAt(candidate, t));
    if (error < bestError) { bestError = error; best = name; }
  }
  return best;
}
