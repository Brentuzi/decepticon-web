import React, { useEffect, useState } from "react";
import type { TmuxSessionInfo } from "../../shared/types.js";
import { api } from "../api.js";
import type { Lang } from "../i18n.js";

interface Props {
  lang: Lang;
  engagementSlug?: string;
  demoMode: boolean;
}

const ANSI_REGEX = /\u001b\[[0-9;?]*[ -/]*[@-~]/g;
const QUICK_COMMANDS = ["whoami && id", "ss -tulpn", "ls -la /workspace", "ps aux | head -n 20"];

export function SandboxTab({ lang, engagementSlug, demoMode }: Props) {
  const [sessions, setSessions] = useState<TmuxSessionInfo[]>([]);
  const [activeSession, setActiveSession] = useState<string>("main");
  const [output, setOutput] = useState<string>("");
  const [command, setCommand] = useState<string>("");
  const [autoRefresh, setAutoRefresh] = useState<boolean>(true);
  const [busy, setBusy] = useState<boolean>(false);

  const loadSessionsAndPane = async (targetSession = activeSession) => {
    try {
      const list = await api.listTmuxSessions();
      setSessions(list.sessions);
      const chosen =
        list.sessions.some((s) => s.name === targetSession) || targetSession === "main"
          ? targetSession
          : list.sessions[0]?.name || "main";
      const cap = await api.captureTmux(chosen);
      setOutput(cap.output.replace(ANSI_REGEX, ""));
    } catch (err) {
      setOutput(err instanceof Error ? `[Sandbox offline]: ${err.message}` : "Sandbox offline");
    }
  };

  useEffect(() => {
    void loadSessionsAndPane();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeSession, demoMode]);

  useEffect(() => {
    if (!autoRefresh) return;
    const timer = setInterval(() => void loadSessionsAndPane(), 4000);
    return () => clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoRefresh, activeSession, demoMode]);

  const runCommand = async (cmd: string) => {
    if (!cmd.trim() || busy) return;
    setBusy(true);
    try {
      await api.execTmux(activeSession, cmd, engagementSlug);
      await loadSessionsAndPane(activeSession);
    } catch (err) {
      setOutput((prev) => `${prev}\n[exec error]: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setBusy(false);
    }
  };

  const handleExec = async (e: React.FormEvent) => {
    e.preventDefault();
    const cmd = command;
    setCommand("");
    await runCommand(cmd);
  };

  return (
    <div style={{ display: "flex", width: "100%", height: "100%", overflow: "hidden" }}>
      <aside className="sidebar-col" style={{ width: 240 }}>
        <div className="col-header">
          <span>Kali tmux Sessions</span>
          <button className="btn btn-sm" onClick={() => void loadSessionsAndPane()}>
            ↻
          </button>
        </div>
        <div className="thread-list">
          {(sessions.length > 0 ? sessions : [{ name: "main", windows: 1, attached: false }]).map(
            (s) => (
              <div
                key={s.name}
                className={`thread-item ${activeSession === s.name ? "active" : ""}`}
                onClick={() => setActiveSession(s.name)}
              >
                <div className="thread-title">{s.name}</div>
                <div className="thread-meta">
                  windows: {s.windows} · {s.attached ? "attached" : "detached"}
                </div>
              </div>
            ),
          )}
        </div>
      </aside>

      <section
        style={{
          flex: 1,
          display: "flex",
          flexDirection: "column",
          padding: 16,
          gap: 10,
          overflow: "hidden",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
          <span className="badge">tmux: {activeSession}</span>
          <label style={{ fontSize: 12, color: "var(--text-dim)", display: "flex", gap: 6 }}>
            <input
              type="checkbox"
              checked={autoRefresh}
              onChange={(e) => setAutoRefresh(e.target.checked)}
            />
            {lang === "ru" ? "Автообновление (4с)" : "Auto-refresh (4s)"}
          </label>

          <div style={{ display: "flex", gap: 4, flexWrap: "wrap" }}>
            {QUICK_COMMANDS.map((qc) => (
              <button
                key={qc}
                type="button"
                className="btn btn-sm"
                disabled={busy}
                onClick={() => void runCommand(qc)}
              >
                {qc}
              </button>
            ))}
          </div>

          <button
            className="btn btn-sm"
            style={{ marginLeft: "auto" }}
            onClick={() =>
              void api.killTmux(activeSession, engagementSlug).then(() => loadSessionsAndPane("main"))
            }
          >
            {lang === "ru" ? "Завершить сессию" : "Kill Session"}
          </button>
        </div>

        <div className="terminal-screen">{output || "(empty pane)"}</div>

        <form style={{ display: "flex", gap: 8 }} onSubmit={(e) => void handleExec(e)}>
          <input
            className="input"
            style={{ flex: 1, fontFamily: "var(--mono)" }}
            placeholder={
              lang === "ru"
                ? `Отправить команду в Kali tmux (${activeSession}), напр. whoami или ss -tulpn…`
                : `Send command to Kali tmux (${activeSession}), e.g. whoami or ss -tulpn…`
            }
            value={command}
            onChange={(e) => setCommand(e.target.value)}
          />
          <button type="submit" className="btn btn-primary" disabled={busy || !command.trim()}>
            Run in Kali
          </button>
        </form>
      </section>
    </div>
  );
}
