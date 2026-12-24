import * as z from "zod";
import { generateCode, TARGET_LABELS } from "./codegen/index.ts";
import { sanitizeForPublish, type Removal } from "./sanitize.ts";
import { CLEAN_ROOM_NOTICE } from "./defaults.ts";
import { type Analysis, type ComponentSpec, motionSchema, patternIdSchema, specSchema, TARGETS, sectionSchema, tokensSchema } from "./schema.ts";

export const MAX_ITEM_BYTES = 200_000;

/**
 * What the community gallery stores. The list of fields is closed: a new field in an analysis
 * cannot leak by accident, it has to be added here first. There is no code in it either: the
 * gallery regenerates the code from `spec`, so nobody can publish a script.
 */
export const publicItemSchema = z.strictObject({
  title: z.string().trim().min(3).max(80),
  source: z.enum(["url", "image", "video"]),
  notice: z.literal(CLEAN_ROOM_NOTICE),
  license: z.literal("MIT"),
  pattern: patternIdSchema,
  spec: specSchema,
  tokens: tokensSchema.omit({ typography: true }),
  sections: z.array(sectionSchema).max(60),
  motion: motionSchema.omit({ storyboard: true }),
});

export type PublicItem = z.infer<typeof publicItemSchema>;

export const itemSummarySchema = z.object({
  id: z.string(),
  title: z.string(),
  source: z.enum(["url", "image", "video"]),
  pattern: patternIdSchema,
  createdAt: z.string(),
});
export type ItemSummary = z.infer<typeof itemSummarySchema>;

export function toPublicItem(analysis: Analysis, spec: ComponentSpec, title: string): { item: PublicItem; removed: Removal[] } {
  const { typography: _typography, ...tokens } = analysis.tokens;
  const { storyboard: _storyboard, ...motion } = analysis.motion;
  const draft = {
    title,
    source: analysis.source.type,
    notice: CLEAN_ROOM_NOTICE,
    license: "MIT" as const,
    pattern: spec.pattern,
    spec,
    tokens,
    sections: analysis.sections,
    motion,
  };
  const { value, removed } = sanitizeForPublish(draft);
  return { item: publicItemSchema.parse(value), removed };
}

/** The code of a published item, rebuilt from its validated spec. */
export const codeForItem = (item: Pick<PublicItem, "spec">) => TARGETS.map((target) => ({ label: TARGET_LABELS[target], ...generateCode(item.spec, target) }));

