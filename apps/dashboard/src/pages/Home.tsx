import { Community } from "../components/Community.tsx";
import { Command } from "../components/Copy.tsx";
import { Gallery } from "../components/Gallery.tsx";
import { Workbench } from "../components/Workbench.tsx";
import { FAQ } from "../faq.ts";
import { DEMO, SETUP, site } from "../site.ts";

const ASKS = [
  "Analyse https://example.com and rebuild its pricing section in React.",
  "Study ~/Downloads/product.har and give me a typed client and a backend for my tests.",
  "Study this conversation, ~/run.jsonl, and build me the same kind of agent on my own tools.",
  "Study ~/Desktop/jump.mp4 as a game, and give my character the same jump.",
];
const TAKEN = ["Structure, spacing, colours, type and contrast", "States, timing, easing curves and springs", "Routes, types, sign-in, pages, jobs and live streams", "Tools, approvals, limits and what happens after an error", "The height and time of a jump, the notes of a sound"];
const LEFT = ["Source code, and the instructions of an agent", "Text, images, icons, logos, typefaces and audio", "Tokens, names and messages found in your files", "Anything behind a login, a CAPTCHA or a paywall", "Addresses and file names, when you publish"];

export function Home() {
  return (
    <>
      <section className="hero">
        <h1><span>Rebuild any software from the outside.</span> <span>Get clean MIT code.</span></h1>
        <div className="pitch">
          <p>Show your agent a page, a recording of the network, another agent, a game or a sound. CloneLab works out how it behaves, writes original code, runs it, and scores it. All on your computer.</p>
          <Command text={SETUP} />
          <p className="works">Works with Claude Code, Claude Desktop, Cursor and Codex. To see it first, with nothing to install: <code>{DEMO}</code></p>
        </div>
      </section>
      <Workbench />

      <section className="split" aria-labelledby="how">
        <h2 id="how">From something you saw to code you own</h2>
        <ol className="steps">
          <li>
            <h3>Show</h3>
            <p>Ask in your own words. A page needs its address, everything else needs its path.</p>
            <ul className="asks">{ASKS.map((ask) => <li key={ask}>{ask}</li>)}</ul>
          </li>
          <li>
            <h3>Prove</h3>
            <p>Each study keeps its evidence. Then the code is run for real, and each sentence is tested against it.</p>
            <dl className="tools">
              <div><dt><code>clonelab evidence latest</code></dt><dd>What was seen, what was worked out, what was assumed, and what nobody knows yet.</dd></div>
              <div><dt><code>clonelab verify latest</code></dt><dd>Run what was written, cut from the network. A score out of 100, and what to fix first.</dd></div>
              <div><dt><code>clonelab match latest</code></dt><dd>See whether an open-source component already does this, before you start from zero.</dd></div>
            </dl>
          </li>
          <li>
            <h3>Keep</h3>
            <p>Everything is written in a folder of your project, as files you can read and change.</p>
            <dl className="tools">
              <div><dt><code>clonelab preview latest</code></dt><dd>Use the rebuild next to its score. For an interface, shape its curve by hand.</dd></div>
              <div><dt><code>clonelab blueprint</code></dt><dd>Put several studies in one folder that starts, where the agent uses the API.</dd></div>
              <div><dt><code>clonelab card latest</code></dt><dd>Save a picture to post. It is drawn from the numbers, never from a screenshot.</dd></div>
            </dl>
          </li>
        </ol>
      </section>

      <Gallery />
      {site.apiBaseUrl && <Community />}

      <section className="split" aria-labelledby="clean">
        <h2 id="clean">Clean-room by design</h2>
        <div className="ledger">
          <div><h3>Measured</h3><ul>{TAKEN.map((one) => <li key={one}>{one}</li>)}</ul></div>
          <div><h3>Never taken</h3><ul>{LEFT.map((one) => <li key={one}>{one}</li>)}</ul></div>
        </div>
      </section>

      <section className="split" aria-labelledby="faq">
        <h2 id="faq">Questions</h2>
        <div className="faq">
          {FAQ.map(({ question, answer }) => <details key={question}><summary>{question}</summary><p>{answer}</p></details>)}
        </div>
      </section>
    </>
  );
}
