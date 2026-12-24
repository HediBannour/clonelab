import { describe, expect, it } from "vitest";
import { toResult } from "../src/score.ts";

const about = { id: "a", file: "a.ts", comparedWith: "spec" as const };
const part = (id: string, ...checks: (number | null)[]) => ({
  id, label: id, checks: checks.map((value, i) => ({ name: `${id} ${i}`, outOf: 10, part: value, detail: "", ...(value !== null && value < 1 && { problem: `${id} ${i} is wrong`, fix: "Mend it." }) })),
});

describe("the score", () => {
  it("gives no point to a part where nothing could be tried", () => {
    const { score, categories } = toResult(about, [part("one", 0.5), part("two", 1), part("three", 1), part("four", null, null)]);
    expect(categories.map((category) => category.score)).toEqual([12.5, 25, 25, null]);
    // 62.5 out of 75, and not 87.5 out of 100.
    expect(score).toBe(83);
  });

  it("says what each repair is worth, so that all of them together make 100", () => {
    const { score, improvements } = toResult(about, [part("one", 0.5, 1), part("two", 0), part("three", null), part("four", 1)]);
    expect(score + improvements.reduce((sum, { points }) => sum + points, 0)).toBeCloseTo(100, 0);
    expect(improvements[0]?.problem).toBe("two 0 is wrong");
  });

  it("is 0, and not 100, when nothing at all could be tried", () => {
    expect(toResult(about, ["one", "two", "three", "four"].map((id) => part(id, null))).score).toBe(0);
  });

  it("is 100 when everything that could be tried went well", () => {
    expect(toResult(about, ["one", "two", "three", "four"].map((id) => part(id, 1))).score).toBe(100);
  });
});
