import * as z from "zod";
import type { Check } from "../score.ts";

/** What a run says about one thing. The code that says it may have been changed by anybody, so it is checked again here. */
export const findingsSchema = z.array(z.object({ check: z.string().max(80), about: z.string().max(200).catch("something"), ok: z.boolean(), detail: z.string().transform((text) => text.slice(0, 300)) })).max(5000);
export type Finding = z.infer<typeof findingsSchema>[number];

export interface Rule {
  name: string;
  outOf: number;
  /** What to do when it fails. */
  fix: string;
  /** Said when there was nothing to try. */
  none: string;
}

/** One check for each rule: its share of the points is the share of the tries that went well. */
export function checksOf(findings: readonly Finding[], rules: readonly Rule[]): Check[] {
  return rules.map(({ name, outOf, fix, none }) => {
    const tried = findings.filter(({ check }) => check === name);
    if (!tried.length) return { name, outOf, part: null, detail: none };
    const wrong = tried.filter(({ ok }) => !ok);
    const [first] = wrong.length ? wrong : tried;
    const detail = tried.length === 1 ? first?.detail ?? "" : `${tried.length - wrong.length} of ${tried.length}. ${first?.about ?? ""}: ${first?.detail ?? ""}`;
    return { name, outOf, part: (tried.length - wrong.length) / tried.length, detail, ...(wrong.length && { problem: `${name}, ${wrong.slice(0, 3).map(({ about, detail: why }) => `${about}: ${why}`).join(". ")}${wrong.length > 3 ? `. And ${wrong.length - 3} more` : ""}`, fix }) };
  });
}
