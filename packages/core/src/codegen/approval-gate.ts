import { bezierCss } from "../easing.ts";
import type { ComponentSpec } from "../schema.ts";
import type { Pattern } from "./shared.ts";
import { compact, cssMotion, gsapMotion, motionTransition, seconds, tsx } from "./shared.ts";

const PATIENCE = 4000;
const STATUS = {
  waiting: "Nothing happens until you decide.",
  armed: "Press again within 4 seconds.",
  approved: "Approved. The move has started.",
  declined: "Declined. Nothing was changed.",
};
const PLACE = { waiting: 0.38, armed: 0.38, approved: 1, declined: 0 };
const DOORS = { waiting: 0, armed: 0.3, approved: 1, declined: 0 };

const object = (value: Record<string, string | number>) => `{\n${Object.entries(value).map(([key, one]) => `  ${key}: ${typeof one === "string" ? `"${one}"` : one},`).join("\n")}\n}`;
const inline = (value: Record<string, number>) => `{ ${Object.entries(value).map(([key, one]) => `${key}: ${one}`).join(", ")} }`;

const HEAD = `const PATIENCE = ${PATIENCE}; // How long the second press is awaited, in milliseconds
const STATUS = ${object(STATUS)};
type State = keyof typeof STATUS;
/** How far along its way the request is, and how far apart the two doors are. */
const PLACE = ${inline(PLACE)};
const DOORS = ${inline(DOORS)};

interface Props {
  request?: string;
  onDecide?: (approved: boolean) => void;
}`;

const LOGIC = `  const [state, setState] = useState<State>("waiting");
  const main = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (state !== "armed") return;
    const timer = setTimeout(() => setState("waiting"), PATIENCE);
    return () => clearTimeout(timer);
  }, [state]);

  // One press can be an accident. Two in a row are a decision.
  const press = () => {
    if (state === "waiting") return setState("armed");
    if (state === "armed") onDecide?.(true);
    setState(state === "armed" ? "approved" : "waiting");
  };
  const decline = () => {
    setState("declined");
    onDecide?.(false);
    // This button is about to leave, so the focus moves to the one that stays.
    main.current?.focus();
  };`;

type Look = ComponentSpec["tokens"];
const look = ({ tokens }: ComponentSpec): Look => ({ ...tokens, border: compact(tokens.border) });

function markup(t: Look, parts: { root?: string; rail: string; top: string; bottom: string; tag: string }): string {
  const button = `cursor-pointer rounded-full px-5 py-2.5 font-medium outline-offset-2 focus-visible:outline-2 focus-visible:outline-[${t.text}]`;
  const label = "col-start-1 row-start-1";
  return `    <section${parts.root ?? ""} aria-label="Approval" className="w-[min(100%,400px)] rounded-[${t.radius}px] border border-[${t.border}] bg-[${t.surface}] p-[${t.padding}px] text-[${t.fontSize}px] text-[${t.text}]">
      <p className="m-0 text-[${t.muted}]">The agent wants to</p>
      <h2 className="m-0 mt-0.5 text-xl leading-snug font-semibold tracking-tight">{request}</h2>

      <div aria-hidden="true" className="relative my-5 h-16 overflow-hidden rounded-[${Math.max(4, t.radius - 6)}px] bg-[${t.background}]">
        <span className="absolute inset-x-5 top-1/2 h-px bg-[${t.border}]" />
        <${parts.tag} ${parts.top} className="absolute top-0 left-[calc(50%-3px)] h-1/2 w-1.5 rounded-b-sm bg-[${t.muted}]" />
        <${parts.tag} ${parts.bottom} className="absolute bottom-0 left-[calc(50%-3px)] h-1/2 w-1.5 rounded-t-sm bg-[${t.muted}]" />
        {/* The rail is exactly as wide as the trip, so 100 % of it is the whole way. */}
        <${parts.tag} ${parts.rail} className="absolute top-[calc(50%-10px)] right-10 left-5">
          <span className="block size-5 rounded-full bg-[${t.accent}]" />
        </${parts.tag}>
      </div>

      <p role="status" className="m-0 text-[${t.muted}]">{STATUS[state]}</p>
      <div className="mt-4 flex flex-wrap gap-2">
        {/* The three labels share one cell, so the button never changes size under the pointer. */}
        <button ref={main} type="button" className="grid ${button} border border-transparent bg-[${t.accent}] text-[${t.accentText}]" onClick={press}>
          <span className={\`${label} \${state === "waiting" ? "" : "invisible"}\`}>Approve</span>
          <span className={\`${label} \${state === "armed" ? "" : "invisible"}\`}>Confirm</span>
          <span className={\`${label} \${state === "approved" || state === "declined" ? "" : "invisible"}\`}>Start over</span>
        </button>
        <button type="button" className={\`${button} border border-[${t.border}] bg-transparent text-[${t.text}] hover:bg-[${t.raised}] \${state === "waiting" || state === "armed" ? "" : "invisible"}\`} onClick={decline}>
          Decline
        </button>
      </div>
    </section>`;
}

