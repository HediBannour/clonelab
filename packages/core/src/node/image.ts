import { readFile, stat } from "node:fs/promises";
import { basename, resolve } from "node:path";
import { inflateSync } from "node:zlib";
import jpeg from "jpeg-js";
import { PNG } from "pngjs";
import { assignRoles, contrastPairs, labDistance, mergeColors, rgbToOklab, type Rgb, type WeightedColor } from "../color.ts";
import type { Section, SectionKind, Tokens } from "../schema.ts";
import { emptyTokens } from "../schema.ts";
import { CloneLabError } from "./errors.ts";
import { decodeWithFfmpeg } from "./ffmpeg.ts";

export interface Bitmap { width: number; height: number; /** RGBA, 8 bits per channel. */ data: Uint8Array }

const MAX_FILE = 40_000_000;
const MAX_PIXELS = 60_000_000;

export type ImageFormat = "png" | "jpeg" | "webp" | "gif" | "avif" | "bmp";

/** Trusts the first bytes, not the file name. */
export function sniffImage(bytes: Uint8Array): ImageFormat | null {
  const text = (from: number, to: number) => String.fromCharCode(...bytes.subarray(from, to));
  if (bytes[0] === 0x89 && text(1, 4) === "PNG") return "png";
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "jpeg";
  if (text(0, 4) === "RIFF" && text(8, 12) === "WEBP") return "webp";
  if (text(0, 4) === "GIF8") return "gif";
  if (text(4, 8) === "ftyp" && /avif|avis|mif1/.test(text(8, 12))) return "avif";
  if (text(0, 2) === "BM") return "bmp";
  return null;
}

/** Size read from the header, so an image that would fill the memory is refused before it is decoded. */
function headerSize(bytes: Uint8Array, format: ImageFormat): { width: number; height: number } | null {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (format === "png" && bytes.length > 24) return { width: view.getUint32(16), height: view.getUint32(20) };
  if (format === "jpeg") {
    for (let i = 2; i + 9 < bytes.length;) {
      if (bytes[i] !== 0xff) { i++; continue; }
      const marker = bytes[i + 1] ?? 0;
      if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) return { height: view.getUint16(i + 5), width: view.getUint16(i + 7) };
      i += 2 + view.getUint16(i + 2);
    }
  }
  return null;
}

const PNG_CHANNELS: Record<number, number> = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 };

/**
 * pngjs believes the last header it meets, and unpacks an interlaced picture without any limit. So a file must
 * have one header, at the start, and an interlaced one is unpacked here first, up to the size it announced.
 */
function refuseLyingPng(bytes: Buffer): void {
  const packed: Buffer[] = [];
  let header: Buffer | null = null;
  for (let at = 8; at + 12 <= bytes.length;) {
    const body = bytes.subarray(at + 8, at + 8 + bytes.readUInt32BE(at));
    const name = bytes.toString("latin1", at + 4, at + 8);
    if ((name === "IHDR") !== (header === null) || (name === "IHDR" && body.length !== 13)) throw new Error("misplaced header");
    if (name === "IHDR") header = body;
    if (name === "IDAT") packed.push(body);
    at += 12 + body.length;
  }
  if (!header) throw new Error("no header");
  if (header[12] === 0) return;
  const [width, height, depth, channels] = [header.readUInt32BE(0), header.readUInt32BE(4), header[8] ?? 0, PNG_CHANNELS[header[9] ?? 0] ?? 0];
  // The seven passes together hold every pixel once, plus one byte and some padding for each of their rows.
  inflateSync(Buffer.concat(packed), { maxOutputLength: Math.ceil((width * height * depth * channels) / 8) + 4 * height + 64 });
}

