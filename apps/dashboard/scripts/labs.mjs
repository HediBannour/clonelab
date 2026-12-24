// The invented example of each lab, read and written again by the same code as the command line.
import { createHash } from "node:crypto";
import { productPage } from "@clonelab/core";
import { NODE_LABS } from "@clonelab/core/node";

/** What a score was given to. When it changes, the score has to be measured again. */
export const hashOf = (files) => createHash("sha256").update(JSON.stringify(files.map(({ path, content }) => [path, content]))).digest("hex").slice(0, 16);

export async function readLabs() {
  const read = await Promise.all(NODE_LABS.map(async ({ id, lab, read: reader, demo }) => {
    const { spec, findings, label } = await reader(demo(), {});
    const files = lab.write(spec);
    return { id, lab, spec, findings, label, files, code: hashOf(files), page: files.find(({ path }) => path === lab.page).content };
  }));
  const of = (id) => read.find((one) => one.id === id);
  return { labs: read, product: { page: productPage("Demo product", of("api").spec, of("agent").spec), code: hashOf([...of("api").files, ...of("agent").files]) } };
}
