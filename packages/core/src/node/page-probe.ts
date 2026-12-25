import * as z from "zod";

/**
 * The second set of functions that run inside the analysed page: what happens when it is scrolled, opened and
 * used with a keyboard. Same rules as page-script.ts. Each one is sent as source text, so it uses nothing from
 * outside. It returns numbers and a few words of its own, never text, names or addresses of the page. And its
 * answer is checked like any other outside data, because the scripts of the page run next to it.
 */
const words = z.string().max(5000);
const box = z.object({ x: z.number(), y: z.number(), width: z.number(), height: z.number() });

export const rawMotionSchema = z.array(z.object({ property: words, durationMs: z.number(), delayMs: z.number(), easing: words })).max(80);
export type RawMotion = z.infer<typeof rawMotionSchema>;
export interface MotionLog { rows: RawMotion; stop: () => void }

/** Notes every transition and animation that starts, with its real timing. */
export function watchMotion(): MotionLog {
  const rows: RawMotion = [];
  const seen = new WeakSet<Animation>();
  const finite = (value: unknown) => (typeof value === "number" && Number.isFinite(value) ? value : 0);
  const note = (event: Event) => {
    if (!(event.target instanceof Element)) return;
    for (const animation of event.target.getAnimations()) {
      if (rows.length >= 80 || seen.has(animation) || !(animation.effect instanceof KeyframeEffect)) continue;
      seen.add(animation);
      const timing = animation.effect.getTiming();
      if (timing.iterations === Infinity) continue;
      const frames = animation.effect.getKeyframes();
      const isTransition = animation instanceof CSSTransition;
      rows.push({
        property: (isTransition ? animation.transitionProperty : "keyframes").slice(0, 100),
        durationMs: finite(timing.duration),
        delayMs: finite(timing.delay),
        easing: String((isTransition ? timing.easing : frames[0]?.easing) ?? "linear").slice(0, 5000),
      });
    }
  };
  for (const type of ["transitionrun", "animationstart"]) document.addEventListener(type, note, true);
  return { rows, stop: () => { for (const type of ["transitionrun", "animationstart"]) document.removeEventListener(type, note, true); } };
}

export const rawScrollSchema = z.object({
  scrollY: z.number(),
  range: z.tuple([z.number(), z.number()]),
  items: z.array(z.object({
    tag: words,
    parent: z.number(),
    position: z.enum(["sticky", "fixed", "other"]),
    native: z.boolean(),
    top: z.number(),
    height: z.number(),
    /** x, y, scale, opacity and rotation. */
    pose: z.tuple([z.number(), z.number(), z.number(), z.number(), z.number()]),
  })).max(80),
});
export type RawScroll = z.infer<typeof rawScrollSchema>;
type Item = RawScroll["items"][number];

export interface ScrollBag { all: Element[]; start: number; end: number; samples: { scrollY: number; items: Omit<Item, "tag" | "parent">[] }[] }

/** What could react to the scroll, and how far to scroll. */
export function pickScrolled(selector: string | null): ScrollBag {
  const root = (selector ? document.querySelector(selector) : document.body) ?? document.body;
  const all = [root, ...root.querySelectorAll("*")].slice(0, 6000).filter((el) => {
    const s = getComputedStyle(el);
    if (s.display === "none" || s.visibility === "hidden") return false;
    const r = el.getBoundingClientRect();
    // Something that loops moves all the time: that has nothing to do with the scroll.
    return r.width >= 20 && r.height >= 8 && !el.getAnimations().some((animation) => animation.timeline === document.timeline && animation.effect?.getTiming().iterations === Infinity);
  }).slice(0, 3000);
  const furthest = Math.max(0, document.documentElement.scrollHeight - innerHeight);
  const r = root.getBoundingClientRect();
  const [start, end] = selector ? [Math.max(0, r.top + scrollY - innerHeight), Math.min(furthest, r.bottom + scrollY)] : [0, Math.min(furthest, 40_000)];
  return { all, start: Math.min(start, end), end, samples: [] };
}

export const moveTo = ({ start, end }: ScrollBag, part: number): void => {
  scrollTo({ top: start + (end - start) * part, behavior: "instant" });
};

