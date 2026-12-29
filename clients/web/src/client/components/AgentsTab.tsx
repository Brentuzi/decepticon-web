import { Bot, Cpu, MessageSquare } from "lucide-react";
import type { AssistantInfo, BundleInfo } from "../../shared/types.js";
import { api } from "../api.js";
import type { Lang } from "../i18n.js";

interface Props {
  lang: Lang;
  assistants: AssistantInfo[];
  bundles: BundleInfo[];
  models: Array<{ id: string; provider?: string }>;
  modelOverride: string;
  onModelOverride: (m: string) => void;
  onBundlesChange: (b: BundleInfo[]) => void;
  onLaunchAgent: (assistantId: string) => void;
}

export function AgentsTab({
  lang,
  assistants,
  bundles,
  models,
  modelOverride,
  onModelOverride,
  onBundlesChange,
  onLaunchAgent,
}: Props) {
  return (
    <div className="page-scroll">
      <div className="page-header">
        <div>
          <h1 className="page-title">{lang === "ru" ? "Агенты и модели LLM" : "Agents & LLM"}</h1>
          <p className="page-sub">
            {lang === "ru"
              ? "Реестр специализированных агентов Decepticon, управление плагинами и переопределение модели"
              : "Decepticon specialist roster, runtime plugin bundles, and LiteLLM model override"}
          </p>
        </div>
      </div>

      {/* Model & Bundle Controls */}
      <div className="two-col" style={{ marginBottom: 18 }}>
        <div className="panel">
          <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 10 }}>
            <Cpu size={16} />
            <h3 style={{ margin: 0 }}>{lang === "ru" ? "Выбор модели (LiteLLM)" : "Model Override (LiteLLM)"}</h3>
          </div>
          <select
            className="select"
            style={{ width: "100%" }}
            value={modelOverride}
            onChange={(e) => onModelOverride(e.target.value)}
          >
            <option value="">
              {lang === "ru"
                ? "Авто (штатная матрица профилей Decepticon eco/max)"
                : "Auto (Decepticon tier routing profile)"}
            </option>
            {models.map((m) => (
              <option key={m.id} value={m.id}>
                {m.id} {m.provider ? `(${m.provider})` : ""}
              </option>
            ))}
          </select>
        </div>

        <div className="panel">
          <h3 style={{ margin: "0 0 10px" }}>
            {lang === "ru" ? "Плагины графов (Runtime Bundles)" : "Runtime Plugin Bundles"}
          </h3>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            {bundles.length === 0 ? (
              <span style={{ color: "var(--text-muted)", fontSize: 12.5 }}>
                {lang === "ru" ? "Нет загруженных бандлов (рантайм офлайн)." : "No runtime bundles reported."}
              </span>
            ) : (
              bundles.map((b) => (
                <button
                  key={b.name}
                  className={`btn btn-sm ${b.enabled ? "btn-primary" : ""}`}
                  disabled={b.name === "standard"}
                  onClick={() =>
                    void api.toggleBundle(b.name, !b.enabled).then((r) => onBundlesChange(r.bundles))
                  }
                >
                  {b.name}: {b.enabled ? "ON" : "OFF"} ({b.graphs.length})
                </button>
              ))
            )}
          </div>
        </div>
      </div>

      {/* Agent Cards Grid */}
      <div
        style={{
          display: "grid",
          gridTemplateColumns: "repeat(auto-fill, minmax(280px, 1fr))",
          gap: 12,
        }}
      >
        {assistants.map((a) => (
          <div
            key={a.assistantId}
            className="panel"
            style={{ display: "flex", flexDirection: "column", gap: 8 }}
          >
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
              <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                <Bot size={16} />
                <strong style={{ fontSize: 13.5 }}>{a.name}</strong>
              </div>
              <span className={`status-pill ${a.role === "orchestrator" ? "critical" : a.role === "blue" ? "low" : ""}`}>
                {a.role}
              </span>
            </div>
            <p style={{ margin: 0, fontSize: 12.5, color: "var(--text-dim)", flex: 1, lineHeight: 1.5 }}>
              {a.description}
            </p>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginTop: 4 }}>
              <code style={{ fontSize: 11.5, color: "var(--text-muted)" }}>{a.graphId}</code>
              <button className="btn btn-sm" onClick={() => onLaunchAgent(a.assistantId)}>
                <MessageSquare size={12} /> {lang === "ru" ? "Запустить" : "Chat"}
              </button>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
