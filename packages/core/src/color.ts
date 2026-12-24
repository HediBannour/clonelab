import type { ColorToken, Contrast } from "./schema.ts";

export interface Rgb { r: number; g: number; b: number }
export interface Rgba extends Rgb { a: number }

const clamp = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value));

export function toHex({ r, g, b }: Rgb): string {
  return `#${[r, g, b].map((v) => clamp(Math.round(v), 0, 255).toString(16).padStart(2, "0")).join("")}`;
}

/** Parses the colour forms a browser returns from getComputedStyle, plus hex. */
export function parseColor(input: string): Rgba | null {
  const value = input.trim().toLowerCase();
  if (value === "transparent") return { r: 0, g: 0, b: 0, a: 0 };
  if (value === "white") return { r: 255, g: 255, b: 255, a: 1 };
  if (value === "black") return { r: 0, g: 0, b: 0, a: 1 };

  const short = /^#([0-9a-f]{3,4})$/.exec(value);
  if (short?.[1]) {
    const [r, g, b, a = "f"] = short[1].split("");
    return parseColor(`#${r}${r}${g}${g}${b}${b}${a}${a}`);
  }
  const long = /^#([0-9a-f]{6})([0-9a-f]{2})?$/.exec(value);
  if (long?.[1]) {
    const n = Number.parseInt(long[1], 16);
    return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255, a: long[2] ? Number.parseInt(long[2], 16) / 255 : 1 };
  }

  const fn = /^(rgba?|oklch|oklab|color)\(([^)]+)\)$/.exec(value);
  if (!fn?.[1] || !fn[2]) return null;
  const parts = fn[2].split(/[\s,/]+/).filter(Boolean);
  const num = (raw: string | undefined, percentOf = 1) => {
    if (raw === undefined || raw === "none") return 0;
    return raw.endsWith("%") ? (Number.parseFloat(raw) / 100) * percentOf : Number.parseFloat(raw);
  };
  const alpha = (raw: string | undefined) => (raw === undefined ? 1 : clamp(num(raw), 0, 1));

  if (fn[1].startsWith("rgb")) {
    const out = { r: num(parts[0], 255), g: num(parts[1], 255), b: num(parts[2], 255), a: alpha(parts[3]) };
    return [out.r, out.g, out.b].some(Number.isNaN) ? null : out;
  }
  if (fn[1] === "color" && parts[0] === "srgb") {
    return { r: num(parts[1]) * 255, g: num(parts[2]) * 255, b: num(parts[3]) * 255, a: alpha(parts[4]) };
  }
  if (fn[1] === "oklab") {
    return { ...oklabToRgb([num(parts[0]), num(parts[1], 0.4), num(parts[2], 0.4)]), a: alpha(parts[3]) };
  }
  if (fn[1] === "oklch") {
    const c = num(parts[1], 0.4);
    const h = (num(parts[2]) * Math.PI) / 180;
    return { ...oklabToRgb([num(parts[0]), c * Math.cos(h), c * Math.sin(h)]), a: alpha(parts[3]) };
  }
  return null;
}

export function blend(top: Rgba, bottom: Rgb): Rgb {
  const mix = (a: number, b: number) => a * top.a + b * (1 - top.a);
  return { r: mix(top.r, bottom.r), g: mix(top.g, bottom.g), b: mix(top.b, bottom.b) };
}

const toLinear = (channel: number) => {
  const c = channel / 255;
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
};
const toGamma = (linear: number) => {
  const c = linear <= 0.0031308 ? 12.92 * linear : 1.055 * Math.max(linear, 0) ** (1 / 2.4) - 0.055;
  return clamp(c * 255, 0, 255);
};

export function luminance({ r, g, b }: Rgb): number {
  return 0.2126 * toLinear(r) + 0.7152 * toLinear(g) + 0.0722 * toLinear(b);
}

/** WCAG 2.2 contrast ratio, rounded down so a failing pair never reads as a pass. */
export function contrastRatio(a: Rgb, b: Rgb): number {
  const [low, high] = [luminance(a), luminance(b)].sort((x, y) => x - y) as [number, number];
  return Math.floor(((high + 0.05) / (low + 0.05)) * 100) / 100;
}

export function contrastLevel(ratio: number): Contrast["level"] {
  if (ratio >= 7) return "AAA";
  if (ratio >= 4.5) return "AA";
  if (ratio >= 3) return "AA-large";
  return "fail";
}

