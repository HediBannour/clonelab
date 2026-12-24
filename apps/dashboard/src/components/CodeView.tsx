import type { TunedFile } from "@clonelab/core";
import { type RefObject, useRef } from "react";

interface Props {
  label: string;
  hidden: boolean;
  /** One piece of HTML per file, made when the site is built. Empty in the browser: the page already holds it. */
  highlighted: readonly string[];
  paths: readonly string[];
  tuned: TunedFile[] | null;
}

/** The colours of a line, found again by its words in the page that was sent. */
function known(original: RefObject<HTMLDivElement | null>, file: number): Map<string, string> {
  const code = original.current?.querySelectorAll("code")[file];
  const [words, html] = [code?.textContent.split("\n") ?? [], code?.innerHTML.split("\n") ?? []];
  return new Map(words.map((line, i) => [line, html[i] ?? ""]));
}

function Tuned({ file, colours }: { file: TunedFile; colours: Map<string, string> }) {
  const changed = new Set(file.changed);
  return (
    <pre>
      <code>
        {file.content.trimEnd().split("\n").map((line, i) => {
          const html = colours.get(line);
          if (changed.has(i)) return <mark key={i}>{line || " "}</mark>;
          return html === undefined ? <span key={i}>{`${line}\n`}</span> : <span key={i} dangerouslySetInnerHTML={{ __html: `${html}\n` }} />;
        })}
      </code>
    </pre>
  );
}

/** The code as it was generated, or with the lines the curve editor rewrote. */
export function CodeView({ label, hidden, highlighted, paths, tuned }: Props) {
  const original = useRef<HTMLDivElement>(null);
  // eslint-disable-next-line react-hooks/refs -- The highlighted lines live in the page itself, and never change after it was built.
  const colours = tuned?.map((_, i) => known(original, i));
  return (
    <div className="code" hidden={hidden} tabIndex={0} role="region" aria-label={`${label} code`}>
      <div ref={original} hidden={tuned !== null} suppressHydrationWarning dangerouslySetInnerHTML={{ __html: highlighted.map((html, i) => `${paths.length > 1 ? `<p>${paths[i] ?? ""}</p>` : ""}${html}`).join("") }} />
      {tuned?.map((file, i) => (
        <div key={file.path}>
          {tuned.length > 1 && <p>{file.path}</p>}
          <Tuned file={file} colours={colours?.[i] ?? new Map<string, string>()} />
        </div>
      ))}
    </div>
  );
}
