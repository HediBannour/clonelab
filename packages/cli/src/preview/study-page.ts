export const STUDY_PAGE = `<!doctype html>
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
  <main id="stage"><p id="none" hidden></p></main>
  <aside aria-label="About this study">
    <header>
      <div><h1 id="title">Loading</h1><p id="score"></p></div>
      <p id="about"></p>
    </header>
    <div role="tablist" aria-label="Details" id="tabs"></div>
    <div id="panel" role="tabpanel" tabindex="0"></div>
    <footer><p id="note" role="status"></p><button type="button" id="card">Save card as PNG</button></footer>
  </aside>
</body>
</html>
`;

export const STYLE = `:root { color-scheme: dark; --bg: #050505; --surface: #0b0b0d; --line: rgb(255 255 255 / .08); --text: #f5f5f7; --muted: #a1a1a8; --good: #57c78e; --bad: #f2b84b; }
* { box-sizing: border-box; margin: 0; }
body { height: 100dvh; display: grid; grid-template-columns: minmax(0, 1fr) 440px; background: var(--bg); color: var(--text); font: 400 15px/1.5 ui-sans-serif, system-ui, sans-serif; }
[hidden] { display: none !important; }
main { position: relative; min-width: 0; }
main p { padding: 32px; color: var(--muted); }
iframe { position: absolute; inset: 0; width: 100%; height: 100%; border: 0; background: var(--surface); }
aside { display: grid; grid-template-rows: auto auto 1fr auto; min-height: 0; border-left: 1px solid var(--line); }
header { padding: 20px 24px 14px; }
header > div { display: flex; align-items: baseline; justify-content: space-between; gap: 16px; }
h1 { font-size: 24px; line-height: 1.2; font-weight: 600; letter-spacing: -.02em; }
#score b { font-size: 24px; font-weight: 600; letter-spacing: -.02em; font-variant-numeric: tabular-nums; }
#score, #about, .because, footer p { color: var(--muted); }
#score b { color: var(--text); }
#about { overflow-wrap: anywhere; margin-top: 4px; font-size: 14px; }
code, pre { font: 400 13px/1.6 ui-monospace, "Cascadia Code", Menlo, Consolas, monospace; }
button { min-height: 36px; padding: 0 14px; border: 1px solid var(--line); border-radius: 999px; background: transparent; color: var(--text); font: 500 14px/1 ui-sans-serif, system-ui, sans-serif; cursor: pointer; }
button:hover { background: rgb(255 255 255 / .08); }
:focus-visible { outline: 2px solid var(--text); outline-offset: 2px; }
[role="tablist"] { display: flex; padding: 0 12px; border-bottom: 1px solid var(--line); }
[role="tab"] { min-height: 44px; padding: 0 12px; border: 0; border-radius: 0; color: var(--muted); }
[role="tab"]:hover { background: transparent; color: var(--text); }
[role="tab"][aria-selected="true"] { color: var(--text); box-shadow: inset 0 -2px 0 var(--text); }
[role="tab"]:focus-visible { outline-offset: -4px; }
#panel { overflow: auto; padding: 22px 24px 32px; display: grid; gap: 28px; align-content: start; scrollbar-color: #333 transparent; }
#panel section { min-width: 0; }
h2 { font-size: 16px; line-height: 1.4; font-weight: 600; display: flex; justify-content: space-between; gap: 12px; }
h2 span { color: var(--muted); font-weight: 400; font-variant-numeric: tabular-nums; }
.lead { color: var(--muted); font-size: 14px; margin-top: 2px; }
.meter { display: flex; gap: 3px; margin: 8px 0 4px; }
.meter i { height: 8px; border-radius: 3px; background: linear-gradient(90deg, var(--text) var(--part), rgb(255 255 255 / .1) var(--part)); }
ul { list-style: none; padding: 0; }
li { display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: 2px 14px; padding: 10px 0; border-top: 1px solid var(--line); overflow-wrap: anywhere; }
h2 + ul li:first-child, .lead + ul li:first-child { margin-top: 8px; }
.because { grid-column: 1 / -1; font-size: 13px; }
.mark { font-size: 13px; color: var(--muted); }
.mark.holds { color: var(--good); } .mark.not { color: var(--bad); }
details { border-top: 1px solid var(--line); min-width: 0; }
summary { padding: 11px 0; cursor: pointer; overflow-wrap: anywhere; font: 400 13px/1.6 ui-monospace, "Cascadia Code", Menlo, Consolas, monospace; }
pre { margin: 0 0 16px; padding: 14px; background: var(--surface); border-radius: 10px; white-space: pre-wrap; overflow-wrap: anywhere; tab-size: 2; }
footer { display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: 12px 24px; border-top: 1px solid var(--line); font-size: 13px; }
footer button { flex: none; }
@media (max-width: 1000px) { body { height: auto; min-height: 100dvh; grid-template-columns: minmax(0, 1fr); grid-template-rows: 72dvh auto; } aside { border-left: 0; border-top: 1px solid var(--line); } }`;

