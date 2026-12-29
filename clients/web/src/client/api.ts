import type {
  ActiveQuestion,
  AgentEvent,
  AssistantInfo,
  AttackGraphData,
  BundleInfo,
  EngagementSummary,
  FindingItem,
  LLMProfileItem,
  LLMProviderPreset,
  ReasoningEffort,
  RoEDocument,
  SystemHealth,
  ThreadSummary,
  TmuxSessionInfo,
  WorkspaceFileEntry,
} from "../shared/types.js";
import type { RoeValidationResult } from "../shared/roe.js";

async function jsonFetch<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    ...init,
    headers: {
      "Content-Type": "application/json",
      ...(init?.headers ?? {}),
    },
  });
  const data = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) {
    throw new Error(data.error || `HTTP ${res.status}`);
  }
  return data;
}

export const api = {
  getMe: () =>
    jsonFetch<{ authRequired: boolean; authenticated: boolean; user: string | null }>(
      "/api/auth/me",
    ),
  login: (username: string, password: string) =>
    jsonFetch<{ ok: boolean; user: string }>("/api/auth/login", {
      method: "POST",
      body: JSON.stringify({ username, password }),
    }),
  logout: () => jsonFetch<{ ok: boolean }>("/api/auth/logout", { method: "POST" }),

  getHealth: () => jsonFetch<SystemHealth>("/api/health"),
  getDiagnostics: () =>
    jsonFetch<{
      demoMode: boolean;
      decepticonEnvFile: string;
      decepticonEnvDetected: boolean;
      hostWorkspaceRoot: string;
      containerWorkspaceRoot: string;
      authEnabled: boolean;
      services: {
        runtime: SystemHealth["runtime"];
        sandbox: SystemHealth["sandbox"];
        neo4j: SystemHealth["neo4j"];
        litellm: SystemHealth["litellm"];
      };
    }>("/api/diagnostics"),
  setDemoMode: (demo: boolean) =>
    jsonFetch<{ ok: boolean; demoMode: boolean }>("/api/mode", {
      method: "POST",
      body: JSON.stringify({ demo }),
    }),

  getCredentials: () =>
    jsonFetch<{
      envFile: string;
      operatorUser: string;
      items: Array<{
        key: string;
        label: string;
        group: "llm" | "custom_llm" | "service" | "profile";
        secret: boolean;
        placeholder?: string;
        configured: boolean;
        masked: string;
        value?: string;
      }>;
    }>("/api/credentials"),

  saveCredentials: (updates: Record<string, string | null>) =>
    jsonFetch<{
      ok: boolean;
      changed: string[];
      items: Array<{
        key: string;
        label: string;
        group: "llm" | "custom_llm" | "service" | "profile";
        secret: boolean;
        placeholder?: string;
        configured: boolean;
        masked: string;
        value?: string;
      }>;
    }>("/api/credentials", {
      method: "POST",
      body: JSON.stringify({ updates }),
    }),

  updateOperatorCredentials: (payload: {
    currentPassword: string;
    newUsername: string;
    newPassword: string;
  }) =>
    jsonFetch<{ ok: boolean; user: string }>("/api/auth/credentials", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  testCredential: (payload: { key: string; value?: string; baseUrl?: string }) =>
    jsonFetch<{
      key: string;
      ok: boolean;
      status?: number;
      latencyMs: number;
      detail: string;
      modelsCount?: number;
    }>("/api/credentials/test", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  getLlmProfiles: () =>
    jsonFetch<{
      profiles: LLMProfileItem[];
      decepticonProfile: string;
      envFile: string;
      presets: Array<{
        id: LLMProviderPreset;
        label: string;
        badge: string;
        envKey: string;
        needsKey: boolean;
        needsBaseUrl: boolean;
        defaultBaseUrl?: string;
        suggestedModels: string[];
      }>;
    }>("/api/llm/profiles"),

  createLlmProfile: (payload: {
    name: string;
    provider: LLMProviderPreset;
    model: string;
    baseUrl?: string;
    apiKey?: string;
    effort?: ReasoningEffort;
    timeoutSec?: number;
    setActive?: boolean;
  }) =>
    jsonFetch<{ profile: LLMProfileItem }>("/api/llm/profiles", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  updateLlmProfile: (
    id: string,
    payload: Partial<{
      name: string;
      provider: LLMProviderPreset;
      model: string;
      baseUrl: string;
      apiKey: string;
      effort: ReasoningEffort;
      timeoutSec: number;
    }>,
  ) =>
    jsonFetch<{ profile: LLMProfileItem }>(`/api/llm/profiles/${encodeURIComponent(id)}`, {
      method: "PUT",
      body: JSON.stringify(payload),
    }),

  deleteLlmProfile: (id: string) =>
    jsonFetch<{ profiles: LLMProfileItem[] }>(`/api/llm/profiles/${encodeURIComponent(id)}`, {
      method: "DELETE",
    }),

  activateLlmProfile: (id: string) =>
    jsonFetch<{ profiles: LLMProfileItem[] }>(
      `/api/llm/profiles/${encodeURIComponent(id)}/activate`,
      { method: "POST" },
    ),

  testLlmProfile: (id: string) =>
    jsonFetch<{ profile: LLMProfileItem; ok: boolean; detail: string }>(
      `/api/llm/profiles/${encodeURIComponent(id)}/test`,
      { method: "POST" },
    ),

  reorderLlmProfiles: (orderedIds: string[], decepticonProfile?: string) =>
    jsonFetch<{ profiles: LLMProfileItem[] }>("/api/llm/reorder", {
      method: "POST",
      body: JSON.stringify({ orderedIds, decepticonProfile }),
    }),

  fetchProviderModels: (payload: {
    provider: LLMProviderPreset;
    apiKey?: string;
    profileId?: string;
    baseUrl?: string;
  }) =>
    jsonFetch<{ ok: boolean; models: string[]; latencyMs: number; detail: string }>(
      "/api/llm/fetch-models",
      {
        method: "POST",
        body: JSON.stringify(payload),
      },
    ),

  getSpendMetrics: () =>
    jsonFetch<{
      totalSpendUsd: number;
      totalTokens: number;
      totalRequests: number;
      byBucket: Array<{ label: string; tokens: number; spendUsd: number }>;
      byModel: Array<{ model: string; tokens: number; spendUsd: number }>;
    }>("/api/metrics/spend"),

  listDockerContainers: () =>
    jsonFetch<{
      available: boolean;
      composeFileExists: boolean;
      containers: Array<{
        id: string;
        name: string;
        image: string;
        state: string;
        status: string;
        isSelf: boolean;
      }>;
      job: {
        running: boolean;
        action: string | null;
        startedAt: string | null;
        finishedAt: string | null;
        exitCode: number | null;
        logs: string;
      };
      error?: string;
    }>("/api/docker/containers"),

  getContainerLogs: (name: string, tail = 250) =>
    jsonFetch<{ name: string; logs: string }>(
      `/api/docker/containers/${encodeURIComponent(name)}/logs?tail=${tail}`,
    ),

  controlContainer: (name: string, action: "start" | "stop" | "restart") =>
    jsonFetch<{ ok: boolean; name: string; action: string }>(
      `/api/docker/containers/${encodeURIComponent(name)}/${action}`,
      { method: "POST" },
    ),

  runStackAction: (action: "up" | "down" | "restart") =>
    jsonFetch<{
      ok: boolean;
      job: {
        running: boolean;
        action: string | null;
        startedAt: string | null;
        finishedAt: string | null;
        exitCode: number | null;
        logs: string;
      };
    }>(`/api/docker/stack/${action}`, { method: "POST" }),

  getStackJob: () =>
    jsonFetch<{
      job: {
        running: boolean;
        action: string | null;
        startedAt: string | null;
        finishedAt: string | null;
        exitCode: number | null;
        logs: string;
      };
    }>("/api/docker/stack/job"),

  getAssistants: () =>
    jsonFetch<{ assistants: AssistantInfo[]; bundles: BundleInfo[] }>("/api/assistants"),
  toggleBundle: (name: string, enable: boolean) =>
    jsonFetch<{ bundles: BundleInfo[] }>(`/api/bundles/${encodeURIComponent(name)}/toggle`, {
      method: "POST",
      body: JSON.stringify({ enable }),
    }),
  getModels: () =>
    jsonFetch<{ models: Array<{ id: string; provider?: string }> }>("/api/models"),

  getEngagements: () =>
    jsonFetch<{ engagements: EngagementSummary[] }>("/api/engagements"),
  getFindings: (engagement?: string) =>
    jsonFetch<{ findings: FindingItem[] }>(
      `/api/findings${engagement ? `?engagement=${encodeURIComponent(engagement)}` : ""}`,
    ),
  validateRoe: (roe: RoEDocument) =>
    jsonFetch<RoeValidationResult>("/api/roe/validate", {
      method: "POST",
      body: JSON.stringify(roe),
    }),
  createEngagement: (roe: RoEDocument) =>
    jsonFetch<{ engagement: EngagementSummary }>("/api/engagements", {
      method: "POST",
      body: JSON.stringify(roe),
    }),

  listFiles: (slug: string, dir = "") =>
    jsonFetch<{ files: WorkspaceFileEntry[] }>(
      `/api/engagements/${encodeURIComponent(slug)}/files?dir=${encodeURIComponent(dir)}`,
    ),
  readFile: (slug: string, filePath: string) =>
    jsonFetch<{ path: string; content: string }>(
      `/api/engagements/${encodeURIComponent(slug)}/file?path=${encodeURIComponent(filePath)}`,
    ),

  listThreads: (engagement?: string) =>
    jsonFetch<{ threads: ThreadSummary[] }>(
      `/api/threads${engagement ? `?engagement=${encodeURIComponent(engagement)}` : ""}`,
    ),
  createThread: (payload: {
    assistantId: string;
    engagement?: string;
    workspacePath?: string;
    title: string;
  }) =>
    jsonFetch<{ thread: ThreadSummary }>("/api/threads", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  getThreadHistory: (threadId: string) =>
    jsonFetch<{
      events: AgentEvent[];
      activeQuestion: ActiveQuestion | null;
      messageCount: number;
    }>(`/api/threads/${encodeURIComponent(threadId)}/history`),

  cancelRun: (threadId: string, runId: string | null, action: "interrupt" | "rollback") =>
    jsonFetch<{ ok: boolean }>(`/api/threads/${encodeURIComponent(threadId)}/cancel`, {
      method: "POST",
      body: JSON.stringify({ runId, action }),
    }),

  getGraph: (engagement?: string) =>
    jsonFetch<AttackGraphData>(
      `/api/graph${engagement ? `?engagement=${encodeURIComponent(engagement)}` : ""}`,
    ),

  listTmuxSessions: () =>
    jsonFetch<{ sessions: TmuxSessionInfo[] }>("/api/sandbox/sessions"),
  captureTmux: (name: string) =>
    jsonFetch<{ session: string; output: string }>(
      `/api/sandbox/sessions/${encodeURIComponent(name)}/capture`,
    ),
  execTmux: (name: string, command: string, engagement?: string) =>
    jsonFetch<{ output: string; background?: boolean }>(
      `/api/sandbox/sessions/${encodeURIComponent(name)}/exec`,
      {
        method: "POST",
        body: JSON.stringify({ command, engagement }),
      },
    ),
  killTmux: (name: string, engagement?: string) =>
    jsonFetch<{ ok: boolean }>(
      `/api/sandbox/sessions/${encodeURIComponent(name)}${
        engagement ? `?engagement=${encodeURIComponent(engagement)}` : ""
      }`,
      { method: "DELETE" },
    ),
  createTmuxSession: (name: string, engagement?: string) =>
    jsonFetch<{ ok: boolean; name: string }>("/api/sandbox/sessions", {
      method: "POST",
      body: JSON.stringify({ name, engagement }),
    }),
  sendTmuxSignal: (name: string, signal: "C-c" | "C-d" | "C-l") =>
    jsonFetch<{ ok: boolean }>(
      `/api/sandbox/sessions/${encodeURIComponent(name)}/signal`,
      {
        method: "POST",
        body: JSON.stringify({ signal }),
      },
    ),

  getNotifications: () =>
    jsonFetch<{
      settings: {
        enabled: boolean;
        telegramConfigured: boolean;
        telegramTokenHint: string;
        telegramChatId: string;
        discordConfigured: boolean;
        discordUrlHint: string;
        events: {
          onQuestion: boolean;
          onBudget: boolean;
          onRunDone: boolean;
          onError: boolean;
        };
      };
    }>("/api/notifications"),

  saveNotifications: (payload: {
    enabled?: boolean;
    telegramBotToken?: string | null;
    telegramChatId?: string;
    discordWebhookUrl?: string | null;
    events?: {
      onQuestion?: boolean;
      onBudget?: boolean;
      onRunDone?: boolean;
      onError?: boolean;
    };
  }) =>
    jsonFetch<{
      ok: boolean;
      settings: {
        enabled: boolean;
        telegramConfigured: boolean;
        telegramTokenHint: string;
        telegramChatId: string;
        discordConfigured: boolean;
        discordUrlHint: string;
        events: {
          onQuestion: boolean;
          onBudget: boolean;
          onRunDone: boolean;
          onError: boolean;
        };
      };
    }>("/api/notifications", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  testNotifications: () =>
    jsonFetch<{
      ok: boolean;
      channels: {
        telegram?: { ok: boolean; detail: string };
        discord?: { ok: boolean; detail: string };
      };
    }>("/api/notifications/test", { method: "POST" }),

  getAuditLog: (limit = 150, action?: string) =>
    jsonFetch<{
      entries: Array<{
        ts: string;
        actor: string;
        action: string;
        target?: string;
        status: "ok" | "error";
        detail?: string;
      }>;
    }>(
      `/api/audit?limit=${limit}${action ? `&action=${encodeURIComponent(action)}` : ""}`,
    ),
};

export async function streamThreadRun(params: {
  threadId: string;
  body: Record<string, unknown>;
  signal: AbortSignal;
  onRunId: (runId: string) => void;
  onDelta?: (delta: string) => void;
  onEvent: (ev: AgentEvent) => void;
}): Promise<void> {
  const res = await fetch(`/api/threads/${encodeURIComponent(params.threadId)}/stream`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(params.body),
    signal: params.signal,
  });

  if (!res.ok || !res.body) {
    const err = await res.json().catch(() => ({ error: `HTTP ${res.status}` }));
    throw new Error((err as { error?: string }).error || `Stream failed (${res.status})`);
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buf = "";

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buf += decoder.decode(value, { stream: true });
    const frames = buf.split(/\r?\n\r?\n/);
    buf = frames.pop() ?? "";

    for (const frame of frames) {
      let eventType = "message";
      const dataLines: string[] = [];
      for (const line of frame.split(/\r?\n/)) {
        if (line.startsWith("event:")) eventType = line.slice(6).trim();
        else if (line.startsWith("data:")) dataLines.push(line.slice(5).trim());
      }
      const raw = dataLines.join("\n");
      if (!raw) continue;
      const parsed = JSON.parse(raw) as unknown;
      if (eventType === "run" && typeof parsed === "object" && parsed !== null) {
        const rid = (parsed as { runId?: string }).runId;
        if (rid) params.onRunId(rid);
      } else if (eventType === "ai_delta" && typeof parsed === "object" && parsed !== null) {
        const delta = (parsed as { delta?: string }).delta;
        if (delta && params.onDelta) params.onDelta(delta);
      } else if (eventType === "agent_event") {
        params.onEvent(parsed as AgentEvent);
      }
    }
  }
}
