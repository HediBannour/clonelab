import * as z from "zod";
import type { Seed } from "../../../kits/system/make.ts";

const hex = z.string().regex(/^#[0-9a-f]{6}$/i);
const px = z.number().finite().min(0).max(999);
const font = z.enum(["sans", "rounded", "serif", "mono"]);
const time = z.number().int().min(1).max(5000);

export const seedSchema: z.ZodType<Seed> = z.object({
  scheme: z.enum(["light", "dark"]), background: hex, text: hex, accent: hex.nullable(), font, headingFont: font,
  base: z.number().min(10).max(28), ratio: z.number().min(1.05).max(1.8), headingWeight: z.number().min(100).max(1000), bodyLine: z.number().min(1).max(2.2), headingLine: z.number().min(0.8).max(1.8), tracking: z.number().min(-0.1).max(0.2),
  unit: z.number().min(2).max(10), radius: px, cardRadius: px, depth: z.number().min(0).max(2), fastMs: time, baseMs: time, slowMs: time,
  ease: z.tuple([z.number().min(0).max(1), z.number().min(-3).max(4), z.number().min(0).max(1), z.number().min(-3).max(4)]),
});

/** What was measured stays beside what was decided, so `verify` can compare. Null where nothing was seen. */
export const systemSpecSchema = z.object({
  title: z.string().min(1).max(80),
  seed: seedSchema,
  measured: z.object({
    scheme: z.enum(["light", "dark"]), background: hex, text: hex, accent: hex.nullable(),
    sizes: z.array(z.object({ px: z.number().min(6).max(300), share: z.number().min(0).max(1) })).max(12),
    spacing: z.array(px).max(16), radius: px.nullable(), timeMs: z.number().min(1).max(5000).nullable(),
  }),
  /** Fields of the seed that nobody measured. */
  ours: z.array(z.string().regex(/^[a-zA-Z]{2,20}$/)).max(20),
  counts: z.object({ colours: z.number().int().min(0), sizes: z.number().int().min(0), unreadable: z.number().int().min(0) }),
});
export type SystemSpec = z.infer<typeof systemSpecSchema>;
