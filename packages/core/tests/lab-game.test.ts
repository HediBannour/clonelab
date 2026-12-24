import { spawnSync } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { stripTypeScriptTypes } from "node:module";
import type { Browser, Page } from "playwright-core";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import judge from "../kits/game/judge.ts";
import { createPace, newJuice } from "../kits/game/juice.ts";
import { buildLevel, reach } from "../kits/game/level.ts";
import { play } from "../kits/game/robot.ts";
import { newWorld, step } from "../kits/game/world.ts";
import { demoTrace } from "../src/labs/game/demo.ts";
import { measureFeel, type Point } from "../src/labs/game/measure.ts";
import { readGame, readTrace } from "../src/labs/game/read.ts";
import { gameReport } from "../src/labs/game/report.ts";
import { feelOf, type GameSpec } from "../src/labs/game/spec.ts";
import { writeGame } from "../src/labs/game/write.ts";
import { ffmpegVersion, openBrowser, readLedger, studyDemo, studyFile, verifyStudy } from "../src/node/index.ts";
import { followFigures } from "../src/node/labs/figure.ts";
import { film, TRUTH } from "./helpers/film.ts";
import { strictErrors } from "./helpers/strict.ts";

const opened = await openBrowser();
const browser: Browser | null = opened.browser;
const hasFfmpeg = (await ffmpegVersion()) !== null;
let root: string;
beforeAll(async () => { root = await mkdtemp(join(tmpdir(), "clonelab-game-")); });
afterAll(async () => { await browser?.close(); await rm(root, { recursive: true, force: true }); });

const near = (value: number | null | undefined, wanted: number, share: number) => { expect(value).toBeGreaterThan(wanted * (1 - share)); expect(value).toBeLessThan(wanted * (1 + share)); };
const demo = () => { const points = readTrace(demoTrace(), JSON.parse(demoTrace())); const reading = points && readGame(points, { label: "pip.json", from: "the path" }); if (!reading) throw new Error("The demo has to be readable"); return reading; };
const codeOf = (spec: GameSpec) => Object.fromEntries(writeGame(spec).map(({ path, content }) => [path, content]));
const only = <Value>(value: Value | null | undefined): Value => { if (value === null || value === undefined) throw new Error("Nothing there"); return value; };

describe("reading a path", () => {
  const trace = (JSON.parse(demoTrace()) as { trace: { t: number; x: number; y: number; h: number }[] }).trace;
  it("finds the numbers that the demo was drawn with", () => {
    const { spec: { jump, run, squash } } = demo();
    near(jump.height, 2.8, 0.02); near(jump.riseMs, 360, 0.03); near(jump.fallMs, 270, 0.03); near(jump.shortest, 0.42, 0.05);
    near(run?.speed, 7.5, 0.02);
    expect(Math.abs((run?.startMs ?? 0) - 100)).toBeLessThan(26);
    expect(Math.abs((run?.stopMs ?? 0) - 80)).toBeLessThan(26);
    expect(Math.abs((squash?.land ?? 0) - 0.22)).toBeLessThan(0.04);
    expect(jump.seen).toBe(4);
  });
  const height = (source: string, json?: unknown) => measureFeel(only(readTrace(source, json)))?.height;
  it.each<[string, () => number | undefined]>([
    ["a list", () => height("", trace)],
    ["rows of four numbers", () => height("", trace.map(({ t, x, y, h }) => [t, x, y, h]))],
    ["milliseconds", () => height("", { frames: trace.map((one) => ({ ...one, t: one.t * 1000 })) })],
    ["y going up", () => height("", trace.map((one) => ({ ...one, y: 1000 - one.y })))],
    ["times that begin elsewhere, and out of order", () => height("", trace.map((one) => ({ ...one, t: one.t + 5000 })).reverse())],
    ["a table", () => height(`t,x,y,h\n${trace.map(({ t, x, y, h }) => `${t},${x},${y},${h}`).join("\n")}`)],
    ["a table with other words", () => height(`"height";"time";"y"\r\n${trace.map(({ t, y, h }) => `${h};${t};${y}`).join("\r\n")}`)],
  ])("reads %s", (_, read) => { near(read(), 2.8, 0.03); });
  it("says so when the size is not given, and rests on a guess", () => {
    const reading = only(readGame(only(readTrace("", trace.map(({ t, x, y }) => ({ t, x, y })))), { label: "x", from: "x" }));
    expect(reading.spec.sized).toBe(false);
    expect(reading.findings.claims.find(({ says }) => says.includes("real size was not given"))?.basis).toBe("assumed");
    expect(gameReport(reading.spec)).toContain("rest on a guess");
  });
  it.each<[string, unknown]>([["a recording of the network", { log: { entries: [] } }], ["a list of words", ["a", "b"]], ["a few points", trace.slice(0, 8)], ["numbers without a time", trace.map(({ x, y }) => ({ x, y }))], ["words in place of numbers", trace.map(() => ({ t: "soon", y: "high" }))], ["null", null]])("leaves %s to others", (_, json) => { expect(readTrace("", json)).toBeNull(); });
  it.each<[string, (t: number) => number]>([["somebody who stands still", () => 300], ["a lift", (t) => 300 - t * 20], ["noise", (t) => 300 + Math.sin(t * 977) * 4]])("finds no jump in %s", (_, y) => {
    expect(measureFeel(Array.from({ length: 300 }, (_unused, i): Point => ({ t: i / 60, x: 10, y: y(i / 60), h: 40 })))).toBeNull();
  });
});

