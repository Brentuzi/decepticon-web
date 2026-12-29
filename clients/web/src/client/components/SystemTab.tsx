import { useEffect, useState } from "react";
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

  const refresh = async () => {
    setLoading(true);
    try {
      const data = await api.getDiagnostics();
      setDiag(data);
    } finally {
      setLoading(false);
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
    </div>
  );
}
