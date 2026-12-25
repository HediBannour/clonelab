import { spawnSync } from "node:child_process";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import http from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Browser, Page } from "playwright-core";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { apart, contrast, mix, readable, toHex, toLch } from "../kits/system/color.ts";
import { tokensCss } from "../kits/system/formats.ts";
import { makeSystem, PAIRS, rampOf, type Seed, STEPS } from "../kits/system/make.ts";
import { contrastRatio, parseColor } from "../src/color.ts";
import { demoStylesheet } from "../src/labs/system/demo.ts";
import { ratioOf, readSystem, unitOf } from "../src/labs/system/read.ts";
import type { SystemSpec } from "../src/labs/system/spec.ts";
import { writeSystem } from "../src/labs/system/write.ts";
import { analyze, openBrowser, readLedger, studyDemo, studyFile, studySystem, verifyStudy } from "../src/node/index.ts";
import { plainStyles, tokensOf } from "../src/node/labs/system.ts";
import { strictErrors } from "./helpers/strict.ts";

const opened = await openBrowser();
const browser: Browser | null = opened.browser;
let root: string;
beforeAll(async () => { root = await mkdtemp(join(tmpdir(), "clonelab-system-")); });
afterAll(async () => { await browser?.close(); await rm(root, { recursive: true, force: true }); });

const only = <Value>(value: Value | null | undefined): Value => { if (value === null || value === undefined) throw new Error("Nothing there"); return value; };
const read = (css: string) => { const found = only(tokensOf(css)); return only(readSystem(found.tokens, found.transitions, { label: "x.css", where: "the stylesheet" })); };
const demo = () => read(demoStylesheet());
const serve = async (html: string) => {
  const server = http.createServer((_, response) => response.writeHead(200, { "content-type": "text/html" }).end(html)).listen(0, "127.0.0.1");
  await new Promise((resolve) => server.once("listening", resolve));
  return { url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, close: () => new Promise((resolve) => { server.close(resolve); server.closeAllConnections(); }) };
};
const codeOf = (spec: SystemSpec) => Object.fromEntries(writeSystem(spec).map(({ path, content }) => [path, content]));

describe("colours", () => {
  it("are counted like the standard says", () => {
    expect(contrast("#000000", "#ffffff")).toBe(21);
    expect(contrast("#777777", "#ffffff")).toBe(4.47);
    for (const [a, b] of [["#e4572e", "#fffdf8"], ["#0b6e75", "#171020"], ["#8a8a8a", "#101010"]] as const) expect(contrast(a, b)).toBeCloseTo(contrastRatio(only(parseColor(a)), only(parseColor(b))), 1);
  });
  it("come back the same, and stay on a screen", () => {
    for (const hex of ["#e4572e", "#0b6e75", "#ffffff", "#000000", "#7f7f7f", "#00ff00", "#0000ff"]) expect(toHex(toLch(hex))).toBe(hex);
    const wild = toHex({ l: 0.7, c: 0.9, h: 145 });
    expect(toLch(wild).l).toBeCloseTo(0.7, 1);
    expect(Math.abs(toLch(wild).h - 145)).toBeLessThan(3);
  });
  it("move as little as they can to be read", () => {
    expect(readable("#111111", ["#ffffff"], 4.5)).toBe("#111111");
    const moved = readable("#e4572e", ["#fffdf8"], 4.5);
    expect(contrast(moved, "#fffdf8")).toBeGreaterThanOrEqual(4.5);
    expect(contrast(moved, "#fffdf8")).toBeLessThan(4.7);
    expect(Math.abs(toLch(moved).h - toLch("#e4572e").h)).toBeLessThan(8);
  });
  it("mix through the middle", () => { expect(apart(mix("#000000", "#ffffff", 0), "#000000")).toBeLessThan(0.001); expect(toLch(mix("#000000", "#ffffff", 0.5)).l).toBeCloseTo(0.5, 1); });
  it("make a ramp that holds the colour itself, from light to dark", () => {
    for (const hex of ["#e4572e", "#ffe600", "#0b1f33", "#777777"]) {
      const ramp = rampOf(hex);
      expect(Object.values(ramp)).toContain(hex);
      const light = STEPS.map((step) => toLch(ramp[step]).l);
      expect([...light].sort((a, b) => b - a)).toEqual(light);
    }
  });
});

