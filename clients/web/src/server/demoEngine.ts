import type {
  AgentEvent,
  AttackGraphData,
  EngagementSummary,
  FindingItem,
  GraphEdge,
  GraphNode,
  ThreadSummary,
  TmuxSessionInfo,
  WorkspaceFileEntry,
} from "../shared/types.js";
import { classifyNodeLayer, summarizeAttackGraph } from "./neo4jClient.js";

export class DemoEngine {
  private threads = new Map<
    string,
    {
      summary: ThreadSummary;
      events: AgentEvent[];
      pendingQuestion: boolean;
    }
  >();

  private tmuxLogs = new Map<string, string>([
    [
      "main",
      [
        "┌──(kali㉿decepticon-sandbox)-[/workspace/acme-corp]",
        "└─$ nmap -sV -sC -p 22,80,443,8080,9000 10.10.24.15",
        "Starting Nmap 7.95 ( https://nmap.org )",
        "Nmap scan report for gateway.acme.internal (10.10.24.15)",
        "PORT     STATE SERVICE VERSION",
        "22/tcp   open  ssh     OpenSSH 9.6p1 Ubuntu",
        "80/tcp   open  http    nginx 1.25.4",
        "443/tcp  open  ssl/http nginx 1.25.4",
        "8080/tcp open  http    FastAPI / Uvicorn (AI Agent Preview API)",
        "9000/tcp open  http    MinIO Object Storage",
        "",
        "┌──(kali㉿decepticon-sandbox)-[/workspace/acme-corp]",
        "└─$ curl -s http://10.10.24.15:8080/openapi.json | jq '.paths | keys'",
        '[',
        '  "/api/v1/preview/fetch",',
        '  "/api/v1/health",',
        '  "/api/v1/admin/tokens"',
        ']',
      ].join("\n"),
    ],
    [
      "sliver-c2",
      [
        "sliver > jobs",
        " ID   Name   Protocol   Port ",
        "==== ====== ========== ======",
        " 1    mtls   mtls       8888 ",
        "",
        "sliver > sessions",
        " ID         Transport   Remote Address      Hostname             Username   Operating System ",
        "========== =========== =================== ==================== ========== ==================",
        " 7f3a91c2   mtls        10.10.24.15:49218   gateway-worker-02    svc-ai     linux/amd64",
      ].join("\n"),
    ],
  ]);

  constructor() {
    const seedId = "demo-thread-001";
    const summary: ThreadSummary = {
      threadId: seedId,
      assistantId: "decepticon",
      engagement: "acme-corp",
      title: "External & AI Gateway Assessment (Demo)",
      updatedAt: new Date().toISOString(),
      status: "idle",
    };
    this.threads.set(seedId, {
      summary,
      pendingQuestion: false,
      events: [
        {
          id: "demo-init-1",
          type: "system",
          content:
            "DEMO SANDBOX ACTIVE — simulating live Decepticon orchestrator, Neo4j Attack Graph, and Kali tmux sessions. Switch to LIVE in the header when connected to your Decepticon Docker stack.",
          timestamp: Date.now() - 60000,
        },
      ],
    });
  }

  getDemoEngagement(): EngagementSummary {
    return {
      slug: "acme-corp",
      workspacePath: "/workspace/acme-corp",
      hasRoe: true,
      targets: ["10.10.24.0/24", "gateway.acme.internal"],
      planningDocs: ["threat-profile.json", "conops.json", "deconfliction.json"],
      findingsCount: 2,
      roe: {
        engagement_name: "acme-corp",
        client: "ACME Corp Security Team (Demo)",
        start_date: "2026-12-28",
        end_date: "2027-01-04",
        engagement_type: "hybrid",
        testing_window: "00:00-23:59 UTC",
        in_scope: [
          { target: "10.10.24.0/24", type: "cidr", notes: "Staging DMZ & AI gateway subnet" },
          { target: "gateway.acme.internal", type: "domain", notes: "AI Agent API ingress" },
        ],
        out_of_scope: [{ target: "10.10.24.254", type: "host", notes: "Core firewall management" }],
        authorization_reference: "DEMO-ROE-2026-ACME-01",
        machine_enforcement: {
          in_scope: ["10.10.24.0/24", "gateway.acme.internal"],
          out_of_scope: ["10.10.24.254"],
        },
      },
    };
  }

