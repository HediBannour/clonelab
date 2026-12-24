import type { ComponentSpec } from "../schema.ts";
import type { Pattern } from "./shared.ts";
import { cssMotion, gsapMotion, motionTransition, seconds, tsx } from "./shared.ts";

const LINES = ["Plan the crossing", "before the tide turns"];
const TEXT = "Tide tables, bridge times and berths on one page, ready before you leave the quay.";
const WORDS = LINES.join(" ").split(" ").length;

const step = (spec: ComponentSpec) => Math.max(10, Math.round(spec.motion.staggerMs || 55));

const DATA = `const LINES = [${LINES.map((line) => `"${line}"`).join(", ")}];`;

const action = (t: { accent: string; accentText: string; text: string }) =>
  `<a
          href="#start"
          className="inline-block rounded-full bg-[${t.accent}] px-5 py-2.5 font-medium text-[${t.accentText}] no-underline outline-offset-2 focus-visible:outline-2 focus-visible:outline-[${t.text}]"
        >
          Plan a crossing
        </a>`;

const HEADING = "m-0 text-[clamp(30px,7vw,60px)] leading-[1.05] font-semibold tracking-[-0.035em] text-balance";
/** The mask is a little taller than the line, so descenders are not cut. */
const MASK = "-mb-[0.14em] inline-block overflow-clip pb-[0.14em] align-top";

