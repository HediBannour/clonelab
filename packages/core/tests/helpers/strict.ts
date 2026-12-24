import { join } from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";

const root = fileURLToPath(new URL("../..", import.meta.url));
const libraries = new Map<string, ts.SourceFile | undefined>();

/** Type-checks generated files as a careful project would. Nothing is written on the disk. */
export function strictErrors(files: Record<string, string>): string[] {
  const options: ts.CompilerOptions = {
    strict: true, noEmit: true, target: ts.ScriptTarget.ES2023, module: ts.ModuleKind.NodeNext, moduleResolution: ts.ModuleResolutionKind.NodeNext,
    lib: ["lib.es2024.d.ts", "lib.dom.d.ts", "lib.dom.iterable.d.ts", "lib.dom.asynciterable.d.ts"], types: ["node"], allowImportingTsExtensions: true, verbatimModuleSyntax: true,
    noUncheckedIndexedAccess: true, exactOptionalPropertyTypes: true, noUnusedLocals: true, skipLibCheck: true, resolveJsonModule: true, erasableSyntaxOnly: true,
  };
  const host = ts.createCompilerHost(options);
  const at = (path: string) => join(root, "generated", path);
  const own = new Map([...Object.entries(files), ["package.json", '{"type":"module"}'] as const].map(([path, text]) => [at(path), text]));
  const { getSourceFile, fileExists, readFile } = host;
  host.fileExists = (path) => own.has(path) || fileExists.call(host, path);
  host.readFile = (path) => own.get(path) ?? readFile.call(host, path);
  host.directoryExists = () => true;
  host.getSourceFile = (path, language, ...rest) => {
    const text = own.get(path);
    if (text !== undefined) return ts.createSourceFile(path, text, language);
    // The libraries are the same for every test.
    if (!libraries.has(path)) libraries.set(path, getSourceFile.call(host, path, language, ...rest));
    return libraries.get(path);
  };
  const program = ts.createProgram([...own.keys()].filter((path) => path.endsWith(".ts")), options, host);
  return ts.getPreEmitDiagnostics(program).map((one) => `${one.file?.fileName.split("/").pop() ?? ""}:${one.file && one.start !== undefined ? one.file.getLineAndCharacterOfPosition(one.start).line + 1 : 0} ${ts.flattenDiagnosticMessageText(one.messageText, " ")}`);
}