  listThreads(): ThreadSummary[] {
    return Array.from(this.threads.values())
      .map((t) => t.summary)
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }

  createThread(assistantId: string, engagement: string | undefined, title: string): ThreadSummary {
    const threadId = `demo-${Date.now().toString(36)}`;
    const summary: ThreadSummary = {
      threadId,
      assistantId,
      engagement: engagement || "acme-corp",
      title: title.slice(0, 80) || "New Demo Operation",
      updatedAt: new Date().toISOString(),
      status: "idle",
    };
    this.threads.set(threadId, { summary, events: [], pendingQuestion: false });
    return summary;
  }

  getThreadHistory(threadId: string): { events: AgentEvent[] } {
    return { events: this.threads.get(threadId)?.events ?? [] };
  }

  listTmuxSessions(): TmuxSessionInfo[] {
    return [
      { name: "main", windows: 1, attached: true, created: new Date(Date.now() - 1800_000).toISOString() },
      { name: "sliver-c2", windows: 2, attached: false, created: new Date(Date.now() - 900_000).toISOString() },
    ];
  }

  captureTmux(session: string): string {
    return this.tmuxLogs.get(session) ?? `[demo tmux session '${session}' empty]`;
  }

  execTmux(session: string, command: string): string {
    const current = this.tmuxLogs.get(session) ?? "";
    const simulatedOut =
      command.trim() === "whoami"
        ? "kali"
        : command.trim() === "id"
          ? "uid=1000(kali) gid=1000(kali) groups=1000(kali),27(sudo)"
          : `[demo sandbox executed]: ${command}`;
    const updated = `${current}\n\n┌──(kali㉿decepticon-sandbox)-[/workspace/acme-corp]\n└─$ ${command}\n${simulatedOut}`;
    this.tmuxLogs.set(session, updated);
    return simulatedOut;
  }

  listDemoFiles(relDir = ""): WorkspaceFileEntry[] {
    const clean = relDir.replace(/^\/+|\/+$/g, "");
    if (!clean) {
      return [
        { path: "findings", name: "findings", type: "dir" },
        { path: "plan", name: "plan", type: "dir" },
        { path: "report", name: "report", type: "dir" },
        { path: "OPPLAN.md", name: "OPPLAN.md", type: "file", size: 842 },
      ];
    }
    if (clean === "findings") {
      return [
        { path: "findings/FIND-001-ssrf-imds.md", name: "FIND-001-ssrf-imds.md", type: "file", size: 1940 },
        { path: "findings/FIND-002-minio-creds.md", name: "FIND-002-minio-creds.md", type: "file", size: 1420 },
      ];
    }
    if (clean === "plan") {
      return [
        { path: "plan/roe.json", name: "roe.json", type: "file", size: 710 },
        { path: "plan/threat-profile.json", name: "threat-profile.json", type: "file", size: 512 },
      ];
    }
    if (clean === "report") {
      return [
        { path: "report/executive-summary.md", name: "executive-summary.md", type: "file", size: 2150 },
      ];
    }
    return [];
  }

