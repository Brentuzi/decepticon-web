import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import type {
  LLMProfileItem,
  LLMProviderPreset,
  ReasoningEffort,
} from "../shared/types.js";
import type { AppConfig } from "./config.js";
import { parseEnvFile } from "./config.js";
import { isPlaceholderValue, updateEnvFile } from "./credentialsStore.js";
import { testCredentialKey } from "./keyTester.js";

interface StoredLLMProfile {
  id: string;
  name: string;
  provider: LLMProviderPreset;
  model: string;
  baseUrl?: string;
  apiKey: string;
  effort: ReasoningEffort;
  timeoutSec: number;
  priority: number;
  active: boolean;
  health: LLMProfileItem["health"];
  lastError?: string;
  lastLatencyMs?: number;
  updatedAt: string;
}

export interface ProviderPresetMeta {
  id: LLMProviderPreset;
  label: string;
  badge: string;
  envKey: string;
  needsKey: boolean;
  needsBaseUrl: boolean;
  defaultBaseUrl?: string;
  litellmPrefix: string;
  suggestedModels: string[];
}

export const PROVIDER_PRESETS: Record<LLMProviderPreset, ProviderPresetMeta> = {
  anthropic: {
    id: "anthropic",
    label: "Anthropic (Claude)",
    badge: "ANTHROPIC",
    envKey: "ANTHROPIC_API_KEY",
    needsKey: true,
    needsBaseUrl: false,
    litellmPrefix: "anthropic",
    suggestedModels: ["claude-sonnet-4-6", "claude-opus-4-6", "claude-haiku-4-5"],
  },
  openai: {
    id: "openai",
    label: "OpenAI",
    badge: "OPENAI",
    envKey: "OPENAI_API_KEY",
    needsKey: true,
    needsBaseUrl: false,
    litellmPrefix: "openai",
    suggestedModels: ["gpt-5.4", "gpt-5.4-mini", "gpt-4.1", "o3"],
  },
  gemini: {
    id: "gemini",
    label: "Google Gemini",
    badge: "GEMINI",
    envKey: "GEMINI_API_KEY",
    needsKey: true,
    needsBaseUrl: false,
    litellmPrefix: "gemini",
    suggestedModels: ["gemini-2.5-pro", "gemini-2.5-flash"],
  },
  openrouter: {
    id: "openrouter",
    label: "OpenRouter",
    badge: "OPENROUTER",
    envKey: "OPENROUTER_API_KEY",
    needsKey: true,
    needsBaseUrl: false,
    litellmPrefix: "openrouter",
    suggestedModels: [
      "anthropic/claude-sonnet-4.6",
      "openai/gpt-5.4",
      "deepseek/deepseek-r1",
      "google/gemini-2.5-pro",
    ],
  },
  deepseek: {
    id: "deepseek",
    label: "DeepSeek",
    badge: "DEEPSEEK",
    envKey: "DEEPSEEK_API_KEY",
    needsKey: true,
    needsBaseUrl: false,
    litellmPrefix: "deepseek",
    suggestedModels: ["deepseek-chat", "deepseek-reasoner"],
  },
  xai: {
    id: "xai",
    label: "xAI (Grok)",
    badge: "XAI",
    envKey: "XAI_API_KEY",
    needsKey: true,
    needsBaseUrl: false,
    litellmPrefix: "xai",
    suggestedModels: ["grok-3", "grok-3-mini"],
  },
  mistral: {
    id: "mistral",
    label: "Mistral AI",
    badge: "MISTRAL",
    envKey: "MISTRAL_API_KEY",
    needsKey: true,
    needsBaseUrl: false,
    litellmPrefix: "mistral",
    suggestedModels: ["mistral-large-latest", "codestral-latest"],
  },
  groq: {
    id: "groq",
    label: "Groq",
    badge: "GROQ",
    envKey: "GROQ_API_KEY",
    needsKey: true,
    needsBaseUrl: false,
    litellmPrefix: "groq",
    suggestedModels: ["llama-3.3-70b-versatile", "qwen-qwq-32b"],
  },
  nvidia: {
    id: "nvidia",
    label: "NVIDIA NIM",
    badge: "NVIDIA",
    envKey: "NVIDIA_API_KEY",
    needsKey: true,
    needsBaseUrl: false,
    litellmPrefix: "nvidia_nim",
    suggestedModels: ["meta/llama-3.3-70b-instruct", "deepseek-ai/deepseek-r1"],
  },
  "openai-compat": {
    id: "openai-compat",
    label: "Custom OpenAI-Compatible",
    badge: "OPENAI-COMPAT",
    envKey: "OPENAI_COMPAT_GATEWAY_API_KEY",
    needsKey: true,
    needsBaseUrl: true,
    defaultBaseUrl: "https://gateway.example.com/v1",
    litellmPrefix: "openai",
    suggestedModels: ["gpt-4o-mini", "qwen3-coder-30b"],
  },
  ollama: {
    id: "ollama",
    label: "Ollama (Local)",
    badge: "OLLAMA",
    envKey: "OLLAMA_API_BASE",
    needsKey: false,
    needsBaseUrl: true,
    defaultBaseUrl: "http://host.docker.internal:11434",
    litellmPrefix: "ollama",
    suggestedModels: ["qwen2.5-coder:32b", "deepseek-r1:32b", "llama3.3:70b"],
  },
};

