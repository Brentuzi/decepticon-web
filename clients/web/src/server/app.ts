import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import express, { type Express, type NextFunction, type Request, type Response } from "express";
import type { RoEDocument, SystemHealth } from "../shared/types.js";
import { AuditLogger } from "./auditLog.js";
import { createAuthHandlers } from "./auth.js";
import { parseEnvFile, type AppConfig } from "./config.js";
import {
  readCredentialsStatus,
  updateDecepticonCredentials,
  updateEnvFile,
} from "./credentialsStore.js";
import { DecepticonRuntimeClient } from "./decepticonClient.js";
import { DemoEngine } from "./demoEngine.js";
import { DockerStackManager } from "./dockerClient.js";
import { testCredentialKey } from "./keyTester.js";
import { LiteLLMClient } from "./litellmClient.js";
import { LLMProfileStore, PROVIDER_PRESETS } from "./llmProfileStore.js";
import { Neo4jGraphClient } from "./neo4jClient.js";
import { NotificationService } from "./notifications.js";
import { buildHtmlAssessmentReport } from "./reportExporter.js";
import { SandboxWorkspaceClient } from "./sandboxClient.js";

export interface AppRuntimeBundle {
  app: Express;
  sandbox: SandboxWorkspaceClient;
  demo: DemoEngine;
  isDemoMode: () => boolean;
}

interface ActiveRunRecord {
  threadId: string;
  runId: string | null;
  demo: boolean;
  abortController: AbortController;
}

