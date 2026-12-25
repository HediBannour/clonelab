import { describe, expect, it } from "vitest";
import { NAMED_EASINGS, bezierAt, dampingRatio, springAt } from "../src/index.ts";
import { trackMotion } from "../src/node/track.ts";
import { play, render } from "./helpers/synthetic.ts";

const ease = (name: string) => (t: number) => bezierAt(NAMED_EASINGS[name]!, t);
const cubic = ease("ease-out-cubic");
const FRAME = 1000 / 60;

/** Every clip here is drawn from a known curve, so the answer is checked against the truth. */
describe("trackMotion", () => {
  it.each(["linear", "ease", "ease-in", "ease-out", "ease-in-out", "ease-out-cubic", "ease-out-expo", "ease-in-out-quart"])("reads a slide with %s", (name) => {
    const clip = render([{ at: (s) => ({ x: 40 + 280 * play(s, 0.2, 0.6, ease(name)), y: 100, width: 80, height: 60 }) }], { seconds: 1 });
    const { tracks, phases, staggerMs } = trackMotion(clip);
    expect(tracks).toHaveLength(1);
    const [track] = tracks;
    expect(track!.kind).toBe("translate");
    expect(track!.easing.nearest).toBe(name);
    expect(track!.easing.confidence).toBe("high");
    expect(Math.abs(track!.startMs - 200)).toBeLessThanOrEqual(FRAME);
    expect(Math.abs(track!.from.x + 280)).toBeLessThan(6);
    expect(track!.from.y).toBe(0);
    // A curve that is still fast at the end has nothing to settle.
    expect(phases.map((p) => p.name)).toEqual(["linear", "ease-in"].includes(name) ? ["hold", "enter", "hold"] : ["hold", "enter", "settle", "hold"]);
    expect(staggerMs).toBeNull();
    // The end of a strong ease-out is too slow to see: it may read short, never long.
    const duration = track!.endMs - track!.startMs;
    expect(duration).toBeLessThanOrEqual(600 + FRAME);
    expect(duration).toBeGreaterThanOrEqual(name === "ease-out-expo" ? 480 : 550);
  });

  it("reads a vertical slide through video noise", () => {
    const [track] = trackMotion(render([{ at: (s) => ({ x: 200, y: 180 - 120 * play(s, 0.2, 0.6, cubic), width: 80, height: 60 }) }], { seconds: 1, noise: 5 })).tracks;
    expect(track).toMatchObject({ kind: "translate", easing: { nearest: "ease-out-cubic" } });
    expect(Math.abs(track!.from.y - 120)).toBeLessThan(5);
  });

  it("reads no drift in a round part that goes straight, and keeps the one of a part that goes askew", () => {
    const spring = { stiffness: 190, damping: 15, mass: 1 };
    const clip = render([], { seconds: 1.6 });
    clip.frames.forEach((frame, f) => {
      const left = 30 + 130 * springAt(spring, Math.max(0, f / 60 - 0.2));
      const [half, middle] = [26, 130];
      for (let y = middle - half; y < middle + half; y++) {
        const inset = half - Math.sqrt(Math.max(0, half ** 2 - (y + 0.5 - middle) ** 2));
        for (let x = Math.ceil(left + inset); x < left + 130 - inset; x++) frame[y * clip.width + x] = 240;
      }
    });
    const [pill] = trackMotion(clip).tracks;
    expect(pill!.kind).toBe("translate");
    expect(Math.abs(pill!.from.x + 130)).toBeLessThan(6);
    expect(pill!.from.y).toBe(0);
    const [askew] = trackMotion(render([{ at: (s) => { const p = play(s, 0.2, 0.6, cubic); return { x: 40 + 240 * p, y: 120 - 20 * p, width: 80, height: 60 }; } }], { seconds: 1 })).tracks;
    expect(Math.abs(askew!.from.x + 240)).toBeLessThan(6);
    expect(Math.abs(askew!.from.y - 20)).toBeLessThan(4);
  });

  it("reads a short slide hidden inside a fade", () => {
    const [track] = trackMotion(render([{ at: (s) => { const p = play(s, 0.2, 0.6, cubic); return { x: 160, y: 120 - 24 * p, width: 120, height: 60, opacity: p }; } }], { seconds: 1 })).tracks;
    expect(track).toMatchObject({ kind: "translate", easing: { nearest: "ease-out-cubic" } });
    expect(track!.from.opacity).toBeLessThan(0.2);
    expect(Math.abs(track!.from.y - 24)).toBeLessThan(4);
  });

  it.each([["ease-in-out", 1, 0], ["linear", 0.4, 0], ["linear", 1, 5]])("reads a %s fade to %s with noise %s", (name, opacity, noise) => {
    const [track] = trackMotion(render([{ at: (s) => ({ x: 160, y: 100, width: 120, height: 60, opacity: opacity * play(s, 0.2, 0.8, ease(name)) }) }], { seconds: 1.3, noise })).tracks;
    expect(track).toMatchObject({ kind: "fade", easing: { nearest: name } });
    expect(Math.abs(track!.endMs - track!.startMs - 800)).toBeLessThan(90);
  });

  it.each([{ stiffness: 200, damping: 14, mass: 1 }, { stiffness: 420, damping: 24, mass: 1 }])("reads a spring $stiffness / $damping", (spring) => {
    const [track] = trackMotion(render([{ at: (s) => ({ x: 40 + 240 * springAt(spring, s - 0.2), y: 100, width: 80, height: 60 }) }], { seconds: 1.6 })).tracks;
    expect(track!.easing.type).toBe("spring");
    expect(Math.abs(track!.easing.spring!.stiffness / spring.stiffness - 1)).toBeLessThan(0.08);
    expect(Math.abs(dampingRatio(track!.easing.spring!) - dampingRatio(spring))).toBeLessThan(0.04);
  });

  it("reads a scale and where it starts", () => {
    const [track] = trackMotion(render([{ at: (s) => { const k = 0.5 + 0.5 * play(s, 0.2, 0.6, cubic); return { x: 240 - 80 * k, y: 135 - 50 * k, width: 160 * k, height: 100 * k }; } }], { seconds: 1 })).tracks;
    expect(track).toMatchObject({ kind: "scale", easing: { nearest: "ease-out-cubic" } });
    expect(track!.from.scale).toBeCloseTo(0.5, 1);
  });

  it("reads a stagger", () => {
    const { tracks, staggerMs } = trackMotion(render([0, 1, 2].map((i) => ({ at: (s: number) => { const p = play(s, 0.2 + i * 0.08, 0.4, cubic); return { x: 60 + i * 130, y: 150 - 60 * p, width: 90, height: 60, opacity: p }; } })), { seconds: 1 }));
    expect(tracks).toHaveLength(3);
    expect(Math.abs(staggerMs! - 80)).toBeLessThan(FRAME);
  });

  it("separates an entrance, a hold and an exit", () => {
    const { phases, tracks, curves, symmetry } = trackMotion(render([{ at: (s) => ({ x: 40 + 240 * (play(s, 0.2, 0.4, cubic) - play(s, 1, 0.3, ease("ease-in"))), y: 100, width: 80, height: 60 }) }], { seconds: 1.5 }));
    expect(phases.map((p) => p.name)).toEqual(["hold", "enter", "settle", "hold", "exit", "hold"]);
    expect(curves.map((curve) => curve.role)).toEqual(["enter", "exit"]);
    expect(symmetry).toMatchObject({ timing: "exit is faster" });
    expect(tracks.map((t) => t.easing.nearest)).toEqual([expect.stringMatching(/^ease-out/), "ease-in"]);
  });

  it("names an overshoot, and measures how far past the end it goes", () => {
    const spring = { stiffness: 260, damping: 13, mass: 1 };
    const truth = Math.exp((-Math.PI * dampingRatio(spring)) / Math.sqrt(1 - dampingRatio(spring) ** 2));
    const { phases, curves } = trackMotion(render([{ at: (s) => ({ x: 40 + 240 * springAt(spring, s - 0.2), y: 100, width: 80, height: 60 }) }], { seconds: 1.6 }));
    expect(phases.map((p) => p.name)).toEqual(["hold", "enter", "overshoot", "settle", "hold"]);
    const [curve] = curves;
    expect(curve).toMatchObject({ of: "t1", source: "frames", best: "spring", trusted: true, spring: { confidence: "high" } });
    expect(Math.abs(curve!.overshoot - truth)).toBeLessThan(0.03);
  });

  it("names an anticipation: a step back before the start", () => {
    const back = [0.6, -0.5, 0.6, 1] as const;
    const { phases, curves } = trackMotion(render([{ at: (s) => ({ x: 80 + 240 * play(s, 0.2, 0.7, (t) => bezierAt([...back], t)), y: 100, width: 80, height: 60 }) }], { seconds: 1.2 }));
    expect(phases.map((p) => p.name).slice(0, 3)).toEqual(["hold", "anticipation", "enter"]);
    expect(Math.min(...curves[0]!.points)).toBeLessThan(-0.03);
    const at = (t: number) => bezierAt(curves[0]!.bezier.value, t);
    for (const t of [0.1, 0.3, 0.5, 0.8]) expect(Math.abs(at(t) - bezierAt([...back], t))).toBeLessThan(0.06);
  });

  it("says nothing moved when nothing moved", () => {
    expect(trackMotion(render([{ at: () => ({ x: 40, y: 100, width: 80, height: 60 }) }], { seconds: 0.5, noise: 5 })).tracks).toEqual([]);
    expect(trackMotion({ frames: [], width: 10, height: 10, fps: 60, scale: 1 })).toEqual({ tracks: [], phases: [], curves: [], symmetry: null, staggerMs: null, totalMs: 0 });
  });
});
