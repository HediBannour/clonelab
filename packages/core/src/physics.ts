import { bezierAt, fitBezier, fitSpring, parseLinear, parseCssEasing, type Sample, springAt } from "./easing.ts";
import type { Bezier, Curve, Phase, Spring, Symmetry } from "./schema.ts";

/** Every curve is kept as this many equal steps in time. Enough for a bounce, light enough for a file. */
export const STEPS = 40;
/** Going past the destination by less than this is noise. */
const OVER = 0.015;
/** Going backwards first by less than this is noise as well. */
const BACK = 0.02;

const round = (value: number, digits = 4) => Number(value.toFixed(digits)) + 0;
const clamp = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value));

/** Value of a list of equal steps at time t, 0 to 1. */
export function pointsAt(points: readonly number[], t: number): number {
  const last = points.length - 1;
  const place = clamp(t, 0, 1) * last;
  const i = Math.min(last - 1, Math.floor(place));
  const a = points[i] ?? 0;
  return a + ((points[i + 1] ?? a) - a) * (place - i);
}

/** Puts samples taken at any moment on equal steps. Samples must be sorted by time. */
export function resample(samples: readonly Sample[], steps = STEPS): number[] {
  let i = 0;
  return Array.from({ length: steps + 1 }, (_, step) => {
    const t = step / steps;
    while (i < samples.length - 2 && (samples[i + 1]?.t ?? 1) < t) i++;
    const a = samples[i];
    const b = samples[i + 1] ?? a;
    if (!a || !b) return t;
    if (t <= a.t) return a.p;
    if (t >= b.t || b.t === a.t) return b.p;
    return a.p + ((b.p - a.p) * (t - a.t)) / (b.t - a.t);
  }).map((p) => round(clamp(p, -5, 6)));
}

/** The moment, 0 to 1, when the curve first passes `level` after `from`. Falls between two steps, like the real one. */
function crossing(points: readonly number[], level: number, from: number, rising: boolean): number | null {
  const last = points.length - 1;
  for (let i = Math.max(1, Math.ceil(from * last)); i <= last; i++) {
    const a = points[i - 1] ?? 0;
    const b = points[i] ?? 0;
    if (rising ? b >= level && a < level : b <= level && a > level) return (i - 1 + (level - a) / (b - a || 1)) / last;
  }
  return null;
}

/**
 * Names what one movement does, in order. `anticipation` goes backwards first, `enter` travels to the
 * destination, `overshoot` passes it, `settle` is the slow or bouncing end. A movement that leaves is an `exit`.
 */
export function readPhases(points: readonly number[], durationMs: number, role: Curve["role"] = "enter", startMs = 0): Phase[] {
  const phases: Phase[] = [];
  const at = (t: number) => Math.round(startMs + t * durationMs);
  const add = (name: Phase["name"], from: number, to: number) => {
    if (at(to) > at(from)) phases.push({ name, startMs: at(from), endMs: at(to) });
  };
  let begin = 0;
  const early = points.slice(0, Math.max(2, Math.ceil(points.length * 0.6)));
  const lowest = Math.min(...early);
  if (lowest < -BACK) {
    begin = crossing(points, 0, early.indexOf(lowest) / (points.length - 1), true) ?? 0;
    add("anticipation", 0, begin);
  }
  if (role === "exit") {
    add("exit", begin, 1);
    return phases;
  }
  const over = Math.max(...points) - 1 > OVER;
  const reached = crossing(points, over ? 1 : 0.98, begin, true) ?? 1;
  add("enter", begin, reached);
  let cursor = reached;
  if (over) {
    cursor = crossing(points, 1.002, reached + 0.5 / (points.length - 1), false) ?? 1;
    add("overshoot", reached, cursor);
  }
  // A tail shorter than this cannot be seen.
  if (1 - cursor > 0.06) add("settle", cursor, 1);
  else {
    const last = phases.at(-1);
    if (last) last.endMs = at(1);
  }
  return phases;
}

/** Speed at each step, as a multiple of the average speed. */
export function speedOf(points: readonly number[]): number[] {
  const last = points.length - 1;
  return points.map((_, i) => {
    const [a, b] = [Math.max(0, i - 1), Math.min(last, i + 1)];
    return round((((points[b] ?? 0) - (points[a] ?? 0)) * last) / (b - a || 1), 3);
  });
}

const errorOf = (points: readonly number[], at: (t: number) => number) =>
  Math.sqrt(points.reduce((sum, p, i) => sum + (at(i / (points.length - 1)) - p) ** 2, 0) / points.length);

interface CurveInput { of: string; source: Curve["source"]; role?: Curve["role"]; samples: readonly Sample[]; durationMs: number; startMs?: number; /** The curve cannot be trusted, whatever its shape says. */ doubtful?: boolean; from?: Curve["from"] }

/**
 * Everything one movement can say: its shape, its phases, and the two ways of writing it, side by side.
 * Both are always fitted. The error says how far each is from the shape, so nobody has to guess which to use.
 */