export type Lab = [number, number, number];

export function rgbToOklab({ r, g, b }: Rgb): Lab {
  const [lr, lg, lb] = [toLinear(r), toLinear(g), toLinear(b)];
  const l = Math.cbrt(0.4122214708 * lr + 0.5363325363 * lg + 0.0514459929 * lb);
  const m = Math.cbrt(0.2119034982 * lr + 0.6806995451 * lg + 0.1073969566 * lb);
  const s = Math.cbrt(0.0883024619 * lr + 0.2817188376 * lg + 0.6299787005 * lb);
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ];
}

export function oklabToRgb([L, a, b]: Lab): Rgb {
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return {
    r: toGamma(4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s),
    g: toGamma(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s),
    b: toGamma(-0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s),
  };
}

export const labDistance = (a: Lab, b: Lab) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
export const chroma = (lab: Lab) => Math.hypot(lab[1], lab[2]);

export interface WeightedColor { rgb: Rgb; weight: number; /** The part of the weight with the same colour right beside it. */ flat?: number }

/** Merges colours that a person would call the same. Distances are measured in OKLab. */
export function mergeColors(input: WeightedColor[], threshold = 0.035): WeightedColor[] {
  const groups: { lab: Lab; rgb: Rgb; weight: number; flat: number }[] = [];
  for (const { rgb, weight, flat = weight } of [...input].sort((a, b) => b.weight - a.weight)) {
    const lab = rgbToOklab(rgb);
    const home = groups.find((group) => labDistance(group.lab, lab) < threshold);
    if (home) { home.weight += weight; home.flat += flat; }
    else groups.push({ lab, rgb, weight, flat });
  }
  return groups.sort((a, b) => b.weight - a.weight).map(({ rgb, weight, flat }) => ({ rgb, weight, flat }));
}

/**
 * Names the job of each colour from its area and its contrast with the largest one.
 * It is an estimate: the report says so.
 */
export function assignRoles(colors: WeightedColor[], limit = 10): ColorToken[] {
  const total = colors.reduce((sum, color) => sum + color.weight, 0) || 1;
  const kept = colors.slice(0, limit);
  const base = kept[0];
  if (!base) return [];
  const baseLab = rgbToOklab(base.rgb);
  let hasText = false;
  let hasAccent = false;

  const readable = kept
    .slice(1)
    .map((color) => ({ color, ratio: contrastRatio(color.rgb, base.rgb), chroma: chroma(rgbToOklab(color.rgb)) }));
  const text = readable.filter((c) => c.ratio >= 4.5 && c.chroma < 0.08).sort((a, b) => b.ratio * b.color.weight ** 0.25 - a.ratio * a.color.weight ** 0.25)[0]
    ?? readable.filter((c) => c.ratio >= 4.5).sort((a, b) => b.ratio - a.ratio)[0];
  const accent = readable.filter((c) => c !== text && c.chroma >= 0.08).sort((a, b) => b.chroma * b.color.weight ** 0.2 - a.chroma * a.color.weight ** 0.2)[0];

  return kept.map((color, index) => {
    const lab = rgbToOklab(color.rgb);
    let role: ColorToken["role"] = "other";
    if (index === 0) role = "background";
    else if (!hasText && color === text?.color) { role = "text"; hasText = true; }
    else if (!hasAccent && color === accent?.color) { role = "accent"; hasAccent = true; }
    else if (labDistance(lab, baseLab) < 0.12) role = "surface";
    return { hex: toHex(color.rgb), share: Math.round((color.weight / total) * 10_000) / 10_000, role };
  });
}

export function contrastPairs(colors: ColorToken[]): Contrast[] {
  const grounds = colors.filter((c) => c.role === "background" || c.role === "surface").slice(0, 3);
  const inks = colors.filter((c) => c.role === "text" || c.role === "accent" || c.role === "other").slice(0, 4);
  const pairs: Contrast[] = [];
  for (const background of grounds) {
    for (const foreground of inks) {
      const a = parseColor(foreground.hex);
      const b = parseColor(background.hex);
      if (!a || !b) continue;
      const ratio = contrastRatio(a, b);
      if (ratio < 1.5) continue;
      pairs.push({ foreground: foreground.hex, background: background.hex, ratio, level: contrastLevel(ratio) });
    }
  }
  return pairs;
}
