import { blend, contrastLevel, contrastRatio, parseColor, type Rgb, toHex } from "../color.ts";
import { curveFromCss, progressOf, readCurve, readSymmetry, staggerOf } from "../physics.ts";
import type { Accessibility, Curve, MotionAnalysis, ScrollEffect, Transition } from "../schema.ts";
import { emptyMotion, SCROLL_STEPS } from "../schema.ts";
import { controlName } from "../vocabulary.ts";
import { clamp, cleanTiming, totalOf } from "./clean.ts";
import type { RawAccess, RawMotion, RawScroll } from "./page-probe.ts";
import type { RawPage } from "./page-script.ts";

/** Gives "button 1", "button 2" to what a page only calls by its tag. The same thing keeps its number. */
export function namer(): (tagOrRole: string) => string {
  const seen = new Map<string, number>();
  return (tagOrRole) => {
    const word = controlName(tagOrRole);
    const kind = /^[a-z0-9]+$/.test(word) ? word : "control";
    const count = Math.min(999, (seen.get(kind) ?? 0) + 1);
    seen.set(kind, count);
    return `${kind} ${count}`;
  };
}

/** One change is often several transitions, one for each property. Those with the same timing are one row. */
export function groupRows(rows: RawMotion): { properties: string[]; durationMs: number; delayMs: number; easing: string }[] {
  const groups = new Map<string, { properties: string[]; durationMs: number; delayMs: number; easing: string }>();
  for (const { property, durationMs, delayMs, easing } of rows) {
    if (durationMs <= 0) continue;
    const key = `${durationMs}|${delayMs}|${easing}`;
    const group = groups.get(key) ?? { properties: [], durationMs, delayMs, easing };
    if (!group.properties.includes(property)) group.properties.push(property);
    groups.set(key, group);
  }
  return [...groups.values()].sort((a, b) => b.durationMs + b.delayMs - (a.durationMs + a.delayMs));
}

/** What was seen starting while the page was used: on the way in, and on the way back. */
export interface Seen { kind: "hover" | "open"; enter: RawMotion; exit: RawMotion }

const ORDER: Record<Transition["trigger"], number> = { open: 0, close: 1, "hover or focus": 2, "state change": 3, "on load": 4, loops: 5 };
const round = (value: number) => Math.round(value * 100) / 100;
/** Position counts in pixels. A scale of 1 or a full fade is worth a long way. */
const WEIGHTS = [1, 1, 200, 200, 2, 6];

