import { bezierCss } from "../easing.ts";
import type { ComponentSpec } from "../schema.ts";
import type { Pattern } from "./shared.ts";
import { compact, cssMotion, gsapMotion, motionTransition, seconds, tsx } from "./shared.ts";

const COMMANDS = [
  ["Reserve a berth", "Bookings"],
  ["Check high water", "Tides"],
  ["Call the lock keeper", "People"],
  ["Log a departure", "Records"],
  ["Share a route", "Maps"],
] as const;
const ROW = 44;

const DATA = `const COMMANDS = [
${COMMANDS.map(([name, group]) => `  { name: "${name}", group: "${group}" },`).join("\n")}
];
const ROW = ${ROW}; // Height of a row, in pixels`;

const PROPS = `interface Props {
  commands?: { name: string; group: string }[];
  onRun?: (name: string) => void;
}`;

const STATE = (name: string, extra = "") => `export function ${name}({ commands = COMMANDS, onRun }: Props) {
  const id = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const [done, setDone] = useState("");
${extra}  const shown = commands.filter((command) => \`\${command.name} \${command.group}\`.toLowerCase().includes(query.trim().toLowerCase()));

  const open = () => {
    setQuery("");
    setActive(0);
    dialog.current?.showModal();
  };`;

const KEYS = `  const openRef = useRef(open);
  useEffect(() => {
    openRef.current = open;
  });
  useEffect(() => {
    const onKey = (event: globalThis.KeyboardEvent) => {
      if (event.key.toLowerCase() !== "k" || !(event.metaKey || event.ctrlKey)) return;
      event.preventDefault();
      if (!dialog.current?.open) openRef.current();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);

  const run = (index: number) => {
    const command = shown[index];
    if (!command) return;
    setDone(\`\${command.name}: done\`);
    onRun?.(command.name);
    close();
  };
  const onKeyDown = (event: KeyboardEvent) => {
    const count = shown.length;
    if (event.key === "Enter") {
      event.preventDefault();
      run(active);
    } else if (count && (event.key === "ArrowDown" || event.key === "ArrowUp")) {
      event.preventDefault();
      setActive((active + (event.key === "ArrowDown" ? 1 : -1) + count) % count);
    }
  };`;

type Look = ComponentSpec["tokens"];
const opener = (t: Look) => `      <button
        type="button"
        aria-haspopup="dialog"
        className="inline-flex cursor-pointer items-center gap-6 rounded-full border border-[${t.border}] bg-[${t.surface}] py-2.5 pr-3 pl-5 text-[${t.fontSize}px] text-[${t.muted}] outline-offset-2 hover:text-[${t.text}] focus-visible:outline-2 focus-visible:outline-[${t.text}]"
        onClick={open}
      >
        Search commands
        <kbd className="rounded-md bg-[${t.raised}] px-2 py-0.5 font-[inherit] text-[13px] text-[${t.text}]">Ctrl K</kbd>
      </button>
      <p role="status" className="m-0 mt-3 min-h-6 text-center text-[${t.fontSize}px] text-[${t.muted}]">{done}</p>`;

const body = (t: Look, mark: string, pad: number) =>
  `<input
  autoFocus
  type="text"
  role="combobox"
  aria-label="Search commands"
  aria-expanded="true"
  aria-controls={\`\${id}-list\`}
  aria-activedescendant={shown.length ? \`\${id}-\${active}\` : undefined}
  autoComplete="off"
  placeholder="Type a command"
  className="block w-full border-0 border-b border-[${t.border}] bg-transparent px-5 py-4 text-[16px] text-[${t.text}] outline-none placeholder:text-[${t.muted}]"
  value={query}
  onChange={(event) => {
    setQuery(event.target.value);
    setActive(0);
  }}
  onKeyDown={onKeyDown}
/>
<div className="relative m-2 min-h-[${ROW}px]">
  {/* One highlight glides between the rows. The rows themselves never move. */}
${mark}
  <ul id={\`\${id}-list\`} role="listbox" aria-label="Commands" className="relative m-0 list-none p-0">
    {shown.map((command, i) => (
      <li
        key={command.name}
        id={\`\${id}-\${i}\`}
        role="option"
        aria-selected={i === active}
        className="flex h-[${ROW}px] cursor-pointer items-center justify-between gap-4 px-3 whitespace-nowrap"
        onPointerMove={() => setActive(i)}
        onClick={() => run(i)}
      >
        {command.name}
        <span className="text-[13px] text-[${t.muted}]">{command.group}</span>
      </li>
    ))}
  </ul>
  {shown.length === 0 && <p className="absolute inset-0 m-0 px-3 py-2.5 text-[${t.muted}]">No command matches.</p>}
</div>`.replace(/^(?=.)/gm, " ".repeat(pad));

