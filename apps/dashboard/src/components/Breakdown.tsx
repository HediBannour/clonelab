import { describeMotion, type ComponentSpec, type Example } from "@clonelab/core/light";
import { CurveGlyph } from "./Curve.tsx";

export function Tokens({ tokens: t }: Pick<ComponentSpec, "tokens">) {
  const colors = [["Background", t.background], ["Surface", t.surface], ["Raised", t.raised], ["Text", t.text], ["Muted", t.muted], ["Accent", t.accent]] as const;
  return (
    <>
      <ul className="swatches" aria-label="Colours">
        {colors.map(([name, value]) => <li key={name}><span style={{ background: value }} aria-hidden="true" />{name} <code>{value}</code></li>)}
      </ul>
      <p>Radius {t.radius} px, padding {t.padding} px, gap {t.gap} px, text {t.fontSize} px</p>
    </>
  );
}

export function Breakdown({ example: { breakdown, spec }, full = false, score = null }: { example: Example; full?: boolean; score?: number | null }) {
  return (
    <dl className="breakdown">
      <div><dt>Trigger</dt><dd>{breakdown.trigger}</dd></div>
      <div><dt>Anchored</dt><dd>{breakdown.anchored}</dd></div>
      <div><dt>Moves</dt><dd>{breakdown.moves}</dd></div>
      {full && <div><dt>States</dt><dd>{breakdown.states}</dd></div>}
      <div>
        <dt>Timing</dt>
        <dd className="timing">
          <CurveGlyph spec={spec} />
          <span>Enter: {describeMotion(spec)}. Leave: {spec.motion.exitMs} ms.{spec.motion.staggerMs ? ` ${spec.motion.staggerMs} ms between parts.` : ""}</span>
        </dd>
      </div>
      {full && <div><dt>Principle</dt><dd>{breakdown.principle}</dd></div>}
      <div><dt>Tokens</dt><dd><Tokens tokens={spec.tokens} /></dd></div>
      {score !== null && <div><dt>Checked</dt><dd><strong>{score}/100</strong> with <code>clonelab verify</code>: structure, technique, accessibility and behaviour, in a real browser.</dd></div>}
    </dl>
  );
}
