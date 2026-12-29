import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { createAppBundle } from "./app.js";
import { loadConfig } from "./config.js";
import { attachSandboxWebSocket } from "./sandboxWs.js";

function loadDotEnvIfPresent(): void {
  const envPath = path.resolve(process.cwd(), ".env");
  if (!fs.existsSync(envPath)) return;
  const lines = fs.readFileSync(envPath, "utf-8").split(/\r?\n/);
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eq = trimmed.indexOf("=");
    if (eq === -1) continue;
    const key = trimmed.slice(0, eq).trim();
    let val = trimmed.slice(eq + 1).trim();
    if (
      (val.startsWith('"') && val.endsWith('"')) ||
      (val.startsWith("'") && val.endsWith("'"))
    ) {
      val = val.slice(1, -1);
    }
    if (process.env[key] === undefined) {
      process.env[key] = val;
    }
  }
}

loadDotEnvIfPresent();
const config = loadConfig();
const bundle = createAppBundle(config);
const server = http.createServer(bundle.app);
attachSandboxWebSocket(server, config, bundle.sandbox, bundle.demo, bundle.isDemoMode);

server.listen(config.port, config.host, () => {
  const authNote = config.opPassword
    ? `Login enabled (user "${config.opUser}")`
    : "Localhost mode (no password set)";
  console.log(`
╔════════════════════════════════════════════════════════════╗
║  DECEPTICON WEB CONSOLE                                    ║
╠════════════════════════════════════════════════════════════╣
║  Web UI       : http://${config.host}:${config.port}
║  Auth         : ${authNote}
║  Runtime API  : ${config.decepticonApiUrl}
║  Sandbox API  : ${config.sandboxUrl} (+ docker exec fallback)
║  Neo4j HTTP   : ${config.neo4jHttpUrl}
║  LiteLLM API  : ${config.litellmUrl}
╚════════════════════════════════════════════════════════════╝
`);
});
