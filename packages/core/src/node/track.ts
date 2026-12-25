import { fitMotion, type Sample } from "../easing.ts";
import { readCurve, readSymmetry } from "../physics.ts";
import type { Curve, MotionAnalysis, Phase, Track } from "../schema.ts";

export interface Clip {
  /** One grey byte per pixel, row by row. */
  frames: Uint8Array[];
  width: number;
  height: number;
  fps: number;
  /** Source pixels per analysed pixel. */
  scale: number;
}

export type MotionTracks = Pick<MotionAnalysis, "tracks" | "phases" | "curves" | "symmetry" | "staggerMs" | "totalMs">;

const CELL = 8;
/** Smaller changes than this are video compression noise. */
const NOISE = 12;
/** Movement separated by a longer pause than this counts as two movements. */
const PAUSE_MS = 100;

const median = (values: number[]) => [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)] ?? 0;
const at = (list: ArrayLike<number>, i: number) => list[i] ?? 0;

/**
 * A slow fade changes each pixel by less than the noise, but changes a whole block the same way.
 * Averaging a block cancels the noise and keeps the fade. The threshold adapts to the recording.
 */
function driftThreshold(drift: Float32Array[]): number {
  const sample: number[] = [];
  for (const cells of drift) for (let c = 0; c < cells.length; c += 7) sample.push(Math.abs(at(cells, c)));
  return Math.max(0.6, (median(sample) / 0.6745) * 6);
}

interface Box { left: number; right: number; top: number; bottom: number }
interface Region extends Box { energy: Float32Array }

/** Groups the parts of the picture that ever move into separate regions. */
function findRegions({ frames, width, height }: Clip): Region[] {
  const cols = Math.ceil(width / CELL);
  const rows = Math.ceil(height / CELL);
  const energy = frames.map(() => new Float32Array(cols * rows));
  const drift = frames.map(() => new Float32Array(cols * rows));
  const total = new Float32Array(cols * rows);
  const pixels = CELL * CELL;

  for (let f = 1; f < frames.length; f++) {
    const before = frames[f - 1];
    const now = frames[f];
    const cells = energy[f];
    const means = drift[f];
    if (!before || !now || !cells || !means) continue;
    for (let y = 0, i = 0; y < height; y++) {
      const rowStart = Math.floor(y / CELL) * cols;
      for (let x = 0; x < width; x++, i++) {
        const change = at(now, i) - at(before, i);
        if (change === 0) continue;
        const cell = rowStart + (x >> 3);
        means[cell] = at(means, cell) + change / pixels;
        if (Math.abs(change) > NOISE) cells[cell] = at(cells, cell) + Math.abs(change);
      }
    }
  }
  const threshold = driftThreshold(drift);
  energy.forEach((cells, f) => {
    const means = drift[f];
    for (let c = 0; c < cells.length; c++) {
      const mean = Math.abs(at(means ?? [], c));
      if (at(cells, c) === 0 && mean > threshold) cells[c] = mean * pixels;
      total[c] = at(total, c) + at(cells, c);
    }
  });

  const label = new Int32Array(cols * rows).fill(-1);
  const regions: Region[] = [];
  for (let start = 0; start < total.length; start++) {
    if (at(total, start) <= NOISE * 4 || at(label, start) !== -1) continue;
    const id = regions.length;
    const members: number[] = [];
    const queue = [start];
    label[start] = id;
    const box = { left: cols, right: 0, top: rows, bottom: 0 };
    while (queue.length) {
      const cell = queue.pop() ?? 0;
      members.push(cell);
      const cx = cell % cols;
      const cy = Math.floor(cell / cols);
      box.left = Math.min(box.left, cx);
      box.right = Math.max(box.right, cx + 1);
      box.top = Math.min(box.top, cy);
      box.bottom = Math.max(box.bottom, cy + 1);
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const nx = cx + dx;
          const ny = cy + dy;
          const next = ny * cols + nx;
          if (nx < 0 || ny < 0 || nx >= cols || ny >= rows || at(label, next) !== -1 || at(total, next) <= NOISE * 4) continue;
          label[next] = id;
          queue.push(next);
        }
      }
    }
    const series = new Float32Array(frames.length);
    energy.forEach((cells, f) => { series[f] = members.reduce((sum, cell) => sum + at(cells, cell), 0); });
    regions.push({
      left: box.left * CELL,
      right: Math.min(width, box.right * CELL),
      top: box.top * CELL,
      bottom: Math.min(height, box.bottom * CELL),
      energy: series,
    });
  }

  const biggest = Math.max(0, ...regions.map((region) => region.energy.reduce((a, b) => a + b, 0)));
  return regions.filter((region) => region.energy.reduce((a, b) => a + b, 0) > biggest * 0.02);
}

