// Opens the built site in a real browser, under its real security policy, and tries what people will do.
// Run it after a build: pnpm check:site
import { readFile, stat } from "node:fs/promises";
import { createServer } from "node:http";
import { extname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";
import { CLEAN_ROOM_NOTICE, emptyMotion, EXAMPLES, publicItemSchema } from "@clonelab/core";
import { openBrowser } from "@clonelab/core/node";

const config = JSON.parse(await readFile(new URL("../../../clonelab.config.json", import.meta.url), "utf8"));
const dist = fileURLToPath(new URL("../dist/", import.meta.url));
const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".svg": "image/svg+xml", ".png": "image/png", ".woff2": "font/woff2", ".woff": "font/woff", ".xml": "application/xml", ".txt": "text/plain; charset=utf-8", ".md": "text/markdown; charset=utf-8" };

/** The part of Cloudflare Pages the site relies on: addresses without .html, 404.html, and the _headers file. */
const rules = (await readFile(join(dist, "_headers"), "utf8")).split(/\n(?=\/)/).map((block) => {
  const [address, ...lines] = block.trim().split("\n");
  return { matches: new RegExp(`^${address.replace(/[.+?^${}()|[\]\\]/g, "\\$&").replace("*", ".*")}$`), headers: lines.map((line) => line.trim().split(/:\s*(.*)/s).slice(0, 2)) };
});
const isFile = (path) => stat(path).then((entry) => entry.isFile(), () => false);
const server = createServer((request, response) => void (async () => {
  const path = decodeURIComponent(new URL(request.url, "http://site.test").pathname);
  const wanted = join(dist, normalize(path === "/" ? "/index.html" : extname(path) ? path : `${path}.html`));
  const found = wanted.startsWith(dist) && (await isFile(wanted));
  for (const { matches, headers } of rules) if (matches.test(path)) for (const [name, value] of headers) response.setHeader(name, value);
  response.setHeader("content-type", TYPES[found ? extname(wanted) : ".html"] ?? "application/octet-stream");
  response.writeHead(found ? 200 : 404).end(await readFile(found ? wanted : join(dist, "404.html")));
})().catch(() => response.destroy()));
await new Promise((ready) => server.listen(0, "127.0.0.1", ready));
const base = `http://127.0.0.1:${server.address().port}`;

const opened = await openBrowser();
if (!opened.browser) { console.error(`${opened.reason} ${opened.hint}`); process.exit(1); }
const { browser } = opened;
const failures = [];
let checks = 0;
const expect = (what, ok, detail = "") => { checks++; if (!ok) failures.push(`${what}${detail ? `: ${detail}` : ""}`); };

// The gallery answers from here, so that a check never reads or fills the real one.
const { storyboard: _, ...motion } = emptyMotion();
const shared = { id: "000000000001", createdAt: "2026-01-02T03:04:05.000Z", ...publicItemSchema.parse({ title: "A drawer that somebody shared", source: "video", notice: CLEAN_ROOM_NOTICE, license: "MIT", pattern: EXAMPLES[1].spec.pattern, spec: EXAMPLES[1].spec, tokens: { colors: [], contrast: [], spacing: [], radii: [], borders: [], shadows: [], breakpoints: [] }, sections: [], motion }) };
const { id, title, source, pattern, createdAt } = shared;
const GALLERY = { "/api/items": { items: [{ id, title, source, pattern, createdAt }], next: null }, [`/api/items/${id}`]: shared };

/** Every page is opened in a new context. Any complaint of the browser is a failure. */
async function visit(path, options, act) {
  let counted = 0;
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, permissions: ["clipboard-read", "clipboard-write"], ...options });
  // GitHub is not part of what is checked, and limits how often one address may ask.
  await context.route("https://api.github.com/**", (route) => { counted++; return route.fulfill({ json: { stargazers_count: 1234 }, headers: { "access-control-allow-origin": "*" } }); });
  if (config.apiBaseUrl) await context.route(`${config.apiBaseUrl}/**`, (route) => {
    const body = GALLERY[new URL(route.request().url()).pathname];
    return route.fulfill({ status: body ? 200 : 404, json: body ?? { error: "There is no such item." }, headers: { "access-control-allow-origin": "*" } });
  });
  const page = await context.newPage();
  page.setDefaultTimeout(10_000);
  const name = `${path} at ${page.viewportSize().width}${options.reducedMotion ? ", less motion" : ""}`;
  const complaints = [];
  page.on("console", (message) => { if (["error", "warning"].includes(message.type())) complaints.push(message.text()); });
  page.on("pageerror", (error) => complaints.push(error.message));
  page.on("requestfailed", (request) => { if (request.failure()?.errorText !== "net::ERR_ABORTED") complaints.push(`${request.url()} ${request.failure()?.errorText}`); });
  try {
    await page.goto(base + path);
    await act(page, name);
    const { client, scroll } = await page.evaluate(() => ({ client: document.documentElement.clientWidth, scroll: document.documentElement.scrollWidth }));
    if (config.githubRepo) expect(`${name} asks GitHub for the number of stars once`, counted === 1, String(counted));
    expect(`${name} fits its window`, scroll <= client, `${scroll} px wide`);
  } catch (error) {
    failures.push(`${name}: ${error.message.split("\n")[0]}`);
  }
  // The browser reports the 404 of a missing page itself. That one is expected.
  const real = complaints.filter((text) => !(path === "/nothing-here" && text.includes("404")));
  expect(`${name} is silent`, !real.length, [...new Set(real)].join(" | ").slice(0, 400));
  await context.close();
}

