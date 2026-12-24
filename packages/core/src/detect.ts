import type { Analysis, MotionAnalysis, Section, StateChange, StateGraph, Tokens } from "./schema.ts";

interface Evidence { sections: Section[]; tokens: Tokens; states: StateChange[]; motion: MotionAnalysis; roles?: string[]; scroll?: StateGraph["scroll"]; /** Size of the recording. */ frame?: { width: number; height: number } }

/** Picks the closest built-in pattern. It is a starting point the agent can override. */
export function detectPattern(type: Analysis["source"]["type"], { sections, motion, roles = [], scroll = null, frame }: Evidence): Analysis["pattern"] {
  const has = (role: string) => roles.includes(role);

  if (type === "video") {
    if (motion.staggerMs) return { id: "reveal", confidence: "high", reason: `Several parts start ${Math.round(motion.staggerMs)} ms apart.` };
    const [only] = motion.tracks;
    const sheet = frame && only && motion.tracks.every(({ rect }) => rect.y === only.rect.y) && only.kind === "translate" && only.from.x === 0 && only.from.y > only.rect.height * 0.6
      && only.rect.y + only.rect.height >= frame.height - 2 && only.rect.width >= frame.width * 0.3;
    if (sheet) return { id: "spring-drawer", confidence: "medium", reason: "One wide part comes out of the bottom edge." };
    if (motion.tracks.length) return { id: "reveal", confidence: "medium", reason: "One moving part, rebuilt as a timed reveal." };
    return { id: "reveal", confidence: "low", reason: "No clear movement was found in this recording." };
  }

  if (has("tablist")) return { id: "tab-morph", confidence: "high", reason: "The selection contains a tab list." };
  if (has("combobox") && has("dialog")) return { id: "command-palette", confidence: "high", reason: "The selection contains a search field in a dialog." };
  if (sections.length === 1 && has("radiogroup")) return { id: "segmented-control", confidence: "medium", reason: "The selection contains a group of choices." };
  if (has("dialog")) return { id: "spring-drawer", confidence: "medium", reason: "The selection contains a dialog." };
  const only = sections[0];
  if (sections.length === 1 && only?.kind === "nav" && only.controls >= 3) {
    return { id: "pill-navigation", confidence: "medium", reason: "The selection is a single row of links." };
  }
  const linked = scroll?.effects.filter(({ effect }) => effect === "scroll-linked" || effect === "parallax") ?? [];
  if (sections.length === 1 && linked.length && scroll?.effects.some(({ effect }) => effect === "sticky")) {
    return { id: "scroll-story", confidence: "medium", reason: "Something stays in place while the scroll moves its parts." };
  }
  return { id: "layout", confidence: sections.length > 1 ? "medium" : "low", reason: "No specific interaction was recognised, so the layout itself is rebuilt." };
}
