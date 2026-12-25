import { type ReactNode, useEffect, useRef, useState } from "react";
import { CopyIcon, DoneIcon } from "./icons.tsx";
import { tellCopied } from "./Stars.tsx";

async function write(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

/** "result" is for what CloneLab made, code or a prompt, and not for a command to install it. */
interface Props { text: string | (() => Promise<string>); children: ReactNode; label?: string; className?: string; icon?: boolean; result?: boolean }

export function CopyButton({ text, children, label, className = "button", icon = true, result = false }: Props) {
  const [state, setState] = useState<"idle" | "done" | "failed">("idle");
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  const copy = async () => {
    const value = typeof text === "string" ? text : await text().catch(() => "");
    const done = value !== "" && (await write(value));
    setState(done ? "done" : "failed");
    if (done && result) tellCopied();
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setState("idle"), 1800);
  };
  return (
    <button type="button" className={className} data-state={state} onClick={() => void copy()} aria-label={state === "idle" ? label : undefined}>
      {icon && (state === "done" ? <DoneIcon /> : <CopyIcon />)}
      <span aria-live="polite">{state === "idle" ? children : state === "done" ? "Copied" : "Could not copy"}</span>
    </button>
  );
}

export function Command({ text }: { text: string }) {
  return (
    <div className="command">
      <code>{text}</code>
      <CopyButton text={text} label={`Copy ${text}`}>Copy</CopyButton>
    </div>
  );
}

export function Snippet({ text, label }: { text: string; label: string }) {
  return (
    <div className="snippet">
      <pre tabIndex={0} aria-label={label}><code>{text}</code></pre>
      <CopyButton text={text} label={`Copy ${label}`}>Copy</CopyButton>
    </div>
  );
}
