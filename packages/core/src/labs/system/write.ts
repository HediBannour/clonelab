import { nativeTs, tailwindCss, tokensCss, tokensJson } from "../../../kits/system/formats.ts";
import { makeSystem, type Seed } from "../../../kits/system/make.ts";
import { bundle, inScript } from "../bundle.ts";
import { KITS } from "../kits.ts";
import { type LabFile, tsHeader } from "../lab.ts";
import type { SystemSpec } from "./spec.ts";

const WHAT: Record<keyof Seed, string> = {
  scheme: "The theme that was seen, and the other one is worked out", background: "Behind everything", text: "Most text", accent: "The main thing on a screen. null for none",
  font: "Kind of letters", headingFont: "Kind of letters of headings", base: "Body text, in pixels", ratio: "Each size is so many times the one before", headingWeight: "Weight of headings", bodyLine: "Height of a line of text", headingLine: "Height of a line of a heading", tracking: "Space between the letters of a heading, as a share of its size",
  unit: "Every distance is a multiple of this", radius: "Corners of controls. 999 is a pill", cardRadius: "Corners of cards", depth: "Shadows: 0 is flat, 2 is deep", fastMs: "A hover or a press", baseMs: "Something small that moves", slowMs: "Something big that moves", ease: "The curve of every movement",
};
const DERIVED = ["fastMs", "slowMs"];
function seedFile({ seed, ours }: SystemSpec, types: boolean): string {
  const lines = (Object.keys(WHAT) as (keyof Seed)[]).map((key) => `  ${key}: ${JSON.stringify(seed[key])},${types ? ` // ${WHAT[key]}. ${DERIVED.includes(key) ? "From baseMs" : ours.includes(key) ? "Ours: it was not seen" : "Measured"}.` : ""}`).join("\n");
  return types ? `${tsHeader("Start here. Change a value, then: node build.ts", "Or move the sliders of system.html, and copy the seed from there.")}import type { Seed } from "./make.ts";\n\nexport const SEED: Seed = {\n${lines}\n};\n` : `export const SEED = {\n${lines}\n};\n`;
}

const PAGE = ["color", "make", "formats", "behave", "page"] as const;
/** Every part, both themes and the seed in one page: it opens from a disk, without a server. */
export function systemPage(spec: SystemSpec): string {
  const js = Object.fromEntries(PAGE.map((name) => [`${name}.ts`, KITS[`system/${name}.ts`].js])) as Record<string, string>;
  return KITS["system/system.html"].source
    .replace("/* tokens */", () => tokensCss(makeSystem(spec.seed)))
    .replace("/* components */", () => KITS["system/components.css"].source)
    .replace("/* system */", () => `\n(() => {\n${inScript(bundle({ ...js, "seed.ts": seedFile(spec, false) }, "page.ts"))}\n})();\n`);
}

const testFile = `${tsHeader("Run it with: node --test system.test.ts")}import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { contrast } from "./color.ts";
import { tokensCss } from "./formats.ts";
import { makeSystem, PAIRS } from "./make.ts";
import { SEED } from "./seed.ts";

const system = makeSystem(SEED);

test("everything can be read, in both themes", () => {
  for (const theme of ["light", "dark"] as const) for (const { ink, on, least } of PAIRS) for (const ground of on) {
    const ratio = contrast(system[theme][ink], system[theme][ground]);
    assert.ok(ratio >= least, \`\${ink} on \${ground}, \${theme}: \${ratio}\`);
  }
});

test("tokens.css is what the seed gives. If not: node build.ts", async () => {
  assert.equal(await readFile(new URL("tokens.css", import.meta.url), "utf8"), tokensCss(system));
});
`;

const readme = ({ seed, ours }: SystemSpec) => `# Design system

A clean-room reconstruction by CloneLab: original code, MIT. Colours, sizes, distances and times were measured. No stylesheet, name, font or icon was copied.

**See it now:** open \`system.html\`. Every part, in both themes, with sliders for the seed.

\`\`\`html
<link rel="stylesheet" href="tokens.css">
<link rel="stylesheet" href="components.css">
<body class="system">
  <button class="button">Save changes</button>
  <button class="button" data-kind="second">Preview</button>
\`\`\`

| File | What it is |
| --- | --- |
| \`seed.ts\` | Twenty values. Start here, then \`node build.ts\` |
| \`make.ts\`, \`color.ts\` | Make both themes, every state and every size from the seed |
| \`tokens.css\` | The result as CSS variables. Needs \`light-dark()\`: Chrome 123, Firefox 120, Safari 17.5 |
| \`tailwind.css\` | The same names for Tailwind CSS 4: \`bg-surface\`, \`text-soft\`, \`rounded-card\` |
| \`tokens.json\` | The format of the Design Tokens Community Group, 2025.10, for design tools |
| \`native.ts\` | Plain numbers for React Native |
| \`components.css\`, \`behave.ts\` | Button, field, choice, switch, segments, slider, stepper, tabs, menu, dialog, message, badge, note, card, table, progress |
| \`system.html\`, \`page.ts\` | The living page |
| \`build.ts\`, \`formats.ts\` | Write the four files above again |
| \`system.test.ts\` | \`node --test system.test.ts\` |

Node.js 22.18 or later runs these files as they are.

## What is certain

- Every text has a contrast of 4.5 or more on every ground it may stand on, in both themes. Edges of controls and the focus ring have 3 or more. The colours are moved until this is true, so it stays true when you change the seed.
- ${ours.length ? `Nobody saw a value for ${ours.join(", ")}. The ones in \`seed.ts\` are ours.` : "Every value of the seed was measured, except `fastMs` and `slowMs`, which follow from `baseMs`."}
- The ${seed.scheme === "dark" ? "light" : "dark"} theme is worked out from the same seed. If the original has one of its own, it was not read.

## Before you ship

Fonts are the ones that computers already have. A brand is more than its values: do not use the name, the logo or the pictures of the product that was studied, and change what makes people think it is theirs.
`;

export function writeSystem(spec: SystemSpec): LabFile[] {
  const system = makeSystem(spec.seed);
  const kit = (name: "color" | "make" | "formats" | "behave" | "page" | "build"): LabFile => ({ path: `${name}.ts`, language: "ts", content: KITS[`system/${name}.ts`].source });
  return [
    { path: "README.md", language: "markdown", content: readme(spec) },
    { path: "system.html", language: "html", content: systemPage(spec) },
    { path: "seed.ts", language: "ts", content: seedFile(spec, true) },
    { path: "tokens.css", language: "css", content: tokensCss(system) },
    { path: "components.css", language: "css", content: KITS["system/components.css"].source },
    { path: "tailwind.css", language: "css", content: tailwindCss(system) },
    { path: "tokens.json", language: "json", content: tokensJson(system) },
    { path: "native.ts", language: "ts", content: nativeTs(system) },
    kit("make"), kit("color"), kit("formats"), kit("behave"), kit("page"), kit("build"),
    { path: "system.test.ts", language: "ts", content: testFile },
    { path: "spec.json", language: "json", content: `${JSON.stringify(spec, null, 2)}\n` },
  ];
}
