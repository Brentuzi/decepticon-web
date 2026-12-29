import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import request from "supertest";
import { afterEach, describe, expect, it } from "vitest";
import { createApp } from "../src/server/app.js";
import { loadConfig } from "../src/server/config.js";
import {
  isAllowedDecepticonContainer,
  parseDockerLogsBuffer,
} from "../src/server/dockerClient.js";
import { classifyNodeLayer, summarizeAttackGraph } from "../src/server/neo4jClient.js";
import { deriveOpplan } from "../src/shared/opplan.js";
import { buildCanonicalRoe, validateRoeDocument } from "../src/shared/roe.js";

const tempDirs: string[] = [];

async function makeTempWorkspace(): Promise<string> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "decepticon-web-test-"));
  tempDirs.push(dir);
  return dir;
}

afterEach(async () => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!;
    await fs.rm(dir, { recursive: true, force: true });
  }
});

describe("Security fail-safe & configuration", () => {
  it("refuses binding to 0.0.0.0 when WEB_OP_PASSWORD is missing", () => {
    expect(() =>
      loadConfig({
        WEB_HOST: "0.0.0.0",
        WEB_OP_PASSWORD: "",
      }),
    ).toThrow(/SECURITY FAIL-SAFE/i);
  });

  it("allows binding to 0.0.0.0 when WEB_OP_PASSWORD is set", () => {
    const cfg = loadConfig({
      WEB_HOST: "0.0.0.0",
      WEB_OP_PASSWORD: "StrongPassword123!",
    });
    expect(cfg.host).toBe("0.0.0.0");
    expect(cfg.opPassword).toBe("StrongPassword123!");
  });
  it("auto-reads fallback secrets from DECEPTICON_ENV_FILE", async () => {
    const dir = await makeTempWorkspace();
    const envFile = path.join(dir, ".env");
    await fs.writeFile(
      envFile,
      'NEO4J_PASSWORD="auto-neo4j-secret"\nLITELLM_MASTER_KEY=sk-auto-litellm\n',
      "utf-8",
    );
    const cfg = loadConfig({
      WEB_HOST: "127.0.0.1",
      DECEPTICON_ENV_FILE: envFile,
    });
    expect(cfg.decepticonEnvDetected).toBe(true);
    expect(cfg.neo4jPassword).toBe("auto-neo4j-secret");
    expect(cfg.litellmMasterKey).toBe("sk-auto-litellm");
  });
});

describe("Canonical Decepticon RoE builder & validator", () => {
  it("builds valid plan/roe.json with synced machine_enforcement", () => {
    const roe = buildCanonicalRoe({
      engagementName: "ACME Red Team 2026",
      client: "ACME Security",
      startDate: "2026-12-29",
      endDate: "2027-01-05",
      engagementType: "external",
      testingWindow: "00:00-23:59 UTC",
      authorizationReference: "SIGNED-SOW-42",
      inScope: [{ target: "10.20.30.0/24", type: "cidr" }],
      outOfScope: [{ target: "10.20.30.1", type: "host" }],
    });

    expect(roe.engagement_name).toBe("acme-red-team-2026");
    expect(roe.machine_enforcement.in_scope).toEqual(["10.20.30.0/24"]);

    const res = validateRoeDocument(roe);
    expect(res.valid).toBe(true);
    expect(res.targets).toEqual(["10.20.30.0/24"]);
  });

  it("rejects RoE missing machine_enforcement targets", () => {
    const invalid = {
      engagement_name: "test",
      client: "Client",
      start_date: "2026-01-01",
      end_date: "2026-01-02",
      engagement_type: "external",
      testing_window: "all",
      authorization_reference: "REF-1",
      in_scope: [{ target: "127.0.0.1", type: "host" }],
      machine_enforcement: { in_scope: [] },
    };
    const res = validateRoeDocument(invalid);
    expect(res.valid).toBe(false);
  });
});

