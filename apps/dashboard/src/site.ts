import type { CloneLabConfig, Target } from "@clonelab/core";

declare const __CONFIG__: CloneLabConfig;
declare const __VERSION__: string;

/** clonelab.config.json and the environment, read once when the site is built. */
export const site = __CONFIG__;
export const version = __VERSION__;

export type Page = { kind: "home" } | { kind: "example"; slug: string } | { kind: "lab"; id: string } | { kind: "community" } | { kind: "missing" };

export const serialize = (page: Page) => (page.kind === "example" ? `example:${page.slug}` : page.kind === "lab" ? `lab:${page.id}` : page.kind);
export function parsePage(value: string | undefined): Page {
  const [kind, slug] = (value ?? "").split(":");
  if (kind === "example" && slug) return { kind, slug };
  if (kind === "lab" && slug) return { kind, id: slug };
  return { kind: kind === "home" || kind === "community" ? kind : "missing" };
}
export const pathOf = (page: Page) => ({ home: "/", example: `/x/${page.kind === "example" ? page.slug : ""}`, lab: `/labs/${page.kind === "lab" ? page.id : ""}`, community: "/community", missing: "/404" })[page.kind];

export const SETUP = `npx ${site.npmPackageName} setup`;
export const DEMO = `npx ${site.npmPackageName} demo`;
export const CLAUDE_CODE = `claude mcp add --scope user clonelab -- npx -y ${site.npmPackageName} mcp`;
export const ENTRY = { command: "npx", args: ["-y", site.npmPackageName, "mcp"] };
export const JSON_SNIPPET = `{
  "mcpServers": {
    "clonelab": {
      "command": "npx",
      "args": ["-y", "${site.npmPackageName}", "mcp"]
    }
  }
}`;
export const TOML_SNIPPET = `[mcp_servers.clonelab]
command = "npx"
args = ["-y", "${site.npmPackageName}", "mcp"]
startup_timeout_sec = 60
tool_timeout_sec = 180`;
/** Format documented by Cursor: the settings as JSON, in base64. Every character is ASCII. */
export const CURSOR_LINK = `cursor://anysphere.cursor-deeplink/mcp/install?name=clonelab&config=${encodeURIComponent(btoa(JSON.stringify(ENTRY)))}`;

export const STACKS = [
  { id: "css", label: "CSS" },
  { id: "react-tailwind", label: "React" },
  { id: "motion", label: "Motion/React" },
  { id: "gsap", label: "GSAP" },
  { id: "vue", label: "Vue" },
  { id: "svelte", label: "Svelte" },
  { id: "single-file-html", label: "Demo page" },
  { id: "tokens-json", label: "Tokens" },
] as const satisfies readonly { id: Target; label: string }[];
export type Stack = (typeof STACKS)[number]["id"];

export function shareLink(title: string, page: Page): string {
  const url = new URL("https://x.com/intent/post");
  url.searchParams.set("text", `${title}, rebuilt from scratch with CloneLab. Clean-room, MIT.`);
  url.searchParams.set("url", site.siteUrl + pathOf(page));
  return url.href;
}
