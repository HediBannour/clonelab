import type { ItemSummary } from "@clonelab/core";
import { useEffect, useState } from "react";
import { listItems } from "../community.ts";
import { site } from "../site.ts";

const FROM = { url: "a page", image: "a screenshot", video: "a recording" } as const;

export function Community() {
  const [items, setItems] = useState<ItemSummary[]>([]);
  const [next, setNext] = useState<string | null>(null);
  const [state, setState] = useState<"loading" | "ready" | "failed">("loading");
  const more = (cursor: string | null) => {
    setState("loading");
    listItems(cursor).then((page) => { setItems((before) => [...before, ...page.items]); setNext(page.next); setState("ready"); }, () => setState("failed"));
  };
  useEffect(() => {
    let current = true;
    listItems(null).then((page) => { if (current) { setItems(page.items); setNext(page.next); setState("ready"); } }, () => { if (current) setState("failed"); });
    return () => { current = false; };
  }, []);
  return (
    <section className="split" aria-labelledby="community">
      <h2 id="community">From the community</h2>
      <div>
        {items.length > 0 && <ul className="items">{items.map((item) => <li key={item.id}><a href={`/community#${item.id}`}>{item.title}</a><span>Rebuilt from {FROM[item.source]}, <time dateTime={item.createdAt}>{item.createdAt.slice(0, 10)}</time></span></li>)}</ul>}
        <p role="status">
          {state === "loading" && "Loading"}
          {state === "failed" && "The community gallery did not answer. The official examples work without it."}
          {state === "ready" && !items.length && <>Nothing here yet. Share the first one with <code>npx {site.npmPackageName} publish latest</code>.</>}
        </p>
        {next && state !== "loading" && <button type="button" className="button" onClick={() => more(next)}>Show more</button>}
      </div>
    </section>
  );
}
