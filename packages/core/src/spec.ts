import { contrastRatio, parseColor, rgbToOklab, toHex, type Rgb } from "./color.ts";
import { pointsAt } from "./physics.ts";
import type { Analysis, Bezier, ComponentSpec, Curve, PatternId, SpecMotion, SpecTokens } from "./schema.ts";
import { specSchema } from "./schema.ts";
import { DEFAULT_TOKENS } from "./defaults.ts";

export const DEFAULT_MOTION: SpecMotion = {
  durationMs: 420,
  exitMs: 260,
  delayMs: 0,
  staggerMs: 60,
  bezier: [0.16, 1, 0.3, 1],
  spring: null,
  points: null,
  exitBezier: [0.4, 0, 1, 1],
  from: { x: 0, y: 24, scale: 1, opacity: 0 },
};

const clamp = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value));
/** The longest a rebuilt component may take, in milliseconds. */
const LONGEST = 20_000;
const median = (values: number[]) => [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)];
const rgb = (hex: string): Rgb => parseColor(hex) ?? { r: 0, g: 0, b: 0 };

/** Moves a colour towards black or white until it can be read on every ground it lies on. */
export function ensureContrast(hex: string, on: string | readonly string[], minimum = 4.5): string {
  const grounds = typeof on === "string" ? [on] : on;
  const worst = (ink: string) => Math.min(...grounds.map((ground) => contrastRatio(rgb(ink), rgb(ground))));
  if (worst(hex) >= minimum) return hex;
  const start = rgb(hex);
  const end = worst("#ffffff") > worst("#000000") ? 255 : 0;
  for (let i = 1; i <= 20; i++) {
    const k = i / 20;
    // Judged once it is written with whole numbers: rounding can lose the last hundredth.
    const mixed = toHex({ r: start.r + (end - start.r) * k, g: start.g + (end - start.g) * k, b: start.b + (end - start.b) * k });
    if (worst(mixed) >= minimum) return mixed;
  }
  return end === 255 ? "#ffffff" : "#000000";
}

const inkOf = (ground: string) => (contrastRatio(rgb("#ffffff"), rgb(ground)) > contrastRatio(rgb("#000000"), rgb(ground)) ? "#ffffff" : "#000000");
/** A panel is a little lighter than a dark page and a little darker than a light one. On a colour in between, it goes the way that keeps text readable. */
const shift = (hex: string, amount: number) => {
  const { r, g, b } = rgb(hex);
  const moved = (by: number) => toHex({ r: clamp(r + by, 0, 255), g: clamp(g + by, 0, 255), b: clamp(b + by, 0, 255) });
  const usual = rgbToOklab({ r, g, b })[0] < 0.5 ? amount : -amount;
  return contrastRatio(rgb(moved(usual)), rgb(inkOf(hex))) >= 4.6 ? moved(usual) : moved(-usual);
};

/**
 * Design tokens inspired by the measurements, never a copy of them: values land on a small scale,
 * and every text colour is corrected until it passes WCAG AA.
 */
export function tokensFromAnalysis({ tokens }: Pick<Analysis, "tokens">): SpecTokens {
  const by = (role: string) => tokens.colors.find((color) => color.role === role)?.hex;
  const background = by("background");
  if (!background) return DEFAULT_TOKENS;
  const surface = by("surface") ?? shift(background, 9);
  const raised = shift(surface, 10);
  // Text lies on the panels, and on the page as well unless the panels are its opposite, such as white cards on black.
  const grounds = [surface, raised, ...(inkOf(background) === inkOf(surface) ? [background] : [])];
  const text = ensureContrast(by("text") ?? "#808080", grounds, 7);
  // Corrected first: the text on it has to suit the colour that is written, not the one that was seen.
  const accent = ensureContrast(by("accent") ?? text, background, 3);
  const accentText = contrastRatio(rgb("#ffffff"), rgb(accent)) >= contrastRatio(rgb("#0b0b0d"), rgb(accent)) ? "#ffffff" : "#0b0b0d";
  const dark = rgbToOklab(rgb(background))[0] < 0.5;
  const radii = tokens.radii.filter((r) => r > 0 && r < 100);
  const padding = tokens.spacing.filter((s) => s >= 12 && s <= 48);
  const gaps = tokens.spacing.filter((s) => s >= 4 && s <= 32);
  const body = [...tokens.typography].sort((a, b) => b.share - a.share)[0];
  const even = (value: number) => Math.round(value / 2) * 2;
  return {
    background,
    surface,
    raised,
    border: dark ? "rgba(255, 255, 255, 0.1)" : "rgba(0, 0, 0, 0.12)",
    text,
    muted: ensureContrast(toHex({ r: (rgb(text).r * 3 + rgb(surface).r * 2) / 5, g: (rgb(text).g * 3 + rgb(surface).g * 2) / 5, b: (rgb(text).b * 3 + rgb(surface).b * 2) / 5 }), grounds),
    accent,
    accentText: ensureContrast(accentText, accent),
    radius: even(median(radii) ?? 12),
    padding: even(median(padding) ?? 20),
    gap: even(median(gaps) ?? 12),
    fontSize: clamp(Math.round(body?.size ?? 16), 13, 20),
  };
}

