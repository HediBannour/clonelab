import { spawn } from "node:child_process";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { draw, pageShapes, toPng } from "../../../core/tests/helpers/draw.ts";

export const CLI = fileURLToPath(new URL("../../src/cli.ts", import.meta.url));
export interface Answer { code: number | null; out: string; err: string }
type Value = Record<string, unknown> & { id: string; error?: { message: string; hint?: string } };

export interface Workspace {
  dir: string;
  env: Record<string, string>;
  /** Runs the real program in a throwaway home, so the agents of this computer are never touched. */
  clonelab: (args: string[], extra?: Record<string, string>) => Promise<Answer>;
  json: (args: string[], extra?: Record<string, string>) => Promise<{ code: number | null; value: Value }>;
  close: () => Promise<void>;
}

export async function startWorkspace(): Promise<Workspace> {
  const dir = await mkdtemp(join(tmpdir(), "clonelab-cli-"));
  await Promise.all(["work", "home/.cursor", "home/.codex"].map((name) => mkdir(join(dir, name), { recursive: true })));
  await writeFile(join(dir, "work", "shot.png"), toPng(draw(1000, 600, "#101418", pageShapes())));
  // No PATH to claude or codex, on purpose. Nothing listens at the address of the gallery, so a test can never fill the real one.
  const env = { PATH: "/usr/bin-none", HOME: join(dir, "home"), USERPROFILE: join(dir, "home"), CODEX_HOME: join(dir, "home", ".codex"), NO_COLOR: "1", CLONELAB_NO_BROWSER: "1", CLONELAB_API_BASE_URL: "http://127.0.0.1:9" };
  const clonelab: Workspace["clonelab"] = (args, extra = {}) => new Promise((resolve, reject) => {
    const child = spawn(process.execPath, ["--no-warnings", CLI, ...args], { cwd: join(dir, "work"), env: { ...env, ...extra }, stdio: ["ignore", "pipe", "pipe"] });
    let out = "";
    let err = "";
    child.stdout.on("data", (chunk: Buffer) => { out += chunk.toString(); });
    child.stderr.on("data", (chunk: Buffer) => { err += chunk.toString(); });
    child.on("error", reject);
    child.on("close", (code) => resolve({ code, out, err }));
  });
  return {
    dir,
    env,
    clonelab,
    json: async (args, extra) => {
      const { out, code } = await clonelab([...args, "--json"], extra);
      return { code, value: JSON.parse(out) as Value };
    },
    close: () => rm(dir, { recursive: true, force: true }),
  };
}
