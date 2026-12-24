import { spawnSync } from "node:child_process";
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { stripTypeScriptTypes } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Browser, Page } from "playwright-core";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { apart, listen } from "../kits/sound/listen.ts";
import { createPlayer } from "../kits/sound/player.ts";
import { change, type Recipe, render, wav } from "../kits/sound/synth.ts";
import { demoSounds } from "../src/labs/sound/demo.ts";
import { noteName, readSounds } from "../src/labs/sound/read.ts";
import { soundReport } from "../src/labs/sound/report.ts";
import type { SoundSpec } from "../src/labs/sound/spec.ts";
import { readWav } from "../src/labs/sound/wave.ts";
import { writeSounds } from "../src/labs/sound/write.ts";
import { ffmpegVersion, openBrowser, readLedger, studyDemo, studyFile, verifyStudy } from "../src/node/index.ts";
import { strictErrors } from "./helpers/strict.ts";

const opened = await openBrowser();
const browser: Browser | null = opened.browser;
const hasFfmpeg = (await ffmpegVersion()) !== null;
let root: string;
beforeAll(async () => { root = await mkdtemp(join(tmpdir(), "clonelab-sound-")); });
afterAll(async () => { await browser?.close(); await rm(root, { recursive: true, force: true }); });

const RATE = 48_000;
const only = <Value>(value: Value | null | undefined): Value => { if (value === null || value === undefined) throw new Error("Nothing there"); return value; };
const near = (value: number | undefined, wanted: number, share: number) => { expect(value).toBeGreaterThan(wanted * (1 - share)); expect(value).toBeLessThan(wanted * (1 + share)); };
const wave = only(readWav(demoSounds()));
const reading = only(readSounds(wave.samples, wave.rate, { label: "pebble.wav" }));
const codeOf = (spec: SoundSpec) => Object.fromEntries(writeSounds(spec).map(({ path, content }) => [path, content]));
const TURN = 2 * Math.PI;
/** Samples of a formula, with silence before and after. */
const tape = (seconds: number, at: (t: number) => number, rate = RATE) => Float32Array.from({ length: Math.round((seconds + 0.3) * rate) }, (_, i) => { const t = i / rate - 0.1; return t < 0 || t > seconds ? 0 : at(t); });

describe("reading a WAV file", () => {
  const samples = [0, 0.5, -0.5, 0.25];
  /** One channel of silence next to the samples, so that the middle of the two is half. */
  function file(kind: number, bits: number, put: (view: DataView, at: number, value: number) => void, { channels = 1, long = false } = {}): Uint8Array {
    const wide = bits / 8;
    const head = long ? 40 : 16;
    const bytes = new Uint8Array(28 + head + samples.length * wide * channels);
    const view = new DataView(bytes.buffer);
    const word = (at: number, text: string) => { bytes.set(new TextEncoder().encode(text), at); };
    word(0, "RIFF"); view.setUint32(4, bytes.length - 8, true); word(8, "WAVE"); word(12, "fmt "); view.setUint32(16, head, true);
    view.setUint16(20, long ? 0xfffe : kind, true); view.setUint16(22, channels, true); view.setUint32(24, RATE, true); view.setUint16(34, bits, true);
    if (long) view.setUint16(44, kind, true);
    word(20 + head, "data"); view.setUint32(24 + head, 0xffffffff, true);
    for (const [i, value] of samples.entries()) for (let c = 0; c < channels; c++) put(view, 28 + head + (i * channels + c) * wide, c ? 0 : value);
    return bytes;
  }
  it.each<[string, Uint8Array, number]>([
    ["8 bits", file(1, 8, (view, at, value) => { view.setUint8(at, 128 + value * 128); }), 1],
    ["16 bits, two channels", file(1, 16, (view, at, value) => { view.setInt16(at, value * 32_768, true); }, { channels: 2 }), 0.5],
    ["24 bits, long header", file(1, 24, (view, at, value) => { const n = value * 8_388_608; view.setUint8(at, n & 255); view.setUint8(at + 1, (n >> 8) & 255); view.setInt8(at + 2, n >> 16); }, { long: true }), 1],
    ["32 bits", file(1, 32, (view, at, value) => { view.setInt32(at, value * 2_147_483_648, true); }), 1],
    ["decimal numbers", file(3, 32, (view, at, value) => { view.setFloat32(at, value, true); }), 1],
    ["long decimal numbers", file(3, 64, (view, at, value) => { view.setFloat64(at, value, true); }), 1],
  ])("of %s, with a length that is wrong", (_, bytes, share) => {
    const read = only(readWav(bytes));
    expect([...read.samples].map((one) => Number(one.toFixed(3)))).toEqual(samples.map((one) => one * share));
  });
  it("gives null for anything else, and for a file that is cut", () => {
    const demo = demoSounds();
    expect(readWav(new TextEncoder().encode("RIFF, but only the word, and then some text that is long enough"))).toBeNull();
    expect(readWav(demo.subarray(0, 30))).toBeNull();
    expect(readWav(demo.subarray(0, 41 * 1024))?.samples.length).toBe((41 * 1024 - 44) / 2);
    const strange = demo.slice(); new DataView(strange.buffer).setUint16(20, 85, true);
    expect(readWav(strange)).toBeNull();
  });
});

