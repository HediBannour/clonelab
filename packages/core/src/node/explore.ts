import type { BrowserContext, ElementHandle, JSHandle, Page, Request, Route } from "playwright-core";
import * as z from "zod";
import type { Accessibility, StateChange, StateGraph } from "../schema.ts";
import { LOOK, SCROLL_STEPS } from "../schema.ts";
import { cssValue } from "../vocabulary.ts";
import { clamp } from "./clean.ts";
import { groupRows, motionPreference, namer, scrollEffects, type Seen } from "./page-motion.ts";
import {
  beforeOpen, countMoving, type MotionLog, moveTo, noteScrolled, PANEL_SELECTOR, pickNotes, pickOpeners, pickScrolled, rawFocusSchema, rawMotionSchema, rawOpenSchema, rawScrollSchema,
  type RawMotion, readFocus, readOpened, watchMotion,
} from "./page-probe.ts";
import { pickControls, readLook } from "./page-script.ts";

type Nodes = StateGraph["nodes"];
type Edges = StateGraph["edges"];
type Look = Record<string, string>;

export interface ReadOnly {
  /** From now on, and until the window is closed. A page can wait before it sends, so there is no way back. */
  start: () => Promise<void>;
  refused: () => number;
}

/**
 * Once controls are tried, the page may only read. Anything that would send something, leave the page or open
 * another window is stopped in the browser before it reaches the network. To be called before the page opens:
 * a WebSocket that is already open can only be silenced if it was followed from the start.
 */
export async function onlyReading(context: BrowserContext, page: Page): Promise<ReadOnly> {
  let refused = 0;
  let started = false;
  const check = (route: Route, request: Request) => {
    let elsewhere: boolean;
    try {
      const frame = request.frame();
      elsewhere = frame.page() !== page || (request.isNavigationRequest() && frame === page.mainFrame());
    } catch {
      // No frame yet: this is how the first request of a new window looks. Workers have none either, and may read.
      elsewhere = request.isNavigationRequest();
    }
    if (!elsewhere && /^(?:GET|HEAD)$/.test(request.method())) return route.fallback().catch(() => undefined);
    refused++;
    // "aborted" keeps the current page on screen. Any other reason would replace it with an error page.
    return route.abort("aborted").catch(() => undefined);
  };
  // Nobody can follow what a shared worker sends. Chrome on Android has none, so pages know how to do without.
  await context.addInitScript(() => { delete (globalThis as { SharedWorker?: unknown }).SharedWorker; });
  await context.routeWebSocket(/.*/, (socket) => {
    if (started) {
      refused++;
      return void socket.close().catch(() => undefined);
    }
    const server = socket.connectToServer();
    socket.onMessage((message) => { if (started) refused++; else server.send(message); });
  });
  return {
    refused: () => refused,
    start: async () => {
      started = true;
      await context.route("**/*", check);
    },
  };
}

const drain = async (log: JSHandle<MotionLog>): Promise<RawMotion> => {
  const rows = rawMotionSchema.safeParse(await log.evaluate((one) => one.rows.splice(0)));
  return rows.success ? rows.data : [];
};
const longestOf = (rows: RawMotion) => clamp(Math.max(0, ...rows.map(({ durationMs, delayMs }) => durationMs + delayMs)), 0, 600);

/** Waits until what just started has come to rest, and says what it was. */
async function settle(page: Page, log: JSHandle<MotionLog>): Promise<RawMotion> {
  await page.waitForTimeout(50);
  const rows = await drain(log);
  await page.waitForTimeout(longestOf(rows) + (rows.length ? 20 : 0));
  return rows;
}

interface Part { target: string; rect: Nodes[number]["rect"] }
type Identify = (el: ElementHandle<Element>) => Promise<Part>;