export async function decodeImage(bytes: Uint8Array, path?: string): Promise<Bitmap> {
  const format = sniffImage(bytes);
  if (!format) throw new CloneLabError("This file is not an image CloneLab can read.", "Use a PNG, JPEG, WebP, GIF, AVIF or BMP file.");
  const size = headerSize(bytes, format);
  if (size && size.width * size.height > MAX_PIXELS) throw new CloneLabError(`This image is too large: ${size.width} × ${size.height} pixels.`, "Crop it to the part that matters.");
  try {
    if (format === "png") {
      const file = Buffer.from(bytes);
      refuseLyingPng(file);
      const { width, height, data } = PNG.sync.read(file);
      return { width, height, data };
    }
    if (format === "jpeg") {
      const { width, height, data } = jpeg.decode(bytes, { useTArray: true, maxMemoryUsageInMB: 1024, formatAsRGBA: true });
      return { width, height, data };
    }
  } catch {
    throw new CloneLabError("This image is damaged and could not be read.", "Save it again as PNG or JPEG.");
  }
  if (!path) throw new CloneLabError(`${format.toUpperCase()} images need ffmpeg.`, "Save the picture as PNG or JPEG.");
  return decodeWithFfmpeg(path, format);
}

export async function loadImage(input: string): Promise<{ bitmap: Bitmap; name: string; path: string }> {
  const path = resolve(input);
  const info = await stat(path).catch(() => null);
  if (!info?.isFile()) throw new CloneLabError(`There is no file at ${input}.`, "Give the full path. Something pasted in a chat has no path: save it first.");
  if (info.size > MAX_FILE) throw new CloneLabError("This image is larger than 40 MB.", "Crop it to the part that matters.");
  return { bitmap: await decodeImage(await readFile(path), path), name: basename(path), path };
}

/** Halves the picture until it is at most `limit` wide. Retina screenshots come back to CSS size. */
function reduce(bitmap: Bitmap, limit = 1600): { bitmap: Bitmap; factor: number } {
  let current = bitmap;
  let factor = 1;
  while (current.width > limit) {
    const width = current.width >> 1;
    const height = current.height >> 1;
    const data = new Uint8Array(width * height * 4);
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const a = (y * 2 * current.width + x * 2) * 4;
        const b = a + current.width * 4;
        for (let c = 0; c < 4; c++) {
          data[(y * width + x) * 4 + c] = ((current.data[a + c] ?? 0) + (current.data[a + 4 + c] ?? 0) + (current.data[b + c] ?? 0) + (current.data[b + 4 + c] ?? 0)) >> 2;
        }
      }
    }
    current = { width, height, data };
    factor *= 2;
  }
  return { bitmap: current, factor };
}

/**
 * Many screens draw the edges of black letters with a little orange and a little blue. Between two flat areas,
 * a run of pixels that leans both ways and is neutral on average is such an edge: it is counted as grey.
 */
function withoutFringes(data: Uint8Array | Uint8ClampedArray, start: number, width: number): Uint8Array {
  const row = new Uint8Array(width * 4);
  row.set(data.subarray(start, start + width * 4));
  const differ = (x: number) => Math.abs((row[x * 4] ?? 0) - (row[x * 4 + 4] ?? 0)) + Math.abs((row[x * 4 + 1] ?? 0) - (row[x * 4 + 5] ?? 0)) + Math.abs((row[x * 4 + 2] ?? 0) - (row[x * 4 + 6] ?? 0)) > 12;
  for (let x = 1; x < width; x++) {
    if (!differ(x - 1)) continue;
    let end = x;
    while (end < width - 1 && differ(end)) end++;
    const ground = [0, 1, 2].map((c) => row[(x - 1) * 4 + c] ?? 0) as [number, number, number];
    let [warm, cool, red, green, blue] = [0, 0, 0, 0, 0];
    for (let k = x; k < end; k++) {
      const [r, g, b] = [0, 1, 2].map((c) => (row[k * 4 + c] ?? 0) - (ground[c] ?? 0)) as [number, number, number];
      if (r - b > 14) warm++;
      if (b - r > 14) cool++;
      red += r; green += g; blue += b;
    }
    const count = Math.max(1, end - x);
    if (warm && cool && Math.abs(red - blue) / count < 14 && Math.abs(green - (red + blue) / 2) / count < 14) {
      for (let k = x; k < end; k++) {
        const shift = Math.round([0, 1, 2].reduce((sum, c) => sum + (row[k * 4 + c] ?? 0) - (ground[c] ?? 0), 0) / 3);
        for (let c = 0; c < 3; c++) row[k * 4 + c] = Math.max(0, Math.min(255, (ground[c] ?? 0) + shift));
      }
    }
    x = end;
  }
  return row;
}

