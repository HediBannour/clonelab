import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { analysisSchema, curveFromCss, EXAMPLES, emptyMotion, emptyTokens, generateCode, SCHEMA_VERSION, specFromAnalysis, verifySchema, type Analysis, type VerifyResult } from "../src/index.ts";
import { createFolder, lastVerify, openBrowser, saveAnalysis, verifyAnalysis, verifyExample, verifyRebuild } from "../src/node/index.ts";
import { startSite } from "./helpers/server.ts";

const probe = await openBrowser();
await probe.browser?.close();
const example = (slug: string) => EXAMPLES.find((one) => one.slug === slug)!;
const pageOf = (slug: string) => generateCode(example(slug).spec, "css").files[0]!.content;
const judge = (slug: string, change: (html: string) => string) => {
  const html = change(pageOf(slug));
  expect(html).not.toBe(pageOf(slug));
  return verifyRebuild({ id: slug, html, file: "test.html", spec: example(slug).spec, source: null });
};
const check = (result: VerifyResult, name: string) => result.categories.flatMap(({ checks }) => checks).find((one) => one.name === name)!;

let root: string;
beforeAll(async () => { root = await mkdtemp(join(tmpdir(), "clonelab-verify-")); });
afterAll(() => rm(root, { recursive: true, force: true }));

