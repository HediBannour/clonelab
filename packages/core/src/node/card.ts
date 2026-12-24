import { resolve } from "node:path";
import { CARD, cardSvg } from "../card.ts";
import { PATTERNS } from "../codegen/index.ts";
import { findExample } from "../examples.ts";
import { CUT_OFF, openBrowser } from "./browser.ts";
import { tally } from "../evidence.ts";
import { countsOf, studyCardSvg } from "../study-card.ts";
import { verifyStudy } from "./labs/index.ts";
import { readLedger } from "./ledger.ts";
import { writeInside } from "./store.ts";
import { lastScore, openAny, type StoredStudy } from "./study.ts";
import { lastVerify, verifyAnalysis, verifyExample } from "./verify.ts";

/** Turns our own drawing into a picture, in a browser of its own that is cut from the network. */
export async function cardPng(svg: string): Promise<{ png: Buffer } | { png: null; reason: string; hint: string }> {
  const opened = await openBrowser(CUT_OFF);
  if (!opened.browser) return { png: null, reason: opened.reason, hint: opened.hint };
  const { browser } = opened;
  try {
    const context = await browser.newContext({ viewport: { ...CARD }, deviceScaleFactor: 1, javaScriptEnabled: false, offline: true, serviceWorkers: "block" });
    const page = await context.newPage();
    await page.setContent(`<!doctype html><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'"><style>body{margin:0;background:#050505}svg{display:block}</style>${svg}`, { timeout: 15_000 });
    return { png: await page.screenshot({ type: "png", clip: { x: 0, y: 0, ...CARD }, timeout: 15_000 }) };
  } finally {
    // Started above, for this picture only.
    await browser.close().catch(() => undefined);
  }
}

export interface Card { path: string; score: number | null; warning: string | null }

async function keep(folder: string, name: string, svg: string): Promise<{ path: string; problem: string | null }> {
  const drawn = await cardPng(svg);
  if (drawn.png) return { path: await writeInside(folder, `${name}.png`, drawn.png), problem: null };
  return { path: await writeInside(folder, `${name}.svg`, svg), problem: `A PNG needs a browser, so an SVG was written. ${drawn.reason} ${drawn.hint}` };
}

/** The card of a study: what was judged and what was seen, in numbers. */
export async function studyCard(stored: StoredStudy, judge: boolean): Promise<{ svg: string; score: number | null; warning: string | null }> {
  let warning: string | null = null;
  const result = await lastScore(stored) ?? (judge ? await verifyStudy(stored).then((done) => done.result, (error: Error) => { warning = `The score is missing. ${error.message}`; return null; }) : null);
  const evidence = await readLedger(stored.folder);
  const { lab, spec } = stored.study;
  return { svg: studyCardSvg({ lab, counts: countsOf(lab, spec), result, tally: evidence && tally(evidence.ledger) }), score: result?.score ?? null, warning };
}

/** Draws the card of an analysis next to it, or the card of an official example in `here`. */
export async function saveCard(root: string, id: string, here = process.cwd()): Promise<Card> {
  const example = findExample(id);
  const opened = example ? null : await openAny(root, id);
  if (opened?.kind === "study") {
    const { svg, score, warning } = await studyCard(opened.stored, true);
    const { path, problem } = await keep(opened.stored.folder, "card", svg);
    return { path, score, warning: problem ?? warning };
  }
  const stored = opened?.stored ?? null;
  const spec = stored?.spec ?? example?.spec;
  if (!spec) throw new Error("unreachable");
  let warning: string | null = null;
  const judge = async () => (stored ? (await verifyAnalysis(root, stored.id)).result : verifyExample(id));
  const result = (stored && (await lastVerify(stored))) ?? (await judge().catch((error: Error) => {
    warning = `The score is missing. ${error.message}`;
    return null;
  }));
  const score = result?.score ?? null;
  const [folder, name] = stored ? [stored.folder, "card"] as const : [resolve(here), `clonelab-${id}`] as const;
  const { path, problem } = await keep(folder, name, cardSvg({ title: PATTERNS[spec.pattern].title, spec, score }));
  return { path, score, warning: problem ?? warning };
}
