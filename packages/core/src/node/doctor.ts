import { access, constants, mkdir } from "node:fs/promises";
import { dirname } from "node:path";
import { openBrowser } from "./browser.ts";
import { FFMPEG_INSTALL, ffmpegVersion } from "./ffmpeg.ts";

export interface Check {
  name: string;
  /** "limited" means CloneLab still works, with less detail. */
  status: "ok" | "limited" | "failed";
  detail: string;
  hint?: string;
}

const MIN_NODE = [22, 13] as const;

export function checkNode(version = process.versions.node): Check {
  const [major = 0, minor = 0] = version.split(".").map(Number);
  const fits = major > MIN_NODE[0] || (major === MIN_NODE[0] && minor >= MIN_NODE[1]);
  return fits ? { name: "Node.js", status: "ok", detail: version } : { name: "Node.js", status: "failed", detail: `${version} is too old.`, hint: `Install Node.js ${MIN_NODE.join(".")} or later: https://nodejs.org` };
}

async function checkBrowser(): Promise<Check> {
  const opened = await openBrowser();
  if (!opened.browser) return { name: "Browser", status: "limited", detail: `${opened.reason} Pages are read without states, positions or screenshots.`, hint: opened.hint };
  await opened.browser.close();
  if (!opened.sandboxed) return { name: "Browser", status: "limited", detail: `${opened.label}, without its sandbox: this computer does not allow it.`, hint: "Only analyse pages you trust. Chrome installed as a normal application usually fixes this." };
  return { name: "Browser", status: "ok", detail: opened.label };
}

async function checkFfmpeg(): Promise<Check> {
  const version = await ffmpegVersion();
  return version
    ? { name: "ffmpeg", status: "ok", detail: version }
    : { name: "ffmpeg", status: "limited", detail: "Not installed. Videos cannot be measured. Pages and screenshots are not affected.", hint: FFMPEG_INSTALL };
}

async function checkStore(root: string): Promise<Check> {
  try {
    await access(dirname(root), constants.W_OK);
    await mkdir(root, { recursive: true });
    await access(root, constants.W_OK);
    return { name: "Storage", status: "ok", detail: root };
  } catch {
    return { name: "Storage", status: "failed", detail: `${root} cannot be written.`, hint: "Run from a folder you own, or set CLONELAB_DIR to one." };
  }
}

/** Starts the tools for real: a file that exists is not yet a browser that opens. */
export const checkTools = (root: string): Promise<Check[]> => Promise.all([checkNode(), checkBrowser(), checkFfmpeg(), checkStore(root)]);