const inBounds = (bezier: Bezier) => bezier.map((value, i) => (i % 2 ? clamp(value, -3, 4) : clamp(value, 0, 1))) as Bezier;

/** The way a curve gets into the code: a spring, a cubic-bezier, or its own points when neither is close enough. */
function shapeOf(curve: Curve): Pick<SpecMotion, "bezier" | "spring" | "points"> {
  // A reading that cannot be trusted is worse than a good default.
  if (!curve.trusted) return { bezier: DEFAULT_MOTION.bezier, spring: null, points: null };
  const near = curve.bezier.error <= 0.08 ? inBounds(curve.bezier.value) : DEFAULT_MOTION.bezier;
  if (curve.best === "spring") return { bezier: near, spring: curve.spring.value, points: null };
  if (curve.best === "bezier") return { bezier: near, spring: null, points: null };
  const points = Array.from({ length: 21 }, (_, i) => clamp(Math.round(pointsAt(curve.points, i / 20) * 1000) / 1000, -2, 3));
  return { bezier: near, spring: null, points: [0, ...points.slice(1, -1), 1] };
}

export function motionFromAnalysis({ motion }: Pick<Analysis, "motion">): SpecMotion {
  const enter = motion.curves.find((curve) => curve.role === "enter");
  if (!enter) return DEFAULT_MOTION;
  const exit = motion.curves.find((curve) => curve.role === "exit");
  const track = motion.tracks.find(({ id }) => id === enter.of);
  const from = track?.from ?? enter.from;
  const durationMs = clamp(Math.round(enter.durationMs), 0, LONGEST) || DEFAULT_MOTION.durationMs;
  return {
    durationMs,
    exitMs: clamp(Math.round(exit?.durationMs ?? motion.symmetry?.exitMs ?? durationMs * 0.65), 0, LONGEST),
    delayMs: 0,
    staggerMs: clamp(Math.round(motion.staggerMs ?? (track ? 0 : DEFAULT_MOTION.staggerMs)), 0, 5000),
    ...shapeOf(enter),
    exitBezier: exit?.trusted && exit.bezier.error <= 0.05 ? inBounds(exit.bezier.value) : DEFAULT_MOTION.exitBezier,
    from: from
      ? {
          x: clamp(Math.round(from.x), -4000, 4000),
          y: clamp(Math.round(from.y), -4000, 4000),
          scale: clamp(Math.round(from.scale * 100) / 100, 0, 20),
          opacity: Math.round(from.opacity * 100) / 100,
        }
      : DEFAULT_MOTION.from,
  };
}

const NAMES: Record<PatternId, string> = {
  "pill-navigation": "PillNavigation",
  "spring-drawer": "SpringDrawer",
  "tilt-card": "SpecularTiltCard",
  "tab-morph": "SmoothTabMorph",
  "citation-bar": "StreamingCitationBar",
  "stagger-reveal": "StaggerHeroReveal",
  "command-palette": "CommandPalette",
  "voice-glow": "SmoothVoiceGlow",
  "segmented-control": "FluidSegmentedControl",
  "scroll-story": "ScrollLinkedStory",
  "mosaic-reveal": "MosaicImageReveal",
  "approval-gate": "ApprovalGate",
  layout: "PageLayout",
  reveal: "MotionReveal",
};

export const defaultName = (pattern: PatternId) => NAMES[pattern];

/** Bridges a measurement and the generators. `pattern` lets the caller overrule the detection. */
export function specFromAnalysis(analysis: Analysis, options: { pattern?: PatternId; name?: string } = {}): ComponentSpec {
  const pattern = options.pattern ?? analysis.pattern.id;
  const motion = motionFromAnalysis(analysis);
  return specSchema.parse({
    pattern,
    name: options.name ?? defaultName(pattern),
    tokens: tokensFromAnalysis(analysis),
    motion,
    sections: analysis.sections.slice(0, 12).map((section) => ({
      kind: section.kind,
      columns: clamp(section.columns, 1, 6),
      items: clamp(section.items, 0, 12),
      align: section.align,
    })),
    items: clamp(analysis.motion.tracks.length || 1, 1, 12),
  });
}
