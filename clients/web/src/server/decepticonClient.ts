import type {
  ActiveQuestion,
  AgentEvent,
  AskUserOption,
  AssistantInfo,
  BundleInfo,
  RoEDocument,
  ServiceProbe,
  ThreadSummary,
} from "../shared/types.js";
import { validateRoeDocument, type RoeValidationResult } from "../shared/roe.js";
import type { AppConfig } from "./config.js";

const ASSISTANT_CATALOG: Record<
  string,
  { name: string; role: AssistantInfo["role"]; description: string }
> = {
  decepticon: {
    name: "Decepticon (Red Orchestrator)",
    role: "orchestrator",
    description: "Main autonomous Red Team orchestrator driving OPPLAN and specialist sub-agents.",
  },
  soundwave: {
    name: "Soundwave (Plan Mode)",
    role: "planner",
    description: "Engagement planner preparing threat profile, CONOPS, deconfliction, and 7 planning docs.",
  },
  vulnresearch: {
    name: "VulnResearch Pipeline",
    role: "research",
    description: "5-stage vulnerability research pipeline (Scanner → Detector → Verifier → Patcher → Exploiter).",
  },
  autohunt: {
    name: "AutoHunt",
    role: "planner",
    description: "Bootstrap target discovery and autonomous hypothesis planner.",
  },
  autobot: {
    name: "AutoBot (Blue Cell)",
    role: "blue",
    description: "Defensive Blue Cell sensor investigator and detection verifier.",
  },
  recon: {
    name: "Recon Specialist",
    role: "specialist",
    description: "Attack surface enumeration, port scanning, DNS/OSINT, service & AI stack fingerprinting.",
  },
  exploit: {
    name: "Exploit Specialist",
    role: "specialist",
    description: "Initial access, web/network vulnerability exploitation, and payload delivery.",
  },
  postexploit: {
    name: "Post-Exploit Specialist",
    role: "specialist",
    description: "Privilege escalation, credential harvesting, persistence, and lateral movement.",
  },
  ad_operator: {
    name: "Active Directory Operator",
    role: "specialist",
    description: "BloodHound CE attack path analysis, Kerberoasting, ADCS, and domain escalation.",
  },
  cloud_hunter: {
    name: "Cloud Hunter",
    role: "specialist",
    description: "AWS/GCP/Azure IAM, metadata, storage, and container cluster exploitation.",
  },
  reverser: {
    name: "Binary Reverser (REA/Ghidra)",
    role: "specialist",
    description: "Decompilation, binary triage, and exploit analysis powered by Ghidra MCP.",
  },
  contract_auditor: {
    name: "Smart Contract Auditor",
    role: "specialist",
    description: "Solidity / Web3 static & dynamic vulnerability analysis.",
  },
  analyst: {
    name: "Attack Graph Analyst",
    role: "specialist",
    description: "Knowledge graph attack-chain ranking and multi-hop pivot synthesis.",
  },
  finding_verifier: {
    name: "Finding Verifier",
    role: "specialist",
    description: "Independent reproduction and negative-control verification to eliminate false positives.",
  },
  finding_reporter: {
    name: "Finding Reporter",
    role: "specialist",
    description: "Canonical security report writer producing verified FIND-*.md deliverables.",
  },
};

export function extractText(content: unknown): string {
  if (typeof content === "string") return content;
  if (Array.isArray(content)) {
    return content
      .map((block) => {
        if (typeof block === "string") return block;
        if (typeof block === "object" && block !== null && "text" in block) {
          const t = (block as { text?: unknown }).text;
          return typeof t === "string" ? t : "";
        }
        return "";
      })
      .filter(Boolean)
      .join("\n");
  }
  return "";
}

export function stripResultTags(text: string): string {
  return text.replace(/<\/?result>/gi, "").trim();
}

interface LangChainMessage {
  id?: string;
  type?: string;
  name?: string;
  tool_call_id?: string;
  status?: string;
  content?: unknown;
  additional_kwargs?: Record<string, unknown>;
  tool_calls?: Array<{
    id: string;
    name: string;
    args: Record<string, unknown>;
  }>;
}

export class DecepticonRuntimeClient {
  constructor(private readonly config: AppConfig) {}