describe("OPPLAN streaming reducer & Neo4j classifier", () => {
  it("derives OPPLAN state from list_objectives, add_objective, and update_objective", () => {
    const state = deriveOpplan([
      {
        id: "1",
        type: "tool_result",
        toolName: "list_objectives",
        content: [
          "OPPLAN: acme",
          "| ID | Phase | Title | Status | Priority |",
          "|---|---|---|---|---|",
          "| OBJ-001 | recon | Scan subnet | pending | 1 |",
        ].join("\n"),
        timestamp: 1,
      },
      {
        id: "2",
        type: "tool_result",
        toolName: "add_objective",
        toolArgs: { title: "Exploit SSRF", phase: "exploit", priority: 1 },
        content: "Created OBJ-002",
        timestamp: 2,
      },
      {
        id: "3",
        type: "tool_result",
        toolName: "update_objective",
        toolArgs: { objective_id: "OBJ-001", status: "completed", owner: "recon" },
        content: "Updated",
        timestamp: 3,
      },
    ]);

    expect(state).not.toBeNull();
    expect(state?.objectives).toHaveLength(2);
    expect(state?.objectives[0].status).toBe("completed");
    expect(state?.objectives[0].owner).toBe("recon");
    expect(state?.objectives[1].id).toBe("OBJ-002");
  });

  it("classifies Neo4j AD and vulnerability nodes accurately", () => {
    expect(classifyNodeLayer("ADUser")).toBe("ad");
    expect(classifyNodeLayer("Vulnerability")).toBe("vulnerability");
    const summary = summarizeAttackGraph(
      [
        {
          id: "1",
          kind: "Vulnerability",
          layer: "vulnerability",
          label: "SSRF",
          severity: "critical",
          props: {},
        },
      ],
      [],
    );
    expect(summary.stats.bySeverity.critical).toBe(1);
  });
  it("strictly scopes Docker control to decepticon* containers and demultiplexes logs", () => {
    expect(isAllowedDecepticonContainer("decepticon-langgraph")).toBe(true);
    expect(isAllowedDecepticonContainer("/decepticon-litellm")).toBe(true);
    expect(isAllowedDecepticonContainer("artex-artex-1")).toBe(false);
    expect(isAllowedDecepticonContainer("postgres")).toBe(false);

    const payload = Buffer.from("\u001b[32mINFO\u001b[0m started\n", "utf-8");
    const frame = Buffer.alloc(8 + payload.length);
    frame[0] = 1; // stdout
    frame.writeUInt32BE(payload.length, 4);
    payload.copy(frame, 8);
    expect(parseDockerLogsBuffer(frame)).toBe("INFO started\n");
  });
});

