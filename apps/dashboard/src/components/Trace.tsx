import { describeMotion, type EasingEstimate, type Example, springAt, bezierAt } from "@clonelab/core/light";
import { type PointerEvent, useCallback, useEffect, useRef, useState } from "react";
import { type Point, type Run, watch } from "../measure.ts";
import { curveOf } from "./Curve.tsx";

const W = 560;
const H = 200;
const PAD = { left: 8, right: 8, top: 26, bottom: 26 };
const TOP = 1.12;

function curve({ easing: { spring, bezier }, durationMs, lateMs }: Run): (ms: number) => number {
  const since = (ms: number) => Math.max(0, ms - lateMs);
  if (spring) return (ms) => springAt(spring, since(ms) / 1000);
  return (ms) => bezierAt(bezier ?? [0, 0, 1, 1], Math.min(1, since(ms) / durationMs));
}

export const words = (easing: EasingEstimate, durationMs: number) => {
  if (easing.spring) return `spring, stiffness ${easing.spring.stiffness}, damping ${easing.spring.damping}`;
  return `${Math.round(durationMs)} ms, ${easing.css}`;
};

interface Props { example: Example; frame: HTMLIFrameElement | null; loaded: number; prompt: string }

/** Watches the running component and draws what it did: one dot per frame, and the curve rebuilt from the dots. */
export function Trace({ example, frame, loaded, prompt }: Props) {
  const [run, setRun] = useState<Run | null>(null);
  const [cursor, setCursor] = useState<number | null>(null);
  const [calm, setCalm] = useState(false);
  const svg = useRef<SVGSVGElement>(null);

  useEffect(() => {
    const query = matchMedia("(prefers-reduced-motion: reduce)");
    const update = () => setCalm(query.matches);
    update();
    query.addEventListener("change", update);
    return () => query.removeEventListener("change", update);
  }, []);
  useEffect(() => {
    const view = frame?.contentWindow;
    if (!view || !loaded) return;
    return watch(view, example.probe, (result) => { setRun(result); setCursor(null); });
  }, [frame, loaded, example]);

  const planned = curveOf(example.spec);
  const points: Point[] = run?.points ?? [];
  const span = Math.max(planned.durationMs, points.at(-1)?.ms ?? 0, 200);
  const fitted = run && curve(run);
  const line = fitted ?? ((ms: number) => planned.at(Math.min(1, ms / planned.durationMs)));
  const x = (ms: number) => PAD.left + (ms / span) * (W - PAD.left - PAD.right);
  const y = (p: number) => H - PAD.bottom - (p / TOP) * (H - PAD.top - PAD.bottom);
  const path = Array.from({ length: 101 }, (_, i) => `${i ? "L" : "M"}${x((i / 100) * span).toFixed(1)} ${y(line((i / 100) * span)).toFixed(1)}`).join("");
  const step = span > 1200 ? 500 : span > 500 ? 200 : 100;
  const ticks = Array.from({ length: Math.floor(span / step) + 1 }, (_, i) => i * step);

  const move = useCallback((event: PointerEvent) => {
    const box = svg.current?.getBoundingClientRect();
    if (box) setCursor(((event.clientX - box.left) / box.width) * W);
  }, []);
  const near = cursor === null || !run ? null : run.points.reduce((a, b) => (Math.abs(x(b.ms) - cursor) < Math.abs(x(a.ms) - cursor) ? b : a));

  const said = run ? words(run.easing, run.durationMs) : null;
  return (
    <figure className="trace">
      <svg ref={svg} viewBox={`0 0 ${W} ${H}`} role="img" aria-label={said ? `${example.probe.label} over time, measured. Rebuilt as ${said}.` : `${example.probe.label} over time, as written in the code.`} onPointerMove={move} onPointerLeave={() => setCursor(null)}>
        <line className="guide" x1={PAD.left} x2={W - PAD.right} y1={y(0)} y2={y(0)} />
        <line className="guide" x1={PAD.left} x2={W - PAD.right} y1={y(1)} y2={y(1)} />
        <text x={PAD.left} y={y(1) - 8}>{example.probe.label}</text>
        {ticks.map((ms, i) => <text key={ms} x={x(ms)} y={H - 8} textAnchor={i === 0 ? "start" : x(ms) > W - 30 ? "end" : "middle"}>{ms}{i === 0 ? " ms" : ""}</text>)}
        <path key={`line${run?.at ?? ""}`} className={fitted ? "line" : "line planned"} d={path} style={{ animationDelay: `${Math.round(points.at(-1)?.ms ?? 0)}ms` }} />
        {near && <line className="cursor" x1={x(near.ms)} x2={x(near.ms)} y1={PAD.top - 8} y2={y(0)} />}
        {/* The dots come back one by one, as far apart in time as they were in the movement. */}
        {points.map((point) => <circle key={`${run?.at}-${point.ms}`} className="dot" cx={x(point.ms)} cy={y(point.p)} r={point === near ? 4.5 : 2.6} style={{ animationDelay: `${Math.round(point.ms)}ms` }} />)}
        {near && fitted && (
          <text className="reading" x={x(near.ms) > W * 0.6 ? x(near.ms) - 8 : x(near.ms) + 8} y={y(0.12)} textAnchor={x(near.ms) > W * 0.6 ? "end" : "start"}>
            {Math.round(near.ms)} ms: {Math.round(near.p * 100)} %, curve {Math.round(fitted(near.ms) * 100)} %
          </text>
        )}
      </svg>
      <figcaption>
        {calm ? <p>Your system asks for less motion, so the component changes at once and there is no movement to measure.</p> : (
          <dl>
            <div><dt><span className="key dots" aria-hidden="true" />Measured in your browser</dt><dd>{run ? `${run.points.length} frames in ${Math.round(run.points.at(-1)?.ms ?? 0)} ms` : prompt}</dd></div>
            {/* The same three lines before and after a reading: the component above must not move under the pointer. */}
            <div><dt><span className="key rule" aria-hidden="true" />Rebuilt from the dots</dt><dd>{said ?? "Nothing measured yet"}</dd></div>
            <div><dt><span className={run ? "key" : "key dash"} aria-hidden="true" />Written in the code</dt><dd>{describeMotion(example.spec)}</dd></div>
          </dl>
        )}
      </figcaption>
    </figure>
  );
}
