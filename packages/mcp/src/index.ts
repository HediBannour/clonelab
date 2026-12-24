import { StdioServerTransport } from "@modelcontextprotocol/server/stdio";
import { createServer, type ServerOptions } from "./server.ts";

export { createServer, type ServerOptions } from "./server.ts";

/** Speaks MCP on stdin and stdout until the agent closes them. Logs go to stderr: stdout belongs to the protocol. */
export async function serveStdio(options: ServerOptions): Promise<void> {
  const server = createServer(options);
  const transport = new StdioServerTransport();
  const closed = new Promise<void>((resolve) => { process.stdin.once("close", resolve); process.stdin.once("end", resolve); });
  await server.connect(transport);
  await closed;
  await server.close();
}
