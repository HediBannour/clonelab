import { readFile, stat } from "node:fs/promises";
import { join } from "node:path";
import type { Browser, BrowserContext, Page } from "playwright-core";
import * as z from "zod";
import { generateCode, kebab, PATTERNS } from "../codegen/index.ts";
import { cssMotion } from "../codegen/shared.ts";
import { labDistance, parseColor, rgbToOklab } from "../color.ts";
import { curveOfSpec } from "../describe.ts";
import { EXAMPLES } from "../examples.ts";
import { curveFromCss, pointsAt, progressOf, resample } from "../physics.ts";
import type { Accessibility, Analysis, ComponentSpec, VerifyResult } from "../schema.ts";
import { verifySchema } from "../schema.ts";
import { type Check, toResult } from "../score.ts";
import { ensureContrast } from "../spec.ts";
import { closing, CUT_OFF, openBrowser } from "./browser.ts";
import { clamp } from "./clean.ts";
import { CloneLabError } from "./errors.ts";
import { explore, type Explored, onlyReading, readMotionPreference } from "./explore.ts";
import { contrastOf, targetsOf } from "./page-motion.ts";
import { collectAccess, type RawAccess, rawAccessSchema } from "./page-probe.ts";
import { ledgerOfAnalysis, readLedger, settleLedger } from "./ledger.ts";
import { openAnalysis, type StoredAnalysis, writeInside } from "./store.ts";
import { comeToRest, countMovers, type RawStructure, readShift, readStructure, type RunRow, runRowSchema, structureSchema, watchRun } from "./verify-page.ts";

const ADDRESS = "http://reconstruction.invalid/";
/** The page may run its own script and nothing else. It is also cut from the network below. */
const POLICY = "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:; font-src data:; form-action 'none'; base-uri 'none'";

const MOVES = /^(?:transform|translate|scale|rotate|offset|clip-path|--|left|right|top|bottom|inset|width|height|max-|min-|margin|padding|grid|flex|gap|font-size)/;
/** The browser recalculates the page at every frame for these. */
const LAYOUT = /^(?:left|right|top|bottom|inset|width|height|max-|min-|margin|padding|grid|flex|gap|font-size|line-height|border-(?:\w+-)?width|letter-spacing)/;
const PAINTED = /^(?:clip-path|background-position|mask|--)/;

interface Measured {
  problems: string[];
  outside: string[];
  shift: number;
  played: boolean;
  rows: RunRow[][];
  movers: number;
  idle: number;
  structure: { width: number; reading: RawStructure }[];
  access: RawAccess[];
  used: Explored;
  preference: Accessibility["reducedMotion"];
  calmMovers: number;
  calmRows: RunRow[];
  ownExit: boolean;
}

const parse = <T>(schema: z.ZodType<T>, value: unknown): T => {
  const answer = schema.safeParse(value);
  if (!answer.success) throw new CloneLabError("The reconstruction answered in a way that cannot be measured.", "Open the file in a browser and look at the console.");
  return answer.data;
};

async function open(browser: Browser, html: string, options: Parameters<Browser["newContext"]>[0], notes?: Pick<Measured, "problems" | "outside">): Promise<{ context: BrowserContext; page: Page }> {
  const context = await browser.newContext({ deviceScaleFactor: 1, acceptDownloads: false, serviceWorkers: "block", ...options });
  await context.route("**/*", (route, request) => {
    if (request.url() === ADDRESS) return route.fulfill({ status: 200, contentType: "text/html; charset=utf-8", headers: { "content-security-policy": POLICY }, body: html });
    if (request.url() === `${ADDRESS}favicon.ico`) return route.fulfill({ status: 204, body: "" });
    notes?.outside.push(request.url());
    return route.abort("aborted");
  });
  const page = await context.newPage();
  page.on("dialog", (dialog) => void dialog.dismiss().catch(() => undefined));
  page.on("pageerror", (error) => notes?.problems.push(error.message));
  page.on("console", (message) => { if (message.type() === "error" || message.type() === "warning") notes?.problems.push(message.text()); });
  return { context, page };
}

/** A page that tries to leave at once never says it has loaded. It is there all the same. */
async function arrive(page: Page): Promise<void> {
  await page.goto(ADDRESS, { waitUntil: "commit", timeout: 15_000 });
  await page.waitForFunction(() => document.readyState !== "loading", undefined, { timeout: 5000 }).catch(() => undefined);
  await page.waitForTimeout(50);
}

