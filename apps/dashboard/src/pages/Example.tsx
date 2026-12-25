import { CLEAN_ROOM_NOTICE, type Tune } from "@clonelab/core/light";
import { useCallback, useEffect, useId, useRef, useState } from "react";
import { Breakdown } from "../components/Breakdown.tsx";
import { CodeView } from "../components/CodeView.tsx";
import { CopyButton } from "../components/Copy.tsx";
import { CurveEditor } from "../components/CurveEditor.tsx";
import { Frame } from "../components/Frame.tsx";
import { ReplayIcon, XIcon } from "../components/icons.tsx";
import { Licence } from "../components/Licence.tsx";
import { Reading } from "../components/Reading.tsx";
import { SaveCard } from "../components/SaveCard.tsx";
import { Tabs } from "../components/Tabs.tsx";
import { codeOf, type Example, EXAMPLES, frameOf, INPUT_LABELS, joined, scoreOf } from "../examples.ts";
import { shareLink, type Stack, STACKS } from "../site.ts";
import { tunedFiles, tunedSpec, useTuned } from "../tuned.ts";

export interface Highlighted { html: string[]; paths: string[] }

/** `highlighted` is empty in the browser: React then keeps the HTML that came with the page. */
export function ExamplePage({ example, highlighted }: { example: Example; highlighted: Partial<Record<Stack, Highlighted>> }) {
  const { slug, title, summary, hint, spec } = example;
  const [stack, setStack] = useState<Stack>("css");
  const [turn, setTurn] = useState(0);
  const [frame, setFrame] = useState<HTMLIFrameElement | null>(null);
  const [loaded, setLoaded] = useState(0);
  const [tune, setTune] = useState<Tune | null>(null);
  const [shaping, setShaping] = useState(false);
  const running = useRef<HTMLIFrameElement>(null);
  const tuned = useTuned(spec, tune, stack);
  const panel = useId();
  useEffect(() => void codeOf(slug, "css").catch(() => undefined), [slug]);

  const code = useCallback(async () => {
    if (!tune) return joined((await codeOf(slug, stack)).files);
    return joined((await tunedFiles(spec, tune, stack)).map(({ path, content }) => ({ path, code: content })));
  }, [slug, spec, stack, tune]);
  const prompt = useCallback(async () => {
    if (!tune) return (await codeOf(slug, stack)).prompt;
    const { buildPrompt } = await import("../gallery-core.ts");
    return buildPrompt(title, await tunedSpec(spec, tune), example.breakdown, stack);
  }, [slug, spec, stack, tune, title, example]);

  const label = STACKS.find((one) => one.id === stack)?.label ?? "";
  // The curve is shaped on the CSS version. The others follow in the code, where it is written the same way.
  const shown: Stack = shaping || stack === "tokens-json" ? "css" : stack;
  const others = EXAMPLES.filter((one) => one.slug !== slug);
  const score = scoreOf(slug);
  return (
    <>
      <section className="lead">
        <p><a href="/#examples">All interfaces</a></p>
        <h1>{title}</h1>
        <p>{summary}</p>
      </section>
      <div className="toolbar">
        <Tabs label="Stack" items={STACKS} value={stack} onChange={(next) => { setStack(next); setShaping(tune !== null); }} panelId={panel} />
        <p><Licence stack={stack} needs /></p>
      </div>
      <section className="study" id={panel} role="tabpanel" aria-label={`${title} in ${label}`}>
        <div className="instrument">
          <Frame element={running} src={frameOf(slug, shown)} title={`${title}, running`} turn={turn} onReady={(ready) => { setFrame(ready); setLoaded((n) => n + 1); }} />
          <p className="hint">{hint}{shown !== stack && <span>Running the CSS version</span>}<button type="button" className="text-button" onClick={() => setTurn(turn + 1)}><ReplayIcon />Start again</button></p>
        </div>
        <div className="shape">
          <CurveEditor key={slug} spec={spec} frame={running} onChange={setTune} onUse={() => setShaping(true)}>
            <CopyButton result className="button solid" text={code} label={`Copy the ${label} code with this curve`}>Copy {label} code</CopyButton>
            {shown === "css" && <Reading example={example} frame={frame} loaded={loaded} />}
          </CurveEditor>
        </div>
      </section>
      <section className="split" aria-labelledby="breakdown">
        <h2 id="breakdown">Breakdown</h2>
        <div>
          <Breakdown example={example} full score={score} />
          <p className="origin">Official example, {CLEAN_ROOM_NOTICE}. Works best from {INPUT_LABELS[example.input]}.</p>
        </div>
      </section>
      <section className="source" aria-label="Code">
        <header>
          <h2>Code</h2>
          <div>
            <CopyButton result text={code}>Copy code</CopyButton>
            <CopyButton result text={prompt}>Copy prompt</CopyButton>
            <SaveCard title={title} name={slug} spec={spec} score={score} tune={tune} />
            <a className="button square" href={shareLink(title, { kind: "example", slug })} target="_blank" rel="noopener noreferrer" aria-label="Share on X"><XIcon /></a>
          </div>
        </header>
        {STACKS.map(({ id, label: name }) => (
          <CodeView key={id} label={name} hidden={id !== stack} highlighted={highlighted[id]?.html ?? []} paths={highlighted[id]?.paths ?? []} tuned={id === stack ? tuned : null} />
        ))}
      </section>
      <nav className="others" aria-label="Other examples">
        <h2>Other examples</h2>
        <ul>{others.map((one) => <li key={one.slug}><a href={`/x/${one.slug}`}>{one.title}</a><span>{one.summary}</span></li>)}</ul>
      </nav>
    </>
  );
}
