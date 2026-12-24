import { findExample } from "../examples.ts";
import { type CatalogueEntry, matchSpec, type MatchResult, parseCatalogue } from "../match.ts";
import { safeFetch } from "./net.ts";
import { openInterface } from "./study.ts";

/** Reads the catalogue of the person's own components. A catalogue that does not answer never stops the comparison. */
async function readCatalogue(url: string, allowPrivate: boolean): Promise<{ entries: CatalogueEntry[]; warning: string | null }> {
  if (!url) return { entries: [], warning: null };
  const { host } = new URL(url);
  try {
    const answer = await safeFetch(url, { allowPrivate, accept: "text/markdown, text/plain", maxBytes: 500_000, timeoutMs: 8000 });
    if (answer.status !== 200 || /^\s*</.test(answer.body)) return { entries: [], warning: `The catalogue at ${host} is not an llms.txt file (status ${answer.status}). Only the built-in list was used.` };
    const entries = parseCatalogue(answer.body, answer.url);
    return { entries, warning: entries.length ? null : `The catalogue at ${host} lists no links. Only the built-in list was used.` };
  } catch (error) {
    return { entries: [], warning: `The catalogue was not read: ${error instanceof Error ? error.message : "unknown reason"} Only the built-in list was used.` };
  }
}

/** Looks for an open-source component close to an analysis, or to an official example. */
export async function matchAnalysis(root: string, id: string, options: { catalogUrl?: string; allowPrivate?: boolean } = {}): Promise<MatchResult> {
  const example = findExample(id);
  const stored = example ? null : await openInterface(root, id);
  const { entries, warning } = await readCatalogue(options.catalogUrl ?? "", options.allowPrivate ?? false);
  const spec = stored?.spec ?? example?.spec;
  if (!spec) throw new Error("unreachable");
  const result = matchSpec(stored?.id ?? id, spec, stored?.analysis ?? null, entries);
  return { ...result, warnings: warning ? [...result.warnings, warning] : result.warnings };
}
