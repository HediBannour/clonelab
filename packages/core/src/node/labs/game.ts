import type { Page } from "playwright-core";
import { demoTrace } from "../../labs/game/demo.ts";
import { gameLab } from "../../labs/game/index.ts";
import { measureFeel } from "../../labs/game/measure.ts";
import { readGame, readTrace } from "../../labs/game/read.ts";
import { type GameSpec, gameSpecSchema } from "../../labs/game/spec.ts";
import { checksOf, type Finding, findingsSchema, type Rule } from "../../labs/judge.ts";
import { KITS } from "../../labs/kits.ts";
import type { Reading } from "../../labs/lab.ts";
import { toResult } from "../../score.ts";
import { CloneLabError } from "../errors.ts";
import { ffmpegVersion, FFMPEG_INSTALL, probeVideo, readFrames, sniffAudio, sniffVideo } from "../ffmpeg.ts";
import type { CodeOnDisk } from "../study.ts";
import { followFigures } from "./figure.ts";
import type { NodeLab } from "./lab.ts";
import { showPage } from "./page.ts";
import { runProgram } from "./run.ts";

const FEEL: Rule[] = [
  { name: "Jump", outOf: 11, fix: "Put jumpHeight, riseMs and fallMs in feel.ts back to what was measured.", none: "No jump was measured" },
  { name: "Short press", outOf: 4, fix: "Let gravity grow when the button is let go early. The share is \"shortest\" in feel.ts.", none: "Nothing could be tried" },
  { name: "Run", outOf: 7, fix: "Put runSpeed, startMs and stopMs in feel.ts back to what was measured.", none: "No run was measured" },
  { name: "Long fall", outOf: 3, fix: "Limit the speed of a fall. The number is \"maxFall\" in feel.ts.", none: "No long fall was measured" },
];
const HANDS: Rule[] = [
  { name: "Late press", outOf: 8, fix: "Let a press count for about 90 ms after an edge, and not much longer.", none: "Nothing could be tried" },
  { name: "Early press", outOf: 7, fix: "Remember a press for about 110 ms, so it counts when the ground comes.", none: "Nothing could be tried" },
  { name: "One jump", outOf: 6, fix: "One press is one jump: it needs the ground and a new press.", none: "Nothing could be tried" },
  { name: "A fall costs little", outOf: 4, fix: "Go back to the last lamp after a fall, and keep what was lit.", none: "Nothing could be tried" },
];
const STEADY: Rule[] = [
  { name: "Every screen", outOf: 9, fix: "Advance the world in steps of the same length, whatever the screen does.", none: "Nothing could be tried" },
  { name: "After a pause", outOf: 4, fix: "Forget the time of a pause instead of playing it all at once.", none: "Nothing could be tried" },
  { name: "Nothing passes through", outOf: 6, fix: "Cut a fast step into small parts, and check the walls after each one.", none: "Nothing could be tried" },
  { name: "Same presses same game", outOf: 6, fix: "Keep chance and the clock out of world.ts.", none: "The robot did not finish, so nothing could be played again" },
];
const GAME: Rule[] = [
  { name: "Can be finished", outOf: 10, fix: "Bring back a gap or a step that is too large. The robot says where it is stuck.", none: "Nothing could be tried" },
  { name: "On screen", outOf: 6, fix: "Open the page and read the error in the console of the browser.", none: "There is no browser on this computer" },
  { name: "Keys", outOf: 5, fix: "Holding the right arrow has to run to the first lamp and light it.", none: "There is no browser on this computer" },
  { name: "Squash", outOf: 2, fix: "Flatten on landing by \"squash\" in feel.ts, then come back to rest.", none: "Nothing could be tried" },
  { name: "Calm", outOf: 2, fix: "Leave out shakes and sparks for people who asked for less motion.", none: "Nothing could be tried" },
];

/** Files that need a page or a server. The judge plays without them. */
const RULES = ["feel.ts", "world.ts", "level.ts", "robot.ts", "juice.ts"];
const LONGEST = 20;
/** Below this many analysed pixels, one pixel is too large a share of the character. */
const SMALL = 24;

/** Asks again and again from here: the page may not run code out of a text, so it cannot wait by itself. */
async function until(tab: Page, question: string, budgetMs: number): Promise<boolean> {
  for (const end = Date.now() + budgetMs; Date.now() < end; await tab.waitForTimeout(60)) if (await tab.evaluate(question)) return true;
  return false;
}

