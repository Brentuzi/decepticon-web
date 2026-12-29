import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowUp,
  Bot,
  Check,
  ChevronRight,
  ListTodo,
  Pause,
  Play,
  Plus,
  Square,
  User,
  X,
} from "lucide-react";
import type {
  ActiveQuestion,
  AgentEvent,
  AssistantInfo,
  BundleInfo,
  EngagementSummary,
  LLMProfileItem,
  ThreadSummary,
} from "../../shared/types.js";
import { deriveOpplan } from "../../shared/opplan.js";
import { api, streamThreadRun } from "../api.js";
import type { Lang } from "../i18n.js";
import { MarkdownView } from "./MarkdownView.js";

interface Props {
  lang: Lang;
  engagement: EngagementSummary | null;
  assistants: AssistantInfo[];
  bundles: BundleInfo[];
  modelOverride: string;
  llmProfiles: LLMProfileItem[];
  onModelOverride: (m: string) => void;
  demoMode: boolean;
  initialThreadId?: string | null;
  initialAssistantId?: string | null;
  initialPrompt?: string | null;
  onClearInitial?: () => void;
  onBundlesChange: (b: BundleInfo[]) => void;
  onBudgetUpdate: (b: { spent: number; cap: number; pct: number } | null) => void;
  onStreamStatusChange?: (status: { streaming: boolean; hasQuestion: boolean }) => void;
}

function InlineToolRow({ ev }: { ev: AgentEvent }) {
  const [open, setOpen] = useState(false);
  const cmd = ev.toolArgs?.command ? String(ev.toolArgs.command) : "";
  const preview = cmd || ev.toolName || ev.type;

  return (
    <div className="tool-inline-row">
      <div
        style={{
          display: "flex",
          alignItems: "center",
          gap: 7,
          cursor: "pointer",
          userSelect: "none",
        }}
        onClick={() => setOpen((v) => !v)}
      >
        <ChevronRight
          size={13}
          style={{
            transform: open ? "rotate(90deg)" : "none",
            transition: "transform 0.12s",
            color: "var(--text-muted)",
            flexShrink: 0,
          }}
        />
        {ev.subagent && (
          <span
            style={{
              padding: "1px 6px",
              borderRadius: 4,
              background: "var(--primary)",
              color: "var(--primary-fg)",
              fontSize: 10.5,
              fontWeight: 600,
            }}
          >
            {ev.subagent}
          </span>
        )}
        <span style={{ color: "var(--accent)", fontWeight: 600 }}>
          {ev.toolName || ev.type}
        </span>
        <span
          style={{
            color: "var(--text-dim)",
            overflow: "hidden",
            textOverflow: "ellipsis",
            whiteSpace: "nowrap",
            flex: 1,
          }}
        >
          {preview}
        </span>
        <Check
          size={13}
          style={{
            color: ev.status === "error" ? "var(--crit-fg)" : "var(--ok-fg)",
            flexShrink: 0,
          }}
        />
      </div>
      {open && (
        <pre className="pre-code" style={{ marginTop: 6 }}>
          {ev.content || "(empty output)"}
        </pre>
      )}
    </div>
  );
}

