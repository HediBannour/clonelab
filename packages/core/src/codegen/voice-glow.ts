import type { ComponentSpec } from "../schema.ts";
import type { Pattern } from "./shared.ts";
import { compact, cssMotion, gsapMotion, motionTransition, tsx } from "./shared.ts";

/** Three rings of light. Each one listens to the ring inside it, so the sound seems to travel outwards. */
const RINGS = [
  { size: 0.55, light: 0.5 },
  { size: 0.95, light: 0.3 },
  { size: 1.4, light: 0.16 },
];

const smoothing = ({ motion }: ComponentSpec) => ({
  rise: Math.max(20, Math.round(motion.exitMs / 3)),
  fall: Math.max(60, Math.round(motion.durationMs / 3)),
});

const ENGINE = (spec: ComponentSpec, typed: boolean) => {
  const { rise, fall } = smoothing(spec);
  const [n, l] = typed ? [": number", ": number[]"] : ["", ""];
  return `// Quick to rise, slow to fall: that is what makes a level meter feel like a voice and not like noise.
const RISE = ${rise}; // milliseconds
const FALL = ${fall};
const RINGS = [
${RINGS.map(({ size, light }) => `  { size: ${size}, light: ${light} },`).join("\n")}
];

/** An invented voice, between 0 and 1. Return the level of a real microphone here, from an AnalyserNode. */
const listen = (ms${n}) => {
  const phrase = Math.sin(ms / 900) + Math.sin(ms / 1430) > -0.5 ? 1 : 0;
  return phrase * (0.55 + 0.3 * Math.sin(ms / 95) + 0.15 * Math.sin(ms / 41));
};

/** One step of the smoothing. Each ring follows the one inside it, a little later. */
const follow = (levels${l}, target${n}, elapsed${n}) => {
  let goal = target;
  return levels.map((level) => {
    const next = level + (goal - level) * (1 - Math.exp(-elapsed / (goal > level ? RISE : FALL)));
    goal = next;
    return next;
  });
};`;
};

const icon = (react: boolean) => `<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" ${react ? 'strokeWidth="1.8" strokeLinecap="round"' : 'stroke-width="1.8" stroke-linecap="round"'} aria-hidden="true"><rect x="9" y="3" width="6" height="11" rx="3" /><path d="M5 11a7 7 0 0 0 14 0M12 18v3" /></svg>`;

function markup({ tokens }: ComponentSpec, ring: string, button: { tag: string; attributes: string }): string {
  const t = { ...tokens, border: compact(tokens.border) };
  return `    <div className="grid justify-items-center gap-14 p-16 text-[${t.fontSize}px] text-[${t.text}]">
      <div className="relative grid size-[72px] place-items-center">
        {RINGS.map((ring, i) => (
${ring}
        ))}
        <${button.tag}
          type="button"
          aria-pressed={on}
          aria-label="Microphone"
          className="relative grid size-[72px] cursor-pointer place-items-center rounded-full border border-[${t.border}] bg-[${t.raised}] text-[${t.text}] outline-offset-4 focus-visible:outline-2 focus-visible:outline-[${t.text}] aria-pressed:border-transparent aria-pressed:bg-[${t.accent}] aria-pressed:text-[${t.accentText}]"
          onClick={() => setOn(!on)}
${button.attributes}
        >
          ${icon(true)}
        </${button.tag}>
      </div>
      <p role="status" className="m-0 text-[${t.muted}]">{on ? "Listening" : "Microphone off"}</p>
    </div>`;
}

const ringClass = (t: { accent: string }) => `pointer-events-none absolute inset-0 rounded-full bg-[radial-gradient(circle,${t.accent}_30%,transparent_70%)] opacity-0 will-change-transform`;

