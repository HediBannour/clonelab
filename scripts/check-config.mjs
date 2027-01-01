// Shows the settings the build will use. With --release, also lists what is still missing before going public.
import { readFile } from "node:fs/promises";
import { resolveConfig } from "../packages/core/src/config.ts";

const read = async (path) => readFile(new URL(`../${path}`, import.meta.url), "utf8");
const config = resolveConfig(JSON.parse(await read("clonelab.config.json")), process.env);
const cli = JSON.parse(await read("packages/cli/package.json"));
const missing = [];
if (cli.name !== config.npmPackageName) missing.push(`packages/cli/package.json is named "${cli.name}" but npmPackageName is "${config.npmPackageName}".`);
const shown = { siteUrl: config.siteUrl, githubRepo: config.githubRepo || "(none: the site shows Star, without a number)", npmPackageName: `${config.npmPackageName} ${cli.version}`, apiBaseUrl: config.apiBaseUrl || "(none: official examples only)", catalogUrl: config.catalogUrl || "(none: match uses its built-in list)", libraryUrl: config.libraryUrl || "(none: the site names no other site)", xAccount: config.xAccount || "(none)", contactEmail: config.contactEmail || "(none)", otherRepos: config.otherRepos.join(", ") || "(none)" };
for (const [name, value] of Object.entries(shown)) console.log(`${name.padEnd(15)} ${value}`);

if (process.argv.includes("--release")) {
  if (!config.githubRepo) missing.push('githubRepo is empty. Set it to "account/name" once the repository exists.');
  else if (!JSON.stringify(cli.repository ?? "").includes(config.githubRepo)) missing.push(`npm does not know the repository. Run: npm pkg set repository.type=git repository.url=git+https://github.com/${config.githubRepo}.git repository.directory=packages/cli --prefix packages/cli`);
  if (!config.siteUrl.startsWith("https://")) missing.push("siteUrl must start with https://.");
  if (config.apiBaseUrl && !config.apiBaseUrl.startsWith("https://")) missing.push("apiBaseUrl must start with https://.");
  if (config.apiBaseUrl && /database_id = "0{8}-/.test(await read("packages/cloudflare-api/wrangler.toml"))) missing.push("packages/cloudflare-api/wrangler.toml still has the placeholder database_id.");
}
for (const line of missing) console.error(`\nTo do: ${line}`);
process.exitCode = missing.length ? 1 : 0;
