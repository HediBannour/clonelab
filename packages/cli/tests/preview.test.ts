import { readFile, writeFile } from "node:fs/promises";
import http from "node:http";
import { join } from "node:path";
import { TARGETS } from "@clonelab/core";
import { openBrowser } from "@clonelab/core/node";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { startPreview } from "../src/preview/server.ts";
import { startStudyPreview } from "../src/preview/study.ts";
import { startWorkspace, type Workspace } from "./helpers/workspace.ts";

const looked = await openBrowser();
const browserFound = looked.browser !== null;
await looked.browser?.close();
let work: Workspace;
let dir: string;
const json: Workspace["json"] = (...args) => work.json(...args);
beforeAll(async () => {
  work = await startWorkspace();
  dir = work.dir;
});
afterAll(() => work.close());

describe("preview", () => {
  const ask = (url: string, headers: http.OutgoingHttpHeaders = {}, method = "GET") => new Promise<{ status: number; headers: http.IncomingHttpHeaders; body: string }>((resolve, reject) => {
    http.request(url, { headers, method }, (response) => {
      let body = "";
      response.on("data", (chunk: Buffer) => { body += chunk.toString(); }).on("end", () => resolve({ status: response.statusCode ?? 0, headers: response.headers, body }));
    }).on("error", reject).end();
  });

  it("shows the files on disk, isolated, and only to this computer", async () => {
    const { value } = await json(["analyze-image", "shot.png"]);
    const preview = await startPreview(join(dir, "work", ".clonelab"), value.id);
    try {
      expect(preview.url).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/$/);
      const page = await ask(preview.url);
      expect(page.headers["content-security-policy"]).toContain("default-src 'none'");
      const frame = await ask(`${preview.url}frame`);
      expect(frame.headers["content-security-policy"]).toMatch(/^sandbox allow-scripts; default-src 'none'/);
      expect(frame.body).toContain("<!doctype html>");

      const data = JSON.parse((await ask(`${preview.url}data.json`)).body) as { version: string; tabs: { label: string }[] };
      expect(data.tabs.map((tab) => tab.label)).toEqual(["React + Tailwind", "CSS", "Motion", "GSAP", "Vue", "Svelte", "Demo page", "Design tokens", "Breakdown"]);
      const file = join(dir, "work", ".clonelab", value.id, "code", "css", "page-layout.html");
      await writeFile(file, "<!doctype html><p>edited by hand</p>");
      expect((await ask(`${preview.url}version`)).body).not.toBe(data.version);
      expect((await ask(`${preview.url}frame`)).body).toContain("edited by hand");

      expect((await ask(preview.url, { host: "evil.test" })).status).toBe(403);
      expect((await ask(preview.url, {}, "POST")).status).toBe(403);
      for (const path of ["../../../etc/passwd", "%2e%2e/spec.json", "analysis.json"]) expect((await ask(preview.url + path)).status).toBe(404);
    } finally {
      await preview.close();
    }
  });

  const tune = { mode: "bezier", bezier: [0.1, 0.9, 0.2, 1.1], durationMs: 777, spring: { stiffness: 300, damping: 20, mass: 1 } };
  const wants = (value: unknown) => `?${new URLSearchParams({ tune: typeof value === "string" ? value : JSON.stringify(value) })}`;

  it("writes the curve of the editor in every stack, and nothing that is not a curve", async () => {
    const { value } = await json(["demo"]);
    const folder = join(dir, "work", ".clonelab", value.id);
    const preview = await startPreview(join(dir, "work", ".clonelab"), value.id);
    try {
      type Code = { target: string; files: { path: string; text: string; changed: number[]; missed: number }[] }[];
      const file = join(folder, "code", "css", "motion-reveal.html");
      const before = await readFile(file, "utf8");
      await writeFile(file, before.replace("<title>Motion reveal</title>", "<title>My cards</title>"));
      const code = JSON.parse((await ask(`${preview.url}code.json${wants(tune)}`)).body) as Code;
      expect(code.map(({ target }) => target)).toEqual([...TARGETS]);
      for (const { target, files } of code) expect(files.some(({ changed }) => changed.length > 0), target).toBe(true);
      const css = code.find(({ target }) => target === "css")!.files[0]!;
      expect(css.text).toContain("<title>My cards</title>");
      expect(css.changed.map((line) => css.text.split("\n")[line]?.trim())).toEqual(["--duration: 777ms;", "--ease: cubic-bezier(0.1, 0.9, 0.2, 1.1);"]);
      // Looking never writes: the files are still the ones on the disk.
      expect(await readFile(file, "utf8")).not.toContain("777ms");

      const card = await ask(`${preview.url}card.svg${wants(tune)}`);
      expect(card.headers["content-type"]).toContain("image/svg+xml");
      expect(card.body).toContain("Clean-Room · MIT");

      const attacks = ["", "{", "null", "[]", { ...tune, mode: "</style><script>alert(1)</script>" }, { ...tune, bezier: ["0);}</style>", 0, 1, 1] }, { ...tune, durationMs: 1e12 }, { ...tune, spring: { stiffness: -1, damping: 0, mass: 0 } }, { ...tune, path: "../../x" }, `{"mode":"bezier"${" ".repeat(500)}}`];
      for (const attack of attacks) {
        for (const path of ["code.json", "card.svg"]) {
          const refused = await ask(preview.url + path + wants(attack));
          expect(refused, `${path} ${JSON.stringify(attack)}`).toMatchObject({ status: 400, body: expect.stringMatching(/^These settings are (?:not a movement|too long)\.$/) });
          expect(refused.headers["content-type"]).toContain("text/plain");
        }
      }
    } finally {
      await preview.close();
    }
  });

  it.runIf(browserFound)("can be used in a real browser: shape, copy, save the card, all under its own policy", async () => {
    const { value } = await json(["demo"]);
    const preview = await startPreview(join(dir, "work", ".clonelab"), value.id);
    const { browser } = await openBrowser();
    try {
      const context = await browser!.newContext({ permissions: ["clipboard-read", "clipboard-write"], viewport: { width: 1280, height: 860 } });
      const page = await context.newPage();
      page.setDefaultTimeout(10_000);
      const complaints: string[] = [];
      page.on("console", (message) => { if (["error", "warning"].includes(message.type())) complaints.push(message.text()); });
      page.on("pageerror", (error) => complaints.push(error.message));
      await page.goto(preview.url);
      await page.getByRole("button", { name: "Bezier" }).click();
      await page.getByLabel("Duration, exact value").fill("777");
      await page.getByRole("tab", { name: "GSAP" }).click();
      await page.locator("#panel mark").first().waitFor();
      expect(await page.locator("#panel").innerText()).toContain("GSAP itself is not");
      expect(await page.locator("#panel a").getAttribute("href")).toBe("https://gsap.com/community/standard-license/");
      await page.getByRole("button", { name: "Copy GSAP code" }).click();
      await page.getByRole("button", { name: "Copied" }).waitFor();
      // The browser hands the text over a moment later.
      await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toContain("const DURATION = 0.777;");
      expect(await page.frames()[1]!.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue("--duration"))).toBe("777ms");
      // The component has no origin: it can reach neither this page nor its files.
      expect(await page.frames()[1]!.evaluate(async () => [window.origin, await fetch("/data.json").then(() => "read", () => "refused")])).toEqual(["null", "refused"]);
      const [download] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Save card as PNG" }).click()]);
      expect(download.suggestedFilename()).toBe("clonelab-demo.png");
      const picture = await readFile(await download.path());
      expect([picture.subarray(1, 4).toString("latin1"), picture.readUInt32BE(16), picture.readUInt32BE(20)]).toEqual(["PNG", 1600, 900]);
      // The refused request above is the only thing the browser may complain about.
      expect(complaints.filter((text) => !/data\.json/.test(text))).toEqual([]);
    } finally {
      await browser!.close();
      await preview.close();
    }
  });

  /** Five pages open at the same time. */
  const PATIENT = { timeout: 15_000 };
  const study = async (name: string) => {
    const { value } = await json(["demo", name]);
    return { id: value.id, folder: join(dir, "work", ".clonelab", value.id), preview: await startStudyPreview(join(dir, "work", ".clonelab"), value.id) };
  };

  it("shows a study with its evidence, isolated in the same way", async () => {
    const { id, folder, preview } = await study("api");
    try {
      const page = await ask(preview.url);
      expect(page.headers["content-security-policy"]).toContain("default-src 'none'");
      expect((await ask(`${preview.url}frame`)).headers["content-security-policy"]).toMatch(/^sandbox allow-scripts; default-src 'none'/);
      interface Data { version: string; result: { score: number } | null; intact: boolean; ledger: { claims: unknown[] }; files: { path: string; text: string }[] }
      const read = async () => JSON.parse((await ask(`${preview.url}data.json`)).body) as Data;
      const data = await read();
      expect(data).toMatchObject({ result: null, intact: true });
      expect(data.files.map(({ path }) => path)).toEqual(expect.arrayContaining(["api.ts", "client.ts", "explorer.html", "README.md"]));
      await json(["verify", id]);
      expect((await read()).result?.score).toBe(100);
      // Changed code is code that nobody judged yet.
      await writeFile(join(folder, "code", "api.ts"), `${await readFile(join(folder, "code", "api.ts"), "utf8")}\n// mine\n`);
      const now = await read();
      expect(now.version).not.toBe(data.version);
      expect(now.result).toBeNull();
      const ledger = join(folder, "evidence.json");
      await writeFile(ledger, (await readFile(ledger, "utf8")).replace(/"says": "/, '"says": "Not what was written: '));
      expect(await read()).toMatchObject({ intact: false });
      expect((await ask(`${preview.url}card.svg`)).body).toContain("<svg");
      expect((await ask(preview.url, { host: "evil.test" })).status).toBe(403);
      for (const path of ["../../../etc/passwd", "study.json", "code/api.ts"]) expect((await ask(preview.url + path)).status).toBe(404);
      await expect(startStudyPreview(join(dir, "work", ".clonelab"), "../..")).rejects.toThrow("not an analysis id");
    } finally {
      await preview.close();
    }
  });

  it.runIf(browserFound)("runs every kind of study in a page that nothing can leave", async () => {
    const { browser } = await openBrowser();
    try {
      await Promise.all((["api", "agent", "game", "sound", "system"] as const).map(async (name) => {
        const { id, preview } = await study(name);
        try {
          const page = await browser!.newPage({ viewport: { width: 1280, height: 860 } });
          page.setDefaultTimeout(15_000);
          const complaints: string[] = [];
          page.on("console", (message) => { if (["error", "warning"].includes(message.type())) complaints.push(message.text()); });
          page.on("pageerror", (error) => complaints.push(error.message));
          await page.goto(preview.url);
          await page.getByText("Not judged yet").waitFor();
          await page.locator("iframe").waitFor();
          await expect.poll(() => page.frames()[1]?.evaluate(() => document.body.innerText.trim().length), PATIENT).toBeGreaterThan(20);
          await page.getByRole("tab", { name: "Score" }).press("ArrowRight");
          await expect.poll(() => page.locator("#panel h2").first().innerText(), PATIENT).toMatch(/Seen|Worked out/);
          expect(await page.evaluate(() => document.activeElement?.textContent)).toBe("Evidence");
          await page.getByRole("tab", { name: "Files" }).click();
          await page.locator("summary", { hasText: "README.md" }).click();
          expect(await page.locator("details pre").first().innerText()).toContain("clean-room");
          expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), name).toBe(0);
          const [download] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Save card as PNG" }).click()]);
          expect(download.suggestedFilename()).toBe(`clonelab-${id}.png`);
          expect(complaints.filter((text) => !/autofocus/i.test(text)), name).toEqual([]);
          expect(await page.frames()[1]!.evaluate(async () => [window.origin, await fetch("/data.json").then(() => "read", () => "refused")])).toEqual(["null", "refused"]);
        } finally {
          await preview.close();
        }
      }));
    } finally {
      await browser!.close();
    }
  });
});
