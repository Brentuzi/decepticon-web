import { useEffect, useState } from "react";
import { Eye, Plus, RefreshCw, Search, Square } from "lucide-react";
import type { EngagementSummary, ThreadSummary } from "../../shared/types.js";
import { api } from "../api.js";
import type { Lang } from "../i18n.js";

interface Props {
  lang: Lang;
  engagement: EngagementSummary | null;
  demoMode: boolean;
  onOpenThread: (threadId: string) => void;
  onNewTask: () => void;
}

export function TasksTab({ lang, engagement, demoMode, onOpenThread, onNewTask }: Props) {
  const [threads, setThreads] = useState<ThreadSummary[]>([]);
  const [query, setQuery] = useState("");
  const [agentFilter, setAgentFilter] = useState("all");
  const [loading, setLoading] = useState(false);

  const load = async () => {
    setLoading(true);
    try {
      const res = await api.listThreads(engagement?.slug);
      setThreads(res.threads);
    } catch {
      setThreads([]);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [engagement?.slug, demoMode]);

  const filtered = threads.filter((th) => {
    if (agentFilter !== "all" && th.assistantId !== agentFilter) return false;
    const q = query.trim().toLowerCase();
    if (q && !th.title.toLowerCase().includes(q) && !th.threadId.toLowerCase().includes(q)) {
      return false;
    }
    return true;
  });

  const agents = Array.from(new Set(threads.map((t) => t.assistantId)));

  return (
    <div className="page-scroll">
      <div className="page-header">
        <div>
          <h1 className="page-title">{lang === "ru" ? "Задачи и сессии" : "Tasks"}</h1>
          <p className="page-sub">
            {lang === "ru"
              ? "Управление запущенными и завершёнными сессиями агентов Decepticon"
              : "Active, paused, and historical Decepticon orchestrator threads"}
          </p>
        </div>
        <button className="btn btn-primary" onClick={onNewTask}>
          <Plus size={15} /> {lang === "ru" ? "Новая задача" : "New task"}
        </button>
      </div>

      {/* Filter Bar (ARTEX Tasks style) */}
      <div
        className="panel"
        style={{
          padding: "10px 14px",
          marginBottom: 14,
          display: "flex",
          alignItems: "center",
          gap: 10,
          flexWrap: "wrap",
        }}
      >
        <div style={{ position: "relative", flex: 1, minWidth: 220 }}>
          <Search
            size={14}
            style={{
              position: "absolute",
              left: 10,
              top: "50%",
              transform: "translateY(-50%)",
              color: "var(--text-muted)",
            }}
          />
          <input
            className="input"
            style={{ width: "100%", paddingLeft: 30 }}
            placeholder={lang === "ru" ? "Поиск по названию или ID…" : "Search description / goal / ID"}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </div>

        <select
          className="select"
          value={agentFilter}
          onChange={(e) => setAgentFilter(e.target.value)}
        >
          <option value="all">{lang === "ru" ? "Все агенты" : "All agents"}</option>
          {agents.map((a) => (
            <option key={a} value={a}>
              {a}
            </option>
          ))}
        </select>

        <span style={{ fontSize: 12, color: "var(--text-muted)" }}>
          {filtered.length}/{threads.length} {lang === "ru" ? "задач" : "tasks"}
        </span>

        <button className="btn btn-sm" disabled={loading} onClick={() => void load()}>
          <RefreshCw size={13} />
        </button>
      </div>

      <div className="table-card">
        <table className="data-table">
          <thead>
            <tr>
              <th>ID</th>
              <th>{lang === "ru" ? "Название" : "Name"}</th>
              <th>{lang === "ru" ? "Операция" : "Engagement"}</th>
              <th>{lang === "ru" ? "Агент" : "Agent"}</th>
              <th>{lang === "ru" ? "Статус" : "Status"}</th>
              <th>{lang === "ru" ? "Обновлено" : "Updated"}</th>
              <th style={{ textAlign: "right" }}>{lang === "ru" ? "Действия" : "Actions"}</th>
            </tr>
          </thead>
          <tbody>
            {filtered.length === 0 ? (
              <tr>
                <td colSpan={7} style={{ textAlign: "center", padding: 28, color: "var(--text-muted)" }}>
                  {lang === "ru"
                    ? "Нет задач. Нажмите «Новая задача», чтобы запустить агента."
                    : "No tasks yet. Click 'New task' to start an operation."}
                </td>
              </tr>
            ) : (
              filtered.map((th) => {
                const st = (th.status || "idle").toLowerCase();
                const pillClass =
                  st === "busy" || st === "running"
                    ? "running"
                    : st === "interrupted" || st === "paused"
                      ? "paused"
                      : "completed";
                return (
                  <tr key={th.threadId}>
                    <td>
                      <span
                        style={{
                          fontFamily: "var(--mono)",
                          fontSize: 12,
                          padding: "2px 6px",
                          borderRadius: 5,
                          background: "var(--bg-muted)",
                        }}
                      >
                        {th.threadId.slice(0, 12)}
                      </span>
                    </td>
                    <td style={{ fontWeight: 600 }}>{th.title}</td>
                    <td style={{ color: "var(--text-dim)" }}>{th.engagement || "—"}</td>
                    <td>
                      <span className="status-pill">{th.assistantId}</span>
                    </td>
                    <td>
                      <span className={`status-pill ${pillClass}`}>● {st}</span>
                    </td>
                    <td style={{ fontSize: 12, color: "var(--text-muted)", fontFamily: "var(--mono)" }}>
                      {new Date(th.updatedAt).toLocaleString()}
                    </td>
                    <td style={{ textAlign: "right" }}>
                      <div style={{ display: "inline-flex", gap: 6 }}>
                        <button
                          className="btn btn-sm"
                          title={lang === "ru" ? "Открыть в чате" : "Inspect in Chat"}
                          onClick={() => onOpenThread(th.threadId)}
                        >
                          <Eye size={13} /> {lang === "ru" ? "Открыть" : "Open"}
                        </button>
                        <button
                          className="btn btn-sm btn-danger"
                          title={lang === "ru" ? "Остановить" : "Abort"}
                          onClick={() => void api.cancelRun(th.threadId, null, "interrupt").then(load)}
                        >
                          <Square size={12} />
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