function keyHint(apiKey: string): string {
  const s = apiKey.trim();
  if (!s || isPlaceholderValue(s)) return "";
  if (s.length <= 4) return "••••";
  return `...${s.slice(-4)}`;
}

function toPublicProfile(p: StoredLLMProfile): LLMProfileItem {
  const meta = PROVIDER_PRESETS[p.provider];
  const hasKey = !meta.needsKey || !isPlaceholderValue(p.apiKey);
  return {
    id: p.id,
    name: p.name,
    provider: p.provider,
    model: p.model,
    baseUrl: p.baseUrl,
    effort: p.effort,
    timeoutSec: p.timeoutSec,
    priority: p.priority,
    active: p.active,
    hasKey,
    apiKeyHint: meta.needsKey ? keyHint(p.apiKey) : "local",
    health: !hasKey ? "no_key" : p.health,
    lastError: p.lastError,
    lastLatencyMs: p.lastLatencyMs,
    updatedAt: p.updatedAt,
  };
}

export class LLMProfileStore {
  constructor(private readonly config: AppConfig) {}

  private storePath(): string {
    return path.join(path.dirname(this.config.decepticonEnvFile), "web-llm-profiles.json");
  }

  private async readStored(): Promise<StoredLLMProfile[]> {
    const file = this.storePath();
    try {
      const raw = await fs.readFile(file, "utf-8");
      const parsed = JSON.parse(raw) as unknown;
      if (Array.isArray(parsed)) {
        return (parsed as StoredLLMProfile[]).sort((a, b) => a.priority - b.priority);
      }
    } catch {
      // First run — bootstrap any existing real keys from ~/.decepticon/.env
    }

    const envVars = parseEnvFile(this.config.decepticonEnvFile);
    const bootstrapped: StoredLLMProfile[] = [];
    let prio = 0;

    for (const meta of Object.values(PROVIDER_PRESETS)) {
      const val = envVars[meta.envKey];
      if (!val || isPlaceholderValue(val)) continue;
      if (meta.id === "ollama") {
        bootstrapped.push({
          id: `prof-${meta.id}`,
          name: meta.label,
          provider: meta.id,
          model: envVars.OLLAMA_MODEL || meta.suggestedModels[0],
          baseUrl: val,
          apiKey: "",
          effort: "auto",
          timeoutSec: 600,
          priority: prio,
          active: prio === 0,
          health: "untested",
          updatedAt: new Date().toISOString(),
        });
      } else {
        bootstrapped.push({
          id: `prof-${meta.id}`,
          name: meta.label,
          provider: meta.id,
          model:
            meta.id === "openai-compat"
              ? envVars.OPENAI_COMPAT_GATEWAY_MODEL || meta.suggestedModels[0]
              : meta.suggestedModels[0],
          baseUrl:
            meta.id === "openai-compat"
              ? envVars.OPENAI_COMPAT_GATEWAY_API_BASE || meta.defaultBaseUrl
              : undefined,
          apiKey: val,
          effort: "auto",
          timeoutSec: 600,
          priority: prio,
          active: prio === 0,
          health: "untested",
          updatedAt: new Date().toISOString(),
        });
      }
      prio++;
    }

    return bootstrapped;
  }

