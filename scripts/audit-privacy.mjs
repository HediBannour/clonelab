// Fails when something personal or secret is about to be published: local paths, emails, keys, the name of the person at the keyboard.
// Reads what git would add, plus the built npm package and the built site.
import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { userInfo } from "node:os";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const git = (...args) => { try { return execFileSync("git", args, { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }); } catch { return ""; } };
const walk = (dir) => (existsSync(dir) ? readdirSync(dir, { withFileTypes: true }).flatMap((entry) => (entry.isDirectory() ? walk(join(dir, entry.name)) : [relative(root, join(dir, entry.name))])) : []);

const tracked = git("ls-files", "-co", "--exclude-standard", "-z").split("\0").filter(Boolean);
if (!tracked.length) throw new Error("git gave no file to check.");
const built = ["packages/cli/dist", "apps/dashboard/dist"].flatMap((dir) => walk(join(root, dir)));
const files = [...new Set([...tracked, ...built])].filter((file) => existsSync(join(root, file)));

// Names that stand for "somebody" in tests and documentation.
const SOMEBODY = "x|ada|user|you|me|runner";
const RESERVED = /(?:^|\.)(?:example|test|invalid|localhost)$|(?:^|\.)example\.(?:com|org|net)$/i;
const RULES = [
  ["local path", new RegExp(`(?:/home/|/Users/|[A-Za-z]:\\\\{1,2}Users\\\\{1,2})(?!(?:${SOMEBODY})\\b)[A-Za-z0-9._-]+`, "g")],
  ["private key", /-----BEGIN [A-Z ]*PRIVATE KEY-----/g],
  ["token", /\b(?:gh[pousr]_[A-Za-z0-9]{36,}|github_pat_\w{40,}|npm_[A-Za-z0-9]{36}|sk-[A-Za-z0-9_-]{32,}|AKIA[0-9A-Z]{16}|xox[abprs]-[A-Za-z0-9-]{20,}|AIza[0-9A-Za-z_-]{35}|eyJ[A-Za-z0-9_-]{20,}\.eyJ[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{20,})/g],
];
const EMAIL = /[A-Za-z0-9._%+-]+@([A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,})\b/g;

// The person running the check is never written in this file: their names come from their own computer.
// The addresses of the public repositories can hold one of them: those addresses are allowed, the name alone is not.
const { githubRepo = "", otherRepos = [], contactEmail = "" } = JSON.parse(readFileSync(join(root, "clonelab.config.json"), "utf8"));
const repositories = [githubRepo, ...otherRepos].map((address) => address.toLowerCase().split("/"));
const escape = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const own = [["your user name", userInfo().username], ["your git name", git("config", "user.name").trim()], ["your git email", git("config", "user.email").trim()]]
  .filter(([, value]) => value.length >= 4 && !["root", "runner"].includes(value.toLowerCase()))
  .map(([label, value]) => {
    const names = repositories.filter(([owner, name]) => name && owner === value.toLowerCase()).map(([, name]) => `|/${escape(name)}(?![A-Za-z0-9_-])`);
    return [label, new RegExp(`(?<![A-Za-z0-9])${escape(value)}(?![A-Za-z0-9]${names.join("")})`, "gi")];
  });

// The address people may write to is public on purpose. No other one is, and it counts only word for word.
const open = contactEmail && new RegExp(`(?<![A-Za-z0-9._%+-])${escape(contactEmail)}(?![A-Za-z0-9-]|\\.[A-Za-z0-9])`, "gi");

const found = [];
let read = 0;
for (const file of files) {
  if (/(?:^|\/)\.env(?!\.example$)(?:\..+)?$|(?:^|\/)\.dev\.vars$|\.(?:pem|key|p12)$/.test(file)) found.push([file, 0, "file that must stay private"]);
  if (statSync(join(root, file)).size > 5_000_000) { found.push([file, 0, "file over 5 MB"]); continue; }
  const buffer = readFileSync(join(root, file));
  read++;
  // Pictures and fonts can hold names and paths too, so they are searched as well, as plain bytes.
  const whole = buffer.toString(buffer.includes(0) ? "latin1" : "utf8");
  const text = open ? whole.replace(open, (address) => " ".repeat(address.length)) : whole;
  const lineAt = (index) => text.slice(0, index).split("\n").length;
  for (const [label, pattern] of [...RULES, ...own]) for (const match of text.matchAll(pattern)) found.push([file, lineAt(match.index), label]);
  if (buffer.includes(0)) continue;
  for (const match of text.matchAll(EMAIL)) if (!RESERVED.test(match[1])) found.push([file, lineAt(match.index), "email address"]);
}

// The value itself is not printed: this output often ends up in a public log.
for (const [file, line, label] of found) console.error(`${file}${line ? `:${line}` : ""}  ${label}`);
console.log(found.length ? `${found.length} to fix, in ${read} files.` : `Nothing personal in ${read} files (${tracked.length} from git, ${built.length} built).`);
process.exitCode = found.length ? 1 : 0;
