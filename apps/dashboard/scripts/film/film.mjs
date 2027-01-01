// Makes the pictures of docs/media: the film, the moving pictures of the README, and the stills.
// Nothing is acted. The pages are the ones that CloneLab writes, used with a real pointer, and the numbers come from
// src/generated. Time stands still between two pictures, so the film is smooth on any computer.
//   node scripts/film/film.mjs              everything, in a few minutes
//   node scripts/film/film.mjs game api     only these scenes, kept in .film to look at them
//   node scripts/film/film.mjs join         puts the scenes of .film together again
import { spawn } from "node:child_process";
import { once } from "node:events";
import { copyFile, mkdir, readFile, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { demoHar, demoSounds, demoStylesheet, demoTrace, demoTranscript, readSounds, readWav } from "@clonelab/core";
import { EXAMPLES, springAt, springSettleMs } from "@clonelab/core/light";
import { openBrowser } from "@clonelab/core/node";
import { render, wav } from "../../../../packages/core/kits/sound/synth.ts";
import config from "../../../../clonelab.config.json" with { type: "json" };
import summary from "../../src/generated/labs.json" with { type: "json" };

const here = (path) => fileURLToPath(new URL(path, import.meta.url));
const require = createRequire(import.meta.url);
const [ROOT, WORK, MEDIA] = [here("../../"), here("../../.film/"), here("../../../../docs/media/")];
/** Pages count 16 ms for a picture. Shown 60 times a second, everything is 4 % slower than in life. */
const [STEP, RATE] = [16, 60];
const only = process.argv.slice(2);
await mkdir(WORK, { recursive: true });

// --- What was shown to CloneLab, drawn as it is
const escape = (text) => text.replaceAll("&", "&amp;").replaceAll("<", "&lt;");
const pre = (text, size = 16) => `<pre style="font-size: ${size}px">${escape(text.split("\n").map((line) => line.slice(0, 104)).slice(0, 29).join("\n"))}</pre>`;
function jumps() {
  const { trace } = JSON.parse(demoTrace());
  const [x0, x1] = [Math.min(...trace.map(({ x }) => x)), Math.max(...trace.map(({ x }) => x))];
  const [y0, y1] = [Math.min(...trace.map(({ y }) => y)), Math.max(...trace.map(({ y }) => y))];
  const scale = 800 / (x1 - x0);
  const middle = 378 - ((y1 - y0) * scale) / 2;
  return `<svg viewBox="0 0 940 756">${trace.map(({ x, y }) => `<circle cx="${(70 + (x - x0) * scale).toFixed(1)}" cy="${(middle + (y - y0) * scale).toFixed(1)}" r="3.6" fill="#d9d9de"/>`).join("")}</svg>`;
}
function wave() {
  const { samples } = readWav(demoSounds());
  const bars = 290;
  const each = Math.floor(samples.length / bars);
  const high = Array.from({ length: bars }, (_, i) => Math.max(...samples.subarray(i * each, (i + 1) * each).map(Math.abs)));
  const most = Math.max(...high);
  return `<svg viewBox="0 0 940 756">${high.map((value, i) => { const tall = 2 + (value / most) * 300; return `<rect x="${35 + i * 3}" y="${(378 - tall / 2).toFixed(1)}" width="1.6" height="${tall.toFixed(1)}" fill="#d9d9de"/>`; }).join("")}</svg>`;
}
const call = demoHar().log.entries.find(({ request }) => request.method === "POST" && request.url.includes("/v1/"));
const parts = Object.entries({ api: "API", agent: "Agent", game: "Game", sound: "Sound", system: "Design system" });

// --- The scenes. Each act is [second, what happens]. An act that gives false is tried again at the next picture, and what
// follows waits with it.
const facts = (id, ...which) => which.map((i) => summary[id].facts[i]);
const proved = (id) => `out of 100. ${summary[id].tally.proved} claims of ${summary[id].tally.testable} proved by running it.`;
const inFrame = (selector, text) => ({ frame }) => { const found = frame.locator(selector); return (text ? found.filter({ hasText: text }) : found).first(); };
const there = (selector) => async ({ frame }) => (await frame.locator(selector).count()) > 0;
const heard = [];
const [HUE, SEAM] = ["[data-knobs] input", "input.seam"];
const SCENES = {
  open: { card: { big: ["Rebuild any software", "from the outside."], trace: true }, seconds: 2.7 },
  game: {
    show: "Show it the path of a jump.", get: "Get a game that feels the same.", command: "clonelab analyze pip.json", facts: facts("game", 0, 1, 2), score: proved("game"), raw: jumps(), seconds: 9.4, still: 4.6,
    acts: [[4.7, ({ stage }) => stage.evaluate(() => { document.querySelector(".said").style.opacity = "0"; document.querySelector(".window").classList.add("full"); })]],
  },
  api: {
    show: "Show it a recording of the network.", get: "Get a backend that answers.", command: "clonelab analyze orchard.har", facts: facts("api", 0, 3, 4), score: proved("api"), raw: pre(JSON.stringify(call, null, 2)), seconds: 8,
    // The page tries every route as soon as it opens. In steps of 1 ms, so that calls do not fall together.
    fine: [1.7, 4],
    acts: [
      [4.4, (to) => to.go(async ({ frame }) => frame.locator("button", { hasText: "POST" }).filter({ hasText: /\/v1\/projects$/ }).first())], [5.1, (to) => to.press()], [5.4, (to) => to.go(inFrame("button", /^Send$/))], [6.1, (to) => to.press()],
      ...Array.from({ length: 24 }, (_, i) => [6.25 + i / 60, (to) => to.stage.mouse.wheel(0, 14)]),
    ],
  },
  agent: {
    show: "Show it a conversation with an agent.", get: "Get a harness that asks first.", command: "clonelab analyze harbour.jsonl", facts: facts("agent", 2, 3, 4), score: proved("agent"), raw: pre(demoTranscript().split("\n").slice(2).join("\n")), seconds: 9.4,
    acts: [[3.1, (to) => to.go(inFrame("form.compose button[type=submit]"))], [3.7, (to) => to.press()], [4.6, there(".gate button.main")], [5.2, (to) => to.go(inFrame(".gate button.main"))], [6, (to) => to.press()], [6.7, there(".gate button.main")], [7.1, (to) => to.go(inFrame(".gate button.main"), 260)], [7.6, (to) => to.press()]],
  },
  sound: {
    show: "Show it a recording of sounds.", get: "Get sounds made of code.", command: "clonelab analyze pebble.wav", facts: facts("sound", 0, 1, 2), score: proved("sound"), raw: wave(), seconds: 7.6,
    acts: ["tick", "rise", "chime", "beep", "breath", "bell"].flatMap((name, i) => [[3.2 + i * 0.62, (to) => to.go(inFrame(`[data-sound=${name}]`), i ? 280 : 420)], [3.66 + i * 0.62, async (to) => { heard.push([name, to.now()]); await to.press(); }]]),
  },
  system: {
    show: "Show it a stylesheet.", get: "Get two themes that can be read.", command: "clonelab analyze kelp.css", facts: facts("system", 0, 1), score: proved("system"), raw: pre(demoStylesheet().trim()), seconds: 7.8, wide: 1240, still: 3,
    acts: [
      [3, (to) => to.go(async (all) => handle(all, HUE))], [3.6, (to) => to.hold()], [3.65, (to) => to.go(async (all) => handle(all, HUE, 0.5), 1500)], [5.25, (to) => to.drop()],
      [5.3, (to) => to.go(async (all) => handle(all, SEAM))], [5.9, (to) => to.hold()], [5.95, (to) => to.go(async (all) => handle(all, SEAM, 0.12), 1200)], [7.3, (to) => to.drop()],
    ],
  },
  product: {
    show: "Put them together.", get: "The agent uses the API, and asks first.", command: "clonelab blueprint", facts: [`${summary.api.facts[0].split(" from ")[0]} of the API became tools of the agent`, "BLUEPRINT.md lists what is left to connect"], score: "out of 100 for the agent and the API, running as one.", seconds: 9,
    raw: pre(`${parts.map(([id, name]) => `${name.padEnd(16)}${summary[id].score}/100   ${summary[id].given}`).join("\n")}`, 24),
    acts: [[3.1, (to) => to.go(inFrame("form.compose button[type=submit]"))], [3.7, (to) => to.press()], [4.6, there(".gate button.main")], [5.3, (to) => to.go(inFrame(".gate button.main"))], [6.1, (to) => to.press()]],
  },
  close: { card: { big: ["Get clean", "MIT code."], trace: true, foot: [new URL(config.siteUrl).host, "Every product in this film is invented. Everything on the screen is real output."] }, seconds: 3.6 },
};
/** The thumb of a slider of the design system, where it is now or somewhere on its track. */
async function handle({ frame }, which, share) {
  const slider = frame.locator(which).first();
  const box = await slider.boundingBox();
  const at = share ?? (await slider.evaluate((one) => (one.value - one.min) / (one.max - one.min)));
  return { x: box.x + 9 + at * (box.width - 18), y: box.y + box.height / 2 };
}

// --- The stage
const files = { "/": ["text/html; charset=utf-8", here("stage.html")], "/font/mona": ["font/woff2", require.resolve("@fontsource-variable/mona-sans/files/mona-sans-latin-wdth-normal.woff2")], "/font/commit": ["font/woff2", require.resolve("@fontsource/commit-mono/files/commit-mono-latin-400-normal.woff2")] };
for (const id of Object.keys(summary)) files[`/lab/${id}`] = ["text/html; charset=utf-8", `${ROOT}public/frames/labs/${id}.html`];
const server = createServer((request, response) => void (async () => {
  const found = files[new URL(request.url, "http://stage").pathname];
  if (!found) { response.writeHead(404).end(); return; }
  response.writeHead(200, { "content-type": found[0] }).end(await readFile(found[1]));
})().catch(() => response.destroy()));
server.listen(0, "127.0.0.1");
await once(server, "listening");
const address = `http://127.0.0.1:${server.address().port}`;

function ffmpeg(args) {
  const child = spawn("ffmpeg", ["-v", "error", "-y", ...args], { stdio: ["pipe", "inherit", "inherit"] });
  return { input: child.stdin, done: once(child, "close").then(([code]) => { if (code) throw new Error(`ffmpeg stopped with ${code}`); }) };
}
const COLOURS = ["-pix_fmt", "yuv420p", "-vf", "scale=out_color_matrix=bt709:out_range=tv", "-colorspace", "bt709", "-color_primaries", "bt709", "-color_trc", "bt709", "-color_range", "tv"];

/** Moves every animation by one step. They would follow the clock of the computer otherwise. */
const advance = (ms) => {
  const known = (window.__film ??= new Map());
  for (const one of document.getAnimations()) {
    if (one.playState === "finished" || one.playState === "idle") continue;
    if (!known.has(one)) { one.pause(); known.set(one, 0); }
    const time = known.get(one) + ms;
    const end = one.effect?.getComputedTiming().endTime ?? 0;
    known.set(one, time);
    if (time >= end) { known.delete(one); one.finish(); } else one.currentTime = time;
  }
};

async function film(browser, id) {
  const scene = SCENES[id];
  const context = await browser.newContext({ viewport: { width: 1600, height: 900 }, deviceScaleFactor: 1.2 });
  const stage = await context.newPage();
  stage.on("pageerror", (error) => { console.log(id, error.message); });
  await stage.clock.install({ time: new Date("2026-12-24T09:00:00Z") });
  await stage.goto(address);
  await stage.clock.pauseAt(new Date("2026-12-24T09:00:10Z"));
  await stage.evaluate(() => document.fonts.ready);
  const cdp = await context.newCDPSession(stage);
  const out = ffmpeg(["-f", "image2pipe", "-framerate", String(RATE), "-c:v", "png", "-i", "-", ...COLOURS, "-c:v", "libx264", "-preset", "fast", "-crf", "10", `${WORK}${id}.mp4`]);

  let n = 0;
  const now = () => n / RATE;
  let [at, way] = [{ x: 1240, y: 980 }, null];
  const to = {
    stage, now, frame: null,
    async go(where, ms = 560) {
      const target = await where(to);
      const box = target.boundingBox ? await target.boundingBox() : null;
      if (target.boundingBox && !box) throw new Error(`${id}: nothing to point at`);
      way = { from: at, to: box ? { x: box.x + box.width / 2, y: box.y + box.height / 2 } : target, since: now(), ms };
      await stage.evaluate(() => document.querySelector(".hand").classList.add("on"));
    },
    hold: () => stage.mouse.down(), drop: () => stage.mouse.up(),
    press: async () => { await stage.mouse.down(); await stage.mouse.up(); },
  };
  const acts = [...(scene.acts ?? [])];
  const act = (second, what) => acts.push([second, what]);

  if (scene.card) {
    const { big, foot, trace } = scene.card;
    await stage.evaluate(({ big, foot }) => {
      document.querySelector(".card").hidden = false;
      document.querySelector(".big").replaceChildren(...big.map((text) => Object.assign(document.createElement("span"), { textContent: text })));
      if (foot) { document.querySelector(".foot b").textContent = foot[0]; document.querySelector(".foot span").textContent = foot[1]; }
    }, { big, foot });
    if (trace) {
      // The spring of the first example: one dot for each picture of a recording, then the curve that goes through them.
      const { spring } = EXAMPLES[0].spec.motion;
      const settle = springSettleMs(spring);
      const [left, right, base, top] = [122, 1478, foot ? 690 : 760, foot ? 520 : 560];
      const place = (ms) => [left + (ms / settle) * (right - left), base - springAt(spring, ms / 1000) * (base - top)];
      const dots = Array.from({ length: Math.floor(settle / (1000 / 60)) + 1 }, (_, i) => place((i * 1000) / 60));
      const line = Array.from({ length: 200 }, (_, i) => `${i ? "L" : "M"}${place((i / 199) * settle).map((one) => one.toFixed(1)).join(" ")}`).join("");
      await stage.evaluate(({ dots, line }) => { document.querySelector(".trace").innerHTML = `<path class="fit" pathLength="1" d="${line}" stroke="#77777d" stroke-width="3"/>${dots.map(([x, y]) => `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="5.5" fill="#f5f5f7" stroke="#050505" stroke-width="2" opacity="0"/>`).join("")}`; }, { dots, line });
      dots.forEach((_, i) => act(0.12 + i * (0.95 / dots.length), () => stage.evaluate((i) => document.querySelectorAll(".trace circle")[i].setAttribute("opacity", "1"), i)));
      act(1.05, () => stage.evaluate(() => document.querySelector(".fit").classList.add("on")));
    }
    act(0, () => stage.evaluate(() => document.querySelectorAll(".big span").forEach((one) => one.classList.add("on"))));
    if (foot) act(0.7, () => stage.evaluate(() => document.querySelector(".foot").classList.add("on")));
  } else {
    const { show, get, facts, score, raw } = scene;
    await stage.evaluate(({ show, get, facts, score, raw }) => {
      document.querySelector(".scene").hidden = false;
      document.querySelector("#show").textContent = show;
      document.querySelector("#get").textContent = get;
      document.querySelector("ul").replaceChildren(...facts.map((text) => Object.assign(document.createElement("li"), { textContent: text.replace(/\.$/, "") })));
      document.querySelector(".score b").textContent = "100";
      document.querySelector(".score span").textContent = score;
      document.querySelector(".raw").innerHTML = raw;
    }, { show, get, facts, score, raw });
    if (id !== "product" && summary[id].score !== 100) throw new Error(`${id} has ${summary[id].score}. The film says 100.`);
    if (scene.wide) await stage.evaluate((wide) => { const share = 940 / wide; Object.assign(document.querySelector("iframe").style, { width: `${wide}px`, height: `${756 / share}px`, transform: `scale(${share})`, transformOrigin: "0 0" }); }, scene.wide);
    act(0.05, () => stage.evaluate(() => { document.querySelector("#show").classList.add("on"); document.querySelector(".raw").classList.add("on"); }));
    [...scene.command].forEach((_, i, all) => act(0.45 + i * (1 / all.length), () => stage.evaluate((text) => { document.querySelector(".typed span").textContent = text; }, scene.command.slice(0, i + 1))));
    act(1.7, async () => {
      await stage.evaluate(async (path) => { document.querySelector(".typed").dataset.ran = ""; const frame = document.querySelector("iframe"); const ready = new Promise((resolve) => { frame.addEventListener("load", resolve, { once: true }); }); frame.src = path; await ready; }, `/lab/${id}`);
      to.frame = stage.frameLocator("iframe");
    });
    act(1.8, () => stage.evaluate(() => { for (const one of [document.querySelector("iframe"), document.querySelector(".edge"), document.querySelector("#get")]) one.classList.add("on"); document.querySelector("#show").classList.add("past"); }));
    act(2.5, () => stage.evaluate(() => { document.querySelector(".edge").hidden = true; }));
    scene.facts.forEach((_, i) => act(2 + i * 0.22, () => stage.evaluate((i) => document.querySelectorAll("li")[i].classList.add("on"), i)));
    act(3, () => stage.evaluate(() => document.querySelector(".score").classList.add("on")));
  }
  acts.sort((a, b) => a[0] - b[0]);

  let late = 0;
  for (; n < Math.round(scene.seconds * RATE) + late; n++) {
    while (acts.length && acts[0][0] + late / RATE <= now()) {
      if ((await acts[0][1](to)) === false) { if (++late > 10 * RATE) throw new Error(`${id}: what was expected at ${acts[0][0]} s never came`); break; }
      acts.shift();
    }
    if (way) {
      const share = Math.min(1, ((now() - way.since) * 1000) / way.ms);
      const eased = share < 0.5 ? 4 * share ** 3 : 1 - (-2 * share + 2) ** 3 / 2;
      at = { x: way.from.x + (way.to.x - way.from.x) * eased, y: way.from.y + (way.to.y - way.from.y) * eased };
      await stage.mouse.move(at.x, at.y);
      await stage.evaluate(({ x, y }) => { document.querySelector(".hand").style.transform = `translate(${x - 6}px, ${y - 3}px)`; }, at);
      if (share === 1) way = null;
    }
    if (!scene.card && n === Math.round((scene.still ?? scene.seconds) * RATE) - 1) await stage.screenshot({ path: `${WORK}${id}.png`, clip: { x: 588, y: 72, width: 940, height: 756 } });
    if (scene.fine && now() >= scene.fine[0] && now() < scene.fine[1]) for (let ms = 0; ms < STEP; ms++) await stage.clock.runFor(1); else await stage.clock.runFor(STEP);
    for (const frame of stage.frames()) await frame.evaluate(advance, STEP);
    const { data } = await cdp.send("Page.captureScreenshot", { format: "png", optimizeForSpeed: true, clip: { x: 0, y: 0, width: 1600, height: 900, scale: 1.2 } });
    if (!out.input.write(Buffer.from(data, "base64"))) await once(out.input, "drain");
  }
  out.input.end();
  await out.done;
  await context.close();
  await writeFile(`${WORK}${id}.json`, JSON.stringify({ seconds: n / RATE, heard: id === "sound" ? heard : [] }));
  console.log(`${id}: ${n} pictures${late ? `, ${(late / RATE).toFixed(1)} s of them waiting` : ""}`);
}

const opened = await openBrowser();
if (!opened.browser) throw new Error(`${opened.reason} ${opened.hint}`);
const wanted = only.length ? only.filter((id) => id !== "join") : Object.keys(SCENES);
try {
  // Four at once: more would only wait for each other.
  const left = [...wanted].sort((a, b) => SCENES[b].seconds - SCENES[a].seconds);
  await Promise.all(Array.from({ length: 4 }, async () => { for (let id = left.shift(); id; id = left.shift()) await film(opened.browser, id); }));
} finally {
  await opened.browser.close();
  server.closeAllConnections();
  server.close();
}

if (!only.length || only.includes("join")) await join();

/** Puts the scenes one after the other. The only sounds are the ones that CloneLab wrote, where they are played. */
async function join() {
  await mkdir(MEDIA, { recursive: true });
  const about = await Promise.all(Object.keys(SCENES).map(async (id) => ({ id, ...JSON.parse(await readFile(`${WORK}${id}.json`, "utf8")) })));
  const total = about.reduce((sum, { seconds }) => sum + seconds, 0);
  const track = new Float32Array(Math.ceil(total * 48_000));
  const { samples, rate } = readWav(demoSounds());
  const { spec } = readSounds(samples, rate, { label: "pebble.wav" });
  let began = 0;
  for (const { seconds, heard } of about) {
    for (const [name, at] of heard) render(spec.sounds.find((one) => one.name === name)).forEach((value, i) => { const place = Math.round((began + at) * 48_000) + i; if (place < track.length) track[place] += value * 0.8; });
    began += seconds;
  }
  await writeFile(`${WORK}track.wav`, wav(track));
  await writeFile(`${WORK}list.txt`, about.map(({ id }) => `file '${id}.mp4'`).join("\n"));
  // The large one is to post. The small one goes with the repository, where no file is over 5 MB.
  const whole = (size, crf, path) => ffmpeg(["-f", "concat", "-i", `${WORK}list.txt`, "-i", `${WORK}track.wav`, "-pix_fmt", "yuv420p", ...(size ? ["-vf", `scale=${size}:-2:flags=lanczos`] : []), "-colorspace", "bt709", "-color_primaries", "bt709", "-color_trc", "bt709", "-color_range", "tv", "-c:v", "libx264", "-preset", "slow", "-crf", String(crf), "-c:a", "aac", "-b:a", "128k", "-movflags", "+faststart", "-shortest", path]).done;
  await Promise.all([whole(null, 17, `${WORK}clonelab-1080p.mp4`), whole(1440, 23, `${MEDIA}clonelab.mp4`)]);
  // The last picture of a loop can stay a little longer, to be read.
  const moving = (cuts, path, stay = 0) => ffmpeg([...cuts.flatMap(([id, from, to]) => ["-ss", String(from), "-to", String(to), "-i", `${WORK}${id}.mp4`]), "-filter_complex", `${cuts.map((_, i) => `[${i}:v]`).join("")}concat=n=${cuts.length}:v=1,tpad=stop_mode=clone:stop_duration=${stay},fps=12.5,scale=880:-1:flags=lanczos,split[a][b];[a]palettegen=max_colors=256:stats_mode=full[p];[b][p]paletteuse=dither=bayer:bayer_scale=5:diff_mode=rectangle`, path]).done;
  await Promise.all([
    moving([["game", 1.6, 5.6], ["api", 1.6, 4.2], ["agent", 4.4, 8.4], ["system", 1.7, 7.2]], `${MEDIA}clonelab.gif`),
    moving([["api", 0.45, SCENES.api.seconds]], `${MEDIA}api.gif`, 1.5),
  ]);
  await Promise.all(about.filter(({ id }) => !SCENES[id].card).map(({ id }) => copyFile(`${WORK}${id}.png`, `${MEDIA}${id}.png`)));
  console.log(`Wrote docs/media, and .film/clonelab-1080p.mp4 to post: ${Math.round(total)} s`);
}