/** The same control has the same name in every list, however it was tried. */
async function identifier(page: Page): Promise<Identify> {
  const register = await page.evaluateHandle(() => new Map<Element, number>());
  const name = namer();
  const names = new Map<number, string>();
  return async (el) => {
    const answer = partSchema.parse(await el.evaluate((node, known) => {
      if (!known.has(node)) known.set(node, known.size);
      const r = node.getBoundingClientRect();
      return { index: known.get(node) ?? 0, tag: (node.getAttribute("role") ?? node.tagName).slice(0, 100), x: r.left + scrollX, y: r.top + scrollY, width: r.width, height: r.height };
    }, register));
    const target = names.get(answer.index) ?? name(answer.tag);
    names.set(answer.index, target);
    return { target, rect: { x: Math.round(answer.x), y: Math.round(answer.y), width: Math.round(clamp(answer.width, 0, 20_000)), height: Math.round(clamp(answer.height, 0, 20_000)) } };
  };
}
const partSchema = z.object({ index: z.number(), tag: z.string().max(100), x: z.number(), y: z.number(), width: z.number(), height: z.number() });
const elementsOf = async (list: JSHandle<Element[]>) => [...(await list.getProperties()).values()].map((handle) => handle.asElement() as ElementHandle<Element> | null).filter((el) => el !== null);

function compare(before: Look, after: Look): StateChange["changes"] {
  return LOOK.filter((property) => before[property] !== after[property]).flatMap((property) => {
    const [from, to] = [cssValue(String(before[property]), 200), cssValue(String(after[property]), 200)];
    return from === null || to === null ? [] : [{ property, from, to }];
  });
}

const timingOf = (rows: RawMotion): { durationMs: number; easing: string | null } => {
  const [longest] = groupRows(rows);
  return { durationMs: Math.round(clamp(longest?.durationMs ?? 0, 0, 600_000)), easing: longest ? cssValue(longest.easing, 2000) : null };
};

export interface Explored {
  states: StateChange[];
  nodes: Nodes;
  edges: Edges;
  opened: StateGraph["opened"];
  seen: Seen[];
  keyboard: Omit<Accessibility["keyboard"], "unreachable" | "positiveTabindex">;
  /** The page stayed open, or went somewhere else, so the last controls were not tried. */
  stopped: boolean;
}

const idOf = (target: string, kind: string) => `${target.replace(" ", "-")}-${kind}`;

/** Points at a few different controls, for real, and compares how they look before and after. */
async function tryHover(page: Page, selector: string | null, log: JSHandle<MotionLog>, identify: Identify, out: Explored): Promise<void> {
  const list = await page.evaluateHandle(pickControls, selector);
  for (const el of (await elementsOf(list)).slice(0, 10)) {
    try {
      const { target, rect } = await identify(el);
      await el.scrollIntoViewIfNeeded({ timeout: 1000 });
      await drain(log);
      const before = await el.evaluate(readLook);
      await el.hover({ timeout: 1000, force: true, noWaitAfter: true });
      const enter = await settle(page, log);
      const changes = compare(before, await el.evaluate(readLook));
      await page.mouse.move(0, 0);
      const exit = await settle(page, log);
      if (!changes.length) continue;
      const id = idOf(target, "hover");
      out.states.push({ target, trigger: "hover", changes });
      out.nodes.push({ id, kind: "hover", target, rect });
      out.edges.push(
        { from: "start", to: id, trigger: "pointer over", ...timingOf(enter), changes: changes.map(({ property }) => property) },
        { from: id, to: "start", trigger: "pointer out", ...timingOf(exit), changes: changes.map(({ property }) => property) },
      );
      if (enter.length) out.seen.push({ kind: "hover", enter, exit });
    } catch {
      // The control moved, vanished or is covered. The others still count.
    }
  }
  await list.dispose();
}

const TABS = 12;

