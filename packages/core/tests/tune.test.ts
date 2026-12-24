import { describe, expect, it } from "vitest";
import { curveOfSpec, EXAMPLES, generateCode, specSchema, TARGETS, tuneCode, tuneMs, tuneOf, tuneSchema, tuneSpec, withRemote, type Tune } from "../src/index.ts";

const bezier: Tune = { mode: "bezier", bezier: [0.1, 0.9, 0.2, 1.1], durationMs: 777, spring: { stiffness: 300, damping: 20, mass: 1 } };
const spring: Tune = { ...bezier, mode: "spring" };
const drawer = EXAMPLES.find(({ slug }) => slug === "spring-drawer")!.spec;

describe("shaping a curve by hand", () => {
  it("writes the same code as the generator, in every stack, and only touches the lines of the movement", () => {
    for (const { slug, spec } of EXAMPLES) {
      for (const target of TARGETS) {
        expect(tuneCode(spec, null, target).map(({ content, changed }) => ({ content, changed }))).toEqual(generateCode(spec, target).files.map(({ content }) => ({ content, changed: [] })));
        for (const tune of [bezier, spring]) {
          const files = tuneCode(spec, tune, target);
          expect(files.map(({ content }) => content), `${slug} ${target}`).toEqual(generateCode(tuneSpec(spec, tune), target).files.map(({ content }) => content));
          for (const { changed, content, missed } of files) {
            expect(missed).toBe(0);
            expect(changed.length, `${slug} ${target} ${tune.mode}`).toBeLessThan(content.split("\n").length / 3);
          }
        }
      }
    }
  });

  it("keeps what someone changed in the file since", () => {
    for (const target of ["css", "motion", "gsap", "vue", "svelte", "react-tailwind"] as const) {
      const [file] = generateCode(drawer, target).files;
      const mine = file!.content.replaceAll("Berth 14", "Your basket").replace("Length", "Total\n");
      const [tuned] = tuneCode(drawer, bezier, target, { [file!.path]: mine });
      expect(tuned!.missed, target).toBe(0);
      expect(tuned!.content).toContain("Your basket");
      expect(tuned!.content).toContain("Total\n");
      expect(tuned!.content).toMatch(/0\.1, ?0\.9, ?0\.2, ?1\.1/);
      expect(tuned!.changed.length).toBeGreaterThan(0);
      for (const line of tuned!.changed) expect(mine.split("\n")).not.toContain(tuned!.content.split("\n")[line]);
    }
  });

  it("says when the line of the movement is gone, and writes nothing in its place", () => {
    const [file] = generateCode(drawer, "css").files;
    const mine = file!.content.replace(/--ease: .*/, "--ease: ease-out;");
    const [tuned] = tuneCode(drawer, bezier, "css", { [file!.path]: mine });
    expect(tuned).toMatchObject({ missed: 1, changed: [expect.any(Number)] });
    expect(tuned!.content).toContain("--ease: ease-out;");
    expect(tuned!.content).toContain("--duration: 777ms;");
    expect(tuneCode(drawer, bezier, "css", { [file!.path]: "" })[0]).toMatchObject({ content: "", changed: [], missed: 2 });
  });

  it("starts from the movement as it is written, and draws the same one", () => {
    for (const { spec } of EXAMPLES) {
      const start = tuneOf(spec);
      expect(tuneSchema.parse(start)).toEqual(start);
      const again = curveOfSpec(tuneSpec(spec, start));
      const now = curveOfSpec(spec);
      expect(Math.abs(again.durationMs - now.durationMs)).toBeLessThanOrEqual(1);
      expect(Math.max(...now.points.map((p, i) => Math.abs(p - (again.points[i] ?? 0))))).toBeLessThan(0.01);
      expect(tuneMs(start)).toBeCloseTo(now.durationMs, 0);
    }
    // A shape that nothing can follow gets its closest equivalent, both ways.
    const free = specSchema.parse({ ...drawer, motion: { ...drawer.motion, spring: null, durationMs: 400, points: [0, 0.4, 0.5, 0.5, 1] } });
    expect(tuneOf(free)).toMatchObject({ mode: "bezier", durationMs: 400 });
  });

  it("accepts numbers within bounds and nothing else", () => {
    for (const wrong of [
      { ...bezier, bezier: [0.1, 0.9, 1.2, 1] },
      { ...bezier, bezier: ["0", 0, 1, 1] },
      { ...bezier, durationMs: 1e9 },
      { ...bezier, durationMs: Number.NaN },
      { ...spring, spring: { stiffness: 0, damping: 1, mass: 1 } },
      { ...bezier, mode: "</style><script>" },
      { ...bezier, extra: true },
    ]) expect(tuneSchema.safeParse(wrong).success).toBe(false);
  });
});

describe("the part that lets a page drive a component", () => {
  it("runs before the component, and leaves its code as it was", () => {
    for (const { slug, spec } of EXAMPLES) {
      const html = generateCode(spec, "css").files[0]!.content;
      const driven = withRemote(html, spec);
      const script = /<script>\n\(\(\) => \{[\s\S]*?<\/script>\n/.exec(driven)!;
      expect(driven.indexOf("</head>")).toBeGreaterThan(script.index);
      const rest = driven.replace(script[0], "");
      const lines = html.split("\n");
      expect(rest.split("\n").filter((line, i) => line !== lines[i]).length, slug).toBeLessThanOrEqual(["voice-glow", "scroll-story"].includes(slug) ? 1 : 0);
    }
  });

  it("survives a file that is no longer a full page", () => {
    for (const html of ["", "<p>edited</p>", "<BODY>x</BODY>", "<script>1</script>"]) expect(withRemote(html, drawer)).toMatch(/^<script>/);
  });
});
