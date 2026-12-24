import { apart, contrast, toLch } from "../../../kits/system/color.ts";
import { type Bezier, type FontKind, makeSystem, type Seed } from "../../../kits/system/make.ts";
import { Notebook } from "../../evidence.ts";
import type { Tokens, Transition } from "../../schema.ts";
import { many } from "../../table.ts";
import type { Reading } from "../lab.ts";
import { type SystemSpec, systemSpecSchema } from "./spec.ts";

const RATIOS = [1.125, 1.15, 1.2, 1.25, 1.3, 1.333, 1.414, 1.5];
const NAMED: Record<string, Bezier> = { ease: [0.25, 0.1, 0.25, 1], "ease-in": [0.42, 0, 1, 1], "ease-out": [0, 0, 0.58, 1], "ease-in-out": [0.42, 0, 0.58, 1] };
const OURS: Bezier = [0.2, 0, 0, 1];
const round = (value: number, step: number) => Number((Math.round(value / step) * step).toFixed(3));
/** The middle one, and the smaller of two: a control is smaller and quicker than a card. */
const middle = (values: readonly number[]) => [...values].sort((a, b) => a - b)[(values.length - 1) >> 1];

/** Which kind of letters. The font itself is not taken: most have a licence. */
function kindOfFont(name: string): FontKind {
  if (/mono|consol|menlo|monaco|courier/i.test(name)) return "mono";
  if (/nunito|quicksand|rounded|varela|baloo|comfortaa/i.test(name)) return "rounded";
  if (/sans|grotesk|grotesque|gothic/i.test(name)) return "sans";
  return /serif|georgia|times|garamond|playfair|merriweather|lora|charter|palatino|baskerville|newsreader|fraunces|spectral|didot|bodoni|cambria|literata|crimson|caslon|domine|vollkorn|gelasio|alegreya|bitter|slab|iowan|hoefler|new york|prata|marcellus|cormorant/i.test(name) ? "serif" : "sans";
}
const bezierOf = (css: string): Bezier | null => {
  if (NAMED[css]) return NAMED[css];
  const numbers = /^cubic-bezier\(([^)]*)\)$/.exec(css)?.[1]?.split(",").map(Number) ?? [];
  const [a, b, c, d] = numbers;
  return numbers.length === 4 && numbers.every(Number.isFinite) && a !== undefined && b !== undefined && c !== undefined && d !== undefined && a >= 0 && a <= 1 && c >= 0 && c <= 1 ? [a, b, c, d] : null;
};

/** The step between sizes that explains them best. A small step explains anything, so it has to do better by its own measure. */
export function ratioOf(sizes: readonly { px: number; share: number }[], base: number): number | null {
  const bigger = sizes.filter(({ px }) => px > base * 1.08);
  if (bigger.length < 2) return null;
  const off = (ratio: number) => bigger.reduce((sum, { px }) => { const power = Math.log(px / base) / Math.log(ratio); return sum + Math.abs(power - Math.round(power)); }, 0) / bigger.length;
  return RATIOS.map((ratio) => ({ ratio, off: off(ratio) })).sort((a, b) => a.off - b.off || b.ratio - a.ratio)[0]?.ratio ?? null;
}
/** The number of pixels that most distances are a multiple of. */
export function unitOf(spacing: readonly number[]): number | null {
  const used = spacing.filter((one) => one >= 4 && one <= 96);
  if (used.length < 3) return null;
  const share = (unit: number) => used.filter((one) => Math.abs(one / unit - Math.round(one / unit)) < 0.05).length / used.length;
  return [6, 5, 4].map((unit) => ({ unit, share: share(unit) })).sort((a, b) => b.share - a.share || a.unit - b.unit).find((one) => one.share >= 0.6)?.unit ?? null;
}

export interface Looked { label: string; /** Where the numbers were seen: "the stylesheet", "the page". */ where: string; warnings?: string[] }