/** Walks through the page with the Tab key, the way someone without a mouse does. */
async function tryKeyboard(page: Page, selector: string | null, identify: Identify, out: Explored): Promise<void> {
  await page.evaluate(() => { (document.activeElement as HTMLElement | null)?.blur(); scrollTo({ top: 0, behavior: "instant" }); });
  const stops: { el: ElementHandle<Element>; part: Part; tag: string; x: number; y: number; focused: Look }[] = [];
  if (selector) {
    // Starts from the part that was asked for, not from the top of the page.
    await page.evaluate((css) => { document.querySelector(css)?.querySelector<HTMLElement>("a[href],button,input,select,textarea,summary,[tabindex='0']")?.focus(); }, selector);
  }
  const { keyboard } = out;
  for (let press = 0; press < TABS; press++) {
    if (press > 0 || !selector) await page.keyboard.press("Tab");
    keyboard.pressed++;
    // A ring can fade in. Reading at once would miss it.
    await page.waitForTimeout(90);
    const el = (await page.evaluateHandle(() => document.activeElement ?? document.body)).asElement() as ElementHandle<Element> | null;
    const at = el && rawFocusSchema.safeParse(await el.evaluate(readFocus, selector));
    if (!el || !at?.success || at.data.stop) break;
    const last = stops.at(-1);
    if (last && (await el.evaluate((node, other) => node === other, last.el))) {
      keyboard.trapped = true;
      break;
    }
    if (last && at.data.y < last.y - 40 && at.data.x <= last.x + 20) keyboard.jumps++;
    stops.push({ el, part: await identify(el), ...at.data, focused: await el.evaluate(readLook) });
  }
  await page.evaluate(() => { (document.activeElement as HTMLElement | null)?.blur(); });
  await page.waitForTimeout(300);
  keyboard.reached = stops.length;
  const looks = new Set<string>();
  for (const { el, tag, part: { target, rect }, focused } of stops) {
    const changes = compare(await el.evaluate(readLook).catch(() => focused), focused);
    if (!changes.length) continue;
    keyboard.visibleFocus++;
    const look = JSON.stringify([tag, changes]);
    if (looks.has(look) || looks.size === 6) continue;
    looks.add(look);
    const id = idOf(target, "focus-visible");
    out.states.push({ target, trigger: "focus-visible", changes });
    out.nodes.push({ id, kind: "focus-visible", target, rect });
    out.edges.push(
      { from: "start", to: id, trigger: "Tab", durationMs: 0, easing: null, changes: changes.map(({ property }) => property) },
      { from: id, to: "start", trigger: "blur", durationMs: 0, easing: null, changes: changes.map(({ property }) => property) },
    );
  }
}

interface Box { x: number; y: number; width: number; height: number }
function sideOf(control: Box, panel: Box): StateGraph["opened"][number]["side"] {
  if (panel.y >= control.y + control.height - 4) return "below";
  if (panel.y + panel.height <= control.y + 4) return "above";
  if (panel.x >= control.x + control.width - 4) return "right";
  if (panel.x + panel.width <= control.x + 4) return "left";
  return "over";
}

/** Runs in the page. Whether a click in the middle of an element would reach it. */
const isOnTop = (el: Element): boolean => {
  el.scrollIntoView({ block: "nearest", behavior: "instant" });
  const { x, y, width, height } = el.getBoundingClientRect();
  const hit = document.elementFromPoint(x + width / 2, y + height / 2);
  return hit !== null && (el.contains(hit) || hit.contains(el));
};

/** Something covered will stay covered, so it gets a second. Something in plain sight that does not answer is on a busy computer. */
async function press(el: ElementHandle<Element>): Promise<void> {
  await el.click({ timeout: (await el.evaluate(isOnTop)) ? 6000 : 1000, noWaitAfter: true });
}

