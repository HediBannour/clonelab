import * as z from "zod";

const weighted = <T extends z.ZodType>(value: T) => z.array(z.tuple([value, z.number()])).max(40);
const words = z.string().max(5000);

/**
 * What comes back from the page. The functions below run among the scripts of the page, which can replace
 * anything they use. So their answer is checked here like any other outside data, and its words go through
 * vocabulary.ts before they are kept.
 */
export const rawSectionSchema = z.object({
  tag: words,
  role: words.nullable(),
  rect: z.object({ x: z.number(), y: z.number(), width: z.number(), height: z.number() }),
  layout: z.enum(["row", "column", "grid", "single"]),
  columns: z.number(),
  items: z.number(),
  align: z.enum(["start", "center", "end"]),
  gap: z.number(),
  textLength: z.number(),
  headings: z.number(),
  controls: z.number(),
  media: z.number(),
  fields: z.number(),
  biggestText: z.number(),
  mediaShare: z.number(),
});
const timing = { properties: z.array(words).max(100), durationMs: z.number(), delayMs: z.number(), easing: words };

export const rawPageSchema = z.object({
  sections: z.array(rawSectionSchema).max(40),
  roles: z.array(z.enum(["tablist", "dialog", "radiogroup", "combobox"])).max(40),
  textColors: weighted(words),
  fillColors: weighted(words),
  type: z.array(z.object({ family: words, size: z.number(), weight: z.number(), lineHeight: z.number(), letterSpacing: z.number(), weightOf: z.number() })).max(40),
  spacing: weighted(z.number()),
  radii: weighted(z.number()),
  borders: weighted(words),
  shadows: weighted(words),
  breakpoints: z.array(z.number()).max(40),
  unreadableSheets: z.number(),
  transitions: z.array(z.object({ interactive: z.boolean(), ...timing })).max(1000),
  /** `poses` is where the element is at equal steps of the animation: x, y, scale, opacity, rotation, blur. */
  animations: z.array(z.object({ loops: z.boolean(), poses: z.array(z.array(z.number()).max(6)).max(41), ...timing })).max(1000),
  gate: z.object({ captcha: z.boolean(), paywall: z.boolean(), loginOnly: z.boolean() }),
  scrollHeight: z.number(),
  overflow: z.number(),
  reducedMotionRule: z.boolean(),
});
export type RawSection = z.infer<typeof rawSectionSchema>;
export type RawPage = z.infer<typeof rawPageSchema>;

/**
 * Runs inside the analysed page. It is sent as source text, so it must not use anything from outside.
 * It measures boxes and computed styles. It never returns text, class names, ids, addresses or code.
 */
