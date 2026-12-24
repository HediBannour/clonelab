import type { ComponentSpec } from "../schema.ts";
import type { Pattern } from "./shared.ts";
import { compact, cssMotion, seconds, tsx } from "./shared.ts";

const STEPS = [
  ["Leave the quay", "Engine warm, lines aboard, ten minutes before high water."],
  ["Pass the lock", "Call on channel 12. The gates open on the hour."],
  ["Cross the channel", "Hold the buoys to starboard until the mole light."],
  ["Tie up at berth 14", "Fenders out. Shore power is on the left."],
] as const;

const DATA = `const STEPS = [
${STEPS.map(([title, text]) => `  { title: "${title}", text: "${text}" },`).join("\n")}
];`;

/** The scene is this late behind the finger, in milliseconds. It takes the edge off a mouse wheel. */
const lag = (spec: ComponentSpec) => Math.max(16, Math.round(cssMotion(spec).ms / 5));

const boat = (react: boolean) => `<svg width="44" height="44" viewBox="0 0 44 44" aria-hidden="true"><path d="M20 4v26H4z" fill="currentColor" ${react ? "fillOpacity" : "fill-opacity"}="0.55" /><path d="M24 8l14 22H24z" fill="currentColor" /><path d="M2 33h40l-6 8H9z" fill="currentColor" /></svg>`;

type Look = ComponentSpec["tokens"];
const look = ({ tokens }: ComponentSpec): Look => ({ ...tokens, border: compact(tokens.border) });

const PROPS = `interface Props {
  steps?: { title: string; text: string }[];
  label?: string;
}`;

/** \`moving\` says how each part of the scene gets its place: with a CSS variable, or with values from a library. */
function markup(t: Look, parts: { frame: string; tag: string; moon: string; water: string; line: string; rail: string }): string {
  return `    <div
      ${parts.frame}
      role="region"
      aria-label={label}
      tabIndex={0}
      className="relative h-[min(420px,calc(100dvh-48px))] w-[min(100%,420px)] overflow-y-auto overscroll-contain rounded-[${t.radius}px] border border-[${t.border}] bg-[${t.surface}] text-[${t.fontSize}px] text-[${t.text}] outline-offset-2 focus-visible:outline-2 focus-visible:outline-[${t.text}]"
    >
      <div aria-hidden="true" className="sticky top-0 z-1 h-[170px] overflow-hidden border-b border-[${t.border}] bg-[${t.background}]">
        <${parts.tag} className="absolute top-6 right-10 size-9 rounded-full bg-[${t.muted}]" ${parts.moon} />
        <${parts.tag} className="absolute inset-x-[-20%] bottom-0 h-14 bg-[${t.raised}]" ${parts.water} />
        <div className="absolute inset-x-6 bottom-5 h-0.5 bg-[${t.border}]">
          <${parts.tag} className="h-full origin-left bg-[${t.accent}]" ${parts.line} />
        </div>
        <${parts.tag} className="absolute right-[68px] bottom-6 left-6 text-[${t.accent}]" ${parts.rail}>
          ${boat(true)}
        </${parts.tag}>
      </div>
      <ol className="m-0 list-none px-[${t.padding}px] py-0">
        {steps.map((step, i) => (
          <li
            key={step.title}
            aria-current={i === active ? "step" : undefined}
            className="flex min-h-[220px] flex-col justify-center text-[${t.muted}] transition-colors duration-200 aria-[current=step]:text-[${t.text}]"
          >
            <h3 className="m-0 text-xl leading-snug font-semibold tracking-tight">{step.title}</h3>
            <p className="m-0 mt-1.5 max-w-[34ch]">{step.text}</p>
          </li>
        ))}
      </ol>
    </div>`;
}