export function paletteOf({ width, height, data }: Bitmap): WeightedColor[] {
  const bins = new Map<number, { r: number; g: number; b: number; n: number; flat: number }>();
  const exact = new Map<number, number>();
  const step = Math.max(1, Math.floor(Math.sqrt((width * height) / 400_000)));
  let seen = 0;
  for (let y = 0; y < height; y += step) {
    const row = withoutFringes(data, y * width * 4, width);
    for (let x = 0; x < width; x += step) {
      const i = x * 4;
      if ((row[i + 3] ?? 255) < 128) continue;
      const [r, g, b] = [row[i] ?? 0, row[i + 1] ?? 0, row[i + 2] ?? 0];
      const like = (k: number) => k >= 0 && k < width * 4 && Math.abs((row[k] ?? 0) - r) + Math.abs((row[k + 1] ?? 0) - g) + Math.abs((row[k + 2] ?? 0) - b) <= 12;
      const flat = like(i - 4) || like(i + 4) ? 1 : 0;
      const key = ((r >> 3) << 10) | ((g >> 3) << 5) | (b >> 3);
      const bin = bins.get(key);
      if (bin) { bin.r += r; bin.g += g; bin.b += b; bin.n++; bin.flat += flat; }
      else bins.set(key, { r, g, b, n: 1, flat });
      const value = (r << 16) | (g << 8) | b;
      exact.set(value, (exact.get(value) ?? 0) + 1);
      seen++;
    }
  }
  const colors = [...bins.values()].sort((a, b) => b.n - a.n).slice(0, 160).map(({ r, g, b, n, flat }) => ({ rgb: { r: r / n, g: g / n, b: b / n }, weight: n, flat }));
  // Under one pixel in a thousand it is antialiasing, not a colour someone chose.
  const merged = mergeColors(colors).filter((color) => color.weight >= seen * 0.001);

  // A colour someone chose comes back with exactly the same value. A blend of two colours, or a compressed picture, does not.
  const frequent = [...exact].filter(([, n]) => n >= seen * 0.0002).sort((a, b) => b[1] - a[1]).slice(0, 2000).map(([value, n]) => {
    const rgb = { r: value >> 16, g: (value >> 8) & 255, b: value & 255 };
    return { rgb, n, lab: rgbToOklab(rgb) };
  });
  const found = merged.map((color) => {
    const lab = rgbToOklab(color.rgb);
    const mode = frequent.find((one) => labDistance(one.lab, lab) < 0.035);
    const chosen = mode !== undefined && mode.n >= color.weight * 0.25;
    return { ...color, rgb: chosen ? mode.rgb : color.rgb, chosen };
  });
  const ground = found[0]?.rgb;
  const halfway = ({ rgb, weight, flat = weight, chosen }: (typeof found)[number]) => ground !== undefined && !chosen && weight < seen * 0.02 && flat < weight * 0.6 && found.some((other) => {
    const [dx, dy, dz] = [other.rgb.r - ground.r, other.rgb.g - ground.g, other.rgb.b - ground.b];
    const length = dx * dx + dy * dy + dz * dz;
    if (length < 900) return false;
    const along = ((rgb.r - ground.r) * dx + (rgb.g - ground.g) * dy + (rgb.b - ground.b) * dz) / length;
    return along > 0.04 && along < 0.94 && Math.hypot(rgb.r - ground.r - along * dx, rgb.g - ground.g - along * dy, rgb.b - ground.b - along * dz) < 14;
  });
  return found.filter((color) => !halfway(color)).map(({ rgb, weight }) => ({ rgb, weight }));
}

interface Block { left: number; top: number; right: number; bottom: number }

