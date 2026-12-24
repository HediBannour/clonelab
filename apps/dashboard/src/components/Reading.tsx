import type { Example } from "@clonelab/core/light";
import { useEffect, useState } from "react";
import { type Run, watch } from "../measure.ts";
import { words } from "./Trace.tsx";

/** What this browser really showed the last time the component moved, whatever the code says. */
export function Reading({ example, frame, loaded }: { example: Example; frame: HTMLIFrameElement | null; loaded: number }) {
  const [run, setRun] = useState<Run | null>(null);
  useEffect(() => {
    const view = frame?.contentWindow;
    if (!view || !loaded) return;
    return watch(view, example.probe, setRun);
  }, [frame, loaded, example]);
  return (
    <p className="reading-line">
      {run ? `Last movement seen in your browser: ${run.points.length} frames in ${Math.round(run.points.at(-1)?.ms ?? 0)} ms, read back as ${words(run.easing, run.durationMs)}.` : "Your browser has not shown a full movement yet."}
    </p>
  );
}
