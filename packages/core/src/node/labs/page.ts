import type { Page } from "playwright-core";
import { closing, CUT_OFF, openBrowser } from "../browser.ts";
import { CloneLabError } from "../errors.ts";
import { type Modules, toJavaScript } from "./run.ts";

const ORIGIN = "https://lab.invalid/";
/** The page may run its own script and its own modules. Nothing else: no network, no form, no frame. */
const POLICY = "default-src 'none'; script-src 'self' 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; media-src data: blob:; base-uri 'none'; form-action 'none'";

export interface Shown<Result> { result: Result; /** What the page complained about. */ errors: string[] }

/** Opens a generated page in a browser that is cut from the network. Null when there is no browser on this computer. */
export async function showPage<Result>(html: string, modules: Modules, look: (page: Page) => Promise<Result>, budgetMs = 90_000): Promise<Shown<Result> | null> {
  const opened = await openBrowser(CUT_OFF);
  if (!opened.browser) return null;
  const end = closing(opened.browser, budgetMs);
  const errors: string[] = [];
  try {
    const context = await opened.browser.newContext({ acceptDownloads: false, serviceWorkers: "block", viewport: { width: 1000, height: 600 } });
    await context.route("**/*", (route, request) => {
      const path = request.url().startsWith(ORIGIN) ? request.url().slice(ORIGIN.length) : null;
      const headers = { "content-security-policy": POLICY };
      if (path === "") return route.fulfill({ status: 200, contentType: "text/html; charset=utf-8", headers, body: html });
      if (path === null || !Object.hasOwn(modules, path)) return route.abort("aborted");
      try {
        return route.fulfill({ status: 200, contentType: "text/javascript; charset=utf-8", headers, body: toJavaScript(path, modules[path] ?? "") });
      } catch (error) {
        errors.push((error as Error).message);
        return route.abort("aborted");
      }
    });
    const page = await context.newPage();
    page.on("dialog", (dialog) => void dialog.dismiss().catch(() => undefined));
    page.on("pageerror", (error) => { if (errors.length < 20) errors.push(error.message.slice(0, 300)); });
    await page.goto(ORIGIN, { timeout: 15_000 });
    return { result: await look(page), errors };
  } catch (error) {
    if (error instanceof CloneLabError) throw error;
    if (end.late()) throw new CloneLabError("The page kept the browser busy for too long, so it was stopped.", "Look for a loop that never ends.");
    throw error;
  } finally {
    // This browser was started above, for this one page. Nothing else is closed.
    await end.close();
  }
}