/** Which pixels differ from the colour around the region. */
class Region {
  readonly mask: Uint8Array;
  readonly width: number;
  readonly height: number;
  readonly box: Block;
  readonly ground: Rgb;
  constructor(bitmap: Bitmap, box: Block) {
    this.box = box;
    this.width = box.right - box.left;
    this.height = box.bottom - box.top;
    this.ground = edgeColor(bitmap, box);
    this.mask = new Uint8Array(this.width * this.height);
    for (let y = 0; y < this.height; y++) {
      for (let x = 0; x < this.width; x++) {
        const i = ((box.top + y) * bitmap.width + box.left + x) * 4;
        const d = Math.abs((bitmap.data[i] ?? 0) - this.ground.r) + Math.abs((bitmap.data[i + 1] ?? 0) - this.ground.g) + Math.abs((bitmap.data[i + 2] ?? 0) - this.ground.b);
        if (d > 14) this.mask[y * this.width + x] = 1;
      }
    }
  }

  /** Forgets what shows outside the rounded corners of the block, which is not its content. */
  clearCorners(radius: number): this {
    const r = Math.min(radius, this.width / 2, this.height / 2);
    for (let y = 0; y < r; y++) {
      for (let x = 0; x < r; x++) {
        if (Math.hypot(r - x, r - y) < r - 2.5) continue;
        for (const row of [y, this.height - 1 - y]) for (const col of [x, this.width - 1 - x]) this.mask[row * this.width + col] = 0;
      }
    }
    return this;
  }

  /** Splits into runs that contain something, separated by at least `gap` empty lines. */
  runs(axis: "x" | "y", gap: number, within: Block = { left: 0, top: 0, right: this.width, bottom: this.height }): [number, number][] {
    const [low, high] = axis === "y" ? [within.top, within.bottom] : [within.left, within.right];
    const [from, to] = axis === "y" ? [within.left, within.right] : [within.top, within.bottom];
    const out: [number, number][] = [];
    for (let k = low; k < high; k++) {
      let hit = 0;
      for (let j = from; j < to && hit < 2; j++) hit += this.mask[axis === "y" ? k * this.width + j : j * this.width + k] ?? 0;
      if (hit < 2) continue;
      const last = out.at(-1);
      if (last && k - last[1] < gap) last[1] = k + 1;
      else out.push([k, k + 1]);
    }
    return out;
  }
}

function edgeColor(bitmap: Bitmap, box: Block): Rgb {
  const counts = new Map<number, { rgb: Rgb; n: number }>();
  const add = (x: number, y: number) => {
    const i = (y * bitmap.width + x) * 4;
    const rgb = { r: bitmap.data[i] ?? 0, g: bitmap.data[i + 1] ?? 0, b: bitmap.data[i + 2] ?? 0 };
    const key = ((rgb.r >> 2) << 12) | ((rgb.g >> 2) << 6) | (rgb.b >> 2);
    const entry = counts.get(key);
    if (entry) entry.n++;
    else counts.set(key, { rgb, n: 1 });
  };
  for (let x = box.left; x < box.right; x++) { add(x, box.top); add(x, box.bottom - 1); }
  for (let y = box.top; y < box.bottom; y++) { add(box.left, y); add(box.right - 1, y); }
  return [...counts.values()].sort((a, b) => b.n - a.n)[0]?.rgb ?? { r: 0, g: 0, b: 0 };
}

/**
 * Corner radius of a filled block. The area a rounded corner cuts away is (1 - π/4) r², which is far
 * steadier than looking for where the curve begins.
 */
export function cornerRadius(bitmap: Bitmap, box: Block, outside: Rgb): number | null {
  const at = (x: number, y: number) => {
    const i = (y * bitmap.width + x) * 4;
    return { r: bitmap.data[i] ?? 0, g: bitmap.data[i + 1] ?? 0, b: bitmap.data[i + 2] ?? 0 };
  };
  const size = Math.floor(Math.min(box.right - box.left, box.bottom - box.top) / 2);
  if (size < 6) return null;
  const out = rgbToOklab(outside);
  const middle = rgbToOklab(at(box.left + 3, Math.floor((box.top + box.bottom) / 2)));
  const span = labDistance(out, middle);
  if (span < 0.012) return null;
  const areas = [[box.left, box.top, 1, 1], [box.right - 1, box.top, -1, 1], [box.left, box.bottom - 1, 1, -1], [box.right - 1, box.bottom - 1, -1, -1]] as const;
  const radii = areas.map(([x, y, dx, dy]) => {
    let cut = 0;
    for (let j = 0; j < size; j++) {
      for (let i = 0; i < size; i++) {
        const share = Math.min(1, labDistance(rgbToOklab(at(x + i * dx, y + j * dy)), middle) / span);
        const near = labDistance(rgbToOklab(at(x + i * dx, y + j * dy)), out) < span * 0.9;
        if (!near) break;
        cut += share;
      }
    }
    return Math.sqrt(cut / (1 - Math.PI / 4));
  });
  return Math.round([...radii].sort((a, b) => a - b)[1] ?? 0);
}

