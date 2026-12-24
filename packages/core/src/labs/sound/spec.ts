import * as z from "zod";

const ms = (most: number) => z.number().min(0).max(most);
const pitch = z.number().min(20).max(24_000);
const level = z.number().min(0).max(1);
const layerSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("tone"), at: ms(5000), from: pitch, to: pitch, glideMs: ms(5000), attackMs: ms(1000), holdMs: ms(5000), decayMs: ms(20_000), level }),
  z.object({ kind: z.literal("breath"), at: ms(5000), low: pitch, high: pitch, attackMs: ms(1000), holdMs: ms(5000), decayMs: ms(20_000), level }),
]);
export const soundSpecSchema = z.object({
  title: z.string().regex(/^[A-Z][A-Za-z0-9 ]{1,48}$/),
  sounds: z.array(z.object({
    name: z.string().regex(/^[a-z][a-z0-9]{1,24}$/),
    /** Where it was in the recording, in seconds. */
    from: z.number().min(0), to: z.number().min(0),
    ms: z.number().min(1).max(5000),
    /** What was heard. The recipe is judged against this. */
    heard: z.object({
      peak: level, attackMs: ms(5000), bodyMs: ms(5000), breath: level,
      notes: z.array(z.object({ at: ms(5000), from: pitch, to: pitch, holdMs: ms(5000), decayMs: ms(20_000), level })).max(10),
      picture: z.array(z.array(z.number().min(-60).max(0)).length(20)).max(28),
    }),
    /** What was written so that it sounds the same. */
    layers: z.array(layerSchema).min(1).max(13),
    /** Decibels between both. */
    away: z.number().min(0).max(60),
  })).min(1).max(12),
  counts: z.object({ rate: z.number().int().min(8000).max(384_000), seconds: z.number().min(0).max(100_000), skipped: z.number().int().min(0).max(1000) }),
});
export type SoundSpec = z.infer<typeof soundSpecSchema>;
export type OneSound = SoundSpec["sounds"][number];
