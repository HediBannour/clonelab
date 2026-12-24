import { mkdtemp, readFile, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { analysisSchema, renderReport, specFromAnalysis } from "../src/index.ts";
import { analyzeUrl, createFolder, openBrowser, saveAnalysis } from "../src/node/index.ts";
import { startSite, type FixtureSite } from "./helpers/server.ts";

const probe = await openBrowser();
await probe.browser?.close();
const hasBrowser = probe.browser !== null;

let site: FixtureSite;
let root: string;
const folderFor = (id: string) => createFolder(root, id);
const run = (path: string, options = {}) => analyzeUrl(`${site.url}${path}`, folderFor, { allowPrivate: true, ...options });

beforeAll(async () => {
  site = await startSite();
  root = await mkdtemp(join(tmpdir(), "clonelab-url-"));
});
afterAll(async () => {
  await site.close();
  await rm(root, { recursive: true, force: true });
});
afterEach(() => vi.unstubAllEnvs());

// Each test waits for its own page most of the time, so a few of them share the wait.
describe.skipIf(!hasBrowser).concurrent("with a browser", () => {
  it("measures structure, tokens, states and motion", async () => {
    // A site of its own, to be sure of who asked for what.
    const own = await startSite();
    const { analysis, reference } = await analyzeUrl(`${own.url}/`, folderFor, { allowPrivate: true });
    await own.close();
    expect(analysisSchema.parse(analysis)).toEqual(analysis);
    expect(analysis.mode).toBe("full");
    expect(analysis.sections.map((s) => s.kind)).toEqual(["nav", "hero", "grid", "form", "footer"]);
    expect(analysis.sections[2]).toMatchObject({ columns: 3, items: 3, gap: 20 });
    expect(analysis.sections[1]!.align).toBe("center");
    const roles = Object.fromEntries(analysis.tokens.colors.map((c) => [c.role, c.hex]));
    expect(roles).toMatchObject({ background: "#101418", surface: "#1a2026", text: "#e8edf2", accent: "#ff7a45" });
    expect(analysis.tokens.breakpoints).toEqual([720, 1280]);
    expect(analysis.tokens.radii).toEqual(expect.arrayContaining([10, 14]));
    expect(analysis.tokens.typography[0]).toMatchObject({ family: "Georgia", size: 16, lineHeight: 1.5 });
    expect(analysis.motion.transitions).toEqual(expect.arrayContaining([
      expect.objectContaining({ trigger: "hover or focus", properties: ["background-color", "transform"], durationMs: 180, easing: "ease-out" }),
      expect.objectContaining({ trigger: "on load", durationMs: 600, delayMs: 100, easing: "cubic-bezier(0.16, 1, 0.3, 1)" }),
    ]));
    const hover = analysis.states.find((s) => s.trigger === "hover");
    expect(hover?.changes.map((c) => c.property)).toEqual(["background", "transform"]);

    // The clean-room promise: no text, class name or address of the page is in what is kept.
    await saveAnalysis(await folderFor(analysis.id), analysis, specFromAnalysis(analysis));
    const kept = await readFile(join(root, analysis.id, "analysis.json"), "utf8") + renderReport(analysis);
    for (const word of ["SECRET", "promo", "cta", "Three things", "Fixture", "/go", "arrive"]) expect(kept).not.toContain(word);
    expect(reference).toBe(join(root, analysis.id, "reference.jpg"));
    // Nothing was sent or followed.
    expect(own.hits.every((hit) => /^GET \/(?:style\.css|favicon\.ico)?$/.test(hit))).toBe(true);
  });

  it("reads two sizes, the scroll, what opens and how it closes, without sending anything", async () => {
    const own = await startSite();
    const { analysis } = await analyzeUrl(`${own.url}/interactive`, folderFor, { allowPrivate: true });
    await own.close();
    const { graph, accessibility, motion } = analysis;
    expect(analysisSchema.parse(analysis)).toEqual(analysis);

    expect(graph!.viewports.map(({ name, width, overflow }) => [name, width, overflow])).toEqual([["desktop", 1440, 0], ["mobile", 390, expect.any(Number)]]);
    const columns = graph!.viewports.map(({ sections }) => Math.max(...sections.map((section) => section.columns)));
    expect(columns[0]).toBeGreaterThanOrEqual(3);

    // A menu closes with Escape, a question with a second press, a tab by going back to the first one.
    expect(graph!.opened.map(({ shows, closes }) => [shows, closes])).toEqual([["menu", "Escape"], ["tab panel", "click"], ["details", "click"]]);
    expect(graph!.opened[0]).toMatchObject({ side: "below", width: 220, height: 160 });
    const open = graph!.edges.find(({ trigger, to }) => trigger === "click" && to.startsWith("button"));
    const close = graph!.edges.find(({ trigger }) => trigger === "Escape");
    expect(open).toMatchObject({ durationMs: 240, easing: "cubic-bezier(0, 0, 0.2, 1)" });
    expect(close).toMatchObject({ durationMs: 120, easing: "cubic-bezier(0.4, 0, 1, 1)" });
    expect(new Set(graph!.nodes.map(({ id }) => id)).size).toBe(graph!.nodes.length);
    for (const { from, to } of graph!.edges) for (const id of [from, to]) expect(graph!.nodes.some((node) => node.id === id)).toBe(true);

    // The opening is the most telling movement, and its way back is known.
    expect(motion.curves[0]).toMatchObject({ source: "transition", role: "enter", durationMs: 240, best: "bezier" });
    expect(motion.symmetry).toEqual({ enterMs: 240, exitMs: 120, timing: "exit is faster", curve: "different" });
    expect(specFromAnalysis(analysis).motion).toMatchObject({ durationMs: 240, exitMs: 120, exitBezier: [0.4, 0, 1, 1] });
    // Keyframes are read from the element: 40 pixels up, and a fade.
    expect(motion.curves.find(({ source }) => source === "keyframes")).toMatchObject({ durationMs: 500, from: { x: 0, y: 40, scale: 1, opacity: 0 }, bezier: { confidence: "high" } });
    expect(motion.staggerMs).toBe(90);

    const effects = graph!.scroll!.effects.map(({ target, effect, speed }) => [target.split(" ")[0], effect, speed]);
    expect(effects).toEqual(expect.arrayContaining([["header", "sticky", null], ["section", "reveal", null], ["div", "parallax", 0.6]]));
    expect(effects.filter(([, effect]) => effect !== "sticky" && effect !== "reveal" && effect !== "parallax")).toEqual([]);

    expect(accessibility!.contrast.pairs[0]).toMatchObject({ foreground: "#b8b8b8", background: "#ffffff", passes: false, level: "fail" });
    expect(accessibility!.contrast.passAA).toBeLessThan(accessibility!.contrast.checked);
    expect(accessibility!.targets).toMatchObject({ viewport: "mobile", smallest: expect.arrayContaining([expect.objectContaining({ width: 18, height: 18 })]) });
    expect(accessibility!.names).toMatchObject({ missing: 1, images: 1, imagesWithoutAlt: 1 });
    expect(accessibility!.structure).toMatchObject({ lang: true, main: 1, h1: 1, skippedLevels: 1 });
    expect(accessibility!.keyboard).toMatchObject({ trapped: false, reached: expect.any(Number) });
    // One control hides its focus ring on purpose.
    expect(accessibility!.keyboard.visibleFocus).toBe(accessibility!.keyboard.reached - 1);
    expect(accessibility!.reducedMotion).toMatchObject({ declared: true, result: "partly" });

    // Dangerous words are not pressed, and what a harmless word sends or opens elsewhere is stopped on the way.
    expect(own.hits.filter((hit) => !/^GET \/(?:interactive|favicon\.ico)$/.test(hit))).toEqual([]);
    expect(analysis.warnings.join(" ")).toMatch(/request\(s\) were stopped/);

    const kept = await saveAnalysis(await folderFor(analysis.id), analysis, specFromAnalysis(analysis));
    expect(kept).toEqual(expect.arrayContaining(["states.json", "accessibility.json", "curves/m1.svg"]));
    const words = await Promise.all(["analysis.json", "analysis.md", "states.json", "accessibility.json"].map((name) => readFile(join(root, analysis.id, name), "utf8")));
    expect(words.join()).not.toMatch(/SECRET|Views|Delete workspace|moon|danger|Panel one/);
  });

  it("leaves alone whatever could do something, in several languages", async () => {
    const own = await startSite();
    const { analysis } = await analyzeUrl(`${own.url}/risky`, folderFor, { allowPrivate: true });
    await own.close();
    expect(analysis.graph!.opened).toEqual([]);
    expect(own.hits.filter((hit) => !/^GET \/(?:risky|favicon\.ico)$/.test(hit))).toEqual([]);
  });

  it("presses nothing when asked not to", async () => {
    const { analysis } = await run("/interactive", { interact: false });
    expect(analysis.graph!.opened).toEqual([]);
    expect(analysis.graph!.nodes.some(({ kind }) => kind === "focus-visible")).toBe(true);
  });

  it("analyses one part only", async () => {
    const { analysis } = await run("/", { selector: ".cards" });
    expect(analysis.sections).toHaveLength(1);
    expect(analysis.sections[0]).toMatchObject({ kind: "grid", columns: 3 });
    expect((await run("/tabs")).analysis.pattern).toMatchObject({ id: "tab-morph", confidence: "high" });
    await expect(run("/", { selector: ".absent" })).rejects.toThrow('Nothing on this page matches ".absent"');
    await expect(run("/", { selector: "[[" })).rejects.toThrow("not a valid CSS selector");
  });

  it.each([["/private", "login"], ["/forbidden", "refused access"], ["/challenge", "human"], ["/robot", "human"], ["/account", "login page"]])("stops at a closed door: %s", async (path, reason) => {
    await expect(run(path)).rejects.toThrow(reason);
  });

  it("keeps only known words from what a page can name", async () => {
    const { analysis } = await run("/injected");
    const kept = JSON.stringify(analysis) + renderReport(analysis);
    expect(kept).not.toMatch(/publish|latest|confirm|acme/i);
    expect(analysis.sections[0]).toMatchObject({ tag: "custom element", role: null });
    expect(analysis.tokens.typography.map((t) => t.family)).toEqual(expect.arrayContaining(["custom font (sans-serif)", "custom font (serif)", "Inter"]));
    expect(analysis.motion.transitions.flatMap((t) => t.properties)).toEqual(expect.arrayContaining(["custom property", "opacity", "other property", "color"]));
  });

  it("measures values far outside the usual range", async () => {
    const { analysis } = await run("/extreme");
    expect(analysisSchema.parse(analysis)).toEqual(analysis);
    // The page mostly loops, but a loop is not how a component answers.
    expect(specFromAnalysis(analysis).motion.durationMs).toBeLessThanOrEqual(20_000);
  });

  it("does not wait for ever for a font, nor for a page that never stops", async () => {
    expect((await run("/slow-font")).analysis.mode).toBe("full");
    const { analysis } = await run("/spin", { budgetMs: 3000 });
    expect(analysis).toMatchObject({ mode: "degraded", warnings: [expect.stringContaining("busy for more than 3 seconds")] });
  });

  it.each([0, 90, 250, 500, 800, 1200, 1700])("does not measure a page that sends people to a login after %i ms", async (ms) => {
    await expect(run(`/late-login-${ms}`)).rejects.toThrow("login");
  });

  it("does not open this machine unless allowed", async () => {
    const own = await startSite();
    await expect(analyzeUrl(own.url, folderFor)).rejects.toThrow("private network");
    await expect(analyzeUrl(`http://localhost:${new URL(own.url).port}`, folderFor)).rejects.toThrow("private network");
    expect(own.hits).toEqual([]);
    await own.close();
  });
});

describe("without a browser", () => {
  const plain = (path: string, options = {}) => {
    vi.stubEnv("CLONELAB_NO_BROWSER", "1");
    return run(path, options);
  };

  it("falls back to the HTML and says what is missing", async () => {
    const { analysis, reference } = await plain("/");
    expect(analysisSchema.parse(analysis)).toEqual(analysis);
    expect(analysis.mode).toBe("degraded");
    expect(reference).toBeNull();
    expect(analysis.warnings.join(" ")).toContain("without a browser");
    expect(analysis.tokens.colors[0]!.role).toBe("background");
    expect(analysis.tokens.breakpoints).toEqual([720, 1280]);
    expect(analysis.motion.transitions.map((t) => t.durationMs)).toEqual(expect.arrayContaining([180, 600]));
    expect(analysis.sections.map((s) => s.kind)).toEqual(["nav", "hero", "text", "form", "footer"]);
    expect(JSON.stringify(analysis)).not.toContain("SECRET");
  });

  it.each([["/private", "login"], ["/forbidden", "refused access"], ["/account", "login page"], ["/robot", "human"], ["/wall", "login form"], ["/missing", "404"], ["/data.json", "not a web page"]])("stops at %s", async (path, reason) => {
    await expect(plain(path)).rejects.toThrow(reason);
  });

  it("keeps only known words, and values within range", async () => {
    const kept = JSON.stringify((await plain("/injected")).analysis);
    expect(kept).not.toMatch(/publish|latest|confirm|acme/i);
    const { analysis } = await plain("/extreme");
    expect(analysisSchema.parse(analysis)).toEqual(analysis);
    expect(specFromAnalysis(analysis).motion.durationMs).toBeLessThanOrEqual(20_000);
  });

  it("reads only the public part of a subscriber page, and says so", async () => {
    expect((await plain("/members")).analysis.warnings.join(" ")).toContain("reserved for subscribers");
  });
});

it("hides each analysis from git, and nothing else", async () => {
  // "--out ." makes the project itself the root.
  const project = await mkdtemp(join(root, "project-"));
  const folder = await createFolder(project, "url-example-abc123");
  expect(await readdir(project)).toEqual(["url-example-abc123"]);
  expect(await readFile(join(folder, ".gitignore"), "utf8")).toBe("*\n");
});

it("leaves no half-written folder behind that would look like an analysis", async () => {
  for (const name of await readdir(root)) {
    const files = await readdir(join(root, name)).catch((): string[] => []);
    if (files.includes("analysis.json")) expect(files).toContain("spec.json");
  }
});