const isEven = (values: number[], tolerance: number) => {
  const mean = values.reduce((a, b) => a + b, 0) / Math.max(1, values.length);
  return values.every((value) => Math.abs(value - mean) <= mean * tolerance);
};

function classify(index: number, count: number, band: Block, blocks: Block[], page: { width: number; height: number }): SectionKind {
  const height = band.bottom - band.top;
  const widths = blocks.map((b) => b.right - b.left);
  if (index === 0 && count > 1 && height < Math.max(110, page.height * 0.12) && blocks.length >= 2) return "nav";
  if (index === count - 1 && count > 2 && height < page.height * 0.12 && blocks.length >= 2) return "footer";
  if (blocks.length >= 3 && isEven(widths, 0.15)) return "grid";
  if (blocks.length === 2 && isEven(widths, 0.35) && height > 80) return "split";
  if (band.top < page.height * 0.45 && height > page.height * 0.12 && blocks.length === 1) return "hero";
  return blocks.length === 1 && height > page.height * 0.3 ? "block" : "text";
}

/**
 * A heading, its text and its button are one section. Gaps inside a section are clearly smaller than the
 * gaps between sections, so the first jump in the sorted gaps tells the two apart.
 */
function group(region: Region, bands: [number, number][]): [number, number][] {
  const gaps = bands.slice(1).map(([top], i) => top - (bands[i]?.[1] ?? 0));
  const sorted = [...gaps].sort((a, b) => a - b);
  const limit = sorted.find((value, i) => (sorted[i + 1] ?? 0) >= value * 2.2) ?? 0;
  /** A wide row of several blocks (cards, a menu) is a section of its own. */
  const isRow = ([top, bottom]: [number, number]) => {
    const blocks = region.runs("x", Math.max(12, Math.round(region.width * 0.012)), { left: 0, right: region.width, top, bottom });
    return blocks.length >= 2 && (blocks.at(-1)?.[1] ?? 0) - (blocks[0]?.[0] ?? 0) > region.width * 0.6;
  };
  const rows = bands.map(isRow);
  const out: [number, number][] = [];
  bands.forEach((band, i) => {
    const last = out.at(-1);
    const near = i > 0 && (gaps[i - 1] ?? 0) <= limit && (gaps[i - 1] ?? 0) < region.height * 0.08;
    if (last && near && !rows[i] && !rows[i - 1]) last[1] = band[1];
    else out.push([...band]);
  });
  return out;
}

export interface ImageReading { tokens: Tokens; sections: Section[]; factor: number }

