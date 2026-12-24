import * as z from "zod";

const times = z.number().int().min(0).max(1_000_000);
/** Lengths are in heights of the character, so the feel does not depend on the size of a screen. */
export const gameSpecSchema = z.object({
  title: z.string().regex(/^[A-Z][A-Za-z0-9 ]{1,48}$/),
  jump: z.object({
    height: z.number().min(0.2).max(20),
    riseMs: z.number().min(40).max(3000),
    fallMs: z.number().min(40).max(3000),
    /** The lowest jump that was seen, as a share of the full one. Null when all were the same. */
    shortest: z.number().min(0.05).max(1).nullable(),
    /** Heights per second, when a fall stopped getting faster. */
    maxFall: z.number().min(1).max(200).nullable(),
    seen: times,
  }),
  run: z.object({
    speed: z.number().min(0.2).max(60),
    startMs: z.number().min(0).max(3000).nullable(),
    stopMs: z.number().min(0).max(3000).nullable(),
  }).nullable(),
  /** How much the character flattens when it lands and stretches when it leaves, as a share of its height. */
  squash: z.object({ land: z.number().min(0).max(0.7), leave: z.number().min(0).max(0.7) }).nullable(),
  /** False when the size of the character was not given, and a jump of 2.5 heights was taken as the measure. */
  sized: z.boolean(),
  counts: z.object({ points: times, seconds: z.number().min(0).max(100_000), perSecond: z.number().min(1).max(1000) }),
});
export type GameSpec = z.infer<typeof gameSpecSchema>;

/** The numbers of the generated game. What was not seen has a value that is common in games that feel good. */
export interface Feel {
  jumpHeight: number; riseMs: number; fallMs: number; shortest: number; maxFall: number;
  runSpeed: number; startMs: number; stopMs: number; airControl: number;
  coyoteMs: number; earlyMs: number; squash: number; stretch: number;
}
const round = (value: number, digits = 2) => Number(value.toFixed(digits));
export function feelOf({ jump, run, squash }: GameSpec): Feel {
  const speed = run?.speed ?? 7;
  return {
    jumpHeight: round(jump.height), riseMs: Math.round(jump.riseMs), fallMs: Math.round(jump.fallMs), shortest: round(jump.shortest ?? 0.35),
    // Fast enough never to be felt in a normal jump, slow enough to be followed by the eye.
    maxFall: round(jump.maxFall ?? Math.max(18, (2 * jump.height) / (jump.fallMs / 1000) * 1.25)),
    runSpeed: round(speed), startMs: Math.round(run?.startMs ?? 90), stopMs: Math.round(run?.stopMs ?? 70), airControl: 0.75,
    coyoteMs: 90, earlyMs: 110, squash: round(squash?.land ?? 0.24), stretch: round(squash?.leave ?? 0.14),
  };
}
