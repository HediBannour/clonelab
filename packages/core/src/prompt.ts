import { describeMotion } from "./describe.ts";
import type { Breakdown } from "./examples.ts";
import type { ComponentSpec, Target } from "./schema.ts";
import { TARGET_LABELS } from "./codegen/index.ts";
import { TARGET_INFO } from "./targets.ts";

/** A prompt that rebuilds the component without CloneLab, in any agent. */
export function buildPrompt(title: string, spec: ComponentSpec, breakdown: Breakdown | null, target: Target): string {
  const { tokens: t, motion: m } = spec;
  const lines = [
    `Build an original "${title}" component in ${TARGET_LABELS[target]}. This is a clean-room reconstruction: work only from the behaviour below. Do not copy source code, logos, brand names or copy from any existing product.`,
    "",
  ];
  if (breakdown) {
    lines.push(
      "Behaviour",
      `- Trigger: ${breakdown.trigger}`,
      `- Stays still: ${breakdown.anchored}`,
      `- Moves: ${breakdown.moves}`,
      `- States: ${breakdown.states}`,
      `- Principle: ${breakdown.principle}`,
      "",
    );
  }
  lines.push(
    "Motion",
    `- Enter: ${describeMotion(spec)}`,
    `- Leave: ${Math.round(m.exitMs)} ms, without overshoot`,
    ...(m.staggerMs ? [`- Stagger: ${Math.round(m.staggerMs)} ms between parts`] : []),
    "",
    "Look",
    `- Background ${t.background}, surface ${t.surface}, raised ${t.raised}, border ${t.border}`,
    `- Text ${t.text}, secondary text ${t.muted}, accent ${t.accent} with ${t.accentText} on top`,
    `- Radius ${t.radius} px, padding ${t.padding} px, gap ${t.gap} px, base size ${t.fontSize} px`,
    "",
    "Requirements",
    "- Fully usable with a keyboard, with visible focus and the right ARIA roles.",
    "- With prefers-reduced-motion, every state is reached at once, with no movement.",
    "- Animate transform, opacity or clip-path. Say so in a comment if layout has to be animated.",
    "- One self-contained file, typed, with placeholder content, under the MIT licence.",
    ...(TARGET_INFO[target].licence.name === "MIT" ? [] : [`- Say in a comment that the library is not MIT: ${TARGET_INFO[target].licence.url}`]),
  );
  return lines.join("\n");
}