/** Runs of frames with movement, as [last still frame, last moving frame]. */
function segments(energy: Float32Array, fps: number): [number, number][] {
  const floor = Math.max(...energy) * 0.002;
  const gap = Math.max(2, Math.round((PAUSE_MS / 1000) * fps));
  const runs: [number, number][] = [];
  for (let f = 1; f < energy.length; f++) {
    if (at(energy, f) <= floor) continue;
    const last = runs.at(-1);
    if (last && f - last[1] <= gap) last[1] = f;
    else runs.push([f - 1, f]);
  }
  return runs.filter(([from, to]) => to - from >= 2);
}

/** Outline of everything that changed between two frames, or null when nothing did. */
function changedBox(a: Uint8Array, b: Uint8Array, width: number, region: Box): Box | null {
  const w = region.right - region.left;
  const h = region.bottom - region.top;
  const across = new Uint16Array(w);
  const down = new Uint16Array(h);
  for (let y = 0; y < h; y++) {
    let i = (region.top + y) * width + region.left;
    for (let x = 0; x < w; x++, i++) {
      if (Math.abs(at(a, i) - at(b, i)) > NOISE) {
        across[x] = at(across, x) + 1;
        down[y] = at(down, y) + 1;
      }
    }
  }
  // Two changed pixels in a line: enough to be an edge, too many to be noise.
  const left = across.findIndex((n) => n >= 2);
  const right = across.findLastIndex((n) => n >= 2) + 1;
  const top = down.findIndex((n) => n >= 2);
  const bottom = down.findLastIndex((n) => n >= 2) + 1;
  return left < 0 || top < 0 ? null : { left: left + region.left, right: right + region.left, top: top + region.top, bottom: bottom + region.top };
}

/**
 * Follows one axis of a moving object. Between two frames the changed area runs from the object's
 * trailing edge before the move to its leading edge after it, so both positions can be read exactly.
 */
function followAxis(low: number[], high: number[]): { path: number[]; steady: number } {
  const first = low[0] ?? 0;
  const forward = (low.at(-1) ?? 0) + (high.at(-1) ?? 0) >= first + (high[0] ?? 0);
  const early = Math.max(2, Math.ceil(low.length * 0.6));
  const sizes: number[] = [];
  for (let i = 0; i < early - 1 && i + 1 < low.length; i++) sizes.push(forward ? at(high, i) - at(low, i + 1) : at(high, i + 1) - at(low, i));
  const size = sizes.length ? median(sizes) : (high[0] ?? 0) - first;
  let position = forward ? first : (high[0] ?? 0) - size;
  const path = [position];
  for (let i = 0; i < low.length; i++) {
    position = at(low, i) < position - 0.5 ? at(low, i) : at(high, i) - size;
    path.push(position);
  }
  const spread = median(sizes.map((value) => Math.abs(value - size)));
  return { path, steady: size > 0 ? spread / size : 1 };
}

/**
 * One edge on its way up the list, when the other one cannot be seen: a sheet that comes out of the border, a
 * panel that unfolds, a part that starts half outside the picture. A flat part only changes between the old and
 * the new place of its edge, so each changed area starts where the one before ended. A part with a texture changes
 * all the way to the border, so the far side does not move at all.
 */
