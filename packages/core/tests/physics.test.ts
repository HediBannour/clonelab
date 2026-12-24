import { describe, expect, it } from "vitest";
import { NAMED_EASINGS, STEPS, bezierAt, curveFromCss, curveFromMotion, curveOfSpec, curveSchema, curveSvg, EXAMPLES, parseLinear, progressOf, readCurve, readPhases, readSymmetry, resample, speedOf, springAt, springSettleMs, springToLinear, staggerOf, type Sample } from "../src/index.ts";

const sample = (at: (t: number) => number, count = 40): Sample[] => Array.from({ length: count + 1 }, (_, i) => ({ t: i / count, p: at(i / count) }));
const points = (at: (t: number) => number) => resample(sample(at));
const names = (at: (t: number) => number, role?: "enter" | "exit") => readPhases(points(at), 1000, role).map((phase) => phase.name);

describe("readCurve", () => {
  it.each(Object.entries(NAMED_EASINGS))("recovers %s with its phases and both ways of writing it", (_name, bezier) => {
    const curve = readCurve({ of: "t1", source: "frames", samples: sample((t) => bezierAt(bezier, t)), durationMs: 500 });
    expect(curveSchema.parse(curve)).toEqual(curve);
    expect(curve.bezier).toMatchObject({ confidence: "high" });
    expect(curve.bezier.error).toBeLessThan(0.01);
    expect(curve.trusted).toBe(true);
    // The phases follow each other and cover the whole movement.
    expect(curve.phases[0]!.startMs).toBe(0);
    expect(curve.phases.at(-1)!.endMs).toBe(500);
    for (const [i, phase] of curve.phases.slice(1).entries()) expect(phase.startMs).toBe(curve.phases[i]!.endMs);
  });

  it.each([{ stiffness: 170, damping: 26, mass: 1 }, { stiffness: 420, damping: 18, mass: 1 }, { stiffness: 120, damping: 9, mass: 1.5 }])("recovers a spring $stiffness / $damping / $mass", (spring) => {
    const durationMs = springSettleMs(spring);
    const curve = readCurve({ of: "t1", source: "frames", samples: sample((t) => springAt(spring, (t * durationMs) / 1000), 60), durationMs });
    expect(curve.spring.confidence).toBe("high");
    // Mass cannot be seen in a picture. What can be is stiffness and damping for each unit of it.
    expect(curve.spring.value.stiffness / curve.spring.value.mass / (spring.stiffness / spring.mass)).toBeCloseTo(1, 0);
    for (const t of [0.05, 0.1, 0.2, 0.4]) expect(Math.abs(springAt(curve.spring.value, t) - springAt(spring, t))).toBeLessThan(0.03);
  });

  it("measures speed and says when it is highest", () => {
    const curve = readCurve({ of: "t1", source: "frames", samples: sample((t) => bezierAt([0.42, 0, 0.58, 1], t)), durationMs: 800 });
    expect(Math.abs(curve.peakAtMs - 400)).toBeLessThanOrEqual(20);
    expect(curve.peakSpeed).toBeCloseTo(1.72, 1);
    expect(speedOf(points((t) => t)).every((speed) => Math.abs(speed - 1) < 0.01)).toBe(true);
  });

  it("does not claim confidence on three samples", () => {
    expect(readCurve({ of: "t1", source: "frames", samples: sample((t) => t, 2), durationMs: 50 })).toMatchObject({ trusted: false, bezier: { confidence: "low" }, spring: { confidence: "low" } });
  });

  it.each([[[]], [[{ t: 0, p: 0 }]], [[{ t: 0, p: Number.MAX_VALUE }, { t: 1, p: -Number.MAX_VALUE }]], [sample(() => 0)], [[{ t: 0.5, p: 0 }, { t: 0.5, p: 1 }]]])("stays valid on strange samples %#", (samples) => {
    expect(() => curveSchema.parse(readCurve({ of: "t1", source: "frames", samples, durationMs: 100 }))).not.toThrow();
  });
});

describe("readPhases", () => {
  it("names each part of a movement", () => {
    expect(names((t) => t)).toEqual(["enter"]);
    expect(names((t) => bezierAt([0.16, 1, 0.3, 1], t))).toEqual(["enter", "settle"]);
    expect(names((t) => springAt({ stiffness: 200, damping: 10, mass: 1 }, t * 1.4))).toEqual(["enter", "overshoot", "settle"]);
    expect(names((t) => bezierAt([0.6, -0.5, 0.6, 1], t)).slice(0, 2)).toEqual(["anticipation", "enter"]);
    expect(names((t) => bezierAt([0.68, -0.55, 0.27, 1.55], t))).toEqual(expect.arrayContaining(["anticipation", "enter", "overshoot"]));
    expect(names((t) => bezierAt([0.4, 0, 1, 1], t), "exit")).toEqual(["exit"]);
  });

  it("does not take noise for an anticipation or an overshoot", () => {
    expect(names((t) => (t > 0 && t < 1 ? t + 0.01 * Math.sin(t * 90) : t))).toEqual(["enter"]);
  });
});

