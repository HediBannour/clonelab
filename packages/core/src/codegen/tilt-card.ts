import type { Pattern } from "./shared.ts";
import { compact, cssMotion, gsapMotion, motionTransition, tsx } from "./shared.ts";

const LIGHT = "radial-gradient(circle at var(--mx, 50%) var(--my, 0%), rgb(255 255 255 / 0.2), transparent 55%)";
const twLight = LIGHT.replace(/ \/ /g, "/").replace(/, /g, ",").replace(/ /g, "_");
const RIM = "radial-gradient(circle at var(--mx, 50%) var(--my, 0%), rgb(255 255 255 / 0.6), transparent 45%)";
const twRim = RIM.replace(/ \/ /g, "/").replace(/, /g, ",").replace(/ /g, "_");

const ticket = (t: { muted: string; border: string; text: string }) => `          <p className="m-0 text-[${t.muted}]">Night train 402</p>
          <p className="m-0 mt-1 text-2xl leading-tight font-semibold tracking-tight">Lisbon to Madrid</p>
          <dl className="m-0 mt-10 flex justify-between gap-6 border-t border-[${t.border}] pt-4">
            {DETAILS.map(([term, value]) => (
              <div key={term}>
                <dt className="text-[13px] text-[${t.muted}]">{term}</dt>
                <dd className="m-0 font-medium tabular-nums">{value}</dd>
              </div>
            ))}
          </dl>
          <a
            href="#ticket"
            className="mt-4 inline-block py-1 text-[${t.text}] underline decoration-1 underline-offset-4 outline-offset-4 focus-visible:outline-2 focus-visible:outline-[${t.text}]"
          >
            Show ticket
          </a>
          {/* The reflection and the lit edge follow the same point. */}
          <span aria-hidden="true" className="pointer-events-none absolute inset-0 rounded-[inherit] bg-[image:${twLight}] opacity-0 transition-opacity duration-300 group-focus-within:opacity-100 group-hover:opacity-100" />
          <span aria-hidden="true" className="pointer-events-none absolute -inset-px rounded-[inherit] bg-[image:${twRim}] p-px opacity-0 transition-opacity duration-300 [mask-composite:exclude] [mask:linear-gradient(#000_0_0)_content-box,linear-gradient(#000_0_0)] group-focus-within:opacity-100 group-hover:opacity-100" />`;

const DETAILS = `const DETAILS = [
  ["Coach", "7"],
  ["Seat", "22"],
  ["Departs", "21:43"],
];`;

const POINT = `/** Pointer position inside the card, from -0.5 to 0.5 on each axis. */
function locate(event: PointerEvent<HTMLElement>) {
  const box = event.currentTarget.getBoundingClientRect();
  return { x: (event.clientX - box.left) / box.width - 0.5, y: (event.clientY - box.top) / box.height - 0.5 };
}`;

const cardClass = (t: { radius: number; border: string; surface: string; padding: number; fontSize: number; text: string }) =>
  `relative w-[min(100%,340px)] rounded-[${t.radius + 4}px] border border-[${t.border}] bg-[${t.surface}] p-[${t.padding}px] text-[${t.fontSize}px] text-[${t.text}]`;

