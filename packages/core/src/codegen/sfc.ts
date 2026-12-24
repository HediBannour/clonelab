import type { ComponentSpec } from "../schema.ts";
import { cssVariables, htmlHeader, indent, type Parts } from "./shared.ts";

/** What the page gives a component in the HTML version, given to its own root here so nothing leaks out. */
const styles = (spec: ComponentSpec, { root, css }: Parts) => `${cssVariables(spec, `.${root}`)}
.${root} { color: var(--text); font: 400 var(--font-size) / 1.5 ui-sans-serif, system-ui, sans-serif; }
.${root}, .${root} *, .${root} *::before, .${root} *::after { box-sizing: border-box; }
.${root} :focus-visible { outline: 2px solid var(--text); outline-offset: 2px; }

${css.trim()}`;

const LINKS = /\b(id|for|aria-controls|aria-labelledby|aria-describedby|aria-activedescendant)="([\w-]+)"/g;
const hasIds = (html: string) => /\bid="/.test(html);
/** Adds something to the opening tag of the root element. */
const onRoot = (html: string, root: string, extra: string) => html.trim().replace(new RegExp(`^<([a-z]+)( class="${root}")`), `<$1 ${extra}$2`);

const behaviour = ({ js = "", cleanup }: Parts) => `/** Runs once the element is on the page. What it returns undoes it. */
function behave(root) {
${indent(js.trim(), 2)}${cleanup ? `\n\n  return () => {\n${indent(cleanup, 4)}\n  };` : ""}
}`;

export function vueFile(spec: ComponentSpec, parts: Parts): string {
  const ids = hasIds(parts.html);
  const uses = [...(parts.js ? ["onMounted", ...(parts.cleanup ? ["onUnmounted"] : [])] : []), ...(ids ? ["useId"] : []), ...(parts.js ? ["useTemplateRef"] : [])];
  const script = [
    uses.length && `import { ${uses.join(", ")} } from "vue";\n`,
    ids && "const id = useId();",
    parts.js && `const element = useTemplateRef("element");\n\n${behaviour(parts)}\n`,
    parts.js && (parts.cleanup ? "let undo;\nonMounted(() => { undo = behave(element.value); });\nonUnmounted(() => undo?.());" : "onMounted(() => behave(element.value));"),
  ].filter(Boolean).join("\n");
  const html = parts.html.replace(LINKS, (_all, name: string, value: string) => `:${name}="\`\${id}-${value}\`"`);
  return `${htmlHeader()}
${script ? `<script setup>\n${script}\n</script>\n\n` : ""}<template>
${indent(parts.js ? onRoot(html, parts.root, 'ref="element"') : html.trim(), 2)}
</template>

<style scoped>
${styles(spec, parts)}
</style>
`;
}

export function svelteFile(spec: ComponentSpec, parts: Parts): string {
  const ids = hasIds(parts.html);
  const script = [ids && "const id = $props.id();", parts.js && behaviour(parts)].filter(Boolean).join("\n\n");
  // A link to "#" is a placeholder the compiler rightly complains about.
  const html = parts.html.replaceAll('href="#"', 'href="/"').replace(LINKS, (_all, name: string, value: string) => `${name}="{id}-${value}"`);
  // Attributes that only the script sets are not in the markup, so the compiler has to be told to keep their rules.
  const css = styles(spec, parts).replace(/\[(?:(?:data|aria)-[a-z]+(?:="[^"]*")?|open|hidden)\]/g, (attribute) => `:global(${attribute})`);
  // Scrolling with the keyboard needs a stop on the area that scrolls. The compiler cannot know that it scrolls.
  const scrolls = /^<div[^>]* role="region"[^>]* tabindex="0"/.test(html.trim()) ? "<!-- svelte-ignore a11y_no_noninteractive_tabindex -->\n" : "";
  return `${htmlHeader()}
${script ? `<script>\n${indent(script, 2)}\n</script>\n\n` : ""}${scrolls}${parts.js ? onRoot(html, parts.root, "{@attach behave}") : html.trim()}

<style>
${indent(css, 2)}
</style>
`;
}