function edgeUp(low: number[], high: number[], reach: number): number[] | null {
  const travel = at(low, 0) - Math.min(...low);
  let run = 0;
  let linked = 0;
  while (run + 1 < low.length && at(low, run) - at(low, run + 1) >= 0) {
    const chained = Math.abs(at(high, run + 1) - at(low, run)) <= 1.5;
    if (!chained && Math.abs(at(high, run + 1) - at(high, 0)) > 1) break;
    if (chained) linked++;
    run++;
  }
  const step = at(low, 0) - at(low, 1);
  const thin = at(high, 0) - at(low, 0) <= step * 2 + 2;
  const seen = at(low, 0) - at(low, run);
  const alone = run >= 2 && seen >= Math.max(reach, travel * 0.2);
  // The far side shows up against the movement, then goes along with it: the part was only cut at the start.
  const joined = thin && at(high, run + 1) > at(high, run) + 2 && at(high, high.length - 1) < at(high, run + 1) - reach;
  if (travel < reach || !(alone || joined)) return null;

  const flat = joined || linked > run / 2;
  // Half of a textured part may have been there from the start: then the border is not where it comes from.
  let edge = flat || thin ? at(high, 0) : at(low, 0) + step;
  // Once the whole part is in the picture, its size says where the edge is when it goes back.
  const sizes = low.slice(run + 1, -1).map((value, i) => at(high, run + i + 2) - value).filter((size) => size > reach * 2);
  const whole = at(high, high.length - 1) < Math.max(...high) - reach;
  const size = whole && sizes.length > 2 ? median(sizes) : null;
  const path = [edge];
  for (let i = 0; i < low.length; i++) {
    const [from, to] = [at(low, i), at(high, i)];
    if (size === null && flat) {
      // The area lies between the old and the new place: the edge goes to the end where it is not.
      if (to - from <= 3) edge = Math.abs((from + to) / 2 - edge) < 8 ? (from + to) / 2 : edge;
      else edge = (from + to) / 2 < edge ? from : Math.abs(from - edge) <= 3 ? to : edge;
    } else if (from < edge - 0.5) edge = from;
    else if (from - edge <= 3) edge = Math.max(edge, Math.min(edge + travel, size === null ? at(low, i + 1) : to - size));
    path.push(edge);
  }
  return path;
}

/** The same reading for an edge that goes the other way, and for a part that leaves instead of coming. */
function followEdge(low: number[], high: number[], reach: number): number[] | null {
  const turned = (values: number[]) => values.map((value) => -value);
  const back = (values: number[]) => [...values].reverse();
  return edgeUp(low, high, reach)
    ?? edgeUp(turned(high), turned(low), reach)?.map((value) => -value)
    ?? edgeUp(back(low), back(high), reach)?.reverse()
    ?? edgeUp(back(turned(high)), back(turned(low)), reach)?.map((value) => -value).reverse()
    ?? null;
}

const contrastIn = (frame: Uint8Array, width: number, box: Box) => {
  let sum = 0;
  let squares = 0;
  let count = 0;
  for (let y = box.top; y < box.bottom; y++) {
    for (let x = box.left; x < box.right; x++) {
      const v = at(frame, y * width + x);
      sum += v;
      squares += v * v;
      count++;
    }
  }
  const mean = sum / Math.max(1, count);
  return Math.sqrt(Math.max(0, squares / Math.max(1, count) - mean * mean));
};

const distance = (a: Uint8Array, b: Uint8Array, width: number, box: Box) => {
  let sum = 0;
  for (let y = box.top; y < box.bottom; y++) {
    for (let x = box.left; x < box.right; x++) {
      const i = y * width + x;
      sum += Math.abs(at(a, i) - at(b, i));
    }
  }
  return sum;
};

const signedSum = (a: Uint8Array, b: Uint8Array, width: number, box: Box) => {
  let sum = 0;
  for (let y = box.top; y < box.bottom; y++) {
    for (let x = box.left; x < box.right; x++) {
      const i = y * width + x;
      sum += at(b, i) - at(a, i);
    }
  }
  return sum;
};

/** Width of the part that is already there at the start: what does not change between the two frames. */
function unchangedSpan(start: Uint8Array, end: Uint8Array, width: number, box: Box, horizontal: boolean): number {
  const line = horizontal ? Math.round((box.top + box.bottom) / 2) : Math.round((box.left + box.right) / 2);
  const [low, high] = horizontal ? [box.left, box.right] : [box.top, box.bottom];
  let same = 0;
  for (let k = low; k < high; k++) {
    const i = horizontal ? line * width + k : k * width + line;
    if (Math.abs(at(start, i) - at(end, i)) <= NOISE) same++;
  }
  return same;
}

/**
 * Once an object has stopped, the encoder often redraws part of it. That shows as a changed area that is
 * suddenly much smaller than the object: from there on it is no longer movement.
 */
function movingFrames(boxes: Box[]): number {
  const area = ({ left, right, top, bottom }: Box) => (right - left) * (bottom - top);
  for (let i = Math.ceil(boxes.length / 2); i < boxes.length; i++) {
    const [before, now] = [boxes[i - 1], boxes[i]];
    if (before && now && area(now) < area(before) * 0.5) return i;
  }
  return boxes.length;
}

interface Followed { track: Track; samples: Sample[] }

