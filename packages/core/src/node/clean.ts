import type { Transition } from "../schema.ts";
import { cssValue, propertyName } from "../vocabulary.ts";

export const clamp = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value));

/** The parts of a transition that both ways of reading a page have in common, within what the schema accepts. */
export function cleanTiming(t: { properties: string[]; durationMs: number; delayMs: number; easing: string }): Omit<Transition, "trigger" | "count"> {
  return {
    properties: [...new Set(t.properties.map(propertyName))].slice(0, 20),
    durationMs: clamp(t.durationMs, 0, 600_000),
    delayMs: clamp(t.delayMs, -600_000, 600_000),
    easing: cssValue(t.easing, 2000) ?? (t.easing.startsWith("linear") ? "linear" : "ease"),
  };
}

export const totalOf = (transitions: Transition[]) =>
  Math.min(600_000, Math.max(0, ...transitions.filter((t) => t.trigger !== "loops").map((t) => t.durationMs + Math.max(0, t.delayMs))));
