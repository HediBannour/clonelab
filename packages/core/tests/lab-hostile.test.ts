import { mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { demoTrace } from "../src/labs/game/demo.ts";
import { demoSounds } from "../src/labs/sound/demo.ts";
import { demoStylesheet } from "../src/labs/system/demo.ts";
import { studyFile } from "../src/node/index.ts";
import { strictErrors } from "./helpers/strict.ts";

/** What somebody would write in a file to have it run, or to have it call home when a report is read. */
const MARK = "HOSTILE_WORD";
const CODE = [`*/ ${MARK}() /*`, `"; ${MARK}(); "`, `\${${MARK}()}`, "`", "</script><script>", `<img src=x onerror=${MARK}()>`, "__proto__", "a\nb", "\u2028"];

let root: string;
beforeAll(async () => { root = await mkdtemp(join(tmpdir(), "clonelab-hostile-")); });
afterAll(() => rm(root, { recursive: true, force: true }));

async function study(name: string, content: string | Uint8Array) {
  const path = join(await mkdtemp(join(root, "in-")), name);
  await writeFile(path, content);
  const store = await mkdtemp(join(root, "store-"));
  const { folder } = await studyFile(path, store);
  const files = Object.fromEntries(await Promise.all((await readdir(folder, { recursive: true, withFileTypes: true })).filter((one) => one.isFile()).map(async (one) => { const at = join(one.parentPath, one.name); return [at.slice(folder.length + 1), await readFile(at, "utf8")] as const; })));
  return { folder, store, files };
}
const code = (files: Record<string, string>) => Object.fromEntries(Object.entries(files).flatMap(([path, text]) => (path.startsWith("code/") ? [[path.slice(5), text]] : [])));
const quick = async <Value>(ms: number, work: () => Promise<Value>): Promise<Value> => { const from = performance.now(); const value = await work(); expect(performance.now() - from).toBeLessThan(ms); return value; };

const flood = (value: unknown, times: number): unknown[] => Array.from({ length: times }, () => value);
const trace = JSON.parse(demoTrace()) as Record<string, unknown>;
const css = `${demoStylesheet()}
@import url("https://evil.test/${MARK}.css");
:root{${CODE.map((text, i) => `--x${i}-${MARK}: "${text.replace(/["\n]/g, "")}";`).join("")}}
.${MARK}{font-family:"${MARK} */ x", serif;background:url(https://evil.test/${MARK}.png);content:"</style><script>${MARK}()</script>"}`;

describe.each<[string, string, string | Uint8Array]>([
  ["a design system", "css", css],
  ["a game", "json", JSON.stringify({ ...trace, ...Object.fromEntries(CODE.map((text) => [text, text])), name: CODE.join(" "), title: CODE.join(" ") })],
  ["sounds", "wav", demoSounds()],
])("%s from somebody who means harm", (_, ending, content) => {
  let plain: Record<string, string>;
  beforeAll(async () => { plain = code((await study(`plain.${ending}`, content)).files); });

  it("puts nothing of its content in the code, which still compiles", () => {
    expect(Object.keys(plain).length).toBeGreaterThan(3);
    for (const [path, text] of Object.entries(plain)) { expect(text, path).not.toContain(MARK); expect(text, path).not.toContain("evil.test"); }
    expect(strictErrors(Object.fromEntries(Object.entries(plain).filter(([path]) => /\.(?:ts|json)$/.test(path))))).toEqual([]);
  });

  it.each([`"; ${MARK}(); ".${ending}`, `\${${MARK}()}\`.${ending}`, `![x](https:evil.test?${MARK}).${ending}`, `a\n# ${MARK}\n.${ending}`, `<img src=x onerror=${MARK}()>.${ending}`])("writes the same code when the file is called %j", async (name) => {
    const { folder, store, files } = await study(name, content);
    expect(dirname(folder)).toBe(store);
    expect(basename(folder)).toMatch(/^[a-z0-9-]+$/i);
    expect(code(files)).toEqual(plain);
    // A report is read in a program that shows pictures and headings.
    for (const path of ["report.md", "evidence.md"]) expect(files[path], path).not.toMatch(/!\[x\]\(|<img|^# HOSTILE/m);
  });
});

describe("files that never end", () => {
  const said = (work: Promise<unknown>) => work.then(() => "studied", (error: Error) => error.message);

  it("a stylesheet whose names open into each other", async () => {
    const names = Array.from({ length: 40 }, (_, i) => `--n${i}: var(--n${i + 1}) var(--n${i + 1}) var(--n${i + 1});`).join("");
    await quick(6000, () => said(study("laughs.css", `:root{${names}--n40: 4px} body{background:#fff;color:#111;padding:var(--n0);font-size:16px}`)));
  });
  it.each([
    ["open brackets", "a{color:rgb(".repeat(60_000)], ["comments that are not closed", "/*".repeat(200_000)], ["spaces", `a{color:${" ".repeat(400_000)}red}`],
    ["quotes", `a{content:${"\"\\".repeat(200_000)}}`], ["nested rules", `${"@media all{".repeat(50_000)}a{color:red}`], ["commas", `a{transition:${"all 1s,".repeat(80_000)}all 1s}`],
  ])("a stylesheet of %s", async (_, text) => { await quick(8000, () => said(study("long.css", text))); });
  it.each<[string, unknown]>([
    ["numbers too large to add", { fps: 60, points: Array.from({ length: 300 }, (_, i) => ({ t: i * 16, x: 1e308, y: i % 2 ? -1e308 : 1e308 })) }],
    ["one moment that lasts", { fps: 60, points: flood({ t: 0, x: 1, y: 1 }, 5000) }],
    ["a million points", Array.from({ length: 1_000_000 }, (_, i) => [i, i % 97, Math.abs(Math.sin(i / 20)) * 100])],
    ["time that goes back", { points: Array.from({ length: 3000 }, (_, i) => ({ t: -i, x: i, y: Math.sin(i / 9) * 100 })) }],
  ])("a path with %s", async (_, value) => { await quick(12_000, () => said(study("path.json", JSON.stringify(value)))); });

  const spoil = (change: (view: DataView) => void) => { const bytes = Uint8Array.from(demoSounds()); change(new DataView(bytes.buffer)); return bytes; };
  it.each<[string, Uint8Array]>([
    ["no channel", spoil((view) => { view.setUint16(22, 0, true); })], ["65535 channels", spoil((view) => { view.setUint16(22, 65_535, true); })],
    ["one sample each second", spoil((view) => { view.setUint32(24, 1, true); })], ["four thousand million samples each second", spoil((view) => { view.setUint32(24, 0xffffffff, true); })],
    ["seven bits", spoil((view) => { view.setUint16(34, 7, true); })], ["a part with no length", spoil((view) => { view.setUint32(16, 0, true); })],
  ])("a recording with %s", async (_, bytes) => { await quick(20_000, () => said(study("odd.wav", bytes))); });
});