  private headers(extra?: Record<string, string>): Record<string, string> {
    const h: Record<string, string> = {
      "Content-Type": "application/json",
      ...extra,
    };
    if (this.config.decepticonApiKey) {
      h["x-api-key"] = this.config.decepticonApiKey;
    }
    return h;
  }

  async probeHealth(): Promise<ServiceProbe> {
    const start = Date.now();
    try {
      const res = await fetch(`${this.config.decepticonApiUrl}/ok`, {
        headers: this.headers(),
        signal: AbortSignal.timeout(3000),
      });
      return {
        ok: res.ok,
        url: this.config.decepticonApiUrl,
        latencyMs: Date.now() - start,
        detail: res.ok ? "Online" : `HTTP ${res.status}`,
      };
    } catch (err) {
      return {
        ok: false,
        url: this.config.decepticonApiUrl,
        latencyMs: Date.now() - start,
        detail: err instanceof Error ? err.message : "Unreachable",
      };
    }
  }

  async listAssistants(): Promise<AssistantInfo[]> {
    try {
      const res = await fetch(`${this.config.decepticonApiUrl}/assistants/search`, {
        method: "POST",
        headers: this.headers(),
        body: JSON.stringify({ limit: 100 }),
        signal: AbortSignal.timeout(5000),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const rows = (await res.json()) as Array<{
        assistant_id?: string;
        graph_id?: string;
        name?: string;
      }>;

      const seen = new Set<string>();
      const list: AssistantInfo[] = [];
      for (const row of rows) {
        const graphId = row.graph_id || row.assistant_id || "";
        if (!graphId || seen.has(graphId)) continue;
        seen.add(graphId);
        const meta = ASSISTANT_CATALOG[graphId];
        list.push({
          assistantId: graphId,
          graphId,
          name: meta?.name ?? row.name ?? graphId,
          role: meta?.role ?? "specialist",
          description: meta?.description ?? `Registered Decepticon graph (${graphId}).`,
        });
      }
      if (list.length > 0) return list;
    } catch {
      // Fallback to default standard roster when offline or server booting
    }

    return Object.entries(ASSISTANT_CATALOG).map(([graphId, meta]) => ({
      assistantId: graphId,
      graphId,
      name: meta.name,
      role: meta.role,
      description: meta.description,
    }));
  }

  async listBundles(): Promise<BundleInfo[]> {
    try {
      const res = await fetch(`${this.config.decepticonApiUrl}/_decepticon/bundles`, {
        headers: this.headers(),
        signal: AbortSignal.timeout(4000),
      });
      if (!res.ok) return [];
      const body = (await res.json()) as { bundles?: BundleInfo[] };
      return Array.isArray(body.bundles) ? body.bundles : [];
    } catch {
      return [];
    }
  }

  async toggleBundle(name: string, enable: boolean): Promise<BundleInfo[]> {
    const action = enable ? "enable" : "disable";
    const res = await fetch(
      `${this.config.decepticonApiUrl}/_decepticon/bundles/${encodeURIComponent(name)}/${action}`,
      {
        method: "POST",
        headers: this.headers(),
        signal: AbortSignal.timeout(10000),
      },
    );
    if (!res.ok) {
      const text = await res.text();
      throw new Error(`Bundle ${action} failed (${res.status}): ${text}`);
    }
    return this.listBundles();
  }

  async validateRoe(roe: RoEDocument): Promise<RoeValidationResult> {
    const localResult = validateRoeDocument(roe);
    try {
      const res = await fetch(`${this.config.decepticonApiUrl}/_decepticon/roe/validate`, {
        method: "POST",
        headers: this.headers(),
        body: JSON.stringify(roe),
        signal: AbortSignal.timeout(4000),
      });
      if (res.ok) {
        return localResult;
      }
      if (res.status === 400 || res.status === 422) {
        const detail = await res.text();
        return {
          valid: false,
          errors: [...localResult.errors, `Runtime validator: ${detail}`],
          targets: localResult.targets,
        };
      }
    } catch {
      // Runtime offline or endpoint absent on this version; rely on canonical schema validation
    }
    return localResult;
  }

  async listThreads(engagement?: string): Promise<ThreadSummary[]> {
    const body: Record<string, unknown> = { limit: 40 };
    if (engagement) {
      body.metadata = { engagement };
    }
    const res = await fetch(`${this.config.decepticonApiUrl}/threads/search`, {
      method: "POST",
      headers: this.headers(),
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(5000),
    });
    if (!res.ok) {
      throw new Error(`Failed to list threads (HTTP ${res.status})`);
    }
    const rows = (await res.json()) as Array<{
      thread_id: string;
      updated_at?: string;
      created_at?: string;
      status?: string;
      metadata?: Record<string, unknown>;
    }>;

    return rows.map((row) => ({
      threadId: row.thread_id,
      assistantId: String(row.metadata?.assistant_id || row.metadata?.graph_id || "decepticon"),
      engagement: row.metadata?.engagement ? String(row.metadata.engagement) : undefined,
      title: String(row.metadata?.title || row.thread_id.slice(0, 8)),
      updatedAt: row.updated_at || row.created_at || new Date().toISOString(),
      status: row.status,
    }));
  }

  async createThread(params: {
    assistantId: string;
    engagement?: string;
    workspacePath?: string;
    title: string;
  }): Promise<ThreadSummary> {
    const metadata: Record<string, unknown> = {
      assistant_id: params.assistantId,
      title: params.title.slice(0, 100),
    };
    if (params.engagement) metadata.engagement = params.engagement;
    if (params.workspacePath) metadata.workspace_path = params.workspacePath;

    const res = await fetch(`${this.config.decepticonApiUrl}/threads`, {
      method: "POST",
      headers: this.headers(),
      body: JSON.stringify({ metadata }),
      signal: AbortSignal.timeout(6000),
    });
    if (!res.ok) {
      const txt = await res.text();
      throw new Error(`Failed to create thread (${res.status}): ${txt}`);
    }
    const created = (await res.json()) as {
      thread_id: string;
      updated_at?: string;
      status?: string;
    };
    return {
      threadId: created.thread_id,
      assistantId: params.assistantId,
      engagement: params.engagement,
      title: params.title.slice(0, 100),
      updatedAt: created.updated_at || new Date().toISOString(),
      status: created.status,
    };
  }

  async getThreadHistory(threadId: string): Promise<{
    events: AgentEvent[];
    activeQuestion: ActiveQuestion | null;
    messageCount: number;
  }> {
    const res = await fetch(
      `${this.config.decepticonApiUrl}/threads/${encodeURIComponent(threadId)}/state`,
      {
        headers: this.headers(),
        signal: AbortSignal.timeout(6000),
      },
    );
    if (!res.ok) {
      throw new Error(`Failed to fetch thread state (${res.status})`);
    }
    const state = (await res.json()) as {
      values?: { messages?: LangChainMessage[] };
      tasks?: Array<{ interrupts?: Array<{ value?: Record<string, unknown> }> }>;
    };

    const messages = state.values?.messages ?? [];
    const events: AgentEvent[] = [];
    const toolArgsById = new Map<string, Record<string, unknown>>();
    const toolNamesById = new Map<string, string>();
    let seq = 0;

    for (const msg of messages) {
      if (msg.additional_kwargs?.decepticon_internal === true) continue;
      if (msg.type === "human") {
        const text = extractText(msg.content);
        if (text) {
          events.push({
            id: `hist-${++seq}`,
            type: "user",
            content: text,
            timestamp: Date.now(),
          });
        }
      } else if (msg.type === "ai") {
        const text = stripResultTags(extractText(msg.content));
        if (text) {
          events.push({
            id: `hist-${++seq}`,
            type: "ai_message",
            content: text,
            timestamp: Date.now(),
          });
        }
        for (const tc of msg.tool_calls ?? []) {
          toolArgsById.set(tc.id, tc.args ?? {});
          toolNamesById.set(tc.id, tc.name);
          if (tc.name === "task") {
            events.push({
              id: `hist-${++seq}`,
              type: "delegate",
              content: String(tc.args?.description ?? ""),
              subagent: String(tc.args?.subagent_type ?? ""),
              timestamp: Date.now(),
            });
          }
        }
      } else if (msg.type === "tool") {
        const tcId = msg.tool_call_id ?? "";
        const toolName = msg.name ?? toolNamesById.get(tcId) ?? "tool";
        if (toolName === "task") continue;
        events.push({
          id: `hist-${++seq}`,
          type: toolName === "bash" ? "bash_result" : "tool_result",
          toolName,
          toolArgs: toolArgsById.get(tcId) ?? {},
          content: extractText(msg.content),
          status: msg.status === "error" ? "error" : "success",
          timestamp: Date.now(),
        });
      }
    }

    let activeQuestion: ActiveQuestion | null = null;
    for (const task of state.tasks ?? []) {
      for (const intr of task.interrupts ?? []) {
        const v = intr.value;
        if (v && typeof v.question === "string") {
          activeQuestion = {
            sourceId: String(v.id ?? "interrupt"),
            question: v.question,
            header: String(v.header ?? "Operator Input"),
            options: Array.isArray(v.options) ? (v.options as AskUserOption[]) : [],
            multiSelect: Boolean(v.multi_select),
            allowOther: v.allow_other !== false,
          };
        }
      }
    }

    return {
      events,
      activeQuestion,
      messageCount: messages.length,
    };
  }

  async cancelRun(
    threadId: string,
    runId: string,
    action: "interrupt" | "rollback" = "interrupt",
  ): Promise<void> {
    const url = `${this.config.decepticonApiUrl}/threads/${encodeURIComponent(threadId)}/runs/${encodeURIComponent(runId)}/cancel?wait=true&action=${action}`;
    const res = await fetch(url, {
      method: "POST",
      headers: this.headers(),
      signal: AbortSignal.timeout(10000),
    });
    if (!res.ok && res.status !== 404) {
      const txt = await res.text();
      throw new Error(`Cancel failed (${res.status}): ${txt}`);
    }
  }

  /**
   * Streams a LangGraph / Quantum run and invokes `onEvent` with normalized AgentEvents
   * and `onDelta` with incremental assistant tokens.
   */
  async streamRun(params: {
    threadId: string;
    assistantId: string;
    message?: string;
    resumeValue?: unknown;
    engagement?: string;
    workspacePath?: string;
    workflowId?: string;
    modelOverride?: string | null;
    initialMessageCount?: number;
    signal: AbortSignal;
    onRunId: (runId: string) => void;
    onDelta?: (delta: string) => void;
    onEvent: (event: AgentEvent) => void;
  }): Promise<void> {
    // Sync current thread message baseline before starting stream to prevent duplicate replays
    let lastMsgCount = params.initialMessageCount ?? 0;
    const seenMessageIds = new Set<string>();
    try {
      const preState = await fetch(
        `${this.config.decepticonApiUrl}/threads/${encodeURIComponent(params.threadId)}/state`,
        { headers: this.headers(), signal: AbortSignal.timeout(4000) },
      );
      if (preState.ok) {
        const st = (await preState.json()) as { values?: { messages?: LangChainMessage[] } };
        const existing = st.values?.messages ?? [];
        lastMsgCount = existing.length;
        for (const m of existing) {
          if (m.id) seenMessageIds.add(m.id);
        }
      }
    } catch {
      // Fallback to caller-provided initialMessageCount
    }

    const configurable: Record<string, unknown> = {};
    if (params.engagement) {
      configurable.engagement_name = params.engagement;
      configurable.workspace_path =
        params.workspacePath || `${this.config.containerWorkspaceRoot}/${params.engagement}`;
    }
    if (params.workflowId) {
      configurable.workflow_id = params.workflowId;
    }

    const payload: Record<string, unknown> = {
      assistant_id: params.assistantId,
      stream_mode: ["values", "messages", "custom"],
      stream_subgraphs: true,
      on_disconnect: "continue",
    };

    if (Object.keys(configurable).length > 0) {
      payload.config = { configurable };
    }

    if (params.resumeValue !== undefined) {
      payload.command = {
        resume: params.resumeValue,
        ...(params.modelOverride ? { update: { model_override: params.modelOverride } } : {}),
      };
    } else {
      payload.input = {
        messages: [{ role: "user", content: params.message ?? "" }],
        ...(params.modelOverride ? { model_override: params.modelOverride } : {}),
      };
    }

    const res = await fetch(
      `${this.config.decepticonApiUrl}/threads/${encodeURIComponent(params.threadId)}/runs/stream`,
      {
        method: "POST",
        headers: this.headers({ Accept: "text/event-stream" }),
        body: JSON.stringify(payload),
        signal: params.signal,
      },
    );

    if (!res.ok || !res.body) {
      const errBody = await res.text().catch(() => "");
      throw new Error(`Runtime stream HTTP ${res.status}: ${errBody || res.statusText}`);
    }

    const toolArgsById = new Map<string, Record<string, unknown>>();
    const toolNamesById = new Map<string, string>();
    const askedIds = new Set<string>();
    let seq = 0;
    const nextId = () => `rt-${Date.now()}-${++seq}`;

    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";

    const handleSseFrame = (eventName: string, rawData: string) => {
      if (!rawData) return;
      let data: unknown;
      try {
        data = JSON.parse(rawData);
      } catch {
        return;
      }

      if (eventName === "metadata" && typeof data === "object" && data !== null) {
        const runId = (data as { run_id?: unknown }).run_id;
        if (typeof runId === "string" && runId) {
          params.onRunId(runId);
        }
        return;
      }

      if (eventName === "error") {
        const msg =
          typeof data === "object" && data !== null && "message" in data
            ? String((data as { message: unknown }).message)
            : JSON.stringify(data);
        params.onEvent({
          id: nextId(),
          type: "error",
          content: msg,
          timestamp: Date.now(),
          status: "error",
        });
        return;
      }

      // Incremental token streaming from LangGraph `messages` mode
      if (eventName.startsWith("messages") && Array.isArray(data) && data.length > 0) {
        const chunk = data[0] as LangChainMessage | undefined;
        if (chunk && (chunk.type === "AIMessageChunk" || chunk.type === "ai")) {
          const piece = extractText(chunk.content);
          if (piece && params.onDelta) {
            params.onDelta(piece);
          }
        }
        return;
      }

      if (eventName.startsWith("custom") && typeof data === "object" && data !== null) {
        const d = data as Record<string, unknown>;
        const cType = String(d.type ?? "");
        const subagent = typeof d.agent === "string" ? d.agent : undefined;
        const sessionId = typeof d.session_id === "string" ? d.session_id : undefined;

        if (["budget_warning", "budget_usage", "budget_exceeded"].includes(cType)) {
          params.onEvent({
            id: nextId(),
            type: "budget",
            content:
              cType === "budget_exceeded"
                ? "Configured budget cap reached."
                : `Budget usage: $${Number(d.spent_usd ?? 0).toFixed(2)} / $${Number(d.cap_usd ?? 0).toFixed(2)}`,
            timestamp: Date.now(),
            budget: {
              spent: Number(d.spent_usd ?? 0),
              cap: Number(d.cap_usd ?? 0),
              pct: Number(d.used_pct ?? 0),
            },
          });
          return;
        }

        switch (cType) {
          case "subagent_start":
            params.onEvent({
              id: nextId(),
              type: "subagent_start",
              subagent,
              sessionId,
              content: String(d.prompt ?? `Starting ${subagent ?? "sub-agent"}`),
              timestamp: Date.now(),
              status: "running",
            });
            break;
          case "subagent_tool_call":
            params.onEvent({
              id: nextId(),
              type: "tool_call",
              subagent,
              sessionId,
              toolName: String(d.tool ?? "tool"),
              toolArgs: (d.args as Record<string, unknown>) ?? {},
              content: `Running ${String(d.tool ?? "tool")}…`,
              timestamp: Date.now(),
              status: "running",
            });
            break;
          case "subagent_tool_result": {
            const tool = String(d.tool ?? "tool");
            params.onEvent({
              id: nextId(),
              type: tool === "bash" ? "bash_result" : "tool_result",
              subagent,
              sessionId,
              toolName: tool,
              toolArgs: (d.args as Record<string, unknown>) ?? {},
              content: String(d.content ?? ""),
              status: d.status === "error" ? "error" : "success",
              timestamp: Date.now(),
            });
            break;
          }
          case "subagent_message":
            params.onEvent({
              id: nextId(),
              type: "ai_message",
              subagent,
              sessionId,
              content: String(d.text ?? ""),
              timestamp: Date.now(),
            });
            break;
          case "subagent_end":
            params.onEvent({
              id: nextId(),
              type: "subagent_end",
              subagent,
              sessionId,
              elapsed: typeof d.elapsed === "number" ? d.elapsed : undefined,
              content:
                typeof d.elapsed === "number"
                  ? `Completed in ${Math.round(d.elapsed / 1000)}s`
                  : "Completed",
              status: d.error ? "error" : "success",
              timestamp: Date.now(),
            });
            break;
          case "background_complete":
            params.onEvent({
              id: nextId(),
              type: "background_complete",
              subagent,
              sessionId,
              session: typeof d.session === "string" ? d.session : undefined,
              command: typeof d.command === "string" ? d.command : undefined,
              exitCode: typeof d.exit_code === "number" ? d.exit_code : null,
              elapsed: typeof d.elapsed === "number" ? d.elapsed : undefined,
              content: String(d.content ?? ""),
              status: d.exit_code === 0 || d.exit_code == null ? "success" : "error",
              timestamp: Date.now(),
            });
            break;
          case "ask_user_question": {
            const sourceId = String(d.id ?? "question");
            if (askedIds.has(sourceId)) break;
            askedIds.add(sourceId);
            const questionObj: ActiveQuestion = {
              sourceId,
              question: String(d.question ?? ""),
              header: String(d.header ?? "Decision Required"),
              options: Array.isArray(d.options) ? (d.options as AskUserOption[]) : [],
              multiSelect: Boolean(d.multi_select),
              allowOther: d.allow_other !== false,
            };
            params.onEvent({
              id: nextId(),
              type: "ask_user_question",
              subagent,
              sessionId,
              content: questionObj.question,
              question: questionObj,
              timestamp: Date.now(),
            });
            break;
          }
          case "planning_draft_ready":
          case "engagement_ready":
            params.onEvent({
              id: nextId(),
              type: "system",
              content:
                cType === "planning_draft_ready"
                  ? "Soundwave planning draft is ready for operator review."
                  : "Planning complete. Scope is ready for Red mode execution.",
              timestamp: Date.now(),
            });
            break;
        }
        return;
      }

      if (eventName === "values" && typeof data === "object" && data !== null) {
        const messages = (data as { messages?: LangChainMessage[] }).messages;
        if (!Array.isArray(messages)) return;
        if (lastMsgCount === 0 && messages.length > 1 && params.resumeValue === undefined) {
          // Skip historical messages before the newly submitted human message
          const lastHumanIdx = messages.map((m) => m.type).lastIndexOf("human");
          if (lastHumanIdx >= 0) {
            lastMsgCount = lastHumanIdx + 1;
          }
        }
        const slice = messages.slice(lastMsgCount);
        lastMsgCount = messages.length;

        for (const msg of slice) {
          if (msg.id) {
            if (seenMessageIds.has(msg.id)) continue;
            seenMessageIds.add(msg.id);
          }
          if (msg.additional_kwargs?.decepticon_internal === true) continue;
          if (msg.type === "ai") {
            const text = stripResultTags(extractText(msg.content));
            if (text) {
              params.onEvent({
                id: nextId(),
                type: "ai_message",
                content: text,
                timestamp: Date.now(),
              });
            }
            for (const tc of msg.tool_calls ?? []) {
              toolArgsById.set(tc.id, tc.args ?? {});
              toolNamesById.set(tc.id, tc.name);
              if (tc.name === "task") {
                params.onEvent({
                  id: nextId(),
                  type: "delegate",
                  subagent: String(tc.args?.subagent_type ?? ""),
                  content: String(tc.args?.description ?? ""),
                  timestamp: Date.now(),
                });
              } else {
                params.onEvent({
                  id: nextId(),
                  type: "tool_call",
                  toolName: tc.name,
                  toolArgs: tc.args ?? {},
                  content: `Calling ${tc.name}…`,
                  status: "running",
                  timestamp: Date.now(),
                });
              }
            }
          } else if (msg.type === "tool") {
            const tcId = msg.tool_call_id ?? "";
            const toolName = msg.name ?? toolNamesById.get(tcId) ?? "tool";
            if (toolName === "task") continue;
            params.onEvent({
              id: nextId(),
              type: toolName === "bash" ? "bash_result" : "tool_result",
              toolName,
              toolArgs: toolArgsById.get(tcId) ?? {},
              content: extractText(msg.content),
              status: msg.status === "error" ? "error" : "success",
              timestamp: Date.now(),
            });
          }
        }
      }
    };

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const blocks = buffer.split(/\r?\n\r?\n/);
      buffer = blocks.pop() ?? "";

      for (const block of blocks) {
        let ev = "message";
        const dataLines: string[] = [];
        for (const line of block.split(/\r?\n/)) {
          if (line.startsWith("event:")) {
            ev = line.slice(6).trim();
          } else if (line.startsWith("data:")) {
            dataLines.push(line.slice(5).trim());
          }
        }
        handleSseFrame(ev, dataLines.join("\n"));
      }
    }
  }
}
