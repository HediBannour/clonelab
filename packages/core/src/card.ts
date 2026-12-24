import { curveSvg, escapeXml } from "./curve-svg.ts";
import { curveOfSpec, describeMotion } from "./describe.ts";
import type { ComponentSpec } from "./schema.ts";

export const CARD = { width: 1600, height: 900 } as const;

export interface CardInput {
  /** Title of the pattern, one of ours. */
  title: string;
  spec: ComponentSpec;
  /** Result of `clonelab verify`, or null when it was not run. */
  score: number | null;
  /** Typefaces to use, as written in CSS. */
  font?: string;
  /** Rules to put in the drawing, for a page that brings its own typeface. */
  css?: string;
}

/**
 * The picture people share: a pattern name, its curve, its tokens and its score. It is drawn from the
 * specification only, so there is no way for a screenshot, an address or a name from the source to be in it.
 */
export function cardSvg({ title, spec, score, font = "ui-sans-serif, system-ui, 'Segoe UI', sans-serif", css = "" }: CardInput): string {
  const { width, height } = CARD;
  const { tokens: t, motion } = spec;
  const side = 80;
  const words = (x: number, y: number, size: number, text: string, extra = "") => `<text x="${x}" y="${y}" font-size="${size}" ${extra}>${escapeXml(text)}</text>`;
  const muted = 'fill="#8e8e93"';
  const swatches = [["Background", t.background], ["Surface", t.surface], ["Raised", t.raised], ["Text", t.text], ["Muted", t.muted], ["Accent", t.accent]] as const;
  const fontSize = 22;
  // The drawing keeps a margin of its own for its labels. Its axis has to line up with the title.
  const margin = fontSize + 3;
  const movement = describeMotion(spec);

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" font-family="${escapeXml(font)}" fill="#f5f5f7" role="img" aria-label="${escapeXml(`${title}, measured by CloneLab`)}">
${css ? `<style>${css}</style>\n` : ""}<rect width="${width}" height="${height}" fill="#050505"/>
${words(side, 128, 76, title, 'font-weight="600" letter-spacing="-2.4"')}
${words(side, 182, 28, movement.charAt(0).toUpperCase() + movement.slice(1), muted)}
${score === null ? "" : `<text x="${width - side}" y="128" font-size="76" font-weight="600" letter-spacing="-2.4" text-anchor="end">${score}<tspan font-size="34" font-weight="400" letter-spacing="0" fill="#8e8e93" dx="8">/100</tspan></text>
${words(width - side, 182, 28, "clonelab verify", `${muted} text-anchor="end"`)}`}
<g transform="translate(${side - margin} 214)" font-family="${escapeXml(font)}">${curveSvg(curveOfSpec(spec), { width: width - (side - margin) * 2, height: 456, bare: true, fontSize, stroke: 3, title: "Motion curve" }).replace(/ font-family="[^"]*"/, "")}</g>
<path d="M${side} 700H${width - side}" stroke="#ffffff" stroke-opacity="0.12"/>
${swatches.map(([name, value], i) => {
  const x = side + i * 158;
  return `<rect x="${x + 0.5}" y="732.5" width="44" height="44" rx="${Math.min(22, t.radius)}" fill="${value}" stroke="#ffffff" stroke-opacity="0.24"/>${words(x, 808, 20, name)}${words(x, 834, 20, value, muted)}`;
}).join("\n")}
${words(width - side, 764, 28, "Clean-Room · MIT", 'font-weight="600" text-anchor="end"')}
${words(width - side, 808, 20, `Leaves in ${Math.round(motion.exitMs)} ms${motion.staggerMs ? `, ${Math.round(motion.staggerMs)} ms apart` : ""}`, `${muted} text-anchor="end"`)}
${words(width - side, 834, 20, `Radius ${t.radius}, padding ${t.padding}, gap ${t.gap}`, `${muted} text-anchor="end"`)}
</svg>`;
}
