import React, { useEffect, useState } from "react";
import {
  ArrowDown,
  ArrowUp,
  Check,
  Eye,
  EyeOff,
  Lock,
  Plus,
  RefreshCw,
  RotateCw,
  Save,
  Sparkles,
  Star,
  Trash2,
  X,
  Zap,
} from "lucide-react";
import type {
  LLMProfileItem,
  LLMProviderPreset,
  ReasoningEffort,
} from "../../shared/types.js";
import { api } from "../api.js";
import type { Lang } from "../i18n.js";

interface PresetMeta {
  id: LLMProviderPreset;
  label: string;
  badge: string;
  envKey: string;
  needsKey: boolean;
  needsBaseUrl: boolean;
  defaultBaseUrl?: string;
  suggestedModels: string[];
}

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
  onProfilesChanged?: (profiles: LLMProfileItem[]) => void;
}

function randomSecret(prefix: string): string {
  const bytes = new Uint8Array(18);
  crypto.getRandomValues(bytes);
  return prefix + Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("").slice(0, 24);
}

export function CredentialsTab({ lang, onUserUpdated, onProfilesChanged }: Props) {
  const [subTab, setSubTab] = useState<"profiles" | "fallback" | "security">("profiles");

  // ARTEX-style LLM Profiles state
  const [profiles, setProfiles] = useState<LLMProfileItem[]>([]);
  const [presets, setPresets] = useState<PresetMeta[]>([]);
  const [tierProfile, setTierProfile] = useState<string>("eco");
  const [envFile, setEnvFile] = useState<string>("");
  const [needsLiteLlmRestart, setNeedsLiteLlmRestart] = useState(false);
  const [restartingLiteLlm, setRestartingLiteLlm] = useState(false);
  const [testingId, setTestingId] = useState<string | null>(null);
  const [banner, setBanner] = useState<{ ok: boolean; text: string } | null>(null);

  // Slide-over Create / Edit Profile Drawer
  const [sheetOpen, setSheetOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [formProvider, setFormProvider] = useState<LLMProviderPreset>("anthropic");
  const [formName, setFormName] = useState("");
  const [formModel, setFormModel] = useState("claude-sonnet-4-6");
  const [formBaseUrl, setFormBaseUrl] = useState("");
  const [formApiKey, setFormApiKey] = useState("");
  const [formShowKey, setFormShowKey] = useState(false);
  const [formEffort, setFormEffort] = useState<ReasoningEffort>("auto");
  const [formTimeout, setFormTimeout] = useState<number>(600);
  const [formModels, setFormModels] = useState<string[]>([]);
  const [fetchingModels, setFetchingModels] = useState(false);
  const [fetchHint, setFetchHint] = useState<string | null>(null);
  const [savingProfile, setSavingProfile] = useState(false);

  // Service secrets + Web UI operator auth (Tab 3)
  const [serviceItems, setServiceItems] = useState<CredentialItem[]>([]);
  const [serviceDrafts, setServiceDrafts] = useState<Record<string, string>>({});
  const [serviceRevealed, setServiceRevealed] = useState<Record<string, boolean>>({});
  const [serviceTestResults, setServiceTestResults] = useState<
    Record<string, { ok: boolean; latencyMs: number; detail: string }>
  >({});
  const [opUser, setOpUser] = useState("operator");
  const [curPass, setCurPass] = useState("");
  const [newPass, setNewPass] = useState("");
  const [confirmPass, setConfirmPass] = useState("");
  const [opNotice, setOpNotice] = useState<{ ok: boolean; text: string } | null>(null);
  const [opSaving, setOpSaving] = useState(false);

  const loadAll = async () => {
    const [pRes, cRes] = await Promise.all([api.getLlmProfiles(), api.getCredentials()]);
    setProfiles(pRes.profiles);
    setPresets(pRes.presets);
    setTierProfile(pRes.decepticonProfile || "eco");
    setEnvFile(pRes.envFile);
    onProfilesChanged?.(pRes.profiles);

    setOpUser(cRes.operatorUser || "operator");
    setServiceItems(cRes.items.filter((i) => i.group === "service"));
  };

  useEffect(() => {
    void loadAll();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const currentPreset = presets.find((p) => p.id === formProvider);

  const openCreateSheet = () => {
    const def = presets[0];
    setEditingId(null);
    setFormProvider(def?.id || "anthropic");
    setFormName("");
    setFormModel(def?.suggestedModels[0] || "claude-sonnet-4-6");
    setFormBaseUrl(def?.defaultBaseUrl || "");
    setFormApiKey("");
    setFormShowKey(false);
    setFormEffort("auto");
    setFormTimeout(600);
    setFormModels(def?.suggestedModels || []);
    setFetchHint(null);
    setSheetOpen(true);
  };

  const openEditSheet = (p: LLMProfileItem) => {
    const meta = presets.find((x) => x.id === p.provider);
    setEditingId(p.id);
    setFormProvider(p.provider);
    setFormName(p.name);
    setFormModel(p.model);
    setFormBaseUrl(p.baseUrl || meta?.defaultBaseUrl || "");
    setFormApiKey("");
    setFormShowKey(false);
    setFormEffort(p.effort);
    setFormTimeout(p.timeoutSec || 600);
    setFormModels(meta?.suggestedModels || [p.model]);
    setFetchHint(null);
    setSheetOpen(true);
  };

  const handleProviderChange = (nextProv: LLMProviderPreset) => {
    setFormProvider(nextProv);
    const meta = presets.find((p) => p.id === nextProv);
    if (meta) {
      setFormBaseUrl(meta.defaultBaseUrl || "");
      setFormModel(meta.suggestedModels[0] || "");
      setFormModels(meta.suggestedModels);
      setFetchHint(null);
    }
  };

  const handleFetchModels = async () => {
    setFetchingModels(true);
    setFetchHint(null);
    try {
      const res = await api.fetchProviderModels({
        provider: formProvider,
        apiKey: formApiKey.trim() || undefined,
        profileId: editingId || undefined,
        baseUrl: formBaseUrl.trim() || undefined,
      });
      setFormModels(res.models);
      if (res.ok && res.models.length > 0 && !res.models.includes(formModel)) {
        setFormModel(res.models[0]);
      }
      setFetchHint(res.ok ? `✓ ${res.detail}` : `✗ ${res.detail}`);
    } catch (err) {
      setFetchHint(err instanceof Error ? `✗ ${err.message}` : "Failed to fetch models");
    } finally {
      setFetchingModels(false);
    }
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingProfile(true);
    setBanner(null);
    try {
      if (editingId) {
        await api.updateLlmProfile(editingId, {
          name: formName || `${currentPreset?.label || formProvider} (${formModel})`,
          provider: formProvider,
          model: formModel,
          baseUrl: formBaseUrl,
          ...(formApiKey.trim() ? { apiKey: formApiKey.trim() } : {}),
          effort: formEffort,
          timeoutSec: formTimeout,
        });
      } else {
        await api.createLlmProfile({
          name: formName || `${currentPreset?.label || formProvider} (${formModel})`,
          provider: formProvider,
          model: formModel,
          baseUrl: formBaseUrl || undefined,
          apiKey: formApiKey.trim(),
          effort: formEffort,
          timeoutSec: formTimeout,
          setActive: profiles.length === 0,
        });
      }
      setSheetOpen(false);
      setNeedsLiteLlmRestart(true);
      await loadAll();
      setBanner({
        ok: true,
        text:
          lang === "ru"
            ? `Профиль сохранён и синхронизирован в ${envFile}.`
            : `Profile saved and synced to ${envFile}.`,
      });
    } catch (err) {
      setBanner({ ok: false, text: err instanceof Error ? err.message : "Failed to save profile" });
    } finally {
      setSavingProfile(false);
    }
  };

  const handleActivate = async (id: string) => {
    const res = await api.activateLlmProfile(id);
    setProfiles(res.profiles);
    onProfilesChanged?.(res.profiles);
    setNeedsLiteLlmRestart(true);
  };

  const handleDelete = async (id: string) => {
    const res = await api.deleteLlmProfile(id);
    setProfiles(res.profiles);
    onProfilesChanged?.(res.profiles);
    setNeedsLiteLlmRestart(true);
  };

  const handleTestCard = async (id: string) => {
    setTestingId(id);
    try {
      const res = await api.testLlmProfile(id);
      setProfiles((prev) => prev.map((p) => (p.id === id ? res.profile : p)));
      setBanner({
        ok: res.ok,
        text: res.ok
          ? `${res.profile.name}: ✓ ${res.detail}`
          : `${res.profile.name}: ✗ ${res.detail}`,
      });
    } catch (err) {
      setBanner({ ok: false, text: err instanceof Error ? err.message : "Test failed" });
    } finally {
      setTestingId(null);
    }
  };

  const handleRestartLiteLlm = async () => {
    setRestartingLiteLlm(true);
    try {
      await api.controlContainer("decepticon-litellm", "restart");
      setNeedsLiteLlmRestart(false);
      setBanner({
        ok: true,
        text:
          lang === "ru"
            ? "Контейнер decepticon-litellm перезапущен с новыми ключами."
            : "decepticon-litellm restarted with updated credentials.",
      });
    } catch (err) {
      setBanner({
        ok: false,
        text:
          lang === "ru"
            ? `LiteLLM ещё не запущен (${err instanceof Error ? err.message : "not running"}). Запустите стек в «Контейнеры и Логи».`
            : `LiteLLM is not running yet (${err instanceof Error ? err.message : "offline"}). Boot the stack in Containers & Logs.`,
      });
    } finally {
      setRestartingLiteLlm(false);
    }
  };

  const movePriority = (idx: number, delta: -1 | 1) => {
    const nextIdx = idx + delta;
    if (nextIdx < 0 || nextIdx >= profiles.length) return;
    const copy = [...profiles];
    const [moved] = copy.splice(idx, 1);
    copy.splice(nextIdx, 0, moved);
    setProfiles(copy);
  };

  const handleSaveFallbackPolicy = async () => {
    const res = await api.reorderLlmProfiles(
      profiles.map((p) => p.id),
      tierProfile,
    );
    setProfiles(res.profiles);
    onProfilesChanged?.(res.profiles);
    setNeedsLiteLlmRestart(true);
    setBanner({
      ok: true,
      text:
        lang === "ru"
          ? `Цепочка резервирования и профиль "${tierProfile}" сохранены в ${envFile}.`
          : `Fallback chain & "${tierProfile}" tier policy saved to ${envFile}.`,
    });
  };

  const handleSaveServiceSecrets = async () => {
    const updates: Record<string, string | null> = {};
    for (const item of serviceItems) {
      const v = serviceDrafts[item.key]?.trim();
      if (v) updates[item.key] = v;
    }
    if (Object.keys(updates).length === 0) return;
    const res = await api.saveCredentials(updates);
    setServiceItems(res.items.filter((i) => i.group === "service"));
    setServiceDrafts({});
    setBanner({
      ok: true,
      text:
        lang === "ru"
          ? `Секреты сервисов обновлены и подгружены в память: ${res.changed.join(", ")}`
          : `Service secrets saved & hot-reloaded: ${res.changed.join(", ")}`,
    });
  };

  const handleSaveOperatorAuth = async (e: React.FormEvent) => {
    e.preventDefault();
    setOpNotice(null);
    if (newPass.length < 8) {
      setOpNotice({ ok: false, text: "Password must be at least 8 characters." });
      return;
    }
    if (newPass !== confirmPass) {
      setOpNotice({ ok: false, text: "Passwords do not match." });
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
            ? `Логин («${res.user}») и пароль обновлены и сохранены.`
            : `Operator login ("${res.user}") and password updated.`,
      });
    } catch (err) {
      setOpNotice({ ok: false, text: err instanceof Error ? err.message : "Update failed" });
    } finally {
      setOpSaving(false);
    }
  };

  const healthBadge = (p: LLMProfileItem) => {
    if (p.health === "healthy") {
      return (
        <span className="status-pill confirmed">
          ● Healthy{p.lastLatencyMs ? ` · ${p.lastLatencyMs}ms` : ""}
        </span>
      );
    }
    if (p.health === "error") {
      return (
        <span className="status-pill critical" title={p.lastError}>
          ● Error
        </span>
      );
    }
    if (p.health === "no_key") {
      return <span className="status-pill pending">● No Key</span>;
    }
    return <span className="status-pill">Untested</span>;
  };

  return (
    <div className="page-scroll">
      {/* ARTEX-style LLM Header */}
      <div className="page-header">
        <div>
          <h1 className="page-title">{lang === "ru" ? "LLM и Профили моделей" : "LLM"}</h1>
          <p className="page-sub">
            {lang === "ru"
              ? "Профили провайдеров, выбор моделей и цепочка резервирования. Нажмите на карточку для редактирования; профиль со ★ — активный."
              : "Provider profiles, model catalog, and failover chain shared by all agents. Click a card to edit; the starred card is active."}
          </p>
        </div>

        <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
          {needsLiteLlmRestart && (
            <button
              className="btn btn-amber"
              disabled={restartingLiteLlm}
              onClick={() => void handleRestartLiteLlm()}
            >
              <RotateCw size={14} />{" "}
              {restartingLiteLlm
                ? "Restarting…"
                : lang === "ru"
                  ? "Перезапустить LiteLLM"
                  : "Restart LiteLLM"}
            </button>
          )}
          <button className="btn btn-primary" onClick={openCreateSheet}>
            <Plus size={15} /> {lang === "ru" ? "Добавить профиль" : "Create"}
          </button>
        </div>
      </div>

      {/* ARTEX-style Segmented Sub-tabs */}
      <div
        style={{
          display: "inline-flex",
          padding: 3,
          borderRadius: 9,
          border: "1px solid var(--border)",
          background: "var(--bg-subtle)",
          gap: 3,
          marginBottom: 18,
        }}
      >
        {(
          [
            ["profiles", lang === "ru" ? "Профили моделей" : "Model profiles"],
            ["fallback", lang === "ru" ? "Приоритет и Fallback" : "Fallback & tier policy"],
            ["security", lang === "ru" ? "Сервисы и Пароль" : "Service secrets & login"],
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            className="btn btn-sm"
            style={{
              border: "none",
              background: subTab === id ? "var(--card)" : "transparent",
              fontWeight: subTab === id ? 600 : 500,
              padding: "5px 12px",
            }}
            onClick={() => setSubTab(id)}
          >
            {label}
          </button>
        ))}
      </div>

      {banner && (
        <div
          className={`status-pill ${banner.ok ? "confirmed" : "critical"}`}
          style={{
            display: "flex",
            padding: "9px 14px",
            borderRadius: 8,
            marginBottom: 16,
            fontSize: 12.5,
          }}
        >
          {banner.text}
        </div>
      )}

      {/* ── TAB 1: ARTEX Model Profile Cards ─────────────────── */}
      {subTab === "profiles" && (
        <>
          {profiles.length === 0 ? (
            <div className="panel" style={{ textAlign: "center", padding: "42px 24px" }}>
              <h3 style={{ margin: "0 0 8px" }}>
                {lang === "ru" ? "Профили моделей пока не добавлены" : "No model profiles configured yet"}
              </h3>
              <p style={{ color: "var(--text-muted)", maxWidth: 460, margin: "0 auto 18px" }}>
                {lang === "ru"
                  ? "Нажмите «Добавить профиль», выберите провайдера (Anthropic, OpenAI, Gemini, OpenRouter, DeepSeek, Custom или Ollama) и вставьте ваш API-ключ."
                  : "Click 'Create' to connect Anthropic, OpenAI, Gemini, OpenRouter, DeepSeek, a custom OpenAI-compatible gateway, or local Ollama."}
              </p>
              <button className="btn btn-primary" onClick={openCreateSheet}>
                <Plus size={15} /> {lang === "ru" ? "Добавить первый профиль" : "Create your first profile"}
              </button>
            </div>
          ) : (
            <div
              style={{
                display: "grid",
                gridTemplateColumns: "repeat(auto-fill, minmax(330px, 1fr))",
                gap: 14,
              }}
            >
              {profiles.map((p) => {
                const meta = presets.find((x) => x.id === p.provider);
                return (
                  <div
                    key={p.id}
                    className="panel"
                    style={{
                      cursor: "pointer",
                      borderColor: p.active ? "var(--med-bd)" : undefined,
                      background: p.active ? "var(--bg-subtle)" : "var(--card)",
                      display: "flex",
                      flexDirection: "column",
                      gap: 10,
                    }}
                    onClick={() => openEditSheet(p)}
                  >
                    {/* Card Header: Star + Name + Format Badge + Health */}
                    <div style={{ display: "flex", alignItems: "center", gap: 7 }}>
                      <Star
                        size={16}
                        fill={p.active ? "#f59e0b" : "none"}
                        color={p.active ? "#f59e0b" : "var(--text-muted)"}
                        style={{ flexShrink: 0 }}
                      />
                      <strong style={{ fontSize: 14.5, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                        {p.name}
                      </strong>
                      <span
                        className="badge"
                        style={{ fontSize: 10, padding: "1px 6px", letterSpacing: "0.03em" }}
                      >
                        {meta?.badge || p.provider.toUpperCase()}
                      </span>
                      <div style={{ marginLeft: "auto" }}>{healthBadge(p)}</div>
                    </div>

                    {/* Model & Metadata */}
                    <div style={{ paddingLeft: 23 }}>
                      <div
                        style={{
                          fontFamily: "var(--mono)",
                          fontSize: 12.5,
                          color: "var(--text-dim)",
                          marginBottom: 4,
                        }}
                      >
                        {p.model}
                      </div>
                      <div
                        style={{
                          fontFamily: "var(--mono)",
                          fontSize: 11.5,
                          color: "var(--text-muted)",
                          display: "flex",
                          gap: 10,
                          flexWrap: "wrap",
                        }}
                      >
                        <span>{p.apiKeyHint || "no key"}</span>
                        <span>Effort: {p.effort}</span>
                        <span>Timeout: {p.timeoutSec}s</span>
                        {p.priority > 0 && <span>Fallback #{p.priority}</span>}
                      </div>
                      {p.lastError && (
                        <div
                          style={{
                            marginTop: 5,
                            fontSize: 11,
                            color: "var(--crit-fg)",
                            overflow: "hidden",
                            textOverflow: "ellipsis",
                            whiteSpace: "nowrap",
                          }}
                          title={p.lastError}
                        >
                          {p.lastError}
                        </div>
                      )}
                    </div>

                    {/* Card Footer Actions (ARTEX layout) */}
                    <div
                      style={{ display: "flex", gap: 6, marginTop: "auto", paddingTop: 4 }}
                      onClick={(e) => e.stopPropagation()}
                    >
                      <button
                        className="btn btn-sm"
                        style={{ flex: 1 }}
                        disabled={p.active}
                        onClick={() => void handleActivate(p.id)}
                      >
                        {p.active
                          ? lang === "ru"
                            ? "Активный"
                            : "Active"
                          : lang === "ru"
                            ? "Сделать активным"
                            : "Set as active"}
                      </button>
                      <button
                        className="btn btn-sm"
                        disabled={testingId === p.id}
                        title="Test connection"
                        onClick={() => void handleTestCard(p.id)}
                      >
                        <Zap size={13} /> {testingId === p.id ? "…" : lang === "ru" ? "Тест" : "Test"}
                      </button>
                      <button
                        className="btn btn-sm btn-danger"
                        title="Delete profile"
                        onClick={() => void handleDelete(p.id)}
                      >
                        <Trash2 size={13} />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </>
      )}

      {/* ── TAB 2: Fallback Chain & Tier Policy ──────────────── */}
      {subTab === "fallback" && (
        <div className="two-col">
          <div className="panel">
            <h3>{lang === "ru" ? "Цепочка резервирования (Fallback Chain)" : "Automatic Failover Order"}</h3>
            <p style={{ fontSize: 12.5, color: "var(--text-muted)", marginTop: 0 }}>
              {lang === "ru"
                ? "Порядок переключения моделей (DECEPTICON_LLM__FALLBACK_MODELS), если основной провайдер вернёт 429 или ошибку."
                : "Order of backup models written to DECEPTICON_LLM__FALLBACK_MODELS if the primary provider hits rate limits or errors."}
            </p>
            {profiles.length === 0 ? (
              <div style={{ fontSize: 12.5, color: "var(--text-muted)" }}>
                {lang === "ru" ? "Сначала добавьте хотя бы один профиль." : "Create at least one profile first."}
              </div>
            ) : (
              <div style={{ display: "flex", flexDirection: "column", gap: 8, marginBottom: 14 }}>
                {profiles.map((p, idx) => (
                  <div
                    key={p.id}
                    style={{
                      display: "flex",
                      alignItems: "center",
                      gap: 8,
                      padding: "8px 10px",
                      borderRadius: 8,
                      border: "1px solid var(--border)",
                      background: "var(--bg-subtle)",
                    }}
                  >
                    <span className={`status-pill ${p.active ? "confirmed" : ""}`}>
                      {p.active ? "★ Primary" : `Fallback ${idx}`}
                    </span>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ fontWeight: 600, fontSize: 13 }}>{p.name}</div>
                      <div style={{ fontSize: 11.5, color: "var(--text-muted)", fontFamily: "var(--mono)" }}>
                        {p.model}
                      </div>
                    </div>
                    <button
                      className="icon-btn"
                      disabled={idx === 0}
                      onClick={() => movePriority(idx, -1)}
                    >
                      <ArrowUp size={13} />
                    </button>
                    <button
                      className="icon-btn"
                      disabled={idx === profiles.length - 1}
                      onClick={() => movePriority(idx, 1)}
                    >
                      <ArrowDown size={13} />
                    </button>
                  </div>
                ))}
              </div>
            )}
            <button className="btn btn-primary" onClick={() => void handleSaveFallbackPolicy()}>
              <Save size={14} /> {lang === "ru" ? "Сохранить политику" : "Save Policy"}
            </button>
          </div>

          <div className="panel">
            <h3>{lang === "ru" ? "Профиль распределения тиров (Decepticon)" : "Decepticon Tier Routing Profile"}</h3>
            <p style={{ fontSize: 12.5, color: "var(--text-muted)", marginTop: 0 }}>
              {lang === "ru"
                ? "Управляет тем, какие модели оркестратор назначает тяжёлым (Exploit/Patcher) и лёгким (Recon) субагентам."
                : "Controls how Decepticon assigns HIGH/MID/LOW tier models across orchestrator and recon sub-agents."}
            </p>
            <div className="field">
              <label>DECEPTICON_PROFILE</label>
              <select
                className="select"
                value={tierProfile}
                onChange={(e) => setTierProfile(e.target.value)}
              >
                <option value="eco">eco — balanced tier routing (recommended)</option>
                <option value="max">max — every agent on highest-tier model</option>
                <option value="test">test — low-cost models for development</option>
              </select>
            </div>
            <button className="btn btn-primary" onClick={() => void handleSaveFallbackPolicy()}>
              <Save size={14} /> {lang === "ru" ? "Применить тир" : "Apply Tier"}
            </button>
          </div>
        </div>
      )}

      {/* ── TAB 3: Service Secrets & Operator Login ──────────── */}
      {subTab === "security" && (
        <div className="two-col">
          <div className="table-card">
            <div
              style={{
                padding: "12px 16px",
                borderBottom: "1px solid var(--border)",
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                gap: 8,
              }}
            >
              <strong>{lang === "ru" ? "Секреты сервисов Decepticon" : "Internal Service Secrets"}</strong>
              <div style={{ display: "flex", gap: 6 }}>
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() =>
                    setServiceDrafts((prev) => ({
                      ...prev,
                      NEO4J_PASSWORD: prev.NEO4J_PASSWORD || randomSecret("neo4j-"),
                      LITELLM_MASTER_KEY: prev.LITELLM_MASTER_KEY || randomSecret("sk-decepticon-"),
                    }))
                  }
                >
                  <Sparkles size={12} /> Generate
                </button>
                <button className="btn btn-primary btn-sm" onClick={() => void handleSaveServiceSecrets()}>
                  <Save size={13} /> Save
                </button>
              </div>
            </div>
            <table className="data-table">
              <tbody>
                {serviceItems.map((item) => {
                  const shown = Boolean(serviceRevealed[item.key]);
                  const testRes = serviceTestResults[item.key];
                  return (
                    <tr key={item.key}>
                      <td>
                        <div style={{ fontWeight: 600, fontSize: 12.5 }}>{item.label}</div>
                        <div style={{ fontSize: 11, color: "var(--text-muted)", fontFamily: "var(--mono)" }}>
                          {item.key}
                        </div>
                        <div style={{ marginTop: 4 }}>
                          {item.configured ? (
                            <span className="status-pill confirmed">
                              <Check size={10} /> {item.masked}
                            </span>
                          ) : (
                            <span className="status-pill">Not set</span>
                          )}
                        </div>
                      </td>
                      <td>
                        <div style={{ display: "flex", gap: 5 }}>
                          <input
                            className="input"
                            type={shown ? "text" : "password"}
                            style={{ flex: 1, fontFamily: "var(--mono)", fontSize: 12 }}
                            placeholder={item.placeholder || "secret"}
                            value={serviceDrafts[item.key] ?? ""}
                            onChange={(e) =>
                              setServiceDrafts((p) => ({ ...p, [item.key]: e.target.value }))
                            }
                          />
                          <button
                            type="button"
                            className="btn btn-sm"
                            onClick={() =>
                              void api
                                .testCredential({
                                  key: item.key,
                                  value: serviceDrafts[item.key]?.trim() || undefined,
                                })
                                .then((r) =>
                                  setServiceTestResults((prev) => ({
                                    ...prev,
                                    [item.key]: { ok: r.ok, latencyMs: r.latencyMs, detail: r.detail },
                                  })),
                                )
                            }
                          >
                            <Zap size={12} />
                          </button>
                          <button
                            type="button"
                            className="icon-btn"
                            onClick={() =>
                              setServiceRevealed((p) => ({ ...p, [item.key]: !p[item.key] }))
                            }
                          >
                            {shown ? <EyeOff size={13} /> : <Eye size={13} />}
                          </button>
                        </div>
                        {testRes && (
                          <div
                            style={{
                              marginTop: 4,
                              fontSize: 11,
                              color: testRes.ok ? "var(--ok-fg)" : "var(--crit-fg)",
                            }}
                          >
                            {testRes.ok ? `✓ ${testRes.detail}` : `✗ ${testRes.detail}`}
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <form className="panel" onSubmit={(e) => void handleSaveOperatorAuth(e)}>
            <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 12 }}>
              <Lock size={16} />
              <h3 style={{ margin: 0 }}>
                {lang === "ru" ? "Смена логина и пароля веб-панели" : "Change Web Console Login & Password"}
              </h3>
            </div>
            <div className="field">
              <label>{lang === "ru" ? "Логин оператора" : "Operator Username"}</label>
              <input className="input" value={opUser} onChange={(e) => setOpUser(e.target.value)} required />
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
                <label>{lang === "ru" ? "Новый пароль (8+)" : "New Password (8+)"}</label>
                <input
                  type="password"
                  className="input"
                  value={newPass}
                  onChange={(e) => setNewPass(e.target.value)}
                  required
                />
              </div>
              <div className="field">
                <label>{lang === "ru" ? "Повтор пароля" : "Confirm Password"}</label>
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
                style={{ display: "flex", padding: "7px 11px", borderRadius: 7, marginBottom: 10, fontSize: 12 }}
              >
                {opNotice.text}
              </div>
            )}
            <button type="submit" className="btn btn-primary" disabled={opSaving}>
              <Save size={14} /> {lang === "ru" ? "Обновить доступ" : "Update Login & Password"}
            </button>
          </form>
        </div>
      )}

      {/* ── Slide-Over Create / Edit Profile Drawer (ARTEX Sheet) ── */}
      {sheetOpen && (
        <div className="drawer-backdrop" onClick={() => setSheetOpen(false)}>
          <form
            className="drawer-panel"
            style={{ width: "min(520px, 94vw)" }}
            onClick={(e) => e.stopPropagation()}
            onSubmit={(e) => void handleSaveProfile(e)}
          >
            <div
              style={{
                padding: "16px 20px",
                borderBottom: "1px solid var(--border)",
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
              }}
            >
              <div>
                <h3 style={{ margin: 0, fontSize: 16 }}>
                  {editingId
                    ? lang === "ru"
                      ? "Редактировать профиль модели"
                      : "Edit Model Profile"
                    : lang === "ru"
                      ? "Новый профиль модели"
                      : "Create Model Profile"}
                </h3>
                <div style={{ fontSize: 12, color: "var(--text-muted)", marginTop: 2 }}>
                  {lang === "ru"
                    ? "Автоматически синхронизируется с ~/.decepticon/.env"
                    : "Automatically syncs to ~/.decepticon/.env (chmod 600)"}
                </div>
              </div>
              <button type="button" className="icon-btn" onClick={() => setSheetOpen(false)}>
                <X size={16} />
              </button>
            </div>

            <div style={{ flex: 1, overflowY: "auto", padding: 20 }}>
              <div className="field">
                <label>{lang === "ru" ? "Провайдер / Формат API" : "Provider / API Format"}</label>
                <select
                  className="select"
                  value={formProvider}
                  onChange={(e) => handleProviderChange(e.target.value as LLMProviderPreset)}
                >
                  {presets.map((pr) => (
                    <option key={pr.id} value={pr.id}>
                      {pr.label} [{pr.badge}]
                    </option>
                  ))}
                </select>
              </div>

              <div className="field">
                <label>{lang === "ru" ? "Название профиля" : "Profile Name"}</label>
                <input
                  className="input"
                  placeholder={`${currentPreset?.label || "Claude"} — Primary`}
                  value={formName}
                  onChange={(e) => setFormName(e.target.value)}
                />
              </div>

              {currentPreset?.needsBaseUrl && (
                <div className="field">
                  <label>Base URL</label>
                  <input
                    className="input"
                    style={{ fontFamily: "var(--mono)" }}
                    placeholder={currentPreset.defaultBaseUrl}
                    value={formBaseUrl}
                    onChange={(e) => setFormBaseUrl(e.target.value)}
                    required
                  />
                </div>
              )}

              {currentPreset?.needsKey && (
                <div className="field">
                  <label>API Key</label>
                  <div style={{ display: "flex", gap: 6 }}>
                    <input
                      className="input"
                      type={formShowKey ? "text" : "password"}
                      style={{ flex: 1, fontFamily: "var(--mono)" }}
                      placeholder={
                        editingId
                          ? lang === "ru"
                            ? "Оставьте пустым, чтобы сохранить текущий ключ…"
                            : "Leave blank to keep existing key…"
                          : "sk-..."
                      }
                      value={formApiKey}
                      onChange={(e) => setFormApiKey(e.target.value)}
                      required={!editingId}
                    />
                    <button
                      type="button"
                      className="icon-btn"
                      onClick={() => setFormShowKey((v) => !v)}
                    >
                      {formShowKey ? <EyeOff size={14} /> : <Eye size={14} />}
                    </button>
                  </div>
                </div>
              )}

              <div className="field">
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                  <label>{lang === "ru" ? "Модель" : "Model ID"}</label>
                  <button
                    type="button"
                    className="btn btn-sm"
                    disabled={fetchingModels}
                    onClick={() => void handleFetchModels()}
                  >
                    <RefreshCw size={12} />{" "}
                    {fetchingModels
                      ? "Loading…"
                      : lang === "ru"
                        ? "Загрузить модели из API"
                        : "Fetch models from API"}
                  </button>
                </div>
                <input
                  className="input"
                  list="llm-model-catalog"
                  style={{ fontFamily: "var(--mono)" }}
                  value={formModel}
                  onChange={(e) => setFormModel(e.target.value)}
                  required
                />
                <datalist id="llm-model-catalog">
                  {formModels.map((m) => (
                    <option key={m} value={m} />
                  ))}
                </datalist>
                {fetchHint && (
                  <div
                    style={{
                      fontSize: 11.5,
                      fontFamily: "var(--mono)",
                      color: fetchHint.startsWith("✓") ? "var(--ok-fg)" : "var(--crit-fg)",
                      marginTop: 4,
                    }}
                  >
                    {fetchHint}
                  </div>
                )}
              </div>

              <div className="form-grid">
                <div className="field">
                  <label>Reasoning Effort</label>
                  <select
                    className="select"
                    value={formEffort}
                    onChange={(e) => setFormEffort(e.target.value as ReasoningEffort)}
                  >
                    <option value="auto">auto (default)</option>
                    <option value="low">low</option>
                    <option value="medium">medium</option>
                    <option value="high">high</option>
                    <option value="max">max</option>
                  </select>
                </div>
                <div className="field">
                  <label>Timeout (seconds)</label>
                  <input
                    type="number"
                    min={30}
                    max={3600}
                    className="input"
                    value={formTimeout}
                    onChange={(e) => setFormTimeout(Number(e.target.value) || 600)}
                  />
                </div>
              </div>
            </div>

            <div
              style={{
                padding: "14px 20px",
                borderTop: "1px solid var(--border)",
                display: "flex",
                justifyContent: "flex-end",
                gap: 8,
              }}
            >
              <button type="button" className="btn" onClick={() => setSheetOpen(false)}>
                {lang === "ru" ? "Отмена" : "Cancel"}
              </button>
              <button type="submit" className="btn btn-primary" disabled={savingProfile}>
                <Save size={14} /> {lang === "ru" ? "Сохранить профиль" : "Save Profile"}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
