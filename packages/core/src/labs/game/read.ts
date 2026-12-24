import { Notebook } from "../../evidence.ts";
import type { Reading } from "../lab.ts";
import { type Measured, measureFeel, type Point } from "./measure.ts";
import { feelOf, type GameSpec, gameSpecSchema } from "./spec.ts";

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);
const number = (value: unknown): number | null => { const read = typeof value === "string" && value.trim() ? Number(value) : value; return typeof read === "number" && Number.isFinite(read) && Math.abs(read) < 1e12 ? read : null; };
const MOST = 200_000;

/**
 * A path written down by a game: a list of { t, x, y, h }, or lines "t,x,y,h". Times are in seconds or milliseconds,
 * and y can go up or down: both are worked out.
 */
export function readTrace(source: string, json: unknown): Point[] | null {
  const points: Point[] = [];
  const add = (t: unknown, x: unknown, y: unknown, h: unknown) => {
    const [time, across, up, size] = [number(t), number(x), number(y), number(h)];
    if (time !== null && up !== null) points.push({ t: time, x: across ?? 0, y: up, h: size !== null && size > 0 ? size : null });
  };
  const list = Array.isArray(json) ? json : isRecord(json) ? [json.trace, json.points, json.frames, json.path].find(Array.isArray) as unknown[] | undefined : undefined;
  if (list) {
    for (const one of list.slice(0, MOST)) if (Array.isArray(one)) add(one[0], one[1], one[2], one[3]); else if (isRecord(one)) add(one.t ?? one.time ?? one.ms, one.x, one.y, one.h ?? one.height);
  } else if (json === undefined) {
    const [head = "", ...rows] = source.trim().split(/\r?\n/);
    const names = head.toLowerCase().split(/[,;\t]/).map((name) => name.trim().replace(/^"|"$/g, ""));
    const place = (...some: string[]) => names.findIndex((name) => some.includes(name));
    const [t, x, y, h] = [place("t", "time", "ms", "seconds"), place("x"), place("y"), place("h", "height")];
    if (t < 0 || y < 0) return null;
    for (const row of rows.slice(0, MOST)) { const cells = row.split(/[,;\t]/); add(cells[t], cells[x], cells[y], cells[h]); }
  }
  if (points.length < 12) return null;
  points.sort((a, b) => a.t - b.t);
  const steps = points.slice(1).map((point, i) => point.t - (points[i]?.t ?? 0)).sort((a, b) => a - b);
  // Nobody films one picture a second: steps that large are milliseconds.
  const scale = (steps[steps.length >> 1] ?? 0) > 0.9 ? 1000 : 1;
  const start = points[0]?.t ?? 0;
  const unique = points.filter(({ t }, i) => i === 0 || t > (points[i - 1]?.t ?? 0));
  return unique.map((point) => ({ ...point, t: (point.t - start) / scale }));
}

const ms = (value: number) => `${Math.round(value)} ms`;
const heights = (value: number) => `${value.toFixed(2)} heights`;