/** Everything a page says about its motion: what its styles declare, what was seen to start, and the shape of each. */
export function motionOfPage(raw: Pick<RawPage, "transitions" | "animations">, seen: Seen[] = []): MotionAnalysis {
  const groups = new Map<string, Transition>();
  const keyOf = (transition: Omit<Transition, "count">) => JSON.stringify([transition.trigger, transition.properties, transition.durationMs, transition.delayMs, transition.easing]);
  const add = (transition: Omit<Transition, "count">) => {
    const key = keyOf(transition);
    const known = groups.get(key);
    if (known) known.count = Math.min(10_000, known.count + 1);
    else groups.set(key, { ...transition, count: 1 });
    return key;
  };
  for (const t of raw.transitions) add({ trigger: t.interactive ? "hover or focus" : "state change", ...cleanTiming(t) });
  for (const a of raw.animations) add({ trigger: a.loops ? "loops" : "on load", ...cleanTiming(a) });

  // The way back is only worth a row of its own when it differs from the way in.
  const pairs = seen.flatMap(({ kind, enter, exit }) => {
    const [there] = groupRows(enter);
    const [back] = groupRows(exit);
    if (!there) return [];
    const cleanThere = cleanTiming(there);
    const cleanBack = back ? cleanTiming(back) : null;
    const same = cleanBack !== null && cleanBack.durationMs === cleanThere.durationMs && cleanBack.easing === cleanThere.easing;
    const thereKey = add({ trigger: kind === "open" ? "open" : "hover or focus", ...cleanThere });
    const backKey = cleanBack && (kind === "open" || !same) ? add({ trigger: kind === "open" ? "close" : "hover or focus", ...cleanBack }) : null;
    return [{ kind, there: thereKey, back: backKey, same }];
  });

  const kept = [...groups].sort(([, a], [, b]) => Number(a.trigger !== "open" && a.trigger !== "close") - Number(b.trigger !== "open" && b.trigger !== "close") || b.count - a.count).slice(0, 40);
  const transitions = kept.map(([, transition]) => transition);
  const indexOf = (key: string | null | undefined) => kept.findIndex(([own]) => own === key);
  const exits = new Set(pairs.map(({ back }) => back).filter((key) => key !== null));

  const draw = (index: number, role: Curve["role"]): Curve | null => {
    const transition = transitions[index];
    return transition ? curveFromCss(`m${index + 1}`, transition.easing, transition.durationMs, role) : null;
  };
  const order = kept.map(([key, transition], index) => ({ key, transition, index }))
    .filter(({ transition }) => transition.trigger !== "loops" && transition.trigger !== "on load" && transition.durationMs <= 20_000)
    .sort((a, b) => ORDER[a.transition.trigger] - ORDER[b.transition.trigger] || b.transition.count - a.transition.count);
  const curves: Curve[] = [];
  const drawn = new Set<string>();
  for (const { key, transition, index } of order) {
    const role = exits.has(key) ? "exit" : "enter";
    const shape = `${role}|${transition.easing}|${transition.durationMs}`;
    if (drawn.has(shape) || curves.length === 6) continue;
    const curve = draw(index, role);
    if (!curve) continue;
    drawn.add(shape);
    curves.push(curve);
  }

  // Keyframes can stop, turn or bounce on the way, so their shape is read from the element itself.
  raw.animations.forEach((animation, i) => {
    const progress = animation.poses.length > 6 ? progressOf(animation.poses, WEIGHTS) : null;
    if (!progress || curves.length === 12 || animation.loops) return;
    const [first = [], last = []] = [animation.poses[0], animation.poses.at(-1)];
    const at = (k: number, rest: number) => Math.round(((first[k] ?? rest) - (last[k] ?? rest)) * 10) / 10 + 0;
    curves.push(readCurve({
      of: `k${i + 1}`,
      source: "keyframes",
      samples: progress.map((p, step) => ({ t: step / (progress.length - 1), p })),
      durationMs: clamp(animation.durationMs, 1, 600_000),
      from: { x: clamp(at(0, 0), -20_000, 20_000), y: clamp(at(1, 0), -20_000, 20_000), scale: clamp(round((first[2] ?? 1) / (last[2] || 1)), 0, 50), opacity: clamp(round(first[3] ?? 1), 0, 1) },
    }));
  });

  const pair = pairs.find(({ kind, back }) => kind === "open" && back !== null) ?? pairs.find(({ back, same }) => back !== null || same);
  const there = pair && draw(indexOf(pair.there), "enter");
  const back = pair && (pair.same ? there : draw(indexOf(pair.back), "exit"));
  const loads = raw.animations.filter(({ loops }) => !loops).map(({ delayMs }) => delayMs);
  const changes = raw.transitions.filter(({ interactive }) => !interactive).map(({ delayMs }) => delayMs);
  return {
    ...emptyMotion(),
    transitions,
    curves,
    symmetry: there && back ? readSymmetry(there, back) : null,
    staggerMs: staggerOf(loads) ?? staggerOf(changes),
    totalMs: totalOf(transitions),
  };
}

/** The same without a browser: only what the stylesheets declare. */
export function motionOfStyles(transitions: Transition[]): MotionAnalysis {
  const order = transitions.map((transition, index) => ({ transition, index })).filter(({ transition }) => transition.trigger !== "loops" && transition.durationMs <= 20_000);
  const curves = order.sort((a, b) => ORDER[a.transition.trigger] - ORDER[b.transition.trigger]).flatMap(({ transition, index }) => curveFromCss(`m${index + 1}`, transition.easing, transition.durationMs) ?? []).slice(0, 6);
  return { ...emptyMotion(), transitions, curves, totalMs: totalOf(transitions) };
}

const KINDS = ["position", "position", "scale", "opacity", "rotation"] as const;
/** Smaller changes than these are rounding. */
const LEAST = [1, 1, 0.01, 0.03, 0.5];

