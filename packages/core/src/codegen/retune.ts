import * as z from "zod";
import { fitBezier, springAt } from "../easing.ts";
import { bezierSchema, type ComponentSpec, specSchema, springSchema, type Target } from "../schema.ts";
import { type Tune, tuneMs } from "../tune.ts";
import { generateCode } from "./index.ts";
import type { GeneratedFile } from "./shared.ts";

export const tuneSchema: z.ZodType<Tune> = z.strictObject({
  mode: z.enum(["bezier", "spring"]),
  bezier: bezierSchema,
  durationMs: z.number().min(50).max(10_000),
  spring: springSchema,
});

/** The same component with another way of moving in. The way it leaves stays as it was. */
export function tuneSpec(spec: ComponentSpec, tune: Tune): ComponentSpec {
  const ms = tuneMs(tune);
  const samples = Array.from({ length: 41 }, (_, i) => ({ t: i / 40, p: springAt(tune.spring, ((i / 40) * ms) / 1000) }));
  const written = tune.mode === "spring" ? { spring: tune.spring, bezier: fitBezier(samples).bezier } : { spring: null, bezier: tune.bezier };
  return specSchema.parse({ ...spec, motion: { ...spec.motion, ...written, points: null, durationMs: Math.round(ms) } });
}

/** Some lines of the first text, and what stands in their place in the second. */
interface Change { at: number; before: string[]; after: string[] }

function changesBetween(a: string[], b: string[]): Change[] {
  let start = 0;
  while (start < a.length && start < b.length && a[start] === b[start]) start++;
  let end = 0;
  while (end < a.length - start && end < b.length - start && a[a.length - 1 - end] === b[b.length - 1 - end]) end++;
  const [x, y] = [a.slice(start, a.length - end), b.slice(start, b.length - end)];
  // Longest common run of lines, the usual way: what is not in it has changed.
  const common = Array.from({ length: x.length + 1 }, () => new Uint16Array(y.length + 1));
  const at = (i: number, j: number) => common[i]?.[j] ?? 0;
  for (let i = x.length - 1; i >= 0; i--) {
    for (let j = y.length - 1; j >= 0; j--) (common[i] as Uint16Array)[j] = x[i] === y[j] ? at(i + 1, j + 1) + 1 : Math.max(at(i + 1, j), at(i, j + 1));
  }
  const changes: Change[] = [];
  let open: Change | null = null;
  for (let i = 0, j = 0; i < x.length || j < y.length;) {
    if (i < x.length && j < y.length && x[i] === y[j]) { open = null; i++; j++; continue; }
    if (!open) changes.push((open = { at: start + i, before: [], after: [] }));
    if (j >= y.length || (i < x.length && at(i + 1, j) >= at(i, j + 1))) open.before.push(x[i++] ?? "");
    else open.after.push(y[j++] ?? "");
  }
  return changes;
}

export interface TunedFile extends GeneratedFile {
  /** Lines of `content` that were rewritten, counted from 0. */
  changed: number[];
  /** Places where the curve could not be found, because the file was changed by hand there. */
  missed: number;
}

/**
 * Rewrites the curve in a file that may have been changed by hand since it was generated. Only the lines that hold
 * the movement are touched. A line that is no longer there is counted, never guessed.
 */
function rewrite(file: GeneratedFile, next: string, current: string): TunedFile {
  const before = file.content.split("\n");
  const lines = current.split("\n");
  const changed: number[] = [];
  let missed = 0;
  let from = 0;
  for (const change of changesBetween(before, next.split("\n"))) {
    // Without a line to replace, the new ones go right after the line that came before them.
    const anchor = change.before.length ? change.before : before.slice(Math.max(0, change.at - 1), change.at);
    const found = lines.findIndex((_, i) => i >= from && anchor.every((line, k) => lines[i + k] === line));
    if (found < 0) { missed++; continue; }
    const start = change.before.length ? found : found + anchor.length;
    lines.splice(start, change.before.length, ...change.after);
    changed.push(...change.after.map((_, k) => start + k));
    from = start + change.after.length;
  }
  return { ...file, content: lines.join("\n"), changed, missed };
}

/** The code of one stack with another movement. `current` is what stands in the files now, by path. */
export function tuneCode(spec: ComponentSpec, tune: Tune | null, target: Target, current: Record<string, string> = {}): TunedFile[] {
  const before = generateCode(spec, target).files;
  const after = tune ? generateCode(tuneSpec(spec, tune), target).files : before;
  return before.map((file, i) => rewrite(file, after[i]?.content ?? file.content, current[file.path] ?? file.content));
}
