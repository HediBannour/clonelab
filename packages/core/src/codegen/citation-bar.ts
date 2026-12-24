import type { ComponentSpec } from "../schema.ts";
import type { Pattern } from "./shared.ts";
import { compact, cssMotion, gsapMotion, motionTransition, seconds, tsx } from "./shared.ts";

const ANSWER = [
  "The channel is deep enough from 08:40.",
  "Leave the berth by 08:15 to clear the bridge,",
  "and expect a cross wind past the mole.",
];
const SOURCES = ["Harbour tables", "Bridge schedule", "Coastal forecast"];

const DATA = `const ANSWER = [
${ANSWER.map((line, i) => `  { text: "${line}", source: "${SOURCES[i]}" },`).join("\n")}
];`;

/** Word index at which each sentence ends, so a citation appears just after the words it supports. */
const ENDS = ANSWER.reduce<number[]>((ends, line) => [...ends, (ends.at(-1) ?? 0) + line.split(" ").length], []);

const step = (spec: ComponentSpec) => Math.max(20, Math.round(spec.motion.staggerMs || 45));

const shell = (t: { radius: number; border: string; surface: string; padding: number; fontSize: number; text: string }) =>
  `w-[min(100%,460px)] rounded-[${t.radius}px] border border-[${t.border}] bg-[${t.surface}] p-[${t.padding}px] text-[${t.fontSize}px] leading-relaxed text-[${t.text}]`;

const mark = (t: { raised: string; accent: string; accentText: string; text: string }) =>
  `ml-0.5 inline-grid size-[18px] cursor-pointer place-items-center rounded-[5px] border-0 bg-[${t.raised}] align-[2px] text-[11px] leading-none font-semibold tabular-nums text-[${t.text}] outline-offset-2 focus-visible:outline-2 focus-visible:outline-[${t.text}] data-active:bg-[${t.accent}] data-active:text-[${t.accentText}]`;

const chip = (t: { border: string; muted: string; accent: string; text: string }) =>
  `flex items-center gap-2 rounded-full border border-[${t.border}] py-1 pr-3 pl-2.5 text-[13px] whitespace-nowrap text-[${t.muted}] transition-colors duration-150 data-active:border-[${t.accent}] data-active:text-[${t.text}]`;

const replay = (t: { muted: string; text: string }, click: string) => `      <button
        type="button"
        className="mt-3 min-h-7 cursor-pointer border-0 bg-transparent p-0 text-[13px] text-[${t.muted}] underline underline-offset-4 outline-offset-4 hover:text-[${t.text}] focus-visible:outline-2 focus-visible:outline-[${t.text}]"
        onClick={${click}}
      >
        Play again
      </button>`;

const HOVER = (i: string) => `onPointerEnter={() => setLinked(${i})}
              onPointerLeave={() => setLinked(null)}`;

