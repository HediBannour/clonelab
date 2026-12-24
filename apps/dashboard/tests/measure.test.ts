import { bezierAt, springAt } from "@clonelab/core/light";
import { describe, expect, it } from "vitest";
import { type Run, watch } from "../src/measure.ts";

const FRAME = 1000 / 60;

/** A window that only knows the time and the opacity of one element. */
function play(opacityAt: (ms: number) => number, lengthMs: number, frame = FRAME): Run[] {
  let now = 0;
  let next: ((time: number) => void) | null = null;
  const element = {} as Element;
  const view = {
    document: { querySelector: () => element },
    requestAnimationFrame: (step: (time: number) => void) => { next = step; return 1; },
    cancelAnimationFrame: () => { next = null; },
    getComputedStyle: () => ({ opacity: String(opacityAt(now)) }),
  };
  Object.assign(element, { ownerDocument: { defaultView: view } });
  const runs: Run[] = [];
  const stop = watch(view as unknown as Window, { selector: ".it", property: "opacity", label: "Opacity" }, (run) => runs.push(run));
  for (; now < lengthMs; now += frame) (next as ((time: number) => void) | null)?.(now);
  stop();
  expect(next).toBeNull();
  return runs;
}

describe("live measurement", () => {
  it("reads back a spring that starts between two frames", () => {
    const spring = { stiffness: 300, damping: 20, mass: 1 };
    const [run, ...rest] = play((ms) => 0.2 + 0.5 * springAt(spring, Math.max(0, ms - 109) / 1000), 2000);
    expect(rest).toEqual([]);
    expect(Math.abs((run?.easing.spring?.stiffness ?? 0) / 300 - 1)).toBeLessThan(0.05);
  });

  it("reads back a cubic-bezier, forwards and backwards", () => {
    const at = (ms: number) => bezierAt([0.65, 0, 0.35, 1], Math.min(1, Math.max(0, ms) / 500));
    const runs = play((ms) => (ms < 1000 ? at(ms - 100) : 1 - at(ms - 1000)), 2000);
    expect(runs).toHaveLength(2);
    for (const run of runs) {
      expect(Math.abs(run.durationMs - 500)).toBeLessThan(35);
      for (let t = 0.1; t < 1; t += 0.1) expect(Math.abs(bezierAt(run.easing.bezier!, t) - bezierAt([0.65, 0, 0.35, 1], t))).toBeLessThan(0.05);
    }
  });

  it("says nothing about a movement that was redirected, or too small to read", () => {
    expect(play((ms) => (ms < 300 ? ms / 300 : ms < 600 ? 1 - (ms - 300) / 330 : ms < 900 ? 0.09 + (ms - 600) / 500 : 0.7), 1500)).toEqual([]);
    expect(play((ms) => 0.5 + Math.min(0.05, ms / 5000), 1500)).toEqual([]);
  });
});
