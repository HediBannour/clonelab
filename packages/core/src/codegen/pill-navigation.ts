import type { Pattern } from "./shared.ts";
import { compact, cssMotion, gsapMotion, motionTransition, tsx } from "./shared.ts";

const LINKS = `const LINKS = [
  { label: "Overview", href: "#overview" },
  { label: "Tides", href: "#tides" },
  { label: "Berths", href: "#berths" },
  { label: "Crew", href: "#crew" },
];`;

const PROPS = `interface Props {
  links?: { label: string; href: string }[];
  label?: string;
}`;

/** The measuring logic is the same in every React version: only the way the clip moves changes. */
const MEASURE = `  const list = useRef<HTMLUListElement>(null);
  const [current, setCurrent] = useState(0);
  const [preview, setPreview] = useState<number | null>(null);
  const [clip, setClip] = useState<string>();
  const active = preview ?? current;

  // The observer also fires once on observe, so this covers the first paint, font loading and resizing.
  useLayoutEffect(() => {
    const root = list.current;
    const item = root?.children[active];
    if (!root || !(item instanceof HTMLElement)) return;
    const observer = new ResizeObserver(() => {
      const left = item.offsetLeft;
      const right = root.offsetWidth - left - item.offsetWidth;
      setClip(\`inset(0px \${right}px 0px \${left}px round 999px)\`);
    });
    observer.observe(root);
    return () => observer.disconnect();
  }, [active]);`;

function markup(t: { surface: string; border: string; muted: string; accent: string; accentText: string; text: string; fontSize: number }, layer: string): string {
  const link = "block rounded-full px-[clamp(8px,3.4vw,16px)] py-2 whitespace-nowrap no-underline";
  return `    <nav
      aria-label={label}
      className="relative inline-flex rounded-full border border-[${t.border}] bg-[${t.surface}] p-1 text-[${t.fontSize}px] font-medium"
    >
      <ul ref={list} className="relative m-0 flex list-none p-0" onPointerLeave={() => setPreview(null)}>
        {links.map((link, i) => (
          <li key={link.href}>
            <a
              href={link.href}
              aria-current={i === current ? "page" : undefined}
              className="${link} text-[${t.muted}] outline-offset-2 focus-visible:outline-2 focus-visible:outline-[${t.text}]"
              onPointerEnter={() => setPreview(i)}
              onFocus={() => setPreview(i)}
              onBlur={() => setPreview(null)}
              onClick={() => setCurrent(i)}
            >
              {link.label}
            </a>
          </li>
        ))}
      </ul>
${layer.replace("__LINK__", link)}
    </nav>`;
}

const copies = (t: { accentText: string }) => `        {links.map((link) => (
          <span key={link.href} className="__LINK__ text-[${t.accentText}]">
            {link.label}
          </span>
        ))}`;

