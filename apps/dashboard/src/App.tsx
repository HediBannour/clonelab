import { Shell } from "./components/Shell.tsx";
import { findExample } from "./examples.ts";
import { CommunityPage } from "./pages/CommunityPage.tsx";
import { ExamplePage, type Highlighted } from "./pages/Example.tsx";
import { Home } from "./pages/Home.tsx";
import { LabPage } from "./pages/Lab.tsx";
import { findLab, type LabData } from "./labs.ts";
import type { Page, Stack } from "./site.ts";

function Missing() {
  return <section className="lead"><h1>There is no page here</h1><p>The address may be mistyped. <a href="/">Go to the first page</a>.</p></section>;
}

export function App({ page, highlighted = {}, data = null }: { page: Page; highlighted?: Partial<Record<Stack, Highlighted>>; data?: LabData | null }) {
  const example = page.kind === "example" ? findExample(page.slug) : undefined;
  const lab = page.kind === "lab" ? findLab(page.id) : undefined;
  return (
    <Shell>
      {page.kind === "home" ? <Home /> : page.kind === "community" ? <CommunityPage /> : lab && data ? <LabPage lab={lab} data={data} /> : example ? <ExamplePage example={example} highlighted={highlighted} /> : <Missing />}
    </Shell>
  );
}