/** Plays the component by the same means as a person: `turn` counts up, because half of the turns go back. */
async function playOnce(page: Page, spec: ComponentSpec, turn: number): Promise<boolean> {
  const { play, parts } = PATTERNS[spec.pattern];
  const { root } = parts(spec);
  return page.evaluate(`(() => { const root = document.querySelector(${JSON.stringify(`.${root}`)}); if (!root) return false; const turn = ${turn}; ${play ?? "for (const animation of root.getAnimations({ subtree: true })) { animation.cancel(); animation.play(); }"}; return true; })()`)
    .then((done) => done === true, () => false);
}

async function measure(browser: Browser, html: string, spec: ComponentSpec): Promise<Measured> {
  const problems: string[] = [];
  const outside: string[] = [];
  const main = async () => {
    const { context, page } = await open(browser, html, { viewport: { width: 1440, height: 900 }, reducedMotion: "no-preference" }, { problems, outside });
    try {
      await arrive(page);
      const log = await page.evaluateHandle(watchRun);
      const drain = async () => parse(z.array(runRowSchema).max(200), await log.evaluate((one) => one.rows.splice(0)));
      const rows: RunRow[][] = [];
      const loaded = await drain();
      await page.evaluate(comeToRest, 6000);
      await page.waitForTimeout(100);
      const access = [parse(rawAccessSchema, await page.evaluate(collectAccess, null))];
      const idle = await page.evaluate(countMovers, 300);
      let played = true;
      let movers = 0;
      for (let turn = 0; turn < 4; turn++) {
        const moving = turn === 0 ? page.evaluate(countMovers, 250) : null;
        if (turn === 0) await page.waitForTimeout(40);
        if (!(await playOnce(page, spec, turn))) played = false;
        movers = Math.max(movers, (await moving) ?? 0);
        await page.waitForTimeout(40);
        await page.evaluate(comeToRest, 6000);
        rows.push(await drain());
        // What only shows after the first turn has to be readable as well: a drawer, a result, a menu.
        if (turn === 0) access.push(parse(rawAccessSchema, await page.evaluate(collectAccess, null)));
      }
      if (loaded.length) rows.unshift(loaded);
      const shift = Number(await page.evaluate(readShift)) || 0;
      await log.evaluate((one) => { one.stop(); });
      return { rows, access, idle, played, movers, shift };
    } finally {
      await context.close();
    }
  };
  const sizes = async () => {
    const { context, page } = await open(browser, html, { viewport: { width: 1440, height: 900 } });
    try {
      await arrive(page);
      // A part on its way in is not aligned with anything yet.
      await page.evaluate(comeToRest, 4000);
      const structure: Measured["structure"] = [];
      for (const width of [1440, 390, 320]) {
        await page.setViewportSize({ width, height: 844 });
        await page.waitForTimeout(120);
        structure.push({ width, reading: parse(structureSchema, await page.evaluate(readStructure)) });
      }
      return structure;
    } finally {
      await context.close();
    }
  };
  const used = async () => {
    const { context, page } = await open(browser, html, { viewport: { width: 1440, height: 900 }, reducedMotion: "no-preference" });
    try {
      await arrive(page);
      await page.waitForTimeout(600);
      const preference = await readMotionPreference(page, null, /prefers-reduced-motion/.test(html));
      return { used: await explore(page, null, true, await onlyReading(context, page)), preference };
    } finally {
      await context.close();
    }
  };
  const calm = async () => {
    const { context, page } = await open(browser, html, { viewport: { width: 1440, height: 900 }, reducedMotion: "reduce" });
    try {
      await arrive(page);
      const log = await page.evaluateHandle(watchRun);
      await page.waitForTimeout(150);
      let calmMovers = 0;
      for (let turn = 0; turn < 2; turn++) {
        const moving = page.evaluate(countMovers, 350);
        await playOnce(page, spec, turn);
        calmMovers = Math.max(calmMovers, await moving);
      }
      return { calmMovers, calmRows: parse(z.array(runRowSchema).max(200), await log.evaluate((one) => one.rows)) };
    } finally {
      await context.close();
    }
  };
  // Four windows of one browser. Each mostly waits, so together they take the time of the longest.
  const [first, structure, second, third] = await Promise.all([main(), sizes(), used(), calm()]);
  return { problems, outside, ...first, structure, ...second, ...third, ownExit: /var\(--exit\b/.test(html) };
}

const moving = (row: RunRow) => !row.loops && row.durationMs > 20 && row.properties.some((property) => MOVES.test(property));
/** The shape a movement really had: read from the element, or from its easing when it moves something else than itself. */
function shapeOf(row: RunRow): number[] | null {
  const progress = row.poses.length > 6 ? progressOf(row.poses, [1, 1, 200, 200, 2]) : null;
  if (progress) return resample(progress.map((p, i) => ({ t: i / (progress.length - 1), p })));
  return curveFromCss("m1", row.easing, row.durationMs)?.points ?? null;
}
const rmse = (a: readonly number[], b: readonly number[]) => Math.sqrt(a.reduce((sum, p, i) => sum + (p - pointsAt(b, i / (a.length - 1))) ** 2, 0) / a.length);

const between = (value: number, good: number, bad: number) => clamp((bad - value) / (bad - good), 0, 1);
const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? "" : "s"}`;

function structureChecks({ structure }: Measured, spec: ComponentSpec, source: Analysis | null): Check[] {
  const wide = structure[0]?.reading;
  const stuck = structure.filter(({ reading }) => reading.overflow > 0);
  const cut = structure.filter(({ reading }) => reading.clipped > 0);
  const groups = structure.reduce((sum, { reading }) => sum + reading.groups, 0);
  const aligned = structure.reduce((sum, { reading }) => sum + reading.aligned, 0);

  // The colours that were chosen, and the ones that were measured: a part can be given its own colour back.
  const measured = source?.tokens.colors.map(({ hex }) => hex) ?? [];
  const palette = [spec.tokens.background, spec.tokens.surface, spec.tokens.raised, spec.tokens.text, spec.tokens.muted, spec.tokens.accent, spec.tokens.accentText, ...measured].flatMap((hex) => parseColor(hex) ?? []).map(rgbToOklab);
  const painted = (wide?.colors ?? []).flatMap((css) => { const color = parseColor(css); return color && color.a > 0.5 ? [rgbToOklab(color)] : []; });
  const own = painted.filter((color) => palette.some((known) => labDistance(known, color) < 0.05)).length;

  const expected = spec.pattern === "layout" && source ? spec.sections.map(({ columns }) => columns) : [];
  const built = wide?.sections.map(({ columns }) => columns) ?? [];
  const same = expected.filter((columns, i) => Math.abs((built[i] ?? 0) - columns) <= (columns > 2 ? 1 : 0) || columns <= 1).length;
  return [
    {
      name: "Fits every width", outOf: 8, part: 1 - stuck.length / Math.max(1, structure.length),
      detail: stuck.length ? `Slides sideways at ${stuck.map(({ width, reading }) => `${width} px, by ${Math.round(reading.overflow)} px`).join("; ")}.` : "Nothing sticks out at 1440, 390 and 320 px.",
      ...(stuck.length && { problem: `The page slides sideways at ${stuck.map(({ width }) => `${width} px`).join(" and ")}.`, fix: "Give the widest block `max-width: 100%` and `min-width: 0`, and let rows wrap with `flex-wrap: wrap`." }),
    },
    {
      name: "Nothing is cut", outOf: 5, part: 1 - cut.length / Math.max(1, structure.length),
      detail: cut.length ? `${plural(Math.max(...cut.map(({ reading }) => reading.clipped)), "text")} cut at ${cut.map(({ width }) => `${width} px`).join(", ")}.` : "Every text is shown in full.",
      ...(cut.length && { problem: `Text is cut at ${cut.map(({ width }) => `${width} px`).join(" and ")}.`, fix: "Let the text wrap, or give its box `min-width: 0` and a height that follows the content." }),
    },
    {
      name: "Alignment", outOf: 5, part: groups ? clamp((aligned / groups - 0.5) / 0.45, 0, 1) : null,
      detail: groups ? `${aligned} of ${groups} groups share an edge or a centre line.` : "There is no group to compare.",
      ...(groups && aligned / groups < 0.95 && { problem: `${groups - aligned} of ${groups} groups of elements share no edge and no centre line.`, fix: "Put them in one flex or grid container with `align-items` and a single `gap`, without margins of their own." }),
    },
    expected.length
      ? {
          name: "Proportions of the original", outOf: 7, part: same / expected.length,
          detail: `${same} of ${expected.length} sections have the number of columns that was measured.`,
          ...(same < expected.length && { problem: `${expected.length - same} section(s) do not have the measured number of columns.`, fix: `Measured columns, in order: ${expected.join(", ")}. Set \`grid-template-columns\` accordingly at 1024 px and above.` }),
        }
      : {
          name: "Tokens in use", outOf: 7, part: painted.length ? clamp((own / painted.length - 0.4) / 0.5, 0, 1) : null,
          detail: `${own} of ${painted.length} painted colours come from the tokens.`,
          ...(painted.length && own / painted.length < 0.9 && { problem: `${painted.length - own} colour(s) are not in the tokens of this component.`, fix: "Use the variables declared at the top of the file: --background, --surface, --raised, --text, --muted, --accent." }),
        },
  ];
}