export const scrollStory: Pattern = {
  title: "Scroll-linked story",
  play: `const steps = root.querySelectorAll("li").length; root.scrollTo({ top: ((root.scrollHeight - root.clientHeight) * ((turn + 1) % steps)) / (steps - 1) });`,
  follows: { name: "LAG", part: 5, least: 16 },
  parts: (spec) => ({
    root: "story",
    css: `
.story {
  --progress: 0;
  position: relative;
  width: min(100%, 420px);
  height: min(420px, 100dvh - 48px);
  overflow-y: auto;
  overscroll-behavior: contain;
  border: 1px solid var(--border);
  border-radius: var(--radius);
  background: var(--surface);
}

/* The scene stays in view while the steps pass under it. Everything in it reads one number, --progress,
   and only moves with transforms. */
.story-scene { position: sticky; top: 0; z-index: 1; height: 170px; overflow: hidden; border-bottom: 1px solid var(--border); background: var(--background); }
.story-moon { position: absolute; top: 24px; right: 40px; width: 36px; height: 36px; border-radius: 50%; background: var(--muted); transform: translateY(calc(var(--progress) * 44px)); }
.story-water { position: absolute; inset: auto -20% 0; height: 56px; background: var(--raised); transform: translate(calc(var(--progress) * -8%), calc((1 - var(--progress)) * 14px)); }
.story-line { position: absolute; inset: auto 24px 20px; height: 2px; background: var(--border); }
.story-line span { display: block; height: 100%; background: var(--accent); transform: scaleX(var(--progress)); transform-origin: 0 50%; }
/* The rail is exactly as wide as the trip, so 100 % of it is the whole way. */
.story-rail { position: absolute; inset: auto 68px 24px 24px; color: var(--accent); transform: translateX(calc(var(--progress) * 100%)); }
.story-rail svg { display: block; }

.story ol { margin: 0; padding: 0 var(--padding); list-style: none; }
.story li { display: flex; flex-direction: column; justify-content: center; min-height: 220px; color: var(--muted); transition: color 200ms; }
.story li[aria-current="step"] { color: var(--text); }
.story h3 { margin: 0; font-size: 20px; line-height: 1.35; letter-spacing: -0.015em; }
.story p { max-width: 34ch; margin: 6px 0 0; }

@media (prefers-reduced-motion: reduce) {
  .story li { transition: none; }
}`,
    html: `
<div class="story" role="region" aria-label="The crossing, step by step" tabindex="0">
  <div class="story-scene" aria-hidden="true">
    <span class="story-moon"></span>
    <span class="story-water"></span>
    <div class="story-line"><span></span></div>
    <div class="story-rail">
      ${boat(false)}
    </div>
  </div>
  <ol>
${STEPS.map(([title, text], i) => `    <li${i === 0 ? ' aria-current="step"' : ""}><h3>${title}</h3><p>${text}</p></li>`).join("\n")}
  </ol>
</div>`,
    js: `
const LAG = ${lag(spec)}; // How late the scene is behind the finger, in milliseconds. It takes the edge off a mouse wheel.
const steps = [...root.querySelectorAll("li")];
const calm = matchMedia("(prefers-reduced-motion: reduce)");
let shown = 0;
let frame = 0;
let last = 0;

const draw = (now) => {
  const goal = root.scrollTop / Math.max(1, root.scrollHeight - root.clientHeight);
  const near = Math.round(goal * (steps.length - 1));
  steps.forEach((step, i) => {
    if (i === near) step.setAttribute("aria-current", "step");
    else step.removeAttribute("aria-current");
  });
  // With less motion the scene goes straight from one step to the next.
  const aim = calm.matches ? near / (steps.length - 1) : goal;
  const elapsed = last ? Math.min(64, now - last) : 16;
  last = now;
  shown += calm.matches ? aim - shown : (aim - shown) * (1 - Math.exp(-elapsed / LAG));
  const arrived = Math.abs(aim - shown) < 0.0005;
  if (arrived) shown = aim;
  root.style.setProperty("--progress", shown.toFixed(4));
  frame = arrived ? 0 : requestAnimationFrame(draw);
  if (arrived) last = 0;
};

root.addEventListener("scroll", () => { if (!frame) frame = requestAnimationFrame(draw); }, { passive: true });
frame = requestAnimationFrame(draw);`,
    cleanup: "cancelAnimationFrame(frame);",
  }),
  render: {
    "react-tailwind": (spec) =>
      tsx(`import { useEffect, useRef, useState } from "react";

const LAG = ${lag(spec)}; // How late the scene is behind the finger, in milliseconds. It takes the edge off a mouse wheel.

${DATA}

${PROPS}

export function ${spec.name}({ steps = STEPS, label = "The crossing, step by step" }: Props) {
  const frame = useRef<HTMLDivElement>(null);
  const [active, setActive] = useState(0);

  useEffect(() => {
    const root = frame.current;
    if (!root) return;
    const calm = window.matchMedia("(prefers-reduced-motion: reduce)");
    let shown = 0;
    let request = 0;
    let last = 0;
    const draw = (now: number) => {
      const goal = root.scrollTop / Math.max(1, root.scrollHeight - root.clientHeight);
      const near = Math.round(goal * (steps.length - 1));
      setActive(near);
      // With less motion the scene goes straight from one step to the next.
      const aim = calm.matches ? near / (steps.length - 1) : goal;
      const elapsed = last ? Math.min(64, now - last) : 16;
      last = now;
      shown += calm.matches ? aim - shown : (aim - shown) * (1 - Math.exp(-elapsed / LAG));
      const arrived = Math.abs(aim - shown) < 0.0005;
      if (arrived) shown = aim;
      root.style.setProperty("--progress", shown.toFixed(4));
      request = arrived ? 0 : requestAnimationFrame(draw);
      if (arrived) last = 0;
    };
    const onScroll = () => {
      if (!request) request = requestAnimationFrame(draw);
    };
    onScroll();
    root.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      root.removeEventListener("scroll", onScroll);
      cancelAnimationFrame(request);
    };
  }, [steps.length]);

  return (
${markup(look(spec), {
  frame: "ref={frame}",
  tag: "div",
  moon: 'style={{ transform: "translateY(calc(var(--progress, 0) * 44px))" }}',
  water: 'style={{ transform: "translate(calc(var(--progress, 0) * -8%), calc((1 - var(--progress, 0)) * 14px))" }}',
  line: 'style={{ transform: "scaleX(var(--progress, 0))" }}',
  rail: 'style={{ transform: "translateX(calc(var(--progress, 0) * 100%))" }}',
})}
  );
}`),

    motion: (spec) => {
      const { spring } = spec.motion;
      // Critically damped: a scene that follows a finger must never go past it.
      const stiffness = spring ? spring.stiffness : Math.round((5 / Math.max(0.05, seconds(cssMotion(spec).ms))) ** 2);
      return tsx(`import { useRef, useState } from "react";
import { motion, useMotionValueEvent, useReducedMotion, useScroll, useSpring, useTransform } from "motion/react";

// Critically damped: a scene that follows a finger must never go past it.
const FOLLOW = { stiffness: ${stiffness}, damping: ${Math.round(2 * Math.sqrt(stiffness) * 10) / 10}, mass: 1 };

${DATA}

${PROPS}

export function ${spec.name}({ steps = STEPS, label = "The crossing, step by step" }: Props) {
  const frame = useRef<HTMLDivElement>(null);
  const reduced = useReducedMotion();
  const [active, setActive] = useState(0);
  const { scrollYProgress } = useScroll({ container: frame });
  const smooth = useSpring(scrollYProgress, FOLLOW);
  // With less motion the scene goes straight from one step to the next.
  const steady = useTransform(scrollYProgress, (value) => Math.round(value * (steps.length - 1)) / (steps.length - 1));
  const progress = reduced ? steady : smooth;
  useMotionValueEvent(scrollYProgress, "change", (value) => setActive(Math.round(value * (steps.length - 1))));

  const moon = useTransform(progress, [0, 1], [0, 44]);
  const drift = useTransform(progress, [0, 1], ["0%", "-8%"]);
  const tide = useTransform(progress, [0, 1], [14, 0]);
  const way = useTransform(progress, [0, 1], ["0%", "100%"]);

  return (
${markup(look(spec), {
  frame: "ref={frame}",
  tag: "motion.div",
  moon: "style={{ y: moon }}",
  water: "style={{ x: drift, y: tide }}",
  line: "style={{ scaleX: progress }}",
  rail: "style={{ x: way }}",
})}
  );
}`);
    },

    gsap: (spec) => {
      const { ms } = cssMotion(spec);
      return tsx(`import { useRef, useState } from "react";
import { useGSAP } from "@gsap/react";
import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";

gsap.registerPlugin(useGSAP, ScrollTrigger);

const CATCH_UP = ${seconds(ms)}; // Seconds the scene takes to catch up with the finger

${DATA}

${PROPS}

export function ${spec.name}({ steps = STEPS, label = "The crossing, step by step" }: Props) {
  const frame = useRef<HTMLDivElement>(null);
  const [active, setActive] = useState(0);

  useGSAP(() => {
    const last = steps.length - 1;
    const calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    gsap
      .timeline({
        defaults: { ease: "none", duration: 1 },
        scrollTrigger: {
          scroller: frame.current,
          trigger: "[data-steps]",
          start: "top top",
          end: "max",
          // With less motion the scene goes straight from one step to the next.
          ...(calm ? { onUpdate: ({ progress, animation }) => animation?.progress(Math.round(progress * last) / last) } : { scrub: CATCH_UP }),
        },
      })
      .fromTo("[data-moon]", { y: 0 }, { y: 44 }, 0)
      .fromTo("[data-water]", { xPercent: 0, y: 14 }, { xPercent: -8, y: 0 }, 0)
      .fromTo("[data-line]", { scaleX: 0 }, { scaleX: 1 }, 0)
      .fromTo("[data-rail]", { xPercent: 0 }, { xPercent: 100 }, 0);
    ScrollTrigger.create({
      scroller: frame.current,
      trigger: "[data-steps]",
      start: "top top",
      end: "max",
      onUpdate: ({ progress }) => setActive(Math.round(progress * last)),
    });
  }, { scope: frame, dependencies: [steps.length], revertOnUpdate: true });

  return (
${markup(look(spec), { frame: "ref={frame}", tag: "div", moon: 'data-moon=""', water: 'data-water=""', line: 'data-line=""', rail: 'data-rail=""' }).replace("<ol className", '<ol data-steps="" className')}
  );
}`, "gsap");
    },
  },
};
