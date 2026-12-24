import { bezierCss } from "../easing.ts";
import type { Pattern } from "./shared.ts";
import { compact, cssMotion, gsapMotion, motionTransition, seconds, tsx } from "./shared.ts";

const ROWS = `const ROWS = [
  ["Length", "11.4 m"],
  ["Shore power", "Connected"],
  ["Checkout", "Sunday, 11:00"],
];`;

function panelContent(t: { muted: string; border: string; text: string; raised: string }, close: string): string {
  return `          <div className="flex items-start justify-between gap-4">
            <h2 id={titleId} className="m-0 text-lg font-semibold tracking-tight">Berth 14</h2>
            <button
              type="button"
              aria-label="Close"
              className="grid size-8 cursor-pointer place-items-center rounded-full border-0 bg-[${t.raised}] text-[${t.text}] outline-offset-2 focus-visible:outline-2 focus-visible:outline-[${t.text}]"
              onClick={${close}}
            >
              <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true">
                <path d="M1 1l10 10M11 1L1 11" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
              </svg>
            </button>
          </div>
          <dl className="m-0 mt-3">
            {ROWS.map(([term, value]) => (
              <div key={term} className="flex justify-between gap-4 border-t border-[${t.border}] py-2.5">
                <dt className="text-[${t.muted}]">{term}</dt>
                <dd className="m-0">{value}</dd>
              </div>
            ))}
          </dl>`;
}

const opener = (t: { accent: string; accentText: string; text: string; fontSize: number }, click: string) => `      <button
        type="button"
        aria-haspopup="dialog"
        className="cursor-pointer rounded-full border-0 bg-[${t.accent}] px-5 py-2.5 text-[${t.fontSize}px] font-medium text-[${t.accentText}] outline-offset-2 focus-visible:outline-2 focus-visible:outline-[${t.text}]"
        onClick={${click}}
      >
        View berth
      </button>`;

