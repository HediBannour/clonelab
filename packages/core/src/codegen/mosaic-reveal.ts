import type { ComponentSpec } from "../schema.ts";
import type { Pattern } from "./shared.ts";
import { compact, cssMotion, gsapMotion, motionTransition, seconds, tsx } from "./shared.ts";

const COLUMNS = 8;
const ROWS = 5;

/** A harbour at night, drawn for this example. Any other picture works the same way. */
const PICTURE = `<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 480 300'><defs><linearGradient id='s' x2='0' y2='1'><stop stop-color='#101014'/><stop offset='1' stop-color='#5c5c66'/></linearGradient><linearGradient id='w' x2='0' y2='1'><stop stop-color='#3a3a42'/><stop offset='1' stop-color='#0c0c0f'/></linearGradient></defs><path fill='url(#s)' d='M0 0h480v190H0z'/><circle cx='352' cy='74' r='30' fill='#f2f2f5'/><path fill='#2c2c33' d='M0 190V142l62-30 54 34 70-58 86 66 74-32 134 44v24z'/><path fill='url(#w)' d='M0 190h480v110H0z'/><path stroke='#f2f2f5' stroke-width='3' stroke-linecap='round' d='M322 206h60M336 222h34M328 240h50M344 260h20' opacity='.7'/><path fill='#f2f2f5' d='M150 118l52 86h-52z'/><path fill='#c9c9d1' d='M142 132v72h-40z'/><path fill='#0c0c0f' d='M88 212h132l-18 24H106z'/></svg>`;
const DATA_URL = `data:image/svg+xml,${PICTURE.replace(/#/g, "%23").replace(/</g, "%3C").replace(/>/g, "%3E")}`;

/** Pieces nearer the middle come first. A small fixed shuffle keeps the rings from showing. */
const ORDER = Array.from({ length: COLUMNS * ROWS }, (_, i) => {
  const [x, y] = [i % COLUMNS, Math.floor(i / COLUMNS)];
  const away = Math.hypot((x - (COLUMNS - 1) / 2) * 0.9, (y - (ROWS - 1) / 2) * 1.2);
  return Math.round((away * 2.2 + ((i * 7) % 5) * 0.55) * 10) / 10;
});
const LAST = Math.max(...ORDER);
const step = (spec: ComponentSpec) => Math.max(10, Math.round(spec.motion.staggerMs || 60));

const DATA = `const COLUMNS = ${COLUMNS};
const ROWS = ${ROWS};
const STEP = __STEP__; // __UNIT__ between one ring of pieces and the next

// A harbour at night, drawn for this example. Put the address of your own picture here.
const PICTURE = "${DATA_URL}";

/** Pieces nearer the middle come first. A small fixed shuffle keeps the rings from showing. */
const PIECES = Array.from({ length: COLUMNS * ROWS }, (_, i) => {
  const [x, y] = [i % COLUMNS, Math.floor(i / COLUMNS)];
  const away = Math.hypot((x - (COLUMNS - 1) / 2) * 0.9, (y - (ROWS - 1) / 2) * 1.2);
  return { x, y, order: away * 2.2 + ((i * 7) % 5) * 0.55 };
});
const LAST = Math.max(...PIECES.map((piece) => piece.order));

const cut = (x: number, y: number) => ({
  backgroundImage: \`url("\${PICTURE}")\`,
  backgroundSize: \`\${COLUMNS * 100}% \${ROWS * 100}%\`,
  backgroundPosition: \`\${(x * 100) / (COLUMNS - 1)}% \${(y * 100) / (ROWS - 1)}%\`,
});`;
const data = (value: number, unit: string) => DATA.replace("__STEP__", String(value)).replace("__UNIT__", unit);