describe("listening", () => {
  it("finds the notes that the demo was made of", () => {
    const { sounds } = reading.spec;
    expect(sounds.map(({ name }) => name)).toEqual(["tick", "rise", "chime", "beep", "breath", "bell"]);
    const notes = Object.fromEntries(sounds.map(({ name, heard }) => [name, heard.notes]));
    near(notes.tick?.[0]?.to, 1740, 0.01);
    near(notes.rise?.[0]?.from, 420, 0.03); near(notes.rise?.[0]?.to, 735, 0.01);
    expect(notes.chime?.map(({ to }) => noteName(to))).toEqual(["A5", "D5", "A6"]);
    near(notes.chime?.[0]?.at, 110, 0.06);
    // 60 decibels take 6.9 times as long as the formula says.
    near(notes.chime?.[0]?.decayMs, 170 * 6.9, 0.05); near(notes.chime?.[1]?.decayMs, 130 * 6.9, 0.05);
    near(notes.beep?.[0]?.to, 196, 0.01); near(notes.beep?.[0]?.holdMs, 190, 0.12);
    expect(notes.bell?.map(({ to }) => Math.round(to / 10))).toEqual([70, 193, 377]);
    expect(notes.breath).toEqual([]);
    expect(sounds[4]?.heard.breath).toBeGreaterThan(0.9);
    for (const { heard } of sounds.filter(({ name }) => name !== "breath")) expect(heard.breath).toBeLessThan(0.02);
  });
  it("writes recipes that sound like it, by the numbers", () => {
    for (const { name, away, heard } of reading.spec.sounds) expect(away, name).toBeLessThan(heard.breath > 0.5 ? 6 : 3.5);
  });
  it.each([16_000, 22_050, 44_100, 96_000])("hears the same in a recording of %i samples each second", (rate) => {
    const heard = only(readSounds(tape(0.6, (t) => 0.4 * Math.sin(TURN * 660 * t) * Math.exp(-t / 0.12), rate), rate, { label: "x" })).spec.sounds[0];
    near(heard?.heard.notes[0]?.to, 660, 0.01); near(heard?.heard.notes[0]?.decayMs, 120 * 6.9, 0.08);
    expect(heard?.away).toBeLessThan(2);
  });
  it("hears through the hum of a microphone", () => {
    let chance = 5;
    const hum = () => { chance = (chance * 16_807) % 2_147_483_647; return (chance / 1_073_741_823.5 - 1) * 0.0015; };
    const samples = tape(0.5, (t) => 0.4 * Math.sin(TURN * 880 * t) * Math.exp(-t / 0.08)).map((one) => one + hum());
    const { sounds } = only(readSounds(samples, RATE, { label: "x" })).spec;
    expect(sounds.length).toBe(1);
    near(sounds[0]?.heard.notes[0]?.to, 880, 0.01);
  });
  it("finds nothing in silence", () => {
    expect(readSounds(new Float32Array(RATE), RATE, { label: "x" })).toBeNull();
    expect(readSounds(new Float32Array(0), RATE, { label: "x" })).toBeNull();
  });
  it("leaves out what no recipe can hold, and says so", () => {
    // Something like a voice: many notes that tremble together, and three syllables.
    const voice = tape(1.2, (t) => { let sum = 0; const turn = 130 * t + 3 * Math.sin(TURN * 5.5 * t); for (let k = 1; k < 22; k++) sum += Math.sin(TURN * turn * k) * Math.exp(-(((k * 130 - 600 - 500 * Math.sin(TURN * 2.3 * t)) / 260) ** 2)); return sum * 0.12 * Math.abs(Math.sin(TURN * 1.25 * t)); });
    const both = new Float32Array(voice.length + wave.samples.length);
    both.set(voice); both.set(wave.samples, voice.length);
    const read = readSounds(both, RATE, { label: "x" });
    const first = only(read).spec.sounds[0];
    // It is either left out or it carries an open question. It is never sold as understood.
    if (first && first.from < 1.3) expect(only(read).findings.unknowns.some(({ question }) => question.includes(`"${first.name}"`))).toBe(true);
    else { expect(only(read).spec.counts.skipped).toBe(1); expect(only(read).warnings.join(" ")).toContain("left out"); }
  });
  it("warns about a little tune", () => {
    const tune = tape(0.9, (t) => [523, 659, 784].reduce((sum, pitch, i) => sum + (t < i * 0.12 ? 0 : 0.2 * Math.sin(TURN * pitch * t) * Math.exp(-(t - i * 0.12) / 0.15)), 0));
    expect(only(readSounds(tune, RATE, { label: "x" })).warnings.join(" ")).toContain("can be protected");
    expect(reading.warnings).toEqual([]);
  });
});

