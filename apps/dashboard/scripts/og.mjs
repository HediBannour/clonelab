// Draws public/og.png, the picture shown when someone shares the site. Run it by hand after changing the headline.
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { EXAMPLES, springAt, springSettleMs } from "@clonelab/core/light";
import { openBrowser } from "@clonelab/core/node";

const require = createRequire(import.meta.url);
const font = (await readFile(require.resolve("@fontsource-variable/mona-sans/files/mona-sans-latin-wdth-normal.woff2"))).toString("base64");
const spring = EXAMPLES[0].spec.motion.spring;
const settle = springSettleMs(spring);

// The picture is the measurement: one dot per frame at 60 frames per second.
const [left, right, base, top] = [72, 1128, 572, 432];
const at = (ms) => [left + (ms / settle) * (right - left), base - springAt(spring, ms / 1000) * (base - top)].map((n) => n.toFixed(1));
const line = Array.from({ length: 161 }, (_, i) => `${i ? "L" : "M"}${at((i / 160) * settle).join(" ")}`).join("");
const dots = Array.from({ length: Math.floor(settle / (1000 / 60)) + 1 }, (_, i) => at((i * 1000) / 60)).map(([x, y]) => `<circle cx="${x}" cy="${y}" r="5.5"/>`).join("");

const html = `<!doctype html><meta charset="utf-8"><style>
@font-face { font-family: Mona; src: url(data:font/woff2;base64,${font}) format("woff2"); font-weight: 200 900; font-stretch: 75% 125%; }
body { margin: 0; width: 1200px; height: 630px; background: #050505; color: #f5f5f7; font-family: Mona; position: relative; overflow: hidden; }
p { position: absolute; margin: 0; left: 72px; top: 60px; display: flex; align-items: center; gap: 14px; font-size: 32px; font-weight: 600; font-stretch: 112%; letter-spacing: -0.02em; }
h1 { position: absolute; margin: 0; left: 69px; top: 122px; font-size: 80px; white-space: nowrap; line-height: 1.03; font-weight: 560; font-stretch: 114%; letter-spacing: -0.038em; }
svg.trace { position: absolute; inset: 0; }
</style>
<p><svg width="38" height="38" viewBox="0 0 22 22" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M3.5 17.5C8.5 17.5 8 4.5 18.5 4.5"/><circle cx="3.5" cy="17.5" r="1.6" fill="currentColor" stroke="none"/><circle cx="18.5" cy="4.5" r="1.6" fill="currentColor" stroke="none"/></svg>CloneLab</p>
<h1>Rebuild any software<br>from the outside.<br>Get clean MIT code.</h1>
<svg class="trace" width="1200" height="630" fill="none"><path d="M${left} ${base}H${right}M${left} ${top}H${right}" stroke="#ffffff" stroke-opacity="0.13"/><path d="${line}" stroke="#77777d" stroke-width="3"/><g fill="#f5f5f7" stroke="#050505" stroke-width="2">${dots}</g></svg>`;

const opened = await openBrowser();
if (!opened.browser) throw new Error(`${opened.reason} ${opened.hint}`);
const page = await opened.browser.newPage({ viewport: { width: 1200, height: 630 } });
await page.setContent(html);
await page.evaluate(() => document.fonts.ready);
await page.screenshot({ path: fileURLToPath(new URL("../public/og.png", import.meta.url)) });
await opened.browser.close();
console.log("Wrote public/og.png");
