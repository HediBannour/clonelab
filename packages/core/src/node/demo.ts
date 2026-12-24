import { CLEAN_ROOM_NOTICE } from "../defaults.ts";
import { detectPattern } from "../detect.ts";
import { springAt, springSettleMs } from "../easing.ts";
import type { Analysis, Curve, Spring } from "../schema.ts";
import { emptyMotion, emptyTokens, SCHEMA_VERSION } from "../schema.ts";
import { specFromAnalysis } from "../spec.ts";
import { ledgerOfAnalysis, saveLedger } from "./ledger.ts";
import { createFolder, saveAnalysis } from "./store.ts";
import type { Outcome } from "./studio.ts";
import { type Clip, trackMotion } from "./track.ts";

export interface Shape {
  /** Position, size and opacity at time t, in pixels. */
  at(seconds: number): { x: number; y: number; width: number; height: number; opacity?: number };
}

/** Draws antialiased rectangles on a flat ground: a recording whose true curve is known. */
export function render(shapes: readonly Shape[], options: { width?: number; height?: number; fps?: number; seconds: number; noise?: number }): Clip {
  const { width = 480, height = 270, fps = 60, seconds, noise = 0 } = options;
  let seed = 7;
  const random = () => ((seed = (seed * 16807) % 2147483647) / 2147483647 - 0.5) * 2;
  const frames = Array.from({ length: Math.round(seconds * fps) + 1 }, (_, f) => {
    const frame = new Uint8Array(width * height).fill(12);
    for (const shape of shapes) {
      const { x, y, width: w, height: h, opacity = 1 } = shape.at(f / fps);
      const cover = (pixel: number, low: number, size: number) => Math.max(0, Math.min(pixel + 1, low + size) - Math.max(pixel, low));
      for (let py = Math.max(0, Math.floor(y)); py < Math.min(height, Math.ceil(y + h)); py++) {
        for (let px = Math.max(0, Math.floor(x)); px < Math.min(width, Math.ceil(x + w)); px++) {
          const alpha = cover(px, x, w) * cover(py, y, h) * opacity;
          const i = py * width + px;
          frame[i] = Math.round((frame[i] ?? 0) * (1 - alpha) + 225 * alpha);
        }
      }
    }
    if (noise) for (let i = 0; i < frame.length; i++) frame[i] = Math.max(0, Math.min(255, (frame[i] ?? 0) + Math.round(random() * noise)));
    return frame;
  });
  return { frames, width, height, fps, scale: 1 };
}

/** What the demo recording really does. Nothing below reads it except the drawing and the comparison at the end. */
export const DEMO_TRUTH: { spring: Spring; staggerMs: number; distance: number } = { spring: { stiffness: 210, damping: 17, mass: 1 }, staggerMs: 80, distance: 120 };

export interface Demo extends Outcome {
  curve: Curve;
  truth: { spring: Spring; staggerMs: number; settleMs: number };
  /** Average distance between the curve that was found and the true one, as a share of the way. */
  error: number;
}

/**
 * Draws a short recording in memory and measures it with the code that reads real ones. It needs no network,
 * no browser and no ffmpeg, and it can say how far off it was, because the true curve is known.
 */
export async function runDemo(root: string): Promise<Demo> {
  const { spring, staggerMs, distance } = DEMO_TRUTH;
  const bars = [0, 1, 2].map((i): Shape => ({
    at: (seconds) => {
      const time = seconds - 0.1 - (i * staggerMs) / 1000;
      return { x: 60 + i * 130, y: 60 + distance * (1 - (time <= 0 ? 0 : springAt(spring, time))), width: 100, height: 70 };
    },
  }));
  const reading = trackMotion(render(bars, { seconds: 1.5 }));
  const motion = { ...emptyMotion(), ...reading };
  const curve = motion.curves[0];
  if (!curve) throw new Error("The demo recording could not be read.");

  const tokens = emptyTokens();
  const analysis: Analysis = {
    schemaVersion: SCHEMA_VERSION,
    id: "demo",
    createdAt: new Date().toISOString(),
    notice: CLEAN_ROOM_NOTICE,
    source: { type: "video", label: "demo recording, drawn by CloneLab", width: 480, height: 270 },
    mode: "full",
    warnings: [],
    sections: [],
    states: [],
    tokens,
    motion,
    graph: null,
    accessibility: null,
    pattern: detectPattern("video", { sections: [], tokens, states: [], motion }),
  };
  const spec = specFromAnalysis(analysis);
  const folder = await createFolder(root, analysis.id);
  const files = [...await saveAnalysis(folder, analysis, spec), ...await saveLedger(folder, ledgerOfAnalysis(analysis, spec))];
  const last = curve.points.length - 1;
  const error = curve.points.reduce((sum, point, i) => sum + Math.abs(point - springAt(spring, ((i / last) * curve.durationMs) / 1000)), 0) / (last + 1);
  return { id: analysis.id, folder, files, analysis, spec, picture: null, curve, truth: { spring, staggerMs, settleMs: springSettleMs(spring) }, error };
}

const DOTS = [[0x01, 0x08], [0x02, 0x10], [0x04, 0x20], [0x40, 0x80]] as const;

/** A curve for a terminal, in braille dots: two across and four down in each character. */
export function curveText({ points }: Pick<Curve, "points">, columns = 56, rows = 8): string {
  const [width, height] = [columns * 2, rows * 4];
  const cells = Array.from({ length: rows }, () => new Uint8Array(columns));
  const highest = Math.max(1.05, ...points);
  const lowest = Math.min(0, ...points);
  const y = (value: number) => Math.round((1 - (value - lowest) / (highest - lowest)) * (height - 1));
  const dot = (px: number, py: number) => {
    const row = cells[py >> 2];
    if (row) row[px >> 1] = (row[px >> 1] ?? 0) | (DOTS[py & 3]?.[px & 1] ?? 0);
  };
  // The guide: where the movement is meant to end.
  for (let px = 0; px < width; px += 6) dot(px, y(1));
  let before: number | null = null;
  for (let px = 0; px < width; px++) {
    const at = (px / (width - 1)) * (points.length - 1);
    const i = Math.min(points.length - 2, Math.floor(at));
    const [a = 0, b = 0] = [points[i], points[i + 1]];
    const py = y(a + (b - a) * (at - i));
    for (let step = Math.min(py, before ?? py); step <= Math.max(py, before ?? py); step++) dot(px, step);
    before = py;
  }
  return cells.map((row) => String.fromCodePoint(...Array.from(row, (bits) => 0x2800 + bits)).replace(/⠀+$/, "")).join("\n");
}