/** Compares five moments of the same page, at 0, 25, 50, 75 and 100 % of the scroll. */
export function scrollEffects(samples: RawScroll[]): ScrollEffect[] {
  const first = samples[0];
  if (!first || samples.length < SCROLL_STEPS.length) return [];
  const name = namer();
  const found: (ScrollEffect | null)[] = [];
  const percent = (i: number) => SCROLL_STEPS[clamp(i, 0, SCROLL_STEPS.length - 1)] ?? 0;
  const moves = samples.slice(1).map((sample, i) => sample.scrollY - (samples[i]?.scrollY ?? 0));

  first.items.forEach((item, index) => {
    const target = name(item.tag);
    const series = samples.map((sample) => sample.items[index]).filter((one) => one !== undefined);
    const effect = series.length < samples.length ? null : ((): ScrollEffect | null => {
      const intervals = moves.map((_, i) => i).filter((i) => (moves[i] ?? 0) > 10);
      if (intervals.length < 2) return null;
      const still = intervals.filter((i) => Math.abs((series[i + 1]?.top ?? 0) - (series[i]?.top ?? 0)) < 2);
      const base = { target, native: item.native, speed: null, changes: [] };
      if (item.position === "sticky") return still.length ? { ...base, effect: "sticky", from: percent(Math.min(...still)), to: percent(Math.max(...still) + 1) } : null;
      if (item.position === "fixed") return still.length === intervals.length && item.pose[3] > 0.05 ? { ...base, effect: "fixed", from: 0, to: 100 } : null;

      const changesIn = (i: number) => KINDS.flatMap((kind, k) => (Math.abs((series[i + 1]?.pose[k] ?? 0) - (series[i]?.pose[k] ?? 0)) > (LEAST[k] ?? 0) ? [{ kind, k }] : []));
      const active = intervals.filter((i) => changesIn(i).length);
      const changes = [...new Set(active.flatMap((i) => changesIn(i).map(({ kind }) => kind)))];
      const [start, end] = [series[0]?.pose, series.at(-1)?.pose];
      if (active.length && start && end) {
        const range = { from: percent(Math.min(...active)), to: percent(Math.max(...active) + 1) };
        const hidden = start[3] < 0.6 || Math.abs(start[1]) > 4 || Math.abs(start[0]) > 4 || Math.abs(start[2] - 1) > 0.02;
        const rests = end[3] > 0.95 && Math.abs(end[1]) < 1 && Math.abs(end[0]) < 1 && Math.abs(end[2] - 1) < 0.01;
        if (active.length === 1 && hidden && rests && !item.native) return { ...base, effect: "reveal", ...range, changes };
        if (active.length >= 2 || item.native) {
          const speeds = active.map((i) => ((series[i + 1]?.pose[1] ?? 0) - (series[i]?.pose[1] ?? 0)) / (moves[i] ?? 1));
          const mean = speeds.reduce((a, b) => a + b, 0) / speeds.length;
          const steady = changes.length === 1 && changes[0] === "position" && speeds.every((speed) => Math.abs(speed - mean) < Math.max(0.02, Math.abs(mean) * 0.15)) && Math.abs(mean) > 0.01;
          return steady ? { ...base, effect: "parallax", ...range, speed: round(clamp(1 - mean, -20, 20)), changes } : { ...base, effect: "scroll-linked", ...range, changes };
        }
        return null;
      }
      // Moved by something else than a transform: it does not go up the screen as fast as the page does.
      const drift = intervals.map((i) => 1 + ((series[i + 1]?.top ?? 0) - (series[i]?.top ?? 0)) / (moves[i] ?? 1));
      const mean = drift.reduce((a, b) => a + b, 0) / drift.length;
      const steady = intervals.length >= 3 && Math.abs(mean) > 0.03 && drift.every((value) => Math.abs(value - mean) < Math.max(0.02, Math.abs(mean) * 0.15));
      return steady ? { ...base, effect: "parallax", from: 0, to: 100, speed: round(clamp(1 - mean, -20, 20)), changes: ["position"] } : null;
    })();
    // What only follows its parent is not an effect of its own.
    const parent = item.parent >= 0 ? found[item.parent] : null;
    found.push(effect && parent && (parent.effect === effect.effect || parent.effect === "sticky" || parent.effect === "fixed") && parent.speed === effect.speed ? null : effect);
  });
  // Ten cards that appear in the same way are one thing to know, not ten.
  const kept = new Map<string, ScrollEffect>();
  for (const effect of found) {
    if (!effect) continue;
    const key = [effect.target.split(" ")[0], effect.effect, effect.speed, effect.changes.join(), effect.effect === "reveal" ? "" : `${effect.from}-${effect.to}`].join("|");
    const known = kept.get(key);
    if (known) Object.assign(known, { from: Math.min(known.from, effect.from), to: Math.max(known.to, effect.to) });
    else kept.set(key, { ...effect });
  }
  return [...kept.values()].slice(0, 40);
}

