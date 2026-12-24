import { existsSync, readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { resolveConfig } from "@clonelab/core";
import tailwindcss from "@tailwindcss/vite";
import { svelte } from "@sveltejs/vite-plugin-svelte";
import react from "@vitejs/plugin-react";
import vue from "@vitejs/plugin-vue";
import { defineConfig, loadEnv, type Plugin } from "vite";

const here = (path: string) => fileURLToPath(new URL(path, import.meta.url));
const json = (path: string) => JSON.parse(readFileSync(here(path), "utf8")) as unknown;
const { version } = json("../../packages/cli/package.json") as { version: string };

const stacks = ["react-tailwind", "motion", "gsap", "vue", "svelte"];
const frames = stacks.flatMap((stack) => (existsSync(here(`frames/${stack}`)) ? readdirSync(here(`frames/${stack}`)) : []).filter((name) => name.endsWith(".html")).map((name) => here(`frames/${stack}/${name}`)));

/** Serves the same addresses in development as Cloudflare Pages does in production. */
const pages: Plugin = {
  name: "clonelab-pages",
  configureServer(server) {
    server.middlewares.use((request, response, next) => {
      const path = (request.url ?? "/").split("?")[0] ?? "/";
      if (/^\/(?:frames\/|community-frame)/.test(path) && !/\.\w+$/.test(path)) {
        request.url = `${path}.html`;
        next();
        return;
      }
      const kind = path === "/" ? "home" : path === "/community" ? "community" : /^\/x\/[a-z-]+$/.test(path) ? "example" : /^\/labs\/[a-z]+$/.test(path) ? "lab" : null;
      if (!kind) { next(); return; }
      void (async () => {
        try {
          const { render } = await server.ssrLoadModule("/src/server.tsx") as typeof import("./src/server.tsx");
          const page = kind === "example" ? { kind, slug: path.slice(3) } as const : kind === "lab" ? { kind, id: path.slice(6) } as const : { kind } as const;
          response.setHeader("content-type", "text/html");
          response.end(await server.transformIndexHtml(path, render(readFileSync(here("index.html"), "utf8"), page)));
        } catch (error) {
          next(error);
        }
      })();
    });
  },
};

export default defineConfig(({ mode }) => {
  // Variables that start with CLONELAB_, from the environment or from an env file at the root of the repository.
  const config = resolveConfig(json("../../clonelab.config.json"), loadEnv(mode, here("../.."), "CLONELAB_"));
  return {
    appType: "mpa",
    plugins: [react(), vue(), svelte({ configFile: false }), tailwindcss(), pages],
    define: { __CONFIG__: JSON.stringify(config), __VERSION__: JSON.stringify(version) },
    server: { port: 4321 },
    build: { target: "es2022", assetsInlineLimit: 0, rollupOptions: { input: [here("index.html"), here("community-frame.html"), ...frames] } },
  };
});
