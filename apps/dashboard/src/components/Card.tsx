import { CLEAN_ROOM_NOTICE, type Example } from "@clonelab/core/light";
import { useId, useState } from "react";
import { codeOf, frameOf, joined, playsOnce } from "../examples.ts";
import { shareLink, type Stack, STACKS } from "../site.ts";
import { Breakdown } from "./Breakdown.tsx";
import { CopyButton } from "./Copy.tsx";
import { Frame } from "./Frame.tsx";
import { ReplayIcon, XIcon } from "./icons.tsx";
import { Tabs } from "./Tabs.tsx";

const VIEWS = [{ id: "preview", label: "Preview" }, { id: "breakdown", label: "Breakdown" }] as const;

export function Card({ example, stack }: { example: Example; stack: Stack }) {
  const [view, setView] = useState<"preview" | "breakdown">("preview");
  const [turn, setTurn] = useState(0);
  const panel = useId();
  const { slug, title, summary, hint } = example;
  const stackLabel = STACKS.find((one) => one.id === stack)?.label ?? "";
  return (
    <article className="card">
      <header>
        <h3><a href={`/x/${slug}`}>{title}</a></h3>
        <Tabs label={`${title}: view`} items={VIEWS} value={view} onChange={setView} panelId={panel} className="small" />
      </header>
      <div className="stage" id={panel} role="tabpanel" aria-label={view === "preview" ? "Preview" : "Breakdown"} tabIndex={view === "breakdown" ? 0 : -1}>
        <div hidden={view !== "preview"}><Frame src={frameOf(slug, "css")} title={`${title}, running`} turn={turn} patient={playsOnce(slug)} /></div>
        {view === "breakdown" && <Breakdown example={example} />}
      </div>
      <div className="about">
        <p>{summary}</p>
        <p className="hint">
          {hint}
          {(slug === "stagger-reveal" || slug === "mosaic-reveal") && <button type="button" className="text-button" onClick={() => { setView("preview"); setTurn(turn + 1); }}><ReplayIcon />Replay</button>}
        </p>
      </div>
      <footer>
        <CopyButton result text={async () => joined((await codeOf(slug, stack)).files)} label={`Copy code of ${title} in ${stackLabel}`}>Copy code</CopyButton>
        <CopyButton result text={async () => (await codeOf(slug, stack)).prompt} label={`Copy prompt for ${title} in ${stackLabel}`}>Copy prompt</CopyButton>
        <a className="button square" href={shareLink(title, { kind: "example", slug })} target="_blank" rel="noopener noreferrer" aria-label={`Share ${title} on X`}><XIcon /></a>
        <p>Official example, {CLEAN_ROOM_NOTICE}</p>
      </footer>
    </article>
  );
}
