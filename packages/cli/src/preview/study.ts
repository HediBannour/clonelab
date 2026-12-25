import { createHash } from "node:crypto";
import { readLedger, lastScore, openAny, readCode, studyCard } from "@clonelab/core/node";
import type { Ledger, VerifyResult } from "@clonelab/core";
import { COMMAND } from "../meta.ts";
import { type Answer, FRAME_POLICY, listen, type Preview } from "./listen.ts";
import { SCRIPT, STUDY_PAGE, STYLE } from "./study-page.ts";

/** What the page gets. It holds words of a file from outside, so the page only ever writes them as text. */
export interface StudyData {
  id: string; command: string; title: string; about: string; facts: string[]; notice: string; start: string; version: string; page: string | null;
  result: VerifyResult | null;
  ledger: Ledger | null; intact: boolean;
  files: { path: string; text: string }[];
}

/** The page of a study: what was rebuilt, at work, next to its score and to the reason of each sentence. */
export async function startStudyPreview(root: string, id: string, port = 0): Promise<Preview> {
  const open = async () => {
    const opened = await openAny(root, id);
    if (opened.kind !== "study") throw new Error(`${id} is not a study`);
    return opened.stored;
  };
  await open();

  return listen(port, async (path): Promise<Answer | null> => {
    if (path === "/") return { type: "text/html", body: STUDY_PAGE };
    if (path === "/app.css") return { type: "text/css", body: STYLE };
    if (path === "/app.js") return { type: "text/javascript", body: SCRIPT };
    if (!["/version", "/frame", "/data.json", "/card.svg"].includes(path)) return null;
    const stored = await open();
    const { study, lab, folder } = stored;
    if (path === "/card.svg") return { type: "image/svg+xml", body: (await studyCard(stored, false)).svg };
    const { files } = await readCode(stored, /\.(?:ts|js|html|css|json|md)$/);
    if (path === "/frame") {
      const page = lab.page === null ? undefined : files[lab.page];
      return page === undefined ? null : { type: "text/html", body: page, policy: FRAME_POLICY };
    }
    const [result, evidence] = await Promise.all([lastScore(stored), readLedger(folder)]);
    const version = createHash("sha256").update(JSON.stringify([files, result, evidence?.ledger.verifiedAt])).digest("hex").slice(0, 16);
    if (path === "/version") return { type: "text/plain", body: version };
    const data: StudyData = {
      id: study.id, command: COMMAND, title: lab.title, about: study.source.label, facts: lab.facts(study.spec), notice: study.notice, start: lab.start, version, page: lab.page,
      result, ledger: evidence?.ledger ?? null, intact: evidence?.intact ?? true,
      // A page of 80,000 characters is there to be opened, not to be read.
      files: Object.entries(files).map(([name, text]) => ({ path: name, text: text.length > 60_000 ? `${text.slice(0, 60_000)}\n\nThe rest is in the file.` : text })),
    };
    return { type: "application/json", body: JSON.stringify(data) };
  });
}
