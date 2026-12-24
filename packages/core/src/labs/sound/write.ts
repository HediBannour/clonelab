import { many } from "../../table.ts";
import { bundle, inScript } from "../bundle.ts";
import { KITS } from "../kits.ts";
import { type LabFile, tsHeader } from "../lab.ts";
import { noteName } from "./read.ts";
import type { SoundSpec } from "./spec.ts";

const row = (value: Record<string, unknown>) => `{ ${Object.entries(value).map(([key, one]) => `${key}: ${JSON.stringify(one)}`).join(", ")} }`;
function recipesFile({ sounds }: SoundSpec, types: boolean): string {
  const list = sounds.map(({ name, ms, layers, heard }) => [
    ...(types ? [`  /** ${heard.notes.length ? heard.notes.slice(0, 4).map(({ to }) => noteName(to)).join(", ") : "Breath"}. Mostly over after ${Math.round(heard.bodyMs)} ms. Rename it after what it is for. */`] : []),
    `  ${name}: { ms: ${ms}, layers: [`, ...layers.map((layer) => `    ${row(layer)},`), "  ] },",
  ].join("\n")).join("\n");
  return types
    ? `${tsHeader("Every sound, in numbers. Pitch is in hertz and time in milliseconds. `decayMs` is how long a note rings.")}import type { Recipe } from "./synth.ts";\n\nexport const RECIPES = {\n${list}\n} satisfies Record<string, Recipe>;\nexport type SoundName = keyof typeof RECIPES;\n`
    : `export const RECIPES = {\n${list}\n};\n`;
}

const KIT = ["synth", "player", "board", "page", "export"] as const;
const NUMBERS = ["No", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine", "Ten", "Eleven", "Twelve"];

/** Every sound in one page: it opens from a disk, without a server, and holds no audio file. */
export function boardPage(spec: SoundSpec): string {
  const js = Object.fromEntries((["synth", "player", "board", "page"] as const).map((name) => [`${name}.ts`, KITS[`sound/${name}.ts`].js])) as Record<string, string>;
  return KITS["sound/sounds.html"].source
    .replace("<!-- title -->", () => `${NUMBERS[spec.sounds.length] ?? spec.sounds.length} ${spec.sounds.length === 1 ? "sound" : "sounds"}, not one audio file`)
    .replace("/* board */", () => `\n(() => {\n${inScript(bundle({ ...js, "recipes.ts": recipesFile(spec, false) }, "page.ts"))}\n})();\n`);
}

const testFile = `${tsHeader("Run it with: node --test sounds.test.ts")}import assert from "node:assert/strict";
import { test } from "node:test";
import { RECIPES } from "./recipes.ts";
import { type Recipe, render, wav } from "./synth.ts";

for (const [name, recipe] of Object.entries<Recipe>(RECIPES)) test(\`\${name} starts and ends in silence, and never crackles\`, () => {
  const samples = render(recipe);
  const peak = samples.reduce((most, one) => Math.max(most, Math.abs(one)), 0);
  assert.ok(peak > 0.001 && peak <= 1, \`its peak is \${peak}\`);
  assert.ok(Math.abs(samples[0] ?? 1) <= peak * 0.03 && Math.abs(samples.at(-1) ?? 1) <= peak * 0.03);
  assert.equal(wav(samples).length, 44 + samples.length * 2);
});
`;

const readme = ({ sounds }: SoundSpec) => `# Sound board

A clean-room reconstruction by CloneLab: original code, MIT. Notes, lengths and loudness were measured. No sample of the recording was kept.

**Hear it now:** open \`sounds.html\`. ${many(sounds.length, "sound")}, and not one audio file.

\`\`\`ts
import { createPlayer } from "./player.ts";
import { RECIPES } from "./recipes.ts";

const sounds = createPlayer(RECIPES);
button.addEventListener("click", () => sounds.play("${sounds[0]?.name ?? "tick"}"));
\`\`\`

| File | What it is |
| --- | --- |
| \`recipes.ts\` | Every sound in numbers. Start here, and rename them after what they are for |
| \`synth.ts\` | Turns a recipe into samples. No browser needed |
| \`player.ts\` | Plays them in a page, with manners |
| \`board.ts\`, \`page.ts\`, \`sounds.html\` | The page where you hear, see and change them |
| \`export.ts\` | \`node export.ts\` writes WAV files, for an app on a phone |
| \`sounds.test.ts\` | \`node --test sounds.test.ts\` |

Node.js 22.18 or later runs these files as they are.

## Manners

- Nothing plays before somebody touched the page. Browsers want it so, and people too.
- Nothing plays in a tab that nobody sees.
- The same sound twice within 45 ms is one sound. Never more than eight at once, behind a limiter.
- \`sounds.muted = true\` is remembered. Give people a button for it.
- Never say something with a sound alone: some people have it off, and some cannot hear it.

## Before you ship

A tune that people know a product by can be protected, like a logo. Change its notes before you use it. Echoes, voices and music are not something a recipe can hold.
`;

export function writeSounds(spec: SoundSpec): LabFile[] {
  return [
    { path: "README.md", language: "markdown", content: readme(spec) },
    { path: "sounds.html", language: "html", content: boardPage(spec) },
    { path: "recipes.ts", language: "ts", content: recipesFile(spec, true) },
    ...KIT.map((name): LabFile => ({ path: `${name}.ts`, language: "ts", content: KITS[`sound/${name}.ts`].source })),
    { path: "sounds.test.ts", language: "ts", content: testFile },
    { path: "spec.json", language: "json", content: `${JSON.stringify(spec, null, 2)}\n` },
  ];
}