export const approvalGate: Pattern = {
  title: "Approval gate",
  play: 'const [main] = root.querySelectorAll("button"); main.click(); if (root.dataset.state === "armed") main.click();',
  parts: () => ({
    root: "gate",
    css: `
.gate { --place: ${PLACE.waiting}; --doors: 0; width: min(100%, 400px); padding: var(--padding); border: 1px solid var(--border); border-radius: var(--radius); background: var(--surface); }
.gate[data-state="armed"] { --doors: ${DOORS.armed}; }
.gate[data-state="approved"] { --place: 1; --doors: 1; }
.gate[data-state="declined"] { --place: 0; }

.gate p { margin: 0; color: var(--muted); }
.gate h2 { margin: 2px 0 0; font-size: 20px; line-height: 1.35; letter-spacing: -0.015em; }

.gate-path { position: relative; height: 64px; margin: 20px 0; overflow: hidden; border-radius: max(4px, var(--radius) - 6px); background: var(--background); }
.gate-line { position: absolute; inset: 50% 20px auto; height: 1px; background: var(--border); }
.gate-door { position: absolute; left: calc(50% - 3px); width: 6px; height: 50%; background: var(--muted); transition: transform var(--duration) var(--ease); }
.gate-top { top: 0; border-radius: 0 0 2px 2px; transform: translateY(calc(var(--doors) * -100%)); }
.gate-bottom { bottom: 0; border-radius: 2px 2px 0 0; transform: translateY(calc(var(--doors) * 100%)); }
/* The rail is exactly as wide as the trip, so 100 % of it is the whole way. */
.gate-rail { position: absolute; inset: calc(50% - 10px) 40px auto 20px; transform: translateX(calc(var(--place) * 100%)); transition: transform var(--duration) var(--ease); }
.gate-rail span { display: block; width: 20px; height: 20px; border-radius: 50%; background: var(--accent); }
/* Going back is short and has no bounce: the decision is already made. */
.gate:not([data-state="approved"]) :is(.gate-door, .gate-rail) { transition: transform var(--exit) var(--exit-ease); }

.gate-actions { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 16px; }
.gate-actions button { padding: 10px 20px; border: 1px solid var(--border); border-radius: 999px; background: none; color: var(--text); font: inherit; font-weight: 500; cursor: pointer; }
.gate-actions button:last-child:hover { background: var(--raised); }
/* The three labels share one cell, so the button never changes size under the pointer. */
.gate-actions .gate-main { display: grid; border-color: transparent; background: var(--accent); color: var(--accent-text); }
.gate-main span { grid-area: 1 / 1; visibility: hidden; }
.gate[data-state="waiting"] .gate-main span:nth-child(1),
.gate[data-state="armed"] .gate-main span:nth-child(2),
.gate:is([data-state="approved"], [data-state="declined"]) .gate-main span:nth-child(3) { visibility: visible; }
.gate:is([data-state="approved"], [data-state="declined"]) .gate-actions button:last-child { visibility: hidden; }

@media (prefers-reduced-motion: reduce) {
  .gate[data-state] :is(.gate-door, .gate-rail) { transition: none; }
}`,
    html: `
<section class="gate" data-state="waiting" aria-label="Approval">
  <p>The agent wants to</p>
  <h2>Move Tern to berth 14</h2>
  <div class="gate-path" aria-hidden="true">
    <span class="gate-line"></span>
    <span class="gate-door gate-top"></span>
    <span class="gate-door gate-bottom"></span>
    <div class="gate-rail"><span></span></div>
  </div>
  <p role="status">${STATUS.waiting}</p>
  <div class="gate-actions">
    <button type="button" class="gate-main"><span>Approve</span><span>Confirm</span><span>Start over</span></button>
    <button type="button">Decline</button>
  </div>
</section>`,
    js: `
const PATIENCE = ${PATIENCE}; // How long the second press is awaited, in milliseconds.
const STATUS = ${object(STATUS)};
const [main, decline] = root.querySelectorAll("button");
let timer = 0;

const enter = (state) => {
  clearTimeout(timer);
  root.dataset.state = state;
  root.querySelector('[role="status"]').textContent = STATUS[state];
  if (state === "armed") timer = setTimeout(() => enter("waiting"), PATIENCE);
};

// One press can be an accident. Two in a row are a decision.
main.addEventListener("click", () => enter({ waiting: "armed", armed: "approved" }[root.dataset.state] ?? "waiting"));
decline.addEventListener("click", () => {
  enter("declined");
  // This button is about to leave, so the focus moves to the one that stays.
  main.focus();
});`,
    cleanup: "clearTimeout(timer);",
  }),
  render: {
    "react-tailwind": (spec) => {
      const { ease, ms } = cssMotion(spec);
      return tsx(`import { useEffect, useRef, useState } from "react";

const OPEN = "transform ${ms}ms ${ease}";
// Going back is short and has no bounce: the decision is already made.
const BACK = "transform ${spec.motion.exitMs}ms ${bezierCss(spec.motion.exitBezier)}";

${HEAD}

export function ${spec.name}({ request = "Move Tern to berth 14", onDecide }: Props) {
${LOGIC}
  const transition = state === "approved" ? OPEN : BACK;

  return (
${markup(look(spec), {
  tag: "div",
  top: "style={{ transition, transform: `translateY(${DOORS[state] * -100}%)` }}",
  bottom: "style={{ transition, transform: `translateY(${DOORS[state] * 100}%)` }}",
  rail: "style={{ transition, transform: `translateX(${PLACE[state] * 100}%)` }}",
}).replace(/(<div style=\{\{ transition[^\n]*className=")/g, "$1motion-reduce:![transition:none] ")}
  );
}`);
    },

    motion: (spec) =>
      tsx(`import { useEffect, useRef, useState } from "react";
import { motion, useReducedMotion } from "motion/react";

const OPEN = ${motionTransition(spec)} as const;
// Going back is short and has no bounce: the decision is already made.
const BACK = { duration: ${seconds(spec.motion.exitMs)}, ease: [${spec.motion.exitBezier.join(", ")}] } as const;

${HEAD}

export function ${spec.name}({ request = "Move Tern to berth 14", onDecide }: Props) {
  const reduced = useReducedMotion();
${LOGIC}
  const transition = reduced ? { duration: 0 } : state === "approved" ? OPEN : BACK;

  return (
${markup(look(spec), {
  tag: "motion.div",
  top: "initial={false} animate={{ y: `${DOORS[state] * -100}%` }} transition={transition}",
  bottom: "initial={false} animate={{ y: `${DOORS[state] * 100}%` }} transition={transition}",
  rail: "initial={false} animate={{ x: `${PLACE[state] * 100}%` }} transition={transition}",
})}
  );
}`),

    gsap: (spec) => {
      const { imports, setup } = gsapMotion(spec, true);
      return tsx(`import { useEffect, useRef, useState } from "react";
import { useGSAP } from "@gsap/react";
import gsap from "gsap";
${imports}
${setup}
const BACK = ${seconds(spec.motion.exitMs)};

${HEAD}

export function ${spec.name}({ request = "Move Tern to berth 14", onDecide }: Props) {
  const root = useRef<HTMLElement>(null);
  const placed = useRef(false);
${LOGIC}

  useGSAP(() => {
    const still = !placed.current || window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    placed.current = true;
    // Going back is short and has no bounce: the decision is already made.
    const move = { duration: still ? 0 : state === "approved" ? DURATION : BACK, ease: state === "approved" ? EASE : LEAVE, overwrite: true };
    gsap.to("[data-top]", { yPercent: DOORS[state] * -100, ...move });
    gsap.to("[data-bottom]", { yPercent: DOORS[state] * 100, ...move });
    gsap.to("[data-rail]", { xPercent: PLACE[state] * 100, ...move });
  }, { scope: root, dependencies: [state] });

  return (
${markup(look(spec), { root: " ref={root}", tag: "div", top: 'data-top=""', bottom: 'data-bottom=""', rail: 'data-rail=""' })}
  );
}`, "gsap");
    },
  },
};
