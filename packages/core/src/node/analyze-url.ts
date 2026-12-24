import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { Browser, BrowserContextOptions, Page } from "playwright-core";
import { assignRoles, chroma, contrastPairs, labDistance, parseColor, rgbToOklab, toHex, type WeightedColor } from "../color.ts";
import { detectPattern } from "../detect.ts";
import type { Accessibility, Analysis, ColorToken, Section, SectionKind, StateGraph, Tokens, TypeToken, Viewport } from "../schema.ts";
import { CLEAN_ROOM_NOTICE } from "../defaults.ts";
import { emptyTokens, SCHEMA_VERSION } from "../schema.ts";
import { cssValue, fontName, roleName, splitList, tagName } from "../vocabulary.ts";
import { closing, openBrowser } from "./browser.ts";
import { clamp } from "./clean.ts";
import { AccessGateError, BlockedAddressError, CloneLabError } from "./errors.ts";
import { explore, onlyReading, readMotionPreference, readScroll } from "./explore.ts";
import { readStatic } from "./html-fallback.ts";
import { decodeImage, paletteOf, unique } from "./image.ts";
import { type FetchResult, explain, isPrivateAddress, parseWebUrl, safeFetch, startGuardProxy } from "./net.ts";
import { contrastOf, motionOfPage, motionOfStyles, targetsOf, whole } from "./page-motion.ts";
import { collectAccess, type RawAccess, rawAccessSchema } from "./page-probe.ts";
import { collectPage, type RawPage, rawPageSchema, type RawSection } from "./page-script.ts";
import { newId } from "./store.ts";

export interface UrlOptions {
  /** CSS selector of the one part to analyse. */
  selector?: string;
  allowPrivate?: boolean;
  width?: number;
  height?: number;
  timeoutMs?: number;
  /** How long the browser may spend on one page in all, whatever the page does. */
  budgetMs?: number;
  /** False leaves every control alone, even those that only open a menu or a tab. */
  interact?: boolean;
}

const LOGIN = /(?:^|[/.])(?:log-?in|sign-?in|auth|sso|oauth)(?:[/.?]|$)|^accounts?\./i;

function refuseStatus(status: number, headers: Record<string, unknown>, host: string): void {
  if (String(headers["cf-mitigated"] ?? "").includes("challenge")) throw new AccessGateError("it asks visitors to prove they are human");
  if (status === 401 || status === 407) throw new AccessGateError("it asks for a login");
  if (status === 402) throw new AccessGateError("it asks for a payment");
  if (status === 403 || status === 451) throw new AccessGateError(`the server refused access (${status})`);
  if (status === 429) throw new CloneLabError(`${host} is asking for fewer visits (429).`, "Wait a while before trying again.");
  if (status >= 400) throw new CloneLabError(`${host} answered with error ${status}.`, "Check the address in your browser.");
}

function refuseLogin(asked: URL, reached: URL): void {
  const was = `${asked.hostname}${asked.pathname}`;
  const is = `${reached.hostname}${reached.pathname}`;
  if (was !== is && LOGIN.test(is) && !LOGIN.test(was)) throw new AccessGateError("it sends visitors to a login page");
}

function refuseGate(gate: { captcha: boolean; loginOnly: boolean }, asked: URL, selector: string | null): void {
  if (gate.captcha) throw new AccessGateError("it asks visitors to prove they are human");
  if (gate.loginOnly && !LOGIN.test(asked.pathname) && !selector) throw new AccessGateError("it shows only a login form");
}

function kindOf(s: RawSection, index: number, firstTall: number): SectionKind {
  if (s.tag === "nav" || s.role === "navigation" || s.role === "tablist") return "nav";
  if (s.tag === "footer" || s.role === "contentinfo") return "footer";
  if ((s.tag === "header" || s.role === "banner" || index === 0) && s.rect.height < 160 && s.controls >= 2) return "nav";
  if (s.tag === "form" || s.fields >= 2) return "form";
  if (index === firstTall && s.biggestText >= 32 && s.columns < 3) return "hero";
  if (s.columns >= 3 || (s.columns === 2 && s.items >= 4)) return "grid";
  if (s.columns === 2) return "split";
  if (s.layout === "column" && s.items >= 4) return "list";
  if (s.mediaShare > 0.5) return "media";
  return s.textLength > 20 ? "text" : "block";
}

