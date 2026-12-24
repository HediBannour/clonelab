import * as z from "zod";

/** What runs inside the page of a reconstruction. Same rules as page-script.ts: sent as source text, answers checked. */
const words = z.string().max(5000);

export const runRowSchema = z.object({
  properties: z.array(words).max(40),
  durationMs: z.number(),
  delayMs: z.number(),
  easing: words,
  loops: z.boolean(),
  /** x, y, scale, opacity, rotation at 41 equal steps, read from the element itself. */
  poses: z.array(z.array(z.number()).max(5)).max(41),
});
export type RunRow = z.infer<typeof runRowSchema>;
export interface RunLog { rows: RunRow[]; stop: () => void }

/** Notes every movement that starts, and reads its real shape on a copy, so the real one is not disturbed. */
export function watchRun(): RunLog {
  const rows: RunRow[] = [];
  const seen = new WeakSet<Animation>();
  const finite = (value: unknown) => (typeof value === "number" && Number.isFinite(value) ? value : 0);
  const pose = (el: Element): number[] => {
    const s = getComputedStyle(el);
    const m = s.transform === "none" ? null : new DOMMatrix(s.transform);
    // "0px calc(100% + 24px)" is a real answer: only the numbers in it matter here.
    const [x = 0, y = 0] = s.translate === "none" ? [] : s.translate.replace(/calc\(([^)]*)\)/g, (_all, inside: string) => String((inside.match(/-?[\d.]+(?!\d*%)px/g) ?? []).reduce((sum, part) => sum + Number.parseFloat(part), 0) + ((inside.match(/-?[\d.]+%/g) ?? []).reduce((sum, part) => sum + Number.parseFloat(part), 0) * el.getBoundingClientRect().height) / 100)).split(" ").map((part) => Number.parseFloat(part) || 0);
    return [(m?.e ?? 0) + x, (m?.f ?? 0) + y, (m ? Math.hypot(m.m11, m.m12, m.m13) : 1) * (Number.parseFloat(s.scale) || 1), Number(s.opacity), (m ? ((m.is2D ? Math.atan2(m.b, m.a) : Math.sign(m.m13 || m.m23 || 1) * Math.acos(Math.min(1, Math.max(-1, m.m33)))) * 180) / Math.PI : 0) + (Number.parseFloat(s.rotate) || 0)].map((value) => (Number.isFinite(value) ? value : 0));
  };
  const read = (animation: Animation) => {
    if (rows.length >= 200 || seen.has(animation) || !(animation.effect instanceof KeyframeEffect) || !animation.effect.target) return;
    seen.add(animation);
    const { target } = animation.effect;
    const timing = animation.effect.getTiming();
    const frames = animation.effect.getKeyframes();
    const duration = finite(timing.duration);
    const skip = new Set(["offset", "computedOffset", "easing", "composite"]);
    const isTransition = animation instanceof CSSTransition;
    const poses: number[][] = [];
    if (duration >= 40 && duration <= 20_000 && !animation.effect.pseudoElement && rows.filter((row) => row.poses.length).length < 40) {
      try {
        const copy = new Animation(new KeyframeEffect(target, frames as Keyframe[], { duration, fill: "both", easing: timing.easing ?? "linear" }), document.timeline);
        copy.pause();
        for (let i = 0; i <= 40; i++) {
          copy.currentTime = (duration * i * 0.9999) / 40;
          poses.push(pose(target));
        }
        copy.cancel();
      } catch {
        poses.length = 0;
      }
    }
    rows.push({
      properties: isTransition ? [animation.transitionProperty.slice(0, 100)] : [...new Set(frames.flatMap((frame) => Object.keys(frame).filter((key) => !skip.has(key))))].slice(0, 20).map((key) => key.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`).slice(0, 100)),
      durationMs: duration,
      delayMs: finite(timing.delay),
      easing: String((isTransition ? timing.easing : frames[0]?.easing) ?? "linear").slice(0, 5000),
      loops: timing.iterations === Infinity,
      poses,
    });
  };
  const note = (event: Event) => { if (event.target instanceof Element) for (const animation of event.target.getAnimations()) read(animation); };
  for (const type of ["transitionrun", "animationstart"]) document.addEventListener(type, note, true);
  // What started with the page is already running.
  for (const animation of document.getAnimations()) read(animation);
  return { rows, stop: () => { for (const type of ["transitionrun", "animationstart"]) document.removeEventListener(type, note, true); } };
}

export const structureSchema = z.object({
  overflow: z.number(), clipped: z.number(), texts: z.number(),
  groups: z.number(), aligned: z.number(),
  radii: z.array(z.number()).max(40), colors: z.array(words).max(80), fontSizes: z.array(z.number()).max(40),
  sections: z.array(z.object({ columns: z.number() })).max(40),
  words: z.number(),
});
export type RawStructure = z.infer<typeof structureSchema>;

/** Measures the page at its current size: what sticks out, what is cut, what lines up. */
export function readStructure(): RawStructure {
  const all = [...document.body.querySelectorAll("*")].slice(0, 4000);
  const box = (el: Element) => el.getBoundingClientRect();
  const shown = (el: Element) => { const r = box(el); const s = getComputedStyle(el); return r.width > 1 && r.height > 1 && s.visibility !== "hidden" && s.display !== "none"; };
  const seen = all.filter((el) => !/^(?:SCRIPT|STYLE)$/.test(el.tagName) && shown(el));
  const own = (el: Element) => [...el.childNodes].some((node) => node.nodeType === 3 && (node.textContent ?? "").trim() !== "");
  const texts = seen.filter((el) => own(el) && !el.closest("[aria-hidden='true']"));
  // Text made invisible on purpose for screen readers is 1 px wide. That is not a cut.
  const clipped = texts.filter((el) => { const s = getComputedStyle(el); return el.clientWidth > 4 && /hidden|clip/.test(s.overflowX) && el.scrollWidth > el.clientWidth + 1; }).length;
  let groups = 0;
  let aligned = 0;
  for (const parent of seen) {
    const flows = !/flex|grid/.test(getComputedStyle(parent).display);
    const children = [...parent.children].filter((el) => shown(el) && getComputedStyle(el).position !== "absolute" && !(flows && getComputedStyle(el).display.startsWith("inline")));
    if (children.length < 2 || children.length > 40) continue;
    const boxes = children.map(box);
    const near = (values: number[]) => Math.max(...values) - Math.min(...values) < 1.5;
    const centre = (r: DOMRect, axis: "x" | "y") => (axis === "x" ? r.left + r.width / 2 : r.top + r.height / 2);
    groups++;
    // One shared edge or one shared centre line is what makes a group look drawn on purpose. A wrapped row counts line by line.
    const firstTop = boxes[0]?.top ?? 0;
    const line = boxes.filter((r) => Math.abs(r.top - firstTop) < 1.5);
    if ([boxes.map((r) => r.left), boxes.map((r) => r.right), boxes.map((r) => r.top), boxes.map((r) => r.bottom), boxes.map((r) => centre(r, "x")), boxes.map((r) => centre(r, "y"))].some(near) || line.length >= 2) aligned++;
  }
  const styles = seen.map((el) => getComputedStyle(el));
  const main = document.querySelector("main");
  return {
    overflow: Math.max(0, document.documentElement.scrollWidth - document.documentElement.clientWidth),
    clipped,
    texts: texts.length,
    groups,
    aligned,
    radii: [...new Set(styles.map((s) => Math.round(Number.parseFloat(s.borderTopLeftRadius) || 0)).filter((r) => r > 0))].slice(0, 40),
    colors: [...new Set([getComputedStyle(document.body).backgroundColor, ...styles.flatMap((s) => [s.color, s.backgroundColor, s.borderTopWidth === "0px" ? "transparent" : s.borderTopColor])])].filter((css) => !/^transparent$|, 0\)$/.test(css)).slice(0, 80).map((css) => css.slice(0, 200)),
    fontSizes: [...new Set(texts.map((el) => Math.round(Number.parseFloat(getComputedStyle(el).fontSize) || 0)))].slice(0, 40),
    sections: [...(main ?? document.body).children].filter(shown).slice(0, 40).map((el) => {
      let columns = 1;
      for (const parent of [el, ...el.querySelectorAll("*")].slice(0, 200)) {
        if (!/grid|flex/.test(getComputedStyle(parent).display) || parent.children.length < 2) continue;
        const boxes = [...parent.children].filter(shown).map(box);
        const wide = boxes.filter((r) => r.width > box(el).width * 0.12);
        columns = Math.max(columns, wide.filter((r) => Math.abs(r.top - (wide[0]?.top ?? 0)) < 12).length);
      }
      return { columns };
    }),
    words: texts.length,
  };
}

/** Looks at every frame for a while, and counts what keeps moving. It sees scripts that draw by themselves as well. */
export function countMovers(ms: number): Promise<number> {
  const elements = [...document.body.querySelectorAll("*")].slice(0, 1500);
  const pose = (el: Element) => { const s = getComputedStyle(el); return `${s.transform}|${s.translate}|${s.scale}|${s.rotate}|${s.clipPath}|${s.width}|${s.height}|${s.top}|${s.left}`; };
  const last = elements.map(pose);
  const changes = elements.map(() => 0);
  return new Promise((resolve) => {
    let start = 0;
    const look = (now: number) => {
      start ||= now;
      elements.forEach((el, i) => {
        const current = pose(el);
        if (current !== last[i]) { changes[i] = (changes[i] ?? 0) + 1; last[i] = current; }
      });
      // Jumping to a new place is one change, or two when the script needs a frame to think. Moving is many.
      if (now - start < ms) requestAnimationFrame(look);
      else resolve(changes.filter((count) => count > 3).length);
    };
    requestAnimationFrame(look);
  });
}

/** Waits until every animation that has an end has reached it. */
export async function comeToRest(most: number): Promise<void> {
  const running = document.getAnimations().filter((animation) => animation.playState === "running" && animation.effect?.getTiming().iterations !== Infinity);
  await Promise.race([Promise.allSettled(running.map((animation) => animation.finished)), new Promise((resolve) => { setTimeout(resolve, most); })]);
}

/** Cumulative layout shift since the page opened. */
export function readShift(): Promise<number> {
  return new Promise((resolve) => {
    let total = 0;
    try {
      const observer = new PerformanceObserver((list) => { for (const entry of list.getEntries()) total += (entry as PerformanceEntry & { value?: number }).value ?? 0; });
      observer.observe({ type: "layout-shift", buffered: true });
      setTimeout(() => { observer.disconnect(); resolve(total); }, 80);
    } catch {
      resolve(0);
    }
  });
}
