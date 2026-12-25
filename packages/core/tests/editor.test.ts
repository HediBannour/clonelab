import { afterAll, describe, it } from "vitest";
import type { Page } from "playwright-core";
import { bezierAt, CURVE_EDITOR_CSS, curveOfSpec, EXAMPLES, generateCode, mountCurveEditor, springAt, springSettleMs, tuneOf, withRemote, type Example, type Tune } from "../src/index.ts";
import { openBrowser } from "../src/node/index.ts";

const opened = await openBrowser();
const browser = opened.browser;
afterAll(async () => { await browser?.close(); });

const text = (value: unknown) => JSON.stringify(value).replace(/</g, "\\u003c");
/** The editor and a component without an origin, as `clonelab preview` shows them. */
async function open({ spec }: Example, options = {}): Promise<Page> {
  const page = await browser!.newPage({ viewport: { width: 900, height: 900 }, ...options });
  page.setDefaultTimeout(8000);
  const { points, durationMs } = curveOfSpec(spec);
  const component = withRemote(generateCode(spec, "css").files[0]!.content, spec);
  const body = `<!doctype html><style>body { --line: #333; --text: #fff; --muted: #999; --surface: #000; background: #000; } iframe { width: 100%; height: 420px; }${CURVE_EDITOR_CSS}</style>
<div id="editor"></div><iframe id="frame" sandbox="allow-scripts" src="/frame"></iframe>
<script>${[bezierAt, springAt, springSettleMs, mountCurveEditor].map(String).join("\n")}
window.tunes = [];
mountCurveEditor(document.getElementById("editor"), { original: ${text({ points, durationMs })}, start: ${text(tuneOf(spec))}, exact: true, maths: { bezierAt, springAt, springSettleMs }, frame: () => document.getElementById("frame"), onChange: (tune) => tunes.push(tune) });</script>`;
  // Nothing is served for real: both pages are answered here.
  await page.route("**/*", (route) => route.fulfill({ contentType: "text/html; charset=utf-8", body: route.request().url().endsWith("/frame") ? component : body }));
  await page.goto("http://editor.test/");
  return page;
}
const lastTune = (page: Page) => page.evaluate(() => (window as unknown as { tunes: (Tune | null)[] }).tunes.at(-1));
const component = (page: Page) => page.frames()[1]!;
/** What the browser is running in the component, and how far each part is. */
const running = (page: Page) => component(page).evaluate(() => document.getAnimations().map((one) => {
  const { duration, easing } = one.effect!.getTiming();
  return { state: one.playState, at: Number(one.currentTime), duration: Number(duration), easing: String(easing), progress: Number(one.effect!.getComputedTiming().progress), rate: one.playbackRate, transition: one instanceof CSSTransition && !["display", "overlay"].includes(one.transitionProperty) };
}));

