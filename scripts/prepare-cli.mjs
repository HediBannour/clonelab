// The npm page shows the README and the licence of the package, so both are made from the root at build time.
import { copyFile, readFile, writeFile } from "node:fs/promises";

const from = new URL("../", import.meta.url);
const to = new URL("../packages/cli/", import.meta.url);
const { npmPackageName, githubRepo } = JSON.parse(await readFile(new URL("clonelab.config.json", from), "utf8"));

// The files that the README points to are in the repository, not in the package.
const readme = await readFile(new URL("README.md", from), "utf8");
const elsewhere = (path) => (/\.(?:png|gif|svg|jpe?g)$/i.test(path) ? `https://raw.githubusercontent.com/${githubRepo}/main/${path}` : `https://github.com/${githubRepo}/blob/main/${path}`);
await writeFile(new URL("README.md", to), githubRepo ? readme.replace(/\]\((?!https?:|#)([^)\s]+)\)/g, (_, path) => `](${elsewhere(path)})`) : readme);
await copyFile(new URL("LICENSE", from), new URL("LICENSE", to));

const { name } = JSON.parse(await readFile(new URL("package.json", to), "utf8"));
if (npmPackageName !== name) throw new Error(`packages/cli/package.json is named "${name}" but clonelab.config.json says "${npmPackageName}". Make them the same.`);
