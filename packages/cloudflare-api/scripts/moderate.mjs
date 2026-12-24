// Reviews what people sent: pnpm --filter @clonelab/cloudflare-api moderate <list | show id | approve id | delete id> [--remote]
// Without --remote it works on the local test database.
import { spawnSync } from "node:child_process";

const args = process.argv.slice(2);
const where = args.includes("--remote") ? "--remote" : "--local";
const [action, id] = args.filter((arg) => arg !== "--remote" && arg !== "--");
const SQL = {
  list: () => "SELECT id, title, source, pattern, created_at FROM items WHERE status = 'pending' ORDER BY created_at LIMIT 50",
  show: () => `SELECT title, data FROM items WHERE id = '${id}'`,
  approve: () => `UPDATE items SET status = 'approved' WHERE id = '${id}'`,
  delete: () => `DELETE FROM items WHERE id = '${id}'`,
};
// The id goes into a query, so nothing but the exact shape is let through.
if (!Object.hasOwn(SQL, action ?? "") || (action !== "list" && !/^[a-z0-9]{12}$/.test(id ?? ""))) {
  console.error("Usage: moderate list | show <id> | approve <id> | delete <id> [--remote]");
  process.exit(1);
}
process.exit(spawnSync("npx", ["wrangler", "d1", "execute", "clonelab", where, "--command", SQL[action]()], { stdio: "inherit" }).status ?? 1);
