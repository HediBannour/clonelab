import { curveSvg } from "../curve-svg.ts";
import { curveOfSpec, describeMotion } from "../describe.ts";
import type { ComponentSpec } from "../schema.ts";
import { cssVariables, htmlHeader, indent, type Parts, type Pattern } from "./shared.ts";

/**
 * One clock for the whole page, so everything can be watched slowly: the animations of the browser, and the
 * scripts that draw frame by frame. It has to run before the component. Shared with `clonelab preview`.
 */
export const CLOCK = `const clock = { speed: 1, shown: 0, seen: 0 };
const nextFrame = window.requestAnimationFrame.bind(window);
window.requestAnimationFrame = (draw) => nextFrame((now) => {
  if (now !== clock.seen) {
    clock.shown += clock.seen ? (now - clock.seen) * clock.speed : now;
    clock.seen = now;
  }
  draw(clock.shown);
});
(function follow() {
  for (const animation of document.getAnimations()) {
    if (animation.timeline === document.timeline && animation.playbackRate !== clock.speed) animation.playbackRate = clock.speed;
  }
  nextFrame(follow);
})();`;

/** Plays the component once. Counts its turns, because half of them go back. */
export const playFunction = (play: string | null) => `let turn = 0;
const play = () => {
${indent(play ?? `for (const animation of root.getAnimations({ subtree: true })) {
  animation.cancel();
  animation.play();
}`, 2)}
  turn++;
};`;

const PANEL = `* { box-sizing: border-box; }
body { margin: 0; min-height: 100vh; min-height: 100dvh; display: grid; grid-template-rows: 1fr auto; background: var(--background); color: var(--text); font: 400 var(--font-size) / 1.5 ui-sans-serif, system-ui, sans-serif; -webkit-font-smoothing: antialiased; }
:focus-visible { outline: 2px solid var(--text); outline-offset: 2px; }
.cl-stage { display: grid; place-items: center; min-width: 0; min-height: 380px; padding: 24px; }
.cl-panel { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); gap: 24px 40px; padding: 24px; border-top: 1px solid var(--border); background: var(--surface); }
.cl-panel h1 { margin: 0; font-size: 20px; line-height: 1.25; letter-spacing: -0.01em; }
.cl-panel p { margin: 6px 0 0; color: var(--muted); overflow-wrap: anywhere; }
.cl-panel svg { display: block; width: 100%; height: auto; }
.cl-controls { display: flex; flex-wrap: wrap; gap: 8px; margin: 18px 0; }
.cl-controls button { min-height: 40px; padding: 0 16px; border: 1px solid var(--border); border-radius: 999px; background: transparent; color: var(--text); font: inherit; cursor: pointer; }
.cl-controls button:hover, .cl-controls button[aria-pressed="true"] { background: var(--raised); }
.cl-swatches { display: flex; flex-wrap: wrap; gap: 6px 16px; margin: 0; padding: 0; list-style: none; font-size: 13px; color: var(--muted); }
.cl-swatches li { display: flex; align-items: center; gap: 6px; }
.cl-swatches i { width: 14px; height: 14px; border: 1px solid var(--border); border-radius: 4px; }
@media (max-width: 760px) { .cl-panel { grid-template-columns: minmax(0, 1fr); } }`;

/**
 * A page to show someone: the component, its curve, a replay button and slow motion. It asks the browser to
 * refuse every request, so opening it from a disk or a message sends nothing anywhere.
 */
export function demoPage(spec: ComponentSpec, { title, play }: Pick<Pattern, "title" | "play">, { css, html, js, root }: Parts): string {
  const t = spec.tokens;
  const colors = [["background", t.background], ["surface", t.surface], ["raised", t.raised], ["text", t.text], ["muted", t.muted], ["accent", t.accent]];
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:; form-action 'none'; base-uri 'none'">
  <title>${title}</title>
${indent(htmlHeader(), 2)}
  <style>
${indent([cssVariables(spec), PANEL, css.trim()].join("\n\n"), 4)}
  </style>
  <script>
${indent(CLOCK, 4)}
  </script>
</head>
<body>
  <div class="cl-stage">
${indent(html.trim(), 4)}
  </div>

  <aside class="cl-panel" aria-label="About this component">
    <div>
      <h1>${title}</h1>
      <p>${describeMotion(spec)}. Leaves in ${Math.round(spec.motion.exitMs)} ms.</p>
      <div class="cl-controls">
        <button type="button" data-replay>Replay</button>
        <button type="button" data-speed="0.25" aria-pressed="false">0.25×</button>
        <button type="button" data-speed="0.5" aria-pressed="false">0.5×</button>
        <button type="button" data-speed="1" aria-pressed="true">1×</button>
      </div>
      <ul class="cl-swatches" aria-label="Colours">
${colors.map(([name, value]) => `        <li><i style="background: ${value}"></i>${name} ${value}</li>`).join("\n")}
      </ul>
      <p>Clean-room reconstruction, MIT licence.</p>
    </div>
${indent(curveSvg(curveOfSpec(spec), { width: 560, height: 280, bare: true, title: `Motion curve: ${describeMotion(spec)}` }), 4)}
  </aside>

  <script>
    const root = document.querySelector(".${root}");
${js ? `${indent(js.trim(), 4)}\n` : ""}  </script>
  <script>
${indent(playFunction(play), 4)}
    document.querySelector("[data-replay]").addEventListener("click", play);
    const speeds = [...document.querySelectorAll("[data-speed]")];
    for (const button of speeds) {
      button.addEventListener("click", () => {
        clock.speed = Number(button.dataset.speed);
        for (const one of speeds) one.setAttribute("aria-pressed", String(one === button));
        play();
      });
    }
  </script>
</body>
</html>
`;
}