describe("Express Gateway API, Auth, RoE Provisioning & Demo Stream", () => {
  it("enforces operator authentication and serves protected APIs after login", async () => {
    const wsDir = await makeTempWorkspace();
    const cfg = loadConfig({
      WEB_HOST: "0.0.0.0",
      WEB_OP_USER: "admin",
      WEB_OP_PASSWORD: "secret-password",
      WEB_DEMO_MODE: "1",
      DECEPTICON_HOST_WORKSPACE: wsDir,
      DECEPTICON_ENV_FILE: path.join(wsDir, "decepticon.env"),
      WEB_ENV_FILE: path.join(wsDir, "web.env"),
    });
    const app = createApp(cfg);

    // Unauthenticated call rejected
    const unauth = await request(app).get("/api/health");
    expect(unauth.status).toBe(401);

    // Bad password rejected
    const badLogin = await request(app)
      .post("/api/auth/login")
      .send({ username: "admin", password: "wrong" });
    expect(badLogin.status).toBe(401);

    // Valid login sets HttpOnly session cookie
    const agent = request.agent(app);
    const okLogin = await agent
      .post("/api/auth/login")
      .send({ username: "admin", password: "secret-password" });
    expect(okLogin.status).toBe(200);
    expect(okLogin.headers["set-cookie"]?.[0]).toContain("HttpOnly");

    // Health and Demo Graph work with cookie
    const health = await agent.get("/api/health");
    expect(health.status).toBe(200);
    expect(health.body.demoMode).toBe(true);

    const graph = await agent.get("/api/graph");
    expect(graph.status).toBe(200);
    expect(graph.body.nodes.length).toBeGreaterThan(5);

    const findingsRes = await agent.get("/api/findings");
    expect(findingsRes.status).toBe(200);
    expect(findingsRes.body.findings.length).toBeGreaterThanOrEqual(2);

    // Save LLM & service credentials via Web UI API and verify masking
    const credsSave = await agent.post("/api/credentials").send({
      updates: {
        ANTHROPIC_API_KEY: "sk-ant-api03-secret1234567890",
        NEO4J_PASSWORD: "new-neo4j-password",
      },
    });
    expect(credsSave.status).toBe(200);
    expect(credsSave.body.changed).toContain("ANTHROPIC_API_KEY");
    const antItem = credsSave.body.items.find(
      (i: { key: string }) => i.key === "ANTHROPIC_API_KEY",
    );
    expect(antItem.configured).toBe(true);
    expect(antItem.masked).not.toContain("secret1234567890");
    expect(antItem.masked).toContain("••••");

    // Update operator username & password via Web UI API
    const authUpd = await agent.post("/api/auth/credentials").send({
      currentPassword: "secret-password",
      newUsername: "alex-admin",
      newPassword: "NewStrongPassword99!",
    });
    expect(authUpd.status).toBe(200);
    expect(authUpd.body.user).toBe("alex-admin");
    expect(cfg.opUser).toBe("alex-admin");
    expect(cfg.opPassword).toBe("NewStrongPassword99!");

    // Provisioning a new engagement writes plan/roe.json once and refuses overwrite
    const roe = buildCanonicalRoe({
      engagementName: "lab-target",
      client: "Lab",
      startDate: "2026-12-29",
      endDate: "2026-12-30",
      engagementType: "internal",
      testingWindow: "24/7",
      authorizationReference: "LAB-01",
      inScope: [{ target: "192.168.56.10", type: "host" }],
    });

    const created = await agent.post("/api/engagements").send(roe);
    expect(created.status).toBe(201);
    expect(created.body.engagement.hasRoe).toBe(true);

    const duplicate = await agent.post("/api/engagements").send(roe);
    expect(duplicate.status).toBe(400);

    // Diagnostics endpoint & security headers
    const diag = await agent.get("/api/diagnostics");
    expect(diag.status).toBe(200);
    expect(diag.headers["x-frame-options"]).toBe("DENY");
    expect(diag.headers["x-content-type-options"]).toBe("nosniff");
    expect(diag.body.authEnabled).toBe(true);

    // Spend metrics & HTML/PDF report export
    const spend = await agent.get("/api/metrics/spend");
    expect(spend.status).toBe(200);
    expect(spend.body.totalTokens).toBeGreaterThan(0);

    const htmlReport = await agent.get("/api/reports/export?engagement=acme-corp");
    expect(htmlReport.status).toBe(200);
    expect(htmlReport.headers["content-type"]).toContain("text/html");
    expect(htmlReport.text).toContain("Security Assessment Report");
    expect(htmlReport.text).toContain("FIND-001");
    expect(htmlReport.text).toContain("window.print()");

    // Test placeholder credential rejection
    const badKeyTest = await agent
      .post("/api/credentials/test")
      .send({ key: "OPENAI_API_KEY", value: "your-openai-key-here" });
    expect(badKeyTest.status).toBe(200);
    expect(badKeyTest.body.ok).toBe(false);

    // ARTEX-style LLM Profile Cards CRUD + activation + fallback sync
    const p1 = await agent.post("/api/llm/profiles").send({
      name: "Claude Primary",
      provider: "anthropic",
      model: "claude-sonnet-4-6",
      apiKey: "sk-ant-primary-998877",
      effort: "high",
      setActive: true,
    });
    expect(p1.status).toBe(201);
    expect(p1.body.profile.active).toBe(true);
    expect(p1.body.profile.apiKeyHint).toBe("...8877");

    const p2 = await agent.post("/api/llm/profiles").send({
      name: "DeepSeek Backup",
      provider: "deepseek",
      model: "deepseek-reasoner",
      apiKey: "sk-ds-backup-4455",
      effort: "medium",
    });
    expect(p2.status).toBe(201);
    expect(p2.body.profile.active).toBe(false);

    const act = await agent.post(`/api/llm/profiles/${p2.body.profile.id}/activate`);
    expect(act.status).toBe(200);
    const activeAfter = act.body.profiles.find((p: { active: boolean }) => p.active);
    expect(activeAfter.id).toBe(p2.body.profile.id);

    const envRaw = await fs.readFile(path.join(wsDir, "decepticon.env"), "utf-8");
    expect(envRaw).toContain("DEEPSEEK_API_KEY=sk-ds-backup-4455");
    expect(envRaw).toContain("DECEPTICON_LLM__FALLBACK_MODELS=");

    // Demo SSE stream emits run metadata and agent events
    const streamRes = await agent
      .post("/api/threads/demo-thread-001/stream")
      .send({ assistantId: "decepticon", message: "Run demo recon" });
    expect(streamRes.status).toBe(200);
    expect(streamRes.text).toContain("event: agent_event");
    expect(streamRes.text).toContain("ask_user_question");

    // CSRF Origin guard rejects cross-origin mutations
    const csrfRes = await agent
      .post("/api/mode")
      .set("Origin", "https://evil.example.com")
      .send({ demo: false });
    expect(csrfRes.status).toBe(403);

    // Notifications validation & masking
    const badDiscord = await agent
      .post("/api/notifications")
      .send({ discordWebhookUrl: "https://evil.example.com/hook" });
    expect(badDiscord.status).toBe(400);

    const savedNotif = await agent.post("/api/notifications").send({
      enabled: true,
      telegramBotToken: "123456:SECRET_TELEGRAM_TOKEN",
      telegramChatId: "-100999888",
      discordWebhookUrl: "https://discord.com/api/webhooks/12345/abcdef12345",
      events: { onQuestion: true, onBudget: false },
    });
    expect(savedNotif.status).toBe(200);
    expect(savedNotif.body.settings.telegramConfigured).toBe(true);
    expect(savedNotif.body.settings.telegramTokenHint).not.toContain("SECRET_TELEGRAM_TOKEN");
    expect(savedNotif.body.settings.discordConfigured).toBe(true);

    // Audit log recorded previous operator mutations
    const auditRes = await agent.get("/api/audit?limit=50");
    expect(auditRes.status).toBe(200);
    const actions = (auditRes.body.entries as Array<{ action: string }>).map((e) => e.action);
    expect(actions).toContain("credentials.update");
    expect(actions).toContain("engagement.create");
    expect(actions).toContain("notifications.update");

    // Engagement archive returns gzip tar stream for real workspace dir
    const archiveRes = await agent.get("/api/engagements/lab-target/archive");
    expect(archiveRes.status).toBe(200);
    expect(archiveRes.headers["content-type"]).toContain("application/gzip");
    expect(archiveRes.headers["content-disposition"]).toContain("decepticon-lab-target.tar.gz");
  }, 15000);
});