function trackSegment(clip: Clip, region: Region, [firstStill, lastMoving]: [number, number], id: string): Followed | null {
  const { frames, width, fps, scale } = clip;
  let from = firstStill;
  let to = lastMoving;
  const start = frames[from];
  const end = frames[to];
  if (!start || !end) return null;

  const boxes: Box[] = [];
  let seenAt = from + 1;
  for (let f = from + 1; f <= to; f++) {
    const a = frames[f - 1];
    const b = frames[f];
    const box = a && b ? changedBox(a, b, width, region) : null;
    // A frame without visible change keeps the object where it was.
    const last = boxes.at(-1);
    if (box && !boxes.length) seenAt = f;
    if (box) boxes.push(box);
    else if (last) boxes.push({ ...last });
  }
  const reach = Math.max(4, 0.01 * width);
  const edgeX = followEdge(boxes.map((b) => b.left), boxes.map((b) => b.right), reach);
  const edgeY = followEdge(boxes.map((b) => b.top), boxes.map((b) => b.bottom), reach);
  // The changed area of a single edge gets thinner as it slows down. That is the movement, not its end.
  const edge = edgeX ?? edgeY;
  if (!edge) boxes.length = movingFrames(boxes);
  if (boxes.length) to = seenAt - 1 + boxes.length;
  // A slow fade moves no edge at all: the whole region then stands for the object.
  const first = boxes[0] ?? region;
  const last = boxes.at(-1) ?? region;

  const x = edgeX ? { path: edgeX, steady: 0 } : followAxis(boxes.map((b) => b.left), boxes.map((b) => b.right));
  const y = edgeY ? { path: edgeY, steady: 0 } : followAxis(boxes.map((b) => b.top), boxes.map((b) => b.bottom));
  const dx = (x.path.at(-1) ?? 0) - (x.path[0] ?? 0);
  const dy = (y.path.at(-1) ?? 0) - (y.path[0] ?? 0);
  const shift = { l: last.left - first.left, r: last.right - first.right, t: last.top - first.top, b: last.bottom - first.bottom };
  const slidesX = Boolean(edgeX) || (!edgeY && Math.sign(shift.l) === Math.sign(shift.r) && Math.min(Math.abs(shift.l), Math.abs(shift.r)) >= reach);
  const slidesY = Boolean(edgeY) || (!edgeX && Math.sign(shift.t) === Math.sign(shift.b) && Math.min(Math.abs(shift.t), Math.abs(shift.b)) >= reach);
  // The changed area of a round part gets shorter as it slows down, from both sides at once. That is its shape, not a move.
  const together = (one: number, other: number) => Math.sign(one) === Math.sign(other) && Math.min(Math.abs(one), Math.abs(other)) >= reach / 2;
  const growsX = Math.sign(shift.l) === -Math.sign(shift.r) && Math.min(Math.abs(shift.l), Math.abs(shift.r)) >= 2;
  const growsY = Math.sign(shift.t) === -Math.sign(shift.b) && Math.min(Math.abs(shift.t), Math.abs(shift.b)) >= 2;

  let kind: Track["kind"] = "fade";
  let progress: number[];
  const origin = { x: 0, y: 0, scale: 1, opacity: 1 };

  // An object that fades has less contrast at one end than at the other.
  const ink = [contrastIn(start, width, region), contrastIn(end, width, region)] as const;
  const faint = Math.min(...ink) / Math.max(...ink, 0.001);
  // A part that comes out of the border was not faint before, it was outside.
  const fades = !edge && faint < 0.35;

  /**
   * Progress of a fade, read from the light the object adds. Unlike a comparison with the last frame,
   * that amount does not depend on where the object is, so it also works for one that slides as it fades.
   */
  const readFade = () => {
    // Both ends of a fade are too slow to detect: look a little further, then trim what is still.
    const room = Math.round((PAUSE_MS / 1000) * fps);
    const a = Math.max(0, from - room);
    const b = Math.min(frames.length - 1, to + room);
    const still = frames[a] ?? new Uint8Array();
    const last = frames[b] ?? still;
    const light = signedSum(still, last, width, region);
    const spread = distance(still, last, width, region) || 1;
    const usable = Math.abs(light) > spread * 0.3;
    const curve = Array.from({ length: b - a + 1 }, (_, i) => {
      const frame = frames[a + i] ?? last;
      return usable ? signedSum(still, frame, width, region) / light : 1 - distance(frame, last, width, region) / spread;
    });
    const begin = Math.max(0, curve.findIndex((p) => p > 0.004) - 1);
    const finish = curve.findIndex((p) => p > 0.996);
    from = a + begin;
    to = Math.max(from + 1, finish < 0 ? b : a + finish);
    return curve.slice(begin, to - a + 1);
  };

  if (slidesX || slidesY) {
    const main = Math.abs(dx) >= Math.abs(dy) ? x : y;
    const travel = Math.abs(dx) >= Math.abs(dy) ? dx : dy;
    const settled = main.path.at(-1) ?? 0;
    const size = median(boxes.map((b) => (Math.abs(dx) >= Math.abs(dy) ? b.right - b.left : b.bottom - b.top)));
    let missed = 0;
    if (fades && Math.abs(travel) < size) {
      // While it is still faint the edges cannot be read, but the fade itself can.
      kind = "translate";
      progress = readFade();
      missed = progress[seenAt - from] ?? 0;
    } else {
      kind = main.steady < 0.12 ? "translate" : "complex";
      progress = main.path.map((p) => 1 - (settled - p) / (travel || 1));
    }
    const full = 1 / Math.max(0.5, 1 - missed);
    if (Math.abs(dx) >= reach / 2 && (slidesX || together(shift.l, shift.r))) origin.x = -dx * scale * full;
    if (Math.abs(dy) >= reach / 2 && (slidesY || together(shift.t, shift.b))) origin.y = -dy * scale * full;
  } else if (growsX || growsY) {
    const sizes = boxes.map((b) => (growsX ? b.right - b.left : b.bottom - b.top));
    const path = sizes.map((size, i) => (i === 0 || size >= at(sizes, i - 1) ? size : (sizes[i + 1] ?? size)));
    const full = path.at(-1) ?? 1;
    const same = unchangedSpan(start, end, width, last, growsX);
    const guess = Math.max(0, at(path, 0) - (at(path, 1) - at(path, 0)));
    const before = same > full * 0.1 && same <= at(path, 0) ? same : guess;
    kind = "scale";
    progress = [before, ...path].map((size) => (size - before) / (full - before || 1));
    origin.scale = Math.round((before / (full || 1)) * 100) / 100;
  } else {
    // Without an edge that moves nor a real change of light, this is the encoder at work, not a fade.
    const settled = frames[Math.min(frames.length - 1, to + 2)] ?? end;
    const change = distance(frames[Math.max(0, from - 2)] ?? start, settled, width, region) / ((region.right - region.left) * (region.bottom - region.top));
    if (change < 2.5) return null;
    progress = readFade();
  }

  if (fades) origin.opacity = Math.round(faint * 10) / 10;
  else if (kind === "fade") origin.opacity = 0;

  const { easing, durationMs, lateMs } = fitMotion(progress.map((p, i) => ({ ms: (i * 1000) / fps, p })));
  const startMs = (from / fps) * 1000 + lateMs;
  const steps = [0, ...progress.slice(1).map((p, i) => Math.abs(p - (progress[i] ?? 0)))];

  const samples = progress.map((p, i): Sample => ({ t: Math.max(0, ((i * 1000) / fps - lateMs) / Math.max(1, durationMs)), p }));

  const track: Track = {
    id,
    kind,
    startMs: Math.round(startMs),
    endMs: Math.round(startMs + durationMs),
    rect: { x: region.left * scale, y: region.top * scale, width: (region.right - region.left) * scale, height: (region.bottom - region.top) * scale },
    from: { ...origin, x: Math.round(origin.x * 10) / 10, y: Math.round(origin.y * 10) / 10 },
    easing: kind === "complex" ? { ...easing, confidence: "low" } : easing,
    peakVelocity: Math.round(Math.max(...steps) * (steps.length - 1) * 100) / 100,
  };
  return { track, samples };
}

