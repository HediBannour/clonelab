import type { ReactNode } from "react";
import { site, version } from "../site.ts";
import { Mark } from "./icons.tsx";
import { StarBand, StarNote, Stars } from "./Stars.tsx";
import { TryMcp } from "./TryMcp.tsx";

export function Shell({ children }: { children: ReactNode }) {
  return (
    <>
      <a className="skip" href="#main">Skip to content</a>
      <header className="top">
        <a className="logo" href="/"><Mark />CloneLab</a>
        <nav aria-label="CloneLab"><Stars /><TryMcp /></nav>
      </header>
      <main id="main">{children}</main>
      <StarBand />
      <footer className="bottom">
        <p>CloneLab {version}. MIT licence. Runs on your computer.</p>
        <ul>
          <li><a href="/llms.txt">llms.txt</a></li>
          {site.githubRepo && <li><a href={`https://github.com/${site.githubRepo}`}>Source code</a></li>}
          {site.githubRepo && <li><a href={`https://github.com/${site.githubRepo}/blob/main/SECURITY.md`}>Security and clean-room policy</a></li>}
          {site.xAccount && <li><a href={`https://x.com/${site.xAccount}`}>{`@${site.xAccount} on X`}</a></li>}
          {site.contactEmail && <li><a href={`mailto:${site.contactEmail}`}>{site.contactEmail}</a></li>}
        </ul>
        {site.libraryUrl && <p>Part of the library at <a href={site.libraryUrl}>{new URL(site.libraryUrl).host}</a>.</p>}
        <p>Not affiliated with Anthropic, OpenAI, Cursor, X or any product you study. Their names belong to them.</p>
      </footer>
      <StarNote />
    </>
  );
}
