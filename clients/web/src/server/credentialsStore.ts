import fs from "node:fs/promises";
import path from "node:path";
import { parseEnvFile } from "./config.js";

export interface CredentialFieldDef {
  key: string;
  label: string;
  group: "llm" | "custom_llm" | "service" | "profile";
  secret: boolean;
  placeholder?: string;
}

export const CREDENTIAL_CATALOG: CredentialFieldDef[] = [
  // Primary Cloud LLM Providers (exact Decepticon .env names)
  { key: "ANTHROPIC_API_KEY", label: "Anthropic (Claude)", group: "llm", secret: true, placeholder: "sk-ant-..." },
  { key: "OPENAI_API_KEY", label: "OpenAI (GPT)", group: "llm", secret: true, placeholder: "sk-..." },
  { key: "GEMINI_API_KEY", label: "Google Gemini", group: "llm", secret: true, placeholder: "AIza..." },
  { key: "OPENROUTER_API_KEY", label: "OpenRouter", group: "llm", secret: true, placeholder: "sk-or-..." },
  { key: "DEEPSEEK_API_KEY", label: "DeepSeek", group: "llm", secret: true, placeholder: "sk-..." },
  { key: "XAI_API_KEY", label: "xAI (Grok)", group: "llm", secret: true, placeholder: "xai-..." },
  { key: "MISTRAL_API_KEY", label: "Mistral AI", group: "llm", secret: true, placeholder: "..." },
  { key: "GROQ_API_KEY", label: "Groq", group: "llm", secret: true, placeholder: "gsk_..." },
  { key: "NVIDIA_API_KEY", label: "NVIDIA NIM", group: "llm", secret: true, placeholder: "nvapi-..." },

  // Custom OpenAI-compatible Gateway & Ollama
  { key: "OPENAI_COMPAT_GATEWAY_API_BASE", label: "OpenAI-Compat Base URL", group: "custom_llm", secret: false, placeholder: "https://gateway.example.com/v1" },
  { key: "OPENAI_COMPAT_GATEWAY_API_KEY", label: "OpenAI-Compat API Key", group: "custom_llm", secret: true, placeholder: "sk-..." },
  { key: "OPENAI_COMPAT_GATEWAY_MODEL", label: "OpenAI-Compat Model", group: "custom_llm", secret: false, placeholder: "gpt-4o-mini" },
  { key: "OLLAMA_API_BASE", label: "Ollama Base URL", group: "custom_llm", secret: false, placeholder: "http://host.docker.internal:11434" },
  { key: "OLLAMA_MODEL", label: "Ollama Model", group: "custom_llm", secret: false, placeholder: "qwen2.5-coder:32b" },

  // Model Tier Profile
  { key: "DECEPTICON_PROFILE", label: "Model Profile", group: "profile", secret: false, placeholder: "eco | max | test" },

  // Internal Decepticon Service Credentials
  { key: "NEO4J_PASSWORD", label: "Neo4j Password", group: "service", secret: true, placeholder: "neo4j-password" },
  { key: "LITELLM_MASTER_KEY", label: "LiteLLM Master Key", group: "service", secret: true, placeholder: "sk-decepticon-..." },
  { key: "SANDBOX_TOKEN", label: "Kali Sandbox Bearer Token", group: "service", secret: true, placeholder: "optional token" },
  { key: "DECEPTICON_QUANTUM_API_TOKEN", label: "Runtime / Quantum API Key", group: "service", secret: true, placeholder: "optional x-api-key" },
];

const ALLOWED_KEYS = new Set(CREDENTIAL_CATALOG.map((c) => c.key));

export interface CredentialStatusItem {
  key: string;
  label: string;
  group: CredentialFieldDef["group"];
  secret: boolean;
  placeholder?: string;
  configured: boolean;
  masked: string;
  value?: string;
}

export function isPlaceholderValue(val: string | undefined): boolean {
  if (!val) return true;
  const v = val.trim().toLowerCase();
  return !v || v.startsWith("your-") || v.endsWith("-here") || v === "changeme";
}

export function maskSecret(val: string): string {
  const s = val.trim();
  if (s.length <= 8) return "••••••••";
  return `${s.slice(0, 4)}••••${s.slice(-4)}`;
}

export function sanitizeEnvValue(val: string): string {
  if (/[\r\n\0]/.test(val)) {
    throw new Error("Environment values must not contain newline or null characters.");
  }
  return val.trim();
}

export function readCredentialsStatus(
  envFilePath: string,
  runtimeFallback: Record<string, string | undefined> = {},
): CredentialStatusItem[] {
  const fileVars = parseEnvFile(envFilePath);

  return CREDENTIAL_CATALOG.map((def) => {
    const raw = fileVars[def.key] ?? runtimeFallback[def.key] ?? "";
    const configured = !isPlaceholderValue(raw);
    return {
      key: def.key,
      label: def.label,
      group: def.group,
      secret: def.secret,
      placeholder: def.placeholder,
      configured,
      masked: configured ? (def.secret ? maskSecret(raw) : raw) : "",
      ...(def.secret ? {} : { value: configured ? raw : "" }),
    };
  });
}

/**
 * Safely upserts or removes key=value lines in a `.env` file while preserving
 * existing comments and unrelated settings, writing with mode 0600.
 */
export async function updateEnvFile(
  envFilePath: string,
  updates: Record<string, string | null>,
  allowedKeys?: Set<string>,
): Promise<string[]> {
  const changed: string[] = [];
  const cleanUpdates = new Map<string, string | null>();

  for (const [k, v] of Object.entries(updates)) {
    if (allowedKeys && !allowedKeys.has(k)) {
      throw new Error(`Unsupported credential key: ${k}`);
    }
    if (!/^[A-Z][A-Za-z0-9_]{1,63}$/.test(k)) {
      throw new Error(`Invalid env key name: ${k}`);
    }
    if (v === null) {
      cleanUpdates.set(k, null);
      changed.push(k);
    } else if (typeof v === "string") {
      const sanitized = sanitizeEnvValue(v);
      if (sanitized.length > 0) {
        cleanUpdates.set(k, sanitized);
        changed.push(k);
      }
    }
  }

  if (cleanUpdates.size === 0) return [];

  await fs.mkdir(path.dirname(envFilePath), { recursive: true });
  let existingLines: string[] = [];
  try {
    const content = await fs.readFile(envFilePath, "utf-8");
    existingLines = content.split(/\r?\n/);
  } catch {
    existingLines = ["# Managed by Decepticon Web Console"];
  }

  const remaining = new Map(cleanUpdates);
  const nextLines: string[] = [];

  for (const line of existingLines) {
    const match = line.match(/^\s*#?\s*([A-Z][A-Za-z0-9_]*)\s*=/);
    if (match && remaining.has(match[1])) {
      const key = match[1];
      const nextVal = remaining.get(key);
      remaining.delete(key);
      if (nextVal !== null && nextVal !== undefined) {
        nextLines.push(`${key}=${nextVal}`);
      }
      continue;
    }
    nextLines.push(line);
  }

  for (const [key, val] of remaining.entries()) {
    if (val !== null) {
      nextLines.push(`${key}=${val}`);
    }
  }

  const output = nextLines.join("\n").replace(/\n+$/, "") + "\n";
  await fs.writeFile(envFilePath, output, { encoding: "utf-8", mode: 0o600 });
  await fs.chmod(envFilePath, 0o600).catch(() => {});
  return changed;
}

export async function updateDecepticonCredentials(
  envFilePath: string,
  updates: Record<string, string | null>,
): Promise<string[]> {
  return updateEnvFile(envFilePath, updates, ALLOWED_KEYS);
}
