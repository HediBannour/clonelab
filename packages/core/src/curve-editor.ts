import type { Bezier, Curve, Spring } from "./schema.ts";
import type { Tune } from "./tune.ts";

export interface CurveEditorOptions {
  /** The movement as it was measured or written, drawn as dots. It never changes. */
  original: Pick<Curve, "points" | "durationMs">;
  /** The same movement as numbers to change. */
  start: Tune;
  /** The settings above are exactly what the code says now. False when the code follows measured points. */
  exact: boolean;
  /** Passed in and not imported: the page of `clonelab preview` receives this function as text. */
  maths: {
    bezierAt: (bezier: Bezier, t: number) => number;
    springAt: (spring: Spring, seconds: number) => number;
    springSettleMs: (spring: Spring) => number;
  };
  /** Where the component runs, prepared with `withRemote`. */
  frame: () => HTMLIFrameElement | null;
  /** Called at each change, with null when everything is back to the original. */
  onChange: (tune: Tune | null) => void;
}

export interface CurveEditor { /** Room for buttons of the page, next to Reset. */ actions: HTMLElement; destroy: () => void }

/**
 * A curve to shape by hand while the component plays it. Everything works with a keyboard too, and the numbers
 * can be typed. It has to stand alone: nothing from outside this function can be used in it, except types.
 */