/** Notes where everything is right now. The notes stay in the page until all of them are there. */
export function noteScrolled({ all, samples }: ScrollBag): void {
  const finite = (value: number) => (Number.isFinite(value) ? value : 0);
  samples.push({
    scrollY,
    items: all.map((el) => {
      const s = getComputedStyle(el);
      const m = s.transform === "none" ? null : new DOMMatrix(s.transform);
      const [x = 0, y = 0] = s.translate === "none" ? [] : s.translate.split(" ").map((part) => Number.parseFloat(part) || 0);
      const timeline = s.getPropertyValue("animation-timeline");
      const r = el.getBoundingClientRect();
      return {
        position: s.position === "sticky" ? "sticky" : s.position === "fixed" ? "fixed" : "other",
        native: Boolean(timeline) && timeline !== "auto",
        top: finite(r.top),
        height: finite(r.height),
        pose: [finite((m?.e ?? 0) + x), finite((m?.f ?? 0) + y), finite((m ? Math.hypot(m.m11, m.m12, m.m13) : 1) * (Number.parseFloat(s.scale) || 1)), finite(Number(s.opacity)), finite((m ? ((m.is2D ? Math.atan2(m.b, m.a) : Math.sign(m.m13 || m.m23 || 1) * Math.acos(Math.min(1, Math.max(-1, m.m33)))) * 180) / Math.PI : 0) + (Number.parseFloat(s.rotate) || 0))],
      };
    }),
  });
}

/** Keeps the elements that did something, then a few that people would expect to. */
export function pickNotes({ all, samples, start, end }: ScrollBag): RawScroll[] {
  const LIKELY = /^(?:SECTION|ARTICLE|HEADER|H1|H2|H3|IMG|FIGURE|VIDEO)$/;
  const score = (i: number) => {
    const notes = samples.map((sample) => sample.items[i]);
    const first = notes[0];
    if (!first) return 0;
    if (first.position !== "other") return 5;
    if (first.native || notes.some((note) => note?.pose.some((value, k) => Math.abs(value - (first.pose[k] ?? 0)) > 0.02))) return 4;
    return LIKELY.test(all[i]?.tagName ?? "") ? 2 : 0;
  };
  const kept = all.map((_, i) => ({ i, score: score(i) })).filter((one) => one.score > 0).sort((a, b) => b.score - a.score || a.i - b.i).slice(0, 80).map(({ i }) => i).sort((a, b) => a - b);
  const places = new Map(kept.map((i, place) => [all[i], place]));
  const parents = kept.map((i) => {
    let up = all[i]?.parentElement ?? null;
    while (up && !places.has(up)) up = up.parentElement;
    return up ? (places.get(up) ?? -1) : -1;
  });
  return samples.map((sample) => ({
    scrollY: sample.scrollY,
    range: [start, end],
    items: kept.flatMap((i, place) => {
      const note = sample.items[i];
      const el = all[i];
      return note && el ? [{ ...note, tag: (el.getAttribute("role") ?? el.tagName).slice(0, 100), parent: parents[place] ?? -1 }] : [];
    }),
  }));
}

/**
 * Controls that open something here, on this page, and nothing else. A press must not send, buy, delete, sign,
 * accept or leave. The page only has to look doubtful for the control to be left alone.
 */
export function pickOpeners(selector: string | null): Element[] {
  const root = (selector ? document.querySelector(selector) : document.body) ?? document.body;
  // Several languages, because the word on the button is the last warning before something happens.
  const RISKY = /delete|remove|erase|clear|reset|buy|purchase|pay|order|checkout|cart|basket|subscribe|donate|sign|log ?(?:in|out|off)|register|join|send|submit|post|publish|save|apply|confirm|accept|agree|allow|reject|decline|consent|cookie|download|install|upload|import|export|print|call|dial|start|stop|record|book|reserve|follow|like|vote|invite|cancel|leave|quit|exit|supprimer|effacer|acheter|payer|commander|panier|abonner|envoyer|publier|enregistrer|accepter|refuser|connexion|connecter|inscri|t[ée]l[ée]charg|valider|confirmer|annuler|quitter|r[ée]server|eliminar|borrar|comprar|pagar|enviar|guardar|aceptar|rechazar|descargar|iniciar|cerrar sesi|l[öo]schen|kaufen|bezahlen|bestellen|senden|speichern|akzeptieren|ablehnen|anmelden|abmelden|herunterladen|elimina|compra|paga|invia|salva|accetta|rifiuta|scarica|accedi/i;
  const out: Element[] = [];
  const looks = new Set<string>();
  const tablists = new Set<Element>();
  for (const el of root.querySelectorAll('summary,[role="tab"],button[aria-expanded],button[aria-haspopup],[role="button"][aria-expanded],[role="button"][aria-haspopup]')) {
    const r = el.getBoundingClientRect();
    if (r.width < 8 || r.height < 8 || r.top + scrollY > 6000) continue;
    const s = getComputedStyle(el);
    if (s.visibility === "hidden" || s.pointerEvents === "none" || Number(s.opacity) < 0.1) continue;
    if (el.matches(":disabled,[aria-disabled='true']") || el.closest("a[href],[inert]")) continue;
    if (el instanceof HTMLButtonElement && el.form && el.type !== "button") continue;
    if (el.matches("[popovertarget][popovertargetaction='hide'],[aria-expanded='true']") && !el.matches("[role='tab']")) continue;
    const said = [el.textContent, el.getAttribute("aria-label"), el.getAttribute("title"), el.getAttribute("name"), el.getAttribute("value")].join(" ").slice(0, 400);
    if (RISKY.test(said)) continue;
    if (el.matches("[role='tab']")) {
      // One tab says how they all behave, and the one already open does nothing.
      const list = el.closest("[role='tablist']") ?? el.parentElement ?? el;
      if (el.getAttribute("aria-selected") === "true" || tablists.has(list)) continue;
      tablists.add(list);
    }
    const look = [el.tagName, el.getAttribute("role"), el.getAttribute("aria-haspopup"), s.backgroundColor, s.borderTopLeftRadius, s.fontSize, Math.round(r.height)].join("|");
    if (looks.has(look)) continue;
    looks.add(look);
    out.push(el);
    if (out.length === 6) break;
  }
  return out;
}

