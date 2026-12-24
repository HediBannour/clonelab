import { describe, expect, it } from "vitest";
import { NAMED_EASINGS, bezierAt, dampingRatio, estimateEasing, fitMotion, nearestName, overshootOf, parseCssEasing, springAt, springSettleMs, springToLinear, type Sample } from "../src/index.ts";

const sample = (at: (t: number) => number, count = 36): Sample[] => Array.from({ length: count + 1 }, (_, i) => ({ t: i / count, p: at(i / count) }));

describe("cubic-bezier", () => {
  it("matches known values", () => {
    expect(bezierAt([0, 0, 1, 1], 0.3)).toBeCloseTo(0.3, 4);
    expect(bezierAt([0.42, 0, 0.58, 1], 0.5)).toBeCloseTo(0.5, 4);
    expect(bezierAt([0.25, 0.1, 0.25, 1], 0.5)).toBeCloseTo(0.8024, 3);
    expect(bezierAt([0.16, 1, 0.3, 1], 0)).toBe(0);
    expect(bezierAt([0.16, 1, 0.3, 1], 1)).toBe(1);
  });

  it.each(Object.entries(NAMED_EASINGS))("recovers %s from its samples", (name, bezier) => {
    const found = estimateEasing(sample((t) => bezierAt(bezier, t)), 600);
    expect(found.nearest).toBe(name);
    expect(found.confidence).toBe("high");
    expect(found.error).toBeLessThan(0.006);
  });

  it("does not claim confidence on too little or incoherent data", () => {
    expect(estimateEasing([{ t: 0, p: 0 }, { t: 1, p: 1 }], 200).confidence).toBe("low");
    expect(estimateEasing(sample((t) => (Math.round(t * 36) % 2 ? 0.1 : 0.9)), 600).confidence).toBe("low");
  });

  it("reads computed CSS easings", () => {
    expect(parseCssEasing("ease-out")).toEqual([0, 0, 0.58, 1]);
    expect(parseCssEasing("cubic-bezier(0.1, 0.2, 0.3, 1)")).toEqual([0.1, 0.2, 0.3, 1]);
    expect(parseCssEasing("steps(4)")).toBeNull();
    expect(nearestName([0.17, 0.98, 0.31, 1])).toBe("ease-out-expo");
  });
});

describe("springs", () => {
  const springs = [{ stiffness: 200, damping: 14, mass: 1 }, { stiffness: 420, damping: 24, mass: 1 }, { stiffness: 120, damping: 9, mass: 1 }];

  it.each(springs)("recovers $stiffness / $damping", (spring) => {
    const ms = springSettleMs(spring);
    const found = estimateEasing(sample((t) => springAt(spring, (t * ms) / 1000), 60), ms);
    expect(found.type).toBe("spring");
    expect(found.spring!.stiffness / spring.stiffness).toBeCloseTo(1, 1);
    expect(dampingRatio(found.spring!)).toBeCloseTo(dampingRatio(spring), 1);
  });

  // A frame is 16.7 ms long. A movement that starts just after one was read as up to a third softer than it is.
  it.each([0, 4, 8, 12, 16])("recovers a spring that starts %i ms after a frame", (late) => {
    const spring = { stiffness: 420, damping: 30, mass: 1 };
    const end = springSettleMs(spring);
    const points = Array.from({ length: Math.ceil((end + late) / 16.67) + 1 }, (_, i) => {
      const ms = i * 16.67;
      return { ms, p: ms - late >= end ? 1 : springAt(spring, Math.max(0, ms - late) / 1000) };
    });
    const { easing, lateMs } = fitMotion(points);
    expect(Math.abs(easing.spring!.stiffness / 420 - 1)).toBeLessThan(0.03);
    expect(Math.abs(lateMs - late)).toBeLessThan(2);
  });

  it("settles, with or without bounce", () => {
    for (const damping of [5, 20, 28.2842712, 60]) {
      const spring = { stiffness: 200, damping, mass: 1 };
      expect(springAt(spring, 0)).toBe(0);
      expect(springAt(spring, 10)).toBeCloseTo(1, 3);
    }
    expect(overshootOf(sample((t) => springAt({ stiffness: 200, damping: 60, mass: 1 }, t)))).toBeLessThan(0.001);
  });

  it("becomes a compact linear() that stays on the curve", () => {
    const spring = springs[0]!;
    const { css, durationMs } = springToLinear(spring);
    const inside = /^linear\((.*)\)$/.exec(css)![1]!;
    const points = inside.split(", ").map((part, i, all) => {
      const [y, x] = part.split(" ");
      return { x: x ? Number.parseFloat(x) / 100 : i / (all.length - 1), y: Number(y) };
    });
    expect(points.length).toBeLessThan(45);
    expect(points.at(-1)).toEqual({ x: 1, y: 1 });
    for (let t = 0.02; t < 1; t += 0.02) {
      const i = points.findIndex((p) => p.x >= t);
      const [a, b] = [points[i - 1]!, points[i]!];
      const y = a.y + ((b.y - a.y) * (t - a.x)) / (b.x - a.x);
      expect(Math.abs(y - springAt(spring, (t * durationMs) / 1000))).toBeLessThan(0.008);
    }
  });
});