describe("evidence", () => {
  it("ties every claim to a place in the recording, or calls it an assumption", () => {
    const { claims, observations } = reading.findings;
    for (const { basis, from } of claims) if (basis === "assumed") expect(from).toEqual([]); else expect(from.length).toBeGreaterThan(0);
    for (const { where } of observations) expect(where).toMatch(/the recording, [\d.]+ to [\d.]+ s/);
    expect(reading.findings.unknowns[0]?.question).toContain("What does each sound mean?");
  });
  it("keeps no sample: the picture is too coarse to be played", () => {
    const { picture } = only(reading.spec.sounds[2]).heard;
    expect(picture.length).toBeLessThanOrEqual(28);
    expect(picture[0]?.length).toBe(20);
    expect(soundReport(reading.spec)).toContain("No sample of the recording was kept");
  });
});

describe("recipes", () => {
  const recipe: Recipe = { ms: 300, layers: [{ kind: "tone", at: 0, from: 440, to: 440, glideMs: 0, attackMs: 2, holdMs: 0, decayMs: 600, level: 0.4 }, { kind: "tone", at: 0, from: 1760, to: 1760, glideMs: 0, attackMs: 2, holdMs: 0, decayMs: 600, level: 0.2 }] };
  const heard = (one: Recipe) => listen(render(one, RATE), RATE);
  it("can be made higher, longer, duller and softer", () => {
    near(heard(change(recipe, { pitch: 1.5 })).tracks[0]?.to, 660, 0.01);
    near(heard(change(recipe, { length: 2 })).ms, 600, 0.01);
    const share = (one: Recipe) => { const { tracks } = heard(one); return only(tracks.find(({ to }) => to > 1000)).level / only(tracks.find(({ to }) => to < 1000)).level; };
    near(share(change(recipe, { bright: 0.5 })), share(recipe) * 0.25, 0.1);
    near(heard(change(recipe, { level: 0.5 })).peak, heard(recipe).peak / 2, 0.02);
    expect(change(recipe, {})).toEqual(recipe);
  });
  it("are far apart when they sound different, and close when they do not", () => {
    const [a, b, c] = [heard(recipe).picture, heard(change(recipe, { pitch: 2 })).picture, heard(change(recipe, { pitch: 1.004 })).picture];
    expect(apart(a, a)).toBe(0);
    expect(apart(a, c)).toBeLessThan(1);
    expect(apart(a, b)).toBeGreaterThan(8);
  });
});