export const citationBar: Pattern = {
  title: "Streaming citation bar",
  play: 'root.querySelector(".replay").click();',
  parts: (spec) => {
      let word = 0;
      const answer = ANSWER.map((line, i) => {
        const words = line.split(" ").map((text) => `<span class="word" style="--i: ${word++}">${text}</span>`).join(" ");
        return `    ${words}<button type="button" class="cite" style="--i: ${word}" data-source="${i}" aria-label="Source ${i + 1}: ${SOURCES[i]}">${i + 1}</button>`;
      }).join("\n");
      return {
        root: "answer",
        css: `
.answer { --step: ${step(spec)}ms; width: min(100%, 460px); padding: var(--padding); border: 1px solid var(--border); border-radius: var(--radius); background: var(--surface); line-height: 1.65; }
.answer p { margin: 0; }

/* Every word is in the page from the start: the space is reserved, and a screen reader gets the full
   answer at once. Only what the eye sees is staged. */
.word { animation: word 260ms ease-out both; animation-delay: calc(var(--i) * var(--step)); }
.cite { display: inline-grid; place-items: center; width: 18px; height: 18px; margin-left: 2px; padding: 0; border: 0; border-radius: 5px; background: var(--raised); color: inherit; font: 600 11px / 1 inherit; font-family: inherit; vertical-align: 2px; cursor: pointer; }
.cite { animation: pop var(--duration) var(--ease) both; animation-delay: calc(var(--i) * var(--step)); }

.sources { display: flex; flex-wrap: wrap; gap: 8px; margin: 16px 0 0; padding: 16px 0 0; border-top: 1px solid var(--border); list-style: none; font-size: 13px; }
.sources li { display: flex; gap: 8px; padding: 4px 12px 4px 10px; border: 1px solid var(--border); border-radius: 999px; color: var(--muted); white-space: nowrap; animation: slide var(--duration) var(--ease) both; animation-delay: calc(var(--i) * var(--step)); transition: color 150ms, border-color 150ms; }
.sources b { font-weight: 600; }

.cite[data-linked] { background: var(--accent); color: var(--accent-text); }
.sources li[data-linked] { border-color: var(--accent); color: var(--text); }

.replay { min-height: 28px; margin-top: 12px; padding: 0; border: 0; background: none; color: var(--muted); font: inherit; font-size: 13px; text-decoration: underline; text-underline-offset: 4px; cursor: pointer; }
.replay:hover { color: var(--text); }

@keyframes word { from { opacity: 0; filter: blur(4px); } }
@keyframes pop { from { opacity: 0; scale: 0.4; } }
@keyframes slide { from { opacity: 0; translate: -12px 0; } }

@media (prefers-reduced-motion: reduce) {
  .word, .cite, .sources li { animation: none; }
}`,
        html: `
<section class="answer" aria-label="Answer">
  <p>
${answer}
  </p>
  <ol class="sources" aria-label="Sources">
${SOURCES.map((source, i) => `    <li style="--i: ${ENDS[i]}" data-source="${i}"><b>${i + 1}</b> ${source}</li>`).join("\n")}
  </ol>
  <button type="button" class="replay">Play again</button>
</section>`,
        js: `
// A number and its source light up together, whichever one is pointed at or focused.
const link = (source) => root.querySelectorAll("[data-source]").forEach((node) => node.toggleAttribute("data-linked", node.dataset.source === source));
for (const node of root.querySelectorAll("[data-source]")) {
  node.addEventListener("pointerenter", () => link(node.dataset.source));
  node.addEventListener("pointerleave", () => link(null));
  node.addEventListener("focus", () => link(node.dataset.source));
  node.addEventListener("blur", () => link(null));
}

root.querySelector(".replay").addEventListener("click", () => {
  for (const animation of root.getAnimations({ subtree: true })) {
    animation.cancel();
    animation.play();
  }
});`,
      };
  },
  render: {
    "react-tailwind": (spec) => {
      const t = { ...spec.tokens, border: compact(spec.tokens.border) };
      const { ease, ms } = cssMotion(spec);
      return tsx(`import { type CSSProperties, useState } from "react";

const STEP = ${step(spec)}; // ms between two words
const EASE = "${ease}";

${DATA}

const KEYFRAMES = \`
@keyframes answer-word { from { opacity: 0; filter: blur(4px); } }
@keyframes answer-pop { from { opacity: 0; scale: 0.4; } }
@keyframes answer-slide { from { opacity: 0; translate: -12px 0; } }
@media (prefers-reduced-motion: reduce) { [data-staged] { animation: none !important; } }
\`;

/** Word index at which each sentence ends: its citation appears just after. */
const ENDS = ANSWER.map((_, i) => ANSWER.slice(0, i + 1).flatMap((part) => part.text.split(" ")).length);

const word = (index: number): CSSProperties => ({ animation: \`answer-word 260ms ease-out \${index * STEP}ms both\` });
const arrive = (name: string, index: number): CSSProperties => ({ animation: \`\${name} ${ms}ms \${EASE} \${index * STEP}ms both\` });

export function ${spec.name}() {
  const [run, setRun] = useState(0);
  const [linked, setLinked] = useState<number | null>(null);

  return (
    <section aria-label="Answer" className="${shell(t)}">
      <style href="answer-keyframes" precedence="component">{KEYFRAMES}</style>
      {/* Every word is in the page from the start: space is reserved and screen readers get the full answer. */}
      <p key={\`answer-\${run}\`} className="m-0">
        {ANSWER.map((part, i) => (
          <span key={part.source}>
            {part.text.split(" ").map((text, j) => (
              <span key={j} data-staged="" style={word((ENDS[i - 1] ?? 0) + j)}>
                {j > 0 && " "}
                {text}
              </span>
            ))}
            <button
              type="button"
              aria-label={\`Source \${i + 1}: \${part.source}\`}
              data-staged=""
              data-active={linked === i || undefined}
              className="${mark(t)}"
              style={arrive("answer-pop", ENDS[i] ?? 0)}
              ${HOVER("i")}
              onFocus={() => setLinked(i)}
              onBlur={() => setLinked(null)}
            >
              {i + 1}
            </button>{" "}
          </span>
        ))}
      </p>
      <ol key={\`sources-\${run}\`} aria-label="Sources" className="m-0 mt-4 flex list-none flex-wrap gap-2 border-t border-[${t.border}] p-0 pt-4">
        {ANSWER.map((part, i) => (
          <li
            key={part.source}
            data-staged=""
            data-active={linked === i || undefined}
            className="${chip(t)}"
            style={arrive("answer-slide", ENDS[i] ?? 0)}
            ${HOVER("i").replace(/^ {2}/gm, "")}
          >
            <b className="font-semibold">{i + 1}</b> {part.source}
          </li>
        ))}
      </ol>
${replay(t, "() => setRun(run + 1)")}
    </section>
  );
}`);
    },

    motion: (spec) => {
      const t = { ...spec.tokens, border: compact(spec.tokens.border) };
      return tsx(`import { useState } from "react";
import { motion, useReducedMotion } from "motion/react";

const STEP = ${seconds(step(spec))}; // seconds between two words
const ARRIVE = ${motionTransition(spec)} as const;

${DATA}

/** Word index at which each sentence ends: its citation appears just after. */
const ENDS = ANSWER.map((_, i) => ANSWER.slice(0, i + 1).flatMap((part) => part.text.split(" ")).length);

export function ${spec.name}() {
  const [run, setRun] = useState(0);
  const [linked, setLinked] = useState<number | null>(null);
  const reduced = useReducedMotion();
  const at = (index: number) => (reduced ? { duration: 0 } : { ...ARRIVE, delay: index * STEP });

  return (
    <section aria-label="Answer" className="${shell(t)}">
      {/* Every word is in the page from the start: space is reserved and screen readers get the full answer. */}
      <p key={\`answer-\${run}\`} className="m-0">
        {ANSWER.map((part, i) => (
          <span key={part.source}>
            {part.text.split(" ").map((text, j) => (
              <motion.span
                key={j}
                initial={{ opacity: 0, filter: "blur(4px)" }}
                animate={{ opacity: 1, filter: "blur(0px)" }}
                transition={reduced ? { duration: 0 } : { duration: 0.26, ease: "easeOut", delay: ((ENDS[i - 1] ?? 0) + j) * STEP }}
              >
                {j > 0 && " "}
                {text}
              </motion.span>
            ))}
            <motion.button
              type="button"
              aria-label={\`Source \${i + 1}: \${part.source}\`}
              data-active={linked === i || undefined}
              className="${mark(t)}"
              initial={{ opacity: 0, scale: 0.4 }}
              animate={{ opacity: 1, scale: 1 }}
              transition={at(ENDS[i] ?? 0)}
              ${HOVER("i")}
              onFocus={() => setLinked(i)}
              onBlur={() => setLinked(null)}
            >
              {i + 1}
            </motion.button>{" "}
          </span>
        ))}
      </p>
      <ol key={\`sources-\${run}\`} aria-label="Sources" className="m-0 mt-4 flex list-none flex-wrap gap-2 border-t border-[${t.border}] p-0 pt-4">
        {ANSWER.map((part, i) => (
          <motion.li
            key={part.source}
            data-active={linked === i || undefined}
            className="${chip(t)}"
            initial={{ opacity: 0, x: -12 }}
            animate={{ opacity: 1, x: 0 }}
            transition={at(ENDS[i] ?? 0)}
            ${HOVER("i").replace(/^ {2}/gm, "")}
          >
            <b className="font-semibold">{i + 1}</b> {part.source}
          </motion.li>
        ))}
      </ol>
${replay(t, "() => setRun(run + 1)")}
    </section>
  );
}`);
    },

    gsap: (spec) => {
      const t = { ...spec.tokens, border: compact(spec.tokens.border) };
      const { imports, setup } = gsapMotion(spec);
      return tsx(`import { useRef, useState } from "react";
import { useGSAP } from "@gsap/react";
import gsap from "gsap";
${imports}
${setup}
const STEP = ${seconds(step(spec))}; // seconds between two words

${DATA}

/** Word index at which each sentence ends: its citation appears just after. */
const ENDS = ANSWER.map((_, i) => ANSWER.slice(0, i + 1).flatMap((part) => part.text.split(" ")).length);

export function ${spec.name}() {
  const root = useRef<HTMLElement>(null);
  const timeline = useRef<gsap.core.Timeline>(null);
  const [linked, setLinked] = useState<number | null>(null);

  useGSAP(() => {
    const at = (index: number) => (ENDS[index] ?? 0) * STEP;
    // Without this match nothing is hidden: the finished answer is what the page already shows.
    gsap.matchMedia().add("(prefers-reduced-motion: no-preference)", () => {
      timeline.current = gsap
        .timeline()
        .from("[data-word]", { opacity: 0, filter: "blur(4px)", duration: 0.26, ease: "power1.out", stagger: STEP }, 0)
        .from("[data-cite]", { opacity: 0, scale: 0.4, duration: DURATION, ease: EASE, stagger: (i) => at(i) }, 0)
        .from("[data-chip]", { opacity: 0, x: -12, duration: DURATION, ease: EASE, stagger: (i) => at(i) }, 0);
    });
  }, { scope: root });

  return (
    <section ref={root} aria-label="Answer" className="${shell(t)}">
      {/* Every word is in the page from the start: space is reserved and screen readers get the full answer. */}
      <p className="m-0">
        {ANSWER.map((part, i) => (
          <span key={part.source}>
            {part.text.split(" ").map((text, j) => (
              <span key={j} data-word="">
                {j > 0 && " "}
                {text}
              </span>
            ))}
            <button
              type="button"
              aria-label={\`Source \${i + 1}: \${part.source}\`}
              data-cite=""
              data-active={linked === i || undefined}
              className="${mark(t)}"
              ${HOVER("i")}
              onFocus={() => setLinked(i)}
              onBlur={() => setLinked(null)}
            >
              {i + 1}
            </button>{" "}
          </span>
        ))}
      </p>
      <ol aria-label="Sources" className="m-0 mt-4 flex list-none flex-wrap gap-2 border-t border-[${t.border}] p-0 pt-4">
        {ANSWER.map((part, i) => (
          <li
            key={part.source}
            data-chip=""
            data-active={linked === i || undefined}
            className="${chip(t)}"
            ${HOVER("i").replace(/^ {2}/gm, "")}
          >
            <b className="font-semibold">{i + 1}</b> {part.source}
          </li>
        ))}
      </ol>
${replay(t, "() => timeline.current?.restart()")}
    </section>
  );
}`, "gsap");
    },
  },
};
