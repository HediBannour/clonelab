import { parse as parseHtml } from "node-html-parser";
import type { Page } from "playwright-core";
import postcss from "postcss";
import { contrast } from "../../../kits/system/color.ts";
import { demoStylesheet } from "../../labs/system/demo.ts";
import { systemLab } from "../../labs/system/index.ts";
import { readSystem } from "../../labs/system/read.ts";
import { type SystemSpec, systemSpecSchema } from "../../labs/system/spec.ts";
import { bundle, inScript } from "../../labs/bundle.ts";
import { checksOf, type Finding, findingsSchema, type Rule } from "../../labs/judge.ts";
import { KITS } from "../../labs/kits.ts";
import type { Reading } from "../../labs/lab.ts";
import { parseColor, toHex } from "../../color.ts";
import type { Analysis, Tokens, Transition } from "../../schema.ts";
import { toResult } from "../../score.ts";
import { CloneLabError } from "../errors.ts";
import { readStyles } from "../html-fallback.ts";
import type { NodeLab } from "./lab.ts";
import { showPage } from "./page.ts";
import { runProgram, toJavaScript } from "./run.ts";

const NEAR: Rule[] = [
  { name: "Accent", outOf: 7, fix: "Put the accent back in seed.ts, then: node build.ts", none: "No accent was seen" },
  { name: "Ground and ink", outOf: 5, fix: "Put background and text back in seed.ts, then: node build.ts", none: "Nothing could be tried" },
  { name: "Type", outOf: 5, fix: "Change base or ratio in seed.ts until the sizes that were seen are near a step.", none: "No size was seen" },
  { name: "Space", outOf: 3, fix: "Change unit in seed.ts.", none: "No rhythm was seen in the distances" },
  { name: "Corners", outOf: 3, fix: "Change radius in seed.ts.", none: "No corner was seen" },
  { name: "Time", outOf: 2, fix: "Change baseMs in seed.ts.", none: "No transition was seen" },
];
const READ: Rule[] = [
  { name: "Text", outOf: 7, fix: "Do not write colours into tokens.css by hand. Change seed.ts, and make.ts finds colours that can be read.", none: "Nothing could be tried" },
  { name: "Soft text", outOf: 5, fix: "Grey text is the first thing people cannot read. Let make.ts choose it.", none: "Nothing could be tried" },
  { name: "On colour", outOf: 5, fix: "Use on-accent and on-bad for text on a filled button.", none: "Nothing could be tried" },
  { name: "Links and signs", outOf: 4, fix: "Use accent-text for links, and not accent.", none: "Nothing could be tried" },
  { name: "Controls", outOf: 2, fix: "The edge of a field needs a contrast of 3, or people do not see where to write.", none: "Nothing could be tried" },
  { name: "Focus", outOf: 2, fix: "The focus ring needs a contrast of 3 on every ground.", none: "Nothing could be tried" },
];
const ONE: Rule[] = [
  { name: "From the seed", outOf: 9, fix: "Run node build.ts. When a value should be different, change it in seed.ts or make.ts.", none: "Nothing could be tried" },
  { name: "Names", outOf: 6, fix: "Add the missing name to COLOURS or to cssVariables, or use one that exists.", none: "Nothing could be tried" },
  { name: "No stray colours", outOf: 6, fix: "Give the colour a job in make.ts, and use its name.", none: "Nothing could be tried" },
  { name: "Scales", outOf: 4, fix: "Every step has to be bigger, or darker, than the one before.", none: "Nothing could be tried" },
];
const PARTS: Rule[] = [
  { name: "On screen", outOf: 5, fix: "Open system.html and look at the console. Every part of components.css has to be there.", none: "No browser on this computer: clonelab doctor" },
  { name: "Really readable", outOf: 7, fix: "Something in components.css puts text on a ground it was not made for.", none: "No browser on this computer" },
  { name: "Keyboard", outOf: 5, fix: "Everything that can be clicked has to be reached with Tab, and has to show it.", none: "No browser on this computer" },
  { name: "Small screen", outOf: 4, fix: "Something is wider than a small phone. Let it wrap.", none: "No browser on this computer" },
  { name: "Room for a finger", outOf: 4, fix: "Give what is pressed at least 24 by 24 pixels, and 44 for a finger.", none: "No browser on this computer" },
];