/** Opens and closes what opens here: a menu, a tab, a question and its answer. See `pickOpeners` for what is left alone. */
async function tryOpening(page: Page, selector: string | null, log: JSHandle<MotionLog>, identify: Identify, out: Explored): Promise<void> {
  const list = await page.evaluateHandle(pickOpeners, selector);
  const place = () => { const { origin, pathname } = new URL(page.url()); return origin + pathname; };
  const here = place();
  for (const el of await elementsOf(list)) {
    try {
      const { target, rect } = await identify(el);
      const bag = await el.evaluateHandle(beforeOpen, PANEL_SELECTOR);
      const look = async () => {
        const answer = rawOpenSchema.safeParse(await bag.evaluate(readOpened, PANEL_SELECTOR));
        return answer.success ? answer.data : null;
      };
      await drain(log);
      if ((await look())?.open) continue;
      await press(el);
      const enter = await settle(page, log);
      const open = await look();
      if (place() !== here) { out.stopped = true; break; }
      if (!open?.open) continue;

      let closes: StateGraph["opened"][number]["closes"] = "stays open";
      let exit: RawMotion = [];
      const isTab = open.shows === "tab panel";
      if (!isTab && open.shows !== "details") {
        await page.keyboard.press("Escape");
        exit = await settle(page, log);
        if (!(await look())?.open) closes = "Escape";
      }
      if (closes === "stays open") {
        // A tab goes back by opening the first one again. Anything else closes with a second press.
        const back = isTab ? (await bag.evaluateHandle(({ tab }) => tab)).asElement() : el;
        if (back) await press(back);
        exit = await settle(page, log);
        if (!(await look())?.open) closes = "click";
      }
      const id = idOf(target, "open");
      const panel = open.panel;
      const size = (value: number) => Math.round(clamp(value, 0, 20_000));
      out.nodes.push({ id, kind: "open", target, rect });
      out.edges.push({ from: "start", to: id, trigger: "click", ...timingOf(enter), changes: ["content"] });
      if (closes !== "stays open") out.edges.push({ from: id, to: "start", trigger: closes, ...timingOf(exit), changes: ["content"] });
      out.opened.push({ target, shows: open.shows, side: panel ? sideOf(open.control, panel) : "over", width: size(panel?.width ?? 0), height: size(panel?.height ?? 0), closes });
      if (enter.length) out.seen.push({ kind: "open", enter, exit });
      // Whatever stays open may cover the rest of the page.
      if (closes === "stays open") { out.stopped = true; break; }
    } catch {
      // Covered, gone, or it did not answer. The others still count.
    }
  }
  await list.dispose();
}

/** Uses the page the way a careful visitor would: points, tabs, opens what only opens, and puts it back. */
export async function explore(page: Page, selector: string | null, interact: boolean, guard: ReadOnly): Promise<Explored> {
  const out: Explored = {
    states: [], nodes: [{ id: "start", kind: "start", target: null, rect: null }], edges: [], opened: [], seen: [],
    keyboard: { pressed: 0, reached: 0, visibleFocus: 0, jumps: 0, trapped: false }, stopped: false,
  };
  await guard.start();
  const log = await page.evaluateHandle(watchMotion);
  try {
    const identify = await identifier(page);
    await tryHover(page, selector, log, identify, out);
    await tryKeyboard(page, selector, identify, out);
    if (interact) await tryOpening(page, selector, log, identify, out);
  } finally {
    await log.evaluate((one) => { one.stop(); }).catch(() => undefined);
  }
  return out;
}

/** Scrolls to five places and compares them. Returns to the top. */
export async function readScroll(page: Page, selector: string | null): Promise<StateGraph["scroll"]> {
  const bag = await page.evaluateHandle(pickScrolled, selector);
  for (const step of SCROLL_STEPS) {
    await bag.evaluate(moveTo, step / 100);
    // Long enough for a reveal to finish. Smooth scrolling libraries need a moment to catch up as well.
    await page.waitForTimeout(step === 0 ? 60 : 320);
    await bag.evaluate(noteScrolled);
  }
  const answer = z.array(rawScrollSchema).max(SCROLL_STEPS.length).safeParse(await bag.evaluate(pickNotes));
  await page.evaluate(() => { scrollTo({ top: 0, behavior: "instant" }); });
  await page.waitForTimeout(200);
  await bag.dispose();
  if (!answer.success) return null;
  const samples = answer.data;
  const [start, end] = samples[0]?.range ?? [0, 0];
  const distance = Math.round(clamp(end - start, 0, 5_000_000));
  return distance < 40 ? null : { distance, effects: scrollEffects(samples) };
}

/** Asks the page for less motion, and counts what still moves. */
export async function readMotionPreference(page: Page, selector: string | null, declared: boolean): Promise<Accessibility["reducedMotion"]> {
  const count = async () => Number(await page.evaluate(countMoving, selector)) || 0;
  const before = await count();
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.waitForTimeout(150);
  const after = await count();
  await page.emulateMedia({ reducedMotion: "no-preference" });
  return motionPreference(declared, before, after);
}
