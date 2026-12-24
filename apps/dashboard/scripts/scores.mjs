// Runs `clonelab verify` on every official example and on every lab, and keeps the scores shown on the site.
// Run it by hand after changing a generator or an example: pnpm --filter @clonelab/dashboard scores
import { createHash } from "node:crypto";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { EXAMPLES, generateCode } from "@clonelab/core";
import { makeBlueprint, studyDemo, verifyExample, verifyStudy } from "@clonelab/core/node";
import { readLabs } from "./labs.mjs";

const scores = {};
const waiting = [...EXAMPLES];
const work = async () => {
  for (let one = waiting.shift(); one; one = waiting.shift()) {
    const { score, categories } = await verifyExample(one.slug);
    // The code it was given for. A test compares it, so a score cannot outlive its code.
    const code = createHash("sha256").update(generateCode(one.spec, "css").files[0].content).digest("hex").slice(0, 16);
    scores[one.slug] = { score, code };
    console.log(`${one.slug} ${score}`);
    for (const check of categories.flatMap(({ checks }) => checks)) if (!["pass", "skipped"].includes(check.status)) console.log(`   ${check.name}, ${check.points}/${check.outOf}: ${check.detail}`);
  }
};
await Promise.all([work(), work(), work()]);
await writeFile(new URL("../src/scores.json", import.meta.url), `${JSON.stringify(Object.fromEntries(EXAMPLES.map(({ slug }) => [slug, scores[slug]])), null, 2)}\n`);

const folder = await mkdtemp(join(tmpdir(), "clonelab-scores-"));
try {
  const { labs, product } = await readLabs();
  const kept = {};
  const at = new Date().toISOString();
  const keep = (id, { score, categories }, code) => {
    kept[id] = { score, code, at, categories: categories.map(({ id: key, label, score: points, checks }) => ({ id: key, label, score: points, checks: checks.map(({ name, status, points: got, outOf, detail }) => ({ name, status, points: got, outOf, detail })) })) };
    console.log(`${id} ${score}`);
    for (const check of categories.flatMap(({ checks }) => checks)) if (!["pass", "skipped"].includes(check.status)) console.log(`   ${check.name}, ${check.points}/${check.outOf}: ${check.detail}`);
  };
  const ids = await Promise.all(labs.map(async ({ id, code }) => {
    const study = await studyDemo(id, folder);
    keep(id, (await verifyStudy(study)).result, code);
    return study.id;
  }));
  const { joined } = await makeBlueprint(folder, ids, { name: "Demo product" });
  if (!joined) throw new Error("The agent and the API were not tried together");
  keep("product", joined, product.code);
  await writeFile(new URL("../src/lab-scores.json", import.meta.url), `${JSON.stringify(Object.fromEntries([...labs.map(({ id }) => id), "product"].map((id) => [id, kept[id]])), null, 2)}\n`);
} finally {
  await rm(folder, { recursive: true, force: true });
}