const DARK = /prefers-color-scheme:\s*dark/i;
const DARK_NAME = /(?:\.|=["']?)(?:dark|night)(?:[-_]?(?:mode|theme))?\b/i;
/** Puts the values in place of their names, takes the dark part out, and finds what the page itself is coloured with. */
export function plainStyles(css: string): { css: string; background: string | null; text: string | null } {
  let sheet: postcss.Root;
  try { sheet = postcss.parse(css); } catch { return { css: "", background: null, text: null }; }
  sheet.walkAtRules("media", (rule) => { if (DARK.test(rule.params)) rule.remove(); });
  sheet.walkRules((rule) => { if (DARK_NAME.test(rule.selector)) rule.remove(); });
  const values = new Map<string, string>();
  sheet.walkDecls(/^--/, (decl) => { if (!values.has(decl.prop) && decl.value.length < 400) values.set(decl.prop, decl.value); decl.remove(); });
  const resolve = (value: string, depth = 0): string => (depth > 6 || value.length > 2000 ? value : value.replaceAll(/var\(\s*(--[\w-]+)\s*(?:,([^()]*))?\)/g, (all, name: string, other: string | undefined) => { const known = values.get(name) ?? other?.trim(); return known === undefined ? all : resolve(known, depth + 1); }));
  let background: string | null = null;
  let text: string | null = null;
  const colour = (value: string) => { const found = parseColor(/#[0-9a-f]{3,8}\b|(?:rgba?|oklch|oklab)\([^()]*\)|\b(?:white|black)\b/i.exec(value)?.[0] ?? ""); return found && found.a > 0.9 ? toHex(found) : null; };
  sheet.walkDecls((decl) => {
    if (decl.value.includes("var(")) decl.value = resolve(decl.value);
    // `font: 600 17px/1.5 Inter` says as much as three lines.
    const [, size, line, family] = decl.prop === "font" ? /(?:^|\s)([\d.]+(?:px|rem))(?:\/([\d.]+))?\s+(.+)$/.exec(decl.value) ?? [] : [];
    if (size && family) decl.replaceWith({ prop: "font-size", value: size }, ...(line ? [{ prop: "line-height", value: line }] : []), { prop: "font-family", value: family });
    const { parent } = decl;
    if (parent?.type !== "rule" || !(parent as postcss.Rule).selectors.some((one) => /^(?:html|body|:root)$/.test(one.trim()))) return;
    if (decl.prop === "background" || decl.prop === "background-color") background = colour(decl.value) ?? background;
    if (decl.prop === "color") text = colour(decl.value) ?? text;
  });
  return { css: sheet.toString(), background, text };
}

/** Weights and lines of text belong to a rule and not to a value, so they are read rule by rule. */
function typeOf(css: string, tokens: Tokens): Tokens["typography"] {
  const found = new Map<string, Tokens["typography"][number]>();
  const px = (value: string | undefined, of = 16) => { const [, n, unit] = /^(-?[\d.]+)(px|rem|em)$/.exec(value ?? "") ?? []; return n === undefined ? null : Number(n) * (unit === "px" ? 1 : unit === "rem" ? 16 : of); };
  postcss.parse(css).walkRules((rule) => {
    const own = Object.fromEntries(rule.nodes.flatMap((node) => (node.type === "decl" ? [[node.prop.toLowerCase(), node.value]] : [])));
    const size = px(own["font-size"]);
    if (!size || size < 6 || size > 300) return;
    const family = own["font-family"] ? readStyles(`a{font-family:${own["font-family"]};font-size:10px}`).tokens.typography[0]?.family : undefined;
    const line = Number(own["line-height"]) || (px(own["line-height"]) ?? 0) / size;
    const weight = own["font-weight"] === "bold" ? 700 : Number(own["font-weight"]) || 400;
    const body = rule.selectors.some((one) => /^(?:html|body|:root|p)$/.test(one.trim()));
    const key = `${size}/${weight}`;
    const known = found.get(key);
    // What the page itself is set in covers most of the text, whatever the number of rules.
    const share = (known?.share ?? 0) + (body ? 12 : 1);
    found.set(key, { family: family ?? known?.family ?? tokens.typography[0]?.family ?? "system", size, weight, lineHeight: line > 0.7 && line < 3 ? line : known?.lineHeight ?? 0, letterSpacing: Math.max(-50, px(own["letter-spacing"], size) ?? known?.letterSpacing ?? 0), share });
  });
  const all = [...found.values()].sort((a, b) => b.share - a.share).slice(0, 16);
  const total = all.reduce((sum, { share }) => sum + share, 0) || 1;
  return all.map((one) => ({ ...one, share: one.share / total }));
}

/** Tokens of a stylesheet. The page's own colours win over the ones that are only used often. */
export function tokensOf(source: string): { tokens: Tokens; transitions: Transition[] } | null {
  const { css, background, text } = plainStyles(source);
  if (!css) return null;
  const { tokens, transitions } = readStyles(css);
  const job = (hex: string | null, role: "background" | "text") => {
    if (!hex) return;
    for (const one of tokens.colors) if (one.role === role) one.role = "other";
    const known = tokens.colors.find((one) => one.hex === hex);
    if (known) known.role = role; else tokens.colors.unshift({ hex, share: 0, role });
  };
  job(background, "background"); job(text, "text");
  tokens.colors = tokens.colors.slice(0, 24);
  tokens.typography = typeOf(css, tokens);
  tokens.shadows = [];
  postcss.parse(css).walkDecls("box-shadow", ({ value }) => { if (value !== "none" && !tokens.shadows.length) tokens.shadows.push("0px 4px 12px rgba(0, 0, 0, 0.1)"); });
  return { tokens, transitions };
}

/** From a page that was already studied in a browser: what was really on screen, and not what a stylesheet might do. */
export function systemFromAnalysis(analysis: Analysis): Reading<SystemSpec> {
  const { tokens, motion, source } = analysis;
  const reading = readSystem(tokens, motion.transitions, { label: source.label, where: `the page, ${source.width} px wide`, warnings: ["It was read from one page. Study a second one, and compare the two seeds."] });
  if (!reading) throw new CloneLabError("No background and text could be told apart, so there is no system to write.", "Study the whole page and not one part of it.");
  return reading;
}

const FOCUS = 26;
async function lookAt(page: Page): Promise<Finding[]> {
  const findings: Finding[] = [];
  const note = (check: string, about: string, ok: boolean, detail: string) => { findings.push({ check, about, ok, detail }); };
  await page.waitForTimeout(150);
  const parts = await page.evaluate(() => [...document.querySelectorAll("[data-parts] .shelf > div")].map((row) => ({ name: row.querySelector("h3")?.textContent ?? "?", seen: [...row.querySelectorAll(".line > *")].filter((one) => { const { width, height } = one.getBoundingClientRect(); return width > 4 && height > 4 && getComputedStyle(one).visibility === "visible"; }).length })));
  note("On screen", "the parts", parts.length >= 6 && parts.every(({ seen }) => seen > 0), parts.length ? `${parts.filter(({ seen }) => seen > 0).length} of ${parts.length} rows of parts are there` : "No part is on the page");
  note("On screen", "the seed", await page.evaluate(() => document.querySelectorAll("[data-knobs] input").length >= 5), "The sliders of the seed are there");

  for (const theme of ["light", "dark"]) {
    await page.evaluate((name) => { document.documentElement.dataset.theme = name; }, theme);
    // Colours change over a moment. What counts is where they end.
    await page.addStyleTag({ content: "*, *::before, *::after { transition: none !important; animation: none !important; }" });
    const texts = await page.evaluate(() => {
      const rgba = (value: string) => { const [r = 0, g = 0, b = 0, a = 1] = (value.match(/[\d.]+/g) ?? []).map(Number); return value.startsWith("color(") ? null : { r, g, b, a }; };
      const hex = ({ r, g, b }: { r: number; g: number; b: number }) => `#${[r, g, b].map((one) => Math.round(one).toString(16).padStart(2, "0")).join("")}`;
      const out: { text: string; ink: string; ground: string; big: boolean }[] = [];
      for (const one of document.querySelectorAll<HTMLElement>("[data-parts] *, [data-screen] *, .top *, .seed *")) {
        const own = [...one.childNodes].filter((node) => node.nodeType === Node.TEXT_NODE).map((node) => node.textContent?.trim() ?? "").join("");
        const box = one.getBoundingClientRect();
        if (!own || !box.width || !box.height || one.closest(":disabled, [hidden], [inert]")) continue;
        const style = getComputedStyle(one);
        const ink = rgba(style.color);
        const layers: { r: number; g: number; b: number; a: number }[] = [];
        for (let up: Element | null = one; up; up = up.parentElement) { const ground = rgba(getComputedStyle(up).backgroundColor); if (ground?.a) layers.push(ground); if (ground?.a === 1) break; }
        if (!ink || !layers.length) continue;
        const ground = layers.reverse().reduce((under, over) => ({ r: over.r * over.a + under.r * (1 - over.a), g: over.g * over.a + under.g * (1 - over.a), b: over.b * over.a + under.b * (1 - over.a), a: 1 }));
        out.push({ text: own.slice(0, 30), ink: hex(ink), ground: hex(ground), big: Number.parseFloat(style.fontSize) >= 24 || (Number.parseFloat(style.fontSize) >= 18.66 && Number(style.fontWeight) >= 700) });
      }
      return out;
    });
    const wrong = texts.map((one) => ({ ...one, ratio: contrast(one.ink, one.ground) })).filter(({ ratio, big }) => ratio < (big ? 3 : 4.5)).sort((a, b) => a.ratio - b.ratio);
    note("Really readable", theme, texts.length > 10 && !wrong.length, wrong[0] ? `"${wrong[0].text}" has ${wrong[0].ratio.toFixed(2)}, and ${wrong.length} texts are under what is needed` : `${texts.length} texts on the page, all of them readable`);
  }

  await page.evaluate(() => { document.documentElement.dataset.theme = "light"; (document.activeElement as HTMLElement | null)?.blur(); document.querySelector<HTMLElement>("[data-parts] button")?.focus(); });
  const [lost, reached]: [string[], Set<string>] = [[], new Set()];
  for (let i = 0; i < FOCUS; i++) {
    await page.keyboard.press("Tab");
    const at = await page.evaluate(() => {
      const one = document.activeElement;
      if (!one || one === document.body || !one.closest("[data-parts]")) return null;
      const shown = [one, one.closest("label")].some((el) => { if (!el) return false; const { outlineStyle, outlineWidth } = getComputedStyle(el); return outlineStyle !== "none" && Number.parseFloat(outlineWidth) >= 2; });
      return { name: (one.getAttribute("aria-label") ?? one.closest("label")?.textContent ?? one.textContent ?? "").trim().slice(0, 30) || one.id || one.tagName.toLowerCase(), kind: one.getAttribute("role") ?? one.tagName.toLowerCase(), shown };
    });
    if (!at) break;
    reached.add(at.kind);
    if (!at.shown) lost.push(at.name);
  }
  note("Keyboard", "focus", reached.size >= 4 && !lost.length, lost.length ? `Nobody sees when "${lost[0]}" has the focus` : `${reached.size} kinds of controls are reached with Tab, and each one shows it`);
  const tabs = await page.evaluate(() => { const one = document.querySelector<HTMLElement>('[data-parts] [role="tab"][aria-selected="true"]'); one?.focus(); return one !== null; });
  if (tabs) { await page.keyboard.press("ArrowRight"); note("Keyboard", "tabs", await page.evaluate(() => { const one = document.activeElement; const panel = document.getElementById(one?.getAttribute("aria-controls") ?? ""); return one?.getAttribute("aria-selected") === "true" && document.querySelectorAll('[data-parts] [role="tab"]')[1] === one && panel !== null && !panel.hidden; }), "The arrow goes to the next tab and opens it"); }
  const menu = await page.evaluate(() => { const one = document.querySelector<HTMLElement>('[data-parts] [aria-haspopup="menu"]'); one?.focus(); return one !== null; });
  if (menu) {
    await page.keyboard.press("Enter");
    const opened = await page.evaluate(() => document.activeElement?.getAttribute("role") === "menuitem");
    await page.keyboard.press("Escape");
    await page.waitForTimeout(60);
    note("Keyboard", "menu", opened && await page.evaluate(() => document.activeElement?.getAttribute("aria-haspopup") === "menu" && document.activeElement.getAttribute("aria-expanded") === "false"), "Enter opens the menu on its first line, Escape closes it and goes back");
  }

  const small = await page.evaluate(() => [...document.querySelectorAll<HTMLElement>("[data-parts] :is(button, select, input, a)")].flatMap((one) => { const { width, height } = (one.closest("label") ?? one).getBoundingClientRect(); return width && height && !one.closest("[popover]:not(:popover-open), dialog:not([open])") && (width < 23.5 || height < 23.5) ? [`${(one.getAttribute("aria-label") ?? one.textContent ?? "").trim().slice(0, 30) || one.tagName.toLowerCase()}: ${Math.round(width)} by ${Math.round(height)}`] : []; }));
  note("Room for a finger", "controls", !small.length, small[0] ?? "Everything that is pressed has 24 by 24 pixels or more");
  await page.setViewportSize({ width: 320, height: 640 });
  await page.waitForTimeout(80);
  const over = await page.evaluate(() => { const { scrollWidth, clientWidth } = document.documentElement; return scrollWidth - clientWidth; });
  note("Small screen", "320 pixels wide", over <= 0, over <= 0 ? "Nothing is wider than a phone of 320 pixels" : `${over} pixels are outside a phone of 320 pixels`);
  return findings;
}

const NEEDED = ["seed.ts", "make.ts", "color.ts", "formats.ts"];
const PAGE = ["color.ts", "make.ts", "formats.ts", "behave.ts", "seed.ts", "page.ts"];
const WRITTEN = ["tokens.css", "tailwind.css", "tokens.json", "native.ts", "components.css"];

export const nodeSystemLab: NodeLab = {
  id: "system",
  lab: systemLab,
  takes: "a stylesheet (.css) or a saved page with its styles, for a design system. From an address: --as system",

  read({ text, name }) {
    if (text === null) return null;
    const css = /\.css$/i.test(name) ? text : /<style[\s>]/i.test(text) ? parseHtml(text).querySelectorAll("style").map((one) => one.textContent).join("\n") : null;
    const found = css === null ? null : tokensOf(css);
    if (!found) return null;
    const reading = readSystem(found.tokens, found.transitions, { label: name, where: "the stylesheet", warnings: ["It was read from a stylesheet, so nobody saw how much of the screen each colour covers. The page itself tells more: clonelab analyze <address> --as system"] });
    if (!reading) throw new CloneLabError("This stylesheet has no background and no text colour that can be told apart.", "Give the main stylesheet of the product, or its address with --as system.");
    return reading;
  },

  async verify({ id, study }, { files, untouched, missing }) {
    const spec = systemSpecSchema.parse(study.spec);
    const needed = NEEDED.filter((path) => missing.includes(path));
    if (needed.length) throw new CloneLabError(`${needed.join(" and ")} cannot be found, so the system cannot be made again.`, `Write it again: clonelab generate ${id}`);
    const pick = (paths: readonly string[]) => Object.fromEntries(paths.map((path) => [path, files[path] ?? ""]));
    // The seed and the maker are the ones in the folder. Contrast is counted by ours.
    const modules = {
      ...pick(NEEDED), ...Object.fromEntries(["seed.ts", "make.ts", "formats.ts"].map((path) => [`judge/${path}`, `export * from "../${path}";`])),
      "judge/judge.ts": KITS["system/judge.ts"].source, "judge/color.ts": KITS["system/color.ts"].source,
    };
    const input = { measured: spec.measured, files: pick(WRITTEN) };
    // The page is put together again from the files, so it shows what somebody changed in them.
    const html = () => KITS["system/system.html"].source.replace("/* tokens */", () => files["tokens.css"] ?? "").replace("/* components */", () => files["components.css"] ?? "")
      .replace("/* system */", () => `\n(() => {\n${inScript(bundle(Object.fromEntries(PAGE.map((path) => [path, toJavaScript(path, files[path] ?? "")])), "page.ts"))}\n})();\n`);
    const [{ result }, shown] = await Promise.all([runProgram({ modules, entry: "judge/judge.ts", input }, { untouched }), showPage(html(), {}, lookAt)]);
    const findings = findingsSchema.parse(result);
    const seen = shown?.result ?? [];
    if (shown?.errors.length) seen.push({ check: "On screen", about: "the page", ok: false, detail: shown.errors[0] ?? "" });
    return toResult({ id, file: "seed.ts", comparedWith: "source" }, [
      { id: "near", label: "Near what was seen", checks: checksOf(findings, NEAR) },
      { id: "readable", label: "Readable", checks: checksOf(findings, READ) },
      { id: "source", label: "One source", checks: checksOf(findings, ONE) },
      { id: "parts", label: "Parts", checks: checksOf(seen, PARTS) },
    ]);
  },

  demo: () => { const text = demoStylesheet(); return { name: "kelp.css", path: null, bytes: new TextEncoder().encode(text), text, json: undefined }; },
};
