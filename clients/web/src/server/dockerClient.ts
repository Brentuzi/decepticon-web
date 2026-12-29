import { spawn } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import type { AppConfig } from "./config.js";
import { parseEnvFile } from "./config.js";
import { updateEnvFile } from "./credentialsStore.js";

export interface DockerContainerInfo {
  id: string;
  name: string;
  image: string;
  state: string;
  status: string;
  isSelf: boolean;
}

export interface StackJobState {
  running: boolean;
  action: string | null;
  startedAt: string | null;
  finishedAt: string | null;
  exitCode: number | null;
  logs: string;
}

const DOCKER_SOCK = "/var/run/docker.sock";
const ANSI_RE = /\u001b\[[0-9;?]*[ -/]*[@-~]/g;

/**
 * Strict safety allowlist: ONLY containers belonging to Decepticon can be
 * viewed or controlled. Unrelated containers on the host (e.g. artex-*) are
 * completely invisible and untouchable.
 */
export function isAllowedDecepticonContainer(name: string): boolean {
  const clean = name.replace(/^\/+/, "");
  return /^decepticon([_-][a-zA-Z0-9_.-]+)?$/.test(clean);
}

/**
 * Demultiplexes Docker's 8-byte binary log stream framing (stdin/stdout/stderr).
 */
export function parseDockerLogsBuffer(buf: Buffer): string {
  if (buf.length < 8) return buf.toString("utf-8").replace(ANSI_RE, "");

  // Detect multiplexed header: byte 0 is 1 (stdout) or 2 (stderr), bytes 1..3 are 0x00
  const looksMultiplexed =
    (buf[0] === 1 || buf[0] === 2) && buf[1] === 0 && buf[2] === 0 && buf[3] === 0;
  if (!looksMultiplexed) {
    return buf.toString("utf-8").replace(ANSI_RE, "");
  }

  const chunks: string[] = [];
  let offset = 0;
  while (offset + 8 <= buf.length) {
    const streamType = buf[offset];
    const size = buf.readUInt32BE(offset + 4);
    offset += 8;
    if ((streamType !== 1 && streamType !== 2 && streamType !== 0) || offset + size > buf.length) {
      chunks.push(buf.subarray(offset - 8).toString("utf-8"));
      break;
    }
    chunks.push(buf.subarray(offset, offset + size).toString("utf-8"));
    offset += size;
  }
  return chunks.join("").replace(ANSI_RE, "");
}

function dockerRequest(
  method: string,
  reqPath: string,
  timeoutMs = 15000,
): Promise<{ status: number; body: Buffer }> {
  return new Promise((resolve, reject) => {
    const req = http.request(
      {
        socketPath: DOCKER_SOCK,
        path: reqPath,
        method,
        timeout: timeoutMs,
      },
      (res) => {
        const parts: Buffer[] = [];
        res.on("data", (chunk: Buffer) => parts.push(chunk));
        res.on("end", () => {
          resolve({ status: res.statusCode ?? 500, body: Buffer.concat(parts) });
        });
      },
    );
    req.on("timeout", () => {
      req.destroy(new Error("Docker socket request timed out"));
    });
    req.on("error", reject);
    req.end();
  });
}

export class DockerStackManager {
  private job: StackJobState = {
    running: false,
    action: null,
    startedAt: null,
    finishedAt: null,
    exitCode: null,
    logs: "",
  };

  constructor(private readonly config: AppConfig) {}

  isAvailable(): boolean {
    return fs.existsSync(DOCKER_SOCK);
  }

  getComposeFilePath(): string {
    return path.join(path.dirname(this.config.decepticonEnvFile), "docker-compose.yml");
  }

  getJobState(): StackJobState {
    return { ...this.job };
  }

  async listContainers(): Promise<{
    available: boolean;
    composeFileExists: boolean;
    containers: DockerContainerInfo[];
  }> {
    const composeFileExists = fs.existsSync(this.getComposeFilePath());
    if (!this.isAvailable()) {
      return { available: false, composeFileExists, containers: [] };
    }

    const res = await dockerRequest("GET", "/containers/json?all=true");
    if (res.status >= 400) {
      throw new Error(`Docker API HTTP ${res.status}: ${res.body.toString("utf-8")}`);
    }

    const raw = JSON.parse(res.body.toString("utf-8")) as Array<{
      Id: string;
      Names?: string[];
      Image?: string;
      State?: string;
      Status?: string;
    }>;

    const containers: DockerContainerInfo[] = [];
    for (const c of raw) {
      const name = (c.Names?.[0] ?? "").replace(/^\/+/, "");
      if (!isAllowedDecepticonContainer(name)) continue;
      containers.push({
        id: c.Id.slice(0, 12),
        name,
        image: c.Image ?? "",
        state: c.State ?? "unknown",
        status: c.Status ?? "",
        isSelf: name === "decepticon-web",
      });
    }

    containers.sort((a, b) => a.name.localeCompare(b.name));
    return { available: true, composeFileExists, containers };
  }

  async getContainerLogs(name: string, tail = 200): Promise<string> {
    if (!this.isAvailable()) {
      throw new Error("Docker socket is not mounted.");
    }
    const clean = name.replace(/^\/+/, "");
    if (!isAllowedDecepticonContainer(clean)) {
      throw new Error(`Access denied: container "${clean}" is outside Decepticon scope.`);
    }
    const safeTail = Math.min(Math.max(tail, 20), 1000);
    const res = await dockerRequest(
      "GET",
      `/containers/${encodeURIComponent(clean)}/logs?stdout=true&stderr=true&timestamps=true&tail=${safeTail}`,
      10000,
    );
    if (res.status >= 400) {
      throw new Error(`Logs HTTP ${res.status}: ${res.body.toString("utf-8")}`);
    }
    return parseDockerLogsBuffer(res.body);
  }

  async controlContainer(
    name: string,
    action: "start" | "stop" | "restart",
  ): Promise<{ ok: boolean; name: string; action: string }> {
    if (!this.isAvailable()) {
      throw new Error("Docker socket is not mounted.");
    }
    const clean = name.replace(/^\/+/, "");
    if (!isAllowedDecepticonContainer(clean)) {
      throw new Error(`Access denied: container "${clean}" is outside Decepticon scope.`);
    }
    if (clean === "decepticon-web" && action === "stop") {
      throw new Error("Refusing to stop decepticon-web itself from the Web UI.");
    }

    const res = await dockerRequest(
      "POST",
      `/containers/${encodeURIComponent(clean)}/${action}`,
      30000,
    );
    // 204 = success, 304 = already started/stopped
    if (res.status >= 400) {
      throw new Error(`Docker ${action} failed (HTTP ${res.status}): ${res.body.toString("utf-8")}`);
    }
    return { ok: true, name: clean, action };
  }

  /**
   * Ensures required infrastructure passwords exist in Decepticon's .env before
   * running `docker compose up -d` so first launch succeeds cleanly.
   */
  private async ensureInfraSecretsInEnv(): Promise<void> {
    const envPath = this.config.decepticonEnvFile;
    const current = parseEnvFile(envPath);
    const needed: Record<string, string> = {};

    const gen = (prefix: string) =>
      `${prefix}${crypto.randomBytes(14).toString("hex")}`;

    if (!current.POSTGRES_PASSWORD) needed.POSTGRES_PASSWORD = gen("pg-");
    if (!current.NEO4J_PASSWORD) needed.NEO4J_PASSWORD = gen("neo4j-");
    if (!current.LITELLM_MASTER_KEY) needed.LITELLM_MASTER_KEY = gen("sk-decepticon-");
    if (!current.DECEPTICON_PROFILE) needed.DECEPTICON_PROFILE = "eco";
    // VPS-friendly Neo4j memory caps so Decepticon coexists safely on 8GB hosts
    if (!current.NEO4J_server_memory_heap_max__size) {
      needed.NEO4J_server_memory_heap_max__size = "512m";
    }
    if (!current.NEO4J_server_memory_pagecache_size) {
      needed.NEO4J_server_memory_pagecache_size = "256m";
    }

    if (Object.keys(needed).length > 0) {
      await updateEnvFile(envPath, needed);
      if (needed.NEO4J_PASSWORD) this.config.neo4jPassword = needed.NEO4J_PASSWORD;
      if (needed.LITELLM_MASTER_KEY) this.config.litellmMasterKey = needed.LITELLM_MASTER_KEY;
      this.config.decepticonEnvDetected = true;
    }
  }

  async runStackAction(action: "up" | "down" | "restart"): Promise<StackJobState> {
    if (!this.isAvailable()) {
      throw new Error("Docker socket is not available inside this container.");
    }
    if (this.job.running) {
      throw new Error(`A stack job (${this.job.action}) is already running.`);
    }

    const composeFile = this.getComposeFilePath();
    if (!fs.existsSync(composeFile)) {
      throw new Error(
        `Decepticon docker-compose.yml not found at ${composeFile}. Install Decepticon CLI first.`,
      );
    }

    if (action === "up" || action === "restart") {
      await this.ensureInfraSecretsInEnv();
    }

    const args = [
      "compose",
      "-f",
      composeFile,
      "--env-file",
      this.config.decepticonEnvFile,
      ...(action === "up"
        ? ["up", "-d"]
        : action === "down"
          ? ["down"]
          : ["up", "-d", "--force-recreate"]),
    ];

    this.job = {
      running: true,
      action,
      startedAt: new Date().toISOString(),
      finishedAt: null,
      exitCode: null,
      logs: `$ docker ${args.join(" ")}\n`,
    };

    // Keep a minimal clean env so decepticon-web's own empty env vars
    // (e.g. NEO4J_PASSWORD="", LITELLM_MASTER_KEY="", WEB_PORT) never shadow
    // values loaded by `docker compose --env-file`.
    const cleanEnv: NodeJS.ProcessEnv = {
      PATH: process.env.PATH,
      HOME: process.env.HOME,
      USER: process.env.USER,
      DOCKER_HOST: process.env.DOCKER_HOST,
    };

    const child = spawn("docker", args, {
      cwd: path.dirname(composeFile),
      env: cleanEnv,
    });

    const append = (chunk: Buffer) => {
      const txt = chunk.toString("utf-8").replace(ANSI_RE, "");
      this.job.logs = (this.job.logs + txt).slice(-32000);
    };

    child.stdout.on("data", append);
    child.stderr.on("data", append);
    child.on("error", (err) => {
      this.job.logs += `\n[spawn error]: ${err.message}\n`;
      this.job.running = false;
      this.job.exitCode = 1;
      this.job.finishedAt = new Date().toISOString();
    });
    child.on("close", (code) => {
      this.job.running = false;
      this.job.exitCode = code ?? 0;
      this.job.finishedAt = new Date().toISOString();
      this.job.logs += `\n[finished with exit code ${code ?? 0}]\n`;
    });

    return this.getJobState();
  }
}
