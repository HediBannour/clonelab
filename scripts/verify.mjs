// Runs every check of the project and writes the result to STATUS.json. This is what "green" means here.
import { spawn } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const scratch = await mkdtemp(join(tmpdir(), "clonelab-verify-"));
const report = join(scratch, "tests.json");
const steps = {};

function run(name, args) {
  const started = performance.now();
  return new Promise((done) => {
    const child = spawn("pnpm", args, { cwd: root, shell: process.platform === "win32", env: { ...process.env, WRANGLER_SEND_METRICS: "false" } });
    let output = "";
    for (const stream of [child.stdout, child.stderr]) stream.on("data", (data) => { output += data; });
    child.on("error", (error) => { output += error.message; });
    child.on("close", (code) => {
      const seconds = Math.round((performance.now() - started) / 100) / 10;
      steps[name] = { ok: code === 0, seconds };
      console.log(`${code === 0 ? "ok    " : "FAILED"} ${name} (${seconds} s)`);
      if (code !== 0) console.log(output.trimEnd().split("\n").slice(-60).join("\n"));
      done(output);
    });
  });
}

// In stages: the tests drive a browser and ffmpeg, and everything at once is slower.
await Promise.all([run("config", ["check:config"]), run("typecheck", ["typecheck"]), run("lint", ["lint"])]);
await run("test", ["test", "--reporter=json", `--outputFile=${report}`]);
await run("build", ["build"]);
// These two look at what was just built.
const [site, privacy] = await Promise.all([run("site", ["check:site"]), run("privacy", ["audit:privacy"])]);

const tests = await readFile(report, "utf8").then(JSON.parse, () => null);
await rm(scratch, { recursive: true, force: true });
for (const file of tests?.testResults ?? []) {
  for (const one of file.assertionResults) if (one.status === "failed") console.log(`\n${one.fullName}\n  ${(one.failureMessages[0] ?? "").split("\n").slice(0, 6).join("\n  ")}`);
}
const last = (text) => text.trim().split("\n").at(-1) ?? "";
const ok = Object.values(steps).every((step) => step.ok);
const status = {
  ok,
  checkedAt: new Date().toISOString(),
  node: process.version,
  platform: process.platform,
  steps: Object.fromEntries(["config", "typecheck", "lint", "test", "build", "site", "privacy"].map((name) => [name, steps[name]])),
  tests: tests && { files: tests.testResults.length, passed: tests.numPassedTests, failed: tests.numFailedTests, skipped: tests.numPendingTests + tests.numTodoTests },
  site: last(site),
  privacy: last(privacy),
};
await writeFile(join(root, "STATUS.json"), `${JSON.stringify(status, null, 2)}\n`);
console.log(ok ? `\nEverything passed. ${status.tests?.passed} tests, ${status.tests?.skipped} skipped.` : "\nSomething failed. See above.");
process.exitCode = ok ? 0 : 1;