describe("evidence", () => {
  const { findings } = demo();
  it("backs every claim with a jump that was seen, or calls it an assumption", () => {
    const known = new Set(findings.observations.map(({ id }) => id));
    for (const { basis, from } of findings.claims) { expect(basis === "assumed" || from.length > 0).toBe(true); expect(from.every((id) => known.has(id))).toBe(true); }
  });
  it("never says that it saw a button", () => {
    expect(findings.claims.filter(({ says }) => says.includes("press counts") || says.includes("press still counts")).map(({ basis }) => basis)).toEqual(["assumed", "assumed"]);
    expect(findings.unknowns.some(({ question }) => question.includes("before and after an edge"))).toBe(true);
  });
});

describe("recordings", () => {
  const climbed = ({ arcs }: NonNullable<ReturnType<typeof measureFeel>>) => arcs.reduce((sum, arc) => sum + arc.height, 0);
  const measured = (points: Point[][]) => points.map((one) => measureFeel(one)).filter((one) => one !== null);
  it("follows the character among a cloud and a coin that floats", () => {
    const [best] = measured(followFigures(film())).sort((a, b) => climbed(b) - climbed(a));
    near(best?.height, TRUTH.height, 0.03); near(best?.riseMs, TRUTH.riseMs, 0.04); near(best?.fallMs, TRUTH.fallMs, 0.05);
  });
  it("refuses a view that moves, and says what to record", () => {
    expect(() => followFigures(film({ scrolls: true }))).toThrow(/view moves/);
  });
  it.skipIf(!hasFfmpeg)("reads a real video at 60 and at 30 pictures a second", async () => {
    await Promise.all([60, 30].map(async (fps) => {
      const { frames, width, height } = film({ fps });
      const path = join(root, `jump-${fps}.mp4`);
      const made = spawnSync("ffmpeg", ["-y", "-loglevel", "error", "-f", "rawvideo", "-pix_fmt", "gray", "-s", `${width}x${height}`, "-r", String(fps), "-i", "pipe:0", "-c:v", "libx264", "-preset", "veryfast", "-crf", "24", "-pix_fmt", "yuv420p", path], { input: Buffer.concat(frames) });
      expect(made.status).toBe(0);
      const { study } = await studyFile(path, root, { as: "game" });
      const { jump, run } = study.spec as GameSpec;
      near(jump.height, TRUTH.height, 0.04); near(jump.riseMs, TRUTH.riseMs, 0.06); near(jump.fallMs, TRUTH.fallMs, 0.07); near(jump.shortest, TRUTH.short, 0.12); near(run?.speed, TRUTH.run, 0.04);
      expect(study.warnings.some((one) => one.includes("60 is better"))).toBe(fps === 30);
    }));
  });
  it.skipIf(!hasFfmpeg)("says what to record when nothing jumps", async () => {
    const { frames, width, height, fps } = film({ jumps: false, others: false });
    const path = join(root, "walk.mp4");
    spawnSync("ffmpeg", ["-y", "-loglevel", "error", "-f", "rawvideo", "-pix_fmt", "gray", "-s", `${width}x${height}`, "-r", String(fps), "-i", "pipe:0", "-c:v", "libx264", "-preset", "veryfast", "-pix_fmt", "yuv420p", path], { input: Buffer.concat(frames) });
    await expect(studyFile(path, root, { as: "game" })).rejects.toThrow(/jumps in a clean curve/);
  });
});

