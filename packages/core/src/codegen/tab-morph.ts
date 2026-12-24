import type { Pattern } from "./shared.ts";
import { compact, cssMotion, gsapMotion, motionTransition, tsx } from "./shared.ts";

const TABS = `const TABS = [
  { label: "Today", rows: [["High water", "06:12"], ["Low water", "12:31"]] },
  { label: "Tomorrow", rows: [["High water", "06:58"], ["Low water", "13:16"], ["High water", "19:20"], ["Low water", "01:41"]] },
  { label: "Weekend", rows: [["Saturday", "Spring tide, 5.8 m"], ["Sunday", "Spring tide, 6.1 m"], ["Best window", "08:40 to 11:10"]] },
];`;

const KEYS = `  const onKeyDown = (event: KeyboardEvent) => {
    const last = TABS.length - 1;
    const next = { ArrowRight: active === last ? 0 : active + 1, ArrowLeft: active === 0 ? last : active - 1, Home: 0, End: last }[event.key];
    if (next === undefined) return;
    event.preventDefault();
    select(next);
    tabs.current[next]?.focus();
  };`;

function tabList(t: { border: string; muted: string; text: string }, bar: string): string {
  return `      <div role="tablist" aria-label="Tide times" className="relative flex border-b border-[${t.border}]" onKeyDown={onKeyDown}>
        {TABS.map((tab, i) => (
          <button
            key={tab.label}
            ref={(node) => {
              tabs.current[i] = node;
            }}
            type="button"
            role="tab"
            id={\`\${id}-tab-\${i}\`}
            aria-selected={i === active}
            aria-controls={\`\${id}-panel-\${i}\`}
            tabIndex={i === active ? 0 : -1}
            className="cursor-pointer border-0 bg-transparent px-4 py-3 font-medium text-[${t.muted}] outline-offset-[-4px] transition-colors duration-200 focus-visible:outline-2 focus-visible:outline-[${t.text}] aria-selected:text-[${t.text}]"
            onClick={() => select(i)}
          >
            {tab.label}
          </button>
        ))}
${bar}
      </div>`;
}

const rows = (t: { border: string; muted: string; padding: number }, pad: number) =>
  `<dl className="m-0 px-[${t.padding}px] py-2">
  {tab.rows.map(([term, value], row) => (
    <div key={row} className="flex justify-between gap-4 border-t border-[${t.border}] py-2.5 first:border-t-0">
      <dt className="text-[${t.muted}]">{term}</dt>
      <dd className="m-0 tabular-nums">{value}</dd>
    </div>
  ))}
</dl>`.replace(/^/gm, " ".repeat(pad));

const shell = (t: { radius: number; border: string; surface: string; fontSize: number; text: string }) =>
  `w-[min(100%,400px)] overflow-hidden rounded-[${t.radius}px] border border-[${t.border}] bg-[${t.surface}] text-[${t.fontSize}px] text-[${t.text}]`;