function techniqueChecks({ problems, outside, shift, rows, idle }: Measured): Check[] {
  const used = [...new Set(rows.flat().filter(({ durationMs }) => durationMs > 20).flatMap(({ properties }) => properties))];
  const layout = used.filter((property) => LAYOUT.test(property));
  const painted = used.filter((property) => PAINTED.test(property));
  return [
    {
      name: "Clean console", outOf: 7, part: problems.length ? 0 : 1,
      detail: problems.length ? `${plural(problems.length, "message")}. First: ${problems[0]?.slice(0, 160)}` : "No error, no warning.",
      ...(problems.length && { problem: `The console shows ${plural(problems.length, "error or warning")}: ${problems[0]?.slice(0, 160)}`, fix: "Fix the first message, then verify again: the others often follow from it." }),
    },
    {
      name: "Self-contained", outOf: 3, part: outside.length ? 0 : 1,
      detail: outside.length ? `${plural(outside.length, "request")} to somewhere else.` : "Nothing is loaded from elsewhere.",
      ...(outside.length && { problem: `The file asks for ${plural(outside.length, "thing")} from elsewhere, such as ${outside[0]?.slice(0, 120)}`, fix: "Put it in the file, or remove it. A font can come from the system." }),
    },
    {
      name: "Stable layout", outOf: 5, part: between(shift, 0.05, 0.25),
      detail: `Layout shift of ${shift.toFixed(3)} while loading and playing. Under 0.1 is good.`,
      ...(shift > 0.05 && { problem: `The page shifts by ${shift.toFixed(3)} while the component plays.`, fix: "Reserve the space before it is filled: a fixed height, `aspect-ratio`, or a position that does not push what follows." }),
    },
    {
      name: "Cheap to animate", outOf: 7, part: used.length ? (layout.length ? 0 : painted.length ? 0.85 : 1) : null,
      detail: used.length ? `Animated: ${used.slice(0, 8).join(", ")}.` : "Nothing was animated.",
      ...(layout.length && { problem: `These are animated and make the browser lay the page out again at each frame: ${layout.join(", ")}.`, fix: `Animate \`transform\` and \`opacity\` instead: \`translate\` for a position, \`scale\` for a size.${layout.some((property) => /height/.test(property)) ? " A height is worth keeping only when what follows has to move with it." : ""}` }),
      ...(!layout.length && painted.length && { problem: `${painted.join(", ")} is repainted at each frame.`, fix: "This is fine for a small area. For a large one, use `transform` and `opacity`." }),
    },
    {
      name: "Rests when idle", outOf: 3, part: idle ? 0 : 1,
      detail: idle ? `${plural(idle, "element")} move while nobody touches anything.` : "Nothing moves until someone acts.",
      ...(idle && { problem: `${plural(idle, "element")} keep moving while nobody touches the component.`, fix: "Stop the loop when it has nothing new to draw, or start it on hover and focus only." }),
    },
  ];
}

