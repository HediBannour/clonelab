import type { Point } from "../../labs/game/measure.ts";
import { CloneLabError } from "../errors.ts";
import type { Clip } from "../track.ts";

/** Below this, a difference is the noise of a video. */
const NOISE = 14;
const CELL = 4;
interface Blob { left: number; right: number; top: number; bottom: number; cells: number }
interface Path { frames: number[]; blobs: Blob[]; missed: number }

const median = (values: readonly number[]) => values.toSorted((a, b) => a - b)[values.length >> 1] ?? 0;

/** The place without anything that moves: what each pixel is most of the time. */
function emptyPlace({ frames, width, height }: Clip): Uint8Array {
  const samples = Array.from({ length: Math.min(41, frames.length) }, (_, i) => frames[Math.floor((i * (frames.length - 1)) / Math.max(1, Math.min(41, frames.length) - 1))] ?? new Uint8Array());
  const place = new Uint8Array(width * height);
  const counts = new Uint16Array(256);
  for (let p = 0; p < place.length; p++) {
    counts.fill(0);
    for (const frame of samples) counts[frame[p] ?? 0] = (counts[frame[p] ?? 0] ?? 0) + 1;
    let left = samples.length >> 1;
    let value = 0;
    while ((left -= counts[value] ?? 0) >= 0 && value < 255) value++;
    place[p] = value;
  }
  return place;
}

/** Parts of a picture that differ from the empty place, each as one box. */
function blobsOf(frame: Uint8Array, place: Uint8Array, width: number, height: number): { blobs: Blob[]; share: number } {
  const [cols, rows] = [Math.ceil(width / CELL), Math.ceil(height / CELL)];
  const cells = new Uint8Array(cols * rows);
  let changed = 0;
  for (let y = 0, i = 0; y < height; y++) {
    const row = (y >> 2) * cols;
    for (let x = 0; x < width; x++, i++) if (Math.abs((frame[i] ?? 0) - (place[i] ?? 0)) > NOISE) { const cell = row + (x >> 2); cells[cell] = (cells[cell] ?? 0) + 1; changed++; }
  }
  const blobs: Blob[] = [];
  const queue: number[] = [];
  for (let start = 0; start < cells.length; start++) {
    if ((cells[start] ?? 0) < 4) continue;
    const blob: Blob = { left: cols, right: 0, top: rows, bottom: 0, cells: 0 };
    queue.push(start);
    cells[start] = 0;
    for (let cell = queue.pop(); cell !== undefined; cell = queue.pop()) {
      const [cx, cy] = [cell % cols, Math.floor(cell / cols)];
      blob.cells++;
      blob.left = Math.min(blob.left, cx); blob.right = Math.max(blob.right, cx + 1); blob.top = Math.min(blob.top, cy); blob.bottom = Math.max(blob.bottom, cy + 1);
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const [nx, ny] = [cx + dx, cy + dy];
        const next = ny * cols + nx;
        if (nx < 0 || ny < 0 || nx >= cols || ny >= rows || (cells[next] ?? 0) < 4) continue;
        cells[next] = 0;
        queue.push(next);
      }
    }
    if (blob.cells >= 2) blobs.push(blob);
  }
  return { blobs: blobs.sort((a, b) => b.cells - a.cells).slice(0, 24).map((blob) => sharpen(frame, place, width, height, blob)), share: changed / frame.length };
}

/** The edges of a box between two pixels: a line that is half covered counts for half. */
function sharpen(frame: Uint8Array, place: Uint8Array, width: number, height: number, { left, right, top, bottom, cells }: Blob): Blob {
  const [x0, x1, y0, y1] = [Math.max(0, left * CELL - 2), Math.min(width, right * CELL + 2), Math.max(0, top * CELL - 2), Math.min(height, bottom * CELL + 2)];
  const across = new Float32Array(x1 - x0);
  const down = new Float32Array(y1 - y0);
  for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
    const change = Math.abs((frame[y * width + x] ?? 0) - (place[y * width + x] ?? 0));
    if (change <= NOISE / 2) continue;
    across[x - x0] = (across[x - x0] ?? 0) + change; down[y - y0] = (down[y - y0] ?? 0) + change;
  }
  const edges = (line: Float32Array): [number, number] => {
    const full = median([...line].filter((value) => value > 0));
    let first = line.findIndex((value) => value > full * 0.12);
    let last = line.findLastIndex((value) => value > full * 0.12);
    if (first < 0) return [0, line.length];
    const share = (i: number) => Math.min(1, (line[i] ?? 0) / full);
    if (share(first) > 0.9 && first > 0) first--;
    if (share(last) > 0.9 && last < line.length - 1) last++;
    return [first + 1 - share(first), last + share(last)];
  };
  const [[a, b], [c, d]] = [edges(across), edges(down)];
  return { left: x0 + a, right: x0 + b, top: y0 + c, bottom: y0 + d, cells };
}

/** Follows everything that moves in front of a place that stands still. Longest first. `y` is where the feet are. */
export function followFigures(clip: Clip): Point[][] {
  const { frames, width, height, fps } = clip;
  if (frames.length < 12) throw new CloneLabError("This recording is too short to follow somebody.", "Record about ten seconds, with three jumps or more.");
  const place = emptyPlace(clip);
  const paths: Path[] = [];
  const open = new Set<Path>();
  const shares: number[] = [];
  for (const [f, frame] of frames.entries()) {
    const { blobs, share } = blobsOf(frame, place, width, height);
    shares.push(share);
    const free = new Set(blobs);
    // Each one goes to the nearest thing of about the same size.
    for (const path of [...open].sort((a, b) => b.blobs.length - a.blobs.length)) {
      const last = path.blobs.at(-1);
      if (!last) continue;
      const before = path.blobs.at(-2) ?? last;
      const reach = Math.max(12, (last.bottom - last.top) * 1.4) * (1 + path.missed);
      const [mx, my] = [(last.left + last.right) / 2 + (last.left - before.left), last.bottom + (last.bottom - before.bottom)];
      let best: Blob | null = null;
      let near = reach;
      for (const blob of free) {
        const size = (blob.bottom - blob.top) / Math.max(1, last.bottom - last.top);
        const away = Math.hypot((blob.left + blob.right) / 2 - mx, blob.bottom - my);
        if (size > 0.45 && size < 2.2 && away < near) { near = away; best = blob; }
      }
      if (best) { free.delete(best); path.frames.push(f); path.blobs.push(best); path.missed = 0; } else if (++path.missed > Math.max(3, fps * 0.12)) open.delete(path);
    }
    for (const blob of free) { const path = { frames: [f], blobs: [blob], missed: 0 }; paths.push(path); open.add(path); }
  }
  // A character and a few clouds are a small part of a picture.
  if (median(shares) > 0.08) throw new CloneLabError("The view moves in this recording, or most of the scenery does, so nothing says where the character is.", "Record the jumps in a place where the view stands still, or give the path as numbers: clonelab analyze path.json --as game");
  return paths.filter(({ blobs }) => blobs.length > Math.max(12, fps * 0.8)).sort((a, b) => b.blobs.length - a.blobs.length).slice(0, 12)
    .map(({ frames: at, blobs }) => { const size = median(blobs.map(({ top, bottom }) => bottom - top)); return blobs.map(({ left, right, top, bottom }, i) => ({ t: (at[i] ?? 0) / fps, x: (left + right) / 2, y: bottom, h: size > 0 ? bottom - top : null })); });
}
