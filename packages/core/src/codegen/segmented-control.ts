import type { ComponentSpec } from "../schema.ts";
import type { Pattern } from "./shared.ts";
import { compact, cssMotion, gsapMotion, motionTransition, tsx } from "./shared.ts";

const OPTIONS = ["Day", "Week", "Season"];
const DATA = `const OPTIONS = [${OPTIONS.map((one) => `"${one}"`).join(", ")}];`;

/** The front edge arrives in a bit more than half the time, so the thumb stretches towards where it goes. */
const LEAD = 0.55;
const corner = (radius: number) => Math.max(4, Math.min(999, radius) - 4);

const PROPS = `interface Props {
  options?: string[];
  legend?: string;
  onChange?: (option: string) => void;
}`;

const STATE = `  const row = useRef<HTMLFieldSetElement>(null);
  const [active, setActive] = useState(0);`;

/** Distance from both ends of the track to the chosen label. */
const MEASURE = `/** Distance from both ends of the track to the chosen label. */
function edges(row: HTMLElement, index: number) {
  const label = row.querySelectorAll("label")[index];
  if (!label) return null;
  return { left: label.offsetLeft - 4, right: row.clientWidth - label.offsetLeft - label.offsetWidth - 4 };
}`;

function markup({ tokens }: ComponentSpec, thumb: string): string {
  const t = { ...tokens, border: compact(tokens.border) };
  return `    <fieldset ref={row} className="relative m-0 inline-flex min-w-0 rounded-[${t.radius}px] border border-[${t.border}] bg-[${t.surface}] p-1 text-[${t.fontSize}px] font-medium">
      <legend className="sr-only">{legend}</legend>
${thumb}
      {options.map((option, i) => (
        <label key={option} className="relative cursor-pointer rounded-[${corner(t.radius)}px] px-5 py-2 text-[${t.muted}] outline-offset-2 transition-colors duration-200 has-checked:text-[${t.text}] has-focus-visible:outline-2 has-focus-visible:outline-[${t.text}]">
          <input
            type="radio"
            name={name}
            className="absolute inset-0 m-0 cursor-pointer opacity-0"
            checked={i === active}
            onChange={() => {
              setActive(i);
              onChange?.(option);
            }}
          />
          {option}
        </label>
      ))}
    </fieldset>`;
}