export const pillNavigation: Pattern = {
  title: "Pill navigation",
  play: 'root.querySelectorAll("ul a")[[2, 1, 3, 0][turn % 4]].dispatchEvent(new PointerEvent("pointerenter"));',
  parts: () => ({
        root: "pill-nav",
        css: `
.pill-nav {
  position: relative;
  display: inline-flex;
  padding: 4px;
  border: 1px solid var(--border);
  border-radius: 999px;
  background: var(--surface);
  font-weight: 500;
}
.pill-nav ul { position: relative; display: flex; margin: 0; padding: 0; list-style: none; }
.pill-nav a { display: block; padding: 8px clamp(8px, 3.4vw, 16px); border-radius: 999px; color: var(--muted); text-decoration: none; white-space: nowrap; }

/* Without JavaScript the current page is still marked. */
.pill-nav:not([data-ready]) a[aria-current] { background: var(--accent); color: var(--accent-text); }

/* A second, decorative copy of the labels sits on the pill. Only the clip moves, so the text colour
   changes exactly at the pill's edge and nothing is laid out again. */
.pill-layer { position: absolute; inset: 4px; display: none; background: var(--accent); color: var(--accent-text); pointer-events: none; transition: clip-path var(--duration) var(--ease); }
.pill-nav[data-ready] .pill-layer { display: flex; }
.pill-layer span { padding: 8px clamp(8px, 3.4vw, 16px); white-space: nowrap; }

@media (prefers-reduced-motion: reduce) {
  .pill-layer { transition: none; }
}`,
        html: `
<nav class="pill-nav" aria-label="Main">
  <ul>
    <li><a href="#overview" aria-current="page">Overview</a></li>
    <li><a href="#tides">Tides</a></li>
    <li><a href="#berths">Berths</a></li>
    <li><a href="#crew">Crew</a></li>
  </ul>
  <div class="pill-layer" aria-hidden="true"><span>Overview</span><span>Tides</span><span>Berths</span><span>Crew</span></div>
</nav>`,
        js: `
const list = root.querySelector("ul");
const layer = root.querySelector(".pill-layer");
const links = [...list.querySelectorAll("a")];

const current = () => list.querySelector("[aria-current]");
const moveTo = (link) => {
  const item = link.parentElement;
  const right = list.offsetWidth - item.offsetLeft - item.offsetWidth;
  layer.style.clipPath = \`inset(0px \${right}px 0px \${item.offsetLeft}px round 999px)\`;
};

for (const link of links) {
  link.addEventListener("pointerenter", () => moveTo(link));
  link.addEventListener("focus", () => moveTo(link));
  link.addEventListener("blur", () => moveTo(current()));
  link.addEventListener("click", () => {
    current().removeAttribute("aria-current");
    link.setAttribute("aria-current", "page");
    moveTo(link);
  });
}
list.addEventListener("pointerleave", () => moveTo(current()));

const observer = new ResizeObserver(() => moveTo(current()));
observer.observe(list);
moveTo(current());
root.dataset.ready = "";`,
        cleanup: "observer.disconnect();",
  }),
  render: {
    "react-tailwind": (spec) => {
      const t = { ...spec.tokens, border: compact(spec.tokens.border) };
      const { ease, ms } = cssMotion(spec);
      return tsx(`import { useLayoutEffect, useRef, useState } from "react";

const EASE = "${ease}";

${LINKS}

${PROPS}

export function ${spec.name}({ links = LINKS, label = "Main" }: Props) {
${MEASURE}

  return (
${markup(
  t,
  `      {/* A decorative copy of the labels. Only its clip moves, so the text colour changes at the pill's edge. */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-1 flex bg-[${t.accent}] transition-[clip-path] duration-[${ms}ms] motion-reduce:transition-none"
        style={{ clipPath: clip ?? "inset(0 100% 0 0)", transitionTimingFunction: EASE }}
      >
${copies(t)}
      </div>`,
)}
  );
}`);
    },

    motion: (spec) => {
      const t = { ...spec.tokens, border: compact(spec.tokens.border) };
      return tsx(`import { useLayoutEffect, useRef, useState } from "react";
import { motion, useReducedMotion } from "motion/react";

const GLIDE = ${motionTransition(spec)} as const;

${LINKS}

${PROPS}

export function ${spec.name}({ links = LINKS, label = "Main" }: Props) {
  const reduced = useReducedMotion();
${MEASURE}

  return (
${markup(
  t,
  `      {/* A decorative copy of the labels. Only its clip moves, so the text colour changes at the pill's edge. */}
      {clip && (
        <motion.div
          aria-hidden="true"
          className="pointer-events-none absolute inset-1 flex bg-[${t.accent}]"
          initial={false}
          animate={{ clipPath: clip }}
          transition={reduced ? { duration: 0 } : GLIDE}
        >
${copies(t).replace(/^/gm, "  ")}
        </motion.div>
      )}`,
)}
  );
}`);
    },

    gsap: (spec) => {
      const t = { ...spec.tokens, border: compact(spec.tokens.border) };
      const { imports, setup } = gsapMotion(spec);
      return tsx(`import { useLayoutEffect, useRef, useState } from "react";
import { useGSAP } from "@gsap/react";
import gsap from "gsap";
${imports}
${setup}

${LINKS}

${PROPS}

export function ${spec.name}({ links = LINKS, label = "Main" }: Props) {
  const layer = useRef<HTMLDivElement>(null);
  const placed = useRef(false);
${MEASURE}

  useGSAP(() => {
    if (!clip) return;
    const still = !placed.current || window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    placed.current = true;
    gsap.to(layer.current, { clipPath: clip, duration: still ? 0 : DURATION, ease: EASE, overwrite: true });
  }, [clip]);

  return (
${markup(
  t,
  `      {/* A decorative copy of the labels. Only its clip moves, so the text colour changes at the pill's edge. */}
      <div
        ref={layer}
        aria-hidden="true"
        className="pointer-events-none absolute inset-1 flex bg-[${t.accent}] [clip-path:inset(0px_100%_0px_0px_round_999px)]"
      >
${copies(t)}
      </div>`,
)}
  );
}`, "gsap");
    },
  },
};