  private async writeStored(profiles: StoredLLMProfile[]): Promise<void> {
    const file = this.storePath();
    await fs.mkdir(path.dirname(file), { recursive: true });
    await fs.writeFile(file, JSON.stringify(profiles, null, 2) + "\n", {
      encoding: "utf-8",
      mode: 0o600,
    });
    await fs.chmod(file, 0o600).catch(() => {});
  }

  /**
   * Synchronizes all configured profiles, the active ★ profile's settings,
   * and the ordered fallback chain into `~/.decepticon/.env`.
   */
  async syncToDecepticonEnv(
    profiles: StoredLLMProfile[],
    decepticonProfileTier?: string,
  ): Promise<void> {
    const updates: Record<string, string | null> = {};

    // Write every profile's provider key/endpoint (active profile wins if same provider has duplicates)
    const orderedForEnv = [...profiles].sort((a, b) => Number(a.active) - Number(b.active));
    for (const p of orderedForEnv) {
      const meta = PROVIDER_PRESETS[p.provider];
      if (!meta) continue;
      if (p.provider === "ollama") {
        if (p.baseUrl?.trim()) updates.OLLAMA_API_BASE = p.baseUrl.trim();
        if (p.model.trim()) updates.OLLAMA_MODEL = p.model.trim();
      } else if (p.provider === "openai-compat") {
        if (p.baseUrl?.trim()) updates.OPENAI_COMPAT_GATEWAY_API_BASE = p.baseUrl.trim();
        if (!isPlaceholderValue(p.apiKey)) updates.OPENAI_COMPAT_GATEWAY_API_KEY = p.apiKey.trim();
        if (p.model.trim()) updates.OPENAI_COMPAT_GATEWAY_MODEL = p.model.trim();
      } else {
        if (!isPlaceholderValue(p.apiKey)) {
          updates[meta.envKey] = p.apiKey.trim();
        }
      }
    }

    const active = profiles.find((p) => p.active) ?? profiles[0];
    if (active) {
      updates.DECEPTICON_LLM__EFFORT = active.effort;
      updates.DECEPTICON_LLM__TIMEOUT = String(active.timeoutSec || 600);
    }

    // Build fallback chain from non-active profiles in priority order
    const fallbacks = profiles
      .filter((p) => p.id !== active?.id && p.model.trim())
      .sort((a, b) => a.priority - b.priority)
      .map((p) => {
        const prefix = PROVIDER_PRESETS[p.provider]?.litellmPrefix;
        return p.model.includes("/") || !prefix ? p.model : `${prefix}/${p.model}`;
      });
    if (fallbacks.length > 0) {
      updates.DECEPTICON_LLM__FALLBACK_MODELS = JSON.stringify(fallbacks);
    }

    if (decepticonProfileTier && ["eco", "max", "test"].includes(decepticonProfileTier)) {
      updates.DECEPTICON_PROFILE = decepticonProfileTier;
    }

    if (Object.keys(updates).length > 0) {
      await updateEnvFile(this.config.decepticonEnvFile, updates);
      this.config.decepticonEnvDetected = true;
    }
  }

  async list(): Promise<{
    profiles: LLMProfileItem[];
    decepticonProfile: string;
    envFile: string;
  }> {
    const stored = await this.readStored();
    const envVars = parseEnvFile(this.config.decepticonEnvFile);
    return {
      profiles: stored.map(toPublicProfile),
      decepticonProfile: envVars.DECEPTICON_PROFILE || "eco",
      envFile: this.config.decepticonEnvFile,
    };
  }

  async create(input: {
    name: string;
    provider: LLMProviderPreset;
    model: string;
    baseUrl?: string;
    apiKey?: string;
    effort?: ReasoningEffort;
    timeoutSec?: number;
    setActive?: boolean;
  }): Promise<LLMProfileItem> {
    if (!PROVIDER_PRESETS[input.provider]) {
      throw new Error(`Unsupported provider: ${input.provider}`);
    }
    if (!input.model?.trim()) {
      throw new Error("Model name is required.");
    }

    const stored = await this.readStored();
    const makeActive = Boolean(input.setActive) || stored.length === 0;
    if (makeActive) {
      for (const p of stored) p.active = false;
    }

    const meta = PROVIDER_PRESETS[input.provider];
    const created: StoredLLMProfile = {
      id: `llm-${crypto.randomBytes(4).toString("hex")}`,
      name: input.name?.trim() || `${meta.label} (${input.model.trim()})`,
      provider: input.provider,
      model: input.model.trim(),
      baseUrl: input.baseUrl?.trim() || meta.defaultBaseUrl,
      apiKey: (input.apiKey ?? "").trim(),
      effort: input.effort || "auto",
      timeoutSec: Number(input.timeoutSec) || 600,
      priority: stored.length,
      active: makeActive,
      health: "untested",
      updatedAt: new Date().toISOString(),
    };

    const next = [...stored, created];
    await this.writeStored(next);
    await this.syncToDecepticonEnv(next);
    return toPublicProfile(created);
  }

