import { parse as parseHtml } from "node-html-parser";
import postcss from "postcss";
import { assignRoles, contrastPairs, mergeColors, parseColor, type WeightedColor } from "../color.ts";
import type { Section, SectionKind, Tokens, Transition } from "../schema.ts";
import { emptyTokens } from "../schema.ts";
import { fontName, roleName, splitList, tagName } from "../vocabulary.ts";
import { clamp, cleanTiming } from "./clean.ts";
import { unique } from "./image.ts";
import { type FetchOptions, type FetchResult, safeFetch } from "./net.ts";

export interface StaticReading { tokens: Tokens; sections: Section[]; transitions: Transition[]; roles: string[]; missing: number; gate: { captcha: boolean; loginOnly: boolean } }

const COLOR = /#[0-9a-f]{3,8}\b|(?:rgba?|oklch|oklab)\([^()]*\)/gi;
/** Longer values are data, not design, and searching them could take very long. */
const LONGEST_VALUE = 1000;
const EASING = /cubic-bezier\([^)]*\)|linear\([^)]*\)|steps\([^)]*\)|\b(?:ease-in-out|ease-in|ease-out|ease|linear)\b/;

/** Reads the declarations of a stylesheet. Selectors are never kept, only values and how often they occur. */
export function readStyles(css: string): Pick<StaticReading, "tokens" | "transitions"> {
  const colors: WeightedColor[] = [];
  const families = new Map<string, number>();
  const sizes = new Map<number, number>();
  const spacing: number[] = [];
  const radii: number[] = [];
  const breakpoints: number[] = [];
  const transitions = new Map<string, Transition>();
  const px = (value: string) => [...value.matchAll(/(-?[\d.]+)(px|rem)\b/g)].map(([, n, unit]) => Number(n) * (unit === "rem" ? 16 : 1));
  const ms = (value: string) => [...value.matchAll(/(?<![\w.-])(-?[\d.]+)(ms|s)\b/g)].map(([, n, unit]) => Number(n) * (unit === "s" ? 1000 : 1));

  let sheet: postcss.Root;
  try {
    sheet = postcss.parse(css);
  } catch {
    return { tokens: emptyTokens(), transitions: [] };
  }
  sheet.walkAtRules("media", (rule) => {
    if (rule.params.length > LONGEST_VALUE) return;
    for (const match of rule.params.matchAll(/width\s*(?::|>=?|<=?)\s*([\d.]+)(px|r?em)|([\d.]+)(px|r?em)\s*(?:<=?|>=?)\s*width/g)) {
      const value = Number(match[1] ?? match[3]) * ((match[2] ?? match[4]) === "px" ? 1 : 16);
      if (value >= 200 && value <= 4000) breakpoints.push(value);
    }
  });
  sheet.walkDecls((decl) => {
    const prop = decl.prop.toLowerCase();
    const { value } = decl;
    for (const [match] of value.matchAll(COLOR)) {
      const color = parseColor(match);
      if (color && color.a > 0.5) colors.push({ rgb: color, weight: prop.startsWith("background") ? 4 : prop === "color" ? 2 : 1 });
    }
    if (value.length > LONGEST_VALUE) return;
    if (prop === "font-family" && !/^(?:inherit|var|initial|unset|revert)\b/.test(value)) {
      const family = fontName(value);
      families.set(family, (families.get(family) ?? 0) + 1);
    }
    if (prop === "font-size") for (const n of px(value).filter((size) => size > 0 && size <= 20_000)) sizes.set(n, (sizes.get(n) ?? 0) + 1);
    if (/^(?:padding|gap|margin|row-gap|column-gap)/.test(prop)) spacing.push(...px(value).filter((n) => n >= 2 && n <= 200));
    if (prop === "border-radius") radii.push(...px(value).filter((n) => n > 0).map((n) => (n > 500 ? 999 : n)));
    if (prop === "transition" || prop === "animation") {
      for (const part of splitList(value)) {
        const [durationMs = 0, delayMs = 0] = ms(part);
        if (!durationMs) continue;
        const easing = EASING.exec(part)?.[0] ?? "ease";
        const name = part.split(/\s+/)[0] ?? "all";
        const property = prop === "animation" ? "keyframes" : /^[a-z-]+$/.test(name) && !EASING.test(name) ? name : "all";
        const trigger = prop === "transition" ? "state change" : /\binfinite\b/.test(part) ? "loops" : "on load";
        const timing = { trigger, ...cleanTiming({ properties: [property], durationMs, delayMs, easing }) } as const;
        const key = JSON.stringify(timing);
        const known = transitions.get(key);
        if (known) known.count = Math.min(10_000, known.count + 1);
        else transitions.set(key, { ...timing, count: 1 });
      }
    }
  });

  const roles = assignRoles(mergeColors(colors));
  const total = [...sizes.values()].reduce((a, b) => a + b, 0) || 1;
  const family = [...families].sort((a, b) => b[1] - a[1])[0]?.[0] ?? "system";
  return {
    tokens: {
      ...emptyTokens(),
      colors: roles,
      contrast: contrastPairs(roles),
      typography: [...sizes].sort((a, b) => b[1] - a[1]).slice(0, 8).map(([size, n]) => ({ family, size, weight: 400, lineHeight: 0, letterSpacing: 0, share: n / total })),
      spacing: unique(spacing, 1).slice(0, 14),
      radii: unique(radii, 1).slice(0, 8),
      breakpoints: unique(breakpoints, 1).slice(0, 24),
    },
    transitions: [...transitions.values()].sort((a, b) => b.count - a.count).slice(0, 40),
  };
}