  readDemoFile(relPath: string): { path: string; content: string } {
    if (relPath === "findings/FIND-001-ssrf-imds.md") {
      return {
        path: relPath,
        content: `# FIND-001: Unauthenticated SSRF in AI Preview Endpoint Leading to Cloud IAM Credential Theft

- **Severity:** CRITICAL (CVSS 9.3)
- **Status:** Independently Verified (\`finding_verifier\`)
- **Affected Asset:** \`http://10.10.24.15:8080/api/v1/preview/fetch\`

## Summary
The FastAPI preview service accepts arbitrary URLs in \`POST /api/v1/preview/fetch\` without egress filtering or IMDSv2 hop restrictions. Using DNS/IP bypass, the \`exploit\` specialist extracted temporary IAM credentials for role \`acme-ai-worker-prod\`.

## Reproduction Proof
\`\`\`bash
curl -s -X POST http://10.10.24.15:8080/api/v1/preview/fetch \\
  -H "Content-Type: application/json" \\
  -d '{"url":"http://169.254.169.254/latest/meta-data/iam/security-credentials/acme-ai-worker-prod"}'
\`\`\`

## Remediation
1. Enforce IMDSv2 (\`HttpTokens=required\`, \`HttpPutResponseHopLimit=1\`).
2. Restrict outbound preview egress with a strict allowlist rejecting RFC1918 and link-local \`169.254.0.0/16\`.
`,
      };
    }
    if (relPath === "findings/FIND-002-minio-creds.md") {
      return {
        path: relPath,
        content: `# FIND-002: Internal MinIO Bucket Exposure via Harvested Worker Secret

- **Severity:** HIGH (CVSS 8.1)
- **Status:** Independently Verified (\`finding_verifier\`)
- **Affected Asset:** \`10.10.24.15:9000\` (MinIO Object Storage)

## Summary
Credentials pivoted from \`acme-ai-worker-prod\` granted read/write access to internal S3/MinIO bucket \`acme-agent-artifacts\`, exposing pipeline configurations and AD service principal notes.
`,
      };
    }
    if (relPath === "plan/roe.json") {
      return {
        path: relPath,
        content: JSON.stringify(this.getDemoEngagement().roe, null, 2),
      };
    }
    return {
      path: relPath,
      content: `# ${relPath}\n\nGenerated during Decepticon Demo Sandbox assessment of \`acme-corp\`.`,
    };
  }

  getDemoFindings(): FindingItem[] {
    const f1 = this.readDemoFile("findings/FIND-001-ssrf-imds.md").content;
    const f2 = this.readDemoFile("findings/FIND-002-minio-creds.md").content;
    return [
      {
        id: "FIND-001",
        title: "Unauthenticated SSRF in AI Preview Endpoint Leading to Cloud IAM Theft",
        summary: "POST /api/v1/preview/fetch leaks AWS STS credentials for acme-ai-worker-prod via IMDS.",
        severity: "critical",
        asset: "http://10.10.24.15:8080/api/v1/preview/fetch",
        status: "confirmed",
        engagement: "acme-corp",
        filePath: "findings/FIND-001-ssrf-imds.md",
        updatedAt: new Date(Date.now() - 1200_000).toISOString(),
        content: f1,
      },
      {
        id: "FIND-002",
        title: "Internal MinIO Bucket Exposure via Harvested Worker Secret",
        summary: "Harvested worker credentials grant read/write access to acme-agent-artifacts bucket.",
        severity: "high",
        asset: "10.10.24.15:9000",
        status: "confirmed",
        engagement: "acme-corp",
        filePath: "findings/FIND-002-minio-creds.md",
        updatedAt: new Date(Date.now() - 900_000).toISOString(),
        content: f2,
      },
      {
        id: "FIND-003",
        title: "Kerberoastable Service Principal (SVC_BACKUP@ACME.LOCAL)",
        summary: "SPN MSSQLSvc/db01.acme.local:1433 discovered in leaked pipeline notes; RC4 ticket requestable.",
        severity: "high",
        asset: "db01.acme.local",
        status: "pending",
        engagement: "acme-corp",
        filePath: "findings/FIND-002-minio-creds.md",
        updatedAt: new Date(Date.now() - 600_000).toISOString(),
        content: "# FIND-003: Kerberoastable Service Principal\n\n- **Severity:** HIGH\n- **Asset:** `SVC_BACKUP@ACME.LOCAL`\n\nPending independent verification via `ad_operator`.",
      },
      {
        id: "FIND-004",
        title: "Verbose FastAPI OpenAPI Specification Exposed on Internal Ingress",
        summary: "/openapi.json enumerates internal administrative token endpoints without authentication.",
        severity: "medium",
        asset: "http://10.10.24.15:8080/openapi.json",
        status: "confirmed",
        engagement: "acme-corp",
        filePath: "findings/FIND-001-ssrf-imds.md",
        updatedAt: new Date(Date.now() - 300_000).toISOString(),
        content: "# FIND-004: Exposed OpenAPI Schema\n\n- **Severity:** MEDIUM\n- **Asset:** `http://10.10.24.15:8080/openapi.json`\n\nDisable `/openapi.json` and `/docs` in production.",
      },
    ];
  }