export interface OpenBag { el: Element; before: Set<Element>; tab: Element | null }

const PANELS = "dialog,[role='dialog'],[role='menu'],[role='listbox'],[role='tabpanel'],[role='tooltip'],[role='region'],[popover]";

/** What was already visible before the press, so that only what is new counts. */
export function beforeOpen(el: Element, panels: string): OpenBag {
  const shown = (n: Element) => { const r = n.getBoundingClientRect(); const s = getComputedStyle(n); return r.width > 2 && r.height > 2 && s.visibility !== "hidden" && Number(s.opacity) > 0.02; };
  const controlled = document.getElementById(el.getAttribute("aria-controls") ?? "");
  const tab = el.matches("[role='tab']") ? (el.closest("[role='tablist']")?.querySelector("[role='tab'][aria-selected='true']") ?? null) : null;
  return { el, tab, before: new Set([...document.querySelectorAll(panels), ...(controlled ? [controlled] : [])].filter(shown)) };
}
export const PANEL_SELECTOR = PANELS;

export const rawOpenSchema = z.object({ open: z.boolean(), shows: z.enum(["menu", "dialog", "list", "tab panel", "details", "panel"]), control: box, panel: box.nullable() });
export type RawOpen = z.infer<typeof rawOpenSchema>;

export function readOpened({ el, before }: { el: Element; before: Set<Element> }, panels: string): RawOpen {
  const rect = (n: Element) => { const r = n.getBoundingClientRect(); return { x: r.left, y: r.top, width: r.width, height: r.height }; };
  const shown = (n: Element) => { const r = n.getBoundingClientRect(); const s = getComputedStyle(n); return r.width > 2 && r.height > 2 && s.visibility !== "hidden" && Number(s.opacity) > 0.02; };
  const control = rect(el);
  if (el.tagName === "SUMMARY") {
    const details = el.closest("details");
    const open = Boolean(details?.open);
    const r = details ? rect(details) : control;
    return { open, shows: "details", control, panel: open ? { ...r, y: control.y + control.height, height: Math.max(0, r.height - control.height) } : null };
  }
  const isTab = el.matches("[role='tab']");
  const controlled = document.getElementById(el.getAttribute("aria-controls") ?? "");
  const fresh = [...(controlled ? [controlled] : []), ...document.querySelectorAll(panels)].find((n) => shown(n) && !before.has(n)) ?? null;
  const role = fresh?.tagName === "DIALOG" ? "dialog" : fresh?.getAttribute("role");
  return {
    open: isTab ? el.getAttribute("aria-selected") === "true" : el.getAttribute("aria-expanded") === "true" || fresh !== null,
    shows: isTab ? "tab panel" : role === "menu" ? "menu" : role === "dialog" ? "dialog" : role === "listbox" ? "list" : "panel",
    control,
    panel: fresh ? rect(fresh) : null,
  };
}

const count = z.number();
export const rawAccessSchema = z.object({
  text: z.array(z.object({ color: words, grounds: z.array(words).max(12), opacity: z.number(), large: z.boolean(), covered: z.boolean(), count })).max(240),
  targets: z.array(z.object({ tag: words, width: z.number(), height: z.number(), inText: z.boolean() })).max(2000),
  unreachable: count, positiveTabindex: count, focusable: count,
  controls: count, missingNames: count, images: count, imagesWithoutAlt: count,
  lang: z.boolean(), main: count, nav: count, h1: count, headings: count, skippedLevels: count,
});
export type RawAccess = z.infer<typeof rawAccessSchema>;