function accessibilityChecks({ access, used, preference, calmMovers, calmRows }: Measured): Check[] {
  // Twice the same page, before and after it was used: a text that fails in one state fails.
  const contrast = access.map(({ text }) => contrastOf(text)).sort((a, b) => b.checked - b.passAA - (a.checked - a.passAA))[0];
  const targets = access.map((one) => targetsOf(one.targets, "desktop")).sort((a, b) => b.tooSmall - a.tooSmall || b.acceptable - a.acceptable)[0];
  const names = [...access].sort((a, b) => b.missingNames - a.missingNames)[0];
  const worst = contrast?.pairs.find(({ passes }) => !passes);
  const { keyboard } = used;
  const still = calmRows.filter((row) => moving(row) && row.durationMs > 60);
  const respects = calmMovers === 0 && still.length === 0;
  const images = names?.imagesWithoutAlt ?? 0;
  const missing = (names?.missingNames ?? 0) + images;
  return [
    {
      name: "Contrast", outOf: 7, part: contrast?.checked ? clamp((contrast.passAA / contrast.checked - 0.5) * 2, 0, 1) : null,
      detail: contrast?.checked ? `${contrast.passAA} of ${contrast.checked} texts reach AA, ${contrast.passAAA} reach AAA.` : "There is no text to judge.",
      ...(worst && { problem: `Text ${worst.foreground} on ${worst.background} has a contrast of ${worst.ratio}:1. It needs ${worst.large ? 3 : 4.5}:1.`, fix: `Use ${ensureContrast(worst.foreground, worst.background, worst.large ? 3 : 4.5)} or something stronger.` }),
    },
    {
      name: "Visible focus", outOf: 6, part: keyboard.trapped ? 0 : keyboard.reached ? keyboard.visibleFocus / keyboard.reached : null,
      detail: keyboard.reached ? `${keyboard.visibleFocus} of ${keyboard.reached} controls change visibly when Tab reaches them.` : "There is nothing to focus.",
      ...(keyboard.trapped && { problem: "Tab gets stuck on one control.", fix: "Remove the script that calls `preventDefault()` on Tab." }),
      ...(!keyboard.trapped && keyboard.visibleFocus < keyboard.reached && { problem: `${keyboard.reached - keyboard.visibleFocus} of ${keyboard.reached} controls show nothing when the keyboard reaches them.`, fix: "Add `:focus-visible { outline: 2px solid var(--text); outline-offset: 2px; }` and remove `outline: none`." }),
    },
    {
      name: "Names", outOf: 4, part: names?.controls || names?.images ? 1 - missing / Math.max(1, (names?.controls ?? 0) + (names?.images ?? 0)) : null,
      detail: missing ? `${missing} control(s) or image(s) without a name.` : "Every control and every image says what it is.",
      ...(missing && { problem: `${missing} control(s) or image(s) say nothing to a screen reader.`, fix: "Give an icon button an `aria-label`, and an image an `alt`. A purely decorative image takes `alt=\"\"`." }),
    },
    {
      name: "Size of controls", outOf: 3, part: targets?.checked ? (targets.comfortable + targets.acceptable * 0.9) / targets.checked : null,
      detail: targets?.checked ? `${targets.comfortable} of 44 px or more, ${targets.acceptable} from 24 to 44 px, ${targets.tooSmall} smaller.` : "There is no control.",
      ...(targets?.tooSmall && { problem: `${plural(targets.tooSmall, "control")} smaller than 24 px. The smallest is ${targets.smallest[0]?.width} × ${targets.smallest[0]?.height} px.`, fix: "Give it `min-width: 24px; min-height: 24px`, or 44 px where a finger will use it." }),
    },
    {
      name: "Less motion", outOf: 5, part: preference.result === "nothing moves" && respects ? 1 : respects ? 1 : calmMovers + still.length < 3 && preference.declared ? 0.4 : 0,
      detail: respects ? "Nothing travels when the system asks for less motion." : `${plural(Math.max(calmMovers, still.length), "element")} still move when the system asks for less motion.`,
      ...(!respects && { problem: "Parts still move for people who asked their system for less motion.", fix: "Add `@media (prefers-reduced-motion: reduce) { … { transition: none; animation: none; } }`, and check `matchMedia` in scripts that draw by themselves." }),
    },
  ];
}