function toSections(raw: RawSection[]): Section[] {
  const known = raw.map((s) => ({ ...s, tag: tagName(s.tag), role: roleName(s.role) }));
  const firstTall = known.findIndex((s) => s.rect.height >= 160 && s.tag !== "nav" && s.biggestText >= 32);
  const count = (value: number, most: number) => clamp(Math.round(value), 0, most);
  return known.map((s, i) => ({
    kind: kindOf(s, i, firstTall),
    tag: s.tag,
    role: s.role,
    rect: { x: Math.round(s.rect.x), y: Math.round(s.rect.y), width: count(s.rect.width, 20_000), height: count(s.rect.height, 200_000) },
    layout: s.layout,
    columns: clamp(Math.round(s.columns), 1, 24),
    items: count(s.items, 2000),
    align: s.align,
    gap: count(s.gap, 2000),
    textLength: count(s.textLength, 5_000_000),
    headings: count(s.headings, 2000),
    controls: count(s.controls, 5000),
    media: count(s.media, 5000),
  }));
}

/** Areas come from the pixels, jobs come from the page: together they beat either one alone. */
export function combineColors(pixels: WeightedColor[], raw: Pick<RawPage, "textColors" | "fillColors">): ColorToken[] {
  const tokens = assignRoles(pixels);
  const near = (css: string) => {
    const color = parseColor(css);
    return color && color.a > 0.5 ? color : null;
  };
  const claim = (css: string | undefined, role: "text" | "accent") => {
    const color = css ? near(css) : null;
    if (!color) return;
    const lab = rgbToOklab(color);
    for (const token of tokens) if (token.role === role) token.role = "other";
    const match = tokens.find((token) => {
      const other = parseColor(token.hex);
      return token.role !== "background" && other !== null && labDistance(rgbToOklab(other), lab) < 0.06;
    });
    if (match) Object.assign(match, { role, hex: toHex(color) });
    else tokens.push({ hex: toHex(color), share: 0, role });
  };
  claim(raw.textColors[0]?.[0], "text");
  const accent = raw.fillColors.find(([css]) => {
    const color = near(css);
    return color !== null && chroma(rgbToOklab(color)) > 0.06;
  }) ?? raw.fillColors[0];
  claim(accent?.[0], "accent");

  // The page says exactly which colours it uses. The pixels only say how much of each there is.
  const declared = [...raw.textColors.slice(0, 12), ...raw.fillColors.slice(0, 24)].flatMap(([css]) => near(css) ?? []).map((rgb) => ({ hex: toHex(rgb), lab: rgbToOklab(rgb) }));
  const kept = tokens.map((token): ColorToken => {
    const color = parseColor(token.hex);
    const exact = color && declared.find(({ lab }) => labDistance(lab, rgbToOklab(color)) < 0.03);
    return exact ? { ...token, hex: exact.hex } : token;
  });
  for (const [css] of raw.textColors.slice(1, 4)) {
    const color = near(css);
    if (color && !kept.some(({ hex }) => hex === toHex(color))) kept.push({ hex: toHex(color), share: 0, role: "other" });
  }
  return kept.filter((token, i) => kept.findIndex(({ hex }) => hex === token.hex) === i).slice(0, 24);
}

function toTokens(raw: RawPage, pixels: WeightedColor[]): Tokens {
  const colors = combineColors(pixels, raw);
  const letters = raw.type.reduce((sum, t) => sum + t.weightOf, 0) || 1;
  const typography = new Map<string, TypeToken>();
  for (const { weightOf, ...t } of raw.type) {
    const token = { family: fontName(t.family), size: clamp(t.size, 0, 20_000), weight: clamp(t.weight, 1, 1000), lineHeight: clamp(t.lineHeight, 0, 10), letterSpacing: clamp(t.letterSpacing, -50, 200) };
    const key = JSON.stringify(token);
    typography.set(key, { ...token, share: (typography.get(key)?.share ?? 0) + weightOf / letters });
  }
  const often = (list: [number, number][], limit: number) => unique(list.slice(0, limit).map(([value]) => clamp(value, 0, 20_000)), 1);
  return {
    ...emptyTokens(),
    colors,
    contrast: contrastPairs(colors),
    typography: [...typography.values()].slice(0, 12).map((t) => ({ ...t, share: clamp(Math.round(t.share * 1000) / 1000, 0, 1) })),
    spacing: often(raw.spacing, 12),
    radii: often(raw.radii, 8),
    borders: raw.borders.flatMap(([css]) => cssValue(css, 80) ?? []).slice(0, 6),
    shadows: raw.shadows.flatMap(([css]) => cssValue(firstLayers(css, 240)) || []).slice(0, 6),
    breakpoints: raw.breakpoints.map((value) => clamp(value, 0, 20_000)).slice(0, 24),
  };
}

