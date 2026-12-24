import { parseColor } from "../color.ts";
import { springToLinear } from "../easing.ts";
import type { ComponentSpec } from "../schema.ts";
import { cssVariables, HEADER_LINES } from "./shared.ts";

const px = (value: number) => ({ value, unit: "px" });
const ms = (value: number) => ({ value: Math.round(value), unit: "ms" });
const channel = (value: number) => Number((value / 255).toFixed(4));

function color(css: string, description: string) {
  const { r, g, b, a = 1 } = parseColor(css) ?? { r: 0, g: 0, b: 0 };
  const hex = `#${[r, g, b].map((v) => Math.round(v).toString(16).padStart(2, "0")).join("")}`;
  return { $value: { colorSpace: "srgb", components: [channel(r), channel(g), channel(b)], ...(a < 1 && { alpha: a }), hex }, $description: description };
}

/**
 * The Design Tokens Community Group format, version 2025.10. It has no type for a spring, so a spring keeps
 * its cubic-bezier approximation as the value and its real numbers in $extensions, as the format asks.
 */
export function tokensJson({ name, tokens: t, motion: m }: ComponentSpec): string {
  const enterMs = m.spring ? springToLinear(m.spring).durationMs : m.durationMs;
  const extensions = m.spring
    ? { $extensions: { clonelab: { spring: m.spring, cssLinear: springToLinear(m.spring).css } } }
    : m.points ? { $extensions: { clonelab: { progress: m.points } } } : {};
  const file = {
    $description: `${name}. ${HEADER_LINES.join(" ")}`,
    color: {
      $type: "color",
      background: color(t.background, "Behind everything"),
      surface: color(t.surface, "Cards and bars"),
      raised: color(t.raised, "What sits on a surface"),
      border: color(t.border, "Hairlines"),
      text: color(t.text, "Main text"),
      muted: color(t.muted, "Secondary text"),
      accent: color(t.accent, "The current or main thing"),
      "accent-text": color(t.accentText, "Text on the accent"),
    },
    size: {
      $type: "dimension",
      radius: { $value: px(t.radius) },
      padding: { $value: px(t.padding) },
      gap: { $value: px(t.gap) },
      font: { $value: px(t.fontSize) },
    },
    motion: {
      enter: { $type: "transition", $value: { duration: ms(enterMs), delay: ms(m.delayMs), timingFunction: m.bezier }, ...extensions },
      exit: { $type: "transition", $value: { duration: ms(m.exitMs), delay: ms(0), timingFunction: m.exitBezier } },
      stagger: { $type: "duration", $value: ms(m.staggerMs) },
    },
  };
  return `${JSON.stringify(file, null, 2)}\n`;
}

export const tokensCss = (spec: ComponentSpec) => `/*\n${HEADER_LINES.map((line) => `  ${line}`).join("\n")}\n*/\n${cssVariables(spec)}\n`;