/** A movement leaves when it brings its part of the picture back to how it was before the movement ahead of it. */
function isReturn({ frames, width }: Clip, region: Region, before: [number, number] | undefined, now: [number, number]): boolean {
  const [start, middle, end] = [frames[before?.[0] ?? 0], frames[before?.[1] ?? 0], frames[now[1]]];
  if (!before || !start || !middle || !end) return false;
  return distance(start, end, width, region) < distance(start, middle, width, region) * 0.15;
}

/** What the picture does as a whole: the parts of every movement, and the pauses between. */
function findPhases(curves: Curve[], runs: [number, number][], fps: number, totalMs: number): Phase[] {
  const phases: Phase[] = [];
  const add = (name: Phase["name"], startMs: number, endMs: number) => {
    const last = phases.at(-1);
    if (last?.name === name && startMs <= last.endMs) last.endMs = Math.max(last.endMs, endMs);
    else if (endMs > startMs) phases.push({ name, startMs, endMs });
  };
  const toMs = (frame: number) => Math.round((frame / fps) * 1000);
  let cursor = 0;
  for (const [from, to] of runs) {
    const [start, end] = [toMs(from), toMs(to)];
    if (start > cursor) add("hold", cursor, start);
    const inside = curves.filter((curve) => curve.startMs < end && curve.startMs + curve.durationMs > start);
    cursor = start;
    const until = (name: Phase["name"], which: Curve[], pick: (...values: number[]) => number) => {
      const ends = which.flatMap((curve) => curve.phases.filter((phase) => phase.name === name).map((phase) => phase.endMs));
      if (!ends.length) return;
      const next = Math.min(end, Math.max(cursor, pick(...ends)));
      add(name, cursor, next);
      cursor = next;
    };
    const coming = inside.filter((curve) => curve.role === "enter");
    if (inside.length && !coming.length) add("exit", start, end);
    else {
      until("anticipation", coming, Math.min);
      // Parts that start one after the other have only arrived once the last one has.
      until("enter", coming, Math.max);
      until("overshoot", coming, Math.max);
      if (cursor === start) add("enter", start, end);
      else if (end > cursor) {
        if (coming.some((curve) => curve.phases.some((phase) => phase.name === "settle"))) add("settle", cursor, end);
        else if (phases.length) (phases.at(-1) as Phase).endMs = end;
      }
    }
    cursor = end;
  }
  if (cursor < totalMs) add("hold", cursor, totalMs);
  return phases.slice(0, 40);
}

