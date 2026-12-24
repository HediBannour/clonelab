import { useId, useRef, useState } from "react";
import { CLAUDE_CODE, CURSOR_LINK, JSON_SNIPPET, SETUP, TOML_SNIPPET } from "../site.ts";
import { Command, Snippet } from "./Copy.tsx";
import { ChatGptGlyph, ClaudeGlyph, CloseIcon } from "./icons.tsx";
import { Tabs } from "./Tabs.tsx";

const AGENTS = [{ id: "all", label: "All at once" }, { id: "claude", label: "Claude" }, { id: "codex", label: "ChatGPT and Codex" }, { id: "cursor", label: "Cursor" }] as const;
type Agent = (typeof AGENTS)[number]["id"];

function Steps({ agent }: { agent: Agent }) {
  if (agent === "claude") return (
    <>
      <h3>Claude Code</h3>
      <Command text={CLAUDE_CODE} />
      <h3>Claude Desktop</h3>
      <p>Open Settings, then Developer, then Edit Config. Add this, then restart Claude.</p>
      <Snippet text={JSON_SNIPPET} label="Claude Desktop settings" />
    </>
  );
  if (agent === "codex") return (
    <>
      <p>Add this to <code>~/.codex/config.toml</code>. Codex reads it in the terminal, in the editor and in the ChatGPT desktop app.</p>
      <Snippet text={TOML_SNIPPET} label="Codex settings" />
      <p>ChatGPT in a web browser cannot start a program on your computer, so it cannot use CloneLab.</p>
    </>
  );
  if (agent === "cursor") return (
    <>
      <p><a className="button solid" href={CURSOR_LINK}>Add to Cursor</a></p>
      <p>Cursor opens and asks you to confirm. Or add this to <code>~/.cursor/mcp.json</code>.</p>
      <Snippet text={JSON_SNIPPET} label="Cursor settings" />
    </>
  );
  return (
    <>
      <Command text={SETUP} />
      <p>Finds Claude Code, Claude Desktop, Cursor and Codex on your computer, shows what it will change, and asks before doing it. To undo it, add <code>--remove</code>.</p>
      <p>Then ask your agent:</p>
      <blockquote>Use CloneLab to analyse https://example.com and rebuild its layout in React.</blockquote>
    </>
  );
}

export function TryMcp() {
  const dialog = useRef<HTMLDialogElement>(null);
  const [agent, setAgent] = useState<Agent>("all");
  const id = useId();
  return (
    <>
      <button type="button" className="button" aria-haspopup="dialog" onClick={() => dialog.current?.showModal()}>
        <span className="glyphs"><ClaudeGlyph /><ChatGptGlyph /></span>Try MCP
      </button>
      {/* A click on the dialog itself, and not on its content, landed on the backdrop. */}
      <dialog ref={dialog} className="modal" aria-labelledby={`${id}title`} onClick={(event) => { if (event.target === event.currentTarget) event.currentTarget.close(); }}>
        <div className="modal-body">
          <header>
            <h2 id={`${id}title`}>Connect your agent</h2>
            <form method="dialog"><button className="button square" aria-label="Close"><CloseIcon /></button></form>
          </header>
          <Tabs label="Agent" items={AGENTS} value={agent} onChange={setAgent} panelId={`${id}panel`} />
          <div className="modal-panel" id={`${id}panel`} role="tabpanel" aria-label={AGENTS.find((one) => one.id === agent)?.label}><Steps agent={agent} /></div>
        </div>
      </dialog>
    </>
  );
}
