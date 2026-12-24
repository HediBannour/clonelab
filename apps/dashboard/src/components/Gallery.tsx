import { codeOf, type Example, EXAMPLES } from "../examples.ts";
import { useEffect, useState } from "react";
import { type Stack, STACKS } from "../site.ts";
import { Card } from "./Card.tsx";
import { Licence } from "./Licence.tsx";

const INPUTS = [{ id: "all", label: "All" }, { id: "url", label: "URL" }, { id: "screenshot", label: "Screenshot" }, { id: "motion", label: "Motion" }] as const;
type Input = (typeof INPUTS)[number]["id"];
const shown = (example: Example, input: Input) => input === "all" || example.input === input;

export function Gallery() {
  const [input, setInput] = useState<Input>("all");
  const [stack, setStack] = useState<Stack>("css");
  useEffect(() => {
    // Ready before the first click on Copy: some browsers only allow copying right after the click.
    const timer = setTimeout(() => { for (const { slug } of EXAMPLES) void codeOf(slug, "css").catch(() => undefined); }, 800);
    return () => clearTimeout(timer);
  }, []);
  const examples = EXAMPLES.filter((example) => shown(example, input));
  return (
    <section aria-labelledby="examples">
      <div className="bench">
        <h2 id="examples">Twelve interfaces to start from</h2>
        <p>Official examples, written for CloneLab. Each preview runs the exact code you copy in CSS.</p>
      </div>
      <div className="filters">
        <div role="group" aria-label="Made from">
          {INPUTS.map(({ id, label }) => <button key={id} type="button" aria-pressed={input === id} onClick={() => setInput(id)}>{label}</button>)}
        </div>
        <div role="group" aria-label="Copy code in">
          {STACKS.map(({ id, label }) => <button key={id} type="button" aria-pressed={stack === id} onClick={() => setStack(id)}>{label}</button>)}
        </div>
        <p role="status">{examples.length} {examples.length === 1 ? "example" : "examples"}, copied in {STACKS.find((one) => one.id === stack)?.label}. <Licence stack={stack} /></p>
      </div>
      <div className="cards">
        {examples.map((example) => <Card key={example.slug} example={example} stack={stack} />)}
      </div>
    </section>
  );
}