/** A shadow can have dozens of layers. The first ones are on top, so they are the ones to keep. */
function firstLayers(css: string, longest: number): string {
  let kept = "";
  for (const layer of splitList(css)) {
    const next = kept ? `${kept}, ${layer}` : layer;
    if (next.length > longest) break;
    kept = next;
  }
  return kept;
}

const QUIET = "img,video,picture,canvas,iframe,[style*='background-image']{visibility:hidden!important}";

/** Opens the page in its own window, and refuses the doors CloneLab does not open. */
/** A page that leaves in the middle of a measure makes it fail, whatever the reason given. If it left for a login page, that is the answer. */
async function refuseLateLogin(page: Page, asked: URL): Promise<void> {
  // The old page is gone a moment before the new address is known.
  await page.waitForURL(({ hostname, pathname }) => LOGIN.test(hostname + pathname), { timeout: 1500, waitUntil: "commit" }).catch(() => undefined);
  if (/^https?:/.test(page.url())) refuseLogin(asked, new URL(page.url()));
}

async function visit(browser: Browser, url: URL, { selector = null, timeoutMs = 30_000 }: { selector?: string | null; timeoutMs?: number }, size: BrowserContextOptions) {
  const context = await browser.newContext({ deviceScaleFactor: 1, acceptDownloads: false, serviceWorkers: "block", reducedMotion: "no-preference", ...size });
  try {
    const page = await context.newPage();
    const guard = await onlyReading(context, page);
    // A dialog would freeze the page. Dismissing it answers "no" to anything it asks.
    page.on("dialog", (dialog) => void dialog.dismiss().catch(() => undefined));
    page.on("popup", (popup) => void popup.close().catch(() => undefined));
    const response = await page.goto(url.href, { waitUntil: "domcontentloaded", timeout: timeoutMs });
    if (response) refuseStatus(response.status(), response.headers(), url.hostname);
    await page.waitForLoadState("load", { timeout: 8000 }).catch(() => undefined);
    const fonts = page.evaluate(() => document.fonts.ready.then(() => true)).catch(() => true);
    // A font that never arrives would hold up every screenshot. After a while, whatever is still loading is given up.
    if (!(await Promise.race([fonts, page.waitForTimeout(3000)]))) await page.evaluate(() => { stop(); });

    const read = async (): Promise<RawPage | null> => {
      const answer = await page.evaluate(collectPage, selector);
      // A page can send its visitors elsewhere, or put up a wall, some time after it has loaded.
      refuseLogin(url, new URL(page.url()));
      if (answer === null) return null;
      const raw = rawPageSchema.safeParse(answer);
      if (!raw.success) throw new CloneLabError(`${url.hostname} answers in a way that cannot be measured.`, "Take a screenshot and use analyze-image.");
      refuseGate(raw.data.gate, url, selector);
      return raw.data;
    };
    return { context, page, guard, read };
  } catch (error) {
    const [page] = context.pages();
    if (page) await refuseLateLogin(page, url).catch(async (login: unknown) => { await context.close().catch(() => undefined); throw login; });
    await context.close().catch(() => undefined);
    throw error;
  }
}

const readAccess = async (page: Page, selector: string | null): Promise<RawAccess | null> => {
  const answer = rawAccessSchema.safeParse(await page.evaluate(collectAccess, selector));
  return answer.success ? answer.data : null;
};

const viewportOf = (name: Viewport["name"], size: { width: number; height: number }, raw: RawPage): Viewport => ({
  name,
  ...size,
  overflow: Math.round(clamp(raw.overflow, 0, 20_000)),
  scrollHeight: Math.round(clamp(raw.scrollHeight, 0, 5_000_000)),
  sections: toSections(raw.sections).map(({ kind, columns, rect }) => ({ kind, columns, rect })),
});

const PHONE = { width: 390, height: 844 };

/** The same page on a phone, in a second window at the same time. A failure here takes nothing away from the first one. */
async function readPhone(browser: Browser, url: URL, options: UrlOptions, folder: string) {
  const { selector = null } = options;
  const { context, page, read } = await visit(browser, url, { selector, timeoutMs: 15_000 }, { viewport: PHONE, isMobile: true, hasTouch: true });
  try {
    await page.waitForTimeout(600);
    const raw = await read();
    if (!raw) return null;
    const access = await readAccess(page, selector);
    const shot = await page.screenshot({ type: "jpeg", quality: 60, fullPage: true, clip: { x: 0, y: 0, width: PHONE.width, height: Math.min(2400, Math.max(PHONE.height, raw.scrollHeight)) }, animations: "disabled", timeout: 15_000 });
    await writeFile(join(folder, "reference-mobile.jpg"), shot);
    return { viewport: viewportOf("mobile", PHONE, raw), targets: access ? targetsOf(access.targets, "mobile") : null };
  } finally {
    await context.close();
  }
}

