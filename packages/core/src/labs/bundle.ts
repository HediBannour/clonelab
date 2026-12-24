/**
 * Puts modules that CloneLab wrote in one script, so a page can carry them without a server or a tool. It only knows
 * the few forms of import and export that these files use, and says so when it meets another one.
 */
export function bundle(modules: Readonly<Record<string, string>>, entry: string): string {
  const done: string[] = [];
  const names = new Map<string, string>();
  const resolve = (from: string, path: string) => {
    const parts = from.split("/").slice(0, -1);
    for (const part of path.split("/")) if (part === "..") parts.pop(); else if (part !== ".") parts.push(part);
    return parts.join("/");
  };
  function add(path: string): string {
    const known = names.get(path);
    if (known) return known;
    const source = Object.hasOwn(modules, path) ? modules[path] : undefined;
    if (source === undefined) throw new Error(`${path} is not among the modules`);
    const name = `m${names.size + 1}`;
    names.set(path, name);
    const given: string[] = [];
    const body = source
      .replace(/^import\s*(?:type\s*)?\{([^}]*)\}\s*from\s*"(\.[^"]+)";?$/gm, (_, list: string, from: string) => {
        const wanted = list.split(",").map((one) => one.trim()).filter(Boolean).map((one) => one.replace(/\s+as\s+/, ": "));
        return `const { ${wanted.join(", ")} } = ${add(resolve(path, from))};`;
      })
      .replace(/^export (const|let|class|function\*?|async function\*?) +([A-Za-z_$][\w$]*)/gm, (_, kind: string, one: string) => { given.push(one); return `${kind} ${one}`; })
      .replace(/^export default (async function|function|class) ([A-Za-z_$][\w$]*)/gm, (_, kind: string, one: string) => { given.push(`default: ${one}`); return `${kind} ${one}`; });
    const left = /^(?:import|export)\b.*$/m.exec(body);
    if (left) throw new Error(`${path} has a line that cannot be put in a page: ${left[0].slice(0, 80)}`);
    done.push(`const ${name} = (() => {\n${body.trim()}\nreturn { ${given.join(", ")} };\n})();`);
    return name;
  }
  add(entry);
  return done.join("\n");
}

/** A script can hold these words in a text, and a page would take them for its own. */
export const inScript = (code: string) => code.replace(/<\/(script)/gi, "<\\/$1").replace(/<!--/g, "<\\!--");
