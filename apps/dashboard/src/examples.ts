import { EXAMPLES, type Example, findExample } from "@clonelab/core/light";
import scores from "./scores.json";
import type { Stack } from "./site.ts";

export { EXAMPLES, findExample };
export type { Example };

export interface Written { files: { path: string; code: string }[]; prompt: string }
type Code = Record<Stack, Written>;
const written = import.meta.glob<Code>("./generated/code/*.json", { import: "default" });
/** Fetched after the page and not with it. The browser keeps each one, so asking twice costs nothing. */
export async function codeOf(slug: string, stack: Stack): Promise<Written> {
  const found = (await written[`./generated/code/${slug}.json`]?.())?.[stack];
  if (!found) throw new Error(`No ${stack} code for ${slug}`);
  return found;
}

/** Everything a stack is made of, ready to paste. Several files come one after the other, each under its own name. */
export const joined = (files: Written["files"]) => (files.length === 1 ? files[0]?.code ?? "" : files.map(({ path, code }) => `/* ${path} */\n${code}`).join("\n"));

/** Tokens are values and not a component, so the CSS version stands in for them. */
export const frameOf = (slug: string, stack: Stack) => `/frames/${stack === "tokens-json" ? "css" : stack}/${slug}`;
/** These play by themselves, once. */
export const playsOnce = (slug: string) => slug === "stagger-reveal" || slug === "citation-bar" || slug === "mosaic-reveal";
/** What `clonelab verify` gave the CSS version of an example. Written by scripts/scores.mjs. */
export const scoreOf = (slug: string): number | null => (scores as Record<string, { score: number }>)[slug]?.score ?? null;
export const INPUT_LABELS = { url: "a page", screenshot: "a screenshot", motion: "a recording" } as const;