export const whole = (value: number, most = 100_000) => clamp(Math.round(value), 0, most);

/** Real contrast: every translucent layer under the text is mixed in before comparing. */
export function contrastOf(raw: RawAccess["text"]): Accessibility["contrast"] {
  const pairs = new Map<string, Accessibility["contrast"]["pairs"][number]>();
  const total = { checked: 0, unknown: 0, passAA: 0, passAAA: 0 };
  for (const { color, grounds, opacity, large, covered, count: times } of raw) {
    const count = whole(times);
    const ink = parseColor(color);
    const layers = grounds.map(parseColor);
    if (covered || !ink || layers.some((layer) => layer === null)) {
      total.unknown += count;
      continue;
    }
    // A page with no background is white: that is what the browser paints.
    const ground = layers.reduceRight<Rgb>((under, layer) => (layer ? blend(layer, under) : under), { r: 255, g: 255, b: 255 });
    const text = blend({ ...ink, a: ink.a * clamp(opacity, 0, 1) }, ground);
    const ratio = clamp(contrastRatio(text, ground), 1, 21);
    const passes = ratio >= (large ? 3 : 4.5);
    total.checked += count;
    if (passes) total.passAA += count;
    if (ratio >= (large ? 4.5 : 7)) total.passAAA += count;
    const pair = { foreground: toHex(text), background: toHex(ground), ratio, level: contrastLevel(ratio), large, passes, count };
    const key = `${pair.foreground}${pair.background}${large}`;
    const known = pairs.get(key);
    if (known) known.count += count;
    else pairs.set(key, pair);
  }
  return { ...total, pairs: [...pairs.values()].sort((a, b) => Number(a.passes) - Number(b.passes) || a.ratio - b.ratio).slice(0, 24) };
}

/** WCAG 2.2: 24 px is the least for level AA, 44 px for level AAA. Links inside a sentence are left out, as the rule says. */
export function targetsOf(raw: RawAccess["targets"], viewport: "desktop" | "mobile"): Accessibility["targets"] {
  const name = namer();
  const all = raw.map(({ tag, width, height, inText }) => ({ target: name(tag), width: Math.round(clamp(width, 0, 20_000)), height: Math.round(clamp(height, 0, 20_000)), inText }));
  const own = all.filter(({ inText }) => !inText);
  const least = ({ width, height }: { width: number; height: number }) => Math.min(width, height);
  return {
    viewport,
    checked: whole(own.length),
    comfortable: own.filter((one) => least(one) >= 44).length,
    acceptable: own.filter((one) => least(one) >= 24 && least(one) < 44).length,
    tooSmall: own.filter((one) => least(one) < 24).length,
    inText: all.length - own.length,
    smallest: own.filter((one) => least(one) < 44).sort((a, b) => least(a) - least(b)).slice(0, 8).map(({ target, width, height }) => ({ target, width, height })),
  };
}

export const motionPreference = (declared: boolean, before: number, after: number): Accessibility["reducedMotion"] => {
  const [movingBefore, movingAfter] = [whole(before), whole(after)];
  return { declared, movingBefore, movingAfter, result: movingBefore === 0 ? "nothing moves" : movingAfter === 0 ? "respected" : movingAfter < movingBefore ? "partly" : "ignored" };
};
