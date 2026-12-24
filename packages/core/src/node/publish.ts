import * as z from "zod";
import { PATTERNS } from "../codegen/index.ts";
import { MAX_ITEM_BYTES, type PublicItem, toPublicItem } from "../public-item.ts";
import type { Removal } from "../sanitize.ts";
import { CloneLabError } from "./errors.ts";
import { type StoredAnalysis, writeInside } from "./store.ts";

export interface Publication { item: PublicItem; removed: Removal[]; bytes: number }

const FROM = { url: "a web page", image: "a screenshot", video: "a recording" } as const;

/** Builds what would leave the machine, without sending anything. */
export function preparePublication({ analysis, spec }: StoredAnalysis, title?: string): Publication {
  // The default title never names the site that was studied.
  const { item, removed } = toPublicItem(analysis, spec, title?.trim() || `${PATTERNS[spec.pattern].title}, from ${FROM[analysis.source.type]}`);
  const bytes = Buffer.byteLength(JSON.stringify(item));
  if (bytes > MAX_ITEM_BYTES) throw new CloneLabError(`This analysis is too large to publish (${Math.round(bytes / 1000)} kB).`, "Analyse one component instead of a whole page, with --selector.");
  return { item, removed, bytes };
}

const receiptSchema = z.object({ id: z.string().max(64), status: z.enum(["pending", "approved"]) });
export type Receipt = z.infer<typeof receiptSchema>;

export async function sendPublication(item: PublicItem, apiBaseUrl: string): Promise<Receipt> {
  const url = new URL(`${apiBaseUrl}/api/items`);
  if (url.protocol !== "https:" && !["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)) throw new CloneLabError("The gallery address must use https.", "Check apiBaseUrl.");
  let response: Response;
  try {
    // A redirect could send the item to another site, so it is not followed.
    response = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(item), redirect: "error", signal: AbortSignal.timeout(20_000) });
  } catch {
    throw new CloneLabError(`The gallery at ${url.host} did not answer. Nothing was published.`, "Try again later, or export the files with --export.");
  }
  const body: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    const reason = z.object({ error: z.string().max(300) }).safeParse(body);
    throw new CloneLabError(`The gallery refused this item${reason.success ? `: ${reason.data.error}` : ` (error ${response.status}).`}`);
  }
  const receipt = receiptSchema.safeParse(body);
  if (!receipt.success) throw new CloneLabError(`${url.host} did not answer like a CloneLab gallery.`, "Check apiBaseUrl.");
  return receipt.data;
}

/** The same content as a file, for when there is no gallery to send it to. */
export async function exportPublication(folder: string, item: PublicItem): Promise<string> {
  return writeInside(folder, "publish/item.json", `${JSON.stringify(item, null, 2)}\n`);
}