export function readImage(original: Bitmap): ImageReading {
  const { bitmap, factor } = reduce(original);
  const { width, height } = bitmap;
  const colors = assignRoles(paletteOf(bitmap));
  const tokens: Tokens = { ...emptyTokens(), colors, contrast: contrastPairs(colors) };

  let frame: Block = { left: 0, top: 0, right: width, bottom: height };
  let region = new Region(bitmap, frame);
  const radii: number[] = [];
  const spacing: number[] = [];

  // A screenshot of one card on a plain ground: step inside the card before looking for structure.
  for (let depth = 0; depth < 3; depth++) {
    const rows = region.runs("y", Math.max(6, region.height * 0.02));
    const only = rows.length === 1 ? rows[0] : undefined;
    const cols = only ? region.runs("x", Math.max(6, region.width * 0.02)) : [];
    if (!only || cols.length !== 1 || !cols[0]) break;
    const inner = { left: frame.left + cols[0][0], right: frame.left + cols[0][1], top: frame.top + only[0], bottom: frame.top + only[1] };
    const w = inner.right - inner.left;
    const h = inner.bottom - inner.top;
    if (w < 40 || h < 40 || (w >= region.width - 2 && h >= region.height - 2)) break;
    const next = new Region(bitmap, { left: inner.left + 2, right: inner.right - 2, top: inner.top + 2, bottom: inner.bottom - 2 });
    const filled = labDistance(rgbToOklab(next.ground), rgbToOklab(region.ground)) > 0.012;
    if (!filled) break;
    const radius = cornerRadius(bitmap, inner, region.ground);
    if (radius !== null) radii.push(radius);
    frame = next.box;
    region = next.clearCorners(radius ?? 0);
  }

  const gap = Math.max(10, Math.round(region.height * 0.018));
  const bands = group(region, region.runs("y", gap).filter(([a, b]) => b - a >= 4)).slice(0, 40);
  const sections = bands.map(([top, bottom], index): Section => {
    const within = { left: 0, right: region.width, top, bottom };
    const columns = region.runs("x", Math.max(12, Math.round(region.width * 0.012)), within).filter(([a, b]) => b - a >= 4);
    const blocks = columns.map(([left, right]) => ({ left, right, top, bottom }));
    const band = { left: blocks[0]?.left ?? 0, right: blocks.at(-1)?.right ?? region.width, top, bottom };
    const gaps = blocks.slice(1).map((block, i) => block.left - (blocks[i]?.right ?? 0));
    const middle = (band.left + band.right) / 2;
    const align = Math.abs(middle - region.width / 2) < region.width * 0.03 ? "center" : middle > region.width * 0.6 ? "end" : "start";
    const kind = classify(index, bands.length, band, blocks, { width: region.width, height: region.height });
    if ((kind === "grid" || kind === "split") && gaps[0]) spacing.push(...gaps);

    for (const block of blocks.slice(0, 6)) {
      const rows = region.runs("y", 1, { ...block, top, bottom });
      const box = { left: frame.left + block.left, right: frame.left + block.right, top: frame.top + (rows[0]?.[0] ?? top), bottom: frame.top + (rows.at(-1)?.[1] ?? bottom) };
      if (box.right - box.left < 32 || box.bottom - box.top < 24) continue;
      const inside = new Region(bitmap, { left: box.left + 2, right: box.right - 2, top: box.top + 2, bottom: box.bottom - 2 });
      if (labDistance(rgbToOklab(inside.ground), rgbToOklab(region.ground)) < 0.012) continue;
      const radius = cornerRadius(bitmap, box, region.ground);
      if (radius !== null) radii.push(radius);
      const content = inside.clearCorners(radius ?? 0).runs("x", inside.width);
      if (content[0] && content[0][0] > 3) spacing.push(content[0][0] + 2);
    }

    return {
      kind,
      tag: "div",
      role: null,
      rect: { x: (frame.left + band.left) * factor, y: (frame.top + top) * factor, width: (band.right - band.left) * factor, height: (bottom - top) * factor },
      layout: blocks.length > 1 ? (kind === "grid" ? "grid" : "row") : "single",
      columns: Math.min(24, Math.max(1, kind === "grid" || kind === "split" ? blocks.length : 1)),
      items: blocks.length,
      align: blocks.length > 1 ? "start" : align,
      gap: Math.round(gaps.length ? Math.min(...gaps) * factor : 0),
      textLength: 0,
      headings: 0,
      controls: 0,
      media: 0,
    };
  });

  tokens.radii = unique(radii.map((r) => r * factor), 2).slice(0, 8);
  tokens.spacing = unique(spacing.map((s) => s * factor), 2).slice(0, 12);
  return { tokens, sections, factor };
}

/** Sorted values, with near-duplicates merged. */
export function unique(values: number[], tolerance: number): number[] {
  const out: number[] = [];
  for (const value of [...values].sort((a, b) => a - b)) {
    const last = out.at(-1);
    if (last === undefined || value - last > tolerance) out.push(Math.round(value));
  }
  return out;
}