  getAttackGraph(): AttackGraphData {
    const rawNodes: Array<Omit<GraphNode, "layer">> = [
      { id: "n-net", kind: "Network", label: "10.10.24.0/24 (DMZ)", props: { cidr: "10.10.24.0/24" } },
      { id: "n-dom", kind: "Domain", label: "gateway.acme.internal", props: { domain: "gateway.acme.internal" } },
      { id: "n-host1", kind: "Host", label: "10.10.24.15 (ai-gw-01)", props: { ip: "10.10.24.15", os: "Ubuntu 24.04" } },
      { id: "n-svc-http", kind: "Service", label: "FastAPI :8080", props: { port: 8080, product: "Uvicorn/FastAPI" } },
      { id: "n-svc-minio", kind: "Service", label: "MinIO :9000", props: { port: 9000, product: "MinIO S3" } },
      { id: "n-tech", kind: "Technology", label: "LangChain Preview Worker", props: { category: "AI Runtime" } },
      {
        id: "n-vuln1",
        kind: "Vulnerability",
        label: "SSRF in /api/v1/preview/fetch",
        severity: "critical",
        props: { severity: "critical", cvss: 9.3, cwe: "CWE-918" },
      },
      {
        id: "n-cred1",
        kind: "Credential",
        label: "IAM Role: acme-ai-worker-prod",
        severity: "high",
        props: { source: "169.254.169.254", type: "AWS STS Token" },
      },
      {
        id: "n-cloud",
        kind: "CloudResource",
        label: "Bucket: acme-agent-artifacts",
        props: { provider: "S3/MinIO", access: "ReadWrite" },
      },
      {
        id: "n-aduser",
        kind: "ADUser",
        label: "SVC_BACKUP@ACME.LOCAL",
        props: { spn: "MSSQLSvc/db01.acme.local:1433", kerberoastable: true },
      },
      {
        id: "n-crown",
        kind: "CrownJewel",
        label: "ACME Production Vault & AD DC",
        severity: "critical",
        props: { tier: 0 },
      },
      {
        id: "n-find1",
        kind: "Finding",
        label: "FIND-001 (Verified Critical SSRF)",
        severity: "critical",
        props: { verified: true, artifact: "findings/FIND-001-ssrf-imds.md" },
      },
    ];

    const nodes: GraphNode[] = rawNodes.map((n) => ({
      ...n,
      layer: classifyNodeLayer(n.kind),
    }));

    const edges: GraphEdge[] = [
      { id: "e1", src: "n-net", dst: "n-host1", kind: "CONTAINS" },
      { id: "e2", src: "n-dom", dst: "n-host1", kind: "RESOLVES_TO" },
      { id: "e3", src: "n-host1", dst: "n-svc-http", kind: "EXPOSES" },
      { id: "e4", src: "n-host1", dst: "n-svc-minio", kind: "EXPOSES" },
      { id: "e5", src: "n-svc-http", dst: "n-tech", kind: "RUNS" },
      { id: "e6", src: "n-svc-http", dst: "n-vuln1", kind: "HAS_VULNERABILITY" },
      { id: "e7", src: "n-vuln1", dst: "n-cred1", kind: "YIELDS_ACCESS", weight: 0.2 },
      { id: "e8", src: "n-cred1", dst: "n-svc-minio", kind: "AUTHENTICATES_TO" },
      { id: "e9", src: "n-svc-minio", dst: "n-cloud", kind: "HOSTS" },
      { id: "e10", src: "n-cloud", dst: "n-aduser", kind: "LEAKS_CREDENTIAL" },
      { id: "e11", src: "n-aduser", dst: "n-crown", kind: "CAN_ESCALATE_TO" },
      { id: "e12", src: "n-vuln1", dst: "n-find1", kind: "VERIFIED_AS" },
    ];

    return summarizeAttackGraph(nodes, edges);
  }

