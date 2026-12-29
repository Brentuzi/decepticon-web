import type { ServiceProbe } from "../shared/types.js";
import type { AppConfig } from "./config.js";

export interface ModelOption {
  id: string;
  provider?: string;
}

export interface SpendMetrics {
  totalSpendUsd: number;
  totalTokens: number;
  totalRequests: number;
  byBucket: Array<{ label: string; tokens: number; spendUsd: number }>;
  byModel: Array<{ model: string; tokens: number; spendUsd: number }>;
}

export class LiteLLMClient {
  constructor(private readonly config: AppConfig) {}

  private headers(): Record<string, string> {
    const h: Record<string, string> = {
      Accept: "application/json",
    };
    if (this.config.litellmMasterKey) {
      h.Authorization = `Bearer ${this.config.litellmMasterKey}`;
    }
    return h;
  }

  async probeHealth(): Promise<ServiceProbe> {
    const start = Date.now();
    try {
      const res = await fetch(`${this.config.litellmUrl}/health/liveliness`, {
        headers: this.headers(),
        signal: AbortSignal.timeout(3000),
      });
      return {
        ok: res.ok,
        url: this.config.litellmUrl,
        latencyMs: Date.now() - start,
        detail: res.ok ? "Gateway Ready" : `HTTP ${res.status}`,
      };
    } catch (err) {
      return {
        ok: false,
        url: this.config.litellmUrl,
        latencyMs: Date.now() - start,
        detail: err instanceof Error ? err.message : "Unreachable",
      };
    }
  }

  async listModels(): Promise<ModelOption[]> {
    try {
      const res = await fetch(`${this.config.litellmUrl}/v1/models`, {
        headers: this.headers(),
        signal: AbortSignal.timeout(4000),
      });
      if (!res.ok) return [];
      const body = (await res.json()) as {
        data?: Array<{ id?: string; owned_by?: string }>;
      };
      return (body.data ?? [])
        .filter((m): m is { id: string; owned_by?: string } => typeof m.id === "string" && m.id.length > 0)
        .map((m) => ({ id: m.id, provider: m.owned_by }));
    } catch {
      return [];
    }
  }

  async getSpendMetrics(demoMode: boolean): Promise<SpendMetrics> {
    if (demoMode) {
      return {
        totalSpendUsd: 1.42,
        totalTokens: 284_600,
        totalRequests: 47,
        byBucket: [
          { label: "12:00", tokens: 32400, spendUsd: 0.14 },
          { label: "13:00", tokens: 58900, spendUsd: 0.28 },
          { label: "14:00", tokens: 74200, spendUsd: 0.39 },
          { label: "15:00", tokens: 48100, spendUsd: 0.23 },
          { label: "16:00", tokens: 41800, spendUsd: 0.22 },
          { label: "17:00", tokens: 29200, spendUsd: 0.16 },
        ],
        byModel: [
          { model: "claude-sonnet-4-6", tokens: 162_400, spendUsd: 0.86 },
          { model: "claude-opus-4-6", tokens: 48_200, spendUsd: 0.44 },
          { model: "gemini-2.5-flash", tokens: 74_000, spendUsd: 0.12 },
        ],
      };
    }

    try {
      const res = await fetch(`${this.config.litellmUrl}/spend/logs?summarize=false`, {
        headers: this.headers(),
        signal: AbortSignal.timeout(4000),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const logs = (await res.json()) as Array<{
        startTime?: string;
        model?: string;
        total_tokens?: number;
        spend?: number;
      }>;
      if (!Array.isArray(logs)) throw new Error("unexpected payload");

      let totalSpendUsd = 0;
      let totalTokens = 0;
      const bucketMap = new Map<string, { tokens: number; spendUsd: number }>();
      const modelMap = new Map<string, { tokens: number; spendUsd: number }>();

      for (const row of logs.slice(-300)) {
        const spend = Number(row.spend ?? 0) || 0;
        const tokens = Number(row.total_tokens ?? 0) || 0;
        totalSpendUsd += spend;
        totalTokens += tokens;

        const hour = row.startTime ? row.startTime.slice(11, 13) + ":00" : "now";
        const b = bucketMap.get(hour) ?? { tokens: 0, spendUsd: 0 };
        b.tokens += tokens;
        b.spendUsd += spend;
        bucketMap.set(hour, b);

        const mdl = row.model || "unknown";
        const m = modelMap.get(mdl) ?? { tokens: 0, spendUsd: 0 };
        m.tokens += tokens;
        m.spendUsd += spend;
        modelMap.set(mdl, m);
      }

      return {
        totalSpendUsd,
        totalTokens,
        totalRequests: logs.length,
        byBucket: Array.from(bucketMap.entries())
          .slice(-8)
          .map(([label, v]) => ({ label, ...v })),
        byModel: Array.from(modelMap.entries())
          .map(([model, v]) => ({ model, ...v }))
          .sort((a, b) => b.spendUsd - a.spendUsd)
          .slice(0, 6),
      };
    } catch {
      return {
        totalSpendUsd: 0,
        totalTokens: 0,
        totalRequests: 0,
        byBucket: [],
        byModel: [],
      };
    }
  }
}