const phone = { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true };
const small = { viewport: { width: 320, height: 640 }, isMobile: true, hasTouch: true };
const sitemap = await readFile(join(dist, "sitemap.xml"), "utf8");
const pages = [...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map(([, url]) => new URL(url).pathname);
const examples = pages.filter((path) => path.startsWith("/x/"));
const labs = pages.filter((path) => path.startsWith("/labs/"));
const STACKS = ["CSS", "React", "Motion/React", "GSAP", "Vue", "Svelte", "Demo page", "Tokens"];
const heading = async (page, name) => expect(`${name} has a title`, (await page.locator("h1").innerText()).length > 3);

const jobs = [
  () => visit("/", {}, async (page) => {
    // The agent starts alone, then waits. Nothing is changed before somebody says yes.
    const agent = page.frameLocator(".running iframe");
    if (config.githubRepo) {
      await page.getByRole("link", { name: "1,234 stars on GitHub" }).waitFor();
      await page.locator(".band").getByRole("link", { name: "Star on GitHub, 1,234 stars so far" }).waitFor();
      checks += 2;
      // A command to install CloneLab is not a result: nobody is asked for anything yet.
      await page.locator(".hero .command button").first().click();
      await page.locator(".hero .command").getByText("Copied").first().waitFor();
      expect("does not ask for a star after a command", (await page.locator(".note p").count()) === 0);
    }
    await agent.locator(".gate button.main").waitFor();
    expect("the agent asks before it changes something", (await agent.locator(".gate").first().innerText()).includes("edit_file"));
    await agent.locator(".gate button.main").click();
    await agent.getByText("Waiting for you").waitFor({ state: "detached" }).catch(() => undefined);
    const kind = (name) => page.locator(".rail").getByRole("tab", { name: new RegExp(`^${name}`) });
    await kind("Agent").focus();
    await page.keyboard.press("ArrowDown");
    expect("the arrows move between the kinds of software", (await kind("API").getAttribute("aria-selected")) === "true");
    for (const [name, sign] of [["API", /checks hold/], ["Game", /Play/], ["Sound", /Six sounds/], ["Design system", /pairs of colours can be read/], ["All together", /What should the agent do/]]) {
      await kind(name).click();
      await page.frameLocator(".running iframe").getByText(sign).first().waitFor();
      checks++;
    }
    await kind("Interface").click();

    // Moves by itself once, then the figures of the reading must be close to the ones in the code: 420 and 30.
    const reading = page.locator(".workbench .trace dd").nth(1);
    await page.waitForFunction(() => /stiffness/.test(document.querySelectorAll(".workbench .trace dd")[1]?.textContent ?? ""));
    const [, stiffness] = /stiffness (\d+)/.exec(await reading.innerText()) ?? [];
    expect("the live reading is close to the code", Math.abs(stiffness / 420 - 1) < 0.1, await reading.innerText());

    // The browser hands the text over a moment after the button says so.
    const clipboard = async () => { await page.waitForTimeout(150); return page.evaluate(() => navigator.clipboard.readText()); };
    const card = page.locator(".card").first();
    await page.evaluate(() => {
      window.notes = 0;
      new MutationObserver((changes) => { for (const { addedNodes } of changes) window.notes += addedNodes.length; }).observe(document.querySelector(".note"), { childList: true });
    });
    for (const [stack, sign] of [["CSS", "<!doctype html>"], ["GSAP", 'from "gsap"'], ["Svelte", "<script>"], ["Tokens", "$value"]]) {
      await page.locator(".filters").getByRole("button", { name: stack, exact: true }).click();
      await card.locator("footer button").first().click();
      await card.getByText("Copied").waitFor();
      expect(`copies the ${stack} code`, (await clipboard()).includes(sign));
      await card.getByText("Copied").waitFor({ state: "detached" });
    }
    // Several copies on one page, and one question, that leaves by itself.
    if (config.githubRepo) expect("asks for a star once", (await page.evaluate(() => window.notes)) === 1, String(await page.evaluate(() => window.notes)));
    await page.locator(".filters").getByRole("button", { name: "GSAP", exact: true }).click();
    expect("says that GSAP has its own licence", (await page.locator(".filters p").innerText()).includes("GSAP itself is not") && (await page.locator(".filters p a").getAttribute("href")) === "https://gsap.com/community/standard-license/");
    await page.locator(".filters").getByRole("button", { name: "Screenshot" }).click();
    expect("filters the examples", (await page.locator(".card").count()) < examples.length);

    if (config.libraryUrl) expect("names the library it belongs to, once", (await page.locator(`a[href^="${config.libraryUrl}"]`).count()) === 1);
    if (config.xAccount) expect("links to the X account, once", (await page.locator(`a[href="https://x.com/${config.xAccount}"]`).count()) === 1);
    if (config.contactEmail) {
      expect("gives the address to write to, once", (await page.locator(`a[href="mailto:${config.contactEmail}"]`).count()) === 1);
      expect("asks Cloudflare to leave that address alone", (await readFile(join(dist, "index.html"), "utf8")).includes(`<!--email_off--><a href="mailto:${config.contactEmail}">`));
    }
    const button = page.locator(".top").getByRole("button", { name: "Try MCP" });
    await button.focus();
    await page.keyboard.press("Enter");
    for (const name of ["Claude", "ChatGPT and Codex", "Cursor"]) {
      await page.locator("dialog").getByRole("tab", { name, exact: true }).click();
      expect(`the ${name} tab fits`, await page.locator("dialog[open]").evaluate((dialog) => dialog.scrollWidth <= dialog.clientWidth));
    }
    await page.keyboard.press("Escape");
    expect("Escape closes the dialog and gives the focus back", await button.evaluate((element) => element === document.activeElement && !document.querySelector("dialog[open]")));
  }),
  () => visit("/", { reducedMotion: "reduce" }, async (page) => {
    await page.waitForTimeout(1500);
    expect("the agent does not start alone for people who asked for less motion", (await page.frameLocator(".running iframe").locator(".gate").count()) === 0);
    await page.locator(".rail").getByRole("tab", { name: /^Interface/ }).click();
    await page.getByText("asks for less motion").waitFor();
    checks++;
  }),
  // After a copy, one line asks for a star. It takes no focus, stays while it is pointed at, and is not for people who went there already.
  ...(config.githubRepo ? [{}, phone, small].map((options) => () => visit("/x/spring-drawer", options, async (page, name) => {
    const repo = `https://github.com/${config.githubRepo}`;
    await page.context().route(`${repo}**`, (route) => route.fulfill({ contentType: "text/html", body: "<title>The repository</title>" }));
    const copy = page.locator(".source header").getByRole("button", { name: "Copy prompt" });
    await copy.click();
    const note = page.getByRole("status").getByText("Copied — if CloneLab helps, a star on GitHub keeps it going");
    await note.waitFor();
    const { x, y, width, height } = await note.boundingBox();
    const { width: across, height: down } = page.viewportSize();
    expect(`${name} shows the note inside its window`, x >= 0 && y > down / 2 && x + width <= across && y + height <= down, JSON.stringify({ x, y, width, height }));
    expect(`${name} leaves the focus on the button`, await copy.evaluate((button) => button === document.activeElement));
    if (!options.isMobile) {
      await note.hover();
      await page.waitForTimeout(6500);
      expect(`${name} keeps the note while it is pointed at`, await note.isVisible());
      await page.mouse.move(5, 5);
    }
    if (options === small) return note.waitFor({ state: "detached" });
    const [opened] = await Promise.all([page.context().waitForEvent("page"), note.getByRole("link").click()]);
    await opened.waitForLoadState();
    expect(`${name} opens the repository beside the page`, opened.url().replace(/\/$/, "") === repo && new URL(page.url()).pathname === "/x/spring-drawer", opened.url());
    await opened.close();
    await page.reload();
    await copy.click();
    await page.locator(".source header").getByText("Copied").waitFor();
    expect(`${name} does not ask again`, (await page.locator(".note p").count()) === 0);
  })) : []),
  // The curve is shaped on the CSS version, whatever the stack, and follows in the code.
  () => visit("/x/spring-drawer", {}, async (page) => {
    await page.locator(".toolbar").getByRole("tab", { name: "GSAP", exact: true }).click();
    await page.getByRole("button", { name: "Bezier", exact: true }).click();
    await page.getByLabel("Duration, exact value").fill("777");
    await page.locator(".code:visible mark").filter({ hasText: "0.777" }).first().waitFor();
    checks++;
    await page.getByRole("button", { name: "Copy the GSAP code with this curve" }).click();
    await page.locator(".editor").getByText("Copied").waitFor();
    await page.waitForTimeout(150);
    expect("copies the code with the new curve", (await page.evaluate(() => navigator.clipboard.readText())).includes("const DURATION = 0.777;"));
    const stage = page.frames().find((frame) => frame.url().includes("/frames/css/"));
    expect("the stage follows the curve", (await stage?.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue("--duration"))) === "777ms");
    await page.getByLabel("Moment of the movement").fill("200");
    await stage?.waitForFunction(() => document.getAnimations().some((one) => one.playState === "paused" && one.currentTime === 200));
    const [download] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Save card" }).click()]);
    const picture = await readFile(await download.path());
    expect("saves a card of 1600 by 900", picture.readUInt32BE(16) === 1600 && picture.readUInt32BE(20) === 900, download.suggestedFilename());
    await page.getByRole("button", { name: "Reset" }).click();
    await page.locator(".code:visible mark").first().waitFor({ state: "detached" });
    checks++;
  }),
  // Someone else's settings run in a frame without an origin. Only settings can start it.
  () => visit("/", {}, async (page) => {
    const spec = EXAMPLES[0].spec;
    const said = await page.evaluate((settings) => new Promise((done) => {
      const frame = Object.assign(document.createElement("iframe"), { src: "/community-frame", title: "test" });
      frame.sandbox = "allow-scripts";
      const heard = [];
      addEventListener("message", (event) => {
        if (event.source !== frame.contentWindow) return;
        heard.push(event.data);
        if (event.data === "ready") for (const message of [{ clonelab: { speed: 1 } }, { spec: "<script>" }, { spec: { ...settings, name: "</script>" } }, { spec: settings }]) frame.contentWindow.postMessage(message, "*");
        if (event.data?.clonelab?.ready) done(heard.length);
      });
      document.body.append(frame);
      setTimeout(() => done(0), 6000);
    }), spec);
    expect("a community frame starts from valid settings only", said === 2, String(said));
  }),
  ...[phone, small].map((options) => () => visit("/", options, heading)),
  ...(config.apiBaseUrl ? [() => visit("/community", {}, async (page) => {
    await page.getByRole("link", { name: shared.title }).click();
    await page.getByRole("heading", { level: 1, name: shared.title }).waitFor();
    const theirs = page.frameLocator(".shared iframe");
    await theirs.locator("body button").first().waitFor();
    await page.getByRole("button", { name: "Copy code" }).click();
    await page.getByText("Copied").first().waitFor();
    await page.waitForTimeout(150);
    expect("a shared item opens, runs and gives its code", (await page.evaluate(() => navigator.clipboard.readText())).includes("clean-room reconstruction"));
  })] : []),
  ...["/community", "/nothing-here"].map((path) => () => visit(path, phone, heading)),
  ...examples.map((path) => () => visit(path, {}, async (page, name) => {
    for (const stack of STACKS) {
      await page.locator(".toolbar").getByRole("tab", { name: stack, exact: true }).click();
      const text = page.frameLocator(".study iframe").locator("body");
      await text.getByText(/\S/).first().waitFor({ state: "attached" });
      expect(`${name} shows its ${stack} code`, (await page.locator(".code:visible").innerText()).length > 500);
    }
  })),
  ...examples.map((path) => () => visit(path, small, heading)),
  // The rebuilt software of each lab, in its page and on its own, on a screen and on a phone.
  ...labs.flatMap((path) => [{}, small].map((options) => () => visit(path, options, async (page, name) => {
    await heading(page, name);
    await page.locator(".stand").scrollIntoViewIfNeeded();
    await page.locator(".stand iframe").waitFor();
    const frame = await (await page.locator(".stand iframe").elementHandle()).contentFrame();
    await frame.waitForFunction(() => document.readyState === "complete" && document.body.innerText.trim().length > 40);
    expect(`${name} runs without going over its frame`, await frame.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth));
    expect(`${name} shows its score`, /\d+\/100/.test((await page.locator(".total").innerText()).replace(/\s/g, "")));
  }))),
  () => visit("/labs/product", {}, async (page) => {
    const inside = page.frameLocator(".stand iframe");
    await inside.locator("form.compose button[type=submit]").click();
    await inside.locator(".gate button.main").click();
    await inside.locator(".gate").waitFor({ state: "detached" });
    expect("the agent changes the API after a yes", /create_/.test(await inside.locator("body").innerText()));
  }),
];
// Three at a time: quick, and light enough for the frame-by-frame reading to stay exact.
await jobs.shift()();
await Promise.all(Array.from({ length: 3 }, async () => { for (let job = jobs.shift(); job; job = jobs.shift()) await job(); }));
await browser.close();
server.close();

for (const failure of failures) console.error(`Failed  ${failure}`);
console.log(`${checks - failures.length} of ${checks} checks passed in ${opened.label}.`);
process.exitCode = failures.length ? 1 : 0;
