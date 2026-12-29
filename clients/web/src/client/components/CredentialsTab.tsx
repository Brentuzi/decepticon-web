import React, { useEffect, useState } from "react";
import { Check, Eye, EyeOff, KeyRound, Lock, Save, Sparkles, Trash2, Zap } from "lucide-react";
import { api } from "../api.js";
import type { Lang } from "../i18n.js";

interface CredentialItem {
  key: string;
  label: string;
  group: "llm" | "custom_llm" | "service" | "profile";
  secret: boolean;
  placeholder?: string;
  configured: boolean;
  masked: string;
  value?: string;
}

interface Props {
  lang: Lang;
  onUserUpdated: (user: string) => void;
}

function randomSecret(prefix: string): string {
  const bytes = new Uint8Array(18);
  crypto.getRandomValues(bytes);
  return prefix + Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("").slice(0, 24);
}

export function CredentialsTab({ lang, onUserUpdated }: Props) {
  const [envFile, setEnvFile] = useState("");
  const [items, setItems] = useState<CredentialItem[]>([]);
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [revealed, setRevealed] = useState<Record<string, boolean>>({});
  const [testingKey, setTestingKey] = useState<string | null>(null);
  const [testResults, setTestResults] = useState<
    Record<string, { ok: boolean; latencyMs: number; detail: string }>
  >({});
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null);

  // Operator login/password change form
  const [opUser, setOpUser] = useState("operator");
  const [curPass, setCurPass] = useState("");
  const [newPass, setNewPass] = useState("");
  const [confirmPass, setConfirmPass] = useState("");
  const [opNotice, setOpNotice] = useState<{ ok: boolean; text: string } | null>(null);
  const [opSaving, setOpSaving] = useState(false);

  const load = async () => {
    const res = await api.getCredentials();
    setEnvFile(res.envFile);
    setOpUser(res.operatorUser || "operator");
    setItems(res.items);

    const initDrafts: Record<string, string> = {};
    for (const item of res.items) {
      if (!item.secret && item.value) {
        initDrafts[item.key] = item.value;
      }
    }
    setDrafts(initDrafts);
  };

  useEffect(() => {
    void load();
  }, []);

  const handleSaveGroup = async (groupItems: CredentialItem[]) => {
    setSaving(true);
    setNotice(null);
    try {
      const updates: Record<string, string | null> = {};
      for (const item of groupItems) {
        const val = drafts[item.key];
        if (typeof val === "string" && val.trim().length > 0) {
          updates[item.key] = val.trim();
        }
      }
      if (Object.keys(updates).length === 0) {
        setNotice({
          ok: false,
          text:
            lang === "ru"
              ? "Введите хотя бы один новый ключ или значение для сохранения."
              : "Enter at least one new key or value to save.",
        });
        return;
      }
      const res = await api.saveCredentials(updates);
      setItems(res.items);
      // Clear secret draft inputs after save
      setDrafts((prev) => {
        const next = { ...prev };
        for (const item of groupItems) {
          if (item.secret) delete next[item.key];
        }
        return next;
      });
      setNotice({
        ok: true,
        text:
          lang === "ru"
            ? `Сохранено в ${envFile}: ${res.changed.join(", ")}. Сервисные секреты применены мгновенно.`
            : `Saved to ${envFile}: ${res.changed.join(", ")}. Service secrets hot-reloaded.`,
      });
    } catch (err) {
      setNotice({ ok: false, text: err instanceof Error ? err.message : "Save failed" });
    } finally {
      setSaving(false);
    }
  };

  const handleClearKey = async (key: string) => {
    setSaving(true);
    setNotice(null);
    try {
      const res = await api.saveCredentials({ [key]: null });
      setItems(res.items);
      setDrafts((prev) => {
        const next = { ...prev };
        delete next[key];
        return next;
      });
      setNotice({
        ok: true,
        text: lang === "ru" ? `Ключ ${key} удалён из .env.` : `Cleared ${key} from .env.`,
      });
    } catch (err) {
      setNotice({ ok: false, text: err instanceof Error ? err.message : "Delete failed" });
    } finally {
      setSaving(false);
    }
  };

  const handleGenerateServiceSecrets = () => {
    setDrafts((prev) => ({
      ...prev,
      NEO4J_PASSWORD: prev.NEO4J_PASSWORD || randomSecret("neo4j-"),
      LITELLM_MASTER_KEY: prev.LITELLM_MASTER_KEY || randomSecret("sk-decepticon-"),
    }));
  };

  const handleTestKey = async (key: string) => {
    setTestingKey(key);
    try {
      const res = await api.testCredential({
        key,
        value: drafts[key]?.trim() || undefined,
        baseUrl:
          key === "OPENAI_COMPAT_GATEWAY_API_KEY"
            ? drafts.OPENAI_COMPAT_GATEWAY_API_BASE?.trim() || undefined
            : undefined,
      });
      setTestResults((prev) => ({
        ...prev,
        [key]: { ok: res.ok, latencyMs: res.latencyMs, detail: res.detail },
      }));
    } catch (err) {
      setTestResults((prev) => ({
        ...prev,
        [key]: {
          ok: false,
          latencyMs: 0,
          detail: err instanceof Error ? err.message : "Probe error",
        },
      }));
    } finally {
      setTestingKey(null);
    }
  };

  const handleSaveOperatorAuth = async (e: React.FormEvent) => {
    e.preventDefault();
    setOpNotice(null);
    if (newPass.length < 8) {
      setOpNotice({
        ok: false,
        text:
          lang === "ru"
            ? "Новый пароль должен быть не короче 8 символов."
            : "New password must be at least 8 characters.",
      });
      return;
    }
    if (newPass !== confirmPass) {
      setOpNotice({
        ok: false,
        text: lang === "ru" ? "Пароли не совпадают." : "Passwords do not match.",
      });
      return;
    }
    setOpSaving(true);
    try {
      const res = await api.updateOperatorCredentials({
        currentPassword: curPass,
        newUsername: opUser,
        newPassword: newPass,
      });
      onUserUpdated(res.user);
      setCurPass("");
      setNewPass("");
      setConfirmPass("");
      setOpNotice({
        ok: true,
        text:
          lang === "ru"
            ? `Логин («${res.user}») и пароль веб-панели обновлены и сохранены на сервере!`
            : `Operator login ("${res.user}") & password updated and persisted!`,
      });
    } catch (err) {
      setOpNotice({ ok: false, text: err instanceof Error ? err.message : "Update failed" });
    } finally {
      setOpSaving(false);
    }
  };

  const llmItems = items.filter((i) => i.group === "llm");
  const customItems = items.filter((i) => i.group === "custom_llm" || i.group === "profile");
  const serviceItems = items.filter((i) => i.group === "service");

  const TESTABLE_KEYS = new Set([
    "ANTHROPIC_API_KEY",
    "OPENAI_API_KEY",
    "GEMINI_API_KEY",
    "OPENROUTER_API_KEY",
    "DEEPSEEK_API_KEY",
    "XAI_API_KEY",
    "MISTRAL_API_KEY",
    "GROQ_API_KEY",
    "NVIDIA_API_KEY",
    "OPENAI_COMPAT_GATEWAY_API_KEY",
    "OLLAMA_API_BASE",
    "NEO4J_PASSWORD",
    "LITELLM_MASTER_KEY",
    "SANDBOX_TOKEN",
    "DECEPTICON_QUANTUM_API_TOKEN",
  ]);

  const renderFieldRow = (item: CredentialItem) => {
    const isShown = Boolean(revealed[item.key]);
    const testRes = testResults[item.key];
    const canTest = TESTABLE_KEYS.has(item.key);
    return (
      <tr key={item.key}>
        <td style={{ width: 210 }}>
          <div style={{ fontWeight: 600 }}>{item.label}</div>
          <div style={{ fontSize: 11, color: "var(--text-muted)", fontFamily: "var(--mono)" }}>
            {item.key}
          </div>
        </td>
        <td style={{ width: 170 }}>
          {item.configured ? (
            <span className="status-pill confirmed">
              <Check size={11} /> {item.masked}
            </span>
          ) : (
            <span className="status-pill">{lang === "ru" ? "Не задан" : "Not set"}</span>
          )}
        </td>
        <td>
          {item.key === "DECEPTICON_PROFILE" ? (
            <select
              className="select"
              style={{ width: "100%" }}
              value={drafts[item.key] ?? item.value ?? "eco"}
              onChange={(e) => setDrafts((p) => ({ ...p, [item.key]: e.target.value }))}
            >
              <option value="eco">
                {lang === "ru"
                  ? "eco (сбалансированный — рекомендуется)"
                  : "eco (balanced tier routing — recommended)"}
              </option>
              <option value="max">
                {lang === "ru"
                  ? "max (все агенты на максимальной модели)"
                  : "max (every agent on highest-tier model)"}
              </option>
              <option value="test">
                {lang === "ru"
                  ? "test (дешёвые модели для тестов)"
                  : "test (low-cost models for development)"}
              </option>
            </select>
          ) : (
            <div>
              <div style={{ display: "flex", gap: 6 }}>
                <input
                  className="input"
                  type={item.secret && !isShown ? "password" : "text"}
                  style={{ flex: 1, fontFamily: "var(--mono)", fontSize: 12 }}
                  placeholder={
                    item.configured && item.secret
                      ? lang === "ru"
                        ? "Оставьте пустым чтобы не менять, или введите новый ключ…"
                        : "Leave blank to keep existing, or enter new key…"
                      : item.placeholder || ""
                  }
                  value={drafts[item.key] ?? ""}
                  onChange={(e) => setDrafts((p) => ({ ...p, [item.key]: e.target.value }))}
                />
                {canTest && (
                  <button
                    type="button"
                    className="btn btn-sm"
                    disabled={testingKey === item.key}
                    onClick={() => void handleTestKey(item.key)}
                    title={lang === "ru" ? "Проверить ключ сейчас" : "Test key live"}
                  >
                    <Zap size={12} /> {testingKey === item.key ? "…" : lang === "ru" ? "Тест" : "Test"}
                  </button>
                )}
                {item.secret && (
                  <button
                    type="button"
                    className="icon-btn"
                    title="Show / Hide"
                    onClick={() => setRevealed((p) => ({ ...p, [item.key]: !p[item.key] }))}
                  >
                    {isShown ? <EyeOff size={14} /> : <Eye size={14} />}
                  </button>
                )}
                {item.configured && (
                  <button
                    type="button"
                    className="icon-btn"
                    title={lang === "ru" ? "Удалить ключ" : "Clear key"}
                    onClick={() => void handleClearKey(item.key)}
                  >
                    <Trash2 size={14} />
                  </button>
                )}
              </div>
              {testRes && (
                <div
                  style={{
                    marginTop: 5,
                    fontSize: 11.5,
                    fontFamily: "var(--mono)",
                    color: testRes.ok ? "var(--ok-fg)" : "var(--crit-fg)",
                  }}
                >
                  {testRes.ok ? `✓ ${testRes.detail} (${testRes.latencyMs}ms)` : `✗ ${testRes.detail}`}
                </div>
              )}
            </div>
          )}
        </td>
      </tr>
    );
  };

  return (
    <div className="page-scroll">
      <div className="page-header">
        <div>
          <h1 className="page-title">
            {lang === "ru" ? "Ключи LLM и Креды" : "API Keys & Credentials"}
          </h1>
          <p className="page-sub">
            {lang === "ru"
              ? `Настройка API-ключей провайдеров (записываются в ${envFile || "~/.decepticon/.env"} с правами 0600) и смена пароля этой веб-панели`
              : `Configure Decepticon LLM provider keys (stored with chmod 600 in ${envFile || "~/.decepticon/.env"}) and Web UI operator credentials`}
          </p>
        </div>
      </div>

      {notice && (
        <div
          className={`status-pill ${notice.ok ? "confirmed" : "critical"}`}
          style={{
            display: "flex",
            padding: "9px 14px",
            borderRadius: 8,
            marginBottom: 16,
            fontSize: 12.5,
          }}
        >
          {notice.text}
        </div>
      )}

      {/* 1. Cloud LLM API Keys */}
      <div className="table-card" style={{ marginBottom: 18 }}>
        <div
          style={{
            padding: "12px 16px",
            borderBottom: "1px solid var(--border)",
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            gap: 10,
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <KeyRound size={16} />
            <strong>
              {lang === "ru"
                ? "1. API-ключи LLM-провайдеров (достаточно указать хотя бы один)"
                : "1. Cloud LLM Provider Keys (configure at least one)"}
            </strong>
          </div>
          <button
            className="btn btn-primary btn-sm"
            disabled={saving}
            onClick={() => void handleSaveGroup(llmItems)}
          >
            <Save size={13} /> {lang === "ru" ? "Сохранить LLM-ключи" : "Save LLM Keys"}
          </button>
        </div>
        <table className="data-table">
          <thead>
            <tr>
              <th>{lang === "ru" ? "Провайдер" : "Provider"}</th>
              <th>{lang === "ru" ? "Статус" : "Status"}</th>
              <th>{lang === "ru" ? "Ключ API" : "API Key"}</th>
            </tr>
          </thead>
          <tbody>{llmItems.map(renderFieldRow)}</tbody>
        </table>
      </div>

      {/* 2. Custom OpenAI-Compatible Endpoint, Ollama & Profile */}
      <div className="table-card" style={{ marginBottom: 18 }}>
        <div
          style={{
            padding: "12px 16px",
            borderBottom: "1px solid var(--border)",
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            gap: 10,
          }}
        >
          <strong>
            {lang === "ru"
              ? "2. Свой OpenAI-совместимый шлюз / Ollama и профиль моделей"
              : "2. Custom OpenAI-Compatible Gateway / Ollama & Profile"}
          </strong>
          <button
            className="btn btn-primary btn-sm"
            disabled={saving}
            onClick={() => void handleSaveGroup(customItems)}
          >
            <Save size={13} /> {lang === "ru" ? "Сохранить настройки" : "Save Settings"}
          </button>
        </div>
        <table className="data-table">
          <tbody>{customItems.map(renderFieldRow)}</tbody>
        </table>
      </div>

      <div className="two-col">
        {/* 3. Internal Decepticon Service Secrets */}
        <div className="table-card">
          <div
            style={{
              padding: "12px 16px",
              borderBottom: "1px solid var(--border)",
              display: "flex",
              justifyContent: "space-between",
              alignItems: "center",
              gap: 8,
              flexWrap: "wrap",
            }}
          >
            <strong>
              {lang === "ru" ? "3. Секреты сервисов Decepticon" : "3. Decepticon Service Secrets"}
            </strong>
            <div style={{ display: "flex", gap: 6 }}>
              <button
                type="button"
                className="btn btn-sm"
                onClick={handleGenerateServiceSecrets}
              >
                <Sparkles size={12} /> {lang === "ru" ? "Сгенерировать" : "Generate"}
              </button>
              <button
                className="btn btn-primary btn-sm"
                disabled={saving}
                onClick={() => void handleSaveGroup(serviceItems)}
              >
                <Save size={13} /> {lang === "ru" ? "Сохранить" : "Save"}
              </button>
            </div>
          </div>
          <table className="data-table">
            <tbody>{serviceItems.map(renderFieldRow)}</tbody>
          </table>
        </div>

        {/* 4. Operator Web UI Login / Password Change */}
        <form className="panel" onSubmit={(e) => void handleSaveOperatorAuth(e)}>
          <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 12 }}>
            <Lock size={16} />
            <h3 style={{ margin: 0 }}>
              {lang === "ru"
                ? "4. Смена логина и пароля этой веб-панели"
                : "4. Change Web Console Login & Password"}
            </h3>
          </div>

          <div className="field">
            <label>{lang === "ru" ? "Логин оператора" : "Operator Username"}</label>
            <input
              className="input"
              value={opUser}
              onChange={(e) => setOpUser(e.target.value)}
              required
            />
          </div>
          <div className="field">
            <label>{lang === "ru" ? "Текущий пароль" : "Current Password"}</label>
            <input
              type="password"
              className="input"
              value={curPass}
              onChange={(e) => setCurPass(e.target.value)}
              required
            />
          </div>
          <div className="form-grid">
            <div className="field">
              <label>{lang === "ru" ? "Новый пароль (от 8 симв.)" : "New Password (8+ chars)"}</label>
              <input
                type="password"
                className="input"
                value={newPass}
                onChange={(e) => setNewPass(e.target.value)}
                required
              />
            </div>
            <div className="field">
              <label>{lang === "ru" ? "Повторите новый пароль" : "Confirm New Password"}</label>
              <input
                type="password"
                className="input"
                value={confirmPass}
                onChange={(e) => setConfirmPass(e.target.value)}
                required
              />
            </div>
          </div>

          {opNotice && (
            <div
              className={`status-pill ${opNotice.ok ? "confirmed" : "critical"}`}
              style={{
                display: "flex",
                padding: "7px 11px",
                borderRadius: 7,
                marginBottom: 10,
                fontSize: 12,
              }}
            >
              {opNotice.text}
            </div>
          )}

          <button type="submit" className="btn btn-primary" disabled={opSaving}>
            <Save size={14} /> {lang === "ru" ? "Обновить логин и пароль" : "Update Login & Password"}
          </button>
        </form>
      </div>
    </div>
  );
}