export const voiceGlow: Pattern = {
  title: "Smooth voice glow",
  play: 'root.querySelector("button").click();',
  follows: { name: "FALL", part: 3, least: 60 },
  parts: (spec) => ({
    root: "voice",
    css: `
.voice { display: grid; justify-items: center; gap: 56px; padding: 64px; }
.voice-stage { position: relative; display: grid; place-items: center; width: 72px; height: 72px; }
.voice-ring { position: absolute; inset: 0; border-radius: 50%; background: radial-gradient(circle, var(--accent) 30%, transparent 70%); opacity: 0; pointer-events: none; will-change: transform, opacity; }
.voice-mic {
  position: relative;
  display: grid;
  place-items: center;
  width: 72px;
  height: 72px;
  padding: 0;
  border: 1px solid var(--border);
  border-radius: 50%;
  background: var(--raised);
  color: var(--text);
  cursor: pointer;
  transition: transform var(--duration) var(--ease);
}
.voice-mic:focus-visible { outline-offset: 4px; }
.voice-mic[aria-pressed="true"] { border-color: transparent; background: var(--accent); color: var(--accent-text); transform: scale(1.12); }
.voice p { margin: 0; color: var(--muted); }

@media (prefers-reduced-motion: reduce) {
  .voice .voice-mic { transition: none; }
}`,
    html: `
<div class="voice">
  <div class="voice-stage">
    <span class="voice-ring"></span>
    <span class="voice-ring"></span>
    <span class="voice-ring"></span>
    <button type="button" class="voice-mic" aria-pressed="false" aria-label="Microphone">
      ${icon(false)}
    </button>
  </div>
  <p role="status">Microphone off</p>
</div>`,
    js: `
${ENGINE(spec, false)}

const button = root.querySelector(".voice-mic");
const rings = [...root.querySelectorAll(".voice-ring")];
const calm = matchMedia("(prefers-reduced-motion: reduce)");
let on = false;
let levels = RINGS.map(() => 0);
let frame = 0;
let last = 0;

const draw = (now) => {
  const elapsed = last ? Math.min(64, now - last) : 16;
  last = now;
  // With less motion the light only turns on and off: it does not pulse.
  levels = calm.matches ? RINGS.map(() => (on ? 0.5 : 0)) : follow(levels, on ? listen(now) : 0, elapsed);
  rings.forEach((ring, i) => {
    ring.style.transform = \`scale(\${1 + (calm.matches ? 0.5 : levels[i]) * RINGS[i].size * 1.4})\`;
    ring.style.opacity = levels[i] * RINGS[i].light * 1.6;
  });
  const moving = !calm.matches && (on || levels.some((level) => level > 0.002));
  frame = moving ? requestAnimationFrame(draw) : 0;
  if (!moving) last = 0;
};

button.addEventListener("click", () => {
  on = !on;
  button.setAttribute("aria-pressed", String(on));
  root.querySelector("p").textContent = on ? "Listening" : "Microphone off";
  if (!frame) frame = requestAnimationFrame(draw);
});`,
    cleanup: "cancelAnimationFrame(frame);",
  }),
  render: {
    "react-tailwind": (spec) => {
      const { ease, ms } = cssMotion(spec);
      return tsx(`import { useEffect, useRef, useState } from "react";

const EASE = "${ease}";

${ENGINE(spec, true)}

export function ${spec.name}() {
  const [on, setOn] = useState(false);
  const rings = useRef<(HTMLSpanElement | null)[]>([]);
  const levels = useRef(RINGS.map(() => 0));

  useEffect(() => {
    const calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let frame = 0;
    let last = 0;
    const draw = (now: number) => {
      const elapsed = last ? Math.min(64, now - last) : 16;
      last = now;
      // With less motion the light only turns on and off: it does not pulse.
      levels.current = calm ? RINGS.map(() => (on ? 0.5 : 0)) : follow(levels.current, on ? listen(now) : 0, elapsed);
      RINGS.forEach(({ size, light }, i) => {
        const node = rings.current[i];
        const level = levels.current[i] ?? 0;
        if (!node) return;
        node.style.transform = \`scale(\${1 + (calm ? 0.5 : level) * size * 1.4})\`;
        node.style.opacity = String(level * light * 1.6);
      });
      if (!calm && (on || levels.current.some((level) => level > 0.002))) frame = requestAnimationFrame(draw);
    };
    frame = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(frame);
  }, [on]);

  return (
${markup(spec, `          <span
            key={ring.size}
            ref={(node) => {
              rings.current[i] = node;
            }}
            aria-hidden="true"
            className="${ringClass(spec.tokens)}"
          />`, { tag: "button", attributes: `          style={{ transition: \`transform ${ms}ms \${EASE}\`, transform: on ? "scale(1.12)" : "none" }}` })}
  );
}`).replace('aria-pressed:text-', 'motion-reduce:![transition:none] aria-pressed:text-');
    },

    motion: (spec) =>
      tsx(`import { useRef, useState } from "react";
import { type MotionValue, motion, useAnimationFrame, useMotionValue, useReducedMotion, useTransform } from "motion/react";

const PRESS = ${motionTransition(spec)} as const;

${ENGINE(spec, true)}

function Ring({ level, size, light }: { level: MotionValue<number>; size: number; light: number }) {
  const scale = useTransform(level, (value) => 1 + value * size * 1.4);
  const opacity = useTransform(level, (value) => value * light * 1.6);
  return <motion.span aria-hidden="true" className="${ringClass(spec.tokens).replace(" opacity-0 will-change-transform", "")}" style={{ scale, opacity }} />;
}

export function ${spec.name}() {
  const [on, setOn] = useState(false);
  const reduced = useReducedMotion();
  const first = useMotionValue(0);
  const second = useMotionValue(0);
  const third = useMotionValue(0);
  const values = [first, second, third];
  const levels = useRef(RINGS.map(() => 0));

  useAnimationFrame((now, elapsed) => {
    // With less motion the light only turns on and off: it does not pulse.
    levels.current = reduced ? RINGS.map(() => (on ? 0.5 : 0)) : follow(levels.current, on ? listen(now) : 0, Math.min(64, elapsed));
    values.forEach((value, i) => value.set(levels.current[i] ?? 0));
  });

  return (
${markup(spec, `          <Ring key={ring.size} level={values[i] ?? first} size={ring.size} light={ring.light} />`, { tag: "motion.button", attributes: `          initial={false}
          animate={{ scale: on ? 1.12 : 1 }}
          transition={reduced ? { duration: 0 } : PRESS}` })}
  );
}`),

    gsap: (spec) => {
      const { imports, setup } = gsapMotion(spec);
      return tsx(`import { useRef, useState } from "react";
import { useGSAP } from "@gsap/react";
import gsap from "gsap";
${imports}
${setup}

${ENGINE(spec, true)}

export function ${spec.name}() {
  const [on, setOn] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const rings = useRef<(HTMLSpanElement | null)[]>([]);
  const levels = useRef(RINGS.map(() => 0));

  useGSAP(() => {
    const calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    gsap.to(button.current, { scale: on ? 1.12 : 1, duration: calm ? 0 : DURATION, ease: EASE, overwrite: true });
    const draw = (time: number, elapsed: number) => {
      // With less motion the light only turns on and off: it does not pulse.
      levels.current = calm ? RINGS.map(() => (on ? 0.5 : 0)) : follow(levels.current, on ? listen(time * 1000) : 0, Math.min(64, elapsed));
      RINGS.forEach(({ size, light }, i) => {
        const level = levels.current[i] ?? 0;
        gsap.set(rings.current[i] ?? null, { scale: 1 + (calm ? 0.5 : level) * size * 1.4, opacity: level * light * 1.6 });
      });
    };
    gsap.ticker.add(draw);
    return () => gsap.ticker.remove(draw);
  }, [on]);

  return (
${markup(spec, `          <span
            key={ring.size}
            ref={(node) => {
              rings.current[i] = node;
            }}
            aria-hidden="true"
            className="${ringClass(spec.tokens)}"
          />`, { tag: "button", attributes: "          ref={button}" })}
  );
}`, "gsap");
    },
  },
};