const FEELS: Record<string, Partial<ReturnType<typeof feelOf>>> = {
  "low and quick": { jumpHeight: 1.1, riseMs: 170, fallMs: 150, runSpeed: 4 }, "high and floating": { jumpHeight: 5, riseMs: 620, fallMs: 560, runSpeed: 8 },
  "very fast": { runSpeed: 16, startMs: 20, stopMs: 20 }, "slow and heavy": { jumpHeight: 1.6, riseMs: 260, fallMs: 170, runSpeed: 2.4, startMs: 420, stopMs: 380 },
};
describe("the rules", () => {
  const base = feelOf(demo().spec);
  it.each(Object.entries(FEELS))("build a street that a robot can finish: %s", (_, change) => {
    const feel = { ...base, ...change };
    const level = buildLevel(feel);
    const { won, presses } = play(newWorld(level), level, feel);
    expect(won).toBe(true);
    const again = newWorld(level);
    for (const buttons of presses) step(again, buttons, level, feel);
    expect(again.won).toBe(true);
  });
  it("build one for anything the panel allows", () => {
    let chance = 9;
    const pick = (low: number, high: number) => { chance = (chance * 16_807) % 2_147_483_647; return low + ((high - low) * chance) / 2_147_483_647; };
    const stuck = Array.from({ length: 20 }, () => ({ ...base, jumpHeight: pick(0.8, 6), riseMs: pick(120, 900), fallMs: pick(100, 900), shortest: pick(0.15, 0.9), runSpeed: pick(2, 16), startMs: pick(0, 500), stopMs: pick(0, 500), coyoteMs: pick(0, 200), earlyMs: pick(0, 200) }))
      .filter((feel) => { const level = buildLevel(feel); return !play(newWorld(level), level, feel).won; });
    expect(stuck).toEqual([]);
  });
  it("know how far a jump goes", () => {
    const level = { blocks: [{ x: -500, y: -5, w: 1000, h: 5 }], lamps: [], door: { x: 1e6, y: 0 }, start: { x: 0, y: 0 }, floor: -50, width: 1000 };
    const world = newWorld(level);
    for (let i = 0; i < 240; i++) step(world, { left: false, right: true, jump: false }, level, base);
    const from = world.x;
    let landed = false;
    for (let i = 0; i < 400 && !landed; i++) landed = step(world, { left: false, right: true, jump: true }, level, base).some(({ type }) => type === "land");
    near(world.x - from, reach(base), 0.03);
  });
  it("lower the detail of the picture only when that helps", () => {
    const run = (cost: (share: number) => number) => { let share = 1; const pace = createPace((next) => { share = next; }); for (let i = 0; i < 900; i++) pace(cost(share)); return share; };
    expect(run(() => 16.7)).toBe(1);
    expect(run(() => 33.3)).toBe(1);
    expect(run((share) => Math.max(16.7, 100 * share ** 2))).toBeLessThan(0.6);
  });
});