/** Turns what was measured on a page into a seed, and says for each field whether it was seen or decided. */
export function readSystem(tokens: Tokens, transitions: readonly Transition[], { label, where, warnings = [] }: Looked): Reading<SystemSpec> | null {
  const by = (role: string) => tokens.colors.find((one) => one.role === role);
  const [ground, ink, accent] = [by("background"), by("text"), by("accent")];
  if (!ground || !ink) return null;
  const notes = new Notebook();
  const ours: string[] = [];
  const or = <Value>(name: keyof Seed, seen: Value | null | undefined, fallback: Value): Value => { if (seen !== null && seen !== undefined) return seen; ours.push(name); return fallback; };

  const scheme = toLch(ground.hex).l < 0.5 ? "dark" as const : "light" as const;
  const type = tokens.typography.filter(({ size }) => size >= 9 && size <= 200);
  const sizes = [...new Set(type.map(({ size }) => round(size, 0.5)))].map((px) => ({ px, share: Math.min(1, type.filter(({ size }) => round(size, 0.5) === px).reduce((sum, { share }) => sum + share, 0)) })).sort((a, b) => b.share - a.share);
  const body = sizes.find(({ px }) => px >= 13 && px <= 20);
  const base = or("base", body?.px, 16);
  const ratio = or("ratio", ratioOf(sizes, base), 1.25);
  const biggest = [...type].sort((a, b) => b.size - a.size)[0];
  const heading = biggest && biggest.size > base * 1.3 ? biggest : undefined;
  const bodyType = [...type].filter(({ size }) => round(size, 0.5) === base).sort((a, b) => b.share - a.share)[0];
  const radii = tokens.radii.filter((one) => one > 0);
  const small = radii.filter((one) => one >= 2 && one <= 24);
  const pill = radii.some((one) => one >= 90);
  const radius = or("radius", middle(small) ?? (pill ? 999 : null), 8);
  const hits = transitions.filter(({ trigger, durationMs }) => trigger !== "loops" && durationMs >= 60 && durationMs <= 900);
  const times = hits.flatMap(({ durationMs, count }) => Array.from({ length: Math.min(count, 40) }, () => durationMs));
  const timeMs = middle(times) ?? null;
  const eases = new Map<string, number>();
  for (const { easing, count } of hits) if (easing !== "linear" && bezierOf(easing)) eases.set(easing, (eases.get(easing) ?? 0) + count);
  const ease = [...eases].sort((a, b) => b[1] - a[1])[0]?.[0];
  const spacing = [...new Set(tokens.spacing.map((one) => round(one, 0.5)))].filter((one) => one >= 4 && one <= 100);
  const unit = or("unit", unitOf(spacing), 4);
  const [inStep, off] = [spacing.filter((one) => Math.abs(one - Math.round(one / unit) * unit) <= 0.6), spacing.filter((one) => Math.abs(one - Math.round(one / unit) * unit) > 0.6)];
  const baseMs = Math.round(or("baseMs", timeMs, 200));

  const seed: Seed = {
    scheme, background: ground.hex.toLowerCase(), text: ink.hex.toLowerCase(), accent: accent?.hex.toLowerCase() ?? null,
    font: kindOfFont(bodyType?.family ?? "system"), headingFont: kindOfFont(heading?.family ?? bodyType?.family ?? "system"),
    base, ratio, headingWeight: or("headingWeight", heading?.weight && heading.weight !== 400 ? heading.weight : null, 650),
    bodyLine: or("bodyLine", bodyType && bodyType.lineHeight >= 1.2 && bodyType.lineHeight <= 2 ? round(bodyType.lineHeight, 0.01) : null, 1.5),
    headingLine: or("headingLine", heading && heading.lineHeight >= 0.85 && heading.lineHeight <= 1.5 ? round(heading.lineHeight, 0.01) : null, 1.12),
    tracking: or("tracking", heading && Math.abs(heading.letterSpacing) > 0.05 ? Math.max(-0.08, Math.min(0.1, round(heading.letterSpacing / heading.size, 0.001))) : null, -0.018),
    unit, radius, cardRadius: or("cardRadius", radii.filter((one) => one > radius && one <= 48).sort((a, b) => a - b)[0], radius >= 40 ? 24 : Math.round(radius * 1.6)),
    depth: or("depth", tokens.shadows.length ? 1 : null, scheme === "dark" ? 0.4 : 0.6),
    fastMs: Math.max(60, Math.round(baseMs * 0.6)), baseMs, slowMs: Math.min(900, Math.round(baseMs * 1.9)),
    ease: or("ease", ease ? bezierOf(ease) : null, OURS),
  };

  const system = makeSystem(seed);
  const own = system[scheme];
  const saw = (name: string, hex: string, share: number) => notes.saw(`${name} is ${hex}${share > 0 ? `, ${Math.round(share * 1000) / 10}% of what has a colour` : ""}`, where);
  const [sawGround, sawInk] = [saw("The background", ground.hex, ground.share), saw("Most text", ink.hex, ink.share)];
  notes.claim(`It is a ${scheme} system. The ${scheme === "dark" ? "light" : "dark"} theme is worked out from the same seed.`, sawGround, { basis: "worked out", check: "Ground and ink" });
  if (accent) {
    const sawAccent = saw("The main colour", accent.hex, accent.share);
    notes.claim(apart(own.accent, accent.hex) < 0.003 ? `The accent stays as it is, with ${own["on-accent"]} text on it.` : `The accent goes from ${accent.hex} to ${own.accent}, so it can be told from the page.`, sawAccent, { basis: "worked out", check: "Accent" });
    if (apart(own["accent-text"], accent.hex) > 0.003) notes.claim(`As text, the accent is ${own["accent-text"]}: ${accent.hex} on ${ground.hex} has a contrast of ${contrast(accent.hex, ground.hex).toFixed(2)}, and 4.5 is needed.`, [sawAccent, sawGround], { basis: "worked out", check: "Links and signs" });
  } else notes.ask("What is the main colour?", "No colourful thing was seen. Buttons use the colour of the text until you set accent in seed.ts.");
  if (apart(own.text, ink.hex) > 0.003) notes.claim(`Text goes from ${ink.hex} to ${own.text}, to stay readable on every ground.`, [sawInk, sawGround], { basis: "worked out", check: "Text" });
  const unreadable = tokens.contrast.filter(({ ratio: one }) => one < 4.5);
  if (unreadable.length) notes.claim(`${many(unreadable.length, "pair")} of its colours ${unreadable.length === 1 ? "is" : "are"} too close for text, such as ${unreadable[0]?.foreground} on ${unreadable[0]?.background} (${unreadable[0]?.ratio}). The new system never sets text that way.`, notes.saw(`${many(tokens.contrast.length, "pair")} of colours were compared`, where), { basis: "worked out", check: "Soft text" });
  if (sizes.length) notes.claim(`Body text is ${base} px${ours.includes("ratio") ? "" : `, and each step is ${ratio} times the one before`}.`, notes.saw(`Sizes of ${sizes.slice(0, 8).map(({ px }) => px).join(", ")} px`, where), { basis: "worked out", check: "Type" });
  if (!ours.includes("unit")) notes.claim(`Distances are multiples of ${unit} px${off.length ? `, and ${off.length} of ${spacing.length} are not: ${off.slice(0, 5).join(", ")} px. They were left out` : ""}.`, notes.saw(`Distances of ${spacing.slice(0, 8).join(", ")} px`, where), { basis: "worked out", check: "Space" });
  if (!ours.includes("radius")) notes.claim(`Controls have corners of ${radius >= 999 ? "a pill" : `${radius} px`}.`, notes.saw(`Corners of ${radii.slice(0, 6).join(", ")} px`, where), { basis: "worked out", check: "Corners" });
  if (timeMs) notes.claim(`A change takes ${baseMs} ms.`, notes.saw(`${many(times.length, "transition")}, half of them ${timeMs} ms or longer`, where), { basis: "worked out", check: "Time" });
  notes.assume("The colours for good, late and wrong are ours. They were not looked for.", "Links and signs");
  notes.assume("Fonts are the ones that every computer has. A brand font needs a licence of your own.");
  if (ours.length) notes.assume(`Nobody saw a value for ${ours.join(", ")}, so seed.ts holds a sensible one.`);
  if (!sizes.length) notes.ask("How big is the text?", "No size was seen. Study the page itself, or a stylesheet that has sizes.");

  const nearest = (list: readonly number[]) => list.filter((one) => one <= 100).slice(0, 10);
  const spec: SystemSpec = {
    title: "Design system", seed,
    measured: { scheme, background: seed.background, text: seed.text, accent: seed.accent, sizes: sizes.filter(({ px, share }) => share >= 0.02 && px >= 11 && px <= base * ratio ** 5.6).slice(0, 8), spacing: ours.includes("unit") ? [] : nearest(inStep), radius: ours.includes("radius") ? null : radius, timeMs },
    ours, counts: { colours: tokens.colors.length, sizes: sizes.length, unreadable: unreadable.length },
  };
  return { spec: systemSpecSchema.parse(spec), findings: notes.close(), label, warnings };
}