export function collectPage(selector: string | null): RawPage | null {
  const root = selector ? document.querySelector(selector) : document.body;
  if (!root) return null;
  const tally = <T>(map: Map<T, number>, key: T, by = 1) => map.set(key, (map.get(key) ?? 0) + by);
  const box = (el: Element) => el.getBoundingClientRect();
  const shown = (el: Element) => {
    const r = box(el);
    if (r.width < 2 || r.height < 2) return false;
    const s = getComputedStyle(el);
    return s.visibility !== "hidden" && s.display !== "none" && Number(s.opacity) > 0.02;
  };
  const ownText = (el: Element) => {
    let length = 0;
    for (const node of el.childNodes) if (node.nodeType === 3) length += (node.textContent ?? "").trim().length;
    return length;
  };
  const px = (value: string) => Math.round((Number.parseFloat(value) || 0) * 100) / 100;
  const INTERACTIVE = 'a[href],button,input,select,textarea,summary,[role="button"],[role="tab"],[role="switch"],[role="menuitem"],[role="link"],[tabindex="0"]';

  const all = [root, ...root.querySelectorAll("*")].filter((el) => !/^(?:SCRIPT|STYLE|NOSCRIPT|TEMPLATE|META|LINK|HEAD|BR)$/.test(el.tagName)).slice(0, 6000).filter(shown);

  const textColors = new Map<string, number>();
  const fillColors = new Map<string, number>();
  const type = new Map<string, RawPage["type"][number]>();
  const spacing = new Map<number, number>();
  const radii = new Map<number, number>();
  const borders = new Map<string, number>();
  const shadows = new Map<string, number>();
  const transitions: RawPage["transitions"] = [];
  const toMs = (value: string) => (value.trim().endsWith("ms") ? Number.parseFloat(value) : Number.parseFloat(value) * 1000) || 0;
  // Commas inside cubic-bezier() are not separators.
  const list = (value: string) => value.split(/,(?![^(]*\))/).map((part) => part.trim());

  for (const el of all) {
    const s = getComputedStyle(el);
    const text = ownText(el);
    if (text) {
      tally(textColors, s.color, text);
      const family = s.fontFamily.slice(0, 1000);
      const size = px(s.fontSize);
      const line = s.lineHeight === "normal" ? 0 : Math.round((px(s.lineHeight) / (size || 1)) * 100) / 100;
      const entry = { family, size, weight: Number(s.fontWeight) || 400, lineHeight: line, letterSpacing: px(s.letterSpacing), weightOf: text };
      const key = [entry.family, entry.size, entry.weight, entry.lineHeight, entry.letterSpacing].join("|");
      const known = type.get(key);
      if (known) known.weightOf += text;
      else type.set(key, entry);
    }
    const interactive = el.matches(INTERACTIVE);
    const filled = !/rgba\(.*, 0\)|transparent/.test(s.backgroundColor);
    if (interactive && filled) tally(fillColors, s.backgroundColor, 1);
    for (const value of [s.paddingTop, s.paddingLeft, s.rowGap, s.columnGap]) {
      const n = Math.round(px(value));
      if (n >= 2 && n <= 200) tally(spacing, n);
    }
    const bordered = s.borderTopStyle !== "none" && px(s.borderTopWidth) > 0;
    if (filled || bordered || s.boxShadow !== "none") {
      const r = px(s.borderTopLeftRadius);
      const pill = s.borderTopLeftRadius.includes("%") ? Number.parseFloat(s.borderTopLeftRadius) >= 50 : r >= Math.min(box(el).height, box(el).width) / 2;
      if (r > 0) tally(radii, pill ? 999 : Math.round(r));
      if (bordered) tally(borders, `${px(s.borderTopWidth)}px ${s.borderTopStyle} ${s.borderTopColor}`);
      if (s.boxShadow !== "none") tally(shadows, s.boxShadow.slice(0, 5000));
    }
    const durations = list(s.transitionDuration).map(toMs);
    if (transitions.length < 400 && durations.some((d) => d > 0)) {
      const properties = list(s.transitionProperty);
      const easings = list(s.transitionTimingFunction);
      const delays = list(s.transitionDelay).map(toMs);
      const groups = new Map<string, RawPage["transitions"][number]>();
      properties.forEach((property, i) => {
        const durationMs = durations[i % durations.length] ?? 0;
        if (!durationMs || property === "none") return;
        const delayMs = delays[i % delays.length] ?? 0;
        const easing = (easings[i % easings.length] ?? "ease").slice(0, 5000);
        const key = `${durationMs}|${delayMs}|${easing}`;
        const group = groups.get(key) ?? { interactive, properties: [], durationMs, delayMs, easing };
        if (group.properties.length < 40) group.properties.push(property.slice(0, 100));
        groups.set(key, group);
      });
      transitions.push(...groups.values());
    }
  }

  // A card that tilts towards the viewer turns too: in three dimensions the angle is the one with the screen.
  const poseOf = (el: Element): number[] => {
    const s = getComputedStyle(el);
    const m = s.transform === "none" ? null : new DOMMatrix(s.transform);
    const [x = 0, y = 0] = s.translate === "none" ? [] : s.translate.split(" ").map((part) => Number.parseFloat(part) || 0);
    return [
      (m?.e ?? 0) + x,
      (m?.f ?? 0) + y,
      (m ? Math.hypot(m.m11, m.m12, m.m13) : 1) * (Number.parseFloat(s.scale) || 1),
      Number(s.opacity),
      (m ? ((m.is2D ? Math.atan2(m.b, m.a) : Math.sign(m.m13 || m.m23 || 1) * Math.acos(Math.min(1, Math.max(-1, m.m33)))) * 180) / Math.PI : 0) + (Number.parseFloat(s.rotate) || 0),
      Number.parseFloat(/blur\(([\d.]+)px/.exec(s.filter)?.[1] ?? "0"),
    ].map((value) => (Number.isFinite(value) ? value : 0));
  };
  const animations: RawPage["animations"] = [];
  let sampled = 0;
  const finite = (value: unknown) => (typeof value === "number" && Number.isFinite(value) ? value : 0);
  for (const animation of document.getAnimations().slice(0, 200)) {
    const effect = animation.effect;
    if (!(effect instanceof KeyframeEffect) || !effect.target || !root.contains(effect.target) || animation instanceof CSSTransition) continue;
    const timing = effect.getTiming();
    const skip = new Set(["offset", "computedOffset", "easing", "composite"]);
    const frames = effect.getKeyframes();
    const loops = timing.iterations === Infinity;
    const duration = finite(timing.duration);
    const poses: number[][] = [];
    if (!loops && sampled < 12 && duration >= 50 && duration <= 20_000 && !effect.pseudoElement && animation.timeline === document.timeline) {
      sampled++;
      // A copy is moved by hand, so the real animation goes on and the page is told nothing.
      try {
        const copy = new Animation(new KeyframeEffect(effect.target, frames as Keyframe[], { duration, fill: "both", easing: timing.easing ?? "linear", direction: timing.direction ?? "normal" }), document.timeline);
        copy.pause();
        for (let i = 0; i <= 40; i++) {
          copy.currentTime = (duration * i * 0.9999) / 40;
          poses.push(poseOf(effect.target));
        }
        copy.cancel();
      } catch {
        poses.length = 0;
      }
    }
    animations.push({
      poses,
      properties: [...new Set(frames.flatMap((frame) => Object.keys(frame).filter((key) => !skip.has(key))))].slice(0, 12).map((key) => key.slice(0, 100)),
      durationMs: duration,
      delayMs: finite(timing.delay),
      easing: String(frames[0]?.easing ?? timing.easing ?? "linear").slice(0, 5000),
      loops,
    });
  }

  const breakpoints = new Set<number>();
  let unreadableSheets = 0;
  let reducedMotionRule = false;
  const readRules = (rules: CSSRuleList, depth: number) => {
    for (const rule of rules) {
      if (rule instanceof CSSMediaRule) {
        if (rule.conditionText.includes("prefers-reduced-motion")) reducedMotionRule = true;
        for (const match of rule.conditionText.matchAll(/width\s*(?::|>=?|<=?)\s*([\d.]+)(px|r?em)|([\d.]+)(px|r?em)\s*(?:<=?|>=?)\s*width/g)) {
          const value = Number.parseFloat(match[1] ?? match[3] ?? "0") * ((match[2] ?? match[4]) === "px" ? 1 : 16);
          if (value >= 200 && value <= 4000) breakpoints.add(Math.round(value));
        }
      }
      if (depth < 4 && "cssRules" in rule) readRules(rule.cssRules as CSSRuleList, depth + 1);
    }
  };
  for (const sheet of document.styleSheets) {
    try {
      readRules(sheet.cssRules, 0);
    } catch {
      unreadableSheets++;
    }
  }

  // Sections: walk down through wrappers until the blocks a person would name.
  const LANDMARK = /^(?:HEADER|NAV|FOOTER|SECTION|FORM|ASIDE|ARTICLE|DIALOG)$/;
  const blocksOf = (el: Element) => {
    const enough = box(el).width * 0.3;
    return [...el.children].filter((child) => shown(child) && box(child).height >= 24 && (LANDMARK.test(child.tagName) || box(child).width >= enough) && getComputedStyle(child).position !== "fixed");
  };
  const picked: Element[] = [];
  const walk = (el: Element, depth: number) => {
    const blocks = blocksOf(el);
    const r = box(el);
    if (blocks.length === 1 && blocks[0] && depth < 14 && !(LANDMARK.test(el.tagName) && box(blocks[0]).height < r.height * 0.6)) return walk(blocks[0], depth + 1);
    const stacked = blocks.length >= 2 && blocks.every((child, i) => i === 0 || box(child).top >= box(blocks[i - 1] as Element).bottom - 8);
    const isLeaf = /^(?:NAV|FOOTER|FORM|HEADER)$/.test(el.tagName);
    const tall = r.height > innerHeight * 1.1 || el === root || el.tagName === "MAIN" || el.tagName === "BODY";
    if (stacked && tall && !isLeaf && depth < 14) blocks.forEach((child) => walk(child, depth + 1));
    else if (!picked.includes(el)) picked.push(el);
  };
  walk(root, 0);

  const describe = (el: Element): RawSection => {
    const r = box(el);
    // The arrangement that says most about a section is its largest set of similar siblings.
    let best = { columns: 1, items: 0, gap: 0, layout: "single" as RawSection["layout"], area: 0 };
    for (const parent of [el, ...el.querySelectorAll("*")].slice(0, 400)) {
      const children = [...parent.children].filter(shown);
      if (children.length < 2 || children.length > 60) continue;
      const boxes = children.map(box);
      const top = boxes[0]?.top ?? 0;
      const row = boxes.filter((b) => Math.abs(b.top - top) < 12);
      const mean = boxes.reduce((sum, b) => sum + b.width, 0) / boxes.length;
      const even = boxes.every((b) => Math.abs(b.width - mean) < mean * 0.2);
      // Side by side says more than stacked: a heading above three cards is a grid, not a list of two.
      const area = boxes.reduce((sum, b) => sum + b.width * b.height, 0) * (row.length > 1 ? 2.5 : 1);
      if (!even || area < best.area || area < r.width * r.height * 0.12) continue;
      const first = row[0];
      const second = row[1];
      best = {
        columns: Math.max(1, row.length),
        items: children.length,
        gap: first && second ? Math.max(0, Math.round(second.left - first.right)) : Math.max(0, Math.round((boxes[1]?.top ?? 0) - (boxes[0]?.bottom ?? 0))),
        layout: row.length > 1 ? (getComputedStyle(parent).display.includes("grid") || children.length > row.length ? "grid" : "row") : "column",
        area,
      };
    }
    const inside = [...el.querySelectorAll("*")].filter(shown);
    const headings = inside.filter((n) => /^H[1-6]$/.test(n.tagName) || n.getAttribute("role") === "heading");
    const media = inside.filter((n) => /^(?:IMG|VIDEO|CANVAS|PICTURE|IFRAME)$/.test(n.tagName) || (n.tagName === "svg" && box(n).width > 80));
    const links = inside.filter((n) => n.matches(INTERACTIVE));
    const lead = headings[0] ?? inside.find((n) => ownText(n) > 20) ?? el;
    const align = getComputedStyle(lead).textAlign;
    let biggestText = 0;
    let textLength = ownText(el);
    for (const n of inside) {
      const length = ownText(n);
      textLength += length;
      if (length) biggestText = Math.max(biggestText, px(getComputedStyle(n).fontSize));
    }
    return {
      tag: el.tagName.slice(0, 100),
      role: el.getAttribute("role")?.slice(0, 100) ?? null,
      rect: { x: r.left + scrollX, y: r.top + scrollY, width: r.width, height: r.height },
      layout: best.layout,
      columns: Math.min(24, best.columns),
      items: best.items || Math.min(links.length, 60),
      align: align === "center" ? "center" : align === "right" || align === "end" ? "end" : "start",
      gap: Math.min(2000, best.gap),
      textLength,
      headings: headings.length,
      controls: links.length,
      media: media.length,
      fields: inside.filter((n) => n.matches('input:not([type="hidden"]):not([type="button"]):not([type="submit"]),textarea,select')).length,
      biggestText,
      mediaShare: Math.min(1, media.reduce((sum, n) => sum + box(n).width * box(n).height, 0) / Math.max(1, r.width * r.height)),
    };
  };

  const heavy = <T>(map: Map<T, number>, limit: number) => [...map].sort((a, b) => b[1] - a[1]).slice(0, limit);
  const bodyText = (document.body.innerText ?? "").trim();
  const captchaFrame = [...document.querySelectorAll("iframe")].some((frame) =>
    /challenges\.cloudflare\.com|hcaptcha\.com\/captcha|recaptcha\/(?:api2|enterprise)\/bframe|captcha-delivery\.com|arkoselabs|geo\.captcha/.test(frame.src) && box(frame).width > 200 && box(frame).height > 60);
  const captchaTitle = /just a moment|attention required|verify (?:that )?you are (?:a )?human|are you (?:a )?(?:human|robot)|security check|access denied/i.test(document.title);
  const password = document.querySelector('input[type="password"]');

  return {
    sections: picked.slice(0, 40).map(describe),
    roles: [root, ...root.querySelectorAll('[role="tablist"],dialog,[role="dialog"],[role="radiogroup"],[role="combobox"]')].slice(0, 20).map((n) => (n.tagName === "DIALOG" ? "dialog" : (n.getAttribute("role") ?? ""))).filter((role) => role === "tablist" || role === "dialog" || role === "radiogroup" || role === "combobox"),
    textColors: heavy(textColors, 12),
    fillColors: heavy(fillColors, 12),
    type: [...type.values()].sort((a, b) => b.weightOf - a.weightOf).slice(0, 12),
    spacing: heavy(spacing, 14),
    radii: heavy(radii, 8),
    borders: heavy(borders, 6),
    shadows: heavy(shadows, 6),
    breakpoints: [...breakpoints].sort((a, b) => a - b).slice(0, 24),
    unreadableSheets,
    transitions,
    animations,
    gate: {
      captcha: (captchaFrame || captchaTitle) && bodyText.length < 1500,
      paywall: [...document.querySelectorAll('script[type="application/ld+json"]')].some((script) => /"isAccessibleForFree"\s*:\s*(?:"?false)/i.test(script.textContent ?? "")),
      loginOnly: Boolean(password) && bodyText.length < 600,
    },
    scrollHeight: document.documentElement.scrollHeight,
    overflow: Math.max(0, document.documentElement.scrollWidth - document.documentElement.clientWidth),
    reducedMotionRule,
  };
}

/** Marks a few different controls, so their hover and focus states can be tried for real. */
export function pickControls(selector: string | null): Element[] {
  const root = (selector ? document.querySelector(selector) : document.body) ?? document.body;
  const seen = new Set<string>();
  const out: Element[] = [];
  for (const el of root.querySelectorAll('a[href],button,summary,[role="button"],[role="tab"],[role="switch"],input:not([type="hidden"])')) {
    const r = el.getBoundingClientRect();
    if (r.width < 8 || r.height < 8 || r.top + scrollY > 4000) continue;
    const s = getComputedStyle(el);
    if (s.visibility === "hidden" || Number(s.opacity) < 0.1) continue;
    const look = [el.tagName, el.getAttribute("role"), s.backgroundColor, s.color, s.borderTopLeftRadius, s.fontSize, s.transitionDuration].join("|");
    if (seen.has(look)) continue;
    seen.add(look);
    out.push(el);
    if (out.length === 10) break;
  }
  return out;
}

export function readLook(el: Element): Record<string, string> {
  const s = getComputedStyle(el);
  const pick = (value: string) => value.slice(0, 1000);
  return {
    color: pick(s.color),
    background: pick(s.backgroundColor),
    border: pick(`${s.borderTopWidth} ${s.borderTopStyle} ${s.borderTopColor}`),
    shadow: pick(s.boxShadow),
    opacity: s.opacity,
    transform: pick(s.transform),
    translate: pick(s.translate),
    scale: pick(s.scale),
    outline: s.outlineStyle === "none" ? "none" : pick(`${s.outlineWidth} ${s.outlineStyle} ${s.outlineColor}`),
    underline: s.textDecorationLine,
    radius: pick(s.borderTopLeftRadius),
    filter: pick(s.filter),
  };
}