describe.skipIf(!probe.browser).concurrent("verify", () => {
  it("gives a high score to a sound component, and explains every point", async () => {
    const result = await verifyExample("segmented-control");
    expect(verifySchema.parse(result)).toEqual(result);
    expect(result.score).toBeGreaterThanOrEqual(95);
    expect(result.score).toBeLessThanOrEqual(100);
    for (const { score, checks } of result.categories) {
      expect(checks.reduce((sum, { outOf }) => sum + outOf, 0)).toBeCloseTo(25, 0);
      expect(checks.reduce((sum, { points }) => sum + points, 0)).toBeCloseTo(score ?? -1, 0);
    }
    expect(check(result, "Curve")).toMatchObject({ status: "pass" });
  });

  it("finds what is wrong with the look and the access, and says what to change", async () => {
    const result = await judge("segmented-control", (html) => html
      .replace("--muted: ", "--was: ").replace("--text: ", "--muted: #3a3a3f;\n  --text: ")
      .replace("</style>", ".segments { min-width: 700px; } .segments label:has(:focus-visible), :focus-visible { outline: none !important; }</style>")
      .replace("</fieldset>", '</fieldset><button style="width:14px;height:14px;padding:0;min-width:0"></button><img src="data:image/gif;base64,R0lGODlhAQABAAAAACw=" width="40" height="40">'));
    expect(check(result, "Contrast").status).not.toBe("pass");
    expect(check(result, "Visible focus").status).toBe("fail");
    expect(check(result, "Fits every width")).toMatchObject({ status: "partly", detail: expect.stringContaining("390 px") });
    expect(check(result, "Names").status).toBe("partly");
    expect(check(result, "Size of controls").detail).toContain("1 smaller");
    const fixes = result.improvements.map(({ fix }) => fix).join(" ");
    expect(fixes).toMatch(/Use #[0-9a-f]{6} or something stronger/);
    expect(fixes).toContain(":focus-visible");
    expect(result.improvements.map(({ points }) => points)).toEqual(result.improvements.map(({ points }) => points).sort((a, b) => b - a));
    expect(result.score).toBeLessThan(80);
  });

  it("finds what is wrong with the technique, and lets nothing out", async () => {
    const site = await startSite();
    const result = await judge("segmented-control", (html) => html
      .replace("</style>", "@media all { .loop { width: 40px; height: 40px; animation: grow 700ms linear infinite alternate; } @keyframes grow { to { width: 90px; } } }</style>")
      .replace("</fieldset>", `</fieldset><div class="loop"></div><img alt="" src="${site.url}/style.css">`)
      .replace("</body>", `<script>console.error("broken"); fetch("${site.url}/tracked", { method: "POST" }).catch(() => {}); location.href = "${site.url}/";</script></body>`));
    await site.close();
    expect(site.hits).toEqual([]);
    expect(check(result, "Clean console").status).toBe("fail");
    expect(check(result, "Self-contained").status).toBe("fail");
    expect(check(result, "Rests when idle").status).toBe("fail");
    expect(check(result, "Cheap to animate")).toMatchObject({ status: "fail", detail: expect.stringContaining("width") });
    expect(check(result, "Less motion").status).not.toBe("pass");
  });

  it("notices a wrong duration, a wrong curve, and a component that no longer starts", async () => {
    const slow = await judge("segmented-control", (html) => html.replace(/--duration: \d+ms/, "--duration: 1400ms").replace(/--ease: [^;]+;/, "--ease: steps(3);"));
    expect(check(slow, "Duration").status).toBe("fail");
    expect(check(slow, "Curve").status).not.toBe("pass");
    expect(slow.improvements.map(({ fix }) => fix).join()).toContain("--duration:");
    const dead = await judge("segmented-control", (html) => html.replaceAll("segments", "renamed"));
    expect(check(dead, "States")).toMatchObject({ status: "fail" });
    expect(dead.improvements.map(({ fix }) => fix).join()).toContain('Keep the class "segments"');
  });

  it("lets a part take back a colour that was measured, and still sees one that comes from nowhere", async () => {
    const analysis: Analysis = analysisSchema.parse({
      schemaVersion: SCHEMA_VERSION, id: "video-verify-abc124", createdAt: "2026-01-02T03:04:05.000Z", notice: "clean-room reconstruction", mode: "full",
      source: { type: "video", label: "ferry.mp4", width: 1280, height: 720 }, tokens: { ...emptyTokens(), colors: [{ hex: "#fcb69e", share: 0.13, role: "accent" }] }, sections: [], states: [], graph: null, accessibility: null, warnings: [],
      motion: emptyMotion(), pattern: { id: "segmented-control", confidence: "high", reason: "Test." },
    });
    const painted = (color: string) => verifyRebuild({ id: analysis.id, html: pageOf("segmented-control").replace(/--surface: [^;]+;/, `--surface: ${color};`), file: "test.html", spec: example("segmented-control").spec, source: analysis });
    const [measured, invented] = await Promise.all([painted("#fcb69e"), painted("#2fd66b")]);
    expect(check(measured, "Tokens in use").status).toBe("pass");
    expect(check(invented, "Tokens in use").status).not.toBe("pass");
  });

  it("compares with the original when there is one, reads the file on the disk, and keeps the result", async () => {
    const curve = { ...curveFromCss("m1", "cubic-bezier(0.2, 0, 0, 1)", 380)! };
    const analysis: Analysis = analysisSchema.parse({
      schemaVersion: SCHEMA_VERSION, id: "url-verify-abc123", createdAt: "2026-01-02T03:04:05.000Z", notice: "clean-room reconstruction", mode: "full",
      source: { type: "url", label: "demo.test", width: 1440, height: 900 }, tokens: emptyTokens(), sections: [], states: [], graph: null, accessibility: null, warnings: [],
      motion: { ...emptyMotion(), curves: [curve], totalMs: 380 }, pattern: { id: "tab-morph", confidence: "high", reason: "Test." },
    });
    const folder = await createFolder(root, analysis.id);
    await saveAnalysis(folder, analysis, specFromAnalysis(analysis));
    expect(await lastVerify({ folder, spec: specFromAnalysis(analysis) })).toBeNull();
    const { result } = await verifyAnalysis(root, "latest");
    expect(result).toMatchObject({ comparedWith: "source", file: "code/css/smooth-tab-morph.html" });
    expect(check(result, "Duration")).toMatchObject({ status: "pass", detail: "380 ms, where the original takes 380 ms." });
    expect(await lastVerify({ folder, spec: specFromAnalysis(analysis) })).toEqual(result);

    // An agent changes the file by hand: the file is what gets judged.
    const path = join(folder, "code", "css", "smooth-tab-morph.html");
    await writeFile(path, (await readFile(path, "utf8")).replace("--duration: 380ms", "--duration: 900ms"));
    // The score belonged to the file as it was.
    expect(await lastVerify({ folder, spec: specFromAnalysis(analysis) })).toBeNull();
    expect(check((await verifyAnalysis(root, analysis.id)).result, "Duration").status).toBe("fail");
  });

  it("gives up on a page that never stops, and closes its own browser", async () => {
    await expect(verifyRebuild({ id: "x", html: "<p>Hi</p><script>setTimeout(() => { for (;;); }, 10)</script>", file: "x.html", spec: example("tab-morph").spec, source: null }, { budgetMs: 4000 })).rejects.toThrow("too long");
  });
});

it("refuses an id that is not one, and says what is missing without a browser", async () => {
  await expect(verifyAnalysis(root, "../../etc")).rejects.toThrow("not an analysis id");
  await expect(verifyExample("nope")).rejects.toThrow("no example called");
  vi.stubEnv("CLONELAB_NO_BROWSER", "1");
  await expect(verifyExample("tab-morph")).rejects.toThrow("only be judged in a browser");
  vi.unstubAllEnvs();
});
