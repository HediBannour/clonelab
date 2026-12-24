import { describe, expect, it } from "vitest";
import { NAMED_EASINGS, bezierAt, dampingRatio, springAt } from "../src/index.ts";
import { trackMotion } from "../src/node/track.ts";
import { play, render } from "./helpers/synthetic.ts";

const ease = (name: string) => (t: number) => bezierAt(NAMED_EASINGS[name]!, t);
const cubic = ease("ease-out-cubic");
const FRAME = 1000 / 60;

/** A sheet out of the border, a panel that unfolds: the other edge is never in the picture. */
describe("when only one edge can be seen", () => {
  const spring = { stiffness: 260, damping: 20, mass: 1 };
  /** Stripes, so that every pixel of the part changes when it moves. */
  const striped = (top: (s: number) => number, height: number, seconds = 1.4, noise = 0) => {
    const clip = render([], { seconds, noise });
    clip.frames.forEach((frame, f) => {
      const y0 = top(f / 60);
      for (let y = Math.max(0, Math.ceil(y0)); y < Math.min(clip.height, y0 + height); y++) {
        for (let x = 120; x < 360; x++) frame[y * clip.width + x] = Math.floor((y - y0) / 6) % 2 ? 210 : 90;
      }
    });
    return clip;
  };
  const comes = (s: number) => springAt(spring, Math.max(0, s - 0.2));

  it.each([
    ["a flat sheet from the bottom edge", () => render([{ at: (s) => ({ x: 120, y: 270 - 150 * comes(s), width: 240, height: 300 }) }], { seconds: 1.4 }), "y", 150],
    ["a striped sheet from the bottom edge", () => striped((s) => 270 - 150 * comes(s), 300), "y", 150],
    ["a flat sheet through video noise", () => render([{ at: (s) => ({ x: 120, y: 270 - 150 * comes(s), width: 240, height: 300 }) }], { seconds: 1.4, noise: 5 }), "y", 150],
    ["a panel from the left edge", () => render([{ at: (s) => ({ x: -400 + 180 * comes(s), y: 0, width: 400, height: 270 }) }], { seconds: 1.4 }), "x", -180],
    ["a card that starts half outside", () => render([{ at: (s) => ({ x: 160, y: 240 - 160 * comes(s), width: 160, height: 60 }) }], { seconds: 1.4 }), "y", 160],
    ["a card that starts almost inside", () => render([{ at: (s) => ({ x: 160, y: 220 - 140 * comes(s), width: 160, height: 60 }) }], { seconds: 1.4 }), "y", 140],
  ] as const)("reads %s", (_, draw, axis, distance) => {
    const { tracks, curves } = trackMotion(draw());
    expect(tracks).toHaveLength(1);
    expect(tracks[0]!.kind).toBe("translate");
    expect(tracks[0]!.from.opacity).toBe(1);
    expect(Math.abs(tracks[0]!.from[axis] - distance)).toBeLessThan(6);
    expect(Math.abs(tracks[0]!.startMs - 200)).toBeLessThanOrEqual(FRAME * 1.5);
    expect(curves[0]!.role).toBe("enter");
    expect(curves[0]!.best).toBe("spring");
    expect(Math.abs(curves[0]!.spring.value.stiffness / spring.stiffness - 1)).toBeLessThan(0.15);
    expect(Math.abs(dampingRatio(curves[0]!.spring.value) - dampingRatio(spring))).toBeLessThan(0.06);
  });

  it("reads a panel that unfolds under a fixed edge", () => {
    const [track] = trackMotion(render([{ at: (s) => ({ x: 120, y: 60, width: 240, height: 30 + 150 * play(s, 0.2, 0.5, cubic) }) }], { seconds: 1 })).tracks;
    expect(track).toMatchObject({ kind: "translate", easing: { nearest: "ease-out-cubic" } });
    expect(Math.abs(track!.from.y + 150)).toBeLessThan(5);
  });

  it("reads a sheet that comes, stays and leaves faster", () => {
    const place = (s: number) => (s < 1 ? play(s, 0.2, 0.5, cubic) : 1 - play(s, 1.1, 0.25, ease("ease-in")));
    const { curves, symmetry, phases } = trackMotion(render([{ at: (s) => ({ x: 120, y: 270 - 150 * place(s), width: 240, height: 300 }) }], { seconds: 1.6 }));
    expect(curves.map(({ role }) => role)).toEqual(["enter", "exit"]);
    expect(symmetry).toMatchObject({ timing: "exit is faster" });
    expect(Math.abs(curves[1]!.durationMs - 250)).toBeLessThan(40);
    expect(phases.map(({ name }) => name)).toEqual(["hold", "enter", "settle", "hold", "exit", "hold"]);
  });
});
