import type { Example } from "@clonelab/core/light";
import { type EasingEstimate, fitMotion } from "@clonelab/core/light";

export interface Point { /** Milliseconds since the movement began. */ ms: number; /** 0 at the start, 1 at the destination. */ p: number }
export interface Run { points: Point[]; durationMs: number; easing: EasingEstimate; /** The movement began this long after the first point: between two frames. */ lateMs: number; /** When it was read: tells two readings apart. */ at: number }

/** The position of the moving part, as a plain number, read from what the browser is really showing. */
function read(element: Element, property: Example["probe"]["property"]): number | null {
  const view = element.ownerDocument.defaultView;
  if (!view) return null;
  if (property === "height") return element.getBoundingClientRect().height;
  if (property === "translate-y") return element.getBoundingClientRect().top;
  const style = view.getComputedStyle(element);
  if (property === "opacity") return Number(style.opacity);
  if (property === "clip") {
    // inset(top right bottom left ...): the left edge follows the pill. A browser may shorten the list.
    const sides = /inset\(([^)]*?)(?: round|\))/.exec(style.clipPath)?.[1]?.split(/\s+/).map(Number.parseFloat);
    return sides?.length ? (sides[3] ?? sides[1] ?? sides[0] ?? null) : null;
  }
  const matrix = new view.DOMMatrix(style.transform);
  if (property === "translate-x") return matrix.m41;
  if (property === "scale") return matrix.m11;
  return (Math.asin(Math.max(-1, Math.min(1, -matrix.m13))) * 180) / Math.PI;
}

const STILL_FRAMES = 7;
/** Too small to be read: a share, a factor, degrees or pixels. */
const least = (property: Example["probe"]["property"]) => (property === "opacity" ? 0.2 : property === "scale" ? 0.05 : property === "rotate-y" ? 1.5 : 6);

/** Records each movement of the probed element, frame by frame, and fits a curve when it stops. */
export function watch(view: Window, { selector, property }: Example["probe"], onRun: (run: Run) => void): () => void {
  let frame = 0;
  let last: { time: number; value: number } | null = null;
  let taken: { time: number; value: number }[] = [];
  let still = 0;
  const epsilon = property === "opacity" ? 0.002 : property === "scale" ? 0.0004 : 0.02;

  const normalise = (end: number): Point[] => {
    const first = taken[0];
    if (!first || Math.abs(end - first.value) < epsilon) return [];
    return taken.map(({ time, value }) => ({ ms: time - first.time, p: (value - first.value) / (end - first.value) }));
  };

  const finish = () => {
    // The destination is read once everything is still: a slow tail goes on for a few frames after the last visible step.
    const first = taken[0];
    const rest = taken.at(-1);
    // Dragged by hand along its timeline, it shows the hand and not the component.
    if (view.document.getAnimations?.().some((animation) => animation.playState === "paused")) taken = [];
    taken = taken.slice(0, taken.length - STILL_FRAMES + 1);
    if (first && rest && taken.length >= 6 && Math.abs(rest.value - first.value) >= least(property)) {
      const points = normalise(rest.value);
      const { easing, durationMs, lateMs } = fitMotion(points);
      // A movement that was redirected on its way has no single curve. The previous reading stays.
      if (easing.error < 0.05) onRun({ points, durationMs, easing, lateMs, at: rest.time });
    }
    taken = [];
  };

  const step = (time: number) => {
    frame = view.requestAnimationFrame(step);
    const element = view.document.querySelector(selector);
    const value = element && read(element, property);
    if (value === null || value === undefined || Number.isNaN(value)) return;
    const moving = last !== null && Math.abs(value - last.value) > epsilon;
    if (moving && !taken.length && last) taken.push(last);
    if (taken.length) {
      taken.push({ time, value });
      still = moving ? 0 : still + 1;
      if (still >= STILL_FRAMES) { finish(); still = 0; }
    }
    last = { time, value };
  };
  frame = view.requestAnimationFrame(step);
  return () => view.cancelAnimationFrame(frame);
}