export const springDrawer: Pattern = {
  title: "Spring drawer",
  play: 'const drawer = root.querySelector("dialog"); if (drawer.open) drawer.close(); else drawer.showModal();',
  parts: () => ({
        root: "berth",
        css: `
.berth button { font: inherit; cursor: pointer; }
.drawer-open { padding: 10px 20px; border: 0; border-radius: 999px; background: var(--accent); color: var(--accent-text); font-weight: 500; }

/* A native modal dialog: focus is trapped, Escape closes it, and focus returns to the button. */
.drawer {
  --away: calc(100% + 24px);
  position: fixed;
  inset: auto 0 12px;
  width: min(100% - 24px, 440px);
  max-height: calc(100dvh - 24px);
  margin: 0 auto;
  padding: 0;
  overflow: auto;
  border: 1px solid var(--border);
  border-radius: calc(var(--radius) + 4px);
  background: var(--surface);
  color: var(--text);
  translate: 0 var(--away);
  transition: translate var(--exit) var(--exit-ease), overlay var(--exit) allow-discrete, display var(--exit) allow-discrete;
}
.drawer[open] { translate: 0 0; transition: translate var(--duration) var(--ease), overlay var(--duration) allow-discrete, display var(--duration) allow-discrete; }
.drawer::backdrop { background: rgb(0 0 0 / 0); transition: background var(--exit), overlay var(--exit) allow-discrete, display var(--exit) allow-discrete; }
.drawer[open]::backdrop { background: rgb(0 0 0 / 0.55); }
@starting-style {
  .drawer[open] { translate: 0 var(--away); }
  .drawer[open]::backdrop { background: rgb(0 0 0 / 0); }
}

.drawer-body { padding: var(--padding); }
.drawer-head { display: flex; align-items: start; justify-content: space-between; gap: 16px; }
.drawer h2 { margin: 0; font-size: 18px; letter-spacing: -0.01em; }
.drawer-close { display: grid; place-items: center; width: 32px; height: 32px; padding: 0; border: 0; border-radius: 50%; background: var(--raised); color: inherit; }
.drawer dl { margin: 12px 0 0; }
.drawer dl div { display: flex; justify-content: space-between; gap: 16px; padding: 10px 0; border-top: 1px solid var(--border); }
.drawer dt { color: var(--muted); }
.drawer dd { margin: 0; }

@media (prefers-reduced-motion: reduce) {
  .drawer, .drawer[open], .drawer::backdrop { transition: none; }
}`,
        html: `
<div class="berth">
  <button class="drawer-open" type="button" aria-haspopup="dialog">View berth</button>

  <dialog class="drawer" aria-labelledby="drawer-title">
    <div class="drawer-body">
      <div class="drawer-head">
        <h2 id="drawer-title">Berth 14</h2>
        <form method="dialog">
          <button class="drawer-close" aria-label="Close">
            <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true"><path d="M1 1l10 10M11 1L1 11" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg>
          </button>
        </form>
      </div>
      <dl>
        <div><dt>Length</dt><dd>11.4 m</dd></div>
        <div><dt>Shore power</dt><dd>Connected</dd></div>
        <div><dt>Checkout</dt><dd>Sunday, 11:00</dd></div>
      </dl>
    </div>
  </dialog>
</div>`,
        js: `
const drawer = root.querySelector(".drawer");
root.querySelector(".drawer-open").addEventListener("click", () => drawer.showModal());
// The content fills the dialog, so a click whose target is the dialog itself landed on the backdrop.
drawer.addEventListener("click", (event) => {
  if (event.target === drawer) drawer.close();
});`,
  }),
  render: {
    "react-tailwind": (spec) => {
      const t = { ...spec.tokens, border: compact(spec.tokens.border) };
      const { ease, ms } = cssMotion(spec);
      const away = "translate-y-[calc(100%+24px)]";
      return tsx(`import { type CSSProperties, useId, useRef } from "react";

const SPRING = "${ease}";

${ROWS}

export function ${spec.name}() {
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();

  return (
    <>
${opener(t, "() => dialog.current?.showModal()")}

      {/* A native modal dialog: focus is trapped, Escape closes it, and focus returns to the button. */}
      <dialog
        ref={dialog}
        aria-labelledby={titleId}
        style={{ "--spring": SPRING } as CSSProperties}
        className={[
          "fixed inset-x-0 top-auto bottom-3 m-0 mx-auto w-[min(100%-24px,440px)] overflow-auto p-0",
          "rounded-[${t.radius + 4}px] border border-[${t.border}] bg-[${t.surface}] text-[${t.fontSize}px] text-[${t.text}]",
          "${away} transition-[translate,overlay,display] transition-discrete duration-[${spec.motion.exitMs}ms] ease-[${compact(bezierCss(spec.motion.exitBezier))}]",
          "open:translate-y-0 open:duration-[${ms}ms] open:ease-(--spring) starting:open:${away}",
          "backdrop:bg-black/0 backdrop:transition-all backdrop:transition-discrete backdrop:duration-[${spec.motion.exitMs}ms]",
          "open:backdrop:bg-black/55 starting:open:backdrop:bg-black/0",
          "motion-reduce:transition-none motion-reduce:backdrop:transition-none",
        ].join(" ")}
        onClick={(event) => {
          // The content fills the dialog, so this target means the backdrop.
          if (event.target === event.currentTarget) event.currentTarget.close();
        }}
      >
        <div className="p-[${t.padding}px]">
${panelContent(t, "() => dialog.current?.close()")}
        </div>
      </dialog>
    </>
  );
}`);
    },

    motion: (spec) => {
      const t = { ...spec.tokens, border: compact(spec.tokens.border) };
      return tsx(`import { useEffect, useId, useRef, useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";

const ENTER = ${motionTransition(spec)} as const;
const EXIT = { duration: ${seconds(spec.motion.exitMs)}, ease: [${spec.motion.exitBezier.join(", ")}] } as const;

${ROWS}

export function ${spec.name}() {
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const [open, setOpen] = useState(false);
  const reduced = useReducedMotion();
  const away = reduced ? { opacity: 0 } : { y: "calc(100% + 24px)" };
  const home = reduced ? { opacity: 1 } : { y: "0%" };

  useEffect(() => {
    if (open && !dialog.current?.open) dialog.current?.showModal();
  }, [open]);

  return (
    <>
${opener(t, "() => setOpen(true)")}

      {/* A native modal dialog traps focus. It closes only once the exit animation has finished. */}
      <dialog
        ref={dialog}
        aria-labelledby={titleId}
        className="fixed inset-0 m-0 size-full max-h-none max-w-none overflow-hidden border-0 bg-transparent p-0 backdrop:bg-transparent"
        onCancel={(event) => {
          event.preventDefault();
          setOpen(false);
        }}
        onClose={() => setOpen(false)}
      >
        <AnimatePresence onExitComplete={() => dialog.current?.close()}>
          {open && (
            <motion.div
              key="scrim"
              className="absolute inset-0 bg-black/55"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={EXIT}
              onClick={() => setOpen(false)}
            />
          )}
          {open && (
            <motion.div
              key="panel"
              className="absolute inset-x-0 bottom-3 mx-auto max-h-[calc(100%-24px)] w-[min(100%-24px,440px)] overflow-auto rounded-[${t.radius + 4}px] border border-[${t.border}] bg-[${t.surface}] p-[${t.padding}px] text-[${t.fontSize}px] text-[${t.text}]"
              initial={away}
              animate={{ ...home, transition: reduced ? EXIT : ENTER }}
              exit={{ ...away, transition: EXIT }}
            >
${panelContent(t, "() => setOpen(false)").replace(/^/gm, "    ")}
            </motion.div>
          )}
        </AnimatePresence>
      </dialog>
    </>
  );
}`);
    },

    gsap: (spec) => {
      const t = { ...spec.tokens, border: compact(spec.tokens.border) };
      const { imports, setup } = gsapMotion(spec, true);
      return tsx(`import { useId, useRef } from "react";
import { useGSAP } from "@gsap/react";
import gsap from "gsap";
${imports}
${setup}
const EXIT = ${seconds(spec.motion.exitMs)};

${ROWS}

const still = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

export function ${spec.name}() {
  const dialog = useRef<HTMLDialogElement>(null);
  const scrim = useRef<HTMLDivElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const titleId = useId();
  const { contextSafe } = useGSAP({ scope: dialog });

  const open = contextSafe(() => {
    dialog.current?.showModal();
    gsap.to(scrim.current, { opacity: 1, duration: still() ? 0 : EXIT, overwrite: true });
    gsap.fromTo(panel.current, { yPercent: 100, y: 24 }, { yPercent: 0, y: 0, duration: still() ? 0 : DURATION, ease: EASE, overwrite: true });
  });

  const close = contextSafe(() => {
    const duration = still() ? 0 : EXIT;
    gsap.to(scrim.current, { opacity: 0, duration, overwrite: true });
    gsap.to(panel.current, { yPercent: 100, y: 24, duration, ease: LEAVE, overwrite: true, onComplete: () => dialog.current?.close() });
  });

  return (
    <>
${opener(t, "() => open()")}

      {/* A native modal dialog traps focus. It closes only once the exit animation has finished. */}
      <dialog
        ref={dialog}
        aria-labelledby={titleId}
        className="fixed inset-0 m-0 size-full max-h-none max-w-none overflow-hidden border-0 bg-transparent p-0 backdrop:bg-transparent"
        onCancel={(event) => {
          event.preventDefault();
          close();
        }}
      >
        <div ref={scrim} className="absolute inset-0 bg-black/55 opacity-0" onClick={() => close()} />
        <div
          ref={panel}
          className="absolute inset-x-0 bottom-3 mx-auto max-h-[calc(100%-24px)] w-[min(100%-24px,440px)] overflow-auto rounded-[${t.radius + 4}px] border border-[${t.border}] bg-[${t.surface}] p-[${t.padding}px] text-[${t.fontSize}px] text-[${t.text}]"
        >
${panelContent(t, "() => close()")}
        </div>
      </dialog>
    </>
  );
}`, "gsap");
    },
  },
};
