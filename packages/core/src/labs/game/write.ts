import { bundle, inScript } from "../bundle.ts";
import { KITS } from "../kits.ts";
import { type LabFile, tsHeader } from "../lab.ts";
import { type Feel, feelOf, type GameSpec } from "./spec.ts";

const NOTES: Record<keyof Feel, string> = {
  jumpHeight: "The top of a full jump", riseMs: "The way up", fallMs: "The way down", shortest: "How high a tap goes, as a share of a full jump", maxFall: "The fastest fall, in heights a second",
  runSpeed: "Heights a second", startMs: "From standing to full speed", stopMs: "From full speed to standing", airControl: "How much of that works in the air",
  coyoteMs: "A press still counts this long after an edge", earlyMs: "A press counts this long before the ground", squash: "How much it flattens after a full jump", stretch: "How much it grows when it leaves the ground",
};
function feelFile(spec: GameSpec, types: boolean): string {
  const { jump, run, squash } = spec;
  const measured = new Set<keyof Feel>(["jumpHeight", "riseMs", "fallMs", ...(jump.shortest === null ? [] : ["shortest" as const]), ...(jump.maxFall === null ? [] : ["maxFall" as const]), ...(run ? ["runSpeed" as const] : []), ...(typeof run?.startMs === "number" ? ["startMs" as const] : []), ...(typeof run?.stopMs === "number" ? ["stopMs" as const] : []), ...(squash ? ["squash" as const, "stretch" as const] : [])]);
  const rows = (Object.entries(feelOf(spec)) as [keyof Feel, number][]).map(([name, value]) => `  /** ${NOTES[name]}. ${measured.has(name) ? "Measured" : "Ours: it was not seen"}. */\n  ${name}: ${value},`);
  return `${types ? tsHeader("All the feel of the game, in one place. Lengths are in heights of the character. Change a number: the street is built", "again to fit, and `clonelab verify` says what moved away from the measure.") : ""}export const FEEL = {\n${rows.join("\n")}\n};\n${types ? "export type Feel = typeof FEEL;\n" : ""}`;
}

const KIT = ["world", "level", "robot", "juice", "draw", "sound", "input", "main", "page", "serve"] as const;

const LETTERS = (title: string) => [...title].map((letter, i) => `<span aria-hidden="true" data-letter style="--i:${i}">${letter}</span>`).join("");

/** The whole game in one page: it opens from a disk, without a server, and asks nobody for anything. */
export function gamePage(spec: GameSpec): string {
  const modules = Object.fromEntries([...KIT.filter((name) => name !== "serve").map((name) => [`${name}.ts`, KITS[`game/${name}.ts`].js]), ["feel.ts", feelFile(spec, false)]]) as Record<string, string>;
  return KITS["game/game.html"].source
    .replace("<!-- letters -->", () => LETTERS(spec.title))
    .replace("/* game */", () => `\n(() => {\n${inScript(bundle(modules, "page.ts"))}\n})();\n`);
}

const testFile = (spec: GameSpec) => {
  const { jumpHeight } = feelOf(spec);
  return `${tsHeader("Run it with: node --test game.test.ts")}import assert from "node:assert/strict";
import { test } from "node:test";
import { FEEL } from "./feel.ts";
import { buildLevel } from "./level.ts";
import { play } from "./robot.ts";
import { newWorld, step } from "./world.ts";

test("a full jump goes as high as it was measured", () => {
  const level = buildLevel(FEEL);
  const world = newWorld(level);
  let top = 0;
  for (let i = 0; i < 600; i++) { step(world, { left: false, right: false, jump: i > 4 }, level, FEEL); top = Math.max(top, world.y); }
  assert.ok(Math.abs(top - ${jumpHeight}) < ${Math.max(0.02, jumpHeight * 0.03).toFixed(3)}, \`it went \${top}\`);
});

test("the street can be finished", () => {
  const level = buildLevel(FEEL);
  const { won, stuckAt } = play(newWorld(level), level, FEEL);
  assert.ok(won, \`the robot is stuck before \${stuckAt}\`);
});
`;
};

const readme = (spec: GameSpec) => {
  const { jumpHeight, riseMs, fallMs } = feelOf(spec);
  return `# ${spec.title}

A clean-room reconstruction by CloneLab: original code, MIT. Only the way of moving was measured. The street, the drawing and the sounds are original.

**Play it now:** open \`game.html\`. It is one file, without a server, a library, a picture or a sound file.

A full jump is ${jumpHeight} times as high as the character, ${riseMs} ms up and ${fallMs} ms down. The street is built for that jump.

| File | What it is |
| --- | --- |
| \`feel.ts\` | Every number of the feel, measured or not. Start here |
| \`world.ts\` | The rules: 120 steps a second, no screen and no chance, so each run can be played again |
| \`level.ts\` | The street. Each gap is a share of what the character can do |
| \`robot.ts\` | Plays the game to prove that it can be finished |
| \`juice.ts\` | Squash, camera, sparks, the short stop when a lamp is lit |
| \`draw.ts\` | The picture, in moonlight and in lamplight |
| \`sound.ts\` | Sounds made of waves and noise. Each lamp has its own note |
| \`input.ts\` | Keyboard, touch and gamepad |
| \`main.ts\`, \`page.ts\`, \`game.html\` | The clock, the panel and the page |
| \`game.test.ts\` | \`node --test game.test.ts\` |
| \`serve.ts\` | For work on it: \`node serve.ts\`, change a file, reload |

Node.js 22.18 or later runs these files as they are. \`game.html\` carries its own copy of the code. To ship your changes, give \`page.ts\` to the tool that already builds your site.

## Keys

Arrows or WASD to run. Space, up, W, Z or X to jump: hold it to jump higher. M draws the measured jump over the played one. Escape pauses, R starts again. Touch and gamepads work too.

## Good to know

- A press counts a little after an edge and a little before the ground. These two numbers cannot be seen in a recording, so they are ours.
- People who ask their system for less motion get no shake, no stop and no sparks.
- \`clonelab verify\` jumps, runs and falls with a watch in hand, sends the robot through the street, and opens the page in a browser.
`;
};

export function writeGame(spec: GameSpec): LabFile[] {
  return [
    { path: "README.md", language: "markdown", content: readme(spec) },
    { path: "game.html", language: "html", content: gamePage(spec) },
    { path: "feel.ts", language: "ts", content: feelFile(spec, true) },
    ...KIT.map((name): LabFile => ({ path: `${name}.ts`, language: "ts", content: KITS[`game/${name}.ts`].source })),
    { path: "game.test.ts", language: "ts", content: testFile(spec) },
    { path: "spec.json", language: "json", content: `${JSON.stringify(spec, null, 2)}\n` },
  ];
}