function behaviourChecks(measured: Measured, spec: ComponentSpec, source: Analysis | null): { checks: Check[]; comparedWith: VerifyResult["comparedWith"] } {
  const { rows, movers, played, used, ownExit } = measured;
  const original = source?.motion.curves.find(({ role, trusted }) => role === "enter" && trusted) ?? null;
  const target = original ?? curveOfSpec(spec);
  const wanted = spec.motion.spring ? cssMotion(spec).ms : original?.durationMs ?? spec.motion.durationMs;
  const who = original ? "the original" : "the spec";
  // The reading of a spring stops when nothing can be seen moving, the code when it has settled: same shape, two lengths.
  const shape = Array.from({ length: 41 }, (_, i) => pointsAt(target.points, Math.min(1, ((i / 40) * wanted) / Math.max(1, target.durationMs))));

  const hovers = used.seen.flatMap(({ enter }) => enter.map(({ property, ...row }): RunRow => ({ ...row, properties: [property], loops: false, poses: [] })));
  const all = rows.flat().filter(moving);
  const candidates = all.length ? all : hovers;
  // Many small things may move at the same time. The one that was meant to follow the curve is the closest to it.
  const scored = candidates.map((row) => ({ row, off: Math.abs(row.durationMs - wanted) / Math.max(1, wanted), shape: shapeOf(row) }))
    .map((one) => ({ ...one, error: one.shape ? rmse(one.shape, shape) : 1 }))
    .sort((a, b) => a.off + a.error * 2 - (b.off + b.error * 2));
  const best = scored[0];
  // A component that follows the finger or the scroll has no duration of its own.
  const follows = !best && movers > 0;

  const exitWanted = source?.motion.symmetry?.exitMs ?? source?.motion.curves.find(({ role }) => role === "exit")?.durationMs ?? spec.motion.exitMs;
  // Only for a component that has its own time for leaving. Many go back the way they came.
  const other = best && ownExit ? all.filter((row) => Math.abs(row.durationMs - best.row.durationMs) > 20 && row.durationMs > 60).sort((a, b) => Math.abs(a.durationMs - exitWanted) - Math.abs(b.durationMs - exitWanted))[0] : undefined;
  const exitOff = other ? Math.abs(other.durationMs - exitWanted) / Math.max(1, exitWanted) : 0;

  const kinds = new Set(used.nodes.map(({ kind }) => kind).filter((kind) => kind !== "start"));
  const sourceKinds = new Set((source?.graph?.nodes ?? []).map(({ kind }) => kind).filter((kind) => kind === "hover" || kind === "focus-visible" || kind === "open"));
  const responds = kinds.size > 0 || movers > 0 || all.length > 0;
  const lacking = [...sourceKinds].filter((kind) => !kinds.has(kind) && !(kind === "open" && all.length > 0));

  return {
    comparedWith: original ? "source" : "spec",
    checks: [
      {
        name: "Duration", outOf: 8, part: best ? between(best.off, 0.05, 0.4) : null,
        detail: best ? `${Math.round(best.row.durationMs)} ms, where ${who} takes ${Math.round(wanted)} ms.` : follows ? "It follows the pointer or the scroll, so it has no duration of its own." : "No timed movement was seen.",
        ...(best && best.off > 0.05 && { problem: `The main movement takes ${Math.round(best.row.durationMs)} ms. ${who[0]?.toUpperCase()}${who.slice(1)} takes ${Math.round(wanted)} ms.`, fix: `Set \`--duration: ${Math.round(wanted)}ms\`.` }),
      },
      {
        name: "Curve", outOf: 8, part: best?.shape ? between(best.error, 0.03, 0.2) : null,
        detail: best?.shape ? `Average distance of ${(best.error * 100).toFixed(1)} % from the curve of ${who}.` : "There is no curve to compare.",
        ...(best?.shape && best.error > 0.03 && { problem: `The movement is ${(best.error * 100).toFixed(1)} % away from the curve of ${who}.`, fix: cssMotion(spec).ease.length > 160 ? "Set `--ease` to the `linear()` value in code/tokens-json." : `Set \`--ease: ${cssMotion(spec).ease}\`.` }),
      },
      {
        name: "States", outOf: 5, part: !played ? 0 : lacking.length ? 1 - lacking.length / sourceKinds.size : responds ? 1 : spec.pattern === "layout" || spec.pattern === "reveal" ? null : 0,
        detail: !played ? "The component could not be started." : responds ? `It answers to: ${[...kinds, ...(all.length || movers ? ["use"] : [])].join(", ")}.` : "It does not react to anything.",
        ...(!played && { problem: "The component could not be started: its main element was not found.", fix: `Keep the class "${PATTERNS[spec.pattern].parts(spec).root}" on the outer element, or generate the file again with overwrite.` }),
        ...(played && lacking.length && { problem: `The original also reacts to ${lacking.join(" and ")}.`, fix: `Add a rule for ${lacking.map((kind) => (kind === "open" ? "the open state" : `\`:${kind}\``)).join(" and ")}, with the changes listed under States in analysis.md.` }),
      },
      {
        name: "Way back", outOf: 4, part: other ? between(exitOff, 0.1, 0.6) : null,
        detail: other ? `${Math.round(other.durationMs)} ms, where ${Math.round(exitWanted)} ms is expected.` : "It comes and goes in the same way.",
        ...(other && exitOff > 0.1 && { problem: `Leaving takes ${Math.round(other.durationMs)} ms instead of ${Math.round(exitWanted)} ms.`, fix: `Set \`--exit: ${Math.round(exitWanted)}ms\` and use it for the closed state.` }),
      },
    ],
  };
}

