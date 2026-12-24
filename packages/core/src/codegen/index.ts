import type { ComponentSpec, PatternId, Target } from "../schema.ts";
import { specSchema, TARGETS } from "../schema.ts";
import { type Licence, TARGET_INFO } from "../targets.ts";
import { approvalGate } from "./approval-gate.ts";
import { citationBar } from "./citation-bar.ts";
import { commandPalette } from "./command-palette.ts";
import { demoPage } from "./demo.ts";
import { layout } from "./layout.ts";
import { mosaicReveal } from "./mosaic-reveal.ts";
import { pillNavigation } from "./pill-navigation.ts";
import { reveal } from "./reveal.ts";
import { scrollStory } from "./scroll-story.ts";
import { segmentedControl } from "./segmented-control.ts";
import { svelteFile, vueFile } from "./sfc.ts";
import type { GeneratedFile, Pattern } from "./shared.ts";
import { htmlPage, kebab, withCurve } from "./shared.ts";
import { springDrawer } from "./spring-drawer.ts";
import { staggerReveal } from "./stagger-reveal.ts";
import { tabMorph } from "./tab-morph.ts";
import { tiltCard } from "./tilt-card.ts";
import { tokensCss, tokensJson } from "./tokens.ts";
import { voiceGlow } from "./voice-glow.ts";

export const PATTERNS: Record<PatternId, Pattern> = {
  "pill-navigation": pillNavigation,
  "spring-drawer": springDrawer,
  "tilt-card": tiltCard,
  "tab-morph": tabMorph,
  "citation-bar": citationBar,
  "stagger-reveal": staggerReveal,
  "command-palette": commandPalette,
  "voice-glow": voiceGlow,
  "segmented-control": segmentedControl,
  "scroll-story": scrollStory,
  "mosaic-reveal": mosaicReveal,
  "approval-gate": approvalGate,
  layout,
  reveal,
};

export interface GeneratedCode {
  target: Target;
  files: GeneratedFile[];
  /** npm packages the code imports. */
  dependencies: string[];
  licence: Licence;
  notes: string[];
}

export const TARGET_LABELS = Object.fromEntries(TARGETS.map((target) => [target, TARGET_INFO[target].label])) as Record<Target, string>;

const DEPENDENCIES: Record<Target, string[]> = {
  css: [],
  "react-tailwind": ["react"],
  motion: ["react", "motion"],
  gsap: ["react", "gsap", "@gsap/react"],
  vue: ["vue"],
  svelte: ["svelte"],
  "single-file-html": [],
  "tokens-json": [],
};

function filesFor(spec: ComponentSpec, target: Target): GeneratedFile[] {
  const pattern = PATTERNS[spec.pattern];
  const file = kebab(spec.name);
  switch (target) {
    case "css":
      return [{ path: `${file}.html`, language: "html", content: htmlPage(spec, pattern.title, pattern.parts(spec)) }];
    case "single-file-html":
      return [{ path: `${file}-demo.html`, language: "html", content: demoPage(spec, pattern, pattern.parts(spec)) }];
    case "vue":
      return [{ path: `${spec.name}.vue`, language: "vue", content: vueFile(spec, pattern.parts(spec)) }];
    case "svelte":
      return [{ path: `${spec.name}.svelte`, language: "svelte", content: svelteFile(spec, pattern.parts(spec)) }];
    case "tokens-json":
      return [
        { path: `${file}.tokens.json`, language: "json", content: tokensJson(spec) },
        { path: `${file}.tokens.css`, language: "css", content: tokensCss(spec) },
      ];
    default:
      return [{ path: `${spec.name}.tsx`, language: "tsx", content: withCurve(pattern.render[target](spec), spec) }];
  }
}

export function generateCode(input: ComponentSpec, target: Target): GeneratedCode {
  const spec = specSchema.parse(input);
  const { needs, licence } = TARGET_INFO[target];
  return { target, files: filesFor(spec, target), dependencies: DEPENDENCIES[target], licence, notes: [needs, `Licence: ${licence.note}${licence.name === "MIT" ? "" : ` ${licence.url}`}`] };
}

export { CLOCK, playFunction } from "./demo.ts";
export { headerFor, HEADER_LINES, kebab } from "./shared.ts";
export type { GeneratedFile } from "./shared.ts";