export const segmentedControl: Pattern = {
  title: "Fluid segmented control",
  play: 'const inputs = root.querySelectorAll("input"); inputs[[2, 0, 1][turn % 3]].click();',
  parts: () => ({
    root: "segments",
    css: `
/* Registered, so the browser can move each edge on its own. */
@property --segment-left { syntax: "<length>"; inherits: false; initial-value: 0px; }
@property --segment-right { syntax: "<length>"; inherits: false; initial-value: 0px; }

.segments { position: relative; display: inline-flex; min-width: 0; margin: 0; padding: 4px; border: 1px solid var(--border); border-radius: var(--radius); background: var(--surface); font-weight: 500; }
.segments legend { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); }
.segments label { position: relative; padding: 8px 20px; border-radius: max(4px, var(--radius) - 4px); color: var(--muted); cursor: pointer; transition: color 200ms; }
.segments label:has(:checked) { color: var(--text); }
.segments label:has(:focus-visible) { outline: 2px solid var(--text); outline-offset: 2px; }
.segments input { position: absolute; inset: 0; margin: 0; opacity: 0; cursor: pointer; }

/* The front edge leaves first and the back edge follows, so the thumb stretches like something soft.
   Only the clip moves: nothing is laid out again and the corners never distort. */
.segments-thumb {
  position: absolute;
  inset: 4px;
  background: var(--raised);
  clip-path: inset(0 var(--segment-right) 0 var(--segment-left) round max(4px, var(--radius) - 4px));
  transition: --segment-left var(--back, 0ms) var(--ease), --segment-right var(--front, 0ms) var(--ease);
}
.segments[data-way="right"] .segments-thumb { --front: calc(var(--duration) * ${LEAD}); --back: var(--duration); }
.segments[data-way="left"] .segments-thumb { --front: var(--duration); --back: calc(var(--duration) * ${LEAD}); }

@media (prefers-reduced-motion: reduce) {
  .segments .segments-thumb { transition: none; }
}`,
    html: `
<fieldset class="segments">
  <legend>Show tides by</legend>
  <span class="segments-thumb" aria-hidden="true"></span>
${OPTIONS.map((option, i) => `  <label><input type="radio" name="range" value="${option.toLowerCase()}"${i === 0 ? " checked" : ""}>${option}</label>`).join("\n")}
</fieldset>`,
    js: `
const thumb = root.querySelector(".segments-thumb");
const labels = [...root.querySelectorAll("label")];
let active = 0;

const place = () => {
  const label = labels[active];
  thumb.style.setProperty("--segment-left", \`\${label.offsetLeft - 4}px\`);
  thumb.style.setProperty("--segment-right", \`\${root.clientWidth - label.offsetLeft - label.offsetWidth - 4}px\`);
};

root.addEventListener("change", () => {
  const next = labels.findIndex((label) => label.querySelector("input").checked);
  root.dataset.way = next > active ? "right" : "left";
  active = next;
  place();
});

// Also covers the first paint, fonts that arrive late and resizing. None of these should be animated.
const observer = new ResizeObserver(() => {
  delete root.dataset.way;
  place();
});
observer.observe(root);`,
    cleanup: "observer.disconnect();",
  }),
  render: {
    "react-tailwind": (spec) => {
      const { ease, ms } = cssMotion(spec);
      return tsx(`import { type CSSProperties, useId, useLayoutEffect, useRef, useState } from "react";

const EASE = "${ease}";
const DURATION = ${ms};
const LEAD = ${LEAD};

// Registered, so the browser can move each edge on its own.
const EDGES = \`
@property --segment-left { syntax: "<length>"; inherits: false; initial-value: 0px; }
@property --segment-right { syntax: "<length>"; inherits: false; initial-value: 0px; }
\`;

${DATA}

${PROPS}

${MEASURE}

export function ${spec.name}({ options = OPTIONS, legend = "Show tides by", onChange }: Props) {
  const name = useId();
${STATE}
  const before = useRef(0);
  const [thumb, setThumb] = useState<CSSProperties>();

  useLayoutEffect(() => {
    const track = row.current;
    if (!track) return;
    const place = (way: number) => {
      const at = edges(track, active);
      if (!at) return;
      // The front edge leaves first and the back edge follows, so the thumb stretches like something soft.
      const [front, back] = way === 0 ? [0, 0] : [DURATION * LEAD, DURATION];
      setThumb({
        "--segment-left": \`\${at.left}px\`,
        "--segment-right": \`\${at.right}px\`,
        transition: \`--segment-left \${way > 0 ? back : front}ms \${EASE}, --segment-right \${way > 0 ? front : back}ms \${EASE}\`,
      } as CSSProperties);
    };
    place(Math.sign(active - before.current));
    before.current = active;
    let first = true;
    const observer = new ResizeObserver(() => {
      if (!first) place(0);
      first = false;
    });
    observer.observe(track);
    return () => observer.disconnect();
  }, [active]);

  return (
${markup(spec, `      <style href="segment-edges" precedence="component">{EDGES}</style>
      <span
        aria-hidden="true"
        className="absolute inset-1 bg-[${spec.tokens.raised}] [clip-path:inset(0_var(--segment-right)_0_var(--segment-left)_round_${corner(spec.tokens.radius)}px)] motion-reduce:![transition:none]"
        style={thumb}
      />`)}
  );
}`);
    },

    motion: (spec) =>
      tsx(`import { useId, useLayoutEffect, useRef, useState } from "react";
import { animate, motion, useMotionTemplate, useMotionValue, useReducedMotion } from "motion/react";

// The front edge leaves first and the back edge follows, so the thumb stretches like something soft.
const BACK = ${motionTransition(spec)} as const;
const FRONT = ${spec.motion.spring ? motionTransition({ ...spec, motion: { ...spec.motion, spring: { ...spec.motion.spring, stiffness: Math.round(spec.motion.spring.stiffness * 2.2), damping: Math.round(spec.motion.spring.damping * 1.5 * 10) / 10 } } }) : motionTransition({ ...spec, motion: { ...spec.motion, durationMs: spec.motion.durationMs * LEAD } })} as const;

${DATA}

${PROPS}

${MEASURE}

export function ${spec.name}({ options = OPTIONS, legend = "Show tides by", onChange }: Props) {
  const name = useId();
  const reduced = useReducedMotion();
${STATE}
  const before = useRef(0);
  const left = useMotionValue(0);
  const right = useMotionValue(0);
  const clipPath = useMotionTemplate\`inset(0px \${right}px 0px \${left}px round ${corner(spec.tokens.radius)}px)\`;

  useLayoutEffect(() => {
    const track = row.current;
    if (!track) return;
    const at = edges(track, active);
    const way = Math.sign(active - before.current);
    before.current = active;
    if (at && way !== 0 && !reduced) {
      animate(left, at.left, way > 0 ? BACK : FRONT);
      animate(right, at.right, way > 0 ? FRONT : BACK);
    }
    let first = way !== 0 && !reduced;
    const observer = new ResizeObserver(() => {
      const now = edges(track, active);
      if (now && !first) {
        left.jump(now.left);
        right.jump(now.right);
      }
      first = false;
    });
    observer.observe(track);
    return () => observer.disconnect();
  }, [active, left, reduced, right]);

  return (
${markup(spec, `      <motion.span aria-hidden="true" className="absolute inset-1 bg-[${spec.tokens.raised}]" style={{ clipPath }} />`)}
  );
}`),

    gsap: (spec) => {
      const { imports, setup } = gsapMotion(spec);
      return tsx(`import { useId, useLayoutEffect, useRef, useState } from "react";
import { useGSAP } from "@gsap/react";
import gsap from "gsap";
${imports}
${setup}
const LEAD = ${LEAD};

${DATA}

${PROPS}

${MEASURE}

export function ${spec.name}({ options = OPTIONS, legend = "Show tides by", onChange }: Props) {
  const name = useId();
${STATE}
  const thumb = useRef<HTMLSpanElement>(null);
  const before = useRef(0);

  useGSAP(() => {
    const at = row.current && edges(row.current, active);
    const way = Math.sign(active - before.current);
    before.current = active;
    if (!at || way === 0) return;
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    // The front edge leaves first and the back edge follows, so the thumb stretches like something soft.
    const [front, back] = still ? [0, 0] : [DURATION * LEAD, DURATION];
    gsap.to(thumb.current, { "--segment-left": \`\${at.left}px\`, duration: way > 0 ? back : front, ease: EASE, overwrite: "auto" });
    gsap.to(thumb.current, { "--segment-right": \`\${at.right}px\`, duration: way > 0 ? front : back, ease: EASE, overwrite: "auto" });
  }, [active]);

  useLayoutEffect(() => {
    const track = row.current;
    if (!track) return;
    let width = 0;
    const observer = new ResizeObserver(() => {
      const at = edges(track, before.current);
      if (!at || track.clientWidth === width) return;
      width = track.clientWidth;
      gsap.set(thumb.current, { "--segment-left": \`\${at.left}px\`, "--segment-right": \`\${at.right}px\` });
    });
    observer.observe(track);
    return () => observer.disconnect();
  }, []);

  return (
${markup(spec, `      <span
        ref={thumb}
        aria-hidden="true"
        className="absolute inset-1 bg-[${spec.tokens.raised}] [clip-path:inset(0_var(--segment-right,0px)_0_var(--segment-left,0px)_round_${corner(spec.tokens.radius)}px)]"
      />`)}
  );
}`, "gsap");
    },
  },
};
