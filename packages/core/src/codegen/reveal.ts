import type { ComponentSpec } from "../schema.ts";
import type { Pattern } from "./shared.ts";
import { compact, cssMotion, gsapMotion, motionTransition, seconds, tsx } from "./shared.ts";

/** Columns that keep a small set of blocks balanced. */
const columns = (items: number) => (items <= 1 ? 1 : items === 2 || items === 4 ? 2 : 3);

const describe = ({ motion }: ComponentSpec) => {
  const { x, y, scale, opacity } = motion.from;
  const parts = [
    y && `starts ${Math.abs(y)} px ${y > 0 ? "lower" : "higher"}`,
    x && `starts ${Math.abs(x)} px to the ${x > 0 ? "right" : "left"}`,
    scale !== 1 && `scales from ${scale}`,
    opacity !== 1 && `fades in from ${opacity}`,
  ].filter(Boolean);
  return parts.join(", ") || "stays in place";
};

const block = (t: { radius: number; border: string; surface: string }) =>
  `min-h-24 rounded-[${t.radius}px] border border-[${t.border}] bg-[${t.surface}]`;

export const reveal: Pattern = {
  title: "Motion reveal",
  play: null,
  parts: (spec) => {
      const { x, y, scale, opacity } = spec.motion.from;
      return {
        root: "reveal",
        css: `
/* Measured movement: each block ${describe(spec)}. */
.reveal { display: grid; grid-template-columns: repeat(${columns(spec.items)}, minmax(0, 1fr)); gap: var(--gap); width: min(100%, 560px); }
.reveal > * {
  min-height: 96px;
  border: 1px solid var(--border);
  border-radius: var(--radius);
  background: var(--surface);
  animation: reveal var(--duration) var(--ease) both;
  animation-delay: calc(${spec.motion.delayMs}ms + var(--i) * ${spec.motion.staggerMs}ms);
}

@keyframes reveal { from { opacity: ${opacity}; translate: ${x}px ${y}px; scale: ${scale}; } }

@media (prefers-reduced-motion: reduce) {
  .reveal > * { animation: none; }
}`,
        html: `
<div class="reveal">
  <!-- Replace each block with your own content. -->
${Array.from({ length: spec.items }, (_, i) => `  <div style="--i: ${i}"></div>`).join("\n")}
</div>`,
      };
  },
  render: {
    "react-tailwind": (spec) => {
      const t = { ...spec.tokens, border: compact(spec.tokens.border) };
      const { ease, ms } = cssMotion(spec);
      const { x, y, scale, opacity } = spec.motion.from;
      return tsx(`import { Children, type ReactNode } from "react";

const EASE = "${ease}";

// Measured movement: each block ${describe(spec)}.
const KEYFRAMES = \`
@keyframes measured-reveal { from { opacity: ${opacity}; translate: ${x}px ${y}px; scale: ${scale}; } }
@media (prefers-reduced-motion: reduce) { [data-reveal] { animation: none !important; } }
\`;

const PLACEHOLDERS = Array.from({ length: ${spec.items} }, (_, i) => <div key={i} className="${block(t)}" />);

/** Wrap your own elements: \`<${spec.name}><Card /><Card /></${spec.name}>\`. */
export function ${spec.name}({ children = PLACEHOLDERS }: { children?: ReactNode }) {
  return (
    <div className="grid w-[min(100%,560px)] grid-cols-${columns(spec.items)} gap-[${t.gap}px]">
      <style href="measured-reveal" precedence="component">{KEYFRAMES}</style>
      {Children.map(children, (child, i) => (
        <div data-reveal="" style={{ animation: \`measured-reveal ${ms}ms \${EASE} \${${spec.motion.delayMs} + i * ${spec.motion.staggerMs}}ms both\` }}>
          {child}
        </div>
      ))}
    </div>
  );
}`);
    },

    motion: (spec) => {
      const t = { ...spec.tokens, border: compact(spec.tokens.border) };
      const { x, y, scale, opacity } = spec.motion.from;
      return tsx(`import { Children, type ReactNode } from "react";
import { motion, useReducedMotion } from "motion/react";

// Measured movement: each block ${describe(spec)}.
const FROM = { opacity: ${opacity}, x: ${x}, y: ${y}, scale: ${scale} };
const REST = { opacity: 1, x: 0, y: 0, scale: 1 };
const MOVE = ${motionTransition(spec)} as const;

const PLACEHOLDERS = Array.from({ length: ${spec.items} }, (_, i) => <div key={i} className="${block(t)}" />);

/** Wrap your own elements: \`<${spec.name}><Card /><Card /></${spec.name}>\`. */
export function ${spec.name}({ children = PLACEHOLDERS }: { children?: ReactNode }) {
  const reduced = useReducedMotion();

  return (
    <div className="grid w-[min(100%,560px)] grid-cols-${columns(spec.items)} gap-[${t.gap}px]">
      {Children.map(children, (child, i) => (
        <motion.div
          initial={FROM}
          animate={REST}
          transition={reduced ? { duration: 0 } : { ...MOVE, delay: ${seconds(spec.motion.delayMs)} + i * ${seconds(spec.motion.staggerMs)} }}
        >
          {child}
        </motion.div>
      ))}
    </div>
  );
}`);
    },

    gsap: (spec) => {
      const t = { ...spec.tokens, border: compact(spec.tokens.border) };
      const { imports, setup } = gsapMotion(spec);
      const { x, y, scale, opacity } = spec.motion.from;
      return tsx(`import { Children, type ReactNode, useRef } from "react";
import { useGSAP } from "@gsap/react";
import gsap from "gsap";
${imports}
${setup}

// Measured movement: each block ${describe(spec)}.
const FROM = { opacity: ${opacity}, x: ${x}, y: ${y}, scale: ${scale} };

const PLACEHOLDERS = Array.from({ length: ${spec.items} }, (_, i) => <div key={i} className="${block(t)}" />);

/** Wrap your own elements: \`<${spec.name}><Card /><Card /></${spec.name}>\`. */
export function ${spec.name}({ children = PLACEHOLDERS }: { children?: ReactNode }) {
  const root = useRef<HTMLDivElement>(null);

  useGSAP(() => {
    gsap.matchMedia().add("(prefers-reduced-motion: no-preference)", () => {
      gsap.from("[data-reveal]", { ...FROM, duration: DURATION, ease: EASE, delay: ${seconds(spec.motion.delayMs)}, stagger: ${seconds(spec.motion.staggerMs)} });
    });
  }, { scope: root });

  return (
    <div ref={root} className="grid w-[min(100%,560px)] grid-cols-${columns(spec.items)} gap-[${t.gap}px]">
      {Children.map(children, (child) => (
        <div data-reveal="">{child}</div>
      ))}
    </div>
  );
}`, "gsap");
    },
  },
};