const shell = (t: Look) => `m-auto mt-[12vh] w-[min(100%-24px,440px)] overflow-hidden rounded-[${t.radius}px] border border-[${t.border}] bg-[${t.surface}] p-0 text-[${t.fontSize}px] text-[${t.text}]`;
const outside = "(event) => event.target === event.currentTarget && close()";
const look = ({ tokens }: ComponentSpec): Look => ({ ...tokens, border: compact(tokens.border) });

export const commandPalette: Pattern = {
  title: "Command palette",
  play: 'const dialog = root.querySelector("dialog"); if (!dialog.open) root.querySelector(".palette-open").click(); else if (turn % 4 === 3) dialog.close(); else root.querySelector("input").dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true, cancelable: true }));',
  parts: () => ({
    root: "commands",
    css: `
.commands { text-align: center; }
.palette-open { display: inline-flex; align-items: center; gap: 24px; padding: 10px 12px 10px 20px; border: 1px solid var(--border); border-radius: 999px; background: var(--surface); color: var(--muted); font: inherit; cursor: pointer; }
.palette-open:hover { color: var(--text); }
.palette-open kbd { padding: 2px 8px; border-radius: 6px; background: var(--raised); color: var(--text); font: inherit; font-size: 13px; }
.palette-done { min-height: 24px; margin: 12px 0 0; color: var(--muted); }

/* A native modal dialog: focus stays inside, Escape closes it, and focus returns to the button. */
.palette {
  width: min(100% - 24px, 440px);
  margin: 12vh auto auto;
  padding: 0;
  overflow: hidden;
  border: 1px solid var(--border);
  border-radius: var(--radius);
  background: var(--surface);
  color: var(--text);
  text-align: left;
  opacity: 0;
  transform: translateY(-8px) scale(0.97);
  transition: opacity var(--exit) var(--exit-ease), transform var(--exit) var(--exit-ease), overlay var(--exit) allow-discrete, display var(--exit) allow-discrete;
}
.palette[open] { opacity: 1; transform: none; transition: opacity 120ms, transform var(--duration) var(--ease), overlay var(--duration) allow-discrete, display var(--duration) allow-discrete; }
.palette::backdrop { background: rgb(0 0 0 / 0); transition: background var(--exit), overlay var(--exit) allow-discrete, display var(--exit) allow-discrete; }
.palette[open]::backdrop { background: rgb(0 0 0 / 0.5); }
@starting-style {
  .palette[open] { opacity: 0; transform: translateY(-8px) scale(0.97); }
  .palette[open]::backdrop { background: rgb(0 0 0 / 0); }
}

.palette input { display: block; width: 100%; padding: 16px 20px; border: 0; border-bottom: 1px solid var(--border); outline: none; background: none; color: inherit; font: inherit; font-size: 16px; }
.palette input::placeholder { color: var(--muted); opacity: 1; }
.palette-list { position: relative; min-height: ${ROW}px; margin: 8px; }

/* One highlight glides between the rows. The rows themselves never move. */
.palette-mark { position: absolute; inset: 0 0 auto; height: ${ROW}px; border-radius: max(4px, var(--radius) - 8px); background: var(--raised); transform: translateY(calc(var(--row, 0) * ${ROW}px)); transition: transform var(--duration) var(--ease); }
.palette ul { position: relative; margin: 0; padding: 0; list-style: none; }
.palette li { display: flex; align-items: center; justify-content: space-between; gap: 16px; height: ${ROW}px; padding: 0 12px; white-space: nowrap; cursor: pointer; }
.palette li[hidden], .palette p[hidden], .palette-mark[hidden] { display: none; }
.palette li span { color: var(--muted); font-size: 13px; }
.palette p { position: absolute; inset: 0; margin: 0; padding: 10px 12px; color: var(--muted); }

@media (prefers-reduced-motion: reduce) {
  .palette, .palette[open], .palette::backdrop, .palette .palette-mark { transition: none; }
}`,
    html: `
<div class="commands">
  <button type="button" class="palette-open" aria-haspopup="dialog">Search commands <kbd>Ctrl K</kbd></button>
  <p class="palette-done" role="status"></p>

  <dialog class="palette" aria-label="Commands">
    <input type="text" role="combobox" aria-label="Search commands" aria-expanded="true" aria-controls="palette-list" autocomplete="off" placeholder="Type a command">
    <div class="palette-list">
      <span class="palette-mark" aria-hidden="true"></span>
      <ul role="listbox" id="palette-list" aria-label="Commands">
${COMMANDS.map(([name, group], i) => `        <li role="option" id="command-${i}" aria-selected="${i === 0}">${name} <span>${group}</span></li>`).join("\n")}
      </ul>
      <p hidden>No command matches.</p>
    </div>
  </dialog>
</div>`,
    js: `
const dialog = root.querySelector("dialog");
const input = root.querySelector("input");
const mark = root.querySelector(".palette-mark");
const options = [...root.querySelectorAll('[role="option"]')];
const page = new AbortController();
let active = 0;

const shown = () => options.filter((option) => !option.hidden);
const draw = () => {
  const rows = shown();
  options.forEach((option) => option.setAttribute("aria-selected", String(option === rows[active])));
  mark.style.setProperty("--row", active);
  mark.hidden = rows.length === 0;
  root.querySelector("dialog p").hidden = rows.length > 0;
  if (rows[active]) input.setAttribute("aria-activedescendant", rows[active].id);
  else input.removeAttribute("aria-activedescendant");
};
const filter = () => {
  const query = input.value.trim().toLowerCase();
  options.forEach((option) => { option.hidden = !option.textContent.toLowerCase().includes(query); });
  active = 0;
  draw();
};
const open = () => {
  input.value = "";
  filter();
  dialog.showModal();
};
const run = (option) => {
  if (!option) return;
  root.querySelector(".palette-done").textContent = \`\${option.firstChild.textContent.trim()}: done\`;
  dialog.close();
};

root.querySelector(".palette-open").addEventListener("click", open);
document.addEventListener("keydown", (event) => {
  if (event.key.toLowerCase() !== "k" || !(event.metaKey || event.ctrlKey)) return;
  event.preventDefault();
  if (!dialog.open) open();
}, { signal: page.signal });
dialog.addEventListener("click", (event) => { if (event.target === dialog) dialog.close(); });
input.addEventListener("input", filter);
input.addEventListener("keydown", (event) => {
  const rows = shown();
  if (event.key === "Enter") {
    event.preventDefault();
    run(rows[active]);
  } else if (rows.length && (event.key === "ArrowDown" || event.key === "ArrowUp")) {
    event.preventDefault();
    active = (active + (event.key === "ArrowDown" ? 1 : -1) + rows.length) % rows.length;
    draw();
  }
});
for (const option of options) {
  option.addEventListener("pointermove", () => {
    const row = shown().indexOf(option);
    if (row === active) return;
    active = row;
    draw();
  });
  option.addEventListener("click", () => run(option));
}`,
    cleanup: "page.abort();",
  }),
  render: {
    "react-tailwind": (spec) => {
      const t = look(spec);
      const { ease, ms } = cssMotion(spec);
      return tsx(`import { type CSSProperties, type KeyboardEvent, useEffect, useId, useRef, useState } from "react";

const EASE = "${ease}";

${DATA}

${PROPS}

${STATE(spec.name)}
  const close = () => dialog.current?.close();
${KEYS}

  return (
    <div className="text-center">
${opener(t)}
      {/* A native modal dialog: focus stays inside, Escape closes it, and focus returns to the button. */}
      <dialog
        ref={dialog}
        aria-label="Commands"
        style={{ "--glide": EASE } as CSSProperties}
        className={[
          "${shell(t)} text-left",
          "-translate-y-2 scale-[0.97] opacity-0 transition-[opacity,translate,scale,overlay,display] transition-discrete duration-[${spec.motion.exitMs}ms] ease-[${compact(bezierCss(spec.motion.exitBezier))}]",
          "open:translate-y-0 open:scale-100 open:opacity-100 open:duration-[${ms}ms] open:ease-(--glide) starting:open:-translate-y-2 starting:open:scale-[0.97] starting:open:opacity-0",
          "backdrop:bg-black/0 backdrop:transition-all backdrop:transition-discrete backdrop:duration-[${spec.motion.exitMs}ms] open:backdrop:bg-black/50 starting:open:backdrop:bg-black/0",
          "motion-reduce:transition-none motion-reduce:backdrop:transition-none",
        ].join(" ")}
        onClick={${outside}}
      >
${body(t, `  <span
    aria-hidden="true"
    hidden={shown.length === 0}
    className="absolute inset-x-0 top-0 h-[${ROW}px] rounded-[${Math.max(4, t.radius - 8)}px] bg-[${t.raised}] transition-transform duration-[${ms}ms] motion-reduce:transition-none"
    style={{ transform: \`translateY(\${active * ROW}px)\`, transitionTimingFunction: EASE }}
  />`, 8)}
      </dialog>
    </div>
  );
}`);
    },

    motion: (spec) => {
      const t = look(spec);
      return tsx(`import { type KeyboardEvent, useEffect, useId, useRef, useState } from "react";
import { motion, useAnimate, useReducedMotion } from "motion/react";

const GLIDE = ${motionTransition(spec)} as const;
const LEAVE = { duration: ${seconds(spec.motion.exitMs)}, ease: [${spec.motion.exitBezier.join(", ")}] } as const;

${DATA}

${PROPS}

${STATE(spec.name, `  const reduced = useReducedMotion();
  const [panel, animate] = useAnimate<HTMLDivElement>();
`).replace(`    dialog.current?.showModal();
  };`, `    dialog.current?.showModal();
    if (!reduced) animate(panel.current, { opacity: [0, 1], y: [-8, 0], scale: [0.97, 1] }, { ...GLIDE, opacity: { duration: 0.12 } });
  };`)}
  const close = async () => {
    if (!reduced) await animate(panel.current, { opacity: 0, y: -8, scale: 0.97 }, LEAVE);
    dialog.current?.close();
    if (!reduced) animate(panel.current, { opacity: 1, y: 0, scale: 1 }, { duration: 0 });
  };
${KEYS.replace("    close();", "    void close();")}

  return (
    <div className="text-center">
${opener(t)}
      {/* A native modal dialog: focus stays inside, Escape closes it, and focus returns to the button. */}
      <dialog
        ref={dialog}
        aria-label="Commands"
        className="m-auto mt-[12vh] w-[min(100%-24px,440px)] overflow-visible border-0 bg-transparent p-0 text-left backdrop:bg-black/50"
        onCancel={(event) => {
          event.preventDefault();
          void close();
        }}
        onClick={(event) => event.target === event.currentTarget && void close()}
      >
        <div ref={panel} className="overflow-hidden rounded-[${t.radius}px] border border-[${t.border}] bg-[${t.surface}] text-[${t.fontSize}px] text-[${t.text}]">
${body(t, `  {shown.length > 0 && (
    <motion.span
      aria-hidden="true"
      className="absolute inset-x-0 top-0 h-[${ROW}px] rounded-[${Math.max(4, t.radius - 8)}px] bg-[${t.raised}]"
      initial={false}
      animate={{ y: active * ROW }}
      transition={reduced ? { duration: 0 } : GLIDE}
    />
  )}`, 10)}
        </div>
      </dialog>
    </div>
  );
}`);
    },

    gsap: (spec) => {
      const t = look(spec);
      const { imports, setup } = gsapMotion(spec, true);
      return tsx(`import { type KeyboardEvent, useEffect, useId, useRef, useState } from "react";
import { useGSAP } from "@gsap/react";
import gsap from "gsap";
${imports}
${setup}

${DATA}

const still = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

${PROPS}

${STATE(spec.name, `  const panel = useRef<HTMLDivElement>(null);
  const mark = useRef<HTMLSpanElement>(null);
`).replace(`    dialog.current?.showModal();
  };`, `    dialog.current?.showModal();
    gsap.fromTo(panel.current, { opacity: 0 }, { opacity: 1, duration: still() ? 0 : 0.12, overwrite: true });
    gsap.fromTo(panel.current, { y: -8, scale: 0.97 }, { y: 0, scale: 1, duration: still() ? 0 : DURATION, ease: EASE });
  };`)}
  const close = () => {
    gsap.to(panel.current, { opacity: 0, y: -8, scale: 0.97, duration: still() ? 0 : ${seconds(spec.motion.exitMs)}, ease: LEAVE, overwrite: true, onComplete: () => dialog.current?.close() });
  };
${KEYS}

  useGSAP(() => {
    gsap.to(mark.current, { y: active * ROW, duration: still() ? 0 : DURATION, ease: EASE, overwrite: true });
  }, [active]);

  return (
    <div className="text-center">
${opener(t)}
      {/* A native modal dialog: focus stays inside, Escape closes it, and focus returns to the button. */}
      <dialog
        ref={dialog}
        aria-label="Commands"
        className="m-auto mt-[12vh] w-[min(100%-24px,440px)] overflow-visible border-0 bg-transparent p-0 text-left backdrop:bg-black/50"
        onCancel={(event) => {
          event.preventDefault();
          close();
        }}
        onClick={${outside}}
      >
        <div ref={panel} className="overflow-hidden rounded-[${t.radius}px] border border-[${t.border}] bg-[${t.surface}] text-[${t.fontSize}px] text-[${t.text}]">
${body(t, `  <span ref={mark} aria-hidden="true" hidden={shown.length === 0} className="absolute inset-x-0 top-0 h-[${ROW}px] rounded-[${Math.max(4, t.radius - 8)}px] bg-[${t.raised}]" />`, 10)}
        </div>
      </dialog>
    </div>
  );
}`, "gsap");
    },
  },
};