export interface VerifyInput {
  id: string;
  /** The page to judge, as text. */
  html: string;
  /** Where it comes from, for the person who will correct it. */
  file: string;
  spec: ComponentSpec;
  /** What was measured on the original, when there is an original. */
  source: Analysis | null;
}

/**
 * Runs a reconstruction in a browser of its own, cut from the network, and measures it. The original is only
 * present as numbers: no picture of it is opened or compared.
 */
export async function verifyRebuild({ id, html, file, spec, source }: VerifyInput, options: { budgetMs?: number } = {}): Promise<VerifyResult> {
  const opened = await openBrowser(CUT_OFF);
  if (!opened.browser) throw new CloneLabError(`A reconstruction can only be judged in a browser. ${opened.reason}`, opened.hint);
  const { browser } = opened;
  const end = closing(browser, options.budgetMs ?? 60_000);
  try {
    const measured = await measure(browser, html, spec);
    const { checks, comparedWith } = behaviourChecks(measured, spec, source);
    return toResult({ id, file, comparedWith }, [
      { id: "structure", label: "Structure", checks: structureChecks(measured, spec, source) },
      { id: "technique", label: "Technique", checks: techniqueChecks(measured) },
      { id: "accessibility", label: "Accessibility", checks: accessibilityChecks(measured) },
      { id: "behaviour", label: "Behaviour", checks },
    ]);
  } catch (error) {
    if (end.late()) throw new CloneLabError("The reconstruction kept the browser busy for too long, so it was not judged.", "Look for a loop that never ends in its script.");
    throw error;
  } finally {
    // This browser was started above, for this one page. Nothing else is closed.
    await end.close();
  }
}

