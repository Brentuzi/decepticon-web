import { useEffect, useState } from "react";
import { Bell, Send } from "lucide-react";
import type { BundleInfo, ServiceProbe } from "../../shared/types.js";
import { api } from "../api.js";
import type { Lang } from "../i18n.js";

interface DiagnosticsData {
  demoMode: boolean;
  decepticonEnvFile: string;
  decepticonEnvDetected: boolean;
  hostWorkspaceRoot: string;
  containerWorkspaceRoot: string;
  authEnabled: boolean;
  services: {
    runtime: ServiceProbe;
    sandbox: ServiceProbe;
    neo4j: ServiceProbe;
    litellm: ServiceProbe;
  };
}

interface Props {
  lang: Lang;
  bundles: BundleInfo[];
  models: Array<{ id: string; provider?: string }>;
  onBundlesChange: (b: BundleInfo[]) => void;
}

export function SystemTab({ lang, bundles, models, onBundlesChange }: Props) {
  const [diag, setDiag] = useState<DiagnosticsData | null>(null);
  const [loading, setLoading] = useState(false);

  const [notifEnabled, setNotifEnabled] = useState(false);
  const [tgToken, setTgToken] = useState("");
  const [tgTokenHint, setTgTokenHint] = useState("");
  const [tgChatId, setTgChatId] = useState("");
  const [discordUrl, setDiscordUrl] = useState("");
  const [discordHint, setDiscordHint] = useState("");
  const [notifEvents, setNotifEvents] = useState({
    onQuestion: true,
    onBudget: true,
    onRunDone: true,
    onError: true,
  });
  const [notifMsg, setNotifMsg] = useState<string | null>(null);
  const [notifBusy, setNotifBusy] = useState(false);

  const refresh = async () => {
    setLoading(true);
    try {
      const [data, notif] = await Promise.all([
        api.getDiagnostics(),
        api.getNotifications().catch(() => null),
      ]);
      setDiag(data);
      if (notif?.settings) {
        setNotifEnabled(notif.settings.enabled);
        setTgTokenHint(notif.settings.telegramTokenHint);
        setTgChatId(notif.settings.telegramChatId);
        setDiscordHint(notif.settings.discordUrlHint);
        setNotifEvents(notif.settings.events);
      }
    } finally {
      setLoading(false);
    }
  };

  const handleSaveNotif = async () => {
    setNotifBusy(true);
    setNotifMsg(null);
    try {
      const r = await api.saveNotifications({
        enabled: notifEnabled,
        telegramBotToken: tgToken.trim() || undefined,
        telegramChatId: tgChatId.trim(),
        discordWebhookUrl: discordUrl.trim() || undefined,
        events: notifEvents,
      });
      setTgToken("");
      setDiscordUrl("");
      setTgTokenHint(r.settings.telegramTokenHint);
      setDiscordHint(r.settings.discordUrlHint);
      setNotifMsg(lang === "ru" ? "Настройки уведомлений сохранены." : "Notification settings saved.");
    } catch (err) {
      setNotifMsg(err instanceof Error ? err.message : "Failed to save settings");
    } finally {
      setNotifBusy(false);
    }
  };

  const handleTestNotif = async () => {
    setNotifBusy(true);
    setNotifMsg(null);
    try {
      const r = await api.testNotifications();
      const parts: string[] = [];
      if (r.channels.telegram) parts.push(`Telegram: ${r.channels.telegram.detail}`);
      if (r.channels.discord) parts.push(`Discord: ${r.channels.discord.detail}`);
      setNotifMsg(
        parts.length > 0
          ? parts.join(" · ")
          : lang === "ru"
            ? "Сначала укажите Telegram Bot или Discord Webhook и сохраните."
            : "Configure Telegram Bot or Discord Webhook first and click Save.",
      );
    } catch (err) {
      setNotifMsg(err instanceof Error ? err.message : "Test failed");
    } finally {
      setNotifBusy(false);
    }
  };

  useEffect(() => {
    void refresh();
  }, []);

  const serviceCards = diag
    ? [
        {
          title: "Agent Runtime (LangGraph / Quantum)",
          probe: diag.services.runtime,
          desc:
            lang === "ru"
              ? "Оркестратор агентов, треды, SSE-стрим и плагины"
              : "Agent orchestrator, threads, SSE streaming & bundles",
        },
        {
          title: "Kali Linux Sandbox Daemon",
          probe: diag.services.sandbox,
          desc:
            lang === "ru"
              ? "Изолированная среда Kali, tmux-сессии и файлы"
              : "Isolated Kali Linux container, tmux & workspace I/O",
        },
        {
          title: "Neo4j Knowledge Graph",
          probe: diag.services.neo4j,
          desc:
            lang === "ru"
              ? "Графовая база хостов, сервисов, уязвимостей и путей взлома"
              : "Graph database of hosts, vulns, credentials & attack chains",
        },
        {
          title: "LiteLLM Model Gateway",
          probe: diag.services.litellm,
          desc:
            lang === "ru"
              ? "Маршрутизация LLM-моделей и учёт расхода токенов"
              : "LLM provider routing and token spend gateway",
        },
      ]
    : [];

  const allOffline =
    diag &&
    !diag.services.runtime.ok &&
    !diag.services.sandbox.ok &&
    !diag.services.neo4j.ok;

  return (
    <div className="page-scroll">
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 16 }}>
        <h2 style={{ margin: 0, fontSize: 18 }}>
          {lang === "ru" ? "Состояние сервисов Decepticon и диагностика" : "Decepticon Stack Status & Diagnostics"}
        </h2>
        <button className="btn btn-sm" disabled={loading} onClick={() => void refresh()}>
          ↻ {lang === "ru" ? "Проверить заново" : "Re-probe All"}
        </button>
      </div>

      <div className="two-col" style={{ marginBottom: 18 }}>
        {serviceCards.map((c) => (
          <div key={c.title} className="panel">
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 6 }}>
              <strong>{c.title}</strong>
              <span className={`badge ${c.probe.ok ? "success" : "critical"}`}>
                {c.probe.ok ? `ONLINE (${c.probe.latencyMs ?? 0}ms)` : "OFFLINE"}
              </span>
            </div>
            <div style={{ fontSize: 12, color: "var(--text-dim)", marginBottom: 8 }}>{c.desc}</div>
            <div style={{ fontFamily: "var(--mono)", fontSize: 12, color: "#94a3b8" }}>
              URL: {c.probe.url}
              <br />
              Detail: {c.probe.detail || "—"}
            </div>
          </div>
        ))}
      </div>

      {allOffline && (
        <div className="panel" style={{ borderColor: "var(--amber)", marginBottom: 18 }}>
          <h3 style={{ color: "#fcd34d" }}>
            {lang === "ru"
              ? "Контейнеры самого Decepticon сейчас не запущены на этом сервере"
              : "Decepticon Docker stack is not running on this server yet"}
          </h3>
          <p style={{ color: "var(--text-dim)", fontSize: 13, lineHeight: 1.55 }}>
            {lang === "ru"
              ? "Веб-панель уже работает и готова к приёму подключений. Чтобы перевести её из Демо-стенда в боевой режим LIVE, выполните на сервере настройку ключей и запуск самого Decepticon:"
              : "The Web UI is up and running. To switch from Demo Sandbox to LIVE mode, run Decepticon onboarding and start its Docker stack on the server:"}
          </p>
          <pre className="pre-code">
{`# 1. Настройка API-ключа LLM (Claude / OpenAI / Gemini / DeepSeek / OpenRouter)
decepticon onboard

# 2. Запуск стека контейнеров Decepticon
decepticon start`}
          </pre>
        </div>
      )}

      <div className="two-col">
        <div className="panel">
          <h3>{lang === "ru" ? "Конфигурация шлюза" : "Gateway Configuration"}</h3>
          {diag && (
            <div style={{ fontFamily: "var(--mono)", fontSize: 12, lineHeight: 1.8 }}>
              <div>
                Auth Gate:{" "}
                <span className={`badge ${diag.authEnabled ? "success" : "medium"}`}>
                  {diag.authEnabled ? "PASSWORD PROTECTED" : "LOCALHOST ONLY"}
                </span>
              </div>
              <div>
                Decepticon .env:{" "}
                <span className={`badge ${diag.decepticonEnvDetected ? "success" : ""}`}>
                  {diag.decepticonEnvDetected ? "DETECTED" : "NOT FOUND"}
                </span>{" "}
                ({diag.decepticonEnvFile})
              </div>
              <div>Host Workspace: {diag.hostWorkspaceRoot}</div>
              <div>Container Workspace: {diag.containerWorkspaceRoot}</div>
            </div>
          )}
        </div>

        <div className="panel">
          <h3>{lang === "ru" ? "Модели и плагины" : "Models & Plugin Bundles"}</h3>
          <div style={{ marginBottom: 12 }}>
            {bundles.length === 0 ? (
              <div style={{ fontSize: 12, color: "var(--text-muted)" }}>
                {lang === "ru" ? "Плагины недоступны (сервер офлайн)." : "No bundles loaded."}
              </div>
            ) : (
              <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                {bundles.map((b) => (
                  <button
                    key={b.name}
                    className={`btn btn-sm ${b.enabled ? "btn-amber" : ""}`}
                    disabled={b.name === "standard"}
                    onClick={() =>
                      void api.toggleBundle(b.name, !b.enabled).then((r) => onBundlesChange(r.bundles))
                    }
                  >
                    {b.name}: {b.enabled ? "ENABLED" : "DISABLED"} ({b.graphs.length})
                  </button>
                ))}
              </div>
            )}
          </div>
          <div style={{ fontSize: 12, color: "var(--text-dim)" }}>
            {lang === "ru" ? "Доступные модели LiteLLM:" : "Available LiteLLM models:"}{" "}
            {models.length > 0 ? models.map((m) => m.id).join(", ") : "—"}
          </div>
        </div>
      </div>

      {/* Telegram & Discord Alert Webhooks */}
      <div className="panel" style={{ marginTop: 18 }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 12 }}>
          <h3 style={{ margin: 0, display: "inline-flex", alignItems: "center", gap: 8 }}>
            <Bell size={16} />
            {lang === "ru" ? "Уведомления (Telegram & Discord)" : "Operator Alerts (Telegram & Discord)"}
          </h3>
          <label style={{ display: "inline-flex", alignItems: "center", gap: 6, fontSize: 12.5, fontWeight: 600 }}>
            <input
              type="checkbox"
              checked={notifEnabled}
              onChange={(e) => setNotifEnabled(e.target.checked)}
            />
            {lang === "ru" ? "Включить алерты" : "Enable Alerts"}
          </label>
        </div>

        <div className="two-col" style={{ marginBottom: 12 }}>
          <div className="field">
            <label>
              Telegram Bot Token {tgTokenHint ? `(saved: ${tgTokenHint})` : ""}
            </label>
            <input
              type="password"
              className="input"
              placeholder="123456:ABC-DEF..."
              value={tgToken}
              onChange={(e) => setTgToken(e.target.value)}
            />
          </div>
          <div className="field">
            <label>Telegram Chat ID</label>
            <input
              className="input"
              placeholder="-1001234567890"
              value={tgChatId}
              onChange={(e) => setTgChatId(e.target.value)}
            />
          </div>
        </div>

        <div className="field" style={{ marginBottom: 12 }}>
          <label>
            Discord Webhook URL {discordHint ? `(saved: ${discordHint})` : ""}
          </label>
          <input
            type="password"
            className="input"
            placeholder="https://discord.com/api/webhooks/..."
            value={discordUrl}
            onChange={(e) => setDiscordUrl(e.target.value)}
          />
        </div>

        <div style={{ display: "flex", flexWrap: "wrap", gap: 14, marginBottom: 14, fontSize: 12.5 }}>
          {(
            [
              ["onQuestion", lang === "ru" ? "Запрос решения оператора" : "Operator Decision Needed"],
              ["onBudget", lang === "ru" ? "Предупреждение бюджета (≥80%)" : "Budget Warning (≥80%)"],
              ["onRunDone", lang === "ru" ? "Завершение задачи" : "Run Completed"],
              ["onError", lang === "ru" ? "Ошибки выполнения" : "Run Errors"],
            ] as const
          ).map(([key, label]) => (
            <label key={key} style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
              <input
                type="checkbox"
                checked={notifEvents[key]}
                onChange={(e) =>
                  setNotifEvents((prev) => ({ ...prev, [key]: e.target.checked }))
                }
              />
              {label}
            </label>
          ))}
        </div>

        <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
          <button className="btn btn-primary btn-sm" disabled={notifBusy} onClick={() => void handleSaveNotif()}>
            {lang === "ru" ? "Сохранить настройки" : "Save Alerts"}
          </button>
          <button className="btn btn-sm" disabled={notifBusy} onClick={() => void handleTestNotif()}>
            <Send size={12} /> {lang === "ru" ? "Тестовый алерт" : "Send Test Alert"}
          </button>
          {notifMsg && <span style={{ fontSize: 12, color: "var(--text-dim)" }}>{notifMsg}</span>}
        </div>
      </div>
    </div>
  );
}