export function readCurve({ of, source, role = "enter", samples, durationMs, startMs = 0, doubtful = false, from = null }: CurveInput): Curve {
  const points = resample(samples);
  const even = points.map((p, i): Sample => ({ t: i / STEPS, p }));
  const grade = (error: number): Curve["bezier"]["confidence"] =>
    doubtful ? "low" : samples.length >= 12 && error < 0.02 ? "high" : samples.length >= 7 && error < 0.05 ? "medium" : "low";
  const { bezier } = fitBezier(even);
  const bezierError = errorOf(points, (t) => bezierAt(bezier, t));
  const { spring } = fitSpring(even, Math.max(1, durationMs));
  const springError = errorOf(points, (t) => springAt(spring, (t * durationMs) / 1000));
  const speeds = speedOf(points);
  const peak = speeds.reduce((best, speed, i) => (Math.abs(speed) > Math.abs(speeds[best] ?? 0) ? i : best), 0);
  const overshoot = Math.max(0, Math.max(...points) - 1);
  // A spring is the natural way to write a bounce. Without one, a cubic-bezier is simpler and just as close.
  const best: Curve["best"] = overshoot > OVER && springError < 0.05 ? "spring" : bezierError < 0.05 ? "bezier" : springError < 0.05 ? "spring" : "points";
  return {
    of,
    source,
    role,
    startMs: Math.round(startMs),
    durationMs: Math.round(durationMs),
    points,
    overshoot: round(clamp(overshoot, 0, 5), 3),
    peakSpeed: round(clamp(Math.abs(speeds[peak] ?? 0), 0, 100), 2),
    peakAtMs: Math.round((peak / STEPS) * durationMs),
    phases: readPhases(points, durationMs, role, startMs),
    bezier: { value: bezier, error: round(bezierError), confidence: grade(bezierError) },
    spring: { value: spring, error: round(springError), confidence: grade(springError) },
    best,
    trusted: !doubtful && samples.length >= 7,
    from,
  };
}

const steps = (at: (t: number) => number): Sample[] => Array.from({ length: STEPS + 1 }, (_, i) => ({ t: i / STEPS, p: at(i / STEPS) }));

/** The function behind a CSS easing: a name, cubic-bezier(), linear() or steps(). Null when it is not one of them. */
export function easingFunction(css: string): ((t: number) => number) | null {
  const bezier = parseCssEasing(css);
  if (bezier) return (t) => bezierAt(bezier, t);
  const linear = parseLinear(css);
  if (linear) return linear;
  const jump = /^steps\((\d{1,3})(?:,\s*([a-z-]+))?\)$/.exec(css.trim());
  if (!jump) return null;
  const count = Math.max(1, Number(jump[1]));
  const early = /start|both/.test(jump[2] ?? "");
  return (t) => (t >= 1 ? 1 : clamp((Math.floor(t * count) + (early ? 1 : 0)) / count, 0, 1));
}

/** A CSS transition says its curve in words. It is drawn and fitted like a measured one, so both can be compared. */
export function curveFromCss(of: string, easing: string, durationMs: number, role: Curve["role"] = "enter"): Curve | null {
  const at = easingFunction(easing);
  if (!at || durationMs <= 0) return null;
  const curve = readCurve({ of, source: "transition", role, samples: steps(at), durationMs });
  // Written as a cubic-bezier, it is not an estimate.
  const exact = parseCssEasing(easing);
  return exact ? { ...curve, best: "bezier", bezier: { value: exact.map((value, i) => clamp(value, i % 2 ? -3 : 0, i % 2 ? 4 : 1)) as Bezier, error: 0, confidence: "high" } } : curve;
}

/** The curve a component will follow, from the numbers it is generated with. */
export function curveFromMotion(motion: { durationMs: number; bezier: Bezier; spring: Spring | null; points: readonly number[] | null }, settleMs: number): Curve {
  const { spring, bezier, points, durationMs } = motion;
  const ms = spring ? settleMs : durationMs;
  const at = spring ? (t: number) => springAt(spring, (t * ms) / 1000) : points ? (t: number) => pointsAt(points, t) : (t: number) => bezierAt(bezier, t);
  return readCurve({ of: "c1", source: "written", samples: steps(at), durationMs: Math.max(1, ms) });
}

const same = (a: readonly number[], b: (t: number) => number) => errorOf(a, b) < 0.06;

/** Compares how something comes and how it goes. */
export function readSymmetry(enter: Pick<Curve, "durationMs" | "points">, exit: Pick<Curve, "durationMs" | "points">): Symmetry {
  const ratio = exit.durationMs / Math.max(1, enter.durationMs);
  return {
    enterMs: enter.durationMs,
    exitMs: exit.durationMs,
    timing: ratio < 0.88 ? "exit is faster" : ratio > 1.14 ? "exit is slower" : "same",
    curve: same(exit.points, (t) => pointsAt(enter.points, t)) ? "same" : same(exit.points, (t) => 1 - pointsAt(enter.points, 1 - t)) ? "reversed" : "different",
  };
}

/**
 * Progress along the straight line between the first and the last state. A state is any list of numbers:
 * position, scale, opacity. Null when both ends are the same, because then there is no direction to follow.
 */
export function progressOf(states: readonly (readonly number[])[], weights: readonly number[]): number[] | null {
  const first = states[0];
  const last = states.at(-1);
  if (!first || !last) return null;
  const way = weights.map((weight, i) => ((last[i] ?? 0) - (first[i] ?? 0)) * weight);
  const length = way.reduce((sum, d) => sum + d * d, 0);
  if (length < 1e-6) return null;
  return states.map((state) => way.reduce((sum, d, i) => sum + ((state[i] ?? 0) - (first[i] ?? 0)) * (weights[i] ?? 0) * d, 0) / length);
}

/** Delays that grow by the same step are a stagger. */
export function staggerOf(delays: readonly number[]): number | null {
  const sorted = [...new Set(delays.map((delay) => Math.round(delay)))].sort((a, b) => a - b);
  if (sorted.length < 3) return null;
  const gaps = sorted.slice(1).map((delay, i) => delay - (sorted[i] ?? 0));
  const mean = gaps.reduce((a, b) => a + b, 0) / gaps.length;
  return mean >= 8 && mean <= 1000 && gaps.every((gap) => Math.abs(gap - mean) <= Math.max(2, mean * 0.1)) ? Math.round(mean) : null;
}