export function mountCurveEditor(host: HTMLElement, { original, start, exact, maths, frame, onChange }: CurveEditorOptions): CurveEditor {
  type Attributes = Record<string, string | number>;
  const fill = <T extends Element>(element: T, attributes: Attributes, children: (Node | string)[]): T => {
    for (const [name, value] of Object.entries(attributes)) element.setAttribute(name, String(value));
    element.append(...children);
    return element;
  };
  const h = <K extends keyof HTMLElementTagNameMap>(tag: K, attributes: Attributes = {}, ...children: (Node | string)[]) => fill(document.createElement(tag), attributes, children);
  const s = <K extends keyof SVGElementTagNameMap>(tag: K, attributes: Attributes = {}, ...children: (Node | string)[]) => fill(document.createElementNS("http://www.w3.org/2000/svg", tag), attributes, children);
  const clamp = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value));
  const round = (value: number, digits = 2) => Number(value.toFixed(digits));

  let tune: Tune = structuredClone(start);
  let speed = 1;
  /** When the movement began to play, or null. `held` is the moment it is stopped at. */
  let playing: number | null = null;
  let held: number | null = null;
  let total = 0;
  let known = false;
  /** Asked to play, and not seen moving yet. */
  let wanted = false;
  let later = 0;
  /** Takes the focus back from the component, for a short time after it was asked to play. */
  let giveBack: (() => void) | null = null;
  let tooLate = 0;
  let frameAsked = 0;
  let width = 560;

  const key = (one: Tune) => JSON.stringify(one.mode === "spring" ? one.spring : [one.bezier, one.durationMs]) + one.mode;
  const edited = () => key(tune) !== key(start);
  const lengthOf = () => (tune.mode === "spring" ? maths.springSettleMs(tune.spring) : tune.durationMs);
  const at = (share: number) => (tune.mode === "spring" ? maths.springAt(tune.spring, (share * lengthOf()) / 1000) : maths.bezierAt(tune.bezier, share));

  /* What the component is told. */
  // Not written as "=> …postMessage()": Safari forgets the caller of a last call, takes the frame itself for the
  // sender, and the component then ignores the order.
  const send = (order: Record<string, unknown>): void => {
    const target = frame()?.contentWindow;
    if (target) target.postMessage({ clonelab: order }, "*");
  };
  const curveNow = () => {
    if (!edited()) return null;
    const ease = tune.mode === "bezier" ? `cubic-bezier(${tune.bezier.join(", ")})` : `linear(${Array.from({ length: 81 }, (_, i) => (i === 80 ? 1 : round(at(i / 80), 4))).join(", ")})`;
    return { ease, ms: Math.round(lengthOf()) };
  };

  /* The parts of the page. */
  const speeds = [0.25, 0.5, 1].map((value) => {
    const button = h("button", { type: "button", "aria-pressed": String(value === 1) }, `${value}×`);
    button.addEventListener("click", () => {
      speed = value;
      for (const one of speeds) one.setAttribute("aria-pressed", String(one === button));
      send({ speed });
      play();
    });
    return button;
  });
  const modes = (["bezier", "spring"] as const).map((mode) => {
    const button = h("button", { type: "button" }, mode === "bezier" ? "Bezier" : "Spring");
    button.addEventListener("click", () => { tune = { ...tune, mode }; change(); });
    return button;
  });
  const replay = h("button", { type: "button", class: "ce-play" }, "Play");
  replay.addEventListener("click", () => play());

  const guides = s("path", { class: "ce-guide" });
  const ticks = s("g", { class: "ce-ticks" });
  const dots = s("path", { class: "ce-dots" });
  const arms = s("path", { class: "ce-arms" });
  const line = s("path", { class: "ce-line" });
  const area = s("path", { class: "ce-area" });
  const ghost = s("path", { class: "ce-ghost" });
  const head = s("path", { class: "ce-head" });
  const mark = s("circle", { class: "ce-mark", r: 4.5 });
  const speedLabel = s("text", { "text-anchor": "end" }, "Speed");
  const legend = s("g", {}, s("path", { class: "ce-dots", d: "M2 -4h0M9 -4h0M16 -4h0" }), s("text", { x: 24 }, "Before"), s("path", { class: "ce-line", d: "M76 -4h16" }), s("text", { x: 100 }, "Now"));
  const handles = ["First", "Second"].map((name, i) => {
    const handle = s("g", { class: "ce-handle", tabindex: 0, role: "slider", "aria-label": `${name} control point`, "aria-valuemin": 0, "aria-valuemax": 1 },
      s("circle", { r: 22, class: "ce-reach" }), s("circle", { r: 7 }));
    const move = (x: number, y: number) => {
      const bezier: Bezier = [...tune.bezier];
      bezier[i * 2] = round(clamp(x, 0, 1));
      bezier[i * 2 + 1] = round(clamp(y, low, high));
      tune = { ...tune, bezier };
      change();
    };
    let grip: { x: number; y: number } | null = null;
    handle.addEventListener("pointerdown", (event) => {
      if (event.button) return;
      const place = placeOf(event);
      // The point stays where it was under the finger, instead of jumping to it.
      grip = { x: (tune.bezier[i * 2] ?? 0) - place.x, y: (tune.bezier[i * 2 + 1] ?? 0) - place.y };
      handle.setPointerCapture(event.pointerId);
      handle.focus({ preventScroll: true });
      event.preventDefault();
    });
    handle.addEventListener("pointermove", (event) => {
      if (!grip) return;
      const place = placeOf(event);
      move(place.x + grip.x, place.y + grip.y);
    });
    for (const end of ["pointerup", "pointercancel"] as const) handle.addEventListener(end, () => { grip = null; });
    handle.addEventListener("keydown", (event) => {
      const [x, y] = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] }[event.key] ?? [0, 0];
      if (!x && !y) return;
      event.preventDefault();
      const by = event.shiftKey ? 0.1 : 0.01;
      move((tune.bezier[i * 2] ?? 0) + (x ?? 0) * by, (tune.bezier[i * 2 + 1] ?? 0) + (y ?? 0) * by);
    });
    return handle;
  });
  const svg = s("svg", { class: "ce-plot", role: "group", "aria-label": "Motion curve: progress above, speed below" }, guides, ticks, legend, area, ghost, speedLabel, dots, arms, line, head, mark, ...handles);

  const time = h("input", { type: "range", min: 0, step: 1, "aria-label": "Moment of the movement" });
  const moment = h("output");
  time.addEventListener("input", () => {
    // Holding it wins over the play that follows a change.
    clearTimeout(later);
    wanted = false;
    playing = null;
    held = Number(time.value);
    keepFocus(time);
    send({ seek: held });
    drawTime();
  });

  /** A slider and the same number to type. */
  const field = (label: string, unit: string, [least, most, step]: [number, number, number], read: () => number, write: (value: number) => void) => {
    const range = h("input", { type: "range", min: least, max: most, step, "aria-label": label });
    const number = h("input", { type: "number", min: least, max: most, step, "aria-label": `${label}, exact value`, inputmode: "decimal" });
    const set = (input: HTMLInputElement) => {
      const value = Number(input.value);
      if (input.value.trim() === "" || !Number.isFinite(value)) return;
      write(clamp(value, least, most));
      change(input);
    };
    range.addEventListener("input", () => set(range));
    number.addEventListener("input", () => set(number));
    number.addEventListener("change", () => refresh());
    const refresh = (from?: Element) => {
      if (from !== range) range.value = String(read());
      if (from !== number) number.value = String(read());
    };
    return { row: h("div", { class: "ce-field" }, h("span", {}, label), range, h("span", { class: "ce-number" }, number, unit)), refresh };
  };
  const duration = field("Duration", "ms", [50, Math.max(1500, Math.ceil(start.durationMs / 500) * 1000), 10], () => tune.durationMs, (durationMs) => { tune = { ...tune, durationMs }; });
  const spring = (label: string, name: keyof Spring, range: [number, number, number]) => field(label, "", range, () => tune.spring[name], (value) => { tune = { ...tune, spring: { ...tune.spring, [name]: value } }; });
  const springs = [
    spring("Stiffness", "stiffness", [10, Math.max(1000, Math.ceil(start.spring.stiffness / 500) * 1000), 1]),
    spring("Damping", "damping", [1, Math.max(80, Math.ceil(start.spring.damping / 40) * 80), 0.1]),
    spring("Mass", "mass", [0.1, 5, 0.1]),
  ];
  const typed = h("input", { type: "text", spellcheck: "false", autocomplete: "off", "aria-label": "cubic-bezier values" });
  typed.addEventListener("change", () => {
    const values = typed.value.replace(/^\s*cubic-bezier\s*\(|\)\s*;?\s*$/g, "").split(/[\s,]+/).filter(Boolean).map(Number);
    if (values.length === 4 && values.every(Number.isFinite)) {
      tune = { ...tune, bezier: values.map((value, i) => round(i % 2 ? clamp(value, low, high) : clamp(value, 0, 1), 3)) as Bezier };
      change();
    } else drawFields();
  });
  const bezierFields = h("div", { class: "ce-fields" }, duration.row, h("div", { class: "ce-field ce-wide" }, h("span", {}, "Curve"), typed));
  const springFields = h("div", { class: "ce-fields" }, ...springs.map(({ row }) => row));
  const reading = h("p", { class: "ce-reading", "aria-live": "polite" });
  const reset = h("button", { type: "button" }, "Reset");
  reset.addEventListener("click", () => { tune = structuredClone(start); change(); });
  const actions = h("div", { class: "ce-actions" });
  const root = h("div", { class: "ce" },
    h("div", { class: "ce-bar" }, h("div", { class: "ce-group", role: "group", "aria-label": "Kind of curve" }, ...modes), h("div", { class: "ce-group", role: "group", "aria-label": "Speed" }, ...speeds), replay),
    svg,
    h("div", { class: "ce-time" }, time, moment),
    bezierFields, springFields,
    h("div", { class: "ce-foot" }, reading, actions));
  actions.append(reset);
  host.append(root);

  /* The drawing. One axis of time, progress above and speed below. */
  const low = Math.min(-0.3, ...start.bezier.map((value, i) => (i % 2 ? value - 0.05 : 0)));
  const high = Math.max(1.35, ...start.bezier.map((value, i) => (i % 2 ? value + 0.05 : 1)));
  const [edge, top, base, speedTop, speedBase] = [10, 8, 166, 184, 218];
  const span = () => Math.ceil((Math.max(original.durationMs, lengthOf()) * 1.04) / 100) * 100;
  const xOf = (ms: number) => round(edge + (ms / span()) * (width - edge * 2), 1);
  const yOf = (progress: number) => round(base - ((progress - low) / (high - low)) * (base - top), 1);
  const placeOf = (event: PointerEvent) => {
    const box = svg.getBoundingClientRect();
    return { x: (((event.clientX - box.left - edge) / (width - edge * 2)) * span()) / lengthOf(), y: low + ((base - (event.clientY - box.top)) / (base - top)) * (high - low) };
  };
  const first = original.points.length - 1;
  const read = (share: number) => {
    const place = clamp(share, 0, 1) * first;
    const i = Math.min(first - 1, Math.floor(place));
    const from = original.points[i] ?? 0;
    return from + ((original.points[i + 1] ?? from) - from) * (place - i);
  };
  const slopes = (progress: (share: number) => number, ms: number) => Array.from({ length: 61 }, (_, i) => Math.abs(progress(Math.min(1, (i + 0.5) / 60)) - progress(Math.max(0, (i - 0.5) / 60))) / ((ms / 60) * (i % 60 ? 1 : 0.5)));

  function draw(): void {
    const [end, ms] = [xOf(lengthOf()), lengthOf()];
    svg.setAttribute("viewBox", `0 0 ${width} 240`);
    guides.setAttribute("d", `M${edge} ${yOf(0)}H${width - edge}M${edge} ${yOf(1)}H${width - edge}M${edge} ${speedBase}H${width - edge}`);
    const step = [2000, 1000, 500, 200, 100, 50].find((one) => span() / one >= 3) ?? 50;
    ticks.replaceChildren(...Array.from({ length: Math.floor(span() / step) + 1 }, (_, i) => i * step)
      .filter((value) => xOf(value) < width - 24)
      .map((value) => s("text", { x: xOf(value), y: 236, "text-anchor": value ? "middle" : "start" }, value ? String(value) : "0 ms")));
    dots.setAttribute("d", original.points.map((p, i) => `M${xOf((i / first) * original.durationMs)} ${yOf(p)}h0`).join(""));
    const [x1, y1, x2, y2] = tune.bezier;
    const isBezier = tune.mode === "bezier";
    line.setAttribute("d", isBezier
      ? `M${xOf(0)} ${yOf(0)}C${xOf(x1 * ms)} ${yOf(y1)} ${xOf(x2 * ms)} ${yOf(y2)} ${end} ${yOf(1)}`
      : Array.from({ length: 161 }, (_, i) => `${i ? "L" : "M"}${xOf((i / 160) * ms)} ${yOf(at(i / 160))}`).join(""));
    // While the code follows measured points, the settings are only a proposal.
    line.classList.toggle("ce-proposal", !edited() && !exact);
    arms.setAttribute("d", isBezier ? `M${xOf(0)} ${yOf(0)}L${xOf(x1 * ms)} ${yOf(y1)}M${end} ${yOf(1)}L${xOf(x2 * ms)} ${yOf(y2)}` : "");
    handles.forEach((handle, i) => {
      const [x, y] = [tune.bezier[i * 2] ?? 0, tune.bezier[i * 2 + 1] ?? 0];
      handle.toggleAttribute("hidden", !isBezier);
      handle.setAttribute("transform", `translate(${xOf(x * ms)} ${yOf(y)})`);
      handle.setAttribute("aria-valuenow", String(x));
      handle.setAttribute("aria-valuetext", `${x} in time, ${y} in progress`);
    });
    const [now, before] = [slopes(at, ms), slopes(read, original.durationMs)];
    const fastest = Math.max(...now, ...before) || 1;
    const speedAt = (list: number[], length: number) => list.map((value, i) => `L${xOf((i / 60) * length)} ${round(speedBase - (value / fastest) * (speedBase - speedTop), 1)}`).join("");
    area.setAttribute("d", `M${xOf(0)} ${speedBase}${speedAt(now, ms)}L${end} ${speedBase}Z`);
    ghost.setAttribute("d", `M${speedAt(before, original.durationMs).slice(1)}`);
    fill(speedLabel, { x: width - edge, y: speedTop + 4 }, []);
    legend.setAttribute("transform", `translate(${edge} ${base + 2})`);
  }

  function drawTime(): void {
    const ms = held ?? (playing === null ? null : clamp((performance.now() - playing) * speed, 0, total));
    const here = clamp(ms ?? 0, 0, lengthOf());
    for (const one of [head, mark]) one.toggleAttribute("hidden", ms === null);
    head.setAttribute("d", `M${xOf(here)} ${top}V${speedBase}`);
    fill(mark, { cx: xOf(here), cy: yOf(at(here / lengthOf())) }, []);
    const most = Math.max(total, lengthOf());
    time.max = String(Math.round(most));
    if (held === null) time.value = String(Math.round(ms ?? most));
    moment.textContent = `${Math.round(ms ?? most)} ms`;
    if (playing === null) return;
    // One more drawing after the end, to take the marker away.
    if (ms !== null && ms >= total) playing = null;
    requestAnimationFrame(drawTime);
  }

  function drawFields(from?: Element): void {
    modes.forEach((button, i) => button.setAttribute("aria-pressed", String((i === 1) === (tune.mode === "spring"))));
    bezierFields.hidden = tune.mode !== "bezier";
    springFields.hidden = tune.mode !== "spring";
    for (const { refresh } of [duration, ...springs]) refresh(from);
    typed.value = tune.bezier.join(", ");
    reset.disabled = !edited();
    const over = Math.max(...Array.from({ length: 101 }, (_, i) => at(i / 100))) - 1;
    reading.textContent = `${Math.round(lengthOf())} ms${over > 0.004 ? `, goes ${round(over * 100, 1)} % past the end` : ""}${Math.abs(lengthOf() - original.durationMs) > 2 ? `, was ${original.durationMs} ms` : ""}`;
  }

  function change(from?: Element): void {
    drawFields(from);
    draw();
    drawTime();
    onChange(edited() ? structuredClone(tune) : null);
    cancelAnimationFrame(frameAsked);
    frameAsked = requestAnimationFrame(() => send({ curve: curveNow() }));
    clearTimeout(later);
    // Held at one moment, the component follows the curve at once. Otherwise it plays when the hand stops.
    if (held === null) later = window.setTimeout(() => play(), 280);
  }

  function play(): void {
    // Pressed just after a change, it is the play that was coming. A second one would send a drawer back.
    clearTimeout(later);
    held = null;
    keepFocus(document.activeElement);
    wanted = true;
    send({ play: true });
  }

  /** A component that opens a dialog takes the focus with it. Whoever is using the editor gets it back. */
  function keepFocus(element: Element | null): void {
    if (!(element instanceof HTMLElement || element instanceof SVGElement) || !root.contains(element)) return;
    const back = () => { if (document.activeElement === frame()) element.focus({ preventScroll: true }); };
    for (const wait of [30, 120, 300]) window.setTimeout(back, wait);
    giveBack = back;
    clearTimeout(tooLate);
    tooLate = window.setTimeout(() => { giveBack = null; }, 2000);
  }
  // On a busy computer the dialog opens later than that. Somebody who goes there on purpose is left alone.
  const left = (): void => { if (giveBack && !frame()?.matches(":hover")) window.setTimeout(giveBack, 0); };
  const moves = ({ key: pressed }: KeyboardEvent): void => { if (pressed === "Tab") giveBack = null; };
  window.addEventListener("blur", left);
  window.addEventListener("keydown", moves, true);

  const listen = (event: MessageEvent): void => {
    if (!frame() || event.source !== frame()?.contentWindow) return;
    const said = (event.data as { clonelab?: { ready?: unknown; started?: unknown; held?: unknown } } | null)?.clonelab;
    if (said?.ready === true) {
      send({ speed, curve: curveNow() });
      if (held !== null) send({ seek: held });
      else if (wanted) send({ play: true });
      known = true;
    }
    // Said before the component heard that it is held: it comes too late.
    if (typeof said?.started === "number" && held === null) {
      wanted = false;
      total = clamp(said.started, 0, 60_000);
      playing = performance.now();
      held = null;
      drawTime();
    }
    if (typeof said?.held === "number") {
      // Nothing to hold: the component follows a finger or a voice, or the system asks for less motion.
      if (said.held > 0) total = clamp(said.held, 0, 60_000);
      root.classList.toggle("ce-loose", said.held === 0);
      time.disabled = said.held === 0;
      if (said.held === 0) held = null;
      drawTime();
    }
  };
  window.addEventListener("message", listen);
  const observer = new ResizeObserver(([entry]) => {
    const next = Math.round(entry?.contentRect.width ?? 0);
    if (!next || next === width) return;
    width = next;
    draw();
    drawTime();
  });
  observer.observe(svg);
  drawFields();
  draw();
  drawTime();
  // The component may have been ready before the editor was.
  if (!known) send({ speed, curve: curveNow() });

  return {
    actions,
    destroy: () => {
      window.removeEventListener("message", listen);
      window.removeEventListener("blur", left);
      window.removeEventListener("keydown", moves, true);
      clearTimeout(tooLate);
      observer.disconnect();
      clearTimeout(later);
      cancelAnimationFrame(frameAsked);
      playing = null;
      root.remove();
    },
  };
}