/** Counts and sizes. The words of the page are read here to know whether there are any, and stay here. */
export function collectAccess(selector: string | null): RawAccess {
  const root = (selector ? document.querySelector(selector) : document.body) ?? document.body;
  const all = [root, ...root.querySelectorAll("*")].slice(0, 6000);
  const rectOf = (el: Element) => el.getBoundingClientRect();
  const shown = (el: Element) => { const r = rectOf(el); if (r.width < 2 || r.height < 2) return false; const s = getComputedStyle(el); return s.visibility !== "hidden" && s.display !== "none"; };
  const ownText = (el: Element) => [...el.childNodes].some((node) => node.nodeType === 3 && (node.textContent ?? "").trim() !== "");
  const clear = (css: string) => /^transparent$|, 0\)$|\/ 0\)$/.test(css);
  const opaque = (css: string) => !clear(css) && (/^rgb\(/.test(css) || (/^(?:color|ok)/.test(css) && !css.includes("/")));

  // Text that lies on a picture without being inside it cannot be judged from the styles.
  const pictures = all.filter((el) => /^(?:IMG|VIDEO|CANVAS|PICTURE)$/.test(el.tagName) && shown(el)).slice(0, 200).map((el) => ({ el, r: rectOf(el) }));
  const groups = new Map<string, RawAccess["text"][number]>();
  for (const el of all) {
    if (!ownText(el) || !shown(el) || /^(?:SCRIPT|STYLE|NOSCRIPT|TEMPLATE|TITLE|OPTION)$/.test(el.tagName) || el.closest(":disabled")) continue;
    // What is hidden from screen readers only is still read by everyone else, such as the label drawn again on a moving pill.
    const r = rectOf(el);
    if (r.width < 4 || r.height < 4) continue;
    const s = getComputedStyle(el);
    const [cx, cy] = [r.left + r.width / 2, r.top + r.height / 2];
    const grounds: string[] = [];
    let opacity = 1;
    let covered = pictures.some(({ el: picture, r: p }) => !picture.contains(el) && !el.contains(picture) && cx > p.left && cx < p.right && cy > p.top && cy < p.bottom);
    for (let up: Element | null = el; up; up = up.parentElement) {
      const u = getComputedStyle(up);
      opacity *= Number(u.opacity);
      if (u.backgroundImage !== "none") covered = true;
      if (clear(u.backgroundColor)) continue;
      grounds.push(u.backgroundColor.slice(0, 200));
      if (opaque(u.backgroundColor) || grounds.length === 12) break;
    }
    if (opacity < 0.05) continue;
    const size = Number.parseFloat(s.fontSize) || 16;
    const large = size >= 24 || (size >= 18.66 && Number(s.fontWeight) >= 700);
    const key = [s.color, grounds.join(";"), opacity.toFixed(2), large, covered].join("|");
    const known = groups.get(key);
    if (known) known.count++;
    else if (groups.size < 240) groups.set(key, { color: s.color.slice(0, 200), grounds, opacity, large, covered, count: 1 });
  }

  const NATIVE = "a[href],button,input:not([type='hidden']),select,textarea,summary";
  const controls = all.filter((el) => el.matches(`${NATIVE},[role='button'],[role='link'],[role='tab'],[role='switch'],[role='checkbox'],[role='radio'],[role='menuitem']`) && shown(el));
  const nameOf = (el: Element) => {
    const labelled = (el.getAttribute("aria-labelledby") ?? "").split(/\s+/).map((id) => document.getElementById(id)?.textContent ?? "").join("");
    const labels = "labels" in el ? [...((el as HTMLInputElement).labels ?? [])].map((label) => label.textContent ?? "").join("") : "";
    const inside = [...el.querySelectorAll("img[alt],[aria-label],svg title")].map((n) => n.getAttribute("alt") ?? n.getAttribute("aria-label") ?? n.textContent ?? "").join("");
    const button = el instanceof HTMLInputElement && /^(?:submit|button|reset)$/.test(el.type) ? el.value || "x" : "";
    return [labelled, el.getAttribute("aria-label"), labels, el.textContent, inside, el.getAttribute("title"), el.getAttribute("placeholder"), el.getAttribute("alt"), button].join("").trim();
  };
  // A link or a small number inside running text is as tall as its line, whatever its author wants.
  const inSentence = (el: Element) => {
    if (!getComputedStyle(el).display.startsWith("inline") || /flex|grid/.test(el.parentElement ? getComputedStyle(el.parentElement).display : "flex")) return false;
    const beside = (way: "previousSibling" | "nextSibling") => {
      let node = el[way];
      while (node && (node.textContent ?? "").trim() === "") node = node[way];
      return node !== null && (node.nodeType === 3 || (node instanceof Element && !node.matches(NATIVE) && getComputedStyle(node).display.startsWith("inline")));
    };
    return beside("previousSibling") || beside("nextSibling");
  };
  const images = all.filter((el) => el.tagName === "IMG" && shown(el));
  const levels = all.filter((el) => /^H[1-6]$/.test(el.tagName) && shown(el)).map((el) => Number(el.tagName[1]));
  const roleOrTag = (role: string, tag: string) => all.filter((el) => (el.tagName === tag || el.getAttribute("role") === role) && shown(el)).length;
  return {
    text: [...groups.values()],
    targets: controls.slice(0, 2000).map((el) => {
      const label = el.matches("input[type='checkbox'],input[type='radio']") ? el.closest("label") : null;
      const r = rectOf(label ?? el);
      return { tag: (el.getAttribute("role") ?? el.tagName).slice(0, 100), width: r.width, height: r.height, inText: inSentence(el) };
    }),
    unreachable: all.filter((el) => el.matches("[role='button'],[role='link'],[role='switch'],[role='checkbox'],[onclick]") && !el.matches(`${NATIVE},[tabindex],label,body`) && !el.querySelector(NATIVE) && shown(el)).length,
    positiveTabindex: all.filter((el) => Number(el.getAttribute("tabindex") ?? 0) > 0).length,
    focusable: controls.filter((el) => !el.matches(":disabled,[tabindex='-1']")).length,
    controls: controls.length,
    missingNames: controls.filter((el) => nameOf(el) === "" && !el.closest("[aria-hidden='true']")).length,
    images: images.length,
    imagesWithoutAlt: images.filter((el) => !el.hasAttribute("alt") && !el.closest("[aria-hidden='true'],[role='presentation']")).length,
    lang: Boolean(document.documentElement.getAttribute("lang")?.trim()),
    main: roleOrTag("main", "MAIN"),
    nav: roleOrTag("navigation", "NAV"),
    h1: levels.filter((level) => level === 1).length,
    headings: levels.length,
    skippedLevels: levels.filter((level, i) => i > 0 && level > (levels[i - 1] ?? level) + 1).length,
  };
}

