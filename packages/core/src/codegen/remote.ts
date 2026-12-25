import type { ComponentSpec } from "../schema.ts";
import { CLOCK, playFunction } from "./demo.ts";
import { PATTERNS } from "./index.ts";
import { cssMotion, indent } from "./shared.ts";

/**
 * Lets the page around a running component play it, slow it down, hold it at one moment and change its curve.
 * They only exchange messages, so the component can run without an origin and still be driven. It listens to the
 * window that shows it and to nobody else, and only sends numbers and yes or no.
 */
const remote = (follows: { name: string; part: number; least: number } | undefined) => `const page = document.documentElement;
const say = (what) => parent.postMessage({ clonelab: what }, "*");
const running = () => document.getAnimations().filter((one) => one.timeline === document.timeline && one.playState !== "finished" && Number.isFinite(one.effect.getComputedTiming().endTime));
// The movement being shaped, and not a colour that fades at the same time or the way back.
const isMain = (one) => Math.abs(Number(one.effect.getTiming().duration) - ms) < 2;
const lengthOf = (list) => Math.max(ms, ...list.map((one) => Number(one.effect.getComputedTiming().endTime)));
let held = [];

const release = () => {
  for (const one of held) try { one.finish(); } catch { one.cancel(); }
  held = [];
};
const hold = () => {
  // What is left of the play before is brought to its end. Otherwise it would pass for the movement that starts now.
  for (const one of running()) one.finish();
  // Half of the turns go back. They are skipped until the component moves in.
  for (let tries = 0; tries < 4 && !held.length; tries++) {
    play();
    const now = running();
    if (now.some(isMain)) held = now;
    else for (const one of now) one.finish();
  }
  for (const one of held) one.pause();
};
let told = 0;
const started = () => {
  const now = running();
  if (held.length || performance.now() - told < 40 || !now.some(isMain)) return;
  told = performance.now();
  say({ started: lengthOf(now) });
};
document.addEventListener("transitionrun", started);

const orders = {
  speed: (value) => { clock.speed = value; },
  curve: (value) => {
    const place = held.length ? held[0].currentTime : null;
    release();
    ms = value ? value.ms : written;
    if (value) {
      page.style.setProperty("--ease", value.ease);
      page.style.setProperty("--duration", ms + "ms");
    } else {
      page.style.removeProperty("--ease");
      page.style.removeProperty("--duration");
    }${follows ? `\n    if (typeof ${follows.name} === "number") ${follows.name} = Math.max(${follows.least}, Math.round(ms / ${follows.part}));` : ""}
    if (place !== null) orders.seek(Number(place));
  },
  play: () => { release(); play(); started(); },
  seek: (value) => {
    if (!held.length) hold();
    for (const one of held) one.currentTime = value;
    say({ held: held.length ? lengthOf(held) : 0 });
  },
};
addEventListener("message", (event) => {
  if (event.source !== parent) return;
  for (const [name, value] of Object.entries(event.data?.clonelab ?? {})) if (Object.hasOwn(orders, name)) orders[name](value);
});
say({ ready: true });`;

/** The CSS version of a component, ready to be driven by the curve editor. `html` may have been changed by hand. */
export function withRemote(html: string, spec: ComponentSpec): string {
  const { play, parts, follows } = PATTERNS[spec.pattern];
  const { ms } = cssMotion(spec);
  const script = `<script>
(() => {
${indent(CLOCK, 2)}
  addEventListener("DOMContentLoaded", () => {
    const root = document.querySelector(".${parts(spec).root}");
    if (!root) return;
    const written = ${ms};
    let ms = written;
${indent(playFunction(play), 4)}
${indent(remote(follows), 4)}
  });
})();
</script>
`;
  // The clock has to run before the component does.
  const ready = follows ? html.replace(new RegExp(`const (${follows.name} = [\\d.]+;)`), "var $1") : html;
  const at = ready.search(/<\/head>|<script|<body/i);
  return at < 0 ? script + ready : ready.slice(0, at) + script + ready.slice(at);
}