export function readGame(points: readonly Point[], { label, from, warnings = [] }: { label: string; /** Where the points come from, for the evidence. */ from: string; warnings?: string[] }): Reading<GameSpec> | null {
  const measured: Measured | null = measureFeel(points);
  if (!measured) return null;
  const { arcs, height, riseMs, fallMs, shortest, maxFall, run, squash, sized } = measured;
  const notes = new Notebook();
  const at = (i: number) => (points[i]?.t ?? 0).toFixed(2);
  const seen = arcs.slice(0, 40).map((arc) => notes.saw(`A jump of ${heights(arc.height / measured.unit)}, ${ms(arc.riseMs)} up and ${ms(arc.fallMs)} down, ${(arc.error * 100).toFixed(1)}% away from a clean curve`, `${from}, ${at(arc.from)} to ${at(arc.to)} s`));
  notes.claim(`A full jump is ${heights(height)} high, takes ${ms(riseMs)} up and ${ms(fallMs)} down.`, seen, { basis: "worked out", check: "Jump" });
  if (Math.abs(riseMs - fallMs) > 0.08 * riseMs) notes.claim(`${fallMs < riseMs ? "It falls faster than it rises" : "It rises faster than it falls"}: gravity is ${((riseMs / fallMs) ** 2).toFixed(2)} times as strong on the way down.`, seen, { basis: "worked out", check: "Jump" });
  if (!sized) notes.assume("The character is as high as two fifths of a full jump. Its real size was not given.");
  if (shortest !== null) notes.claim(`A short press gives a lower jump: ${Math.round(shortest * 100)}% was the lowest.`, seen, { basis: "worked out", check: "Short press" });
  else { notes.assume("Letting go early gives a lower jump, down to 35%.", "Short press"); notes.ask("Does a short press give a lower jump?", "Record a tap on jump as well as a long press."); }
  if (maxFall !== null) notes.claim(`A fall stops getting faster at ${maxFall.toFixed(1)} heights a second.`, seen, { basis: "worked out", check: "Long fall" });
  else notes.ask("How fast can it fall?", "Record a fall from high up.");
  if (run) {
    const ground = notes.saw(`Steady movement on the ground at ${run.speed.toFixed(2)} heights a second`, from);
    notes.claim(`It runs ${run.speed.toFixed(2)} heights a second.`, ground, { basis: "worked out", check: "Run" });
    if (run.startMs !== null) notes.claim(`It takes ${ms(run.startMs)} to reach full speed.`, ground, { basis: "worked out", check: "Run" });
    if (run.stopMs !== null) notes.claim(`It takes ${ms(run.stopMs)} to stop.`, ground, { basis: "worked out", check: "Run" });
  } else { notes.assume("It runs 7 heights a second, reached in 90 ms.", "Run"); notes.ask("How fast does it run?", "Record a run from standing still to full speed and back, in a place where the view does not move."); }
  if (squash) notes.claim(`The drawing stretches by ${Math.round(squash.leave * 100)}% when it leaves the ground and flattens by ${Math.round(squash.land * 100)}% when it lands.`, seen, { basis: "worked out", check: "Squash" });
  // Pressing a button cannot be seen in a picture.
  notes.assume("A press still counts 90 ms after an edge.", "Late press");
  notes.assume("A press counts up to 110 ms before the ground.", "Early press");
  notes.assume("In the air, the character steers with three quarters of its strength.");
  notes.assume("The street, the lamps, the drawing and the sounds are ours. Nothing of them comes from what was shown.", "Can be finished");
  notes.ask("How long before and after an edge does a press count?", "The buttons cannot be seen. Try it by hand in the original, then change feel.ts.");

  const seconds = (points.at(-1)?.t ?? 0) - (points[0]?.t ?? 0);
  const clamp = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value));
  const spec: GameSpec = {
    title: "Lamplighter",
    jump: { height: clamp(height, 0.2, 20), riseMs: clamp(riseMs, 40, 3000), fallMs: clamp(fallMs, 40, 3000), shortest: shortest === null ? null : clamp(shortest, 0.05, 1), maxFall: maxFall === null ? null : clamp(maxFall, 1, 200), seen: arcs.length },
    run: run && { speed: clamp(run.speed, 0.2, 60), startMs: run.startMs === null ? null : clamp(run.startMs, 0, 3000), stopMs: run.stopMs === null ? null : clamp(run.stopMs, 0, 3000) },
    squash, sized, counts: { points: points.length, seconds, perSecond: clamp((points.length - 1) / Math.max(0.001, seconds), 1, 1000) },
  };
  return { spec: gameSpecSchema.parse(spec), findings: notes.close(), label, warnings: [...warnings, ...(arcs.length === 1 ? ["Only one jump was seen. Three or more give better numbers."] : [])] };
}

/** One sentence about what the numbers mean for a hand. */
export function describeFeel(spec: GameSpec): string {
  const { riseMs, fallMs, jumpHeight, startMs } = feelOf(spec);
  const air = riseMs + fallMs;
  const words = [air < 480 ? "quick" : air > 850 ? "floating" : "balanced", fallMs < riseMs * 0.85 ? "heavy on the way down" : "even on both sides", jumpHeight > 3.4 ? "high" : jumpHeight < 1.6 ? "low" : "", startMs < 60 ? "sharp to steer" : startMs > 200 ? "slow to get going" : ""].filter(Boolean);
  return `${words.join(", ").replace(/^./, (first) => first.toUpperCase())}.`;
}