export const tabMorph: Pattern = {
  title: "Smooth tab morph",
  play: 'const tabs = root.querySelectorAll(\'[role="tab"]\'); tabs[(turn + 1) % tabs.length].click();',
  parts: () => ({
        root: "tabs",
        css: `
.tabs { width: min(100%, 400px); overflow: hidden; border: 1px solid var(--border); border-radius: var(--radius); background: var(--surface); }
.tab-list { position: relative; display: flex; border-bottom: 1px solid var(--border); }
.tab-list button { padding: 12px 16px; border: 0; background: none; color: var(--muted); font: inherit; font-weight: 500; cursor: pointer; transition: color 200ms; }
.tab-list button[aria-selected="true"] { color: var(--text); }
.tab-list button:focus-visible { outline-offset: -4px; }

/* One 100 px bar, moved and stretched. Only the compositor works. */
.tab-bar { position: absolute; left: 0; bottom: -1px; width: 100px; height: 2px; background: var(--accent); transform-origin: 0 50%; transition: transform var(--duration) var(--ease); }

/* The height is the one property that has to be laid out: the card itself changes size. */
.tab-panels { position: relative; transition: height var(--duration) var(--ease); }
.tab-panels [role="tabpanel"] { position: absolute; inset: 0 0 auto; transition: opacity 180ms, translate var(--duration) var(--ease), visibility 180ms; }
.tab-panels [role="tabpanel"]:not([data-active]) { visibility: hidden; opacity: 0; translate: calc(var(--side) * 24px) 0; }
.tab-panels [role="tabpanel"]:focus-visible { outline-offset: -4px; border-radius: var(--radius); }

.tabs dl { margin: 0; padding: 8px var(--padding); }
.tabs dl div { display: flex; justify-content: space-between; gap: 16px; padding: 10px 0; }
.tabs dl div + div { border-top: 1px solid var(--border); }
.tabs dt { color: var(--muted); }
.tabs dd { margin: 0; font-variant-numeric: tabular-nums; }

.tabs:not([data-ready]) * { transition: none; }
@media (prefers-reduced-motion: reduce) {
  .tab-bar, .tab-panels, .tab-panels [role="tabpanel"] { transition: none; }
}`,
        html: `
<div class="tabs">
  <div class="tab-list" role="tablist" aria-label="Tide times">
    <button type="button" role="tab" id="tab-0" aria-controls="panel-0" aria-selected="true">Today</button>
    <button type="button" role="tab" id="tab-1" aria-controls="panel-1" aria-selected="false">Tomorrow</button>
    <button type="button" role="tab" id="tab-2" aria-controls="panel-2" aria-selected="false">Weekend</button>
    <span class="tab-bar" aria-hidden="true"></span>
  </div>
  <div class="tab-panels">
    <div role="tabpanel" id="panel-0" aria-labelledby="tab-0" tabindex="0">
      <dl>
        <div><dt>High water</dt><dd>06:12</dd></div>
        <div><dt>Low water</dt><dd>12:31</dd></div>
      </dl>
    </div>
    <div role="tabpanel" id="panel-1" aria-labelledby="tab-1" tabindex="0">
      <dl>
        <div><dt>High water</dt><dd>06:58</dd></div>
        <div><dt>Low water</dt><dd>13:16</dd></div>
        <div><dt>High water</dt><dd>19:20</dd></div>
        <div><dt>Low water</dt><dd>01:41</dd></div>
      </dl>
    </div>
    <div role="tabpanel" id="panel-2" aria-labelledby="tab-2" tabindex="0">
      <dl>
        <div><dt>Saturday</dt><dd>Spring tide, 5.8 m</dd></div>
        <div><dt>Sunday</dt><dd>Spring tide, 6.1 m</dd></div>
        <div><dt>Best window</dt><dd>08:40 to 11:10</dd></div>
      </dl>
    </div>
  </div>
</div>`,
        js: `
const bar = root.querySelector(".tab-bar");
const stage = root.querySelector(".tab-panels");
const tabs = [...root.querySelectorAll('[role="tab"]')];
const panels = [...root.querySelectorAll('[role="tabpanel"]')];
let active = 0;

const draw = () => {
  tabs.forEach((tab, i) => {
    tab.setAttribute("aria-selected", String(i === active));
    tab.tabIndex = i === active ? 0 : -1;
    panels[i].toggleAttribute("data-active", i === active);
    panels[i].style.setProperty("--side", Math.sign(i - active)); // Leave towards your own side.
  });
  bar.style.transform = \`translateX(\${tabs[active].offsetLeft}px) scaleX(\${tabs[active].offsetWidth / 100})\`;
  stage.style.height = \`\${panels[active].offsetHeight}px\`;
};

tabs.forEach((tab, i) => tab.addEventListener("click", () => { active = i; draw(); }));
root.querySelector('[role="tablist"]').addEventListener("keydown", (event) => {
  const last = tabs.length - 1;
  const next = { ArrowRight: active === last ? 0 : active + 1, ArrowLeft: active === 0 ? last : active - 1, Home: 0, End: last }[event.key];
  if (next === undefined) return;
  event.preventDefault();
  active = next;
  draw();
  tabs[active].focus();
});

draw();
const observer = new ResizeObserver(draw);
observer.observe(root.querySelector('[role="tablist"]'));
requestAnimationFrame(() => requestAnimationFrame(() => { root.dataset.ready = ""; }));`,
        cleanup: "observer.disconnect();",
  }),
  render: {
    "react-tailwind": (spec) => {
      const t = { ...spec.tokens, border: compact(spec.tokens.border) };
      const { ease, ms } = cssMotion(spec);
      return tsx(`import { type KeyboardEvent, useId, useLayoutEffect, useRef, useState } from "react";

const EASE = "${ease}";

${TABS}

export function ${spec.name}() {
  const id = useId();
  const tabs = useRef<(HTMLButtonElement | null)[]>([]);
  const panels = useRef<(HTMLDivElement | null)[]>([]);
  const [active, setActive] = useState(0);
  const [box, setBox] = useState<{ left: number; width: number; height: number }>();
  const select = setActive;

  // Fires once on observe, then whenever the tab or its panel changes size.
  useLayoutEffect(() => {
    const tab = tabs.current[active];
    const panel = panels.current[active];
    if (!tab || !panel) return;
    const observer = new ResizeObserver(() => setBox({ left: tab.offsetLeft, width: tab.offsetWidth, height: panel.offsetHeight }));
    observer.observe(tab);
    observer.observe(panel);
    return () => observer.disconnect();
  }, [active]);

${KEYS}

  return (
    <div className="${shell(t)}">
${tabList(
  t,
  `        {/* One 100 px bar, moved and stretched. Only the compositor works. */}
        {box && (
          <span
            aria-hidden="true"
            className="absolute -bottom-px left-0 h-0.5 w-[100px] origin-left bg-[${t.accent}] transition-transform duration-[${ms}ms] motion-reduce:transition-none"
            style={{ transform: \`translateX(\${box.left}px) scaleX(\${box.width / 100})\`, transitionTimingFunction: EASE }}
          />
        )}`,
)}

      {/* The height is the one property that has to be laid out: the card itself changes size. */}
      <div
        className="relative transition-[height] duration-[${ms}ms] motion-reduce:transition-none"
        style={{ height: box?.height, transitionTimingFunction: EASE }}
      >
        {TABS.map((tab, i) => (
          <div
            key={tab.label}
            ref={(node) => {
              panels.current[i] = node;
            }}
            role="tabpanel"
            id={\`\${id}-panel-\${i}\`}
            aria-labelledby={\`\${id}-tab-\${i}\`}
            tabIndex={0}
            className={[
              "inset-x-0 top-0 transition-[opacity,translate,visibility] duration-200 ease-out motion-reduce:transition-none",
              "outline-offset-[-4px] focus-visible:outline-2 focus-visible:outline-[${t.text}]",
              box ? "absolute" : i === active ? "relative" : "absolute",
              i === active ? "visible opacity-100" : i < active ? "invisible -translate-x-6 opacity-0" : "invisible translate-x-6 opacity-0",
            ].join(" ")}
          >
${rows(t, 12)}
          </div>
        ))}
      </div>
    </div>
  );
}`);
    },

    motion: (spec) => {
      const t = { ...spec.tokens, border: compact(spec.tokens.border) };
      return tsx(`import { type KeyboardEvent, useId, useLayoutEffect, useRef, useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";

const MORPH = ${motionTransition(spec)} as const;

${TABS}

/** A panel leaves towards the side its tab is on, and the next one arrives from the other side. */
const SLIDE = {
  enter: (side: number) => ({ opacity: 0, x: side * 24 }),
  center: { opacity: 1, x: 0 },
  exit: (side: number) => ({ opacity: 0, x: side * -24 }),
};

export function ${spec.name}() {
  const id = useId();
  const tabs = useRef<(HTMLButtonElement | null)[]>([]);
  const panel = useRef<HTMLDivElement>(null);
  const [{ active, side }, setState] = useState({ active: 0, side: 1 });
  const [height, setHeight] = useState<number>();
  const reduced = useReducedMotion();
  const transition = reduced ? { duration: 0 } : MORPH;
  const select = (next: number) => setState((now) => ({ active: next, side: Math.sign(next - now.active) || now.side }));
  const tab = TABS[active]!;

  useLayoutEffect(() => {
    const node = panel.current;
    if (!node) return;
    const observer = new ResizeObserver(() => setHeight(node.offsetHeight));
    observer.observe(node);
    return () => observer.disconnect();
  }, [active]);

${KEYS}

  return (
    <div className="${shell(t)}">
${tabList(t, "").trimEnd().replace(
  `            {tab.label}
          </button>
        ))}`,
  `            {tab.label}
            {i === active && <motion.span layoutId={\`\${id}-bar\`} aria-hidden="true" className="absolute inset-x-0 -bottom-px h-0.5 bg-[${t.accent}]" transition={transition} />}
          </button>
        ))}`,
).replace('className="cursor-pointer border-0', 'className="relative cursor-pointer border-0').replace(/\n\n( {6}<\/div>)/, "\n$1").replace("{`${id}-panel-${i}`}", "{`${id}-panel`}")}

      {/* The height is the one property that has to be laid out: the card itself changes size. */}
      <motion.div className="relative overflow-hidden" initial={false} animate={{ height: height ?? "auto" }} transition={transition}>
        <AnimatePresence initial={false} custom={side} mode="popLayout">
          <motion.div
            key={active}
            ref={panel}
            role="tabpanel"
            id={\`\${id}-panel\`}
            aria-labelledby={\`\${id}-tab-\${active}\`}
            tabIndex={0}
            className="outline-offset-[-4px] focus-visible:outline-2 focus-visible:outline-[${t.text}]"
            custom={side}
            variants={SLIDE}
            initial="enter"
            animate="center"
            exit="exit"
            transition={reduced ? { duration: 0 } : { ...MORPH, opacity: { duration: 0.18 } }}
          >
${rows(t, 12)}
          </motion.div>
        </AnimatePresence>
      </motion.div>
    </div>
  );
}`);
    },

    gsap: (spec) => {
      const t = { ...spec.tokens, border: compact(spec.tokens.border) };
      const { imports, setup } = gsapMotion(spec);
      return tsx(`import { type KeyboardEvent, useId, useRef, useState } from "react";
import { useGSAP } from "@gsap/react";
import gsap from "gsap";
${imports}
${setup}

${TABS}

export function ${spec.name}() {
  const id = useId();
  const root = useRef<HTMLDivElement>(null);
  const bar = useRef<HTMLSpanElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const placed = useRef(false);
  const tabs = useRef<(HTMLButtonElement | null)[]>([]);
  const panels = useRef<(HTMLDivElement | null)[]>([]);
  const [active, setActive] = useState(0);
  const select = setActive;

  useGSAP(() => {
    const tab = tabs.current[active];
    const panel = panels.current[active];
    if (!tab || !panel) return;
    const still = !placed.current || window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    placed.current = true;
    const morph = { duration: still ? 0 : DURATION, ease: EASE, overwrite: true };
    gsap.to(bar.current, { x: tab.offsetLeft, scaleX: tab.offsetWidth / 100, ...morph });
    gsap.to(stage.current, { height: panel.offsetHeight, ...morph });
    panels.current.forEach((node, i) => {
      gsap.to(node, { autoAlpha: i === active ? 1 : 0, x: Math.sign(i - active) * 24, duration: still ? 0 : 0.2, ease: "power2.out", overwrite: true });
    });
  }, { scope: root, dependencies: [active] });

${KEYS}

  return (
    <div ref={root} className="${shell(t)}">
${tabList(
  t,
  `        {/* One 100 px bar, moved and stretched. Only the compositor works. */}
        <span ref={bar} aria-hidden="true" className="absolute -bottom-px left-0 h-0.5 w-[100px] origin-left bg-[${t.accent}]" />`,
)}

      {/* The height is the one property that has to be laid out: the card itself changes size. */}
      <div ref={stage} className="relative">
        {TABS.map((tab, i) => (
          <div
            key={tab.label}
            ref={(node) => {
              panels.current[i] = node;
            }}
            role="tabpanel"
            id={\`\${id}-panel-\${i}\`}
            aria-labelledby={\`\${id}-tab-\${i}\`}
            tabIndex={0}
            className="absolute inset-x-0 top-0 outline-offset-[-4px] focus-visible:outline-2 focus-visible:outline-[${t.text}]"
          >
${rows(t, 12)}
          </div>
        ))}
      </div>
    </div>
  );
}`, "gsap");
    },
  },
};
