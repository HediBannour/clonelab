import type { ItemSummary, PublicItem } from "@clonelab/core";
import { site } from "./site.ts";

/** Answers are validated here as well: this page does not have to trust the server. zod is loaded only when needed. */
async function get(path: string): Promise<unknown> {
  const response = await fetch(`${site.apiBaseUrl}/api/items${path}`, { signal: AbortSignal.timeout(10_000) });
  if (!response.ok) throw new Error(String(response.status));
  return response.json();
}

export async function listItems(cursor: string | null): Promise<{ items: ItemSummary[]; next: string | null }> {
  const [{ itemSummarySchema }, body] = await Promise.all([import("./gallery-core.ts"), get(cursor ? `?cursor=${encodeURIComponent(cursor)}` : "")]);
  const { items, next } = body as { items?: unknown[]; next?: unknown };
  return { items: (items ?? []).flatMap((item) => itemSummarySchema.safeParse(item).data ?? []), next: typeof next === "string" ? next : null };
}

export async function openItem(id: string): Promise<PublicItem> {
  if (!/^[a-z0-9]{12}$/.test(id)) throw new Error("400");
  const [{ publicItemSchema }, body] = await Promise.all([import("./gallery-core.ts"), get(`/${id}`)]);
  const { id: _id, createdAt: _createdAt, ...item } = body as Record<string, unknown>;
  return publicItemSchema.parse(item);
}