async function readWithBrowser(browser: Browser, url: URL, options: UrlOptions, folder: string) {
  const { selector = null, width = 1440, height = 900, timeoutMs, interact = true } = options;
  // It starts with the desktop window and may fail long before anybody waits for it.
  const phone = width > 500 ? readPhone(browser, url, options, folder).catch(() => null) : null;
  const { context, page, guard, read } = await visit(browser, url, { selector, ...(timeoutMs !== undefined && { timeoutMs }) }, { viewport: { width, height } });
  try {
    const early = await read();
    await page.waitForTimeout(700);
    // Scrolling first also wakes up what only appears on the way down, so the picture shows it.
    const scroll = await readScroll(page, selector);
    const raw = await read();
    if (!raw) throw new CloneLabError(`Nothing on this page matches "${selector}".`, "Check the selector in your browser's inspector.");
    // Entrance animations may already be over, so the first look counts as well.
    raw.animations = [...(early?.animations ?? []), ...raw.animations.filter((a) => a.loops)].slice(0, 1000);

    const target = selector ? page.locator(selector).first() : null;
    const region = await target?.boundingBox();
    const clip = region
      ? { x: Math.max(0, region.x), y: Math.max(0, region.y + (await page.evaluate(() => scrollY))), width: Math.min(width, Math.max(1, region.width)), height: Math.min(6000, Math.max(1, region.height)) }
      : { x: 0, y: 0, width, height: Math.min(6000, Math.max(height, raw.scrollHeight)) };
    const plain = await page.screenshot({ type: "png", fullPage: true, clip, style: QUIET, animations: "disabled", timeout: 20_000 });
    const pixels = paletteOf(await decodeImage(plain));
    const shot = await page.screenshot({ type: "jpeg", quality: 62, fullPage: true, clip: { ...clip, height: Math.min(clip.height, 2400) }, animations: "disabled", timeout: 20_000 });
    refuseLogin(url, new URL(page.url()));
    await writeFile(join(folder, "reference.jpg"), shot);

    const access = await readAccess(page, selector);
    const reducedMotion = await readMotionPreference(page, selector, raw.reducedMotionRule);
    // From here on the page is used, so nothing measured above can have been changed by it.
    const used = await explore(page, selector, interact, guard);
    const mobile = await phone;

    const graph: StateGraph = {
      viewports: [viewportOf("desktop", { width, height }, raw), ...(mobile ? [mobile.viewport] : [])],
      nodes: used.nodes.slice(0, 80),
      edges: used.edges.slice(0, 200),
      opened: used.opened.slice(0, 12),
      scroll,
    };
    const accessibility: Accessibility | null = access && {
      contrast: contrastOf(access.text),
      targets: mobile?.targets ?? targetsOf(access.targets, "desktop"),
      keyboard: { ...used.keyboard, unreachable: whole(access.unreachable), positiveTabindex: whole(access.positiveTabindex) },
      names: { controls: whole(access.controls), missing: whole(access.missingNames), images: whole(access.images), imagesWithoutAlt: whole(access.imagesWithoutAlt) },
      structure: { lang: access.lang, main: whole(access.main), nav: whole(access.nav), h1: whole(access.h1), headings: whole(access.headings), skippedLevels: whole(access.skippedLevels) },
      reducedMotion,
    };
    return { raw, pixels, used, refused: guard.refused(), graph, accessibility, phoneMissing: phone !== null && mobile === null, width, height: Math.round(clip.height) };
  } catch (error) {
    await refuseLateLogin(page, url);
    throw error;
  } finally {
    await context.close();
  }
}