/** Judges the CSS version of a saved analysis as it is on the disk, with the changes made by hand, and keeps the result next to it. */
export async function verifyAnalysis(root: string, id: string): Promise<{ result: VerifyResult; stored: StoredAnalysis }> {
  const stored = await openAnalysis(root, id);
  const path = join("code", "css", `${kebab(stored.spec.name)}.html`);
  const html = await readFile(join(stored.folder, path), "utf8").catch(() => null);
  const result = await verifyRebuild({ id: stored.id, html: html ?? generateCode(stored.spec, "css").files[0]?.content ?? "", file: path, spec: stored.spec, source: stored.analysis });
  await writeInside(stored.folder, "verify.json", `${JSON.stringify(result, null, 2)}\n`);
  await settleLedger(stored.folder, (await readLedger(stored.folder))?.ledger ?? ledgerOfAnalysis(stored.analysis, stored.spec), result);
  return { result, stored };
}

export async function verifyExample(slug: string): Promise<VerifyResult> {
  const example = EXAMPLES.find((one) => one.slug === slug);
  if (!example) throw new CloneLabError(`There is no example called "${slug}".`, `Examples: ${EXAMPLES.map((one) => one.slug).join(", ")}.`);
  const [file] = generateCode(example.spec, "css").files;
  return verifyRebuild({ id: slug, html: file?.content ?? "", file: file?.path ?? "", spec: example.spec, source: null });
}

/** The last result for this analysis, unless the file was changed since: a score is only worth something for the page it was given to. */
export async function lastVerify({ folder, spec }: Pick<StoredAnalysis, "folder" | "spec">): Promise<VerifyResult | null> {
  const path = join(folder, "verify.json");
  try {
    const [judged, code] = await Promise.all([stat(path), stat(join(folder, "code", "css", `${kebab(spec.name)}.html`))]);
    if (code.mtimeMs > judged.mtimeMs) return null;
    return verifySchema.parse(JSON.parse(await readFile(path, "utf8")));
  } catch {
    return null;
  }
}
