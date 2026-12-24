import { type VerifyResult, verifySchema } from "./schema.ts";

export type Category = VerifyResult["categories"][number];
export type Improvement = VerifyResult["improvements"][number];

export interface Check {
  name: string;
  outOf: number;
  /** 0 to 1. Null when there is nothing to judge: its points are shared among the others. */
  part: number | null;
  detail: string;
  problem?: string;
  fix?: string;
}

export interface Judged { id: string; label: string; checks: Check[] }

function toCategory({ id, label, checks }: Judged): { category: Category; improvements: Improvement[] } {
  const judged = checks.filter(({ part }) => part !== null).reduce((sum, { outOf }) => sum + outOf, 0);
  const scale = judged ? 25 / judged : 0;
  const tenth = (value: number) => Math.round(value * 10) / 10;
  const rows = checks.map((check) => ({ ...check, points: (check.part ?? 0) * check.outOf * scale, max: check.part === null ? 0 : check.outOf * scale }));
  return {
    category: {
      id, label,
      score: judged ? tenth(rows.reduce((sum, { points }) => sum + points, 0)) : null,
      checks: rows.map(({ name, part, detail, points, max }) => ({ name, status: part === null ? "skipped" : part >= 0.995 ? "pass" : part > 0 ? "partly" : "fail", detail: detail.slice(0, 400), points: tenth(points), outOf: tenth(max) })),
    },
    improvements: rows.flatMap(({ problem, fix, max, points }) => (problem && fix && max - points > 0.05 ? [{ points: tenth(max - points), problem: problem.slice(0, 400), fix: fix.slice(0, 400) }] : [])),
  };
}

/** Four categories of 25 points make the score. Every point comes from something that was measured: a category where nothing could be tried gives none, and the others count for more. */
export function toResult(about: Pick<VerifyResult, "id" | "file" | "comparedWith">, judged: readonly Judged[]): VerifyResult {
  const parts = judged.map(toCategory);
  const measured = parts.flatMap(({ category: { score } }) => (score === null ? [] : [score]));
  const more = parts.length / Math.max(1, measured.length);
  const total = measured.reduce((sum, score) => sum + score, 0) * more;
  return verifySchema.parse({
    ...about,
    // Rounded down: 100 is only for a result where nothing was found.
    score: Math.floor(total + 1e-6),
    categories: parts.map(({ category }) => category),
    improvements: parts.flatMap(({ improvements }) => improvements.map((one) => ({ ...one, points: Math.round(one.points * more * 10) / 10 }))).sort((a, b) => b.points - a.points).slice(0, 12),
  });
}

/** Passed or not, for a check without a middle ground. */
export const passed = (name: string, outOf: number, ok: boolean, detail: string, otherwise: { problem: string; fix: string }): Check => ({ name, outOf, part: ok ? 1 : 0, detail, ...(!ok && otherwise) });
