import * as z from "zod";
import { CLEAN_ROOM_NOTICE } from "./defaults.ts";
import { NAMED_EASINGS } from "./easing.ts";
import { controlName, cssValue, fontName, propertyName, roleName, tagName } from "./vocabulary.ts";

export const SCHEMA_VERSION = 2;

/** Local analysis ids double as folder names, so the shape is strict on purpose. */
export const idSchema = z.string().regex(/^[a-z0-9][a-z0-9-]{2,63}$/, "Expected lowercase letters, digits and dashes");

const hex = z.string().regex(/^#[0-9a-f]{6}$/i);
const px = z.number().finite().min(0).max(20000);
const ms = z.number().finite().min(0).max(600_000);
const share = z.number().min(0).max(1);

/** Text that comes from a page is only accepted once it is reduced to known words: see vocabulary.ts. */
const known = (longest: number, clean: (value: string) => string | null) => z.string().max(longest).refine((value) => clean(value) === value, "Expected known CSS or HTML words only");
const css = (longest: number) => known(longest, (value) => cssValue(value, longest));

export const rectSchema = z.object({
  x: z.number().finite(),
  y: z.number().finite(),
  width: px,
  height: z.number().finite().min(0).max(200_000),
});

export const springSchema = z.object({
  stiffness: z.number().min(1).max(5000),
  damping: z.number().min(0.1).max(500),
  mass: z.number().min(0.05).max(20),
});

export const bezierSchema = z.tuple([
  z.number().min(0).max(1),
  z.number().min(-3).max(4),
  z.number().min(0).max(1),
  z.number().min(-3).max(4),
]);

export const easingSchema = z.object({
  type: z.enum(["linear", "cubic-bezier", "spring"]),
  css: css(4000),
  bezier: bezierSchema.optional(),
  spring: springSchema.optional(),
  nearest: z.string().refine((name) => name === "spring" || name === "custom" || Object.hasOwn(NAMED_EASINGS, name), "Unknown curve"),
  overshoot: z.number().min(0).max(5),
  error: z.number().min(0).max(5),
  confidence: z.enum(["low", "medium", "high"]),
});

export const colorTokenSchema = z.object({
  hex,
  share,
  role: z.enum(["background", "surface", "text", "accent", "border", "other"]),
});

export const contrastSchema = z.object({
  foreground: hex,
  background: hex,
  ratio: z.number().min(1).max(21),
  level: z.enum(["fail", "AA-large", "AA", "AAA"]),
});

export const typeTokenSchema = z.object({
  family: known(80, fontName),
  size: px,
  weight: z.number().min(1).max(1000),
  lineHeight: z.number().min(0).max(10),
  letterSpacing: z.number().min(-50).max(200),
  share,
});

export const tokensSchema = z.object({
  colors: z.array(colorTokenSchema).max(24),
  contrast: z.array(contrastSchema).max(24),
  typography: z.array(typeTokenSchema).max(16),
  spacing: z.array(px).max(24),
  radii: z.array(px).max(16),
  borders: z.array(css(80)).max(12),
  shadows: z.array(css(240)).max(12),
  breakpoints: z.array(px).max(24),
});

export const sectionKindSchema = z.enum(["nav", "hero", "grid", "split", "list", "form", "media", "text", "footer", "block"]);

export const sectionSchema = z.object({
  kind: sectionKindSchema,
  tag: known(40, tagName),
  role: known(40, roleName).nullable(),
  rect: rectSchema,
  layout: z.enum(["row", "column", "grid", "single"]),
  columns: z.number().int().min(1).max(24),
  items: z.number().int().min(0).max(2000),
  align: z.enum(["start", "center", "end"]),
  gap: px,
  /** How much text there is, never the text itself. */
  textLength: z.number().int().min(0).max(5_000_000),
  headings: z.number().int().min(0).max(2000),
  controls: z.number().int().min(0).max(5000),
  media: z.number().int().min(0).max(5000),
});

/** What is compared when a control is hovered or focused. */
export const LOOK = ["color", "background", "border", "shadow", "opacity", "transform", "translate", "scale", "outline", "underline", "radius", "filter"] as const;

/** "button 2", "section 3": what it is, and which one. */
const partName = known(60, (value) => { const [, name = "", count = ""] = /^([a-z0-9]+) (\d{1,3})$/.exec(value) ?? []; return `${controlName(name)} ${count}`; });

export const stateChangeSchema = z.object({
  /** "button 2" is the second kind of button that was tried. */
  target: partName,
  trigger: z.enum(["hover", "focus", "focus-visible", "active", "checked", "expanded"]),
  changes: z.array(z.object({ property: z.enum(LOOK), from: css(200), to: css(200) })).max(20),
});

export const transitionSchema = z.object({
  trigger: z.enum(["hover or focus", "state change", "open", "close", "on load", "loops"]),
  properties: z.array(known(60, propertyName)).max(20),
  durationMs: ms,
  delayMs: z.number().finite().min(-600_000).max(600_000),
  easing: css(2000),
  count: z.number().int().min(1).max(10_000),
});

export const phaseSchema = z.object({
  name: z.enum(["anticipation", "enter", "hold", "overshoot", "settle", "exit"]),
  startMs: ms,
  endMs: ms,
});

const confidence = z.enum(["low", "medium", "high"]);
const progress = z.number().min(-5).max(6);
/** From the resting position, in source pixels, scale and opacity units. */
const offsetSchema = z.object({ x: z.number().finite(), y: z.number().finite(), scale: z.number().min(0).max(50), opacity: share });

/** The shape of one movement, and the two usual ways of writing it. */
export const curveSchema = z.object({
  /** t: a part followed in a recording. m: a row of `transitions`. k: keyframes of a page. c: the component itself. */
  of: z.string().regex(/^[tmkc]\d{1,3}$/),
  source: z.enum(["frames", "transition", "keyframes", "written"]),
  role: z.enum(["enter", "exit"]),
  startMs: ms,
  durationMs: ms,
  /** Progress at equal steps in time. 0 is the start, 1 the destination. */
  points: z.array(progress).min(2).max(65),
  overshoot: z.number().min(0).max(5),
  /** Highest speed as a multiple of the average speed. */
  peakSpeed: z.number().min(0).max(100),
  peakAtMs: ms,
  phases: z.array(phaseSchema).max(6),
  bezier: z.object({ value: bezierSchema, error: z.number().min(0).max(10), confidence }),
  spring: z.object({ value: springSchema, error: z.number().min(0).max(10), confidence }),
  /** The one to use. "points" means that neither is close enough. */
  best: z.enum(["bezier", "spring", "points"]),
  trusted: z.boolean(),
  /** Offset at the start, when the page said it. */
  from: offsetSchema.nullable(),
});

export const symmetrySchema = z.object({
  enterMs: ms,
  exitMs: ms,
  timing: z.enum(["same", "exit is faster", "exit is slower"]),
  curve: z.enum(["same", "reversed", "different"]),
});

export const trackSchema = z.object({
  id: z.string().regex(/^t\d{1,3}$/),
  kind: z.enum(["translate", "scale", "fade", "complex"]),
  startMs: ms,
  endMs: ms,
  rect: rectSchema,
  from: offsetSchema,
  easing: easingSchema,
  /** Peak speed as a multiple of the average speed: 1 is constant, 2 or more is a strong ease. */
  peakVelocity: z.number().min(0).max(100),
});

export const storyboardFrameSchema = z.object({
  timeMs: ms,
  phase: z.string().max(20),
  note: z.string().max(200),
  frame: z.string().max(120).optional(),
});

export const motionSchema = z.object({
  totalMs: ms,
  transitions: z.array(transitionSchema).max(40),
  phases: z.array(phaseSchema).max(40),
  tracks: z.array(trackSchema).max(24),
  /** The most telling one first. */
  curves: z.array(curveSchema).max(12),
  symmetry: symmetrySchema.nullable(),
  staggerMs: ms.nullable(),
  storyboard: z.array(storyboardFrameSchema).max(24),
});

const stateId = z.string().regex(/^(?:start|scroll-(?:0|25|50|75|100)|[a-z0-9]+-\d{1,3}-(?:hover|focus-visible|open))$/);
export const SCROLL_STEPS = [0, 25, 50, 75, 100] as const;

export const viewportSchema = z.object({
  name: z.enum(["desktop", "mobile"]),
  width: px,
  height: px,
  /** How far the content sticks out on the side, in pixels. More than 0 makes the page slide sideways. */
  overflow: px,
  scrollHeight: z.number().min(0).max(5_000_000),
  sections: z.array(z.object({ kind: sectionKindSchema, columns: z.number().int().min(1).max(24), rect: rectSchema })).max(60),
});

export const scrollEffectSchema = z.object({
  target: partName,
  effect: z.enum(["sticky", "fixed", "parallax", "reveal", "scroll-linked"]),
  /** Part of the scroll where it happens, in percent. */
  from: z.number().min(0).max(100),
  to: z.number().min(0).max(100),
  /** For a parallax: 1 follows the page, 0 stays put, more than 1 runs ahead. */
  speed: z.number().min(-20).max(20).nullable(),
  changes: z.array(z.enum(["position", "opacity", "scale", "rotation"])).max(4),
  /** True when the page uses CSS scroll-driven animations, false when a script does the work. */
  native: z.boolean(),
});

/** The states a page or a part can be in, and how it goes from one to the next. Saved as states.json too. */
export const graphSchema = z.object({
  viewports: z.array(viewportSchema).max(2),
  nodes: z.array(z.object({ id: stateId, kind: z.enum(["start", "hover", "focus-visible", "open", "scroll"]), target: partName.nullable(), /** Where the control is on the page. */ rect: rectSchema.nullable() })).max(80),
  edges: z.array(z.object({
    from: stateId,
    to: stateId,
    trigger: z.enum(["pointer over", "pointer out", "Tab", "blur", "click", "Escape", "scroll"]),
    durationMs: ms,
    easing: css(2000).nullable(),
    changes: z.array(z.union([z.enum(LOOK), z.enum(["position", "opacity", "scale", "rotation", "content"])])).max(20),
  })).max(200),
  opened: z.array(z.object({
    target: partName,
    shows: z.enum(["menu", "dialog", "list", "tab panel", "details", "panel"]),
    /** Where it appears, seen from the control. */
    side: z.enum(["above", "below", "left", "right", "over"]),
    width: px,
    height: px,
    closes: z.enum(["Escape", "click", "stays open"]),
  })).max(12),
  scroll: z.object({ distance: z.number().min(0).max(5_000_000), effects: z.array(scrollEffectSchema).max(40) }).nullable(),
});

const many = z.number().int().min(0).max(100_000);

/** What was measured about accessibility. Automatic checks find some problems, never all of them. */
export const accessibilitySchema = z.object({
  contrast: z.object({
    checked: many,
    /** Text above a picture or a gradient: a number would be a guess. */
    unknown: many,
    passAA: many,
    passAAA: many,
    /** Worst first. */
    pairs: z.array(contrastSchema.extend({ large: z.boolean(), passes: z.boolean(), count: many })).max(24),
  }),
  targets: z.object({
    viewport: z.enum(["desktop", "mobile"]),
    checked: many,
    /** 44 px or more on both sides, 24 to 44 px, and less than 24 px, the least WCAG 2.2 AA accepts. */
    comfortable: many,
    acceptable: many,
    tooSmall: many,
    /** Links inside a sentence, which the rule leaves out. */
    inText: many,
    smallest: z.array(z.object({ target: partName, width: px, height: px })).max(8),
  }),
  keyboard: z.object({
    /** Real presses of the Tab key. */
    pressed: many,
    reached: many,
    visibleFocus: many,
    /** Times the focus went back up the page. */
    jumps: many,
    trapped: z.boolean(),
    /** Things that look clickable to a script but that a keyboard cannot reach. */
    unreachable: many,
    positiveTabindex: many,
  }),
  names: z.object({ controls: many, missing: many, images: many, imagesWithoutAlt: many }),
  structure: z.object({ lang: z.boolean(), main: many, nav: many, h1: many, headings: many, skippedLevels: many }),
  reducedMotion: z.object({
    /** The page has a rule for people who ask for less motion. */
    declared: z.boolean(),
    movingBefore: many,
    movingAfter: many,
    result: z.enum(["nothing moves", "respected", "partly", "ignored"]),
  }),
});

export const patternIdSchema = z.enum([
  "pill-navigation",
  "spring-drawer",
  "tilt-card",
  "tab-morph",
  "citation-bar",
  "stagger-reveal",
  "command-palette",
  "voice-glow",
  "segmented-control",
  "scroll-story",
  "mosaic-reveal",
  "approval-gate",
  "layout",
  "reveal",
]);

export const sourceSchema = z.object({
  type: z.enum(["url", "image", "video"]),
  /** Host name for a page, file name for a local file. Dropped when publishing. */
  label: z.string().max(200),
  location: z.string().max(4000).optional(),
  width: px,
  height: px,
});

export const analysisSchema = z.object({
  schemaVersion: z.literal(SCHEMA_VERSION),
  id: idSchema,
  createdAt: z.iso.datetime(),
  notice: z.literal(CLEAN_ROOM_NOTICE),
  source: sourceSchema,
  /** "degraded" means an optional local tool was missing. `warnings` says which. */
  mode: z.enum(["full", "degraded"]),
  warnings: z.array(z.string().max(400)).max(30),
  sections: z.array(sectionSchema).max(60),
  tokens: tokensSchema,
  states: z.array(stateChangeSchema).max(60),
  motion: motionSchema,
  graph: graphSchema.nullable(),
  accessibility: accessibilitySchema.nullable(),
  pattern: z.object({ id: patternIdSchema, confidence: z.enum(["low", "medium", "high"]), reason: z.string().max(200) }),
});

export const targetSchema = z.enum(["react-tailwind", "css", "motion", "gsap", "vue", "svelte", "single-file-html", "tokens-json"]);
export const TARGETS = targetSchema.options;

export const specTokensSchema = z.object({
  background: hex,
  surface: hex,
  raised: hex,
  border: z.string().max(60).regex(/^(#[0-9a-f]{6}|rgba?\([\d.,%\s/]+\))$/i),
  text: hex,
  muted: hex,
  accent: hex,
  accentText: hex,
  radius: z.number().min(0).max(999),
  padding: z.number().min(0).max(200),
  gap: z.number().min(0).max(200),
  fontSize: z.number().min(8).max(200),
});

export const specMotionSchema = z.object({
  durationMs: z.number().min(0).max(20_000),
  exitMs: z.number().min(0).max(20_000),
  delayMs: z.number().min(0).max(20_000),
  staggerMs: z.number().min(0).max(5000),
  bezier: bezierSchema,
  spring: springSchema.nullable(),
  /** A measured shape that no bezier or spring can follow, at equal steps in time. */
  points: z.array(z.number().min(-2).max(3)).min(5).max(41).nullable(),
  exitBezier: bezierSchema,
  from: z.object({
    x: z.number().min(-4000).max(4000),
    y: z.number().min(-4000).max(4000),
    scale: z.number().min(0).max(20),
    opacity: share,
  }),
});

export const specSchema = z.object({
  pattern: patternIdSchema,
  name: z.string().regex(/^[A-Z][A-Za-z0-9]{1,48}$/),
  tokens: specTokensSchema,
  motion: specMotionSchema,
  /** Only used by the "layout" pattern. */
  sections: z.array(z.object({
    kind: sectionKindSchema,
    columns: z.number().int().min(1).max(12),
    items: z.number().int().min(0).max(24),
    align: z.enum(["start", "center", "end"]),
  })).max(16),
  /** Only used by the "reveal" pattern. */
  items: z.number().int().min(1).max(12),
});

/** What `clonelab verify` found in a reconstruction. Every point comes from something that was measured. */
export const verifySchema = z.object({
  id: z.string().max(80),
  score: z.number().int().min(0).max(100),
  /** What the behaviour was compared with: the measured original, or the numbers the code was generated from. */
  comparedWith: z.enum(["source", "spec"]),
  file: z.string().max(300),
  categories: z.array(z.object({
    /** The four of an interface are structure, technique, accessibility and behaviour. Each lab names its own. */
    id: z.string().regex(/^[a-z]{2,20}$/),
    label: z.string().max(40),
    /** Null when nothing in this part could be tried. The other parts then share its 25 points. */
    score: z.number().min(0).max(25).nullable(),
    checks: z.array(z.object({
      name: z.string().max(80),
      /** "skipped" when there is nothing to judge. Its points are shared among the others. */
      status: z.enum(["pass", "partly", "fail", "skipped"]),
      detail: z.string().max(400),
      points: z.number().min(0).max(25),
      outOf: z.number().min(0).max(25),
    })).max(12),
  })).length(4),
  /** The most valuable first. Each one says what to change, with numbers. */
  improvements: z.array(z.object({ points: z.number().min(0).max(100), problem: z.string().max(400), fix: z.string().max(400) })).max(12),
});

export type VerifyResult = z.infer<typeof verifySchema>;
export type Rect = z.infer<typeof rectSchema>;
export type Spring = z.infer<typeof springSchema>;
export type Bezier = z.infer<typeof bezierSchema>;
export type EasingEstimate = z.infer<typeof easingSchema>;
export type ColorToken = z.infer<typeof colorTokenSchema>;
export type Contrast = z.infer<typeof contrastSchema>;
export type TypeToken = z.infer<typeof typeTokenSchema>;
export type Tokens = z.infer<typeof tokensSchema>;
export type Section = z.infer<typeof sectionSchema>;
export type SectionKind = z.infer<typeof sectionKindSchema>;
export type StateChange = z.infer<typeof stateChangeSchema>;
export type Transition = z.infer<typeof transitionSchema>;
export type Phase = z.infer<typeof phaseSchema>;
export type Curve = z.infer<typeof curveSchema>;
export type Symmetry = z.infer<typeof symmetrySchema>;
export type Track = z.infer<typeof trackSchema>;
export type StoryboardFrame = z.infer<typeof storyboardFrameSchema>;
export type MotionAnalysis = z.infer<typeof motionSchema>;
export type Viewport = z.infer<typeof viewportSchema>;
export type ScrollEffect = z.infer<typeof scrollEffectSchema>;
export type StateGraph = z.infer<typeof graphSchema>;
export type Accessibility = z.infer<typeof accessibilitySchema>;
export type PatternId = z.infer<typeof patternIdSchema>;
export type Analysis = z.infer<typeof analysisSchema>;
export type Target = z.infer<typeof targetSchema>;
export type SpecTokens = z.infer<typeof specTokensSchema>;
export type SpecMotion = z.infer<typeof specMotionSchema>;
export type ComponentSpec = z.infer<typeof specSchema>;

export const emptyMotion = (): MotionAnalysis => ({
  totalMs: 0,
  transitions: [],
  phases: [],
  tracks: [],
  curves: [],
  symmetry: null,
  staggerMs: null,
  storyboard: [],
});

export const emptyTokens = (): Tokens => ({
  colors: [],
  contrast: [],
  typography: [],
  spacing: [],
  radii: [],
  borders: [],
  shadows: [],
  breakpoints: [],
});
