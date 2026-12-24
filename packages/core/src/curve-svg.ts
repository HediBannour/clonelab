import { bezierAt, springAt } from "./easing.ts";
import { speedOf } from "./physics.ts";
import type { Curve } from "./schema.ts";

type Drawn = Pick<Curve, "points" | "durationMs" | "startMs" | "phases" | "bezier" | "spring" | "best" | "overshoot" | "peakSpeed" | "peakAtMs">;

export const escapeXml = (text: string) => text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const n = (value: number) => Number(value.toFixed(1));

const INK = { ground: "#0b0b0d", text: "#f5f5f7", muted: "#8e8e93", fit: "#77777d", line: "rgba(255,255,255,0.14)", soft: "rgba(255,255,255,0.1)", area: "rgba(255,255,255,0.18)" };

export interface PlotOptions { width: number; height: number; /** Leaves out the background, for a drawing that sits on another one. */ bare?: boolean; fontSize?: number; title?: string; /** Width of the curve. */ stroke?: number }

/** The function a curve is best written as, over 0 to 1 of its duration. */
export function fitOf({ best, bezier, spring, durationMs }: Pick<Curve, "best" | "bezier" | "spring" | "durationMs">): ((t: number) => number) | null {
  if (best === "points") return null;
  return best === "spring" ? (t) => springAt(spring.value, (t * durationMs) / 1000) : (t) => bezierAt(bezier.value, t);
}

/**
 * Two drawings above one time axis: where the part is, and how fast it goes. The dots are the reading, the line
 * is the curve that gets written in the code. What lies above the upper guide is overshoot. Everything in it is
 * a number or one of our own words, so it is safe to place in a page.
 */
export function curveSvg(curve: Drawn, { width, height, bare = false, fontSize = 13, title = "Motion curve", stroke = 2 }: PlotOptions): string {
  const { points, durationMs, phases, startMs } = curve;
  const pad = fontSize + 3;
  const [left, right] = [pad, width - pad];
  const label = fontSize * 1.55;
  const speedHeight = Math.round(height * 0.17);
  const axis = height - label;
  const speedTop = axis - speedHeight;
  const stripTop = speedTop - label * 2.35;
  const [top, base] = [label * 1.5, stripTop - fontSize * 0.7];
  const highest = Math.max(1.06, ...points) + 0.03;
  const lowest = Math.min(0, ...points) - 0.02;
  const x = (t: number) => n(left + t * (right - left));
  const y = (p: number) => n(base - ((p - lowest) / (highest - lowest)) * (base - top));
  const last = points.length - 1;

  const line = (at: (t: number) => number, count: number) => Array.from({ length: count + 1 }, (_, i) => `${i ? "L" : "M"}${x(i / count)} ${y(at(i / count))}`).join("");
  const read = (t: number) => { const i = Math.min(last - 1, Math.floor(t * last)); const a = points[i] ?? 0; return a + ((points[i + 1] ?? a) - a) * (t * last - i); };
  const fit = fitOf(curve);
  const speeds = speedOf(points);
  const fastest = Math.max(1, ...speeds.map(Math.abs));
  const speedY = (value: number) => n(axis - 2 - (Math.abs(value) / fastest) * (speedHeight - 4));
  const text = (px: number, py: number, words: string, color = INK.muted, anchor = "start") => `<text x="${n(px)}" y="${n(py)}" fill="${color}" text-anchor="${anchor}">${escapeXml(words)}</text>`;

  const over = curve.overshoot > 0.015 ? `<path d="${line((t) => Math.max(1, read(t)), last * 2)}L${x(1)} ${y(1)}L${x(0)} ${y(1)}Z" fill="${INK.area}"/>` : "";
  const strip = phases.map(({ name, startMs: from, endMs: to }) => {
    const [a, b] = [x((from - startMs) / durationMs), x((to - startMs) / durationMs)];
    const fits = b - a > name.length * fontSize * 0.56 + 8;
    return `<rect x="${n(a + 1)}" y="${n(stripTop)}" width="${n(Math.max(1, b - a - 2))}" height="${n(label)}" rx="4" fill="${INK.soft}"/>${fits ? text((a + b) / 2, stripTop + label * 0.7, name, INK.text, "middle") : ""}`;
  }).join("");
  const tick = [1000, 500, 200, 100, 50, 20, 10].find((step) => durationMs / step >= 3) ?? 5;
  const ticks = Array.from({ length: Math.floor(durationMs / tick) + 1 }, (_, i) => i * tick)
    .filter((time) => time === 0 || time <= durationMs * 0.97)
    .map((time) => text(x(time / durationMs), height - 4, time === 0 ? "0 ms" : String(time), INK.muted, time === 0 ? "start" : "middle")).join("");

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" role="img" aria-label="${escapeXml(title)}" font-family="ui-sans-serif, system-ui, sans-serif" font-size="${fontSize}">
${bare ? "" : `<rect width="${width}" height="${height}" fill="${INK.ground}"/>\n`}<path d="M${left} ${y(0)}H${right}M${left} ${y(1)}H${right}M${left} ${n(axis)}H${right}" stroke="${INK.line}" fill="none"/>
${over}${fit ? `<path d="${line(fit, 120)}" fill="none" stroke="${INK.fit}" stroke-width="${stroke}" stroke-linejoin="round"/>` : `<path d="${line(read, last)}" fill="none" stroke="${INK.fit}" stroke-width="${stroke}" stroke-linejoin="round"/>`}
<g fill="${INK.text}">${points.map((p, i) => `<circle cx="${x(i / last)}" cy="${y(p)}" r="${n((fontSize / 12) * stroke)}"/>`).join("")}</g>
${text(left, label * 0.8, curve.overshoot > 0.015 ? `Progress, ${(curve.overshoot * 100).toFixed(curve.overshoot < 0.1 ? 1 : 0)} % past the end` : "Progress")}
${strip}
<path d="M${x(0)} ${n(axis - 2)}${speeds.map((speed, i) => `L${x(i / last)} ${speedY(speed)}`).join("")}L${x(1)} ${n(axis - 2)}Z" fill="${INK.area}"/>
${text(right, speedTop + fontSize * 0.4, `Speed, ${curve.peakSpeed} × the average at ${curve.peakAtMs} ms`, INK.muted, "end")}
${ticks}
</svg>`;
}
