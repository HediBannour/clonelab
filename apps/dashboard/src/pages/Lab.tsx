import { CLEAN_ROOM_NOTICE } from "@clonelab/core/light";
import { useState } from "react";
import { Command } from "../components/Copy.tsx";
import { Evidence, Score } from "../components/Evidence.tsx";
import { Frame } from "../components/Frame.tsx";
import { ReplayIcon } from "../components/icons.tsx";
import { type LabData, labFrame, LABS, type LabText } from "../labs.ts";
import { site } from "../site.ts";

export function LabPage({ lab, data }: { lab: LabText; data: LabData }) {
  const [turn, setTurn] = useState(0);
  const { id, heading, summary, how, command, hint, limits } = lab;
  const { given, facts, claims, unknowns, start, written, first } = data;
  return (
    <>
      <section className="lead">
        <p><a href="/">All kinds of software</a></p>
        <h1>{heading}</h1>
        <p>{summary}</p>
      </section>
      <section className="stand" aria-label={`${lab.title}, running`}>
        <Frame src={labFrame(id)} title={`${lab.title}, running`} turn={turn} />
        <p className="hint">{hint}<button type="button" className="text-button" onClick={() => setTurn(turn + 1)}><ReplayIcon />Start again</button><a href={labFrame(id)} target="_blank" rel="noopener">Open it on its own</a></p>
      </section>
      <section className="split" aria-labelledby="yours">
        <h2 id="yours">Do it with yours</h2>
        <ol className="steps numbered">
          {how.map((step) => <li key={step}><p>{step}</p></li>)}
        </ol>
        <div className="aside">
          <Command text={`npx ${site.npmPackageName} ${command.replace(/^clonelab /, "")}`} />
          <p>Nothing to show yet? <code>npx {site.npmPackageName} demo {id === "product" ? "all" : id}</code> makes the one above on your computer.</p>
        </div>
      </section>
      {facts.length > 0 && (
        <section className="split" aria-labelledby="found">
          <h2 id="found">What it found</h2>
          <div>
            <ul className="found">{facts.map((fact) => <li key={fact}>{fact}</li>)}</ul>
            <p className="origin">Read from <code>{given}</code>, an example invented for CloneLab. {CLEAN_ROOM_NOTICE.replace(/^./, (one) => one.toUpperCase())}, MIT.</p>
          </div>
        </section>
      )}
      <section className="split" aria-labelledby="score">
        <h2 id="score">How it was judged</h2>
        <Score {...data} />
      </section>
      {claims.length > 0 && (
        <section className="split" aria-labelledby="evidence">
          <h2 id="evidence">How it knows</h2>
          <Evidence claims={claims} unknowns={unknowns} />
        </section>
      )}
      {first && (
        <section className="split" aria-labelledby="files">
          <h2 id="files">What you get</h2>
          <div>
            <p className="origin first">{written.length} files of original code. Start it with <code>{start}</code>. There is nothing to install.</p>
            <div className="opened">
              <ul>{written.map(({ path, lines }) => <li key={path} aria-current={path === first.path || undefined}><code>{path}</code><span>{lines} lines</span></li>)}</ul>
              <div className="code" tabIndex={0} role="region" aria-label={first.path}><p>{first.path}</p><div dangerouslySetInnerHTML={{ __html: first.html }} /></div>
            </div>
          </div>
        </section>
      )}
      <section className="split" aria-labelledby="limits">
        <h2 id="limits">What it does not do</h2>
        <ul className="found">{limits.map((limit) => <li key={limit}>{limit}</li>)}</ul>
      </section>
      <nav className="others" aria-label="Other kinds of software">
        <h2>Other kinds of software</h2>
        <ul>{LABS.filter((one) => one.id !== id).map((one) => <li key={one.id}><a href={`/labs/${one.id}`}>{one.title}</a><span>{one.from}</span></li>)}</ul>
      </nav>
    </>
  );
}
