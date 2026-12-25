import type { PublicItem } from "@clonelab/core";
import { describeMotion, type Tune } from "@clonelab/core/light";
import { type RefObject, useCallback, useEffect, useRef, useState } from "react";
import { Tokens } from "../components/Breakdown.tsx";
import { Community } from "../components/Community.tsx";
import { CopyButton } from "../components/Copy.tsx";
import { CurveGlyph } from "../components/Curve.tsx";
import { CurveEditor } from "../components/CurveEditor.tsx";
import { Licence } from "../components/Licence.tsx";
import { SaveCard } from "../components/SaveCard.tsx";
import { Tabs } from "../components/Tabs.tsx";
import { openItem } from "../community.ts";
import { findExample, joined } from "../examples.ts";
import { site, type Stack, STACKS } from "../site.ts";
import { tunedSpec } from "../tuned.ts";

/** Someone else's settings, in a frame without an origin. It receives numbers and colours, and builds the page itself. */
function Sandbox({ item, frame }: { item: PublicItem; frame: RefObject<HTMLIFrameElement | null> }) {
  useEffect(() => {
    const answer = (event: MessageEvent) => {
      if (event.source === frame.current?.contentWindow && event.data === "ready") frame.current?.contentWindow?.postMessage({ spec: item.spec }, "*");
    };
    addEventListener("message", answer);
    return () => removeEventListener("message", answer);
  }, [item, frame]);
  return <div className="frame"><iframe ref={frame} src="/community-frame" title={`${item.title}, running`} sandbox="allow-scripts" /></div>;
}

function Item({ item }: { item: PublicItem }) {
  const [stack, setStack] = useState<Stack>("css");
  const [tune, setTune] = useState<Tune | null>(null);
  const frame = useRef<HTMLIFrameElement>(null);
  const settings = useCallback(async () => (tune ? tunedSpec(item.spec, tune) : item.spec), [item, tune]);
  const code = useCallback(async () => {
    const { generateCode } = await import("../gallery-core.ts");
    return joined(generateCode(await settings(), stack).files.map(({ path, content }) => ({ path, code: content })));
  }, [settings, stack]);
  const prompt = useCallback(async () => {
    const { buildPrompt, PATTERNS } = await import("../gallery-core.ts");
    // The title was written by a stranger, so it stays out of what gets pasted into an agent.
    return buildPrompt(PATTERNS[item.spec.pattern].title, await settings(), null, stack);
  }, [item, settings, stack]);
  return (
    <>
      <section className="lead"><p><a href="/community">All items</a></p><h1>{item.title}</h1><p>Shared by the community, {item.notice}, MIT.</p></section>
      <section className="study shared">
        <div className="instrument"><Sandbox item={item} frame={frame} /></div>
        <div className="shape"><CurveEditor key={item.title} spec={item.spec} frame={frame} onChange={setTune} /></div>
      </section>
      <section className="split" aria-labelledby="settings">
        <h2 id="settings">Settings</h2>
        <div id="community-code">
          <dl className="breakdown">
            <div><dt>Timing</dt><dd className="timing"><CurveGlyph spec={item.spec} /><span>{describeMotion(item.spec)}</span></dd></div>
            <div><dt>Tokens</dt><dd><Tokens tokens={item.spec.tokens} /></dd></div>
          </dl>
          <Tabs label="Stack" items={STACKS} value={stack} onChange={setStack} panelId="community-code" />
          <p className="pair"><CopyButton result text={code}>Copy code</CopyButton><CopyButton result text={prompt}>Copy prompt</CopyButton><SaveCard title={findExample(item.spec.pattern)?.title ?? "Component"} name={item.spec.pattern} spec={item.spec} score={null} tune={tune} /></p>
          <p className="origin"><Licence stack={stack} needs /></p>
        </div>
      </section>
    </>
  );
}

export function CommunityPage() {
  const [item, setItem] = useState<PublicItem | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    const open = () => {
      const id = location.hash.slice(1);
      setItem(null);
      setFailed(false);
      if (id && site.apiBaseUrl) openItem(id).then(setItem, () => setFailed(true));
    };
    open();
    addEventListener("hashchange", open);
    return () => removeEventListener("hashchange", open);
  }, []);
  if (item) return <Item item={item} />;
  return (
    <>
      <section className="lead">
        <p><a href="/">Home</a></p>
        <h1>Community</h1>
        <p>{failed ? "This item could not be opened. It may have been removed, or may still be waiting for approval." : site.apiBaseUrl ? "Analyses people chose to share. They contain measurements and settings, never code or addresses." : "This site has no community gallery yet. The official examples are on the home page."}</p>
      </section>
      {site.apiBaseUrl && <Community />}
    </>
  );
}