export const tiltCard: Pattern = {
  title: "Specular tilt card",
  play: 'const box = root.getBoundingClientRect(); if (turn % 2) root.dispatchEvent(new PointerEvent("pointerleave")); else root.dispatchEvent(new PointerEvent("pointermove", { clientX: box.right - 20, clientY: box.top + 20 }));',
  parts: () => ({
        root: "tilt",
        css: `
/* The outer box never moves, so the pointer cannot fall off a card that is tilting away. */
.tilt { width: min(100%, 340px); perspective: 900px; }
.tilt-card {
  position: relative;
  padding: var(--padding);
  border: 1px solid var(--border);
  border-radius: calc(var(--radius) + 4px);
  background: var(--surface);
  transform: rotateX(var(--rx, 0deg)) rotateY(var(--ry, 0deg));
  transition: transform var(--duration) var(--ease);
}
.tilt[data-active] .tilt-card { transition: transform 140ms ease-out; }

/* The reflection and the lit edge follow the same point. */
.tilt-card::before, .tilt-card::after { content: ""; position: absolute; border-radius: inherit; pointer-events: none; opacity: 0; transition: opacity 300ms; }
.tilt-card::before { inset: 0; background: ${LIGHT}; }
.tilt-card::after {
  inset: -1px;
  padding: 1px;
  background: ${RIM};
  mask: linear-gradient(#000 0 0) content-box exclude, linear-gradient(#000 0 0);
}
.tilt:is(:hover, :focus-within) .tilt-card::before,
.tilt:is(:hover, :focus-within) .tilt-card::after { opacity: 1; }

.tilt-card p { margin: 0; }
.tilt-card .route { margin-top: 4px; font-size: 24px; font-weight: 600; line-height: 1.25; letter-spacing: -0.02em; }
.tilt-card .muted, .tilt-card dt { color: var(--muted); }
.tilt-card dt { font-size: 13px; }
.tilt-card dl { display: flex; justify-content: space-between; gap: 24px; margin: 40px 0 0; padding-top: 16px; border-top: 1px solid var(--border); }
.tilt-card dd { margin: 0; font-weight: 500; font-variant-numeric: tabular-nums; }
.tilt-card a { display: inline-block; margin-top: 16px; padding: 4px 0; color: inherit; text-underline-offset: 4px; text-decoration-thickness: 1px; }

@media (prefers-reduced-motion: reduce) {
  .tilt .tilt-card { transform: none; transition: none; }
}`,
        html: `
<div class="tilt">
  <article class="tilt-card">
    <p class="muted">Night train 402</p>
    <p class="route">Lisbon to Madrid</p>
    <dl>
      <div><dt>Coach</dt><dd>7</dd></div>
      <div><dt>Seat</dt><dd>22</dd></div>
      <div><dt>Departs</dt><dd>21:43</dd></div>
    </dl>
    <a href="#ticket">Show ticket</a>
  </article>
</div>`,
        js: `
const MAX_TILT = 10; // degrees

const aim = (x, y) => {
  root.style.setProperty("--rx", \`\${-y * 2 * MAX_TILT}deg\`);
  root.style.setProperty("--ry", \`\${x * 2 * MAX_TILT}deg\`);
  root.style.setProperty("--mx", \`\${(x + 0.5) * 100}%\`);
  root.style.setProperty("--my", \`\${(y + 0.5) * 100}%\`);
};
const rest = () => {
  delete root.dataset.active;
  root.style.setProperty("--rx", "0deg");
  root.style.setProperty("--ry", "0deg");
};

root.addEventListener("pointermove", (event) => {
  if (event.pointerType === "touch") return; // A finger is scrolling, not aiming.
  const box = root.getBoundingClientRect();
  root.dataset.active = "";
  aim((event.clientX - box.left) / box.width - 0.5, (event.clientY - box.top) / box.height - 0.5);
});
root.addEventListener("pointerleave", rest);

// Keyboard users get the same response: the card leans towards them.
root.addEventListener("focusin", (event) => {
  if (event.target.matches(":focus-visible")) aim(0, -0.4);
});
root.addEventListener("focusout", rest);`,
  }),
  render: {
    "react-tailwind": (spec) => {
      const t = { ...spec.tokens, border: compact(spec.tokens.border) };
      const { ease, ms } = cssMotion(spec);
      return tsx(`import { type PointerEvent, useRef } from "react";

const MAX_TILT = 10; // degrees
const EASE = "${ease}";

${DETAILS}

${POINT}

export function ${spec.name}() {
  const root = useRef<HTMLDivElement>(null);

  // Written straight to CSS variables: following the pointer never re-renders React.
  const aim = (x: number, y: number) => {
    const style = root.current?.style;
    style?.setProperty("--rx", \`\${-y * 2 * MAX_TILT}deg\`);
    style?.setProperty("--ry", \`\${x * 2 * MAX_TILT}deg\`);
    style?.setProperty("--mx", \`\${(x + 0.5) * 100}%\`);
    style?.setProperty("--my", \`\${(y + 0.5) * 100}%\`);
  };
  const rest = () => {
    root.current?.removeAttribute("data-active");
    root.current?.style.setProperty("--rx", "0deg");
    root.current?.style.setProperty("--ry", "0deg");
  };

  return (
    // The outer box never moves, so the pointer cannot fall off a card that is tilting away.
    <div
      ref={root}
      className="group flex w-full justify-center perspective-[900px]"
      onPointerLeave={rest}
      onFocus={(event) => event.target.matches(":focus-visible") && aim(0, -0.4)}
      onBlur={rest}
    >
      <div
        className="flex w-[min(100%,340px)]"
        onPointerMove={(event) => {
          if (event.pointerType === "touch") return;
          const { x, y } = locate(event);
          root.current?.setAttribute("data-active", "");
          aim(x, y);
        }}
      >
        <article
          className="${cardClass(t).replace("w-[min(100%,340px)]", "w-full")} [transform:rotateX(var(--rx,0deg))_rotateY(var(--ry,0deg))] transition-transform duration-[${ms}ms] group-data-active:duration-[140ms] motion-reduce:[transform:none]"
          style={{ transitionTimingFunction: EASE }}
        >
${ticket(t)}
        </article>
      </div>
    </div>
  );
}`);
    },

    motion: (spec) => {
      const t = { ...spec.tokens, border: compact(spec.tokens.border) };
      return tsx(`import { type PointerEvent, useRef } from "react";
import { animate, motion, useMotionValue, useReducedMotion } from "motion/react";

const MAX_TILT = 10; // degrees
const FOLLOW = { duration: 0.14, ease: "easeOut" } as const;
const RELEASE = ${motionTransition(spec)} as const;

${DETAILS}

${POINT}

export function ${spec.name}() {
  const root = useRef<HTMLDivElement>(null);
  const reduced = useReducedMotion();
  const rotateX = useMotionValue(0);
  const rotateY = useMotionValue(0);

  const aim = (x: number, y: number) => {
    root.current?.style.setProperty("--mx", \`\${(x + 0.5) * 100}%\`);
    root.current?.style.setProperty("--my", \`\${(y + 0.5) * 100}%\`);
    if (reduced) return;
    animate(rotateX, -y * 2 * MAX_TILT, FOLLOW);
    animate(rotateY, x * 2 * MAX_TILT, FOLLOW);
  };
  const rest = () => {
    animate(rotateX, 0, RELEASE);
    animate(rotateY, 0, RELEASE);
  };

  return (
    // The outer box never moves, so the pointer cannot fall off a card that is tilting away.
    <div
      ref={root}
      className="group w-[min(100%,340px)] perspective-[900px]"
      onPointerMove={(event) => {
        if (event.pointerType === "touch") return;
        const { x, y } = locate(event);
        aim(x, y);
      }}
      onPointerLeave={rest}
      onFocus={(event) => event.target.matches(":focus-visible") && aim(0, -0.4)}
      onBlur={rest}
    >
      <motion.article
        className="${cardClass(t).replace("w-[min(100%,340px)] ", "")}"
        style={{ rotateX, rotateY }}
      >
${ticket(t).replace(/^ {2}/gm, "")}
      </motion.article>
    </div>
  );
}`);
    },

    gsap: (spec) => {
      const t = { ...spec.tokens, border: compact(spec.tokens.border) };
      const { imports, setup } = gsapMotion(spec);
      return tsx(`import { type PointerEvent, useRef } from "react";
import { useGSAP } from "@gsap/react";
import gsap from "gsap";
${imports}
${setup}
const MAX_TILT = 10; // degrees

${DETAILS}

${POINT}

export function ${spec.name}() {
  const root = useRef<HTMLDivElement>(null);
  const card = useRef<HTMLElement>(null);
  const { contextSafe } = useGSAP({ scope: root });

  const aim = contextSafe((x: number, y: number) => {
    gsap.set(root.current, { "--mx": \`\${(x + 0.5) * 100}%\`, "--my": \`\${(y + 0.5) * 100}%\` });
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    gsap.to(card.current, { rotationX: -y * 2 * MAX_TILT, rotationY: x * 2 * MAX_TILT, duration: 0.14, ease: "power2.out", overwrite: true });
  });
  const rest = contextSafe(() => {
    gsap.to(card.current, { rotationX: 0, rotationY: 0, duration: DURATION, ease: EASE, overwrite: true });
  });

  return (
    // The outer box never moves, so the pointer cannot fall off a card that is tilting away.
    <div
      ref={root}
      className="group w-[min(100%,340px)] perspective-[900px]"
      onPointerMove={(event) => {
        if (event.pointerType === "touch") return;
        const { x, y } = locate(event);
        aim(x, y);
      }}
      onPointerLeave={() => rest()}
      onFocus={(event) => event.target.matches(":focus-visible") && aim(0, -0.4)}
      onBlur={() => rest()}
    >
      <article ref={card} className="${cardClass(t).replace("w-[min(100%,340px)] ", "")}">
${ticket(t).replace(/^ {2}/gm, "")}
      </article>
    </div>
  );
}`, "gsap");
    },
  },
};