export function createAppBundle(config: AppConfig): AppRuntimeBundle {
  const app = express();
  app.disable("x-powered-by");
  app.use((_req, res, next) => {
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("X-Frame-Options", "DENY");
    res.setHeader("Referrer-Policy", "no-referrer");
    next();
  });
  app.use(express.json({ limit: "1mb" }));

  // Defense-in-depth CSRF Origin verification on browser mutating requests
  const csrfOriginGuard = (req: Request, res: Response, next: NextFunction): void => {
    if (req.method === "GET" || req.method === "HEAD" || req.method === "OPTIONS") {
      next();
      return;
    }
    const origin = req.headers.origin;
    const host = req.headers.host;
    if (origin && host) {
      try {
        const originHost = new URL(origin).host;
        if (originHost !== host) {
          res.status(403).json({ error: "CSRF check failed: cross-origin mutation rejected." });
          return;
        }
      } catch {
        res.status(403).json({ error: "CSRF check failed: invalid Origin header." });
        return;
      }
    }
    next();
  };
  app.use("/api", csrfOriginGuard);

  const auth = createAuthHandlers(config);
  const runtime = new DecepticonRuntimeClient(config);
  const neo4j = new Neo4jGraphClient(config);
  const sandbox = new SandboxWorkspaceClient(config);
  const litellm = new LiteLLMClient(config);
  const llmProfiles = new LLMProfileStore(config);
  const docker = new DockerStackManager(config);
  const notifier = new NotificationService(config);
  const audit = new AuditLogger(config);
  const demo = new DemoEngine();

  let demoMode = config.demoDefault;
  const activeRuns = new Map<string, ActiveRunRecord>();

  // ── Public Auth Endpoints ─────────────────────────────────────
  app.get("/api/auth/me", auth.handleMe);
  app.post("/api/auth/login", (req, res) => {
    const actor = String((req.body as { username?: string } | undefined)?.username || config.opUser);
    res.on("finish", () => {
      void audit.record({
        actor,
        action: "auth.login",
        status: res.statusCode < 400 ? "ok" : "error",
        detail: res.statusCode < 400 ? "Authenticated" : `HTTP ${res.statusCode}`,
      });
    });
    auth.handleLogin(req, res);
  });
  app.post("/api/auth/logout", auth.handleLogout);

  // Protect everything else under /api/*
  app.use("/api", auth.requireAuth);

  // ── Health & Mode Toggle ──────────────────────────────────────
  app.get("/api/health", async (_req: Request, res: Response) => {
    const [rtProbe, sbProbe, kgProbe, llmProbe] = await Promise.all([
      runtime.probeHealth(),
      sandbox.probeHealth(),
      neo4j.probeHealth(),
      litellm.probeHealth(),
    ]);
    const health: SystemHealth = {
      demoMode,
      runtime: rtProbe,
      sandbox: sbProbe,
      neo4j: kgProbe,
      litellm: llmProbe,
    };
    res.json(health);
  });

  app.post("/api/mode", (req: Request, res: Response) => {
    const { demo: nextDemo } = (req.body ?? {}) as { demo?: boolean };
    demoMode = Boolean(nextDemo);
    res.json({ ok: true, demoMode });
  });

  // ── Credentials & Operator Password Management ────────────────
  app.get("/api/credentials", (_req: Request, res: Response) => {
    const items = readCredentialsStatus(config.decepticonEnvFile, {
      NEO4J_PASSWORD: config.neo4jPassword,
      LITELLM_MASTER_KEY: config.litellmMasterKey,
      SANDBOX_TOKEN: config.sandboxToken,
      DECEPTICON_QUANTUM_API_TOKEN: config.decepticonApiKey,
    });
    res.json({
      envFile: config.decepticonEnvFile,
      operatorUser: config.opUser,
      items,
    });
  });

  app.post("/api/credentials", async (req: Request, res: Response) => {
    try {
      const { updates } = (req.body ?? {}) as { updates?: Record<string, string | null> };
      if (!updates || typeof updates !== "object") {
        res.status(400).json({ error: "Field 'updates' must be an object." });
        return;
      }

      const changed = await updateDecepticonCredentials(config.decepticonEnvFile, updates);

      // Hot-reload service secrets into live gateway config immediately
      const latest = parseEnvFile(config.decepticonEnvFile);
      config.decepticonEnvDetected = Object.keys(latest).length > 0;
      if (latest.NEO4J_PASSWORD) config.neo4jPassword = latest.NEO4J_PASSWORD;
      if (latest.LITELLM_MASTER_KEY) config.litellmMasterKey = latest.LITELLM_MASTER_KEY;
      if (latest.SANDBOX_TOKEN) config.sandboxToken = latest.SANDBOX_TOKEN;
      if (latest.DECEPTICON_QUANTUM_API_TOKEN) {
        config.decepticonApiKey = latest.DECEPTICON_QUANTUM_API_TOKEN;
      }

      const items = readCredentialsStatus(config.decepticonEnvFile, {
        NEO4J_PASSWORD: config.neo4jPassword,
        LITELLM_MASTER_KEY: config.litellmMasterKey,
        SANDBOX_TOKEN: config.sandboxToken,
        DECEPTICON_QUANTUM_API_TOKEN: config.decepticonApiKey,
      });

      void audit.record({
        actor: config.opUser,
        action: "credentials.update",
        target: changed.join(",") || "none",
        status: "ok",
      });
      res.json({ ok: true, changed, items });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : "Failed to save credentials",
      });
    }
  });

  app.post("/api/auth/credentials", async (req: Request, res: Response) => {
    try {
      const { currentPassword = "", newUsername, newPassword } = (req.body ?? {}) as {
        currentPassword?: string;
        newUsername?: string;
        newPassword?: string;
      };

      if (!auth.verifyCurrentPassword(String(currentPassword))) {
        res.status(401).json({ error: "Current password is incorrect." });
        return;
      }

      const nextUser = (newUsername?.trim() || config.opUser).trim();
      if (!/^[a-zA-Z0-9._-]{2,48}$/.test(nextUser)) {
        res.status(400).json({
          error: "Username must be 2–48 characters (letters, digits, dot, hyphen, underscore).",
        });
        return;
      }

      if (typeof newPassword !== "string" || newPassword.length < 8) {
        res.status(400).json({ error: "New password must be at least 8 characters long." });
        return;
      }

      await updateEnvFile(
        config.webEnvFile,
        { WEB_OP_USER: nextUser, WEB_OP_PASSWORD: newPassword },
        new Set(["WEB_OP_USER", "WEB_OP_PASSWORD"]),
      );

      config.opUser = nextUser;
      config.opPassword = newPassword;
      auth.issueSessionCookie(req, res, nextUser);

      void audit.record({
        actor: nextUser,
        action: "auth.credentials.update",
        target: nextUser,
        status: "ok",
      });
      res.json({ ok: true, user: nextUser });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : "Failed to update operator credentials",
      });
    }
  });

  app.post("/api/credentials/test", async (req: Request, res: Response) => {
    const { key, value, baseUrl } = (req.body ?? {}) as {
      key?: string;
      value?: string;
      baseUrl?: string;
    };
    if (!key || typeof key !== "string") {
      res.status(400).json({ error: "Field 'key' is required." });
      return;
    }
    const result = await testCredentialKey(config, key, value, baseUrl);
    res.json(result);
  });

  // ── ARTEX-style LLM Profile Cards & Live Model Discovery ──────
  app.get("/api/llm/profiles", async (_req: Request, res: Response) => {
    const data = await llmProfiles.list();
    res.json({ ...data, presets: Object.values(PROVIDER_PRESETS) });
  });

  app.post("/api/llm/profiles", async (req: Request, res: Response) => {
    try {
      const profile = await llmProfiles.create(req.body ?? {});
      void audit.record({
        actor: config.opUser,
        action: "llm.profile.create",
        target: `${profile.provider}/${profile.model}`,
        status: "ok",
      });
      res.status(201).json({ profile });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : "Failed to create profile" });
    }
  });

  app.put("/api/llm/profiles/:id", async (req: Request, res: Response) => {
    try {
      const profile = await llmProfiles.update(String(req.params.id), req.body ?? {});
      void audit.record({
        actor: config.opUser,
        action: "llm.profile.update",
        target: profile.name,
        status: "ok",
      });
      res.json({ profile });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : "Failed to update profile" });
    }
  });

  app.delete("/api/llm/profiles/:id", async (req: Request, res: Response) => {
    try {
      const profiles = await llmProfiles.remove(String(req.params.id));
      void audit.record({
        actor: config.opUser,
        action: "llm.profile.delete",
        target: String(req.params.id),
        status: "ok",
      });
      res.json({ profiles });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : "Failed to delete profile" });
    }
  });

  app.post("/api/llm/profiles/:id/activate", async (req: Request, res: Response) => {
    try {
      const profiles = await llmProfiles.activate(String(req.params.id));
      void audit.record({
        actor: config.opUser,
        action: "llm.profile.activate",
        target: String(req.params.id),
        status: "ok",
      });
      res.json({ profiles });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : "Failed to activate profile" });
    }
  });

  app.post("/api/llm/profiles/:id/test", async (req: Request, res: Response) => {
    try {
      const result = await llmProfiles.testProfile(String(req.params.id));
      res.json(result);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : "Failed to test profile" });
    }
  });

  app.post("/api/llm/reorder", async (req: Request, res: Response) => {
    try {
      const { orderedIds = [], decepticonProfile } = (req.body ?? {}) as {
        orderedIds?: string[];
        decepticonProfile?: string;
      };
      const profiles = await llmProfiles.reorderAndTier(orderedIds, decepticonProfile);
      res.json({ profiles });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : "Failed to save policy" });
    }
  });

  app.post("/api/llm/fetch-models", async (req: Request, res: Response) => {
    const result = await llmProfiles.fetchProviderModels(req.body ?? {});
    res.json(result);
  });

  // ── Token / Spend Metrics (LiteLLM) ───────────────────────────
  app.get("/api/metrics/spend", async (_req: Request, res: Response) => {
    const metrics = await litellm.getSpendMetrics(demoMode);
    res.json(metrics);
  });

  // ── Docker Stack Control & Live Logs (decepticon* only) ───────
  app.get("/api/docker/containers", async (_req: Request, res: Response) => {
    try {
      const data = await docker.listContainers();
      res.json({ ...data, job: docker.getJobState() });
    } catch (err) {
      res.status(502).json({
        available: false,
        composeFileExists: false,
        containers: [],
        job: docker.getJobState(),
        error: err instanceof Error ? err.message : "Docker API error",
      });
    }
  });

  app.get("/api/docker/containers/:name/logs", async (req: Request, res: Response) => {
    const name = String(req.params.name);
    const tail = Number.parseInt(String(req.query.tail ?? "200"), 10) || 200;
    try {
      const logs = await docker.getContainerLogs(name, tail);
      res.json({ name, logs });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : "Failed to read logs" });
    }
  });

  app.post("/api/docker/containers/:name/:action", async (req: Request, res: Response) => {
    const name = String(req.params.name);
    const action = String(req.params.action);
    if (action !== "start" && action !== "stop" && action !== "restart") {
      res.status(400).json({ error: "Action must be start, stop, or restart." });
      return;
    }
    try {
      const out = await docker.controlContainer(name, action);
      void audit.record({
        actor: config.opUser,
        action: `docker.container.${action}`,
        target: name,
        status: "ok",
      });
      res.json(out);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : "Container action failed" });
    }
  });

  app.post("/api/docker/stack/:action", async (req: Request, res: Response) => {
    const action = String(req.params.action);
    if (action !== "up" && action !== "down" && action !== "restart") {
      res.status(400).json({ error: "Stack action must be up, down, or restart." });
      return;
    }
    try {
      const job = await docker.runStackAction(action);
      void audit.record({
        actor: config.opUser,
        action: `docker.stack.${action}`,
        target: "decepticon",
        status: "ok",
      });
      res.json({ ok: true, job });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : "Stack action failed" });
    }
  });

  app.get("/api/docker/stack/job", (_req: Request, res: Response) => {
    res.json({ job: docker.getJobState() });
  });

  // ── Executive HTML / Print-to-PDF Report Export ───────────────
  app.get("/api/reports/export", async (req: Request, res: Response) => {
    const engagementSlug =
      typeof req.query.engagement === "string" && req.query.engagement.trim()
        ? req.query.engagement.trim()
        : undefined;

    const realEngs = await sandbox.listEngagements();
    const eng =
      realEngs.find((e) => e.slug === engagementSlug) ??
      (demoMode && (!engagementSlug || engagementSlug === "acme-corp")
        ? demo.getDemoEngagement()
        : null);

    const realFindings = await sandbox.listFindings(engagementSlug);
    const findings =
      demoMode && realFindings.length === 0 && (!engagementSlug || engagementSlug === "acme-corp")
        ? demo.getDemoFindings()
        : realFindings;

    const graph = demoMode
      ? demo.getAttackGraph()
      : await neo4j.fetchAttackGraph(engagementSlug).catch(() => null);

    const html = buildHtmlAssessmentReport({ engagement: eng, findings, graph });
    res.setHeader("Content-Type", "text/html; charset=utf-8");
    res.setHeader("Content-Security-Policy", "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'");
    if (req.query.download === "1") {
      const fname = `decepticon-report-${eng?.slug || "assessment"}.html`;
      res.setHeader("Content-Disposition", `attachment; filename="${fname}"`);
    }
    res.send(html);
  });

  app.get("/api/diagnostics", async (_req: Request, res: Response) => {
    const [rtProbe, sbProbe, kgProbe, llmProbe] = await Promise.all([
      runtime.probeHealth(),
      sandbox.probeHealth(),
      neo4j.probeHealth(),
      litellm.probeHealth(),
    ]);
    res.json({
      demoMode,
      decepticonEnvFile: config.decepticonEnvFile,
      decepticonEnvDetected: config.decepticonEnvDetected,
      hostWorkspaceRoot: config.hostWorkspaceRoot,
      containerWorkspaceRoot: config.containerWorkspaceRoot,
      authEnabled: Boolean(config.opPassword),
      services: {
        runtime: rtProbe,
        sandbox: sbProbe,
        neo4j: kgProbe,
        litellm: llmProbe,
      },
    });
  });

  // ── Assistants, Models & Bundles ──────────────────────────────
  app.get("/api/assistants", async (_req: Request, res: Response) => {
    const assistants = await runtime.listAssistants();
    const bundles = demoMode
      ? [
          { name: "standard", enabled: true, graphs: ["decepticon", "soundwave", "recon", "exploit"] },
          { name: "plugins", enabled: true, graphs: ["vulnresearch"] },
        ]
      : await runtime.listBundles();
    res.json({ assistants, bundles });
  });

  app.post("/api/bundles/:name/toggle", async (req: Request, res: Response) => {
    try {
      if (demoMode) {
        res.json({
          bundles: [
            { name: "standard", enabled: true, graphs: ["decepticon", "soundwave"] },
            { name: "plugins", enabled: Boolean(req.body?.enable), graphs: ["vulnresearch"] },
          ],
        });
        return;
      }
      const bundles = await runtime.toggleBundle(String(req.params.name), Boolean(req.body?.enable));
      res.json({ bundles });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : "Bundle toggle failed" });
    }
  });

  app.get("/api/models", async (_req: Request, res: Response) => {
    if (demoMode) {
      res.json({
        models: [
          { id: "claude-sonnet-4-6", provider: "anthropic" },
          { id: "claude-opus-4-6", provider: "anthropic" },
          { id: "gpt-5.4", provider: "openai" },
          { id: "gemini-2.5-pro", provider: "google" },
          { id: "deepseek-r1", provider: "deepseek" },
        ],
      });
      return;
    }
    const models = await litellm.listModels();
    res.json({ models });
  });

  // ── Engagements & RoE Scope ───────────────────────────────────
  app.get("/api/engagements", async (_req: Request, res: Response) => {
    const realList = await sandbox.listEngagements();
    if (demoMode) {
      const demoEng = demo.getDemoEngagement();
      const exists = realList.some((e) => e.slug === demoEng.slug);
      res.json({ engagements: exists ? realList : [demoEng, ...realList] });
      return;
    }
    res.json({ engagements: realList });
  });

  app.post("/api/roe/validate", async (req: Request, res: Response) => {
    const roe = req.body as RoEDocument;
    const result = await runtime.validateRoe(roe);
    res.json(result);
  });

  app.post("/api/engagements", async (req: Request, res: Response) => {
    try {
      const roe = req.body as RoEDocument;
      const created = await sandbox.provisionEngagementRoe(roe);
      void audit.record({
        actor: config.opUser,
        action: "engagement.create",
        target: created.slug,
        status: "ok",
      });
      res.status(201).json({ engagement: created });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : "Failed to create engagement" });
    }
  });

  // ── Findings Summary ──────────────────────────────────────────
  app.get("/api/findings", async (req: Request, res: Response) => {
    const engagement = typeof req.query.engagement === "string" ? req.query.engagement : undefined;
    const real = await sandbox.listFindings(engagement);
    if (demoMode && (!engagement || engagement === "acme-corp")) {
      const demoItems = demo.getDemoFindings();
      const merged = real.length > 0 ? real : demoItems;
      res.json({ findings: merged });
      return;
    }
    res.json({ findings: real });
  });

  // ── Workspace Files & Reports ─────────────────────────────────
  app.get("/api/engagements/:slug/files", async (req: Request, res: Response) => {
    const slug = String(req.params.slug);
    const dir = typeof req.query.dir === "string" ? req.query.dir : "";
    try {
      if (demoMode && slug === "acme-corp") {
        const real = await sandbox.listFiles(slug, dir).catch(() => []);
        res.json({ files: real.length > 0 ? real : demo.listDemoFiles(dir) });
        return;
      }
      const files = await sandbox.listFiles(slug, dir);
      res.json({ files });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : "Failed to list files" });
    }
  });

  app.get("/api/engagements/:slug/file", async (req: Request, res: Response) => {
    const slug = String(req.params.slug);
    const relPath = typeof req.query.path === "string" ? req.query.path : "";
    if (!relPath) {
      res.status(400).json({ error: "Query parameter 'path' is required." });
      return;
    }
    try {
      if (demoMode && slug === "acme-corp") {
        const real = await sandbox.readFile(slug, relPath).catch(() => null);
        res.json(real ?? demo.readDemoFile(relPath));
        return;
      }
      const file = await sandbox.readFile(slug, relPath);
      res.json(file);
    } catch (err) {
      res.status(404).json({ error: err instanceof Error ? err.message : "Failed to read file" });
    }
  });

  // ── Threads & Streaming Runs ──────────────────────────────────
  app.get("/api/threads", async (req: Request, res: Response) => {
    const engagement = typeof req.query.engagement === "string" ? req.query.engagement : undefined;
    try {
      if (demoMode) {
        res.json({ threads: demo.listThreads() });
        return;
      }
      const threads = await runtime.listThreads(engagement);
      res.json({ threads });
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : "Runtime unreachable",
        threads: [],
      });
    }
  });

  app.post("/api/threads", async (req: Request, res: Response) => {
    const { assistantId = "decepticon", engagement, workspacePath, title = "New Operation" } =
      (req.body ?? {}) as {
        assistantId?: string;
        engagement?: string;
        workspacePath?: string;
        title?: string;
      };
    try {
      if (demoMode) {
        const thread = demo.createThread(assistantId, engagement, title);
        res.status(201).json({ thread });
        return;
      }
      const thread = await runtime.createThread({ assistantId, engagement, workspacePath, title });
      res.status(201).json({ thread });
    } catch (err) {
      res.status(502).json({ error: err instanceof Error ? err.message : "Failed to create thread" });
    }
  });

  app.get("/api/threads/:threadId/history", async (req: Request, res: Response) => {
    const threadId = String(req.params.threadId);
    try {
      if (demoMode || threadId.startsWith("demo-")) {
        res.json({ ...demo.getThreadHistory(threadId), activeQuestion: null, messageCount: 0 });
        return;
      }
      const history = await runtime.getThreadHistory(threadId);
      res.json(history);
    } catch (err) {
      res.status(502).json({ error: err instanceof Error ? err.message : "Failed to load history" });
    }
  });

  app.post("/api/threads/:threadId/stream", async (req: Request, res: Response) => {
    const threadId = String(req.params.threadId);
    const {
      assistantId = "decepticon",
      message,
      resumeValue,
      engagement,
      workspacePath,
      workflowId,
      modelOverride,
      initialMessageCount,
    } = (req.body ?? {}) as {
      assistantId?: string;
      message?: string;
      resumeValue?: unknown;
      engagement?: string;
      workspacePath?: string;
      workflowId?: string;
      modelOverride?: string | null;
      initialMessageCount?: number;
    };

    res.setHeader("Content-Type", "text/event-stream; charset=utf-8");
    res.setHeader("Cache-Control", "no-cache, no-transform");
    res.setHeader("Connection", "keep-alive");
    res.setHeader("X-Accel-Buffering", "no");
    res.flushHeaders();

    const sendSse = (event: string, payload: unknown) => {
      if (res.writableEnded) return;
      res.write(`event: ${event}\ndata: ${JSON.stringify(payload)}\n\n`);
    };

    // Abort previous active stream on same thread if any
    activeRuns.get(threadId)?.abortController.abort();
    const abortController = new AbortController();
    const runRecord: ActiveRunRecord = {
      threadId,
      runId: null,
      demo: demoMode || threadId.startsWith("demo-"),
      abortController,
    };
    activeRuns.set(threadId, runRecord);

    res.on("close", () => {
      if (!res.writableEnded) {
        abortController.abort();
      }
    });

    try {
      if (runRecord.demo) {
        await demo.streamDemoRun({
          threadId,
          assistantId,
          message,
          resumeValue,
          signal: abortController.signal,
          onRunId: (rid) => {
            runRecord.runId = rid;
            sendSse("run", { runId: rid });
          },
          onDelta: (delta) => sendSse("ai_delta", { delta }),
          onEvent: (ev) => {
            if (ev.type === "ask_user_question") {
              notifier.notifyEvent(
                "onQuestion",
                `Operator Decision Needed (${engagement || assistantId})`,
                ev.content,
              );
            } else if (ev.type === "budget" && ev.budget && ev.budget.pct >= 80) {
              notifier.notifyEvent("onBudget", "Budget Warning", ev.content);
            } else if (ev.type === "error") {
              notifier.notifyEvent("onError", `Run Error (${assistantId})`, ev.content);
            }
            sendSse("agent_event", ev);
          },
        });
      } else {
        await runtime.streamRun({
          threadId,
          assistantId,
          message,
          resumeValue,
          engagement,
          workspacePath,
          workflowId,
          modelOverride,
          initialMessageCount,
          signal: abortController.signal,
          onRunId: (rid) => {
            runRecord.runId = rid;
            sendSse("run", { runId: rid });
          },
          onDelta: (delta) => sendSse("ai_delta", { delta }),
          onEvent: (ev) => {
            if (ev.type === "ask_user_question") {
              notifier.notifyEvent(
                "onQuestion",
                `Operator Decision Needed (${engagement || assistantId})`,
                ev.content,
              );
            } else if (ev.type === "budget" && ev.budget && ev.budget.pct >= 80) {
              notifier.notifyEvent("onBudget", "Budget Warning", ev.content);
            } else if (ev.type === "error") {
              notifier.notifyEvent("onError", `Run Error (${assistantId})`, ev.content);
            }
            sendSse("agent_event", ev);
          },
        });
      }
      sendSse("done", { ok: true });
      notifier.notifyEvent(
        "onRunDone",
        `Run Finished (${assistantId})`,
        `Thread ${threadId.slice(0, 10)} completed (${engagement || "unscoped"}).`,
      );
      void audit.record({
        actor: config.opUser,
        action: "thread.run",
        target: `${assistantId}:${threadId.slice(0, 10)}`,
        status: "ok",
      });
    } catch (err) {
      if (!abortController.signal.aborted) {
        sendSse("agent_event", {
          id: `err-${Date.now()}`,
          type: "error",
          content: err instanceof Error ? err.message : "Stream failed",
          timestamp: Date.now(),
          status: "error",
        });
      }
      sendSse("done", { ok: false });
    } finally {
      if (activeRuns.get(threadId) === runRecord) {
        activeRuns.delete(threadId);
      }
      if (!res.writableEnded) {
        res.end();
      }
    }
  });

  app.post("/api/threads/:threadId/cancel", async (req: Request, res: Response) => {
    const threadId = String(req.params.threadId);
    const action = req.body?.action === "rollback" ? "rollback" : "interrupt";
    const record = activeRuns.get(threadId);
    const runId = (req.body?.runId as string | undefined) || record?.runId;

    try {
      if (record?.demo || demoMode) {
        record?.abortController.abort();
        activeRuns.delete(threadId);
        res.json({ ok: true, action });
        return;
      }
      if (runId) {
        await runtime.cancelRun(threadId, runId, action);
      }
      record?.abortController.abort();
      activeRuns.delete(threadId);
      res.json({ ok: true, action });
    } catch (err) {
      record?.abortController.abort();
      res.status(502).json({ error: err instanceof Error ? err.message : "Cancel failed" });
    }
  });

  // ── Neo4j Attack Graph ────────────────────────────────────────
  app.get("/api/graph", async (req: Request, res: Response) => {
    const engagement = typeof req.query.engagement === "string" ? req.query.engagement : undefined;
    try {
      if (demoMode) {
        res.json(demo.getAttackGraph());
        return;
      }
      const graph = await neo4j.fetchAttackGraph(engagement);
      res.json(graph);
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : "Neo4j query failed",
        nodes: [],
        edges: [],
        stats: { totalNodes: 0, totalEdges: 0, byKind: {}, bySeverity: {} },
      });
    }
  });

  // ── Kali Sandbox Tmux Inspector & Console ─────────────────────
  app.get("/api/sandbox/sessions", async (_req: Request, res: Response) => {
    try {
      if (demoMode) {
        res.json({ sessions: demo.listTmuxSessions() });
        return;
      }
      const sessions = await sandbox.listTmuxSessions();
      res.json({ sessions });
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : "Sandbox unreachable",
        sessions: [],
      });
    }
  });

  app.get("/api/sandbox/sessions/:name/capture", async (req: Request, res: Response) => {
    const name = String(req.params.name);
    const lines = Number.parseInt(String(req.query.lines ?? "180"), 10) || 180;
    try {
      if (demoMode) {
        res.json({ session: name, output: demo.captureTmux(name) });
        return;
      }
      const output = await sandbox.captureTmuxPane(name, lines);
      res.json({ session: name, output });
    } catch (err) {
      res.status(502).json({ error: err instanceof Error ? err.message : "Capture failed" });
    }
  });

  app.post("/api/sandbox/sessions/:name/exec", async (req: Request, res: Response) => {
    const name = String(req.params.name);
    const { command = "", isInput = false, engagement } = (req.body ?? {}) as {
      command?: string;
      isInput?: boolean;
      engagement?: string;
    };
    try {
      if (demoMode) {
        const output = demo.execTmux(name, command);
        res.json({ output, background: false });
        return;
      }
      const result = await sandbox.executeTmuxCommand({
        session: name,
        command,
        isInput,
        engagement,
      });
      res.json(result);
    } catch (err) {
      res.status(502).json({ error: err instanceof Error ? err.message : "Tmux command failed" });
    }
  });

  app.delete("/api/sandbox/sessions/:name", async (req: Request, res: Response) => {
    const name = String(req.params.name);
    const engagement = typeof req.query.engagement === "string" ? req.query.engagement : undefined;
    try {
      if (!demoMode) {
        await sandbox.killTmuxSession(name, engagement);
      }
      res.json({ ok: true });
    } catch (err) {
      res.status(502).json({ error: err instanceof Error ? err.message : "Kill session failed" });
    }
  });

  // ── Notifications (Telegram / Discord) & Audit Log ────────────
  app.get("/api/notifications", async (_req: Request, res: Response) => {
    const settings = await notifier.getPublicSettings();
    res.json({ settings });
  });

  app.post("/api/notifications", async (req: Request, res: Response) => {
    try {
      const settings = await notifier.updateSettings(req.body ?? {});
      void audit.record({ actor: config.opUser, action: "notifications.update", status: "ok" });
      res.json({ ok: true, settings });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : "Invalid settings" });
    }
  });

  app.post("/api/notifications/test", async (_req: Request, res: Response) => {
    const result = await notifier.sendTest();
    void audit.record({
      actor: config.opUser,
      action: "notifications.test",
      status: result.ok ? "ok" : "error",
    });
    res.json(result);
  });

  app.get("/api/audit", async (req: Request, res: Response) => {
    const limit = Math.min(Number.parseInt(String(req.query.limit ?? "150"), 10) || 150, 500);
    const filter = typeof req.query.action === "string" ? req.query.action : undefined;
    const entries = await audit.list(limit, filter);
    res.json({ entries });
  });

  // ── Engagement Full Archive Export (.tar.gz) ──────────────────
  app.get("/api/engagements/:slug/archive", async (req: Request, res: Response) => {
    const slug = String(req.params.slug);
    try {
      const engDir = sandbox.resolveEngagementHostDir(slug);
      if (!fs.existsSync(engDir)) {
        res.status(404).json({ error: `Engagement directory "${slug}" not found on disk.` });
        return;
      }
      res.setHeader("Content-Type", "application/gzip");
      res.setHeader("Content-Disposition", `attachment; filename="decepticon-${slug}.tar.gz"`);
      const tar = spawn("tar", ["-czf", "-", "-C", path.dirname(engDir), path.basename(engDir)]);
      tar.stdout.pipe(res);
      tar.on("error", () => {
        if (!res.headersSent) res.status(500).json({ error: "tar binary unavailable" });
      });
      void audit.record({ actor: config.opUser, action: "engagement.archive", target: slug, status: "ok" });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : "Archive failed" });
    }
  });

  // ── Kali Sandbox Extra Controls (Create Session / Signal) ─────
  app.post("/api/sandbox/sessions", async (req: Request, res: Response) => {
    const { name = "ops", engagement } = (req.body ?? {}) as { name?: string; engagement?: string };
    try {
      if (!demoMode) {
        await sandbox.createTmuxSession(name, engagement);
      }
      void audit.record({ actor: config.opUser, action: "sandbox.session.create", target: name, status: "ok" });
      res.status(201).json({ ok: true, name });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : "Failed to create session" });
    }
  });

  app.post("/api/sandbox/sessions/:name/signal", async (req: Request, res: Response) => {
    const name = String(req.params.name);
    const sig = req.body?.signal === "C-d" ? "C-d" : req.body?.signal === "C-l" ? "C-l" : "C-c";
    try {
      if (!demoMode) {
        await sandbox.sendTmuxSignal(name, sig);
      }
      void audit.record({ actor: config.opUser, action: `sandbox.signal.${sig}`, target: name, status: "ok" });
      res.json({ ok: true });
    } catch (err) {
      res.status(502).json({ error: err instanceof Error ? err.message : "Signal failed" });
    }
  });

  // ── Production Static SPA Serving ─────────────────────────────
  const clientDist = path.resolve(process.cwd(), "dist", "client");
  if (fs.existsSync(clientDist)) {
    app.use(express.static(clientDist));
    app.get("*", (req: Request, res: Response, next) => {
      if (req.path.startsWith("/api/")) {
        next();
        return;
      }
      res.sendFile(path.join(clientDist, "index.html"));
    });
  }

  return {
    app,
    sandbox,
    demo,
    isDemoMode: () => demoMode,
  };
}

export function createApp(config: AppConfig): Express {
  return createAppBundle(config).app;
}
