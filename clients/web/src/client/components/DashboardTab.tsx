import { useEffect, useState } from "react";
import {
  AlertTriangle,
  Bug,
  MessageSquare,
  Network,
  Plus,
  ShieldAlert,
  Terminal,
} from "lucide-react";
import type {
  AttackGraphData,
  EngagementSummary,
  FindingItem,
  SystemHealth,
  ThreadSummary,
} from "../../shared/types.js";
import { api } from "../api.js";
import type { Lang } from "../i18n.js";

interface Props {
  lang: Lang;
  engagement: EngagementSummary | null;
  health: SystemHealth | null;
  demoMode: boolean;
  onNavigate: (tab: string) => void;
  onOpenThread: (threadId: string) => void;
}

export function DashboardTab({
  lang,
  engagement,
  health,
  demoMode,
  onNavigate,
  onOpenThread,
}: Props) {
  const [findings, setFindings] = useState<FindingItem[]>([]);
  const [threads, setThreads] = useState<ThreadSummary[]>([]);
  const [graph, setGraph] = useState<AttackGraphData | null>(null);
  const [spend, setSpend] = useState<{
    totalSpendUsd: number;
    totalTokens: number;
    totalRequests: number;
    byBucket: Array<{ label: string; tokens: number; spendUsd: number }>;
    byModel: Array<{ model: string; tokens: number; spendUsd: number }>;
  } | null>(null);

  useEffect(() => {
    void Promise.all([
      api.getFindings(engagement?.slug).then((r) => setFindings(r.findings)).catch(() => setFindings([])),
      api.listThreads(engagement?.slug).then((r) => setThreads(r.threads)).catch(() => setThreads([])),
      api.getGraph(engagement?.slug).then(setGraph).catch(() => setGraph(null)),
      api.getSpendMetrics().then(setSpend).catch(() => setSpend(null)),
    ]);
  }, [engagement?.slug, demoMode]);

  const critCount = findings.filter((f) => f.severity === "critical").length;
  const highCount = findings.filter((f) => f.severity === "high").length;

  return (
    <div className="page-scroll">
      <div className="page-header">
        <div>
          <h1 className="page-title">{lang === "ru" ? "Обзор операций" : "Dashboard"}</h1>
          <p className="page-sub">
            {engagement
              ? `${lang === "ru" ? "Активный скоуп" : "Active engagement"}: ${engagement.slug} (${engagement.targets.join(", ") || "no targets"})`
              : lang === "ru"
                ? "Сводка по операциям, подтверждённым находкам и графу атаки"
                : "Cross-engagement summary of findings, attack graph assets, and active runs"}
          </p>
        </div>
        <div style={{ display: "flex", gap: 8 }}>
          <button className="btn" onClick={() => onNavigate("scope")}>
            {lang === "ru" ? "Настроить скоуп (RoE)" : "Configure Scope"}
          </button>
          <button className="btn btn-primary" onClick={() => onNavigate("chat")}>
            <Plus size={15} /> {lang === "ru" ? "Новая операция" : "New Conversation"}
          </button>
        </div>
      </div>

      {/* ARTEX-style KPI Cards */}
      <div className="kpi-grid">
        <div className="kpi-card" style={{ cursor: "pointer" }} onClick={() => onNavigate("findings")}>
          <div className="kpi-label">{lang === "ru" ? "Всего находок" : "Total findings"}</div>
          <div className="kpi-value">
            <Bug size={20} />
            <span>{findings.length}</span>
          </div>
        </div>

        <div className="kpi-card" style={{ cursor: "pointer" }} onClick={() => onNavigate("findings")}>
          <div className="kpi-label">Critical</div>
          <div className="kpi-value" style={{ color: "var(--crit-fg)" }}>
            <ShieldAlert size={20} />
            <span>{critCount}</span>
          </div>
        </div>

        <div className="kpi-card" style={{ cursor: "pointer" }} onClick={() => onNavigate("findings")}>
          <div className="kpi-label">High</div>
          <div className="kpi-value" style={{ color: "var(--high-fg)" }}>
            <AlertTriangle size={20} />
            <span>{highCount}</span>
          </div>
        </div>

        <div className="kpi-card" style={{ cursor: "pointer" }} onClick={() => onNavigate("graph")}>
          <div className="kpi-label">{lang === "ru" ? "Узлы графа (Neo4j)" : "Attack Graph Nodes"}</div>
          <div className="kpi-value">
            <Network size={20} />
            <span>{graph?.stats.totalNodes ?? 0}</span>
          </div>
        </div>

        <div className="kpi-card" style={{ cursor: "pointer" }} onClick={() => onNavigate("tasks")}>
          <div className="kpi-label">{lang === "ru" ? "Активные сессии" : "Sessions / Tasks"}</div>
          <div className="kpi-value">
            <MessageSquare size={20} />
            <span>{threads.length}</span>
          </div>
        </div>
      </div>

      <div className="two-col">
        {/* Recent Findings */}
        <div className="table-card">
          <div
            style={{
              padding: "12px 16px",
              borderBottom: "1px solid var(--border)",
              display: "flex",
              justifyContent: "space-between",
              alignItems: "center",
            }}
          >
            <strong>{lang === "ru" ? "Последние уязвимости" : "Recent Findings"}</strong>
            <button className="btn btn-sm" onClick={() => onNavigate("findings")}>
              {lang === "ru" ? "Все находки →" : "View all →"}
            </button>
          </div>
          <table className="data-table">
            <thead>
              <tr>
                <th>Severity</th>
                <th>{lang === "ru" ? "Уязвимость" : "Vulnerability"}</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {findings.length === 0 ? (
                <tr>
                  <td colSpan={3} style={{ color: "var(--text-muted)", textAlign: "center" }}>
                    {lang === "ru" ? "Находок пока нет" : "No findings recorded yet"}
                  </td>
                </tr>
              ) : (
                findings.slice(0, 5).map((f) => (
                  <tr key={f.id} style={{ cursor: "pointer" }} onClick={() => onNavigate("findings")}>
                    <td>
                      <span className={`status-pill ${f.severity}`}>● {f.severity}</span>
                    </td>
                    <td>
                      <div style={{ fontWeight: 600 }}>{f.title}</div>
                      <div style={{ fontSize: 11.5, color: "var(--text-muted)", fontFamily: "var(--mono)" }}>
                        {f.asset}
                      </div>
                    </td>
                    <td>
                      <span className={`status-pill ${f.status}`}>● {f.status}</span>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        {/* Active Tasks & Service Health */}
        <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
          <div className="table-card">
            <div
              style={{
                padding: "12px 16px",
                borderBottom: "1px solid var(--border)",
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
              }}
            >
              <strong>{lang === "ru" ? "Последние задачи" : "Recent Tasks"}</strong>
              <button className="btn btn-sm" onClick={() => onNavigate("tasks")}>
                {lang === "ru" ? "Все задачи →" : "View all →"}
              </button>
            </div>
            <table className="data-table">
              <tbody>
                {threads.length === 0 ? (
                  <tr>
                    <td style={{ color: "var(--text-muted)", textAlign: "center" }}>
                      {lang === "ru" ? "Нет запущенных сессий" : "No active threads"}
                    </td>
                  </tr>
                ) : (
                  threads.slice(0, 4).map((th) => (
                    <tr
                      key={th.threadId}
                      style={{ cursor: "pointer" }}
                      onClick={() => onOpenThread(th.threadId)}
                    >
                      <td style={{ fontFamily: "var(--mono)", fontSize: 12, color: "var(--text-muted)" }}>
                        {th.threadId.slice(0, 10)}
                      </td>
                      <td style={{ fontWeight: 600 }}>{th.title}</td>
                      <td>
                        <span className="status-pill">{th.assistantId}</span>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>

          <div className="panel">
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 10 }}>
              <h3 style={{ margin: 0 }}>{lang === "ru" ? "Контур Decepticon" : "Decepticon Stack"}</h3>
              <button className="btn btn-sm" onClick={() => onNavigate("logs")}>
                <Terminal size={13} /> {lang === "ru" ? "Контейнеры и Логи" : "Containers & Logs"}
              </button>
            </div>
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
              {[
                ["Runtime :2024", health?.runtime.ok],
                ["Kali :8080", health?.sandbox.ok],
                ["Neo4j :7474", health?.neo4j.ok],
                ["LiteLLM :4000", health?.litellm.ok],
              ].map(([label, ok]) => (
                <span key={String(label)} className="status-pill">
                  <span className={`dot ${demoMode ? "demo" : ok ? "ok" : "err"}`} />
                  {label}
                </span>
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* Token & Spend Chart Card (LiteLLM Telemetry) */}
      <div className="panel" style={{ marginTop: 18 }}>
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            flexWrap: "wrap",
            gap: 10,
            marginBottom: 14,
          }}
        >
          <div>
            <h3 style={{ margin: 0 }}>
              {lang === "ru" ? "Расход токенов и бюджета LLM (LiteLLM)" : "LLM Token & Spend Activity (LiteLLM)"}
            </h3>
            <div style={{ fontSize: 12, color: "var(--text-muted)", marginTop: 2 }}>
              {spend
                ? `$${spend.totalSpendUsd.toFixed(2)} USD · ${(spend.totalTokens / 1000).toFixed(1)}k tokens · ${spend.totalRequests} requests`
                : "—"}
            </div>
          </div>
          <button className="btn btn-sm" onClick={() => onNavigate("credentials")}>
            {lang === "ru" ? "Ключи LLM →" : "Manage Keys →"}
          </button>
        </div>

        {!spend || spend.byBucket.length === 0 ? (
          <div style={{ color: "var(--text-muted)", fontSize: 12.5, padding: "12px 0" }}>
            {lang === "ru"
              ? "Статистика появится автоматически после запуска агентов через LiteLLM (или в режиме Демо)."
              : "Spend telemetry populates automatically once agents run through LiteLLM."}
          </div>
        ) : (
          <div className="two-col" style={{ alignItems: "end" }}>
            {/* Bar Chart by Time Bucket */}
            <div style={{ display: "flex", alignItems: "flex-end", gap: 10, height: 130, paddingTop: 14 }}>
              {(() => {
                const maxTok = Math.max(...spend.byBucket.map((b) => b.tokens), 1);
                return spend.byBucket.map((b) => {
                  const pct = Math.max(8, Math.round((b.tokens / maxTok) * 100));
                  return (
                    <div
                      key={b.label}
                      style={{
                        flex: 1,
                        display: "flex",
                        flexDirection: "column",
                        alignItems: "center",
                        gap: 5,
                        height: "100%",
                        justifyContent: "flex-end",
                      }}
                      title={`${b.label}: ${b.tokens.toLocaleString()} tokens ($${b.spendUsd.toFixed(2)})`}
                    >
                      <span style={{ fontSize: 10.5, color: "var(--text-muted)", fontFamily: "var(--mono)" }}>
                        ${b.spendUsd.toFixed(2)}
                      </span>
                      <div
                        style={{
                          width: "100%",
                          maxWidth: 38,
                          height: `${pct}%`,
                          borderRadius: "6px 6px 2px 2px",
                          background: "var(--accent)",
                          opacity: 0.85,
                        }}
                      />
                      <span style={{ fontSize: 11, color: "var(--text-muted)", fontFamily: "var(--mono)" }}>
                        {b.label}
                      </span>
                    </div>
                  );
                });
              })()}
            </div>

            {/* Per-Model Breakdown */}
            <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
              {spend.byModel.map((m) => {
                const pct =
                  spend.totalSpendUsd > 0
                    ? Math.min(100, Math.round((m.spendUsd / spend.totalSpendUsd) * 100))
                    : 0;
                return (
                  <div key={m.model}>
                    <div
                      style={{
                        display: "flex",
                        justifyContent: "space-between",
                        fontSize: 12,
                        marginBottom: 3,
                      }}
                    >
                      <span style={{ fontFamily: "var(--mono)", fontWeight: 600 }}>{m.model}</span>
                      <span style={{ color: "var(--text-dim)", fontFamily: "var(--mono)" }}>
                        ${m.spendUsd.toFixed(2)} ({(m.tokens / 1000).toFixed(1)}k)
                      </span>
                    </div>
                    <div
                      style={{
                        height: 6,
                        borderRadius: 999,
                        background: "var(--bg-muted)",
                        overflow: "hidden",
                      }}
                    >
                      <div
                        style={{
                          width: `${pct}%`,
                          height: "100%",
                          background: "var(--primary)",
                          borderRadius: 999,
                        }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