/** Needs --surface, --line, --text and --muted from the page. */
export const CURVE_EDITOR_CSS = `.ce { display: grid; gap: 14px; min-width: 0; font-size: 14px; line-height: 1.45; font-variant-numeric: tabular-nums; }
.ce [hidden] { display: none; }
.ce button { min-height: 36px; padding: 0 14px; border: 1px solid transparent; border-radius: 999px; background: transparent; color: var(--muted); font: inherit; font-weight: 500; white-space: nowrap; cursor: pointer; }
.ce button:hover:not(:disabled), .ce button[aria-pressed="true"] { background: rgba(255, 255, 255, 0.08); color: var(--text); }
.ce button:disabled { opacity: 0.45; cursor: default; }
.ce .ce-play, .ce-actions button { border-color: var(--line); color: var(--text); }
.ce-bar, .ce-foot, .ce-actions, .ce-group { display: flex; flex-wrap: wrap; align-items: center; gap: 4px; }
.ce-bar { gap: 8px 16px; }
.ce-group:first-child { margin: 0 auto 0 -14px; }
.ce-foot { justify-content: space-between; gap: 10px 20px; }
.ce-actions { gap: 8px; }
.ce-reading { margin: 0; color: var(--muted); }
.ce-plot { display: block; width: 100%; height: 240px; overflow: visible; font-size: 12px; }
.ce-plot text { fill: var(--muted); }
.ce-guide { fill: none; stroke: rgba(255, 255, 255, 0.12); }
.ce-dots { fill: none; stroke: var(--muted); stroke-width: 3.5; stroke-linecap: round; }
.ce-line { fill: none; stroke: var(--text); stroke-width: 2; stroke-linecap: round; stroke-linejoin: round; }
.ce-line.ce-proposal { stroke-dasharray: 2 6; }
.ce-arms { fill: none; stroke: rgba(255, 255, 255, 0.34); }
.ce-area { fill: rgba(255, 255, 255, 0.16); }
.ce-ghost { fill: none; stroke: var(--muted); stroke-dasharray: 2 3; }
.ce-head { fill: none; stroke: rgba(255, 255, 255, 0.4); }
.ce-mark { fill: var(--text); stroke: var(--surface); stroke-width: 2; }
.ce-handle { cursor: grab; touch-action: none; outline: none; }
.ce-handle:active { cursor: grabbing; }
.ce-handle circle { fill: var(--surface); stroke: var(--text); stroke-width: 2; }
.ce-handle:hover circle, .ce-handle:active circle { fill: var(--text); }
.ce-handle .ce-reach.ce-reach { fill: transparent; stroke: transparent; }
.ce-handle:focus-visible .ce-reach.ce-reach { stroke: var(--text); r: 13px; }
.ce-time, .ce-field { display: grid; align-items: center; gap: 12px; }
.ce-time { grid-template-columns: minmax(0, 1fr) 64px; }
.ce-time output { text-align: right; }
.ce-fields { display: grid; gap: 6px; }
.ce-field { grid-template-columns: 74px minmax(0, 1fr) 92px; min-height: 32px; }
.ce-field > span:first-child { color: var(--muted); }
.ce-number { display: flex; align-items: center; justify-content: flex-end; gap: 4px; color: var(--muted); }
.ce input { min-width: 0; margin: 0; font: inherit; color: var(--text); }
.ce input[type="number"], .ce input[type="text"] { height: 32px; padding: 0 8px; border: 1px solid var(--line); border-radius: 8px; background: transparent; }
.ce input[type="number"] { width: 68px; text-align: right; appearance: textfield; }
.ce input::-webkit-inner-spin-button { display: none; }
.ce-wide { grid-template-columns: 74px minmax(0, 1fr); }
.ce input[type="range"] { appearance: none; width: 100%; height: 24px; background: linear-gradient(rgba(255, 255, 255, 0.2) 0 0) center / 100% 2px no-repeat; cursor: pointer; }
.ce input[type="range"]::-webkit-slider-thumb { appearance: none; width: 16px; height: 16px; border: 0; border-radius: 50%; background: var(--text); }
.ce input[type="range"]::-moz-range-thumb { width: 16px; height: 16px; border: 0; border-radius: 50%; background: var(--text); }
.ce input[type="range"]:disabled { opacity: 0.3; cursor: default; }
@media (pointer: coarse) { .ce button { min-height: 44px; } .ce input[type="range"] { height: 40px; } }
`;