describe("CSS easings", () => {
  it("draws every form the browser can answer with", () => {
    for (const css of ["ease", "cubic-bezier(0.2, 0, 0, 1)", "linear(0, 0.5 20%, 1)", "steps(4)", "steps(1, start)"]) expect(curveSchema.safeParse(curveFromCss("m1", css, 300)).success, css).toBe(true);
    expect(curveFromCss("m1", "cubic-bezier(0.2, 0, 0, 1)", 300)).toMatchObject({ best: "bezier", bezier: { value: [0.2, 0, 0, 1], error: 0, confidence: "high" } });
    for (const css of ["", "publish now", "cubic-bezier(1, 2)", "linear(x)", "toString", "constructor"]) expect(curveFromCss("m1", css, 300), css).toBeNull();
    expect(curveFromCss("m1", "ease", 0)).toBeNull();
  });

  it("finds the spring again in the linear() it was written as", () => {
    const spring = { stiffness: 320, damping: 17, mass: 1 };
    const { css, durationMs } = springToLinear(spring);
    const curve = curveFromCss("m1", css, durationMs)!;
    expect(curve.best).toBe("spring");
    expect(Math.abs(curve.spring.value.stiffness / 320 - 1)).toBeLessThan(0.08);
  });

  it("reads linear() the way the specification says", () => {
    expect(parseLinear("linear(0, 0.25, 1)")!(0.5)).toBeCloseTo(0.25, 6);
    expect(parseLinear("linear(0, 0.25 75%, 1)")!(0.75)).toBeCloseTo(0.25, 6);
    expect(parseLinear("linear(0, 0.5 25% 75%, 1)")!(0.6)).toBeCloseTo(0.5, 6);
    expect(parseLinear("linear(0)")).toBeNull();
  });
});

describe("coming and going", () => {
  const curve = (at: (t: number) => number, durationMs: number) => ({ points: points(at), durationMs });
  it("compares time and shape", () => {
    const enter = curve((t) => bezierAt([0, 0, 0.58, 1], t), 400);
    expect(readSymmetry(enter, enter)).toEqual({ enterMs: 400, exitMs: 400, timing: "same", curve: "same" });
    expect(readSymmetry(enter, curve((t) => bezierAt([0.42, 0, 1, 1], t), 200))).toMatchObject({ timing: "exit is faster", curve: "reversed" });
    expect(readSymmetry(enter, curve((t) => (t < 1 ? 0 : 1), 900))).toMatchObject({ timing: "exit is slower", curve: "different" });
  });
});

describe("helpers", () => {
  it("follows the straight line between two states", () => {
    expect(progressOf([[0, 0], [5, 5], [10, 10]], [1, 1])!.map((p) => Number(p.toFixed(3)))).toEqual([0, 0.5, 1]);
    expect(progressOf([[0, 1], [0, 1]], [1, 1])).toBeNull();
    expect(progressOf([], [1])).toBeNull();
  });

  it("sees a stagger in delays that grow by the same step, and only there", () => {
    expect(staggerOf([0, 80, 160, 240])).toBe(80);
    expect(staggerOf([160, 0, 80, 80])).toBe(80);
    for (const delays of [[], [0, 80], [0, 0, 0], [0, 10, 200], [0, 2, 4]]) expect(staggerOf(delays)).toBeNull();
  });
});

describe("curveSvg", () => {
  it("draws every example with whole numbers and nothing that could run", () => {
    for (const { spec, slug } of EXAMPLES) {
      const svg = curveSvg(curveOfSpec(spec), { width: 560, height: 280, title: slug });
      expect(svg).not.toMatch(/NaN|undefined|Infinity|<script|\son\w+=/);
      expect(svg.match(/<circle/g)).toHaveLength(STEPS + 1);
      expect(svg).toContain("enter");
      expect(svg).toContain("Speed");
    }
  });

  it("escapes the title", () => {
    const svg = curveSvg(curveFromMotion({ durationMs: 300, bezier: [0, 0, 1, 1], spring: null, points: null }, 300), { width: 300, height: 200, title: '"><script>alert(1)</script>' });
    expect(svg).not.toContain("<script");
    expect(svg).not.toContain('label=""');
  });
});
