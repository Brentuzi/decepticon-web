import { useEffect, useState } from "react";
import { Download, Play, RefreshCw, RotateCw, Search, Shield, Square } from "lucide-react";
import { api } from "../api.js";
import type { Lang } from "../i18n.js";

interface AuditEntry {
  ts: string;
  actor: string;
  action: string;
  target?: string;
  status: "ok" | "error";
  detail?: string;
}

interface ContainerInfo {
  id: string;
  name: string;
  image: string;
  state: string;
  status: string;
  isSelf: boolean;
}

interface StackJob {
  running: boolean;
  action: string | null;
  startedAt: string | null;
  finishedAt: string | null;
  exitCode: number | null;
  logs: string;
}

interface Props {
  lang: Lang;
}

export function LogsTab({ lang }: Props) {
  const [subTab, setSubTab] = useState<"containers" | "audit">("containers");
  const [auditEntries, setAuditEntries] = useState<AuditEntry[]>([]);
  const [auditFilter, setAuditFilter] = useState<string>("");
  const [available, setAvailable] = useState(false);
  const [composeExists, setComposeExists] = useState(false);
  const [containers, setContainers] = useState<ContainerInfo[]>([]);
  const [job, setJob] = useState<StackJob | null>(null);
  const [selectedContainer, setSelectedContainer] = useState<string>("decepticon-web");
  const [logs, setLogs] = useState<string>("");
  const [filterText, setFilterText] = useState<string>("");
  const [autoRefresh, setAutoRefresh] = useState<boolean>(true);
  const [busyContainer, setBusyContainer] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadContainers = async () => {
    try {
      const res = await api.listDockerContainers();
      setAvailable(res.available);
      setComposeExists(res.composeFileExists);
      setContainers(res.containers);
      setJob(res.job);
      if (res.containers.length > 0 && !res.containers.some((c) => c.name === selectedContainer)) {
        const preferred =
          res.containers.find((c) => c.name.includes("langgraph") || c.name.includes("quantum")) ??
          res.containers[0];
        setSelectedContainer(preferred.name);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Docker API unavailable");
    }
  };

  const loadLogs = async (name = selectedContainer) => {
    if (!name) return;
    try {
      const res = await api.getContainerLogs(name, 250);
      setLogs(res.logs);
    } catch (err) {
      setLogs(`[Unable to read logs for ${name}]: ${err instanceof Error ? err.message : String(err)}`);
    }
  };

  const loadAudit = async (filter = auditFilter) => {
    try {
      const res = await api.getAuditLog(200, filter.trim() || undefined);
      setAuditEntries(res.entries);
    } catch {
      setAuditEntries([]);
    }
  };

  useEffect(() => {
    void loadContainers();
    void loadAudit("");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (subTab === "audit") {
      void loadAudit(auditFilter);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [subTab, auditFilter]);

  useEffect(() => {
    if (available && selectedContainer) {
      void loadLogs(selectedContainer);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [available, selectedContainer]);

  useEffect(() => {
    if (!autoRefresh || !available) return;
    const timer = setInterval(() => {
      if (selectedContainer) void loadLogs(selectedContainer);
      if (job?.running) {
        void api.getStackJob().then((r) => {
          setJob(r.job);
          if (!r.job.running) void loadContainers();
        });
      }
    }, 2500);
    return () => clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoRefresh, available, selectedContainer, job?.running]);

  const handleStackAction = async (action: "up" | "down" | "restart") => {
    setError(null);
    try {
      const res = await api.runStackAction(action);
      setJob(res.job);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Stack command failed");
    }
  };

  const handleContainerAction = async (name: string, action: "start" | "stop" | "restart") => {
    setBusyContainer(name);
    setError(null);
    try {
      await api.controlContainer(name, action);
      await loadContainers();
      if (name === selectedContainer) await loadLogs(name);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Container action failed");
    } finally {
      setBusyContainer(null);
    }
  };

  const filteredLogs = filterText.trim()
    ? logs
        .split(/\r?\n/)
        .filter((l) => l.toLowerCase().includes(filterText.trim().toLowerCase()))
        .join("\n")
    : logs;

  const downloadLog = () => {
    const blob = new Blob([logs], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${selectedContainer}.log`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="page-scroll">
      <div className="page-header">
        <div>
          <h1 className="page-title">
            {lang === "ru" ? "Контейнеры Decepticon и Live-логи" : "Decepticon Containers & Live Logs"}
          </h1>
          <p className="page-sub">
            {lang === "ru"
              ? "Управление Docker-стеком Decepticon (строго только контейнеры decepticon*) и просмотр логов в реальном времени"
              : "Manage Decepticon Docker stack lifecycle (strictly scoped to decepticon* containers) and stream container logs"}
          </p>
        </div>

        <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
          <div
            style={{
              display: "inline-flex",
              padding: 2,
              borderRadius: 8,
              border: "1px solid var(--border)",
              background: "var(--bg-subtle)",
              gap: 2,
            }}
          >
            <button
              className="btn btn-sm"
              style={{
                border: "none",
                background: subTab === "containers" ? "var(--card)" : "transparent",
                fontWeight: subTab === "containers" ? 600 : 500,
              }}
              onClick={() => setSubTab("containers")}
            >
              {lang === "ru" ? "Контейнеры и Логи" : "Containers & Logs"}
            </button>
            <button
              className="btn btn-sm"
              style={{
                border: "none",
                background: subTab === "audit" ? "var(--card)" : "transparent",
                fontWeight: subTab === "audit" ? 600 : 500,
              }}
              onClick={() => setSubTab("audit")}
            >
              <Shield size={12} /> {lang === "ru" ? "Аудит действий" : "Audit Log"}
            </button>
          </div>
          {subTab === "containers" && (
            <>
              <button
                className="btn btn-primary"
                disabled={!available || !composeExists || job?.running}
                onClick={() => void handleStackAction("up")}
              >
                <Play size={14} /> {lang === "ru" ? "Запустить Decepticon" : "Start Stack"}
              </button>
              <button
                className="btn"
                disabled={!available || !composeExists || job?.running}
                onClick={() => void handleStackAction("restart")}
              >
                <RotateCw size={14} /> {lang === "ru" ? "Перезапустить" : "Restart Stack"}
              </button>
              <button
                className="btn btn-danger"
                disabled={!available || !composeExists || job?.running}
                onClick={() => void handleStackAction("down")}
              >
                <Square size={13} /> {lang === "ru" ? "Остановить стек" : "Stop Stack"}
              </button>
            </>
          )}
        </div>
      </div>

      {subTab === "audit" ? (
        <div className="table-card">
          <div
            style={{
              padding: "11px 16px",
              borderBottom: "1px solid var(--border)",
              display: "flex",
              gap: 10,
              alignItems: "center",
            }}
          >
            <strong>
              {lang === "ru" ? "Журнал аудита оператора" : "Operator Audit Log"} ({auditEntries.length})
            </strong>
            <input
              className="input"
              style={{ maxWidth: 260, marginLeft: "auto" }}
              placeholder={lang === "ru" ? "Фильтр по действию (auth, docker, llm…)" : "Filter action (auth, docker, llm…)"}
              value={auditFilter}
              onChange={(e) => setAuditFilter(e.target.value)}
            />
            <button className="btn btn-sm" onClick={() => void loadAudit(auditFilter)}>
              <RefreshCw size={12} />
            </button>
          </div>
          <table className="data-table">
            <thead>
              <tr>
                <th>Timestamp</th>
                <th>Actor</th>
                <th>Action</th>
                <th>Target</th>
                <th>Status</th>
                <th>Detail</th>
              </tr>
            </thead>
            <tbody>
              {auditEntries.length === 0 ? (
                <tr>
                  <td colSpan={6} style={{ textAlign: "center", padding: 24, color: "var(--text-muted)" }}>
                    {lang === "ru" ? "Записей аудита пока нет." : "No audit entries recorded yet."}
                  </td>
                </tr>
              ) : (
                auditEntries.map((e, idx) => (
                  <tr key={`${e.ts}-${idx}`}>
                    <td style={{ fontFamily: "var(--mono)", fontSize: 11.5, color: "var(--text-muted)" }}>
                      {new Date(e.ts).toLocaleString()}
                    </td>
                    <td style={{ fontWeight: 600 }}>{e.actor}</td>
                    <td style={{ fontFamily: "var(--mono)", fontSize: 12 }}>{e.action}</td>
                    <td style={{ fontFamily: "var(--mono)", fontSize: 12, color: "var(--text-dim)" }}>
                      {e.target || "—"}
                    </td>
                    <td>
                      <span className={`status-pill ${e.status === "ok" ? "confirmed" : "critical"}`}>
                        ● {e.status}
                      </span>
                    </td>
                    <td style={{ fontSize: 12, color: "var(--text-muted)" }}>{e.detail || "—"}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      ) : (
        <>

      {error && (
        <div
          className="status-pill critical"
          style={{ display: "flex", padding: "9px 14px", borderRadius: 8, marginBottom: 14 }}
        >
          {error}
        </div>
      )}

      {/* Active / Recent Stack Compose Job Output */}
      {job && job.logs && (
        <div className="panel" style={{ marginBottom: 16 }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 8 }}>
            <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
              <strong>
                {lang === "ru" ? "Выполнение Docker Compose" : "Docker Compose Job"} ({job.action})
              </strong>
              <span
                className={`status-pill ${
                  job.running ? "running" : job.exitCode === 0 ? "confirmed" : "critical"
                }`}
              >
                ● {job.running ? "Running…" : job.exitCode === 0 ? "Completed (0)" : `Failed (${job.exitCode})`}
              </span>
            </div>
            <button className="btn btn-sm" onClick={() => void loadContainers()}>
              <RefreshCw size={12} />
            </button>
          </div>
          <pre className="pre-code" style={{ maxHeight: 200 }}>
            {job.logs}
          </pre>
        </div>
      )}

      {/* Containers Table */}
      <div className="table-card" style={{ marginBottom: 18 }}>
        <div
          style={{
            padding: "11px 16px",
            borderBottom: "1px solid var(--border)",
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
          }}
        >
          <strong>
            {lang === "ru" ? "Контейнеры Decepticon на сервере" : "Decepticon Containers"} ({containers.length})
          </strong>
          <button className="btn btn-sm" onClick={() => void loadContainers()}>
            <RefreshCw size={12} /> {lang === "ru" ? "Обновить" : "Refresh"}
          </button>
        </div>

        <table className="data-table">
          <thead>
            <tr>
              <th>Container</th>
              <th>Image</th>
              <th>State</th>
              <th>Status</th>
              <th style={{ textAlign: "right" }}>{lang === "ru" ? "Управление" : "Controls"}</th>
            </tr>
          </thead>
          <tbody>
            {containers.length === 0 ? (
              <tr>
                <td colSpan={5} style={{ textAlign: "center", padding: 24, color: "var(--text-muted)" }}>
                  {available
                    ? lang === "ru"
                      ? "Контейнеры Decepticon ещё не созданы. Сначала укажите LLM-ключ в «Ключи и Креды», затем нажмите «Запустить Decepticon»."
                      : "No Decepticon containers found. Configure an LLM key in API Keys & Creds, then click 'Start Stack'."
                    : lang === "ru"
                      ? "Docker socket (/var/run/docker.sock) не примонтирован."
                      : "Docker socket (/var/run/docker.sock) is not mounted."}
                </td>
              </tr>
            ) : (
              containers.map((c) => (
                <tr
                  key={c.id}
                  style={{
                    cursor: "pointer",
                    background: selectedContainer === c.name ? "var(--bg-subtle)" : undefined,
                  }}
                  onClick={() => setSelectedContainer(c.name)}
                >
                  <td style={{ fontWeight: 600, fontFamily: "var(--mono)", fontSize: 12.5 }}>
                    {c.name}
                  </td>
                  <td style={{ fontSize: 12, color: "var(--text-dim)", fontFamily: "var(--mono)" }}>
                    {c.image}
                  </td>
                  <td>
                    <span className={`status-pill ${c.state === "running" ? "confirmed" : "paused"}`}>
                      ● {c.state}
                    </span>
                  </td>
                  <td style={{ fontSize: 12, color: "var(--text-muted)" }}>{c.status}</td>
                  <td style={{ textAlign: "right" }} onClick={(e) => e.stopPropagation()}>
                    <div style={{ display: "inline-flex", gap: 6 }}>
                      <button
                        className="btn btn-sm"
                        onClick={() => setSelectedContainer(c.name)}
                      >
                        Logs
                      </button>
                      {!c.isSelf && c.state !== "running" && (
                        <button
                          className="btn btn-sm"
                          disabled={busyContainer === c.name}
                          onClick={() => void handleContainerAction(c.name, "start")}
                        >
                          <Play size={12} />
                        </button>
                      )}
                      {!c.isSelf && (
                        <button
                          className="btn btn-sm"
                          disabled={busyContainer === c.name}
                          onClick={() => void handleContainerAction(c.name, "restart")}
                        >
                          <RotateCw size={12} />
                        </button>
                      )}
                      {!c.isSelf && c.state === "running" && (
                        <button
                          className="btn btn-sm btn-danger"
                          disabled={busyContainer === c.name}
                          onClick={() => void handleContainerAction(c.name, "stop")}
                        >
                          <Square size={11} />
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {/* Live Logs Viewer */}
      <div className="panel" style={{ display: "flex", flexDirection: "column", gap: 10 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
          <strong style={{ fontFamily: "var(--mono)" }}>{selectedContainer}</strong>

          <div style={{ position: "relative", minWidth: 220, flex: 1 }}>
            <Search
              size={13}
              style={{
                position: "absolute",
                left: 9,
                top: "50%",
                transform: "translateY(-50%)",
                color: "var(--text-muted)",
              }}
            />
            <input
              className="input"
              style={{ width: "100%", paddingLeft: 28 }}
              placeholder={lang === "ru" ? "Фильтр строк лога…" : "Filter log lines…"}
              value={filterText}
              onChange={(e) => setFilterText(e.target.value)}
            />
          </div>

          <label style={{ fontSize: 12, color: "var(--text-dim)", display: "flex", gap: 6 }}>
            <input
              type="checkbox"
              checked={autoRefresh}
              onChange={(e) => setAutoRefresh(e.target.checked)}
            />
            Auto (2.5s)
          </label>

          <button className="btn btn-sm" onClick={() => void loadLogs(selectedContainer)}>
            <RefreshCw size={12} />
          </button>
          <button className="btn btn-sm" onClick={downloadLog}>
            <Download size={12} /> .log
          </button>
        </div>

        <div className="terminal-screen" style={{ minHeight: 320, maxHeight: 480 }}>
          {filteredLogs || "(no log output yet)"}
        </div>
      </div>
        </>
      )}
    </div>
  );
}