describe("the written game", () => {
  const reading = demo();
  const code = codeOf(reading.spec);
  it("is the same each time, compiles in a strict project and asks nobody for anything", () => {
    expect(codeOf(reading.spec)).toEqual(code);
    expect(strictErrors(Object.fromEntries(Object.entries(code).filter(([path]) => path.endsWith(".ts"))))).toEqual([]);
    expect(code["game.html"]).not.toMatch(/https?:\/\/(?!www\.w3\.org)/);
    expect(code["game.html"]).not.toContain("letters -->");
    for (const [path, text] of Object.entries(code)) if (/\.(?:ts|html)$/.test(path)) { expect(text).toContain("clean-room reconstruction"); expect(text).toContain("SPDX-License-Identifier: MIT"); }
  });
  it("says in feel.ts which numbers were measured and which are ours", () => {
    expect(code["feel.ts"]).toMatch(/The way up\. Measured\. \*\/\n\s+riseMs/);
    expect(code["feel.ts"]).toMatch(/after an edge\. Ours: it was not seen\. \*\/\n\s+coyoteMs/);
  });
  it("passes its own tests in Node", async () => {
    const folder = await mkdtemp(join(root, "own-"));
    await Promise.all([writeFile(join(folder, "package.json"), '{"type":"module"}'), ...Object.entries(code).map(([path, text]) => writeFile(join(folder, path), text))]);
    const { status, stdout } = spawnSync(process.execPath, ["--test", "game.test.ts"], { cwd: folder, encoding: "utf8", timeout: 30_000 });
    expect(stdout).toContain("pass 2");
    expect(status).toBe(0);
  });
});

describe.skipIf(!browser)("the verdict", () => {
  it("is 100 for what was written, in Node, with the claims settled in the ledger", async () => {
    const stored = await studyDemo("game", root);
    const { result } = await verifyStudy(stored);
    expect(result.categories.flatMap(({ checks }) => checks).filter(({ status }) => status === "fail" || status === "partly")).toEqual([]);
    expect(result.score).toBe(100);
    expect((await readLedger(stored.folder))?.ledger.claims.find(({ check }) => check === "Jump")?.proof?.result).toBe("holds");
  });

  // Each one breaks one thing that a hand would feel. The judge has to name it, and nothing else may hide it.
  const BROKEN: [what: string, file: string, from: string | RegExp, to: string, check: string][] = [
    ["a jump that is too high", "feel.ts", /jumpHeight: [\d.]+/, "jumpHeight: 3.6", "Jump"],
    ["a slower fall", "feel.ts", /fallMs: \d+/, "fallMs: 420", "Jump"],
    ["a run that is too slow", "feel.ts", /runSpeed: [\d.]+/, "runSpeed: 5", "Run"],
    ["a tap that jumps as high as a long press", "world.ts", "(world.rising ? 1 : 1 / feel.shortest)", "1", "Short press"],
    ["no time after an edge", "feel.ts", /coyoteMs: \d+/, "coyoteMs: 0", "Late press"],
    ["no press before the ground", "feel.ts", /earlyMs: \d+/, "earlyMs: 0", "Early press"],
    ["a jump in the air", "world.ts", "world.sinceGround <= feel.coyoteMs / 1000", "true", "One jump"],
    ["a world that follows the screen", "world.ts", "while (left >= STEP - 1e-9) { tick(); left -= STEP; }", "tick(); left = 0;", "Every screen"],
    ["a minute played at once", "world.ts", "Math.min(most, Math.max(0, seconds))", "seconds", "After a pause"],
    ["floors that a long fall gets through", "world.ts", "before >= top - SKIN && world.y < top", "world.y > top - 0.03 && world.y < top", "Nothing passes through"],
    ["chance in the rules", "world.ts", "world.time += STEP;", "world.time += STEP; world.x += (Math.random() - 0.5) * 0.02;", "Same presses same game"],
    ["a gap nobody can cross", "level.ts", "far: 0.72, up: 0", "far: 1.6, up: 0", "Can be finished"],
    ["a fall that starts over", "world.ts", "...world.back, vx: 0", "...level.start, vx: 0", "A fall costs little"],
    ["a shake for people who asked for none", "juice.ts", "if (!calm) juice.shake", "juice.shake", "Calm"],
    ["a squash that never ends", "juice.ts", "juice.tall += juice.tallSpeed * STEP;", "", "Squash"],
    ["a page that breaks", "main.ts", 'go("title");\n', 'go("title"); throw new Error("broken");\n', "On screen"],
    ["keys that do nothing", "input.ts", "held.set(event.code, button);", "", "Keys"],
  ];
  it("names what somebody broke", async () => {
    const wrong: string[] = [];
    const left = [...BROKEN];
    // Two at a time, each in a study of its own. Each one opens a browser and plays.
    await Promise.all(Array.from({ length: 2 }, async () => {
     const stored = await studyDemo("game", root);
     const code = join(stored.folder, "code");
     for (let next = left.pop(); next; next = left.pop()) {
      const [what, file, from, to, check] = next;
      const text = await readFile(join(code, file), "utf8");
      const broken = text.replace(from, () => to);
      if (broken === text) { wrong.push(`${what}: nothing changed`); continue; }
      await writeFile(join(code, file), broken);
      const { result } = await verifyStudy(stored);
      await writeFile(join(code, file), text);
      const found = result.categories.flatMap(({ checks }) => checks).find(({ name }) => name === check);
      if (found?.status !== "fail" && found?.status !== "partly") wrong.push(`${what}: ${check} is ${found?.status} (${found?.detail})`);
     }
    }));
    expect(wrong).toEqual([]);
  }, 400_000);

  it("does not run changed files outside a browser", async () => {
    const stored = await studyDemo("game", root);
    const path = join(stored.folder, "code", "world.ts");
    await writeFile(path, `${await readFile(path, "utf8")}\nif (typeof process !== "undefined") throw new Error("It ran in Node");\n`);
    expect((await verifyStudy(stored)).result.score).toBe(100);
  });
});