  async update(
    id: string,
    input: Partial<{
      name: string;
      provider: LLMProviderPreset;
      model: string;
      baseUrl: string;
      apiKey: string;
      effort: ReasoningEffort;
      timeoutSec: number;
    }>,
  ): Promise<LLMProfileItem> {
    const stored = await this.readStored();
    const target = stored.find((p) => p.id === id);
    if (!target) throw new Error(`Profile "${id}" not found.`);

    if (input.provider && !PROVIDER_PRESETS[input.provider]) {
      throw new Error(`Unsupported provider: ${input.provider}`);
    }
    if (input.name !== undefined && input.name.trim()) target.name = input.name.trim();
    if (input.provider) target.provider = input.provider;
    if (input.model !== undefined && input.model.trim()) target.model = input.model.trim();
    if (input.baseUrl !== undefined) target.baseUrl = input.baseUrl.trim() || undefined;
    if (input.apiKey !== undefined && input.apiKey.trim()) {
      target.apiKey = input.apiKey.trim();
      target.health = "untested";
      target.lastError = undefined;
    }
    if (input.effort) target.effort = input.effort;
    if (input.timeoutSec !== undefined && Number(input.timeoutSec) > 0) {
      target.timeoutSec = Number(input.timeoutSec);
    }
    target.updatedAt = new Date().toISOString();

    await this.writeStored(stored);
    await this.syncToDecepticonEnv(stored);
    return toPublicProfile(target);
  }

  async remove(id: string): Promise<LLMProfileItem[]> {
    const stored = await this.readStored();
    const next = stored.filter((p) => p.id !== id);
    if (next.length > 0 && !next.some((p) => p.active)) {
      next[0].active = true;
    }
    next.forEach((p, idx) => {
      p.priority = idx;
    });
    await this.writeStored(next);
    await this.syncToDecepticonEnv(next);
    return next.map(toPublicProfile);
  }

  async activate(id: string): Promise<LLMProfileItem[]> {
    const stored = await this.readStored();
    const found = stored.find((p) => p.id === id);
    if (!found) throw new Error(`Profile "${id}" not found.`);
    for (const p of stored) p.active = p.id === id;
    await this.writeStored(stored);
    await this.syncToDecepticonEnv(stored);
    return stored.map(toPublicProfile);
  }

  async reorderAndTier(orderedIds: string[], decepticonProfile?: string): Promise<LLMProfileItem[]> {
    const stored = await this.readStored();
    const map = new Map(stored.map((p) => [p.id, p]));
    const reordered: StoredLLMProfile[] = [];
    for (const id of orderedIds) {
      const p = map.get(id);
      if (p) {
        reordered.push(p);
        map.delete(id);
      }
    }
    for (const rest of map.values()) reordered.push(rest);
    reordered.forEach((p, idx) => {
      p.priority = idx;
    });
    await this.writeStored(reordered);
    await this.syncToDecepticonEnv(reordered, decepticonProfile);
    return reordered.map(toPublicProfile);
  }

  async testProfile(id: string): Promise<{ profile: LLMProfileItem; detail: string; ok: boolean }> {
    const stored = await this.readStored();
    const target = stored.find((p) => p.id === id);
    if (!target) throw new Error(`Profile "${id}" not found.`);

    const meta = PROVIDER_PRESETS[target.provider];
    const valueToTest = target.provider === "ollama" ? target.baseUrl : target.apiKey;
    const res = await testCredentialKey(this.config, meta.envKey, valueToTest, target.baseUrl);

    target.health = res.ok ? "healthy" : "error";
    target.lastLatencyMs = res.latencyMs;
    target.lastError = res.ok ? undefined : res.detail;
    target.updatedAt = new Date().toISOString();

    await this.writeStored(stored);
    return {
      profile: toPublicProfile(target),
      ok: res.ok,
      detail: res.detail,
    };
  }