describe("the written sounds", () => {
  const code = codeOf(reading.spec);
  it("are the same each time, compile in a strict project and ask nobody for anything", () => {
    expect(codeOf(reading.spec)).toEqual(code);
    expect(strictErrors(Object.fromEntries(Object.entries(code).filter(([path]) => path.endsWith(".ts"))))).toEqual([]);
    expect(code["sounds.html"]).not.toMatch(/https?:\/\//);
    expect(code["sounds.html"]).toContain("Six sounds, not one audio file");
    for (const [path, text] of Object.entries(code)) if (/\.(?:ts|html)$/.test(path)) { expect(text).toContain("clean-room reconstruction"); expect(text).toContain("SPDX-License-Identifier: MIT"); }
    expect(code["README.md"]).toContain("can be protected, like a logo");
  });
  it("pass their own tests, and become files for an app", async () => {
    const folder = await mkdtemp(join(root, "own-"));
    await Promise.all([writeFile(join(folder, "package.json"), '{"type":"module"}'), ...Object.entries(code).map(([path, text]) => writeFile(join(folder, path), text))]);
    const own = spawnSync(process.execPath, ["--test", "sounds.test.ts"], { cwd: folder, encoding: "utf8", timeout: 30_000 });
    expect(own.stdout).toContain("pass 6");
    expect(own.status).toBe(0);
    expect(spawnSync(process.execPath, ["export.ts", "out"], { cwd: folder, encoding: "utf8", timeout: 30_000 }).status).toBe(0);
    expect((await readdir(join(folder, "out"))).sort()).toEqual(["beep.wav", "bell.wav", "breath.wav", "chime.wav", "rise.wav", "tick.wav"]);
    const bell = only(readWav(await readFile(join(folder, "out", "bell.wav"))));
    near(listen(bell.samples, bell.rate).tracks[0]?.to, 698.5, 0.01);
  });
});

describe.skipIf(!hasFfmpeg)("other kinds of files", () => {
  const run = (args: string[]) => { const { status, stderr } = spawnSync("ffmpeg", ["-hide_banner", "-loglevel", "error", "-y", ...args], { encoding: "utf8", timeout: 40_000 }); if (status !== 0) throw new Error(stderr); };
  it.each([["mp3", ["-ar", "44100", "-b:a", "192k"]], ["ogg", ["-c:a", "libvorbis"]], ["flac", ["-ar", "96000"]], ["m4a", ["-c:a", "aac", "-b:a", "192k"]]])("reads %s", async (kind, how) => {
    const folder = await mkdtemp(join(root, "kind-"));
    await writeFile(join(folder, "in.wav"), demoSounds());
    const path = join(folder, `sounds.${kind}`);
    run(["-i", join(folder, "in.wav"), ...how, path]);
    const { study } = await studyFile(path, folder);
    expect(study.lab).toBe("sound");
    const { sounds } = study.spec as SoundSpec;
    expect(sounds.map(({ name }) => name)).toEqual(["tick", "rise", "chime", "beep", "breath", "bell"]);
    near(sounds[2]?.heard.notes[0]?.to, 880, 0.01);
  });
  it("reads the sound of a video when it is asked to, and says so when there is none", async () => {
    const folder = await mkdtemp(join(root, "video-"));
    await writeFile(join(folder, "in.wav"), demoSounds());
    run(["-f", "lavfi", "-i", "color=c=black:s=64x64:r=10:d=5", "-i", join(folder, "in.wav"), "-c:a", "aac", "-shortest", join(folder, "with.mp4")]);
    run(["-f", "lavfi", "-i", "color=c=black:s=64x64:r=10:d=1", join(folder, "without.mp4")]);
    const { study } = await studyFile(join(folder, "with.mp4"), folder, { as: "sound" });
    expect((study.spec as SoundSpec).sounds.length).toBeGreaterThanOrEqual(5);
    await expect(studyFile(join(folder, "without.mp4"), folder, { as: "sound" })).rejects.toThrow(/no sound/);
  });
});

describe.skipIf(!browser)("the verdict", () => {
  it("is 100 for what was written, in Node, with the claims settled in the ledger", async () => {
    const stored = await studyDemo("sound", root);
    const { result } = await verifyStudy(stored);
    expect(result.categories.flatMap(({ checks }) => checks).filter(({ status }) => status === "fail" || status === "partly")).toEqual([]);
    expect(result.categories.map(({ checks }) => checks.reduce((sum, { outOf }) => sum + outOf, 0))).toEqual([25, 25, 25, 25]);
    expect(result.score).toBe(100);
    const claims = only(await readLedger(stored.folder)).ledger.claims;
    expect(claims.filter(({ check }) => check).every(({ proof }) => proof?.result === "holds")).toBe(true);
  });

  it("is still 100 when the sounds got better names", async () => {
    const stored = await studyDemo("sound", root);
    const path = join(stored.folder, "code", "recipes.ts");
    await writeFile(path, (await readFile(path, "utf8")).replace("  tick: {", "  press: {").replace("  bell: {", "  sent: {").replace("  chime: {", "  opened: {"));
    const { result } = await verifyStudy(stored);
    expect(result.score).toBe(100);
    expect(JSON.stringify(result)).toContain("press (tick)");
  });

  const BROKEN: [what: string, file: string, from: string | RegExp, to: string, check: string][] = [
    ["a note one semitone higher", "recipes.ts", /from: 698[\d.]*, to: 698[\d.]*/, "from: 740, to: 740", "Notes"],
    ["a slide that is gone", "recipes.ts", /from: 4\d\d(?:\.\d+)?, to: (7\d\d(?:\.\d+)?), glideMs: [\d.]+/, "from: 734, to: 734, glideMs: 0", "Slides"],
    ["a bell that stops at once", "recipes.ts", /decayMs: 12\d\d(?:\.\d+)?/, "decayMs: 300", "Fade"],
    ["breath over a clean note", "recipes.ts", /( {2}bell: \{ ms: [\d.]+, layers: \[)/, '  bell: { ms: 670, layers: [\n    { kind: "breath", at: 0, low: 200, high: 8000, attackMs: 2, holdMs: 200, decayMs: 900, level: 0.2 },', "Breath"],
    ["a click that starts softly", "recipes.ts", /( {2}tick:[^\n]*\n[^\n]*attackMs: )[\d.]+/, "  tick: { ms: 60, layers: [\n    { kind: \"tone\", at: 0, from: 1740, to: 1740, glideMs: 0, attackMs: 25", "Start"],
    ["a beep that is half as long", "recipes.ts", /holdMs: 1[5-9]\d(?:\.\d+)?/, "holdMs: 70", "Length"],
    ["one sound under the name of another", "recipes.ts", / {2}bell: (\{[\s\S]*?\n {2}\] \})/, '  bell: { ms: 300, layers: [{ kind: "tone", at: 0, from: 300, to: 300, glideMs: 0, attackMs: 2, holdMs: 0, decayMs: 900, level: 0.3 }] }', "Likeness"],
    ["everything four times softer", "synth.ts", /const fade = /, "for (let i = 0; i < out.length; i++) out[i] = (out[i] ?? 0) / 4;\n  const fade = ", "Loudness"],
    ["chance in the samples", "synth.ts", /const fade = /, "for (let i = 0; i < out.length; i++) out[i] = (out[i] ?? 0) * (1 - Math.random() * 0.01);\n  const fade = ", "Same each time"],
    ["a sound that is too loud", "synth.ts", /const fade = /, "for (let i = 0; i < out.length; i++) out[i] = (out[i] ?? 0) * 5;\n  const fade = ", "No crackle"],
    ["no limiter", "player.ts", "const soft = context.createDynamicsCompressor();", "const soft = { ...context.createGain(), threshold: { value: 0 }, ratio: { value: 0 }, attack: { value: 0 }, release: { value: 0 } } as unknown as DynamicsCompressorNode;", "Limiter"],
    ["a sound before a touch", "player.ts", "if (muted || loud <= 0 || !context || !out ||", "if (!context) wake();\n      if (muted || loud <= 0 || !context || !out ||", "Before a touch"],
    ["a mute that does nothing", "player.ts", "if (muted || loud <= 0 ||", "if (loud <= 0 ||", "Mute"],
    ["twenty sounds for one finger", "player.ts", "const APART = 0.045;", "const APART = 0;", "Not too often"],
  ];
  it("names what somebody broke", async () => {
    const wrong: string[] = [];
    const left = [...BROKEN];
    await Promise.all(Array.from({ length: 4 }, async (_, lane) => {
      const own = join(root, `lane-${lane}`);
      await mkdir(own);
      const stored = await studyDemo("sound", own);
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
  });
});

describe("the player", () => {
  it("does not break a computer without a sound card", () => {
    const player = createPlayer({ a: { ms: 10, layers: [] } }, { remember: null, context: () => { throw new Error("No device"); } });
    player.wake();
    expect(player.play("a")).toBe(false);
    player.close();
  });
});

describe.skipIf(!browser)("the board", () => {
  const files = codeOf(reading.spec);
  async function open(options: Parameters<Browser["newPage"]>[0] = {}): Promise<{ page: Page; errors: string[] }> {
    const page = await only(browser).newPage({ viewport: { width: 1100, height: 800 }, ...options });
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await page.route("**/*", (route) => {
      const path = new URL(route.request().url()).pathname.slice(1);
      if (!path) return route.fulfill({ contentType: "text/html", body: only(files["sounds.html"]) });
      const text = files[path];
      return text === undefined ? route.abort() : route.fulfill({ contentType: "text/javascript", body: stripTypeScriptTypes(text) });
    });
    // Counts what reaches the sound card.
    await page.addInitScript(() => { const { start } = AudioBufferSourceNode.prototype; Object.assign(window, { heard: 0 }); AudioBufferSourceNode.prototype.start = function (...when) { (window as unknown as { heard: number }).heard++; start.apply(this, when); }; });
    await page.goto("https://sound.invalid/");
    return { page, errors };
  }
  const heard = (page: Page) => page.evaluate(() => (window as unknown as { heard: number }).heard);

  it("plays by mouse and by key, and nothing before", async () => {
    const { page, errors } = await open();
    expect(await heard(page)).toBe(0);
    await page.getByRole("button", { name: "bell" }).click();
    expect(await heard(page)).toBe(1);
    expect(await page.locator("[data-name]").innerText()).toBe("bell");
    await page.waitForTimeout(80);
    await page.keyboard.press("3");
    expect(await heard(page)).toBe(2);
    expect(await page.getByRole("button", { name: "chime" }).getAttribute("aria-pressed")).toBe("true");
    expect(await page.getByRole("rowheader").allInnerTexts()).toEqual(["A5", "D5", "A6"]);
    expect(errors).toEqual([]);
    await page.close();
  });

  it("changes a sound, gives it back, and saves it as a file", async () => {
    const { page, errors } = await open();
    await page.getByRole("button", { name: "bell" }).click();
    const pitch = page.getByRole("slider", { name: /Pitch/ });
    await pitch.fill("12");
    expect(await pitch.getAttribute("aria-valuetext")).toBe("+12 semitones");
    expect((await page.getByRole("rowheader").allInnerTexts())[0]).toBe("F6");
    const saving = page.waitForEvent("download");
    await page.getByRole("button", { name: "Save WAV" }).click();
    const download = await saving;
    expect(download.suggestedFilename()).toBe("bell.wav");
    const saved = only(readWav(await readFile(await download.path())));
    near(listen(saved.samples, saved.rate).tracks[0]?.to, 1397, 0.01);
    await page.getByRole("button", { name: "As heard" }).click();
    expect((await page.getByRole("rowheader").allInnerTexts())[0]).toBe("F5");
    expect(errors).toEqual([]);
    await page.close();
  });

  it("remembers that somebody wanted silence", async () => {
    const { page, errors } = await open();
    const mute = page.getByRole("button", { name: "Mute" });
    await mute.click();
    await page.keyboard.press("1");
    expect(await heard(page)).toBe(0);
    await page.reload();
    expect(await mute.getAttribute("aria-pressed")).toBe("true");
    await page.keyboard.press("1");
    expect(await heard(page)).toBe(0);
    await mute.click();
    await page.keyboard.press("1");
    expect(await heard(page)).toBe(1);
    expect(errors).toEqual([]);
    await page.close();
  });

  it("fits a small screen, two sounds in a row", async () => {
    const { page } = await open({ viewport: { width: 360, height: 640 } });
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0);
    const [one, two] = await page.locator("[data-board] button").evaluateAll((cards) => cards.slice(0, 2).map((card) => card.getBoundingClientRect().top));
    expect(one).toBe(two);
    await page.close();
  });
});

it("writes a file that any program reads", () => {
  const read = only(readWav(wav(Float32Array.from([0, 0.5, -1, 2]), 44_100)));
  expect(read.rate).toBe(44_100);
  expect([...read.samples].map((one) => Number(one.toFixed(2)))).toEqual([0, 0.5, -1, 1]);
});