/** Opens the game like a person: is there a picture, and does it answer to the keys? */
async function lookAt({ files, untouched }: CodeOnDisk): Promise<Finding[]> {
  const html = files["game.html"];
  if (html === undefined) return [{ check: "On screen", about: "game.html", ok: false, detail: "game.html is gone" }];
  // Somebody changed a file: then the files are what counts, and not the copy that the page carries.
  const page = untouched ? html : html.replace(/<script id="game">[\s\S]*?<\/script>/, () => '<script type="module" src="./page.ts"></script>');
  const modules = Object.fromEntries(Object.entries(files).filter(([path]) => path.endsWith(".ts") && path !== "serve.ts" && !path.endsWith(".test.ts")));
  const lit = "Number.parseInt(document.querySelector('[data-lamps]')?.getAttribute('data-lamps') ?? '-1')";
  const shown = await showPage(page, modules, async (tab) => {
    const ready = await until(tab, `${lit} >= 0`, 8000);
    if (!ready) return { ready, colours: 0, reached: false };
    await tab.waitForTimeout(300);
    const colours = Number(await tab.evaluate(`(() => {
      const small = document.createElement("canvas"); small.width = 64; small.height = 36;
      const pen = small.getContext("2d"); const canvas = document.querySelector("canvas");
      if (!pen || !canvas || !canvas.width) return 0;
      pen.drawImage(canvas, 0, 0, 64, 36);
      const { data } = pen.getImageData(0, 0, 64, 36); const seen = new Set();
      for (let i = 0; i < data.length; i += 4) seen.add((data[i] >> 3) * 1024 + (data[i + 1] >> 3) * 32 + (data[i + 2] >> 3));
      return seen.size;
    })()`));
    await tab.locator("[data-do=play]").click({ timeout: 3000 }).catch(() => undefined);
    await tab.keyboard.down("ArrowRight");
    const reached = await until(tab, `document.querySelector('[data-mode]')?.getAttribute('data-mode') === 'play' && ${lit} >= 1`, 12_000);
    await tab.keyboard.up("ArrowRight");
    return { ready, colours, reached };
  });
  if (!shown) return [];
  const { result: { ready, colours, reached }, errors } = shown;
  return [
    { check: "On screen", about: "game.html", ok: ready && colours >= 12 && !errors.length, detail: errors.length ? errors[0] ?? "" : !ready ? "The page never starts" : colours < 12 ? "The picture is empty" : `It opens without an error and draws ${colours} shades` },
    { check: "Keys", about: "the right arrow", ok: reached, detail: reached ? "Holding the right arrow runs to the first lamp and lights it" : "Holding the right arrow does not light the first lamp" },
  ];
}

async function fromVideo(path: string, bytes: Uint8Array, label: string): Promise<Reading<GameSpec> | null> {
  const format = sniffAudio(bytes) ? null : sniffVideo(bytes);
  if (!format) return null;
  if (!await ffmpegVersion()) throw new CloneLabError("ffmpeg is needed to read a recording, and it is not installed.", FFMPEG_INSTALL);
  const info = await probeVideo(path, format);
  const clip = await readFrames(path, format, info, LONGEST);
  // Whoever goes up the most is the character. A coin that floats and a cloud that drifts go nowhere near as far.
  const [best, second] = followFigures(clip).flatMap((points) => {
    const feel = measureFeel(points);
    return feel ? [{ points, unit: feel.unit, climbed: feel.arcs.reduce((sum, arc) => sum + arc.height, 0) }] : [];
  }).sort((a, b) => b.climbed - a.climbed);
  if (!best) throw new CloneLabError("Nothing in this recording jumps in a clean curve.", "Record ten seconds where the view stands still: a few full jumps, one tap, and a run from standing to standing. Leave some room around the character.");
  return readGame(best.points, {
    label, from: "the recording",
    warnings: [
      ...(second && second.climbed > best.climbed * 0.6 ? ["Two things jump in this recording. The one that climbs the most was read. Record the character alone to be sure."] : []),
      ...(best.unit < SMALL ? ["The character is small in this recording, so its squash is only a rough reading. Bring the view closer if you can."] : []),
      ...(info.fps < 45 ? [`The recording has ${Math.round(info.fps)} pictures a second, so times are only right to about ${Math.round(500 / info.fps)} ms. 60 is better.`] : []),
      ...(info.durationMs > LONGEST * 1000 ? [`Only the first ${LONGEST} seconds were read.`] : []),
    ],
  });
}

export const nodeGameLab: NodeLab = {
  id: "game",
  lab: gameLab,
  takes: "a recording of a platform game where the view stands still (--as game), or the path of a character as JSON or CSV: t, x, y and h",

  read({ text, json, name, bytes, path }) {
    if (text === null) return path === null ? null : fromVideo(path, bytes, name);
    const points = readTrace(text, json);
    return points && readGame(points, { label: name, from: "the path" });
  },

  async verify({ id, study }, code) {
    const spec = gameSpecSchema.parse(study.spec);
    const needed = [...RULES, "game.html"].filter((path) => code.missing.includes(path));
    if (needed.length) throw new CloneLabError(`${needed.join(" and ")} cannot be found, so there is nothing to play.`, `Write it again: clonelab generate ${id}`);
    const scripts = Object.fromEntries(RULES.map((path) => [path, code.files[path] ?? ""]));
    const theirs = Object.fromEntries(RULES.map((path) => [`judge/${path}`, `export * from "../${path}";`]));
    const { jump, run, squash } = spec;
    const input = { height: jump.height, riseMs: jump.riseMs, fallMs: jump.fallMs, shortest: jump.shortest, maxFall: jump.maxFall, speed: run?.speed ?? null, startMs: run?.startMs ?? null, stopMs: run?.stopMs ?? null, squash: squash?.land ?? null };
    // Our own judge. The rules that it plays by are the ones in the folder.
    const [{ result }, seen] = await Promise.all([
      runProgram({ modules: { ...scripts, ...theirs, "judge/judge.ts": KITS["game/judge.ts"].source }, entry: "judge/judge.ts", input }, { untouched: code.untouched }),
      lookAt(code),
    ]);
    const findings = [...findingsSchema.parse(result), ...seen];
    return toResult({ id, file: "feel.ts", comparedWith: "source" }, [
      { id: "feel", label: "Feel", checks: checksOf(findings, FEEL) },
      { id: "hands", label: "Forgiveness", checks: checksOf(findings, HANDS) },
      { id: "steady", label: "Steadiness", checks: checksOf(findings, STEADY) },
      { id: "game", label: "Game", checks: checksOf(findings, GAME) },
    ]);
  },

  demo: () => { const text = demoTrace(); return { name: "pip.json", text, bytes: new TextEncoder().encode(text), json: JSON.parse(text) as unknown, path: null }; },
};
