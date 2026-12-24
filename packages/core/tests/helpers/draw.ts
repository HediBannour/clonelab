import { PNG } from "pngjs";
import { parseColor } from "../../src/index.ts";
import type { Bitmap } from "../../src/node/image.ts";

export interface Shape { x: number; y: number; width: number; height: number; color: string; radius?: number }

/** Draws rounded rectangles with 4 × 4 supersampling, so corners look like a real screenshot. */
export function draw(width: number, height: number, ground: string, shapes: Shape[]): Bitmap {
  const data = new Uint8Array(width * height * 4);
  const paint = (i: number, hex: string, alpha: number) => {
    const { r, g, b } = parseColor(hex)!;
    [r, g, b].forEach((v, c) => { data[i + c] = Math.round((data[i + c] ?? 0) * (1 - alpha) + v * alpha); });
    data[i + 3] = 255;
  };
  for (let i = 0; i < data.length; i += 4) paint(i, ground, 1);
  for (const { x, y, width: w, height: h, color, radius = 0 } of shapes) {
    for (let py = y; py < y + h; py++) {
      for (let px = x; px < x + w; px++) {
        let hits = 0;
        for (let s = 0; s < 16; s++) {
          const sx = px + (s % 4) / 4 + 0.125 - x;
          const sy = py + Math.floor(s / 4) / 4 + 0.125 - y;
          const dx = Math.max(radius - sx, sx - (w - radius), 0);
          const dy = Math.max(radius - sy, sy - (h - radius), 0);
          if (dx * dx + dy * dy <= radius * radius || (dx === 0 || dy === 0)) hits++;
        }
        if (hits) paint((py * width + px) * 4, color, hits / 16);
      }
    }
  }
  return { width, height, data };
}

export function toPng({ width, height, data }: Bitmap): Buffer {
  const png = new PNG({ width, height });
  png.data = Buffer.from(data);
  return PNG.sync.write(png);
}

/** A page made of a nav, a centred hero and three cards. */
export function pageShapes(k = 1): Shape[] {
  const s = (shape: Shape): Shape => ({ ...shape, x: shape.x * k, y: shape.y * k, width: shape.width * k, height: shape.height * k, radius: (shape.radius ?? 0) * k });
  return [
    { x: 40, y: 24, width: 90, height: 20, color: "#f0f2f5" },
    { x: 700, y: 26, width: 60, height: 14, color: "#8a9099" },
    { x: 800, y: 26, width: 60, height: 14, color: "#8a9099" },
    { x: 900, y: 26, width: 60, height: 14, color: "#8a9099" },
    { x: 250, y: 130, width: 500, height: 44, color: "#f0f2f5" },
    { x: 300, y: 188, width: 400, height: 14, color: "#8a9099" },
    { x: 440, y: 214, width: 120, height: 40, color: "#ff7a45", radius: 20 },
    ...[0, 1, 2].flatMap((i): Shape[] => [
      { x: 40 + i * 316, y: 340, width: 288, height: 180, color: "#1c2229", radius: 18 },
      { x: 64 + i * 316, y: 364, width: 130, height: 16, color: "#f0f2f5" },
    ]),
  ].map(s);
}
