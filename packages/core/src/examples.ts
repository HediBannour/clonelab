import type { ComponentSpec, PatternId } from "./schema.ts";
import { DEFAULT_TOKENS } from "./defaults.ts";

export interface Breakdown {
  trigger: string;
  anchored: string;
  moves: string;
  states: string;
  /** Why the movement is built this way: the part worth learning from. */
  principle: string;
}

export interface Example {
  slug: PatternId;
  title: string;
  summary: string;
  /** The kind of input that suits this sort of analysis best. */
  input: "url" | "screenshot" | "motion";
  spec: ComponentSpec;
  breakdown: Breakdown;
  /** How to replay it, in a few words. */
  hint: string;
  /** What a page can sample to measure the running component. */
  probe: { selector: string; property: "clip" | "translate-x" | "translate-y" | "height" | "rotate-y" | "scale" | "opacity"; label: string };
}

const tokens = DEFAULT_TOKENS;
const still = { x: 0, y: 0, scale: 1, opacity: 1 };
/** What every example shares unless it says otherwise. Leaving is short and speeds up: nobody waits for an exit. */
const calm = { delayMs: 0, staggerMs: 0, points: null, exitBezier: [0.4, 0, 1, 1] as [number, number, number, number], from: still };

/** Twelve original components, written for CloneLab. They are examples, not copies of a product. */
export const EXAMPLES: Example[] = [
  {
    slug: "pill-navigation",
    title: "Pill navigation",
    summary: "A pill glides to the link you point at, then returns to the current page.",
    input: "url",
    hint: "Point at a link, or press Tab",
    spec: {
      pattern: "pill-navigation",
      name: "PillNavigation",
      tokens: { ...tokens, padding: 16 },
      motion: { ...calm, durationMs: 420, exitMs: 260, bezier: [0.16, 1, 0.3, 1], spring: { stiffness: 420, damping: 30, mass: 1 } },
      sections: [],
      items: 1,
    },
    breakdown: {
      trigger: "Pointer or keyboard focus on a link. A click makes it the current page.",
      anchored: "The labels. They never move, so the row stays readable while the pill travels.",
      moves: "One clip on a second, dark copy of the labels. Position and width change together.",
      states: "Rest, preview, current, keyboard focus.",
      principle: "Clipping a coloured copy flips the text colour exactly at the pill's edge, which a colour fade cannot do.",
    },
    probe: { selector: ".pill-layer", property: "clip", label: "Pill position" },
  },
  {
    slug: "spring-drawer",
    title: "Spring drawer",
    summary: "A sheet springs up from the bottom edge and leaves faster than it came.",
    input: "motion",
    hint: "Press the button, then Escape",
    spec: {
      pattern: "spring-drawer",
      name: "SpringDrawer",
      tokens: { ...tokens },
      motion: { ...calm, durationMs: 480, exitMs: 220, bezier: [0.16, 1, 0.3, 1], spring: { stiffness: 260, damping: 23, mass: 1 }, from: { ...still, y: 260 } },
      sections: [],
      items: 1,
    },
    breakdown: {
      trigger: "A button. Escape, the close button or a press outside dismisses it.",
      anchored: "The page behind. It dims but does not shift.",
      moves: "The sheet, on the vertical axis only, and the opacity of the backdrop.",
      states: "Closed, opening, open, closing.",
      principle: "Opening may be playful because the person is waiting to see something. Closing is short and has no bounce: they are already done.",
    },
    probe: { selector: ".drawer", property: "translate-y", label: "Sheet height" },
  },
  {
    slug: "tilt-card",
    title: "Specular tilt card",
    summary: "A card leans towards the pointer while a reflection slides across it.",
    input: "motion",
    hint: "Move the pointer across the card",
    spec: {
      pattern: "tilt-card",
      name: "SpecularTiltCard",
      tokens: { ...tokens },
      motion: { ...calm, durationMs: 700, exitMs: 260, bezier: [0.16, 1, 0.3, 1], spring: { stiffness: 180, damping: 13, mass: 1 } },
      sections: [],
      items: 1,
    },
    breakdown: {
      trigger: "Pointer position over the card, or keyboard focus inside it. Touch is ignored: a finger is scrolling.",
      anchored: "The centre of the card and the invisible box that listens to the pointer.",
      moves: "Two rotations, 10 degrees at most, and the point where the light lands.",
      states: "Rest, following, released, keyboard focus.",
      principle: "It follows with almost no delay, then lets go on a loose spring. The weight is felt in the release.",
    },
    probe: { selector: ".tilt-card", property: "rotate-y", label: "Rotation" },
  },
  {
    slug: "tab-morph",
    title: "Smooth tab morph",
    summary: "The card resizes to fit each tab while the content slides the way you are going.",
    input: "url",
    hint: "Pick a tab, or use the arrow keys",
    spec: {
      pattern: "tab-morph",
      name: "SmoothTabMorph",
      tokens: { ...tokens, padding: 16 },
      motion: { ...calm, durationMs: 380, exitMs: 180, bezier: [0.22, 1, 0.36, 1], spring: null, from: { ...still, x: 24, opacity: 0 } },
      sections: [],
      items: 1,
    },
    breakdown: {
      trigger: "A press on a tab, or the arrow, Home and End keys.",
      anchored: "The tab row and the top edge of the card.",
      moves: "The underline, the height of the card, and 24 px of the content.",
      states: "Selected, unselected, keyboard focus.",
      principle: "Content enters from the side its tab is on, so the direction tells you where you are in the row.",
    },
    probe: { selector: ".tab-panels", property: "height", label: "Card height" },
  },
  {
    slug: "citation-bar",
    title: "Streaming citation bar",
    summary: "An answer arrives word by word, and each source lands as its sentence ends.",
    input: "screenshot",
    hint: "Point at a number or a source",
    spec: {
      pattern: "citation-bar",
      name: "StreamingCitationBar",
      tokens: { ...tokens },
      motion: { ...calm, durationMs: 420, exitMs: 200, staggerMs: 55, bezier: [0.16, 1, 0.3, 1], spring: { stiffness: 500, damping: 28, mass: 1 }, from: { x: -12, y: 0, scale: 1, opacity: 0 } },
      sections: [],
      items: 1,
    },
    breakdown: {
      trigger: "Plays when the answer appears. Pointing at a number or a source links the two.",
      anchored: "Every line of text. Its space is reserved, so nothing jumps while words arrive.",
      moves: "Opacity and blur for words. Numbers pop, sources slide in 12 px.",
      states: "Streaming, complete, linked.",
      principle: "The full answer is in the page from the start. Only its appearance is staged, so a screen reader never waits.",
    },
    probe: { selector: ".sources li:last-child", property: "opacity", label: "Last source" },
  },
  {
    slug: "stagger-reveal",
    title: "Stagger hero reveal",
    summary: "A headline rises word by word from behind its own baseline, then the rest settles.",
    input: "motion",
    hint: "Plays once, on load",
    spec: {
      pattern: "stagger-reveal",
      name: "StaggerHeroReveal",
      tokens: { ...tokens, fontSize: 16 },
      motion: { ...calm, durationMs: 900, exitMs: 300, staggerMs: 55, bezier: [0.16, 1, 0.3, 1], spring: null, from: { x: 0, y: 60, scale: 1, opacity: 1 } },
      sections: [],
      items: 1,
    },
    breakdown: {
      trigger: "Page load, once.",
      anchored: "The baseline of each line. The layout is final from the first frame.",
      moves: "Each word, up by its own height, 55 ms after the one before.",
      states: "Hidden, revealed.",
      principle: "The mask hides the start, so words need no fade and stay sharp all the way.",
    },
    probe: { selector: ".hero p", property: "opacity", label: "Paragraph" },
  },
  {
    slug: "command-palette",
    title: "Command palette",
    summary: "One highlight glides between the results while you type, arrow or point.",
    input: "motion",
    hint: "Press the button or Ctrl K, then the arrow keys",
    spec: {
      pattern: "command-palette",
      name: "CommandPalette",
      tokens: { ...tokens },
      motion: { ...calm, durationMs: 320, exitMs: 120, bezier: [0.2, 1, 0.3, 1], spring: { stiffness: 620, damping: 44, mass: 1 }, from: { ...still, y: -8, scale: 0.97, opacity: 0 } },
      sections: [],
      items: 1,
    },
    breakdown: {
      trigger: "The button, or Ctrl K from anywhere. Typing filters, arrows choose, Enter runs, Escape closes.",
      anchored: "The rows and the search field. They never move, so the eye can read while the highlight travels.",
      moves: "One highlight, on the vertical axis. The panel itself arrives from 8 px above, almost at full size.",
      states: "Closed, open, filtered, empty, done.",
      principle: "It opens hundreds of times a day, so it has to feel instant: a stiff spring for the highlight and an exit of a tenth of a second.",
    },
    probe: { selector: ".palette-mark", property: "translate-y", label: "Highlight position" },
  },
  {
    slug: "voice-glow",
    title: "Smooth voice glow",
    summary: "Light breathes around a microphone, quick to rise and slow to fall, like a voice.",
    input: "motion",
    hint: "Press the microphone. The voice is invented, nothing is recorded",
    spec: {
      pattern: "voice-glow",
      name: "SmoothVoiceGlow",
      tokens: { ...tokens },
      motion: { ...calm, durationMs: 540, exitMs: 150, bezier: [0.16, 1, 0.3, 1], spring: { stiffness: 380, damping: 18, mass: 1 }, from: { ...still, scale: 0.9 } },
      sections: [],
      items: 1,
    },
    breakdown: {
      trigger: "A press on the microphone, then the level of the voice, 60 times a second.",
      anchored: "The button. The light moves around it, so the target never runs away from the pointer.",
      moves: "The size and the light of three rings. Each one follows the ring inside it, a little later.",
      states: "Off, listening, silent between two sentences.",
      principle: "Raw sound levels flicker. Rising in 50 ms and falling in 180 ms keeps every syllable and removes the noise.",
    },
    probe: { selector: ".voice-mic", property: "scale", label: "Button size" },
  },
  {
    slug: "segmented-control",
    title: "Fluid segmented control",
    summary: "The thumb stretches towards your choice, then pulls its other edge in.",
    input: "url",
    hint: "Pick another option, or use the arrow keys",
    spec: {
      pattern: "segmented-control",
      name: "FluidSegmentedControl",
      tokens: { ...tokens, radius: 14 },
      motion: { ...calm, durationMs: 420, exitMs: 220, bezier: [0.3, 1.2, 0.4, 1], spring: { stiffness: 340, damping: 27, mass: 1 } },
      sections: [],
      items: 1,
    },
    breakdown: {
      trigger: "A press on an option, or the arrow keys. They are ordinary radio buttons.",
      anchored: "The labels and the track.",
      moves: "The two edges of one clip, each on its own clock. The front edge takes 55 % of the time of the back edge.",
      states: "Chosen, not chosen, keyboard focus.",
      principle: "Two edges with two durations look like one soft object. Scaling a rectangle would bend its corners instead.",
    },
    probe: { selector: ".segments-thumb", property: "clip", label: "Back edge" },
  },
  {
    slug: "scroll-story",
    title: "Scroll-linked story",
    summary: "A boat crosses as you scroll. Stop, and it stops. Go back, and it sails back.",
    input: "url",
    hint: "Scroll inside the card",
    spec: {
      pattern: "scroll-story",
      name: "ScrollLinkedStory",
      tokens: { ...tokens },
      motion: { ...calm, durationMs: 450, exitMs: 200, bezier: [0.16, 1, 0.3, 1], spring: null },
      sections: [],
      items: 1,
    },
    breakdown: {
      trigger: "Scrolling, in both directions. The frame can be focused, so the arrow keys work too.",
      anchored: "The scene. It stays at the top while the steps pass under it.",
      moves: "The boat, the line behind it, the water and the moon. All four read the same number.",
      states: "Four steps, and every point between two of them.",
      principle: "The reader holds the timeline. A short delay of 90 ms hides the jumps of a mouse wheel without ever feeling late.",
    },
    probe: { selector: ".story-rail", property: "translate-x", label: "Position of the boat" },
  },
  {
    slug: "mosaic-reveal",
    title: "Mosaic image reveal",
    summary: "A picture assembles from forty pieces, from the middle outwards.",
    input: "motion",
    hint: "Plays once, on load",
    spec: {
      pattern: "mosaic-reveal",
      name: "MosaicImageReveal",
      tokens: { ...tokens },
      motion: { ...calm, durationMs: 620, exitMs: 260, staggerMs: 60, bezier: [0.16, 1, 0.3, 1], spring: null, from: { ...still, scale: 0.5, opacity: 0 } },
      sections: [],
      items: 1,
    },
    breakdown: {
      trigger: "The picture is on the page. A button plays it again.",
      anchored: "The frame and its proportions. The space is reserved, so nothing around it moves.",
      moves: "Forty pieces, each from half its size, in rings that start 60 ms apart.",
      states: "Hidden, assembling, whole.",
      principle: "A small fixed shuffle breaks the rings, so the eye sees a picture arrive and not a pattern. The real picture replaces the pieces at the end: no seams.",
    },
    probe: { selector: ".piece:nth-child(40)", property: "opacity", label: "Last corner" },
  },
  {
    slug: "approval-gate",
    title: "Approval gate",
    summary: "An agent waits at a gate. It opens after two presses, never after one.",
    input: "screenshot",
    hint: "Press Approve, then Confirm",
    spec: {
      pattern: "approval-gate",
      name: "ApprovalGate",
      tokens: { ...tokens },
      motion: { ...calm, durationMs: 560, exitMs: 240, bezier: [0.2, 1.1, 0.3, 1], spring: { stiffness: 210, damping: 20, mass: 1 } },
      sections: [],
      items: 1,
    },
    breakdown: {
      trigger: "Approve, then Confirm within 4 seconds. Decline needs one press only.",
      anchored: "The buttons. Their labels change but their size does not, so the second press lands where the first did.",
      moves: "The two halves of the gate, then the request, all the way through.",
      states: "Waiting, armed, approved, declined.",
      principle: "The doors open a crack after the first press: the person sees what the second one will do before they do it.",
    },
    probe: { selector: ".gate-rail", property: "translate-x", label: "Position of the request" },
  },
];

export const findExample = (slug: string) => EXAMPLES.find((example) => example.slug === slug);