describe.skipIf(!browser).concurrent("the curve editor, in a browser", () => {
  it.for(EXAMPLES.filter(({ slug }) => slug !== "scroll-story").map((example) => [example.slug, example] as const))("%s follows the curve that was chosen, at the moment that was chosen", async ([, example], { expect }) => {
    const page = await open(example);
    try {
      await page.getByRole("button", { name: "Bezier" }).click();
      const curve = page.getByLabel("cubic-bezier values");
      await curve.fill("cubic-bezier(0.1, 0.9, 0.3, 1.2);");
      await curve.press("Enter");
      await page.getByLabel("Duration, exact value").fill("600");
      expect(await lastTune(page)).toMatchObject({ mode: "bezier", bezier: [0.1, 0.9, 0.3, 1.2], durationMs: 600 });

      const time = page.getByLabel("Moment of the movement");
      await time.fill("150");
      const held = () => running(page).then((all) => all.filter(({ duration, state }) => state === "paused" && duration === 600));
      await expect.poll(async () => (await held()).length).toBeGreaterThan(0);
      for (const { at, easing, progress, transition } of await held()) {
        expect(at).toBe(150);
        if (!transition) continue;
        expect(easing).toBe("cubic-bezier(0.1, 0.9, 0.3, 1.2)");
        expect(progress).toBeCloseTo(bezierAt([0.1, 0.9, 0.3, 1.2], 0.25), 2);
      }

      // Another curve while it is held: the same moment, somewhere else on the way.
      await page.getByRole("button", { name: "Spring" }).click();
      await page.getByLabel("Stiffness, exact value").fill("640");
      const tune = (await lastTune(page))!;
      expect(tune).toMatchObject({ mode: "spring", spring: { stiffness: 640 } });
      const ms = Math.round(springSettleMs(tune.spring));
      await expect.poll(async () => (await running(page)).some(({ duration, state, at }) => state === "paused" && Math.abs(duration - ms) < 1 && Math.abs(at - 150) < 1)).toBe(true);
      for (const { duration, progress, transition } of await running(page)) {
        if (transition && Math.abs(duration - ms) < 1) expect(Math.abs(progress - springAt(tune.spring, 0.15))).toBeLessThan(0.01);
      }

      // Back to the start: the component runs its own code again.
      await page.getByRole("button", { name: "Reset" }).click();
      expect(await lastTune(page)).toBeNull();
      await expect.poll(() => component(page).evaluate(() => document.documentElement.getAttribute("style") ?? "")).toBe("");
    } finally {
      await page.close();
    }
  });

  it.for(["command-palette", "spring-drawer", "pill-navigation"])("%s stays where it is held, even when it was moving", async (slug, { expect }) => {
    const page = await open(EXAMPLES.find((example) => example.slug === slug)!);
    try {
      await page.getByRole("button", { name: "Bezier" }).click();
      await page.getByLabel("Duration, exact value").fill("600");
      const time = page.getByLabel("Moment of the movement");
      const held = () => running(page).then((all) => all.filter(({ duration, state, at }) => state === "paused" && Math.abs(duration - 600) < 1 && at === 150).length);
      // Some turns open and some close: each of them is caught on its way.
      for (let turn = 0; turn < 4; turn++) {
        await page.getByRole("button", { name: "Play" }).click();
        await page.waitForTimeout(200);
        await time.fill("150");
        await expect.poll(held).toBeGreaterThan(0);
        await page.waitForTimeout(100);
        expect(await held()).toBeGreaterThan(0);
      }
      // The component says that it started before it hears that it is held. A change must still keep it held.
      await component(page).evaluate(() => { parent.postMessage({ clonelab: { started: 600 } }, "*"); });
      await page.waitForTimeout(50);
      await page.getByLabel("Duration, exact value").fill("800");
      // A change that is not held plays 280 ms later.
      await page.waitForTimeout(400);
      await expect.poll(async () => (await running(page)).some(({ duration, state, at }) => state === "paused" && Math.abs(duration - 800) < 1 && at === 150)).toBe(true);
    } finally {
      await page.close();
    }
  });

  it("can be used without a mouse, and gives the focus back", async ({ expect }) => {
    const page = await open(EXAMPLES.find(({ slug }) => slug === "spring-drawer")!);
    try {
      await page.getByRole("button", { name: "Bezier" }).click();
      const point = page.getByRole("slider", { name: "First control point" });
      const before = (await lastTune(page))!.bezier;
      await point.focus();
      await page.keyboard.press("ArrowRight");
      await page.keyboard.press("Shift+ArrowDown");
      const after = (await lastTune(page))!.bezier;
      expect(after[0]).toBeCloseTo(before[0] + 0.01, 5);
      expect(after[1]).toBeCloseTo(before[1] - 0.1, 5);
      expect(await point.getAttribute("aria-valuetext")).toBe(`${after[0]} in time, ${after[1]} in progress`);
      // Changes play by themselves, 280 ms later. Every second play of a drawer sends it back.
      const isOpen = () => component(page).evaluate(() => new Promise<boolean>((resolve) => { setTimeout(() => { resolve(document.querySelector("dialog")!.open); }, 60); }));
      await page.evaluate(() => new Promise((resolve) => { setTimeout(resolve, 400); }));
      const play = page.getByRole("button", { name: "Play" });
      await play.focus();
      if (await isOpen()) {
        await page.keyboard.press("Enter");
        await expect.poll(isOpen).toBe(false);
      }
      // The drawer is a dialog: opening it takes the focus away.
      await page.keyboard.press("Enter");
      await expect.poll(isOpen).toBe(true);
      await page.waitForTimeout(400);
      expect(await play.evaluate((element) => element === document.activeElement)).toBe(true);
    } finally {
      await page.close();
    }
  });

  it("plays once when Play is pressed just after a change", async ({ expect }) => {
    const page = await open(EXAMPLES.find(({ slug }) => slug === "spring-drawer")!);
    try {
      const plays = await page.evaluate(() => new Promise<number>((resolve) => {
        const target = (document.getElementById("frame") as HTMLIFrameElement).contentWindow!;
        const send = target.postMessage.bind(target);
        let count = 0;
        const seen = new Proxy(target, { get: (_, name) => (name === "postMessage" ? (said: { clonelab: { play?: true } }, to: string) => { if (said.clonelab.play) count++; send(said, to); } : undefined) });
        Object.defineProperty(document.getElementById("frame"), "contentWindow", { get: () => seen });
        [...document.querySelectorAll("button")].find((one) => one.textContent === "Bezier")!.click();
        document.querySelector<HTMLButtonElement>(".ce-play")!.click();
        setTimeout(() => { resolve(count); }, 700);
      }));
      expect(plays).toBe(1);
    } finally {
      await page.close();
    }
  });

  it("drags a control point, and slows everything down", async ({ expect }) => {
    const page = await open(EXAMPLES[0]!);
    try {
      await page.getByRole("button", { name: "Bezier" }).click();
      const before = (await lastTune(page))!.bezier;
      const box = (await page.locator(".ce-handle").nth(1).locator("circle").last().boundingBox())!;
      const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
      await page.mouse.move(x, y);
      await page.mouse.down();
      await page.mouse.move(x + 50, y + 40, { steps: 4 });
      await page.mouse.up();
      const after = (await lastTune(page))!.bezier;
      expect(after[2]).toBeGreaterThan(before[2] + 0.02);
      expect(after[3]).toBeLessThan(before[3] - 0.1);
      expect(after.slice(0, 2)).toEqual(before.slice(0, 2));
      // Far outside the drawing: the values stop at their limits.
      await page.mouse.move(x + 50, y + 40);
      await page.mouse.down();
      await page.mouse.move(5000, -5000, { steps: 2 });
      await page.mouse.up();
      expect((await lastTune(page))!.bezier[2]).toBeLessThanOrEqual(1);

      await page.getByRole("button", { name: "0.25×" }).click();
      await expect.poll(async () => (await running(page)).some(({ rate, state }) => rate === 0.25 && state === "running")).toBe(true);
    } finally {
      await page.close();
    }
  });

  it("says so when there is no timeline to hold: a scroll, or less motion", async ({ expect }) => {
    const story = await open(EXAMPLES.find(({ slug }) => slug === "scroll-story")!);
    const calm = await open(EXAMPLES[0]!, { reducedMotion: "reduce" });
    try {
      for (const page of [story, calm]) {
        const time = page.getByLabel("Moment of the movement");
        await time.fill("80");
        await expect.poll(() => time.isDisabled()).toBe(true);
      }
    } finally {
      await Promise.all([story.close(), calm.close()]);
    }
  });

  it("listens to nobody but the window that shows it, and ignores what is not an order", async ({ expect }) => {
    const page = await open(EXAMPLES[0]!);
    try {
      await expect.poll(() => component(page).evaluate(() => document.readyState)).toBe("complete");
      const style = () => component(page).evaluate(() => document.documentElement.getAttribute("style") ?? "");
      await component(page).evaluate(() => { window.postMessage({ clonelab: { curve: { ease: "linear", ms: 5 } } }, "*"); });
      await page.evaluate(() => {
        const frame = document.querySelector("iframe")!.contentWindow!;
        for (const wrong of [null, "play", { clonelab: null }, { clonelab: { constructor: 1, toString: 1, __proto__: 1 } }, { clonelab: { curve: { ease: "red; background: url(//evil.test)", ms: "x" } } }]) frame.postMessage(wrong, "*");
      });
      await page.waitForTimeout(200);
      expect(await style()).not.toContain("5ms");
      // The value stays inside one variable: it cannot become another declaration.
      expect(await component(page).evaluate(() => document.documentElement.style.background)).toBe("");
    } finally {
      await page.close();
    }
  });
});