describe("a system made from a seed", () => {
  const seed = demo().spec.seed;
  const SEEDS: Seed[] = ["#ffffff", "#faf9f6", "#e9e2d2", "#050505", "#111827", "#0b1f33", "#fdf6e3"].flatMap((background) => [null, "#ff0000", "#ffe600", "#00ff66", "#0055ff", "#7a00ff", "#ff66cc", "#777777", "#ffffff", "#000000", "#00ffff", "#8b4513"].map((accent): Seed => { const dark = toLch(background).l < 0.5; return { ...seed, scheme: dark ? "dark" : "light", background, text: dark ? "#e8e8ea" : "#1c2430", accent }; }));
  it("can always be read, whatever the seed", () => {
    const wrong = SEEDS.flatMap((one) => { const system = makeSystem(one); return (["light", "dark"] as const).flatMap((theme) => PAIRS.flatMap(({ ink, on, least }) => on.flatMap((ground) => (contrast(system[theme][ink], system[theme][ground]) >= least ? [] : [`${one.background} ${one.accent} ${theme}: ${ink} on ${ground}`])))); });
    expect(wrong).toEqual([]);
  });
  it("can be read by somebody whose own text was not", () => {
    const system = makeSystem({ ...seed, background: "#ffffff", text: "#bbbbbb" });
    expect(contrast(system.light.text, "#ffffff")).toBeGreaterThanOrEqual(4.5);
  });
  it("keeps the colours that were seen, in the theme where they were seen", () => {
    const { light } = makeSystem(seed);
    expect([light.bg, light.text, light.accent]).toEqual(["#fffdf8", "#2b1d3a", "#e4572e"]);
  });
});

describe("reading a stylesheet", () => {
  it("finds the twenty values of the demo", () => {
    const { spec, findings } = demo();
    expect(spec.ours).toEqual([]);
    expect(spec.seed).toEqual({
      scheme: "light", background: "#fffdf8", text: "#2b1d3a", accent: "#e4572e", font: "rounded", headingFont: "serif", base: 17, ratio: 1.25, headingWeight: 600, bodyLine: 1.6, headingLine: 1.05, tracking: -0.02,
      unit: 5, radius: 10, cardRadius: 18, depth: 1, fastMs: 96, baseMs: 160, slowMs: 304, ease: [0, 0, 0.58, 1],
    });
    expect(findings.claims.filter(({ basis }) => basis === "assumed").length).toBe(2);
    for (const { basis, from } of findings.claims) expect(from.length > 0).toBe(basis !== "assumed");
  });
  it("puts values in place of names, and does not go round in circles", () => {
    const { css, background, text } = plainStyles(":root{--a:var(--b);--b:#112233;--c:var(--d);--d:var(--c)} body{background:var(--a);color:var(--none, #fefefe);border-color:var(--c);font:600 17px/1.5 Georgia, serif}");
    expect([background, text]).toEqual(["#112233", "#fefefe"]);
    expect(css).toContain("font-size:17px");
    expect(css).toContain("Georgia");
  });
  it("leaves the dark part out", () => {
    const { background } = plainStyles("body{background:#fff;color:#111} .dark body{background:#000} [data-theme=dark] body{background:#000} @media (prefers-color-scheme: dark){body{background:#000}} .darken{color:red}");
    expect(background).toBe("#ffffff");
    expect(plainStyles(".darken{color:red}").css).toContain("red");
  });
  it("says what nobody saw", () => {
    const { spec, findings } = read("body{background:#fff;color:#222}");
    expect(spec.ours).toEqual(expect.arrayContaining(["base", "ratio", "unit", "radius", "baseMs", "ease"]));
    expect(spec.measured).toMatchObject({ accent: null, sizes: [], spacing: [], radius: null, timeMs: null });
    expect(findings.unknowns.map(({ question }) => question)).toEqual(["What is the main colour?", "How big is the text?"]);
  });
  it("knows a dark product when it sees one", () => { expect(read("body{background:#0a0a0c;color:#eee} a{color:#5ac8fa}").spec.seed.scheme).toBe("dark"); });
  it("reads a broken or empty file as nothing", async () => {
    expect(tokensOf("}{ not css")).toBeNull();
    const path = join(root, "empty.css");
    await writeFile(path, "/* nothing */");
    await expect(studyFile(path, root)).rejects.toThrow(/not something CloneLab can study|told apart/);
  });
  it("reads a saved page with its styles, and keeps nothing of its text", async () => {
    const path = join(root, "page.html");
    await writeFile(path, `<!doctype html><style>${demoStylesheet()}</style><h1>SECRET WORDS</h1>`);
    const { study, folder } = await studyFile(path, root);
    expect(study.lab).toBe("system");
    for (const name of ["study.json", "report.md", "evidence.md"]) expect(await readFile(join(folder, name), "utf8")).not.toContain("SECRET");
  });
  it.each([[[17, 21, 26.5, 33, 41.5, 52], 17, 1.25], [[16, 19, 23, 27.5, 33], 16, 1.2], [[16, 24, 36, 54], 16, 1.5], [[16, 21.5, 28.5, 38], 16, 1.333]])("finds the step between %j", (sizes, base, ratio) => { expect(ratioOf(sizes.map((px) => ({ px, share: 0.1 })), base)).toBe(ratio); });
  it.each([[[4, 8, 12, 16, 24], 4], [[5, 10, 15, 25], 5], [[6, 12, 18, 24, 30], 6], [[8, 16, 24, 32], 4], [[7, 13, 19, 31], null]])("finds the rhythm of %j", (spacing, unit) => { expect(unitOf(spacing)).toBe(unit); });
});