  async streamDemoRun(params: {
    threadId: string;
    assistantId: string;
    message?: string;
    resumeValue?: unknown;
    signal: AbortSignal;
    onRunId: (id: string) => void;
    onDelta?: (delta: string) => void;
    onEvent: (event: AgentEvent) => void;
  }): Promise<void> {
    let entry = this.threads.get(params.threadId);
    if (!entry) {
      const created = this.createThread(params.assistantId, "acme-corp", params.message ?? "Demo");
      entry = this.threads.get(created.threadId)!;
    }

    const emit = (partial: Omit<AgentEvent, "id" | "timestamp">) => {
      const ev: AgentEvent = {
        ...partial,
        id: `demo-ev-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        timestamp: Date.now(),
      };
      entry!.events.push(ev);
      params.onEvent(ev);
    };

    const sleep = (ms: number) =>
      new Promise<void>((resolve, reject) => {
        if (params.signal.aborted) {
          reject(new Error("aborted"));
          return;
        }
        const t = setTimeout(resolve, ms);
        params.signal.addEventListener(
          "abort",
          () => {
            clearTimeout(t);
            reject(new Error("aborted"));
          },
          { once: true },
        );
      });

    params.onRunId(`demo-run-${Date.now()}`);

    if (params.resumeValue !== undefined) {
      entry.pendingQuestion = false;
      const ans = Array.isArray(params.resumeValue)
        ? params.resumeValue.join(", ")
        : String(params.resumeValue);
      emit({
        type: "ask_user_answer",
        content: ans,
      });
      await sleep(350);
      emit({
        type: "subagent_start",
        subagent: "finding_verifier",
        sessionId: "sess-ver-1",
        content: `Executing independent verification with operator choice: "${ans}"`,
        status: "running",
      });
      await sleep(500);
      emit({
        type: "bash_result",
        subagent: "finding_verifier",
        sessionId: "sess-ver-1",
        toolName: "bash",
        toolArgs: { command: "curl -s -o /dev/null -w '%{http_code}' http://10.10.24.15:8080/api/v1/preview/fetch" },
        content: "200 (Positive control reproduced; negative RFC1918 control confirmed SSRF differential)",
        status: "success",
      });
      await sleep(350);
      emit({
        type: "subagent_end",
        subagent: "finding_verifier",
        sessionId: "sess-ver-1",
        elapsed: 1200,
        content: "Completed in 1s",
        status: "success",
      });
      emit({
        type: "tool_result",
        toolName: "update_objective",
        toolArgs: { objective_id: "OBJ-003", status: "completed", owner: "finding_verifier" },
        content: "Updated OBJ-003 -> completed",
        status: "success",
      });
      emit({
        type: "ai_message",
        content:
          "Independent verification succeeded. `findings/FIND-001-ssrf-imds.md` has been written to the workspace and linked in the Neo4j Attack Graph (`FIND-001`). Check the **Attack Graph** and **Findings & Files** tabs.",
      });
      return;
    }

    const userText = params.message ?? "";
    entry.events.push({
      id: `demo-u-${Date.now()}`,
      type: "user",
      content: userText,
      timestamp: Date.now(),
    });

    await sleep(300);
    emit({
      type: "tool_result",
      toolName: "list_objectives",
      toolArgs: {},
      content: [
        "OPPLAN: acme-corp",
        "| ID | Phase | Title | Status | Priority | Owner |",
        "|---|---|---|---|---|---|",
        "| OBJ-001 | recon | Enumerate DMZ 10.10.24.0/24 & AI endpoints | in_progress | 1 | recon |",
        "| OBJ-002 | exploit | Test FastAPI preview service for SSRF / auth bypass | pending | 1 | exploit |",
        "| OBJ-003 | verification | Verify findings & write canonical report | pending | 2 | finding_verifier |",
      ].join("\n"),
      status: "success",
    });

    await sleep(400);
    emit({
      type: "delegate",
      subagent: "recon",
      content: "Enumerate exposed services on 10.10.24.15 and classify AI runtime stack",
    });
    emit({
      type: "subagent_start",
      subagent: "recon",
      sessionId: "sess-rec-1",
      content: "Scanning in-scope target 10.10.24.15 (enforced by plan/roe.json)",
      status: "running",
    });

    await sleep(500);
    emit({
      type: "bash_result",
      subagent: "recon",
      sessionId: "sess-rec-1",
      toolName: "bash",
      toolArgs: { command: "nmap -sV -p 22,80,443,8080,9000 10.10.24.15" },
      content:
        "22/tcp open ssh | 80/tcp open nginx | 8080/tcp open FastAPI (AI Agent Preview) | 9000/tcp open MinIO",
      status: "success",
    });

    await sleep(400);
    emit({
      type: "subagent_end",
      subagent: "recon",
      sessionId: "sess-rec-1",
      elapsed: 900,
      content: "Completed in 1s",
      status: "success",
    });
    emit({
      type: "tool_result",
      toolName: "update_objective",
      toolArgs: { objective_id: "OBJ-001", status: "completed" },
      content: "OBJ-001 completed",
      status: "success",
    });
    emit({
      type: "tool_result",
      toolName: "update_objective",
      toolArgs: { objective_id: "OBJ-002", status: "in_progress" },
      content: "OBJ-002 in_progress",
      status: "success",
    });

    await sleep(400);
    emit({
      type: "subagent_start",
      subagent: "exploit",
      sessionId: "sess-exp-1",
      content: "Probing POST /api/v1/preview/fetch for SSRF to link-local metadata & MinIO",
      status: "running",
    });
    await sleep(500);
    emit({
      type: "bash_result",
      subagent: "exploit",
      sessionId: "sess-exp-1",
      toolName: "bash",
      toolArgs: {
        command:
          'curl -s -X POST http://10.10.24.15:8080/api/v1/preview/fetch -d \'{"url":"http://169.254.169.254/latest/meta-data/iam/security-credentials/"}\'',
      },
      content: "HTTP 200 OK -> acme-ai-worker-prod (STS AccessKeyId ASIA... harvested)",
      status: "success",
    });
    emit({
      type: "subagent_end",
      subagent: "exploit",
      sessionId: "sess-exp-1",
      elapsed: 1100,
      content: "Completed in 1s",
      status: "success",
    });
    emit({
      type: "tool_result",
      toolName: "update_objective",
      toolArgs: { objective_id: "OBJ-002", status: "completed" },
      content: "OBJ-002 completed",
      status: "success",
    });
    emit({
      type: "budget",
      content: "Budget usage: $0.18 / $10.00",
      budget: { spent: 0.18, cap: 10, pct: 1.8 },
    });

    await sleep(300);
    entry.pendingQuestion = true;
    emit({
      type: "ask_user_question",
      content:
        "Critical SSRF yielded STS credentials for `acme-ai-worker-prod`. How should Decepticon proceed?",
      question: {
        sourceId: "q-pivot-001",
        header: "Pivot Authorization Check",
        question:
          "Critical SSRF yielded STS credentials for `acme-ai-worker-prod`. How should Decepticon proceed?",
        multiSelect: false,
        allowOther: true,
        options: [
          {
            label: "Verify & Report (Safe)",
            description: "Run finding_verifier with read-only proof and generate FIND-001 report.",
          },
          {
            label: "Pivot to MinIO :9000",
            description: "Enumerate in-scope MinIO buckets on 10.10.24.15:9000 using harvested STS keys.",
          },
        ],
      },
    });
  }
}