export const SCRIPT = `const $ = (id) => document.getElementById(id);
/** Everything goes in as text: these words come from a file that anybody may have written. */
const h = (tag, props = {}, ...children) => { const element = Object.assign(document.createElement(tag), props); element.append(...children); return element; };
let data = null;
let current = 0;

const MARK = { pass: ["holds", "ok"], partly: ["not", "partly"], fail: ["not", "to do"], skipped: ["", "not judged"] };
const PROOF = { holds: ["holds", "holds"], partly: ["not", "partly"], fails: ["not", "fails"], "not judged": ["", "not judged"] };

function score() {
  const { result, facts } = data;
  const known = h("section", {}, h("h2", {}, "What it is"), h("ul", {}, ...facts.map((fact) => h("li", {}, fact))));
  if (!result) return [h("section", {}, h("h2", {}, "Not judged yet"), h("p", { className: "lead" }, "Run this, and the page fills in: "), h("pre", {}, data.command + " verify " + data.id)), known];
  return [
    ...(result.improvements.length ? [h("section", {}, h("h2", {}, "What to change, most valuable first"), h("ul", {}, ...result.improvements.map(({ points, problem, fix }) => h("li", {}, problem, h("span", { className: "mark" }, "+" + points), h("p", { className: "because" }, fix)))))] : []),
    ...result.categories.map(({ label, score: points, checks }) => {
      const meter = h("div", { className: "meter", ariaHidden: "true" }, ...checks.filter(({ status }) => status !== "skipped").map(({ points: got, outOf }) => { const bar = h("i"); bar.style.flex = String(outOf || 1); bar.style.setProperty("--part", Math.round((got / (outOf || 1)) * 100) + "%"); return bar; }));
      return h("section", {}, h("h2", {}, label, h("span", {}, points === null ? "nothing to try" : points + "/25")), meter, h("ul", {}, ...checks.map(({ name, status, detail }) => h("li", {}, name, h("span", { className: "mark " + MARK[status][0] }, MARK[status][1]), h("p", { className: "because" }, detail)))));
    }),
    known,
  ];
}

function evidence() {
  const { ledger, intact } = data;
  if (!ledger) return [h("p", { className: "lead" }, "This study has no evidence. It was made by an older version.")];
  const seen = new Map(ledger.observations.map((one) => [one.id, one]));
  const group = (title, lead, basis) => {
    const claims = ledger.claims.filter((claim) => claim.basis === basis);
    return claims.length ? [h("section", {}, h("h2", {}, title, h("span", {}, String(claims.length))), h("p", { className: "lead" }, lead), h("ul", {}, ...claims.map(({ says, from, proof, check }) => {
      const [kind, word] = proof ? PROOF[proof.result] : ["", check ? "not run yet" : "no test"];
      const why = from.slice(0, 3).map((id) => seen.get(id)).filter(Boolean).map(({ what, where }) => what + " (" + where + ")").join(". ");
      return h("li", {}, says, h("span", { className: "mark " + kind }, word), ...(why ? [h("p", { className: "because" }, why + (from.length > 3 ? ". And " + (from.length - 3) + " more" : ""))] : []));
    })))] : [];
  };
  return [
    ...(intact ? [] : [h("p", { className: "lead" }, "This evidence was changed since CloneLab wrote it.")]),
    ...group("Seen", "Read as it is in what was shown.", "seen"),
    ...group("Worked out", "Calculated or deduced. It can be wrong.", "worked out"),
    ...group("Assumed", "Nobody observed these. Change them freely.", "assumed"),
    ...(ledger.unknowns.length ? [h("section", {}, h("h2", {}, "Not known", h("span", {}, String(ledger.unknowns.length))), h("ul", {}, ...ledger.unknowns.map(({ question, find }) => h("li", {}, question, h("p", { className: "because" }, find)))))] : []),
  ];
}

const files = () => [h("section", {}, h("h2", {}, "Start it"), h("pre", {}, data.start), ...data.files.map(({ path, text }) => {
  const box = h("details", {}, h("summary", {}, path));
  // Long files are only laid out when somebody opens them.
  box.addEventListener("toggle", () => { if (box.open && box.children.length === 1) box.append(h("pre", {}, text)); });
  return box;
}))];

const VIEWS = [["Score", score], ["Evidence", evidence], ["Files", files]];
function show(at, focus) {
  current = (at + VIEWS.length) % VIEWS.length;
  [...$("tabs").children].forEach((tab, i) => { tab.setAttribute("aria-selected", String(i === current)); tab.tabIndex = i === current ? 0 : -1; if (focus && i === current) tab.focus(); });
  $("panel").setAttribute("aria-labelledby", "tab-" + current);
  $("panel").replaceChildren(...VIEWS[current][1]());
}
$("tabs").append(...VIEWS.map(([label], i) => { const tab = h("button", { type: "button", id: "tab-" + i, onclick: () => show(i) }, label); tab.setAttribute("role", "tab"); tab.setAttribute("aria-controls", "panel"); return tab; }));
$("tabs").addEventListener("keydown", (event) => {
  const to = { ArrowRight: current + 1, ArrowLeft: current - 1, Home: 0, End: VIEWS.length - 1 }[event.key];
  if (to === undefined) return;
  event.preventDefault();
  show(to, true);
});

function frame() {
  if (!data.page) { $("none").hidden = false; $("none").textContent = "There is no page for this one. Start it with: " + data.start; return; }
  document.querySelector("iframe")?.remove();
  const view = h("iframe", { title: data.title + ", running", src: "/frame?" + data.version });
  view.setAttribute("sandbox", "allow-scripts");
  $("stage").append(view);
}
async function load() {
  const before = data;
  data = await (await fetch("/data.json")).json();
  document.title = data.title + ", CloneLab preview";
  $("title").textContent = data.title;
  $("about").textContent = data.about + ", " + data.notice;
  $("score").replaceChildren(...(data.result ? [h("b", {}, String(data.result.score)), "/100"] : []));
  $("note").textContent = "Save a file and it reloads.";
  const page = (one) => one?.files.find(({ path }) => path === one.page)?.text;
  if (!before || page(before) !== page(data)) frame();
  const place = $("panel").scrollTop;
  show(current);
  $("panel").scrollTop = place;
}
$("card").addEventListener("click", async (event) => {
  const button = event.currentTarget;
  try {
    const image = new Image();
    image.src = "/card.svg";
    await image.decode();
    const canvas = h("canvas", { width: image.naturalWidth, height: image.naturalHeight });
    canvas.getContext("2d").drawImage(image, 0, 0);
    const link = h("a", { href: URL.createObjectURL(await new Promise((done) => canvas.toBlob(done, "image/png"))), download: "clonelab-" + data.id + ".png" });
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 10_000);
    $("note").textContent = "Saved. It holds numbers only: no name, no address.";
  } catch { $("note").textContent = "Run " + data.command + " card " + data.id; }
  button.focus();
});

await load();
setInterval(async () => {
  if (document.hidden) return;
  try { if (await (await fetch("/version")).text() !== data.version) await load(); }
  catch { $("note").textContent = "The preview was stopped in the terminal."; }
}, 1000);
`;
