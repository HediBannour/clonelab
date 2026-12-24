// Builds the site, then writes every page as plain HTML. The result is a folder of static files.
import { execFileSync } from "node:child_process";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { build } from "vite";

const root = new URL("../", import.meta.url);
const path = (name) => fileURLToPath(new URL(name, root));
process.chdir(path("."));

execFileSync(process.execPath, ["--no-warnings", path("scripts/generate.mjs")], { stdio: "inherit" });
await build({ logLevel: "warn" });
await build({ logLevel: "warn", build: { ssr: "src/server.tsx", outDir: ".ssr", emptyOutDir: true, copyPublicDir: false, rollupOptions: { input: "src/server.tsx" } } });

const { files, pages, pathOf, render, site } = await import(new URL(".ssr/server.js", root).href);
const template = await readFile(path("dist/index.html"), "utf8");
const put = async (name, content) => {
  await mkdir(new URL("./", new URL(`dist/${name}`, root)), { recursive: true });
  await writeFile(path(`dist/${name}`), content);
};
for (const page of pages) await put(`${pathOf(page) === "/" ? "index" : pathOf(page).slice(1)}.html`, render(template, page));
for (const [name, content] of Object.entries(files())) await put(name, content);

// Each address gets exactly one policy: Cloudflare would otherwise join them.
const connect = ["'self'", "https://api.github.com", ...(site.apiBaseUrl ? [new URL(site.apiBaseUrl).origin] : [])].join(" ");
const page = `default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; font-src 'self'; img-src 'self' data:; connect-src ${connect}; frame-src 'self'; manifest-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'`;
// The components bring their own inline script. They are generated here, and community ones have no origin.
const frame = "default-src 'none'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src data: blob:; media-src data: blob:; font-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors 'self'";
const rule = (address, headers) => `${address}\n${Object.entries(headers).map(([name, value]) => `  ${name}: ${value}`).join("\n")}\n`;
await put("_headers", [
  rule("/*", { "X-Content-Type-Options": "nosniff", "Referrer-Policy": "strict-origin-when-cross-origin", "Permissions-Policy": "camera=(), microphone=(), geolocation=(), payment=()", "Strict-Transport-Security": "max-age=31536000" }),
  ...["/", "/x/*", "/labs/*", "/community", "/404"].map((address) => rule(address, { "Content-Security-Policy": page })),
  ...["/frames/*", "/community-frame"].map((address) => rule(address, { "Content-Security-Policy": frame, "X-Robots-Tag": "noindex" })),
  // Frames without an origin still need to load their script.
  rule("/assets/*", { "Cache-Control": "public, max-age=31536000, immutable", "Access-Control-Allow-Origin": "*" }),
].join("\n"));

await rm(path(".ssr"), { recursive: true, force: true });
console.log(`Built ${pages.length} pages for ${site.siteUrl}`);
