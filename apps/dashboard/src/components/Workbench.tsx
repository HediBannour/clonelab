import { type ReactNode, useCallback, useId, useRef, useState } from "react";
import { EXAMPLES, frameOf, scoreOf } from "../examples.ts";
import { type LabName, LABS, labFrame, SUMMARY } from "../labs.ts";
import { Frame } from "./Frame.tsx";
import { Tabs } from "./Tabs.tsx";
import { Trace } from "./Trace.tsx";

const pill = EXAMPLES[0];
type Kind = LabName | "interface";
const calm = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

/** Moves the pill once when it is first seen, so there is something to read before the first gesture. */
function movePill(frame: HTMLIFrameElement) {
  const view = frame.contentWindow as (Window & typeof globalThis) | null;
  if (!view || calm()) return;
  setTimeout(() => view.document.querySelectorAll(".pill-nav > ul:not([inert]) a")[2]?.dispatchEvent(new view.PointerEvent("pointerenter")), 700);
}
/** Gives the agent its goal. It works alone until it needs a yes, and that is left to the visitor. */
function startAgent(frame: HTMLIFrameElement) {
  if (calm()) return;
  setTimeout(() => frame.contentDocument?.querySelector<HTMLButtonElement>("form.compose button[type=submit]")?.click(), 900);
}

function Interface() {
  const [frame, setFrame] = useState<HTMLIFrameElement | null>(null);
  const [loaded, setLoaded] = useState(0);
  if (!pill) return null;
  return (
    <div className="instrument">
      <Frame src={frameOf(pill.slug, "css")} title="Pill navigation, running" onReady={(ready) => { setFrame(ready); setLoaded((n) => n + 1); movePill(ready); }} />
      <Trace example={pill} frame={frame} loaded={loaded} prompt="Point at a link above" />
    </div>
  );
}

interface About { title: string; given: ReactNode; facts: string[]; score: number | null; hint: string; more: { href: string; words: string } }
function aboutOf(kind: Kind): About {
  const lab = LABS.find(({ id }) => id === kind);
  if (!lab) return {
    title: "Interface", given: "an address, a screenshot or a screen recording", score: pill ? scoreOf(pill.slug) : null, hint: "Point at a link. The dots are what your browser really showed.",
    facts: ["Structure, colours, type, states and motion", "Eight stacks: React, CSS, Motion, GSAP, Vue, Svelte, tokens and a demo page"], more: { href: "#examples", words: "See twelve examples" },
  };
  const { given, facts, score } = SUMMARY[lab.id];
  return {
    title: lab.title, given: given ? <><code>{given}</code>, invented for this page</> : "the API and the agent of this page", score, hint: lab.hint,
    facts: lab.id === "product" ? ["Each route of the API is a tool of the agent", "A change waits for a yes", "The key never reaches the model"] : facts.slice(0, 2),
    more: { href: `/labs/${lab.id}`, words: "Read how it was done" },
  };
}

const KINDS: readonly { id: Kind; title: string; from: string }[] = [LABS[0], LABS[1], { id: "interface" as const, title: "Interface", from: "from a page, a picture, a recording" }, ...LABS.slice(2)].filter((one) => one !== undefined);

/** Seven kinds of software, rebuilt and running. The visitor uses them, and reads what they were made from. */
export function Workbench() {
  const [kind, setKind] = useState<Kind>("agent");
  const panel = useId();
  const started = useRef(false);
  const ready = useCallback((frame: HTMLIFrameElement) => {
    if (started.current || !frame.src.endsWith("/agent")) return;
    started.current = true;
    startAgent(frame);
  }, []);
  const { title, given, facts, score, hint, more } = aboutOf(kind);
  return (
    <section className="workbench" aria-label="Rebuilt software, running in this page">
      <div className="rail">
        <Tabs vertical label="Kind of software" value={kind} onChange={setKind} panelId={panel} items={KINDS.map(({ id, title: name, from }) => ({ id, label: <><span>{name}</span><small>{from}</small></> }))} />
        <div className="record">
          <dl>
            <div><dt>Given</dt><dd>{given}</dd></div>
            <div><dt>Found</dt><dd><ul>{facts.map((fact) => <li key={fact}>{fact}</li>)}</ul></dd></div>
            {score !== null && <div><dt>Score</dt><dd><strong>{score}</strong>/100, from running it</dd></div>}
          </dl>
          <p><a href={more.href}>{more.words}</a></p>
        </div>
      </div>
      <div className="running" id={panel} role="tabpanel" aria-label={`${title}, running`}>
        {kind === "interface" ? <Interface /> : <Frame key={kind} src={labFrame(kind)} title={`${title}, running`} onReady={ready} />}
        <p className="hint">{hint}</p>
      </div>
    </section>
  );
}
