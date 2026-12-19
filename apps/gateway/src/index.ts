import { createServer } from "node:http";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { WebSocketServer } from "ws";
import { loadLocalEnv } from "./env.js";
import { createRuntime } from "./runtime.js";

const gatewayRoot = join(dirname(fileURLToPath(import.meta.url)), "..");
const treeRoot = join(gatewayRoot, "../..");
const stateRoot = join(gatewayRoot, ".state");
const agentsRoot = join(treeRoot, "agents");
const port = 4777;

process.env.PLAYWRIGHT_BROWSERS_PATH ??= join(gatewayRoot, ".playwright");

const runtime = createRuntime({
  stateRoot,
  agentsRoot,
  skillsRoot: join(treeRoot, "skills"),
  connectorsRoot: join(treeRoot, "connectors"),
  remoteAgentsRoot: join(treeRoot, "remote-agents"),
  loadEnv: (extra) => loadLocalEnv(gatewayRoot, treeRoot, extra),
});
const server = createServer((req, res) => {
  void runtime.handle(req, res);
});
const sockets = new WebSocketServer({ server, path: "/v1/events" });
runtime.attachSockets(sockets);

await loadLocalEnv(gatewayRoot, treeRoot);
await runtime.boot();

server.listen(port, "127.0.0.1", () => {
  console.log(`gateway http://127.0.0.1:${port}`);
});

async function shutdown(): Promise<void> {
  await runtime.shutdown();
  server.close();
  process.exit(0);
}

process.on("SIGINT", () => {
  void shutdown();
});
process.on("SIGTERM", () => {
  void shutdown();
});