export function trackMotion(clip: Clip): MotionTracks {
  const { frames, fps } = clip;
  const totalMs = Math.round((Math.max(0, frames.length - 1) / fps) * 1000);
  const regions = frames.length > 2 ? findRegions(clip) : [];
  if (!regions.length) return { tracks: [], phases: totalMs ? [{ name: "hold", startMs: 0, endMs: totalMs }] : [], curves: [], symmetry: null, staggerMs: null, totalMs };

  const found = regions
    .flatMap((region) => {
      let back = true;
      return segments(region.energy, fps).map((segment, i, all) => {
        // Only what has come can leave, so the two alternate.
        back = !back && isReturn(clip, region, all[i - 1], segment);
        return { region, segment, role: back ? "exit" as const : "enter" as const };
      });
    })
    .sort((a, b) => a.segment[0] - b.segment[0])
    .slice(0, 24)
    .flatMap(({ region, segment, role }, i) => {
      const followed = trackSegment(clip, region, segment, `t${i + 1}`);
      if (!followed) return [];
      const { track, samples } = followed;
      const curve = readCurve({ of: track.id, source: "frames", role, samples, durationMs: track.endMs - track.startMs, startMs: track.startMs, doubtful: track.kind === "complex" });
      return [{ track, curve, region }];
    });

  const overall = new Float32Array(frames.length);
  for (const region of regions) region.energy.forEach((value, f) => { overall[f] = at(overall, f) + value; });
  const tracks = found.map(({ track }) => track);
  const curves = found.map(({ curve }) => curve);
  // The exit that answers the first entrance, of the same part when there is one.
  const first = found.find(({ curve }) => curve.role === "enter");
  const exits = found.filter(({ curve }) => curve.role === "exit");
  const exit = exits.find(({ region }) => region === first?.region) ?? exits[0];
  return {
    tracks,
    phases: findPhases(curves, segments(overall, fps), fps, totalMs),
    curves: curves.slice(0, 12),
    symmetry: first && exit ? readSymmetry(first.curve, exit.curve) : null,
    staggerMs: findStagger(tracks, 1000 / fps),
    totalMs,
  };
}

/** A stagger is the same movement started again and again at an even pace. */
export function findStagger(tracks: Track[], frameMs: number): number | null {
  const first = tracks[0];
  if (!first) return null;
  const group = tracks.filter((track) => track.kind === first.kind && track.startMs < first.endMs + 4 * frameMs);
  if (group.length < 2) return null;
  const gaps = group.slice(1).map((track, i) => track.startMs - (group[i]?.startMs ?? 0));
  const step = median(gaps);
  if (step < frameMs * 0.9) return null;
  const even = gaps.every((gap) => Math.abs(gap - step) <= Math.max(1.6 * frameMs, step * 0.35));
  return even ? Math.round(gaps.reduce((a, b) => a + b, 0) / gaps.length) : null;
}
