import React, { useEffect, useRef, useState } from "react";
import { Terminal as XTerm } from "@xterm/xterm";
import { FitAddon } from "@xterm/addon-fit";
import "@xterm/xterm/css/xterm.css";
import { Plus, RefreshCw, Square, Terminal, Trash2, Zap } from "lucide-react";
import type { TmuxSessionInfo } from "../../shared/types.js";
import { api } from "../api.js";
import type { Lang } from "../i18n.js";

interface Props {
  lang: Lang;
  engagementSlug?: string;
  demoMode: boolean;
}

const QUICK_COMMANDS = ["whoami && id", "ss -tulpn", "ls -la /workspace", "ps aux | head -n 20"];

export function SandboxTab({ lang, engagementSlug, demoMode }: Props) {
  const [sessions, setSessions] = useState<TmuxSessionInfo[]>([]);
  const [activeSession, setActiveSession] = useState<string>("main");
  const [command, setCommand] = useState<string>("");
  const [newSessionName, setNewSessionName] = useState<string>("");
  const [showNewSession, setShowNewSession] = useState<boolean>(false);
  const [wsConnected, setWsConnected] = useState<boolean>(false);
  const [busy, setBusy] = useState<boolean>(false);

  const termContainerRef = useRef<HTMLDivElement | null>(null);
  const termRef = useRef<XTerm | null>(null);
  const fitRef = useRef<FitAddon | null>(null);
  const wsRef = useRef<WebSocket | null>(null);
  const activeSessionRef = useRef<string>(activeSession);
  const engagementRef = useRef<string | undefined>(engagementSlug);

  activeSessionRef.current = activeSession;
  engagementRef.current = engagementSlug;

  const loadSessions = async () => {
    try {
      const list = await api.listTmuxSessions();
      setSessions(list.sessions);
      if (list.sessions.length > 0 && !list.sessions.some((s) => s.name === activeSessionRef.current)) {
        setActiveSession(list.sessions[0].name);
      }
    } catch {
      setSessions([]);
    }
  };

  useEffect(() => {
    void loadSessions();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [demoMode]);

  // Mount xterm.js once
  useEffect(() => {
    const el = termContainerRef.current;
    if (!el) return;

    const term = new XTerm({
      convertEol: true,
      cursorBlink: false,
      disableStdin: true,
      fontSize: 13,
      lineHeight: 1.35,
      fontFamily: '"JetBrains Mono", "Cascadia Code", ui-monospace, SFMono-Regular, Menlo, monospace',
      theme: {
        background: "#0b0f17",
        foreground: "#e2e8f0",
        cursor: "#38bdf8",
        selectionBackground: "rgba(56, 189, 248, 0.25)",
        black: "#1e293b",
        red: "#f87171",
        green: "#34d399",
        yellow: "#fbbf24",
        blue: "#60a5fa",
        magenta: "#c084fc",
        cyan: "#22d3ee",
        white: "#f1f5f9",
      },
    });

    const fit = new FitAddon();
    term.loadAddon(fit);
    term.open(el);
    fit.fit();

    termRef.current = term;
    fitRef.current = fit;

    const observer = new ResizeObserver(() => {
      try {
        fit.fit();
      } catch {
        // Ignore transient resize errors
      }
    });
    observer.observe(el);

    return () => {
      observer.disconnect();
      term.dispose();
      termRef.current = null;
      fitRef.current = null;
    };
  }, []);

  // Connect authenticated WebSocket stream for live ANSI tmux frames
  useEffect(() => {
    const proto = window.location.protocol === "https:" ? "wss:" : "ws:";
    const qs = new URLSearchParams({ session: activeSessionRef.current });
    if (engagementRef.current) qs.set("engagement", engagementRef.current);
    const url = `${proto}//${window.location.host}/ws/sandbox?${qs.toString()}`;

    let closed = false;
    let reconnectTimer: number | null = null;

    const connect = () => {
      if (closed) return;
      const ws = new WebSocket(url);
      wsRef.current = ws;

      ws.onopen = () => {
        setWsConnected(true);
      };

      ws.onmessage = (ev) => {
        try {
          const msg = JSON.parse(String(ev.data)) as {
            type: "frame" | "error";
            output?: string;
            message?: string;
          };
          const term = termRef.current;
          if (!term) return;
          if (msg.type === "frame" && typeof msg.output === "string") {
            term.reset();
            term.write(msg.output || "\x1b[90m(empty tmux pane)\x1b[0m");
            term.scrollToBottom();
          } else if (msg.type === "error" && msg.message) {
            term.writeln(`\r\n\x1b[31m[error]: ${msg.message}\x1b[0m`);
          }
        } catch {
          // ignore invalid frame
        }
      };

      ws.onclose = () => {
        setWsConnected(false);
        if (!closed) {
          reconnectTimer = window.setTimeout(connect, 2500);
        }
      };

      ws.onerror = () => {
        setWsConnected(false);
      };
    };

    connect();

    return () => {
      closed = true;
      if (reconnectTimer !== null) clearTimeout(reconnectTimer);
      wsRef.current?.close();
      wsRef.current = null;
    };
  }, [demoMode]);

  // Inform WS when active session or engagement changes
  useEffect(() => {
    const ws = wsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(
        JSON.stringify({
          type: "select",
          session: activeSession,
          engagement: engagementSlug,
        }),
      );
    }
  }, [activeSession, engagementSlug]);

  const sendWs = (payload: Record<string, unknown>): boolean => {
    const ws = wsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(payload));
      return true;
    }
    return false;
  };

  const runCommand = async (cmd: string) => {
    if (!cmd.trim() || busy) return;
    setBusy(true);
    try {
      if (!sendWs({ type: "exec", command: cmd, engagement: engagementSlug })) {
        await api.execTmux(activeSession, cmd, engagementSlug);
      }
      await loadSessions();
    } catch (err) {
      termRef.current?.writeln(
        `\r\n\x1b[31m[exec error]: ${err instanceof Error ? err.message : String(err)}\x1b[0m`,
      );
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

  const handleSignal = async (sig: "C-c" | "C-d" | "C-l") => {
    if (!sendWs({ type: "signal", signal: sig })) {
      await api.sendTmuxSignal(activeSession, sig).catch(() => {});
    }
  };

  const handleCreateSession = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = newSessionName.trim().replace(/[^a-zA-Z0-9_.-]/g, "-");
    if (!clean) return;
    setBusy(true);
    try {
      await api.createTmuxSession(clean, engagementSlug);
      setNewSessionName("");
      setShowNewSession(false);
      await loadSessions();
      setActiveSession(clean);
    } catch (err) {
      termRef.current?.writeln(
        `\r\n\x1b[31m[new session error]: ${err instanceof Error ? err.message : String(err)}\x1b[0m`,
      );
    } finally {
      setBusy(false);
    }
  };

  const handleKillSession = async () => {
    await api.killTmux(activeSession, engagementSlug).catch(() => {});
    await loadSessions();
    setActiveSession("main");
  };

  return (
    <div style={{ display: "flex", width: "100%", height: "100%", overflow: "hidden" }}>
      <aside className="chat-sessions-pane" style={{ width: 245 }}>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 6 }}>
          <strong style={{ fontSize: 12.5, display: "inline-flex", alignItems: "center", gap: 6 }}>
            <Terminal size={14} /> Kali tmux
          </strong>
          <div style={{ display: "flex", gap: 4 }}>
            <button
              className="btn btn-sm"
              title={lang === "ru" ? "Новая сессия" : "New session"}
              onClick={() => setShowNewSession((v) => !v)}
            >
              <Plus size={12} />
            </button>
            <button
              className="btn btn-sm"
              title={lang === "ru" ? "Обновить список" : "Refresh"}
              onClick={() => {
                void loadSessions();
                sendWs({ type: "refresh" });
              }}
            >
              <RefreshCw size={12} />
            </button>
          </div>
        </div>

        {showNewSession && (
          <form onSubmit={(e) => void handleCreateSession(e)} style={{ display: "flex", gap: 4 }}>
            <input
              className="input"
              style={{ flex: 1, fontSize: 12, fontFamily: "var(--mono)" }}
              placeholder="recon-1"
              value={newSessionName}
              onChange={(e) => setNewSessionName(e.target.value)}
              autoFocus
            />
            <button type="submit" className="btn btn-primary btn-sm" disabled={busy || !newSessionName.trim()}>
              Add
            </button>
          </form>
        )}

        <div style={{ flex: 1, overflowY: "auto", display: "flex", flexDirection: "column", gap: 4 }}>
          {(sessions.length > 0 ? sessions : [{ name: "main", windows: 1, attached: false }]).map(
            (s) => (
              <button
                key={s.name}
                className={`thread-item ${activeSession === s.name ? "active" : ""}`}
                onClick={() => setActiveSession(s.name)}
              >
                <div style={{ fontWeight: 600, fontSize: 12.5, fontFamily: "var(--mono)" }}>
                  {s.name}
                </div>
                <div style={{ fontSize: 11, color: "var(--text-muted)" }}>
                  windows: {s.windows} · {s.attached ? "attached" : "detached"}
                </div>
              </button>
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
        <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
          <span className="status-pill">
            <span className={`dot ${wsConnected ? "ok" : "err"}`} />
            tmux: {activeSession} · {wsConnected ? "WS Live" : "Reconnecting"}
          </span>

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

          <div style={{ marginLeft: "auto", display: "flex", gap: 6 }}>
            <button
              type="button"
              className="btn btn-amber btn-sm"
              title="Send SIGINT (Ctrl+C)"
              onClick={() => void handleSignal("C-c")}
            >
              <Zap size={12} /> Ctrl+C
            </button>
            <button
              type="button"
              className="btn btn-sm"
              title="Clear pane (Ctrl+L)"
              onClick={() => void handleSignal("C-l")}
            >
              <Square size={11} /> Clear
            </button>
            <button
              type="button"
              className="btn btn-danger btn-sm"
              onClick={() => void handleKillSession()}
            >
              <Trash2 size={12} /> {lang === "ru" ? "Завершить" : "Kill"}
            </button>
          </div>
        </div>

        <div
          ref={termContainerRef}
          style={{
            flex: 1,
            minHeight: 0,
            borderRadius: 10,
            overflow: "hidden",
            background: "#0b0f17",
            border: "1px solid var(--border)",
            padding: 8,
          }}
        />

        <form style={{ display: "flex", gap: 8 }} onSubmit={(e) => void handleExec(e)}>
          <input
            className="input"
            style={{ flex: 1, fontFamily: "var(--mono)" }}
            placeholder={
              lang === "ru"
                ? `Отправить команду в Kali tmux (${activeSession}), напр. whoami или nmap -sV…`
                : `Send command to Kali tmux (${activeSession}), e.g. whoami or nmap -sV…`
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