describe("the written system", () => {
  const spec = demo().spec;
  const code = codeOf(spec);
  it("is the same each time, compiles in a strict project and asks nobody for anything", () => {
    expect(codeOf(spec)).toEqual(code);
    expect(strictErrors(Object.fromEntries(Object.entries(code).filter(([path]) => path.endsWith(".ts"))))).toEqual([]);
    expect(code["system.html"]).not.toMatch(/https?:\/\//);
    for (const [path, text] of Object.entries(code)) if (/\.(?:ts|html|css)$/.test(path)) { expect(text, path).toContain("clean-room reconstruction"); expect(text, path).toContain("SPDX-License-Identifier: MIT"); }
  });
  it("names no font that needs a licence, and no class of the stylesheet", () => {
    const all = Object.values(code).join("\n");
    for (const word of ["Fraunces", "Nunito", "--shell", "--quiet", "--ink", ".lead"]) expect(all).not.toContain(word);
  });
  it("says in seed.ts which values were measured", () => {
    expect(code["seed.ts"]).toMatch(/radius: 10, \/\/ Corners of controls\. 999 is a pill\. Measured\./);
    expect(codeOf(read("body{background:#fff;color:#222}").spec)["seed.ts"]).toMatch(/radius: 8, \/\/ .* Ours: it was not seen\./);
  });
  it("is JSON that a design tool reads: every token has a value and a type, and every name exists", () => {
    const file = JSON.parse(only(code["tokens.json"])) as Record<string, unknown>;
    let count = 0;
    const walk = (node: unknown, type: string | undefined, path: string): void => {
      if (typeof node !== "object" || node === null) return;
      const own = node as Record<string, unknown>;
      const kind = typeof own.$type === "string" ? own.$type : type;
      if ("$value" in own) {
        count++;
        expect(kind, path).toMatch(/^(?:color|dimension|duration|cubicBezier|fontFamily|typography|shadow)$/);
        for (const [, name = ""] of JSON.stringify(own.$value).matchAll(/"\{([^}]+)\}"/g)) expect(name.split(".").reduce<unknown>((at, key) => (at as Record<string, unknown> | undefined)?.[key], file), name).toBeDefined();
        return;
      }
      for (const [key, child] of Object.entries(own)) if (!key.startsWith("$")) { expect(key).not.toMatch(/[{}.]/); walk(child, kind, `${path}.${key}`); }
    };
    walk(file, undefined, "");
    expect(count).toBeGreaterThan(90);
  });
  it("passes its own tests, and build.ts writes the same files again", async () => {
    const folder = await mkdtemp(join(root, "own-"));
    await Promise.all([writeFile(join(folder, "package.json"), '{"type":"module"}'), ...Object.entries(code).map(([path, text]) => writeFile(join(folder, path), text))]);
    const own = spawnSync(process.execPath, ["--test", "system.test.ts"], { cwd: folder, encoding: "utf8", timeout: 30_000 });
    expect(own.stdout).toContain("pass 2");
    const built = ["tokens.css", "tailwind.css", "tokens.json", "native.ts"];
    await Promise.all(built.map((name) => rm(join(folder, name))));
    expect(spawnSync(process.execPath, ["build.ts"], { cwd: folder, encoding: "utf8", timeout: 30_000 }).status).toBe(0);
    for (const name of built) expect(await readFile(join(folder, name), "utf8"), name).toBe(code[name]);
  });
});

describe.skipIf(!browser)("the verdict", () => {
  it("is 100 for what was written, with the claims settled in the ledger", async () => {
    const stored = await studyDemo("system", root);
    const { result } = await verifyStudy(stored);
    expect(result.categories.flatMap(({ checks }) => checks).filter(({ status }) => status !== "pass")).toEqual([]);
    expect(result.categories.map(({ checks }) => checks.reduce((sum, { outOf }) => sum + outOf, 0))).toEqual([25, 25, 25, 25]);
    expect(result.score).toBe(100);
    expect(only(await readLedger(stored.folder)).ledger.claims.filter(({ check }) => check).every(({ proof }) => proof?.result === "holds")).toBe(true);
  });

  const BROKEN: [what: string, file: string, from: string | RegExp, to: string, check: string][] = [
    ["another accent", "seed.ts", '"#e4572e"', '"#2e6fe4"', "Accent"],
    ["another background", "seed.ts", '"#fffdf8"', '"#dfe8ff"', "Ground and ink"],
    ["bigger steps", "seed.ts", "ratio: 1.25", "ratio: 1.6", "Type"],
    ["another rhythm", "seed.ts", "unit: 5", "unit: 8", "Space"],
    ["round buttons", "seed.ts", "radius: 10", "radius: 30", "Corners"],
    ["slow changes", "seed.ts", "baseMs: 160", "baseMs: 480", "Time"],
    ["pale text by hand", "tokens.css", /--text: light-dark\(#[0-9a-f]{6}/, "--text: light-dark(#b9b4bd", "Text"],
    ["pale grey by hand", "tokens.css", /--soft: light-dark\(#[0-9a-f]{6}/, "--soft: light-dark(#a99fb0", "Soft text"],
    ["white on orange", "tokens.css", /--on-accent: [^;]+;/, "--on-accent: #ffffff;", "On colour"],
    ["the accent as a link", "tokens.css", /--accent-text: light-dark\(#[0-9a-f]{6}/, "--accent-text: light-dark(#e4572e", "Links and signs"],
    ["fields that nobody sees", "tokens.css", /--control: light-dark\(#[0-9a-f]{6}/, "--control: light-dark(#e7dfd3", "Controls"],
    ["a focus that nobody sees", "tokens.css", /--focus: light-dark\(#[0-9a-f]{6}/, "--focus: light-dark(#ffd9cc", "Focus"],
    ["a file that was changed by hand", "tailwind.css", "--color-bg: var(--bg);", "--color-bg: var(--surface);", "From the seed"],
    ["a name that is not there", "components.css", "background: var(--surface)", "background: var(--panel)", "Names"],
    ["a colour in a part", "components.css", "background: var(--bad-fill)", "background: #d11a2a", "No stray colours"],
    ["a step that goes back", "tokens.css", /--space-6: [^;]+;/, "--space-6: 0.2rem;", "Scales"],
    ["a page that breaks", "page.ts", "let system: System = makeSystem(seed);", 'let system: System = makeSystem(seed); throw new Error("broken");', "On screen"],
    ["grey on a button", "components.css", "color: var(--on-accent); font-weight: 600", "color: var(--accent-hover); font-weight: 600", "Really readable"],
    ["no focus ring", "components.css", "{ outline: 2px solid var(--focus); outline-offset: 2px; }\n}", "{ outline: none; }\n}", "Keyboard"],
    ["tabs without arrows", "behave.ts", 'if (role === "tab") choose(next, root);', "", "Keyboard"],
    ["something wide", "components.css", ".line-that-is-not-there", "", "Small screen"],
    ["tiny buttons", "components.css", "min-height: var(--size-control); padding: 0 var(--space-4);", "height: 18px; min-height: 0; padding: 0 var(--space-4);", "Room for a finger"],
  ];
  // It has no text of its own to replace: a rule is added.
  const ADDED: Record<string, string> = { "something wide": "\n.shelf { min-width: 700px; }\n" };
  it("names what somebody broke", async () => {
    const wrong: string[] = [];
    const left = [...BROKEN];
    await Promise.all(Array.from({ length: 4 }, async (_, lane) => {
      const own = join(root, `lane-${lane}`);
      await mkdir(own);
      const stored = await studyDemo("system", own);
      const code = join(stored.folder, "code");
      for (let next = left.pop(); next; next = left.pop()) {
        const [what, file, from, to, check] = next;
        const text = await readFile(join(code, file), "utf8");
        const more = ADDED[what];
        const broken = more ? text + more : text.replace(from, () => to);
        if (broken === text) { wrong.push(`${what}: nothing changed`); continue; }
        await writeFile(join(code, file), broken);
        // A seed only counts once somebody built it, as its first line says.
        const build = () => { if (file === "seed.ts" && spawnSync(process.execPath, ["build.ts"], { cwd: code, timeout: 30_000 }).status !== 0) wrong.push(`${what}: build.ts failed`); };
        build();
        const { result } = await verifyStudy(stored);
        await writeFile(join(code, file), text);
        build();
        const found = result.categories.flatMap(({ checks }) => checks).find(({ name }) => name === check);
        if (found?.status !== "fail" && found?.status !== "partly") wrong.push(`${what}: ${check} is ${found?.status} (${found?.detail})`);
      }
    }));
    expect(wrong).toEqual([]);
  });

  it("reads a page as it is on screen, and the same study again without going there", async () => {
    const site = await serve(`<!doctype html><title>Kelp</title><style>${demoStylesheet()}</style><h1>One heading here</h1><p class="lead">A line that leads into it.</p><p>${"Some words to read. ".repeat(40)}</p><a class="button" href="#">Start</a> <a class="link" href="#">More</a><div class="grid"><div class="card">One</div><div class="card">Two</div></div>`);
    const own = join(root, "page-study");
    await mkdir(own);
    const { study } = await studySystem({ kind: "url", input: `${site.url}/`, options: { allowPrivate: true } }, own);
    const { seed } = study.spec as SystemSpec;
    expect([seed.scheme, seed.background, seed.text, seed.accent, seed.base]).toEqual(["light", "#fffdf8", "#2b1d3a", "#e4572e", 17]);
    const seen = await analyze({ kind: "url", input: `${site.url}/`, options: { allowPrivate: true } }, own);
    await site.close();
    expect(((await studySystem(seen.id, own)).study.spec as SystemSpec).seed).toEqual(seed);
  });
});

describe.skipIf(!browser)("the living page", () => {
  const spec = demo().spec;
  const html = only(codeOf(spec)["system.html"]);
  async function open(options: Parameters<Browser["newPage"]>[0] = {}): Promise<{ page: Page; errors: string[] }> {
    const page = await only(browser).newPage({ viewport: { width: 1300, height: 900 }, colorScheme: "light", ...options });
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await page.route("**/*", (route) => (new URL(route.request().url()).pathname === "/" ? route.fulfill({ contentType: "text/html", body: html }) : route.abort()));
    await page.goto("https://system.invalid/");
    return { page, errors };
  }
  const colour = (page: Page, what: string) => page.locator(what).first().evaluate((one) => getComputedStyle(one).backgroundColor);

  it("makes everything again when the seed changes, and gives it back", async () => {
    const { page, errors } = await open();
    const [button, twin] = ["[data-screen] .button.wide", '.screen[data-theme="dark"] .button.wide'];
    const before = [await colour(page, button), await colour(page, twin)];
    await page.getByRole("slider", { name: "Accent hue" }).fill("200");
    await expect.poll(() => colour(page, button)).not.toBe(before[0]);
    expect(await colour(page, twin)).not.toBe(before[1]);
    expect(await page.locator("[data-verdict]").innerText()).toMatch(/^All 74 pairs of colours can be read/);
    await page.getByRole("button", { name: "As measured" }).click();
    await expect.poll(() => colour(page, button)).toBe(before[0]);
    expect(errors).toEqual([]);
    await page.close();
  });

  it("can always be read, from one end of each slider to the other", async () => {
    const { page, errors } = await open();
    const said = await page.evaluate(() => {
      const out = new Set<string>();
      for (const slider of document.querySelectorAll<HTMLInputElement>("[data-knobs] input")) for (const value of [slider.min, String((Number(slider.min) + Number(slider.max)) / 2), slider.max]) { slider.value = value; slider.dispatchEvent(new Event("input", { bubbles: true })); out.add(document.querySelector("[data-verdict]")?.textContent ?? ""); }
      return [...out];
    });
    expect(said).toEqual(["All 74 pairs of colours can be read, in both themes"]);
    expect(errors).toEqual([]);
    await page.close();
  });

  it("has one real screen and one picture of it, and they agree", async () => {
    const { page, errors } = await open();
    const twin = page.locator('.screen[data-theme="dark"]');
    expect(await twin.getAttribute("aria-hidden")).toBe("true");
    // The dark half lies over the real one. A click there has to arrive.
    const more = only(await page.getByRole("button", { name: "One more" }).boundingBox());
    await page.mouse.click(more.x + more.width / 2, more.y + more.height / 2);
    await page.getByText("Bike", { exact: true }).first().click();
    expect(await page.locator("[data-screen] [data-fare]").innerText()).toBe("€228");
    await expect.poll(() => twin.locator("[data-fare]").innerText()).toBe("€228");
    expect(await twin.locator("input").nth(1).evaluate((one: HTMLInputElement) => one.checked)).toBe(true);
    const seam = page.getByRole("slider", { name: "Where the dark theme begins" });
    await seam.focus();
    await page.keyboard.press("Home");
    // The dark half is drawn again after each change: for a moment, the one that was found is no longer in the page.
    await expect.poll(() => twin.evaluate((one) => getComputedStyle(one).clipPath)).toMatch(/inset\(0px 0px 0px 0%\)/);
    expect(errors).toEqual([]);
    await page.close();
  });

  it("opens and closes what opens and closes", async () => {
    const { page, errors } = await open();
    await page.getByRole("button", { name: "Change crossing" }).click();
    await expect.poll(() => page.getByRole("menuitem", { name: "Move to 14:55" }).evaluate((one) => one === document.activeElement)).toBe(true);
    await page.keyboard.press("ArrowDown"); await page.keyboard.press("Enter");
    await expect.poll(() => page.locator("#m1").evaluate((one) => one.matches(":popover-open"))).toBe(false);
    await page.getByRole("button", { name: "Cancel a crossing" }).click();
    expect(await page.getByRole("dialog").getByRole("button", { name: "Keep it" }).evaluate((one) => one === document.activeElement)).toBe(true);
    await page.getByRole("dialog").getByRole("button", { name: "Cancel the crossing" }).click();
    await expect.poll(() => page.locator(".toast").innerText()).toBe("The 16:40 is cancelled");
    await expect.poll(() => page.locator("#d1").evaluate((one: HTMLDialogElement) => one.open)).toBe(false);
    expect(errors).toEqual([]);
    await page.close();
  });
});

it("writes the theme once: light-dark() decides, and data-theme can overrule it", () => {
  const css = tokensCss(makeSystem(demo().spec.seed));
  expect(css.match(/--bg:/g)).toHaveLength(1);
  expect(css).toContain('[data-theme="dark"] { color-scheme: dark; }');
});