describe("the judge", () => {
  const { jump, run, squash } = demo().spec;
  it("is steady: the numbers of another game do not pass", () => {
    const other = { height: jump.height * 1.3, riseMs: jump.riseMs * 1.3, fallMs: jump.fallMs, shortest: null, maxFall: 9, speed: (run?.speed ?? 1) * 1.5, startMs: null, stopMs: null, squash: squash?.land ?? null };
    // The stand-in of feel.ts is close to the demo, so it stands for a game with other numbers here.
    const failed = new Set(judge(other).filter(({ ok }) => !ok).map(({ check }) => check));
    expect([...failed].sort()).toEqual(expect.arrayContaining(["Jump", "Long fall", "Run"]));
  });
});

describe.skipIf(!browser)("the page", () => {
  const files = codeOf(demo().spec);
  /** One lamp and a door on a flat street, to see the end of the game without a long run. */
  const SHORT = 'import type { Feel } from "./feel.ts";\nimport type { Level } from "./world.ts";\nexport const reach = (feel: Feel) => feel.runSpeed;\nexport const buildLevel = (_feel: Feel): Level => ({ blocks: [{ x: -6, y: -40, w: 40, h: 40 }], lamps: [{ x: 3, y: 0 }], door: { x: 6, y: 0 }, start: { x: 0, y: 0 }, floor: -9, width: 34 });\n';
  async function open(options: Parameters<Browser["newPage"]>[0] = {}, short = false): Promise<{ page: Page; errors: string[] }> {
    const page = await only(browser).newPage({ viewport: { width: 900, height: 560 }, ...options });
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await page.route("**/*", (route) => {
      const path = new URL(route.request().url()).pathname.slice(1);
      if (!path) return route.fulfill({ contentType: "text/html", body: short ? only(files["game.html"]).replace(/<script id="game">[\s\S]*?<\/script>/, () => '<script type="module" src="/page.ts"></script>') : only(files["game.html"]) });
      const text = path === "level.ts" && short ? SHORT : files[path];
      return text === undefined ? route.abort() : route.fulfill({ contentType: "text/javascript", body: stripTypeScriptTypes(text) });
    });
    await page.goto("https://game.invalid/");
    return { page, errors };
  }
  const mode = (page: Page) => page.locator("[data-game]").getAttribute("data-mode");
  const lamps = (page: Page) => page.locator("[data-lamps]").getAttribute("data-lamps");

  it("shows a robot behind the title, starts, pauses, goes on and ends", async () => {
    const { page, errors } = await open({}, true);
    await expect.poll(() => lamps(page), { timeout: 8000 }).toBe("1/1");
    expect(await page.locator("h1 [data-on]").count()).toBe(11);
    await page.keyboard.press("ArrowRight");
    await expect.poll(() => mode(page)).toBe("play");
    await page.keyboard.press("Escape");
    expect(await mode(page)).toBe("pause");
    expect(await page.evaluate(() => document.activeElement?.getAttribute("data-do"))).toBe("resume");
    await page.keyboard.press("Enter");
    expect(await mode(page)).toBe("play");
    await page.keyboard.down("ArrowRight");
    await expect.poll(() => mode(page), { timeout: 8000 }).toBe("won");
    await page.keyboard.up("ArrowRight");
    expect(await page.locator("[data-over]").innerText()).toMatch(/The street is awake\s+[\d.]+ seconds, without a fall/);
    expect(await page.evaluate(() => document.activeElement?.getAttribute("data-do"))).toBe("again");
    await page.keyboard.press("Enter");
    expect(await mode(page)).toBe("play");
    expect(await lamps(page)).toBe("0/1");
    expect(errors).toEqual([]);
    await page.close();
  });

  it("lets the feel change while playing, and gives it back", async () => {
    const { page, errors } = await open();
    await page.getByRole("button", { name: "Play", exact: true }).click();
    await page.getByRole("button", { name: "Change the feel" }).click();
    const slider = page.getByRole("slider", { name: /Jump height/ });
    const before = await slider.inputValue();
    await slider.focus();
    // The arrows belong to the slider here, and not to the game.
    for (let i = 0; i < 10; i++) await page.keyboard.press("ArrowRight");
    expect(Number(await slider.inputValue())).toBeGreaterThan(Number(before));
    expect(await page.locator("[data-clock]").innerText()).toBe("0.0");
    await expect.poll(() => page.locator("[data-verdict]").innerText(), { timeout: 10_000 }).toMatch(/A robot lights every lamp and gets home in [\d.]+ s/);
    await page.getByRole("button", { name: "As measured" }).click();
    expect(await slider.inputValue()).toBe(before);
    expect(await page.locator("[data-changed]").count()).toBe(0);
    expect(errors).toEqual([]);
    await page.close();
  });

  it("can be played with a thumb on a small screen", async () => {
    const { page, errors } = await open({ viewport: { width: 360, height: 640 }, hasTouch: true, isMobile: true });
    await page.getByRole("button", { name: "Play", exact: true }).tap();
    const pad = only(await page.locator("[data-press=right]").boundingBox());
    expect(Math.min(pad.width, pad.height)).toBeGreaterThanOrEqual(44);
    const hand = await page.context().newCDPSession(page);
    await hand.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: pad.x + 20, y: pad.y + 20 }] });
    await expect.poll(() => lamps(page), { timeout: 10_000 }).toMatch(/^[1-9]/);
    await hand.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0);
    expect(errors).toEqual([]);
    await page.close();
  });
});

it("keeps a scarf and sparks out of the rules", () => {
  // The picture may read the world. If it wrote to it, a replay would not be the same with and without it.
  const level = buildLevel(feelOf(demo().spec));
  const world = Object.freeze(newWorld(level));
  expect(newJuice(world).lit).toEqual(level.lamps.map(() => -1));
});