  /**
   * Fetches available model IDs live from the upstream provider API using
   * either a draft API key or a saved profile's stored key.
   */
  async fetchProviderModels(params: {
    provider: LLMProviderPreset;
    apiKey?: string;
    profileId?: string;
    baseUrl?: string;
  }): Promise<{ ok: boolean; models: string[]; latencyMs: number; detail: string }> {
    const meta = PROVIDER_PRESETS[params.provider];
    if (!meta) {
      return { ok: false, models: [], latencyMs: 0, detail: "Unknown provider" };
    }

    let key = params.apiKey?.trim() || "";
    let baseUrl = params.baseUrl?.trim() || meta.defaultBaseUrl || "";
    if ((!key || !baseUrl) && params.profileId) {
      const stored = await this.readStored();
      const found = stored.find((p) => p.id === params.profileId);
      if (found) {
        if (!key) key = found.apiKey;
        if (!baseUrl && found.baseUrl) baseUrl = found.baseUrl;
      }
    }

    if (meta.needsKey && isPlaceholderValue(key)) {
      return {
        ok: false,
        models: meta.suggestedModels,
        latencyMs: 0,
        detail: "Enter an API key first to fetch live models (showing curated defaults).",
      };
    }

    const start = Date.now();
    try {
      let url = "";
      const headers: Record<string, string> = {};

      switch (params.provider) {
        case "anthropic":
          url = "https://api.anthropic.com/v1/models";
          headers["x-api-key"] = key;
          headers["anthropic-version"] = "2023-06-01";
          break;
        case "openai":
          url = "https://api.openai.com/v1/models";
          headers.Authorization = `Bearer ${key}`;
          break;
        case "gemini":
          url = `https://generativelanguage.googleapis.com/v1beta/models?key=${encodeURIComponent(key)}`;
          break;
        case "openrouter":
          url = "https://openrouter.ai/api/v1/models";
          headers.Authorization = `Bearer ${key}`;
          break;
        case "deepseek":
          url = "https://api.deepseek.com/v1/models";
          headers.Authorization = `Bearer ${key}`;
          break;
        case "xai":
          url = "https://api.x.ai/v1/models";
          headers.Authorization = `Bearer ${key}`;
          break;
        case "mistral":
          url = "https://api.mistral.ai/v1/models";
          headers.Authorization = `Bearer ${key}`;
          break;
        case "groq":
          url = "https://api.groq.com/openai/v1/models";
          headers.Authorization = `Bearer ${key}`;
          break;
        case "nvidia":
          url = "https://integrate.api.nvidia.com/v1/models";
          headers.Authorization = `Bearer ${key}`;
          break;
        case "openai-compat":
          if (!baseUrl) {
            return { ok: false, models: [], latencyMs: 0, detail: "Base URL is required." };
          }
          url = `${baseUrl.replace(/\/$/, "")}/models`;
          headers.Authorization = `Bearer ${key}`;
          break;
        case "ollama":
          url = `${(baseUrl || "http://host.docker.internal:11434").replace(/\/$/, "")}/api/tags`;
          break;
      }

      const res = await fetch(url, { headers, signal: AbortSignal.timeout(8000) });
      const latencyMs = Date.now() - start;
      if (!res.ok) {
        const txt = await res.text().catch(() => "");
        return {
          ok: false,
          models: meta.suggestedModels,
          latencyMs,
          detail: `HTTP ${res.status}: ${txt.slice(0, 140)}`,
        };
      }

      const json = (await res.json()) as {
        data?: Array<{ id?: string }>;
        models?: Array<{ name?: string; id?: string }>;
      };

      let models: string[] = [];
      if (Array.isArray(json.data)) {
        models = json.data
          .map((m) => m.id)
          .filter((x): x is string => typeof x === "string" && x.length > 0);
      } else if (Array.isArray(json.models)) {
        models = json.models
          .map((m) => (m.id || m.name || "").replace(/^models\//, ""))
          .filter((x) => x.length > 0);
      }

      models = Array.from(new Set(models)).sort().slice(0, 150);
      return {
        ok: true,
        models: models.length > 0 ? models : meta.suggestedModels,
        latencyMs,
        detail: `Loaded ${models.length} models (${latencyMs}ms)`,
      };
    } catch (err) {
      return {
        ok: false,
        models: meta.suggestedModels,
        latencyMs: Date.now() - start,
        detail: err instanceof Error ? err.message : "Network error",
      };
    }
  }
}
