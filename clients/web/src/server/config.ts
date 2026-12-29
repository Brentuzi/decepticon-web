import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

export interface AppConfig {
  host: string;
  port: number;
  opUser: string;
  opPassword: string;
  sessionSecret: string;
  sessionHours: number;
  allowInsecurePublic: boolean;
  demoDefault: boolean;

  decepticonApiUrl: string;
  decepticonApiKey: string;

  sandboxUrl: string;
  sandboxToken: string;

  neo4jHttpUrl: string;
  neo4jUser: string;
  neo4jPassword: string;
  neo4jDatabase: string;

  litellmUrl: string;
  litellmMasterKey: string;

  decepticonEnvFile: string;
  decepticonEnvDetected: boolean;
  webEnvFile: string;
  hostWorkspaceRoot: string;
  containerWorkspaceRoot: string;
}

export function isLoopbackHost(host: string): boolean {
  const h = host.trim().toLowerCase();
  return h === "127.0.0.1" || h === "localhost" || h === "::1";
}

export function parseEnvFile(filePath: string): Record<string, string> {
  const out: Record<string, string> = {};
  if (!filePath || !fs.existsSync(filePath)) return out;
  try {
    const stat = fs.statSync(filePath);
    if (!stat.isFile()) return out;
    const lines = fs.readFileSync(filePath, "utf-8").split(/\r?\n/);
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
      if (key) out[key] = val;
    }
  } catch {
    // Ignore unreadable env file
  }
  return out;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  const host = (env.WEB_HOST || "127.0.0.1").trim();
  const port = Number.parseInt(env.WEB_PORT || "8790", 10) || 8790;
  const opUser = (env.WEB_OP_USER || "operator").trim();
  const opPassword = env.WEB_OP_PASSWORD || "";
  const allowInsecurePublic = env.WEB_ALLOW_INSECURE_PUBLIC === "1";

  if (!isLoopbackHost(host) && !opPassword && !allowInsecurePublic) {
    throw new Error(
      `SECURITY FAIL-SAFE: Refusing to bind WEB_HOST=${host} without WEB_OP_PASSWORD set. ` +
        `Set a strong WEB_OP_PASSWORD in .env before exposing Decepticon Web UI on a server.`,
    );
  }

  const sessionSecret =
    env.WEB_SESSION_SECRET?.trim() || crypto.randomBytes(32).toString("hex");
  const sessionHours = Number.parseInt(env.WEB_SESSION_HOURS || "12", 10) || 12;
  const demoDefault = env.WEB_DEMO_MODE === "1";

  const decepticonHome =
    env.DECEPTICON_HOME?.trim() || path.join(os.homedir(), ".decepticon");

  const decepticonEnvFile =
    env.DECEPTICON_ENV_FILE?.trim() || path.join(decepticonHome, ".env");
  const dEnv = parseEnvFile(decepticonEnvFile);
  const decepticonEnvDetected = Object.keys(dEnv).length > 0;

  const hostWorkspaceRoot =
    env.DECEPTICON_HOST_WORKSPACE?.trim() || path.join(decepticonHome, "workspace");
  const containerWorkspaceRoot = (
    env.DECEPTICON_CONTAINER_WORKSPACE || "/workspace"
  ).trim();

  const pick = (...vals: Array<string | undefined>): string => {
    for (const v of vals) {
      if (typeof v === "string" && v.trim()) return v.trim();
    }
    return "";
  };

  return {
    host,
    port,
    opUser,
    opPassword,
    sessionSecret,
    sessionHours,
    allowInsecurePublic,
    demoDefault,

    decepticonApiUrl: (env.DECEPTICON_API_URL || "http://127.0.0.1:2024").replace(/\/$/, ""),
    decepticonApiKey: pick(
      env.DECEPTICON_QUANTUM_API_TOKEN,
      env.LANGGRAPH_API_KEY,
      env.QUANTUM_AGENT_API_KEY,
      dEnv.DECEPTICON_QUANTUM_API_TOKEN,
      dEnv.LANGGRAPH_API_KEY,
      dEnv.QUANTUM_AGENT_API_KEY,
    ),

    sandboxUrl: (env.SANDBOX_URL || "http://127.0.0.1:8080").replace(/\/$/, ""),
    sandboxToken: pick(env.SANDBOX_TOKEN, dEnv.SANDBOX_TOKEN),

    neo4jHttpUrl: (env.NEO4J_HTTP_URL || "http://127.0.0.1:7474").replace(/\/$/, ""),
    neo4jUser: pick(env.NEO4J_USER, dEnv.NEO4J_USER, "neo4j"),
    neo4jPassword: pick(env.NEO4J_PASSWORD, dEnv.NEO4J_PASSWORD),
    neo4jDatabase: pick(env.NEO4J_DATABASE, dEnv.DECEPTICON_NEO4J_DATABASE, dEnv.NEO4J_DATABASE, "neo4j"),

    litellmUrl: (env.LITELLM_URL || "http://127.0.0.1:4000").replace(/\/$/, ""),
    litellmMasterKey: pick(env.LITELLM_MASTER_KEY, dEnv.LITELLM_MASTER_KEY),

    decepticonEnvFile,
    decepticonEnvDetected,
    webEnvFile: env.WEB_ENV_FILE?.trim() || path.resolve(process.cwd(), ".env"),
    hostWorkspaceRoot,
    containerWorkspaceRoot,
  };
}
