import type { AppConfig } from "./config.js";
import { parseEnvFile } from "./config.js";
import { isPlaceholderValue } from "./credentialsStore.js";

export interface KeyTestResult {
  key: string;
  ok: boolean;
  status?: number;
  latencyMs: number;
  detail: string;
  modelsCount?: number;
}

async function probeJsonEndpoint(
  url: string,
  init: RequestInit,
  countPath?: (body: unknown) => number | undefined,
): Promise<{ ok: boolean; status?: number; latencyMs: number; detail: string; modelsCount?: number }> {
  const start = Date.now();
  try {
    const res = await fetch(url, {
      ...init,
      signal: AbortSignal.timeout(8000),
    });
    const latencyMs = Date.now() - start;
    const text = await res.text();
    let parsed: unknown = null;
    try {
      parsed = JSON.parse(text);
    } catch {
      // non-JSON error
    }

    if (res.ok) {
      const modelsCount = countPath ? countPath(parsed) : undefined;
      return {
        ok: true,
        status: res.status,
        latencyMs,
        detail:
          modelsCount !== undefined
            ? `Valid (${modelsCount} models available)`
            : "Connection & key verified",
        modelsCount,
      };
    }

    const errMsg =
      typeof parsed === "object" &&
      parsed !== null &&
      "error" in parsed &&
      typeof (parsed as { error?: { message?: string } | string }).error === "object"
        ? String(((parsed as { error?: { message?: string } }).error?.message ?? text).slice(0, 160))
        : text.slice(0, 160);

    return {
      ok: false,
      status: res.status,
      latencyMs,
      detail: `HTTP ${res.status}: ${errMsg || res.statusText}`,
    };
  } catch (err) {
    return {
      ok: false,
      latencyMs: Date.now() - start,
      detail: err instanceof Error ? err.message : "Network error",
    };
  }
}

const dataArrayCount = (body: unknown): number | undefined => {
  if (typeof body === "object" && body !== null && "data" in body && Array.isArray((body as { data: unknown }).data)) {
    return (body as { data: unknown[] }).data.length;
  }
  return undefined;
};

export async function testCredentialKey(
  config: AppConfig,
  key: string,
  overrideValue?: string,
  overrideBaseUrl?: string,
): Promise<KeyTestResult> {
  const fileVars = parseEnvFile(config.decepticonEnvFile);
  const val = (overrideValue?.trim() || fileVars[key] || "").trim();

  if (isPlaceholderValue(val)) {
    return {
      key,
      ok: false,
      latencyMs: 0,
      detail: "No key configured yet. Enter a key first.",
    };
  }

  let res: Omit<KeyTestResult, "key">;

  switch (key) {
    case "ANTHROPIC_API_KEY":
      res = await probeJsonEndpoint(
        "https://api.anthropic.com/v1/models",
        {
          headers: {
            "x-api-key": val,
            "anthropic-version": "2023-06-01",
          },
        },
        dataArrayCount,
      );
      break;

    case "OPENAI_API_KEY":
      res = await probeJsonEndpoint(
        "https://api.openai.com/v1/models",
        { headers: { Authorization: `Bearer ${val}` } },
        dataArrayCount,
      );
      break;

    case "GEMINI_API_KEY":
      res = await probeJsonEndpoint(
        `https://generativelanguage.googleapis.com/v1beta/models?key=${encodeURIComponent(val)}`,
        {},
        (body) =>
          typeof body === "object" &&
          body !== null &&
          "models" in body &&
          Array.isArray((body as { models: unknown }).models)
            ? (body as { models: unknown[] }).models.length
            : undefined,
      );
      break;

    case "OPENROUTER_API_KEY":
      res = await probeJsonEndpoint("https://openrouter.ai/api/v1/auth/key", {
        headers: { Authorization: `Bearer ${val}` },
      });
      break;

    case "DEEPSEEK_API_KEY":
      res = await probeJsonEndpoint(
        "https://api.deepseek.com/v1/models",
        { headers: { Authorization: `Bearer ${val}` } },
        dataArrayCount,
      );
      break;

    case "XAI_API_KEY":
      res = await probeJsonEndpoint(
        "https://api.x.ai/v1/models",
        { headers: { Authorization: `Bearer ${val}` } },
        dataArrayCount,
      );
      break;

    case "MISTRAL_API_KEY":
      res = await probeJsonEndpoint(
        "https://api.mistral.ai/v1/models",
        { headers: { Authorization: `Bearer ${val}` } },
        dataArrayCount,
      );
      break;

    case "GROQ_API_KEY":
      res = await probeJsonEndpoint(
        "https://api.groq.com/openai/v1/models",
        { headers: { Authorization: `Bearer ${val}` } },
        dataArrayCount,
      );
      break;

    case "NVIDIA_API_KEY":
      res = await probeJsonEndpoint(
        "https://integrate.api.nvidia.com/v1/models",
        { headers: { Authorization: `Bearer ${val}` } },
        dataArrayCount,
      );
      break;

    case "OPENAI_COMPAT_GATEWAY_API_KEY": {
      const base = (
        overrideBaseUrl?.trim() ||
        fileVars.OPENAI_COMPAT_GATEWAY_API_BASE ||
        ""
      ).replace(/\/$/, "");
      if (!base) {
        return {
          key,
          ok: false,
          latencyMs: 0,
          detail: "Set OPENAI_COMPAT_GATEWAY_API_BASE first.",
        };
      }
      res = await probeJsonEndpoint(
        `${base}/models`,
        { headers: { Authorization: `Bearer ${val}` } },
        dataArrayCount,
      );
      break;
    }

    case "OLLAMA_API_BASE": {
      const base = val.replace(/\/$/, "");
      res = await probeJsonEndpoint(`${base}/api/tags`, {}, (body) =>
        typeof body === "object" &&
        body !== null &&
        "models" in body &&
        Array.isArray((body as { models: unknown }).models)
          ? (body as { models: unknown[] }).models.length
          : undefined,
      );
      break;
    }

    case "NEO4J_PASSWORD": {
      const auth = Buffer.from(`${config.neo4jUser}:${val}`, "utf-8").toString("base64");
      res = await probeJsonEndpoint(
        `${config.neo4jHttpUrl}/db/${encodeURIComponent(config.neo4jDatabase)}/tx/commit`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Basic ${auth}`,
          },
          body: JSON.stringify({ statements: [{ statement: "RETURN 1 AS ok" }] }),
        },
      );
      break;
    }

    case "LITELLM_MASTER_KEY":
      res = await probeJsonEndpoint(
        `${config.litellmUrl}/v1/models`,
        { headers: { Authorization: `Bearer ${val}` } },
        dataArrayCount,
      );
      break;

    case "SANDBOX_TOKEN":
      res = await probeJsonEndpoint(`${config.sandboxUrl}/docs`, {
        headers: { Authorization: `Bearer ${val}` },
      });
      break;

    case "DECEPTICON_QUANTUM_API_TOKEN":
      res = await probeJsonEndpoint(`${config.decepticonApiUrl}/ok`, {
        headers: { "x-api-key": val },
      });
      break;

    default:
      res = {
        ok: false,
        latencyMs: 0,
        detail: `No live connectivity probe defined for ${key}.`,
      };
  }

  return { key, ...res };
}