const figure = (t: { radius: number; border: string; surface: string }) => `grid aspect-[8/5] grid-cols-8 grid-rows-5 overflow-hidden rounded-[${t.radius}px] border border-[${t.border}] bg-[${t.surface}]`;
const again = (t: { muted: string; text: string; fontSize: number }, click: string) => `      <button
        type="button"
        className="mt-3 min-h-7 cursor-pointer border-0 bg-transparent p-0 text-[13px] text-[${t.muted}] underline underline-offset-4 outline-offset-4 hover:text-[${t.text}] focus-visible:outline-2 focus-visible:outline-[${t.text}]"
        onClick={${click}}
      >
        Play again
      </button>`;

export const mosaicReveal: Pattern = {
  title: "Mosaic image reveal",
  play: 'root.querySelector("button").click();',
  parts: (spec) => ({
    root: "mosaic",
    css: `
.mosaic { --step: ${step(spec)}ms; width: min(100%, 440px); margin: 0; }
.mosaic-picture {
  /* A harbour at night, drawn for this example. Put the address of your own picture here. */
  --picture: url("${DATA_URL}");
  position: relative;
  display: grid;
  grid-template: repeat(${ROWS}, minmax(0, 1fr)) / repeat(${COLUMNS}, minmax(0, 1fr));
  aspect-ratio: 8 / 5;
  overflow: hidden;
  border: 1px solid var(--border);
  border-radius: var(--radius);
  background: var(--surface);
}

/* Each piece shows its own part of the picture. Only opacity and scale move. */
.piece {
  background: var(--picture) calc(var(--x) * 100% / ${COLUMNS - 1}) calc(var(--y) * 100% / ${ROWS - 1}) / ${COLUMNS * 100}% ${ROWS * 100}%;
  animation: piece var(--duration) var(--ease) both;
  animation-delay: calc(var(--i) * var(--step));
}
/* The whole picture takes over at the end, so no hairline can show between two pieces. */
.mosaic-whole { position: absolute; inset: 0; background: var(--picture) 0 0 / 100% 100%; animation: whole 200ms linear both; animation-delay: calc(${LAST} * var(--step) + var(--duration)); }

.mosaic button { min-height: 28px; margin-top: 12px; padding: 0; border: 0; background: none; color: var(--muted); font: inherit; font-size: 13px; text-decoration: underline; text-underline-offset: 4px; cursor: pointer; }
.mosaic button:hover { color: var(--text); }

@keyframes piece { from { opacity: 0; scale: 0.5; } }
@keyframes whole { from { opacity: 0; } }

@media (prefers-reduced-motion: reduce) {
  .piece, .mosaic-whole { animation: none; }
}`,
    html: `
<figure class="mosaic">
  <div class="mosaic-picture" role="img" aria-label="A sailing boat in a harbour, under a full moon">
${ORDER.map((order, i) => `    <span class="piece" style="--x: ${i % COLUMNS}; --y: ${Math.floor(i / COLUMNS)}; --i: ${order}"></span>`).join("\n")}
    <span class="mosaic-whole"></span>
  </div>
  <button type="button">Play again</button>
</figure>`,
    js: `
root.querySelector("button").addEventListener("click", () => {
  for (const animation of root.getAnimations({ subtree: true })) {
    animation.cancel();
    animation.play();
  }
});`,
  }),
  render: {
    "react-tailwind": (spec) => {
      const t = { ...spec.tokens, border: compact(spec.tokens.border) };
      const { ease, ms } = cssMotion(spec);
      return tsx(`import { useState } from "react";

const EASE = "${ease}";
const DURATION = ${ms};

${data(step(spec), "milliseconds")}

const KEYFRAMES = \`
@keyframes mosaic-piece { from { opacity: 0; scale: 0.5; } }
@keyframes mosaic-whole { from { opacity: 0; } }
@media (prefers-reduced-motion: reduce) { [data-mosaic] { animation: none !important; } }
\`;

export function ${spec.name}({ alt = "A sailing boat in a harbour, under a full moon" }: { alt?: string }) {
  const [turn, setTurn] = useState(0);

  return (
    <figure className="m-0 w-[min(100%,440px)]">
      <style href="mosaic" precedence="component">{KEYFRAMES}</style>
      <div key={turn} role="img" aria-label={alt} className="relative ${figure(t)}">
        {PIECES.map(({ x, y, order }) => (
          <span key={\`\${x}-\${y}\`} data-mosaic="" style={{ ...cut(x, y), animation: \`mosaic-piece \${DURATION}ms \${EASE} \${order * STEP}ms both\` }} />
        ))}
        {/* The whole picture takes over at the end, so no hairline can show between two pieces. */}
        <span data-mosaic="" className="absolute inset-0 bg-[length:100%_100%]" style={{ backgroundImage: \`url("\${PICTURE}")\`, animation: \`mosaic-whole 200ms linear \${LAST * STEP + DURATION}ms both\` }} />
      </div>
${again(t, "() => setTurn(turn + 1)")}
    </figure>
  );
}`);
    },

    motion: (spec) => {
      const t = { ...spec.tokens, border: compact(spec.tokens.border) };
      const { ms } = cssMotion(spec);
      return tsx(`import { useState } from "react";
import { motion, useReducedMotion } from "motion/react";

const PLACE = ${motionTransition(spec)} as const;
const DURATION = ${seconds(ms)};

${data(seconds(step(spec)), "seconds")}

export function ${spec.name}({ alt = "A sailing boat in a harbour, under a full moon" }: { alt?: string }) {
  const reduced = useReducedMotion();
  const [turn, setTurn] = useState(0);

  return (
    <figure className="m-0 w-[min(100%,440px)]">
      <div key={turn} role="img" aria-label={alt} className="relative ${figure(t)}">
        {PIECES.map(({ x, y, order }) => (
          <motion.span
            key={\`\${x}-\${y}\`}
            style={cut(x, y)}
            initial={{ opacity: 0, scale: 0.5 }}
            animate={{ opacity: 1, scale: 1 }}
            transition={reduced ? { duration: 0 } : { ...PLACE, delay: order * STEP }}
          />
        ))}
        {/* The whole picture takes over at the end, so no hairline can show between two pieces. */}
        <motion.span
          className="absolute inset-0 bg-[length:100%_100%]"
          style={{ backgroundImage: \`url("\${PICTURE}")\` }}
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={reduced ? { duration: 0 } : { duration: 0.2, ease: "linear", delay: LAST * STEP + DURATION }}
        />
      </div>
${again(t, "() => setTurn(turn + 1)")}
    </figure>
  );
}`);
    },

    gsap: (spec) => {
      const t = { ...spec.tokens, border: compact(spec.tokens.border) };
      const { imports, setup } = gsapMotion(spec);
      return tsx(`import { useRef } from "react";
import { useGSAP } from "@gsap/react";
import gsap from "gsap";
${imports}
${setup}

${data(seconds(step(spec)), "seconds")}

export function ${spec.name}({ alt = "A sailing boat in a harbour, under a full moon" }: { alt?: string }) {
  const root = useRef<HTMLElement>(null);
  const timeline = useRef<gsap.core.Timeline>(null);

  useGSAP(() => {
    gsap.matchMedia().add("(prefers-reduced-motion: no-preference)", () => {
      timeline.current = gsap
        .timeline()
        .from("[data-piece]", { opacity: 0, scale: 0.5, duration: DURATION, ease: EASE, stagger: (i) => (PIECES[i]?.order ?? 0) * STEP }, 0)
        // The whole picture takes over at the end, so no hairline can show between two pieces.
        .from("[data-whole]", { opacity: 0, duration: 0.2, ease: "none" }, LAST * STEP + DURATION);
    });
  }, { scope: root });

  return (
    <figure ref={root} className="m-0 w-[min(100%,440px)]">
      <div role="img" aria-label={alt} className="relative ${figure(t)}">
        {PIECES.map(({ x, y }) => (
          <span key={\`\${x}-\${y}\`} data-piece="" style={cut(x, y)} />
        ))}
        <span data-whole="" className="absolute inset-0 bg-[length:100%_100%]" style={{ backgroundImage: \`url("\${PICTURE}")\` }} />
      </div>
${again(t, "() => timeline.current?.restart()")}
    </figure>
  );
}`, "gsap");
    },
  },
};