export function OperationsTab({
  lang,
  engagement,
  assistants,
  modelOverride,
  llmProfiles,
  onModelOverride,
  demoMode,
  initialThreadId,
  initialAssistantId,
  initialPrompt,
  onClearInitial,
  onBudgetUpdate,
  onStreamStatusChange,
}: Props) {
  const [threads, setThreads] = useState<ThreadSummary[]>([]);
  const [agentFilter, setAgentFilter] = useState<string>("all");
  const [activeThreadId, setActiveThreadId] = useState<string | null>(null);
  const [assistantId, setAssistantId] = useState<string>(initialAssistantId || "decepticon");
  const [workflowId, setWorkflowId] = useState<string>("red-team");
  const [events, setEvents] = useState<AgentEvent[]>([]);
  const [streamingText, setStreamingText] = useState<string>("");
  const [activeQuestion, setActiveQuestion] = useState<ActiveQuestion | null>(null);
  const [customAnswer, setCustomAnswer] = useState<string>("");
  const [selectedOptions, setSelectedOptions] = useState<string[]>([]);
  const [prompt, setPrompt] = useState<string>("");
  const [queuedMessages, setQueuedMessages] = useState<string[]>([]);
  const [streaming, setStreaming] = useState<boolean>(false);
  const [paused, setPaused] = useState<boolean>(false);
  const [runId, setRunId] = useState<string | null>(null);
  const [msgCount, setMsgCount] = useState<number>(0);
  const [showOpplan, setShowOpplan] = useState<boolean>(true);

  const abortRef = useRef<AbortController | null>(null);
  const bottomRef = useRef<HTMLDivElement | null>(null);

  const opplan = useMemo(() => deriveOpplan(events), [events]);
  const currentAssistant = assistants.find((a) => a.assistantId === assistantId);

  const selectThread = async (th: ThreadSummary) => {
    if (streaming) return;
    setActiveThreadId(th.threadId);
    setAssistantId(th.assistantId || "decepticon");
    setPaused(false);
    setStreamingText("");
    try {
      const hist = await api.getThreadHistory(th.threadId);
      setEvents(hist.events);
      setActiveQuestion(hist.activeQuestion);
      setMsgCount(hist.messageCount ?? 0);
    } catch (err) {
      setEvents([
        {
          id: `err-${Date.now()}`,
          type: "error",
          content: err instanceof Error ? err.message : "Failed to load thread",
          timestamp: Date.now(),
        },
      ]);
    }
  };

  const refreshThreads = async (autoSelectFirst = false) => {
    try {
      const res = await api.listThreads(engagement?.slug);
      setThreads(res.threads);
      if (initialThreadId) {
        const found = res.threads.find((t) => t.threadId === initialThreadId);
        if (found) {
          await selectThread(found);
          onClearInitial?.();
          return;
        }
      }
      if (autoSelectFirst && res.threads.length > 0 && !initialAssistantId) {
        await selectThread(res.threads[0]);
      }
    } catch {
      setThreads([]);
    }
  };

  useEffect(() => {
    if (initialAssistantId || initialPrompt) {
      if (initialAssistantId) setAssistantId(initialAssistantId);
      if (initialPrompt) setPrompt(initialPrompt);
      setActiveThreadId(null);
      setEvents([]);
      onClearInitial?.();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialAssistantId, initialPrompt]);

  useEffect(() => {
    setActiveThreadId(null);
    setEvents([]);
    setActiveQuestion(null);
    setPaused(false);
    setStreamingText("");
    void refreshThreads(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [engagement?.slug, demoMode, initialThreadId]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [events.length, activeQuestion, streamingText.length]);

  useEffect(() => {
    onStreamStatusChange?.({ streaming, hasQuestion: Boolean(activeQuestion) });
  }, [streaming, activeQuestion, onStreamStatusChange]);

  // Auto-dispatch next queued prompt once the current turn finishes
  useEffect(() => {
    if (streaming || activeQuestion || paused || queuedMessages.length === 0) return;
    const [next, ...rest] = queuedMessages;
    setQueuedMessages(rest);
    void runStream({ message: next });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [streaming, activeQuestion, paused, queuedMessages.length]);

  const handleNewThread = () => {
    if (streaming) return;
    setActiveThreadId(null);
    setEvents([]);
    setActiveQuestion(null);
    setPaused(false);
    setStreamingText("");
    setMsgCount(0);
    onBudgetUpdate(null);
  };

  const runStream = async (opts: { message?: string; resumeValue?: unknown }) => {
    let tid = activeThreadId;
    if (!tid) {
      const created = await api.createThread({
        assistantId,
        engagement: engagement?.slug,
        workspacePath: engagement?.workspacePath,
        title: (opts.message || "New conversation").slice(0, 80),
      });
      tid = created.thread.threadId;
      setActiveThreadId(tid);
      setThreads((prev) => [created.thread, ...prev]);
    }

    if (opts.message) {
      setEvents((prev) => [
        ...prev,
        {
          id: `u-${Date.now()}`,
          type: "user",
          content: opts.message!,
          timestamp: Date.now(),
        },
      ]);
    }

    const controller = new AbortController();
    abortRef.current = controller;
    setStreaming(true);
    setPaused(false);
    setStreamingText("");
    setRunId(null);

    try {
      await streamThreadRun({
        threadId: tid,
        signal: controller.signal,
        body: {
          assistantId,
          message: opts.message,
          resumeValue: opts.resumeValue,
          engagement: engagement?.slug,
          workspacePath: engagement?.workspacePath,
          workflowId,
          modelOverride: modelOverride || null,
          initialMessageCount: msgCount,
        },
        onRunId: (rid) => setRunId(rid),
        onDelta: (delta) => setStreamingText((prev) => prev + delta),
        onEvent: (ev) => {
          if (ev.type === "ai_message") setStreamingText("");
          if (ev.type === "budget" && ev.budget) onBudgetUpdate(ev.budget);
          if (ev.type === "ask_user_question" && ev.question) {
            setActiveQuestion(ev.question);
            setSelectedOptions([]);
            setCustomAnswer("");
          }
          setEvents((prev) => [...prev, ev]);
        },
      });
    } catch (err) {
      if (!controller.signal.aborted) {
        setEvents((prev) => [
          ...prev,
          {
            id: `err-${Date.now()}`,
            type: "error",
            content: err instanceof Error ? err.message : "Run failed",
            timestamp: Date.now(),
          },
        ]);
      }
    } finally {
      setStreaming(false);
      setStreamingText("");
      abortRef.current = null;
    }
  };

  const handleSend = async (e?: React.FormEvent) => {
    e?.preventDefault();
    const text = prompt.trim();
    if (!text) return;
    setPrompt("");
    if (streaming) {
      setQueuedMessages((prev) => [...prev, text]);
      return;
    }
    setActiveQuestion(null);
    await runStream({ message: text });
  };

  const handleAnswerQuestion = async (answer: string | string[]) => {
    if (!activeThreadId || streaming) return;
    setActiveQuestion(null);
    await runStream({ resumeValue: answer });
  };

  const handleStop = async (action: "interrupt" | "rollback") => {
    if (!activeThreadId) return;
    abortRef.current?.abort();
    try {
      await api.cancelRun(activeThreadId, runId, action);
      if (action === "interrupt") setPaused(true);
      setEvents((prev) => [
        ...prev,
        {
          id: `sys-${Date.now()}`,
          type: "system",
          content:
            action === "interrupt"
              ? "Run paused at checkpoint. Click Resume or send a follow-up."
              : "Run aborted.",
          timestamp: Date.now(),
        },
      ]);
    } catch {
      // Aborted
    } finally {
      setStreaming(false);
      setStreamingText("");
    }
  };

  const visibleThreads = threads.filter((th) =>
    agentFilter === "all" ? true : th.assistantId === agentFilter,
  );

  return (
    <div className="chat-layout">
      {/* ARTEX-style Left Conversations Column */}
      <aside className="chat-sessions-pane">
        <button
          className="btn btn-primary"
          style={{ width: "100%" }}
          disabled={streaming}
          onClick={handleNewThread}
        >
          <Plus size={15} /> {lang === "ru" ? "Новый диалог" : "New conversation"}
        </button>

        <select
          className="select"
          value={agentFilter}
          onChange={(e) => setAgentFilter(e.target.value)}
        >
          <option value="all">{lang === "ru" ? "Все агенты" : "All agents"}</option>
          {assistants.map((a) => (
            <option key={a.assistantId} value={a.assistantId}>
              {a.name}
            </option>
          ))}
        </select>

        <div style={{ fontSize: 11.5, color: "var(--text-muted)", padding: "0 4px" }}>
          {visibleThreads.length} {lang === "ru" ? "всего" : "total"}
        </div>

        <div style={{ flex: 1, overflowY: "auto", display: "flex", flexDirection: "column", gap: 4 }}>
          {visibleThreads.map((th) => (
            <button
              key={th.threadId}
              className={`thread-item ${th.threadId === activeThreadId ? "active" : ""}`}
              onClick={() => void selectThread(th)}
            >
              <div
                style={{
                  fontWeight: 600,
                  fontSize: 12.5,
                  overflow: "hidden",
                  textOverflow: "ellipsis",
                  whiteSpace: "nowrap",
                  marginBottom: 3,
                }}
              >
                {th.title}
              </div>
              <div style={{ fontSize: 11, color: "var(--text-muted)", fontFamily: "var(--mono)" }}>
                {th.assistantId} · {new Date(th.updatedAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
              </div>
            </button>
          ))}
        </div>
      </aside>

      {/* Main Transcript Column */}
      <section className="chat-main-pane">
        <div className="chat-header-bar">
          <Bot size={16} />
          <select
            className="select"
            style={{ fontWeight: 600 }}
            value={assistantId}
            disabled={streaming}
            onChange={(e) => setAssistantId(e.target.value)}
          >
            {assistants.map((a) => (
              <option key={a.assistantId} value={a.assistantId}>
                {a.name}
              </option>
            ))}
          </select>

          <span
            style={{
              fontSize: 12,
              color: "var(--text-muted)",
              overflow: "hidden",
              textOverflow: "ellipsis",
              whiteSpace: "nowrap",
              flex: 1,
            }}
          >
            {currentAssistant?.description}
          </span>

          <select
            className="select"
            value={workflowId}
            disabled={streaming}
            onChange={(e) => setWorkflowId(e.target.value)}
          >
            <option value="red-team">red-team</option>
            <option value="pentest">pentest</option>
            <option value="bug-bounty">bug-bounty</option>
            <option value="vulnerability-research">vulnerability-research</option>
          </select>

          <button className="btn btn-sm" onClick={() => setShowOpplan((v) => !v)}>
            <ListTodo size={13} /> OPPLAN {opplan ? `(${opplan.objectives.length})` : ""}
          </button>
        </div>

        <div className="chat-stream">
          {events.length === 0 && !streamingText && (
            <div style={{ margin: "auto", textAlign: "center", maxWidth: 460 }}>
              <div
                className="brand-logo"
                style={{ width: 42, height: 42, margin: "0 auto 12px", fontSize: 18 }}
              >
                D
              </div>
              <h3 style={{ margin: "0 0 6px" }}>
                {lang === "ru" ? "Оперативный чат Decepticon" : "Decepticon Operator Chat"}
              </h3>
              <p style={{ margin: 0, color: "var(--text-muted)", fontSize: 13, lineHeight: 1.55 }}>
                {lang === "ru"
                  ? "Поставьте задачу оркестратору. Все шаги субагентов, команды в Kali и цели OPPLAN отображаются в реальном времени."
                  : "Task the orchestrator. Sub-agent delegations, Kali tool calls, and OPPLAN objectives stream inline."}
              </p>
            </div>
          )}

          {events.map((ev) => {
            if (ev.type === "user") {
              return (
                <div key={ev.id} className="chat-user-row">
                  <div className="chat-user-bubble">{ev.content}</div>
                  <div className="avatar-circle">
                    <User size={13} />
                  </div>
                </div>
              );
            }

            if (ev.type === "ai_message") {
              return (
                <div key={ev.id} style={{ display: "flex", flexDirection: "column", gap: 4 }}>
                  <div className="chat-assistant-card">
                    <MarkdownView content={ev.content} />
                  </div>
                  <span style={{ fontSize: 11, color: "var(--text-muted)", paddingLeft: 4 }}>
                    {ev.subagent ? `${ev.subagent} · ` : ""}
                    {new Date(ev.timestamp).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
                  </span>
                </div>
              );
            }

            if (
              ev.type === "bash_result" ||
              ev.type === "tool_result" ||
              ev.type === "tool_call" ||
              ev.type === "subagent_start" ||
              ev.type === "subagent_end" ||
              ev.type === "delegate" ||
              ev.type === "background_complete"
            ) {
              return <InlineToolRow key={ev.id} ev={ev} />;
            }

            if (ev.type === "error") {
              return (
                <div key={ev.id} className="status-pill critical" style={{ alignSelf: "flex-start", borderRadius: 8, padding: "8px 12px" }}>
                  {ev.content}
                </div>
              );
            }

            return (
              <div
                key={ev.id}
                style={{
                  fontSize: 12,
                  color: "var(--text-muted)",
                  padding: "4px 8px",
                  borderLeft: "2px solid var(--border-strong)",
                }}
              >
                {ev.content}
              </div>
            );
          })}

          {streamingText && (
            <div className="chat-assistant-card" style={{ opacity: 0.9 }}>
              <MarkdownView content={streamingText} />
            </div>
          )}

          {/* Interactive Interrupt Decision Card */}
          {activeQuestion && (
            <div
              className="panel"
              style={{ borderColor: "var(--med-bd)", background: "var(--med-bg)" }}
            >
              <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 8 }}>
                <span className="status-pill pending">● {activeQuestion.header}</span>
                <span style={{ fontSize: 11.5, color: "var(--text-dim)" }}>
                  {lang === "ru" ? "Ожидается решение оператора" : "Awaiting operator decision"}
                </span>
              </div>
              <div style={{ fontWeight: 600, marginBottom: 10 }}>{activeQuestion.question}</div>
              <div style={{ display: "flex", flexDirection: "column", gap: 6, marginBottom: 10 }}>
                {activeQuestion.options.map((opt) => {
                  const checked = selectedOptions.includes(opt.label);
                  return (
                    <button
                      key={opt.label}
                      type="button"
                      className="btn"
                      style={{
                        justifyContent: "flex-start",
                        textAlign: "left",
                        flexDirection: "column",
                        alignItems: "flex-start",
                        padding: "8px 12px",
                        borderColor: checked ? "var(--primary)" : undefined,
                      }}
                      onClick={() => {
                        if (activeQuestion.multiSelect) {
                          setSelectedOptions((prev) =>
                            checked ? prev.filter((x) => x !== opt.label) : [...prev, opt.label],
                          );
                        } else {
                          void handleAnswerQuestion(opt.label);
                        }
                      }}
                    >
                      <span style={{ fontWeight: 600 }}>{opt.label}</span>
                      {opt.description && (
                        <span style={{ fontSize: 12, color: "var(--text-muted)", fontWeight: 400 }}>
                          {opt.description}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
              {activeQuestion.allowOther && (
                <div style={{ display: "flex", gap: 6 }}>
                  <input
                    className="input"
                    style={{ flex: 1 }}
                    placeholder={lang === "ru" ? "Свой ответ…" : "Custom answer…"}
                    value={customAnswer}
                    onChange={(e) => setCustomAnswer(e.target.value)}
                  />
                  <button
                    className="btn btn-primary btn-sm"
                    disabled={!customAnswer.trim()}
                    onClick={() => void handleAnswerQuestion(customAnswer.trim())}
                  >
                    Send
                  </button>
                </div>
              )}
            </div>
          )}

          <div ref={bottomRef} />
        </div>

        {/* ARTEX-style Rounded Composer */}
        <div className="composer-wrap">
          {queuedMessages.length > 0 && (
            <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginBottom: 8 }}>
              {queuedMessages.map((q, idx) => (
                <span
                  key={`${idx}-${q.slice(0, 12)}`}
                  className="status-pill pending"
                  style={{ gap: 6, maxWidth: 320 }}
                >
                  <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                    #{idx + 1}: {q}
                  </span>
                  <button
                    type="button"
                    style={{ border: "none", background: "transparent", cursor: "pointer", padding: 0, display: "inline-flex" }}
                    onClick={() => setQueuedMessages((prev) => prev.filter((_, i) => i !== idx))}
                  >
                    <X size={11} />
                  </button>
                </span>
              ))}
            </div>
          )}
          <form className="composer-box" onSubmit={(e) => void handleSend(e)}>
            <textarea
              placeholder={
                streaming
                  ? lang === "ru"
                    ? "Агент работает — введите следующее сообщение, чтобы поставить в очередь…"
                    : "Agent running — type a follow-up to queue it…"
                  : lang === "ru"
                    ? "Напишите задачу оркестратору, Enter для отправки…"
                    : "Type a message, Enter to send…"
              }
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  void handleSend();
                }
              }}
            />
            {streaming ? (
              <div style={{ display: "flex", gap: 6, alignItems: "center" }}>
                {prompt.trim() && (
                  <button type="submit" className="btn btn-sm" title="Queue next message">
                    + Queue
                  </button>
                )}
                <button
                  type="button"
                  className="btn btn-amber btn-sm"
                  onClick={() => void handleStop("interrupt")}
                >
                  <Pause size={13} /> {lang === "ru" ? "Пауза" : "Pause"}
                </button>
                <button
                  type="button"
                  className="btn btn-danger btn-sm"
                  onClick={() => void handleStop("rollback")}
                >
                  <Square size={12} /> {lang === "ru" ? "Стоп" : "Stop"}
                </button>
              </div>
            ) : (
              <div style={{ display: "flex", gap: 6, alignItems: "center" }}>
                {paused && activeThreadId && (
                  <button
                    type="button"
                    className="btn btn-amber btn-sm"
                    onClick={() => void runStream({ resumeValue: true })}
                  >
                    <Play size={12} /> {lang === "ru" ? "Продолжить" : "Resume"}
                  </button>
                )}
                <button
                  type="submit"
                  className="icon-btn solid"
                  disabled={!prompt.trim()}
                  title="Send"
                >
                  <ArrowUp size={16} />
                </button>
              </div>
            )}
          </form>
          <div style={{ marginTop: 7, fontSize: 11.5, color: "var(--text-muted)", display: "flex", gap: 12, alignItems: "center", flexWrap: "wrap" }}>
            <label style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
              <span>★</span>
              <select
                className="select"
                style={{ padding: "2px 8px", fontSize: 11.5, height: 26 }}
                value={modelOverride}
                disabled={streaming}
                onChange={(e) => onModelOverride(e.target.value)}
              >
                <option value="">
                  {llmProfiles.find((p) => p.active)
                    ? `${llmProfiles.find((p) => p.active)!.name} (Active)`
                    : "Auto (Decepticon tier)"}
                </option>
                {llmProfiles.map((p) => (
                  <option key={p.id} value={p.model}>
                    {p.name} — {p.model}
                  </option>
                ))}
              </select>
            </label>
            <span>Scope: {engagement?.slug || "unscoped"}</span>
          </div>
        </div>
      </section>

      {/* Optional Right OPPLAN Drawer */}
      {showOpplan && (
        <aside className="opplan-drawer">
          <div
            style={{
              padding: "12px 14px",
              borderBottom: "1px solid var(--border)",
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              fontWeight: 600,
              fontSize: 12.5,
            }}
          >
            <span>OPPLAN Objectives</span>
            <span className="status-pill">{opplan?.objectives.length ?? 0}</span>
          </div>
          <div style={{ flex: 1, overflowY: "auto", padding: 12, display: "flex", flexDirection: "column", gap: 8 }}>
            {!opplan || opplan.objectives.length === 0 ? (
              <div style={{ fontSize: 12, color: "var(--text-muted)", lineHeight: 1.5 }}>
                {lang === "ru"
                  ? "Цели OPPLAN появятся здесь автоматически, как только оркестратор спланирует шаги."
                  : "OPPLAN objectives appear here automatically once the orchestrator plans steps."}
              </div>
            ) : (
              opplan.objectives.map((obj) => (
                <div key={obj.id} className="panel" style={{ padding: "10px 12px" }}>
                  <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 5 }}>
                    <span style={{ fontFamily: "var(--mono)", fontSize: 11, fontWeight: 600 }}>
                      {obj.id}
                    </span>
                    <span className={`status-pill ${obj.status}`}>● {obj.status}</span>
                  </div>
                  <div style={{ fontWeight: 600, fontSize: 12.5, marginBottom: 4 }}>{obj.title}</div>
                  <div style={{ fontSize: 11, color: "var(--text-muted)", fontFamily: "var(--mono)" }}>
                    {obj.phase || "general"}
                    {obj.owner ? ` · ${obj.owner}` : ""}
                  </div>
                </div>
              ))
            )}
          </div>
        </aside>
      )}
    </div>
  );
}