const KIND: Record<string, SectionKind> = { nav: "nav", header: "nav", footer: "footer", form: "form", section: "text", article: "text", aside: "text" };

/** Plan B, without a browser: the HTML as sent, plus its stylesheets. Nothing is measured on screen. */
export async function readStatic(page: FetchResult, selector: string | null, options: FetchOptions): Promise<StaticReading | null> {
  const html = parseHtml(page.body, { comment: false });
  const root = selector ? html.querySelector(selector) : (html.querySelector("body") ?? html);
  if (!root) return null;

  const links = html.querySelectorAll('link[rel="stylesheet"]').map((link) => link.getAttribute("href")).filter((href): href is string => Boolean(href)).slice(0, 8);
  const sheets = await Promise.all(links.map((href) =>
    safeFetch(new URL(href, page.url), { ...options, accept: "text/css", maxBytes: 2_000_000 }).then((r) => (r.status === 200 ? r.body : null)).catch(() => null)));
  const inline = html.querySelectorAll("style").map((style) => style.textContent);
  const { tokens, transitions } = readStyles([...inline, ...sheets.filter((css) => css !== null)].join("\n"));

  const landmarks = root.querySelectorAll("header,nav,section,article,aside,footer,form");
  const known = new Set<unknown>(landmarks);
  const nested = (el: (typeof landmarks)[number]) => {
    for (let up = el.parentNode; up; up = up.parentNode) if (known.has(up)) return true;
    return false;
  };
  const chosen = landmarks.filter((el) => !nested(el)).slice(0, 40);
  const sections = (chosen.length ? chosen : [root]).map((el): Section => {
    const tag = tagName(el.tagName ?? "body");
    const items = Math.max(0, ...el.querySelectorAll("ul,ol").map((list) => list.querySelectorAll("li").length));
    const hero = Boolean(el.querySelector("h1")) && tag !== "nav";
    return {
      kind: hero ? "hero" : items >= 3 && tag !== "nav" && tag !== "header" && tag !== "footer" ? "list" : (KIND[tag] ?? "text"),
      tag,
      role: roleName(el.getAttribute("role")),
      rect: { x: 0, y: 0, width: 0, height: 0 },
      layout: "single",
      columns: 1,
      items: Math.min(2000, items || el.querySelectorAll("a").length),
      align: "start",
      gap: 0,
      textLength: clamp(el.textContent.trim().length, 0, 5_000_000),
      headings: clamp(el.querySelectorAll("h1,h2,h3,h4,h5,h6").length, 0, 2000),
      controls: clamp(el.querySelectorAll("a,button,input,select,textarea").length, 0, 5000),
      media: clamp(el.querySelectorAll("img,video,canvas,picture").length, 0, 5000),
    };
  });
  const roles = [root.getAttribute("role") ?? "", ...(root.querySelector('[role="tablist"]') ? ["tablist"] : []), ...(root.querySelector('dialog,[role="dialog"]') ? ["dialog"] : [])];
  // The same signs as in page-script.ts, on the HTML as it was sent.
  const body = html.querySelector("body") ?? html;
  const words = body.querySelectorAll("script,style,noscript,template").reduce((sum, el) => sum - el.textContent.trim().length, body.textContent.trim().length);
  const robot = /just a moment|attention required|verify (?:that )?you are (?:a )?human|are you (?:a )?(?:human|robot)|security check|access denied/i;
  const gate = {
    captcha: robot.test(html.querySelector("title")?.textContent.slice(0, 300) ?? "") && words < 1500,
    loginOnly: Boolean(html.querySelector('input[type="password"]')) && words < 600,
  };
  return { tokens, transitions, sections, roles, missing: sheets.filter((css) => css === null).length, gate };
}
