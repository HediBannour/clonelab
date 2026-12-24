import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { compile } from "tailwindcss";
import { describe, expect, it } from "vitest";
import { cssVariables, tailwindCss, tokensCss } from "../../../packages/core/kits/system/formats.ts";
import { makeSystem, type Seed } from "../../../packages/core/kits/system/make.ts";

const SEED: Seed = {
  scheme: "light", background: "#fffdf8", text: "#2b1d3a", accent: "#e4572e", font: "rounded", headingFont: "serif", base: 17, ratio: 1.25, headingWeight: 600,
  bodyLine: 1.6, headingLine: 1.05, tracking: -0.02, unit: 5, radius: 10, cardRadius: 18, depth: 1, fastMs: 96, baseMs: 160, slowMs: 304, ease: [0, 0, 0.58, 1],
};
const system = makeSystem(SEED);
const files: Record<string, () => Promise<string> | string> = {
  tailwindcss: () => readFile(createRequire(import.meta.url).resolve("tailwindcss/index.css"), "utf8"),
  "./tokens.css": () => tokensCss(system),
  "./tailwind.css": () => tailwindCss(system),
};

/** The three lines that the head of tailwind.css tells people to write, given to the real Tailwind. */
async function classes(names: string[]): Promise<string> {
  const { build } = await compile('@import "tailwindcss"; @import "./tokens.css"; @import "./tailwind.css";', {
    loadStylesheet: async (id, base) => ({ path: id, base, content: await (files[id] ?? (() => { throw new Error(`Unknown file: ${id}`); }))() }),
  });
  return build(names);
}

describe("the Tailwind file of a design system", () => {
  it("gives the classes that its first lines promise", async () => {
    const css = await classes(["bg-surface", "text-soft", "rounded-card", "shadow-floating", "text-title", "p-4", "font-heading", "ease-base", "bg-accent-500"]);
    expect(css).toMatch(/\.bg-surface \{\s*background-color: var\(--surface\);/);
    expect(css).toMatch(/\.text-soft \{\s*color: var\(--soft\);/);
    expect(css).toMatch(/\.rounded-card \{\s*border-radius: var\(--radius-card\);/);
    expect(css).toMatch(/\.shadow-floating \{[^}]*var\(--shadow-floating\)/);
    expect(css).toMatch(/\.text-title \{\s*font-size: var\(--text-title\);/);
    expect(css).toMatch(/\.p-4 \{\s*padding: calc\(0\.\d+rem \* 4\);/);
    expect(css).toMatch(/\.font-heading \{\s*font-family: var\(--font-heading\);/);
    expect(css).toMatch(/\.ease-base \{[^}]*var\(--ease\)/);
    expect(css).toMatch(/\.bg-accent-500 \{\s*background-color: var\(--accent-500\);/);
  });

  it("only points to variables that tokens.css holds", () => {
    const known = new Set(cssVariables(system).map(([name]) => name));
    const used = [...tailwindCss(system).matchAll(/var\(--([\w-]+)\)/g)].map(([, name = ""]) => name);
    expect(used.length).toBeGreaterThan(40);
    expect(used.filter((name) => !known.has(name))).toEqual([]);
  });
});