/** How many elements are set to move. A change of colour or opacity is not movement. */
export function countMoving(selector: string | null): number {
  const root = (selector ? document.querySelector(selector) : document.body) ?? document.body;
  const MOVES = /^(?:all|transform|translate|scale|rotate|top|left|right|bottom|inset|margin|width|height|max-height|offset|background-position|clip-path)/;
  const STILL = /^(?:offset|computedOffset|easing|composite|opacity|color|backgroundColor|borderColor|visibility|filter|boxShadow|fill|stroke)$/;
  const long = (value: string) => value.split(",").some((part) => Number.parseFloat(part) * (part.includes("ms") ? 1 : 1000) > 20);
  let moving = 0;
  for (const el of [root, ...root.querySelectorAll("*")].slice(0, 6000)) {
    const s = getComputedStyle(el);
    const slides = long(s.transitionDuration) && s.transitionProperty.split(",").some((property) => MOVES.test(property.trim()));
    const running = el.getAnimations().filter((animation) => !(animation instanceof CSSTransition) && Number(animation.effect?.getTiming().duration) > 20);
    const plays = running.some((animation) => animation.effect instanceof KeyframeEffect && animation.effect.getKeyframes().some((frame) => Object.keys(frame).some((key) => !STILL.test(key))));
    if (slides || plays) moving++;
  }
  return moving;
}

export const rawFocusSchema = z.object({ tag: words, x: z.number(), y: z.number(), stop: z.boolean() });

/** The element that has the focus. `stop` when there is nothing more to learn: the page itself, or a frame. */
export function readFocus(el: Element, selector: string | null): z.infer<typeof rawFocusSchema> {
  const r = el.getBoundingClientRect();
  const outside = selector !== null && !document.querySelector(selector)?.contains(el);
  return { tag: (el.getAttribute("role") ?? el.tagName).slice(0, 100), x: r.left + scrollX, y: r.top + scrollY, stop: outside || el === document.body || el === document.documentElement || el.tagName === "IFRAME" };
}
