import { bezierAt, CURVE_EDITOR_CSS, mountCurveEditor, springAt, springSettleMs } from "@clonelab/core";

export const PAGE = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>CloneLab preview</title>
  <link rel="icon" href="data:,">
  <link rel="stylesheet" href="/app.css">
  <script type="module" src="/app.js"></script>
</head>
<body>
  <header>
    <div>
      <h1 id="title">Loading</h1>
      <p id="meta"></p>
    </div>
    <p id="score"></p>
    <button id="card" type="button">Save card as PNG</button>
  </header>
  <main>
    <section class="stage" aria-label="Live preview">
      <iframe id="frame" title="Running component" src="/frame" sandbox="allow-scripts"></iframe>
      <div class="bar">
        <p id="note"></p>
        <button id="narrow" type="button" aria-pressed="false">Phone width</button>
      </div>
      <div id="editor"></div>
    </section>
    <section class="side" aria-label="Details">
      <div role="tablist" aria-label="Details" id="tabs"></div>
      <div id="panel" role="tabpanel" tabindex="0"></div>
    </section>
  </main>
</body>
</html>
`;

export const STYLE = `:root { color-scheme: dark; --bg: #050505; --surface: #0b0b0d; --line: rgba(255,255,255,.08); --text: #f5f5f7; --muted: #8e8e93; }
* { box-sizing: border-box; }
body { margin: 0; min-height: 100dvh; display: grid; grid-template-rows: auto 1fr; background: var(--bg); color: var(--text); font: 400 15px/1.5 ui-sans-serif, system-ui, sans-serif; }
header { display: flex; flex-wrap: wrap; align-items: center; gap: 8px 24px; padding: 16px 24px; border-bottom: 1px solid var(--line); }
header > div { flex: 1 1 260px; min-width: 0; }
h1 { margin: 0; font-size: 20px; line-height: 1.25; font-weight: 600; letter-spacing: -.01em; }
header p { margin: 2px 0 0; color: var(--muted); overflow-wrap: anywhere; }
header b { color: var(--text); font-size: 20px; font-weight: 600; font-variant-numeric: tabular-nums; }
code { font: 400 13px/1.6 ui-monospace, "Cascadia Code", Menlo, Consolas, monospace; }
main { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); min-height: 0; }
.stage { display: grid; grid-template-rows: minmax(260px, 1fr) auto auto; min-height: 0; overflow: auto; border-right: 1px solid var(--line); }
iframe { width: 100%; height: 100%; margin: 0 auto; border: 0; background: var(--surface); }
iframe.narrow { width: min(100%, 390px); }
.bar { display: flex; flex-wrap: wrap; align-items: center; gap: 8px 12px; padding: 10px 24px; border-block: 1px solid var(--line); }
.bar p { flex: 1 1 200px; margin: 0; color: var(--muted); font-size: 14px; }
#editor { padding: 14px 24px 0; }
#editor .ce-foot { position: sticky; bottom: 0; padding: 10px 0 14px; background: var(--bg); }
button { min-height: 36px; padding: 0 14px; border: 1px solid var(--line); border-radius: 999px; background: transparent; color: var(--text); font: inherit; font-size: 14px; font-weight: 500; cursor: pointer; }
button:hover, button[aria-pressed="true"] { background: rgba(255,255,255,.08); }
.ce-actions .main { border-color: var(--text); background: var(--text); color: var(--bg); }
.ce-actions .main:hover:not(:disabled) { background: #d9d9de; color: var(--bg); }
:focus-visible { outline: 2px solid var(--text); outline-offset: 2px; }
.side { display: grid; grid-template-rows: auto 1fr; min-height: 0; }
[role="tablist"] { display: flex; flex-wrap: wrap; padding: 0 12px; border-bottom: 1px solid var(--line); }
[role="tab"] { min-height: 44px; padding: 0 12px; border: 0; border-radius: 0; box-shadow: inset 0 0 0 transparent; color: var(--muted); }
[role="tab"]:hover { background: transparent; color: var(--text); }
[role="tab"][aria-selected="true"] { color: var(--text); box-shadow: inset 0 -2px 0 var(--text); }
[role="tab"]:focus-visible { outline-offset: -4px; }
#panel { overflow: auto; padding: 16px 24px 24px; }
#panel > p { margin: 0 0 14px; color: var(--muted); }
#panel a { color: inherit; text-underline-offset: 3px; }
.row { display: flex; align-items: center; justify-content: space-between; gap: 12px; margin-bottom: 12px; }
.row span { overflow-wrap: anywhere; }
pre { margin: 0 0 24px; font: 400 13px/1.6 ui-monospace, "Cascadia Code", Menlo, Consolas, monospace; white-space: pre-wrap; overflow-wrap: anywhere; tab-size: 2; }
mark { display: block; margin: 0 -8px; padding: 0 8px; border-radius: 4px; background: rgba(255,255,255,.12); color: inherit; }
img { display: block; max-width: 100%; border: 1px solid var(--line); }
@media (min-width: 861px) { body { height: 100dvh; } }
@media (max-width: 860px) { main { grid-template-columns: minmax(0, 1fr); } .stage { border-right: 0; } #editor { padding-inline: 16px; } }
${CURVE_EDITOR_CSS}`;

/** The editor is a function of the core. It is sent as text, with the three functions it needs. */
export const SCRIPT = `${[bezierAt, springAt, springSettleMs, mountCurveEditor].map(String).join("\n")}

const RUNNING = "The CSS version, running. Save a file and it reloads.";
const $ = (id) => document.getElementById(id);
const make = (tag, text, className) => Object.assign(document.createElement(tag), { textContent: text ?? "", className: className ?? "" });
let data = null;
let current = 0;
let tune = null;
let editor = null;
let mounted = "";
let pending = null;

function flash(button, text) {
  const before = button.dataset.label ?? button.textContent;
  button.dataset.label = before;
  button.textContent = text;
  setTimeout(() => { button.textContent = button.dataset.label; }, 1600);
}
async function copy(button, text) {
  try { await navigator.clipboard.writeText(await text()); flash(button, "Copied"); }
  catch { flash(button, "Select the text to copy it"); }
}

const query = () => (tune ? "?" + new URLSearchParams({ tune: JSON.stringify(tune) }) : "");
/** Writes the curve of the editor in every stack. Only the last request counts. */
function refreshCode() {
  const mine = fetch("/code.json" + query()).then((answer) => answer.json()).then((code) => {
    if (mine !== pending) return;
    for (const { target, files } of code) data.tabs.find((tab) => tab.target === target).files = files;
    show();
  });
  pending = mine;
  return mine;
}
let waiting = 0;
const later = () => { clearTimeout(waiting); waiting = setTimeout(refreshCode, 90); };

const stack = () => (data.tabs[current].target ? data.tabs[current] : data.tabs.find((tab) => tab.target === "css"));

function licenceOf({ needs, licence }) {
  const line = make("p", needs + " ");
  const link = make("a", licence.name + " licence");
  if (licence.name !== "MIT") { line.append(licence.note + " "); link.textContent = "Read it"; }
  link.href = licence.url;
  link.target = "_blank";
  link.rel = "noopener noreferrer";
  line.append(link);
  return line;
}

function show() {
  const tab = data.tabs[current];
  const panel = $("panel");
  const place = panel.scrollTop;
  panel.setAttribute("aria-labelledby", "tab-" + current);
  panel.replaceChildren();
  if (tab.image) {
    const image = new Image();
    image.src = tab.image;
    image.alt = "Picture of the source, for reference only";
    panel.append(image);
    return;
  }
  if (tab.licence) panel.append(licenceOf(tab));
  for (const file of tab.files) {
    const row = make("div", "", "row");
    const button = make("button", "Copy");
    button.type = "button";
    button.addEventListener("click", () => copy(button, () => file.text));
    row.append(make("span", file.path), button);
    panel.append(row);
    if (file.missed) panel.append(make("p", "This file was changed by hand where its movement is written. The new curve was left out there: copy its numbers from the editor."));
    const pre = document.createElement("pre");
    const changed = new Set(file.changed);
    if (!changed.size) pre.textContent = file.text;
    else file.text.split("\\n").forEach((line, i) => pre.append(changed.has(i) ? make("mark", line || " ") : line + "\\n"));
    panel.append(pre);
  }
  panel.scrollTop = place;
  const main = $("copy-code");
  if (main && !main.textContent.startsWith("Copied")) main.dataset.label = main.textContent = "Copy " + stack().label + " code";
}

function select(index, focus) {
  current = (index + data.tabs.length) % data.tabs.length;
  [...$("tabs").children].forEach((button, i) => {
    button.setAttribute("aria-selected", String(i === current));
    button.tabIndex = i === current ? 0 : -1;
    if (i === current && focus) button.focus();
  });
  $("panel").scrollTop = 0;
  show();
}

function mount() {
  // The editor keeps what was changed in it, unless the measured movement itself is another one.
  const now = JSON.stringify(data.editor);
  if (now === mounted) return;
  mounted = now;
  tune = null;
  editor?.destroy();
  editor = ${mountCurveEditor.name}($("editor"), {
    ...data.editor,
    maths: { bezierAt: ${bezierAt.name}, springAt: ${springAt.name}, springSettleMs: ${springSettleMs.name} },
    frame: () => $("frame"),
    onChange: (next) => { tune = next; later(); },
  });
  const button = make("button", "", "main");
  button.type = "button";
  button.id = "copy-code";
  button.addEventListener("click", () => copy(button, async () => {
    clearTimeout(waiting);
    await refreshCode();
    return stack().files.map((file) => file.text).join("\\n");
  }));
  editor.actions.append(button);
}

function render(next) {
  data = next;
  document.title = data.title + ", CloneLab preview";
  $("title").textContent = data.title;
  $("meta").textContent = data.id + ", " + data.notice;
  $("score").replaceChildren(...(data.score === null ? ["Not checked yet. Run ", make("code", data.command + " verify " + data.id)] : [make("b", data.score), "/100 with clonelab verify"]));
  $("note").textContent = RUNNING;
  $("tabs").replaceChildren(...data.tabs.map((tab, i) => {
    const button = make("button", tab.label);
    button.type = "button";
    button.role = "tab";
    button.id = "tab-" + i;
    button.setAttribute("aria-controls", "panel");
    button.addEventListener("click", () => select(i));
    return button;
  }));
  mount();
  select(Math.min(current, data.tabs.length - 1));
  if (tune) refreshCode();
}

const load = async () => render(await (await fetch("/data.json")).json());

$("tabs").addEventListener("keydown", (event) => {
  const to = { ArrowRight: current + 1, ArrowLeft: current - 1, Home: 0, End: data.tabs.length - 1 }[event.key];
  if (to === undefined) return;
  event.preventDefault();
  select(to, true);
});
$("narrow").addEventListener("click", (event) => {
  const on = $("frame").classList.toggle("narrow");
  event.currentTarget.setAttribute("aria-pressed", String(on));
});
$("card").addEventListener("click", async (event) => {
  const button = event.currentTarget;
  try {
    const image = new Image();
    image.src = "/card.svg" + query();
    await image.decode();
    const canvas = Object.assign(document.createElement("canvas"), { width: image.naturalWidth, height: image.naturalHeight });
    canvas.getContext("2d").drawImage(image, 0, 0);
    const link = document.createElement("a");
    link.href = URL.createObjectURL(await new Promise((done) => canvas.toBlob(done, "image/png")));
    link.download = "clonelab-" + data.id + ".png";
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 10_000);
    flash(button, "Saved");
  } catch { flash(button, "Run " + data.command + " card " + data.id); }
});

await load();
let version = data.version;
setInterval(async () => {
  if (document.hidden) return;
  try {
    const now = await (await fetch("/version")).text();
    if (now !== version) { version = now; await load(); $("frame").src = "/frame?" + version; }
    $("note").textContent = RUNNING;
  } catch {
    $("note").textContent = "The preview was stopped in the terminal.";
  }
}, 1000);
`;