/** `folderFor` creates the folder of this analysis and returns its path. */
export async function analyzeUrl(input: string, folderFor: (id: string) => Promise<string>, options: UrlOptions = {}): Promise<{ analysis: Analysis; reference: string | null }> {
  const url = parseWebUrl(input);
  const allowPrivate = options.allowPrivate ?? false;
  const host = url.hostname;
  if (!allowPrivate && (host === "localhost" || host.endsWith(".localhost") || (/^[\d.]+$|^\[/.test(host) && isPrivateAddress(host)))) throw new BlockedAddressError(host);

  const guard = allowPrivate ? null : await startGuardProxy();
  const opened = await openBrowser(guard ? { proxy: { server: guard.url } } : {});
  const id = newId("url", host);
  const base = { schemaVersion: SCHEMA_VERSION, id, createdAt: new Date().toISOString(), notice: CLEAN_ROOM_NOTICE } as const;
  const source = { type: "url" as const, label: host, location: url.href.slice(0, 4000) };
  const warnings: string[] = [];
  const budgetMs = options.budgetMs ?? 90_000;
  // Nothing the page does can stop this clock. Closing the browser ends whatever was waiting for the page.
  const end = closing(opened.browser, budgetMs);

  try {
    if (opened.browser) {
      try {
        const folder = await folderFor(id);
        const { raw, pixels, used, refused, graph, accessibility, phoneMissing, width, height } = await readWithBrowser(opened.browser, url, options, folder);
        const { states } = used;
        const sections = toSections(raw.sections);
        const tokens = toTokens(raw, pixels);
        const motion = motionOfPage(raw, used.seen);
        if (phoneMissing) warnings.push("The page could not be read at phone size. Everything else was measured.");
        if (used.stopped) warnings.push("One control stayed open or changed the page, so the next ones were not pressed.");
        if (refused) warnings.push(`${refused} request(s) were stopped while the controls were tried, because they would have sent something or left the page.`);
        if (raw.gate.paywall) warnings.push("This page says part of it is reserved for subscribers. Only what is public was measured.");
        if (raw.unreadableSheets) warnings.push(`${raw.unreadableSheets} stylesheet(s) from another site could not be read, so some breakpoints may be missing.`);
        if (!motion.transitions.length) warnings.push("No CSS motion was found. If you see movement, it is made in JavaScript: record it and run analyze-video.");
        else warnings.push("Only CSS motion can be read from a page. For movement made in JavaScript, record it and run analyze-video.");
        return {
          reference: join(folder, "reference.jpg"),
          analysis: { ...base, source: { ...source, width, height }, mode: "full", warnings, sections, tokens, states: states.slice(0, 60), motion, graph, accessibility, pattern: detectPattern("url", { sections, tokens, states, motion, roles: raw.roles, scroll: graph.scroll }) },
        };
      } catch (error) {
        if (guard?.blocked.has(host)) throw new BlockedAddressError(host);
        if (error instanceof CloneLabError) throw error;
        const message = error instanceof Error ? error.message : String(error);
        if (/ERR_NAME_NOT_RESOLVED/.test(message)) throw new CloneLabError(`${host} was not found.`, "Check the spelling and your connection.");
        if (/ERR_CERT/.test(message)) throw new CloneLabError(`${host} has an invalid certificate, so it was not opened.`, "Take a screenshot and use analyze-image.");
        if (/is not a valid selector|SyntaxError/.test(message)) throw new CloneLabError(`"${options.selector}" is not a valid CSS selector.`, "Example: main > section:nth-of-type(2)");
        // The proxy reports an unknown host or a refused connection as an empty answer: the direct read below says which.
        warnings.push(end.late() ? `This page kept the browser busy for more than ${Math.round(budgetMs / 1000)} seconds, so the simpler reading was used.` : "The browser could not finish reading this page, so the simpler reading was used.");
      }
    } else {
      warnings.push(`${opened.reason} The page was read without a browser: positions, states and measured areas are missing.`, opened.hint);
    }

    const page: FetchResult = await safeFetch(url, { allowPrivate }).catch((error: unknown) => { throw explain(error, host); });
    refuseStatus(page.status, page.headers, host);
    refuseLogin(url, new URL(page.url));
    if (!/html/i.test(String(page.headers["content-type"] ?? "html"))) throw new CloneLabError("This address is not a web page.", "For a picture use analyze-image, for a video use analyze-video.");
    const reading = await readStatic(page, options.selector ?? null, { allowPrivate });
    if (!reading) throw new CloneLabError(`Nothing on this page matches "${options.selector}".`, "The part may be added by JavaScript. Install a browser to read it.");
    refuseGate(reading.gate, url, options.selector ?? null);
    if (reading.missing) warnings.push(`${reading.missing} stylesheet(s) could not be loaded.`);
    if (/isAccessibleForFree"\s*:\s*"?false/i.test(page.body)) warnings.push("This page says part of it is reserved for subscribers. Only what is public was measured.");
    const motion = motionOfStyles(reading.transitions);
    await folderFor(id);
    return {
      reference: null,
      analysis: {
        ...base,
        source: { ...source, width: options.width ?? 1440, height: options.height ?? 900 },
        mode: "degraded",
        warnings,
        sections: reading.sections,
        tokens: reading.tokens,
        states: [],
        motion,
        graph: null,
        accessibility: null,
        pattern: detectPattern("url", { sections: reading.sections, tokens: reading.tokens, states: [], motion, roles: reading.roles }),
      },
    };
  } finally {
    await end.close();
    await guard?.close();
  }
}