export const staggerReveal: Pattern = {
  title: "Stagger hero reveal",
  play: null,
  parts: (spec) => {
      let word = 0;
      const heading = LINES.map(
        (line) => `    ${line.split(" ").map((text) => `<span class="mask"><span class="word" style="--i: ${word++}">${text}</span></span>`).join(" ")}`,
      ).join("<br>\n");
      return {
        root: "hero",
        css: `
.hero { --step: ${step(spec)}ms; max-width: 760px; text-align: center; }
.hero h1 { margin: 0; font-size: clamp(30px, 7vw, 60px); font-weight: 600; line-height: 1.05; letter-spacing: -0.035em; }

/* Each word rises from behind its own edge. The mask is a little taller than the line, so descenders are not cut. */
.mask { display: inline-block; overflow: clip; margin-bottom: -0.14em; padding-bottom: 0.14em; vertical-align: top; }
.word { display: inline-block; animation: rise var(--duration) var(--ease) both; animation-delay: calc(var(--i) * var(--step)); }

.hero p { max-width: 44ch; margin: 20px auto 24px; color: var(--muted); }
.hero a { display: inline-block; padding: 10px 20px; border-radius: 999px; background: var(--accent); color: var(--accent-text); font-weight: 500; text-decoration: none; }
.after { animation: settle var(--duration) var(--ease) both; animation-delay: calc(var(--i) * var(--step)); }

@keyframes rise { from { translate: 0 115%; } }
@keyframes settle { from { opacity: 0; translate: 0 12px; } }

@media (prefers-reduced-motion: reduce) {
  .word, .after { animation: none; }
}`,
        html: `
<section class="hero">
  <h1>
${heading}
  </h1>
  <p class="after" style="--i: ${WORDS + 1}">${TEXT}</p>
  <div class="after" style="--i: ${WORDS + 3}"><a href="#start">Plan a crossing</a></div>
</section>`,
      };
  },
  render: {
    "react-tailwind": (spec) => {
      const t = spec.tokens;
      const { ease, ms } = cssMotion(spec);
      return tsx(`import { type CSSProperties, Fragment } from "react";

const STEP = ${step(spec)}; // ms between two words
const EASE = "${ease}";

${DATA}

const KEYFRAMES = \`
@keyframes hero-rise { from { translate: 0 115%; } }
@keyframes hero-settle { from { opacity: 0; translate: 0 12px; } }
@media (prefers-reduced-motion: reduce) { [data-staged] { animation: none !important; } }
\`;

const play = (name: string, index: number): CSSProperties => ({ animation: \`\${name} ${ms}ms \${EASE} \${index * STEP}ms both\` });

export function ${spec.name}() {
  const total = LINES.join(" ").split(" ").length;

  return (
    <section className="max-w-[760px] text-center text-[${t.fontSize}px] text-[${t.text}]">
      <style href="hero-keyframes" precedence="component">{KEYFRAMES}</style>
      <h1 className="${HEADING}">
        {LINES.map((line, row) => {
          const before = LINES.slice(0, row).join(" ").split(" ").filter(Boolean).length;
          return (
            <Fragment key={line}>
              {row > 0 && <br />}
              {line.split(" ").map((word, i) => (
                <Fragment key={i}>
                  {/* Each word rises from behind its own edge. */}
                  <span className="${MASK}">
                    <span data-staged="" className="inline-block" style={play("hero-rise", before + i)}>
                      {word}
                    </span>
                  </span>{" "}
                </Fragment>
              ))}
            </Fragment>
          );
        })}
      </h1>
      <p data-staged="" className="mx-auto mt-5 mb-6 max-w-[44ch] text-[${t.muted}]" style={play("hero-settle", total + 1)}>
        ${TEXT}
      </p>
      <div data-staged="" style={play("hero-settle", total + 3)}>
        ${action(t)}
      </div>
    </section>
  );
}`);
    },

    motion: (spec) => {
      const t = spec.tokens;
      return tsx(`import { Fragment } from "react";
import { motion, useReducedMotion } from "motion/react";

const STEP = ${seconds(step(spec))}; // seconds between two words
const RISE = ${motionTransition(spec)} as const;

${DATA}

export function ${spec.name}() {
  const reduced = useReducedMotion();
  const total = LINES.join(" ").split(" ").length;
  const at = (index: number) => (reduced ? { duration: 0 } : { ...RISE, delay: index * STEP });

  return (
    <section className="max-w-[760px] text-center text-[${t.fontSize}px] text-[${t.text}]">
      <h1 className="${HEADING}">
        {LINES.map((line, row) => {
          const before = LINES.slice(0, row).join(" ").split(" ").filter(Boolean).length;
          return (
            <Fragment key={line}>
              {row > 0 && <br />}
              {line.split(" ").map((word, i) => (
                <Fragment key={i}>
                  {/* Each word rises from behind its own edge. */}
                  <span className="${MASK}">
                    <motion.span className="inline-block" initial={{ y: "115%" }} animate={{ y: "0%" }} transition={at(before + i)}>
                      {word}
                    </motion.span>
                  </span>{" "}
                </Fragment>
              ))}
            </Fragment>
          );
        })}
      </h1>
      <motion.p
        className="mx-auto mt-5 mb-6 max-w-[44ch] text-[${t.muted}]"
        initial={{ opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        transition={at(total + 1)}
      >
        ${TEXT}
      </motion.p>
      <motion.div initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={at(total + 3)}>
        ${action(t)}
      </motion.div>
    </section>
  );
}`);
    },

    gsap: (spec) => {
      const t = spec.tokens;
      const { imports, setup } = gsapMotion(spec);
      return tsx(`import { Fragment, useRef } from "react";
import { useGSAP } from "@gsap/react";
import gsap from "gsap";
${imports}
${setup}
const STEP = ${seconds(step(spec))}; // seconds between two words

${DATA}

export function ${spec.name}() {
  const root = useRef<HTMLElement>(null);

  useGSAP(() => {
    const total = LINES.join(" ").split(" ").length;
    // Without this match nothing is hidden: the finished page is what is already there.
    gsap.matchMedia().add("(prefers-reduced-motion: no-preference)", () => {
      gsap
        .timeline({ defaults: { duration: DURATION, ease: EASE } })
        .from("[data-word]", { yPercent: 115, stagger: STEP }, 0)
        .from("[data-after]", { opacity: 0, y: 12, stagger: 2 * STEP }, (total + 1) * STEP);
    });
  }, { scope: root });

  return (
    <section ref={root} className="max-w-[760px] text-center text-[${t.fontSize}px] text-[${t.text}]">
      <h1 className="${HEADING}">
        {LINES.map((line, row) => (
          <Fragment key={line}>
            {row > 0 && <br />}
            {line.split(" ").map((word, i) => (
              <Fragment key={i}>
                {/* Each word rises from behind its own edge. */}
                <span className="${MASK}">
                  <span data-word="" className="inline-block">
                    {word}
                  </span>
                </span>{" "}
              </Fragment>
            ))}
          </Fragment>
        ))}
      </h1>
      <p data-after="" className="mx-auto mt-5 mb-6 max-w-[44ch] text-[${t.muted}]">
        ${TEXT}
      </p>
      <div data-after="">
        ${action(t)}
      </div>
    </section>
  );
}`, "gsap");
    },
  },
};
