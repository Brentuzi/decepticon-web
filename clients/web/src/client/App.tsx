import React, { Suspense, lazy, useEffect, useState } from "react";
import {
  Bot,
  Bug,
  FolderOpen,
  KeyRound,
  LayoutDashboard,
  ListChecks,
  LogOut,
  MessageSquare,
  Moon,
  Network,
  PanelLeft,
  ScrollText,
  Search,
  Settings,
  ShieldCheck,
  Sun,
  Terminal,
} from "lucide-react";
import type {
  AssistantInfo,
  BundleInfo,
  EngagementSummary,
  LLMProfileItem,
  SystemHealth,
} from "../shared/types.js";
import { api } from "./api.js";
import { AgentsTab } from "./components/AgentsTab.js";
import { DashboardTab } from "./components/DashboardTab.js";
import { FilesTab } from "./components/FilesTab.js";
import { FindingsTab } from "./components/FindingsTab.js";
import { OperationsTab } from "./components/OperationsTab.js";
import { ScopeTab } from "./components/ScopeTab.js";
import { SystemTab } from "./components/SystemTab.js";
import { TasksTab } from "./components/TasksTab.js";
import { TEXT, type Lang } from "./i18n.js";

const GraphTab = lazy(() =>
  import("./components/GraphTab.js").then((m) => ({ default: m.GraphTab })),
);
const SandboxTab = lazy(() =>
  import("./components/SandboxTab.js").then((m) => ({ default: m.SandboxTab })),
);
const CredentialsTab = lazy(() =>
  import("./components/CredentialsTab.js").then((m) => ({ default: m.CredentialsTab })),
);
const LogsTab = lazy(() =>
  import("./components/LogsTab.js").then((m) => ({ default: m.LogsTab })),
);

const VALID_TABS = new Set([
  "dashboard",
  "chat",
  "tasks",
  "findings",
  "graph",
  "sandbox",
  "scope",
  "files",
  "agents",
  "credentials",
  "logs",
  "system",
] as const);

type ActiveTab =
  | "dashboard"
  | "chat"
  | "tasks"
  | "findings"
  | "graph"
  | "sandbox"
  | "scope"
  | "files"
  | "agents"
  | "credentials"
  | "logs"
  | "system";

function readTabFromHash(): ActiveTab {
  const raw = window.location.hash.replace(/^#\/?/, "").split("?")[0].trim().toLowerCase();
  if (raw === "llm") return "credentials";
  return VALID_TABS.has(raw as ActiveTab) ? (raw as ActiveTab) : "dashboard";
}

function LazyFallback() {
  return (
    <div style={{ padding: 32, color: "var(--text-muted)", fontSize: 13 }}>
      Loading module…
    </div>
  );
}

export function App() {
  const [lang, setLang] = useState<Lang>("en");
  const [theme, setTheme] = useState<"light" | "dark">(() => {
    const saved = localStorage.getItem("decepticon-theme");
    return saved === "dark" ? "dark" : "light";
  });
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [cmdOpen, setCmdOpen] = useState(false);
  const [cmdQuery, setCmdQuery] = useState("");
  const t = TEXT[lang];

  const [authChecked, setAuthChecked] = useState(false);
  const [authRequired, setAuthRequired] = useState(false);
  const [authenticated, setAuthenticated] = useState(false);
  const [currentUser, setCurrentUser] = useState<string>("operator");
  const [loginUser, setLoginUser] = useState("operator");
  const [loginPass, setLoginPass] = useState("");
  const [loginErr, setLoginErr] = useState<string | null>(null);

  const [activeTab, setActiveTab] = useState<ActiveTab>(() => readTabFromHash());
  const [chatThreadId, setChatThreadId] = useState<string | null>(null);
  const [chatAssistantId, setChatAssistantId] = useState<string | null>(null);
  const [chatPrompt, setChatPrompt] = useState<string | null>(null);
  const [chatStatus, setChatStatus] = useState<{ streaming: boolean; hasQuestion: boolean }>({
    streaming: false,
    hasQuestion: false,
  });

  const [health, setHealth] = useState<SystemHealth | null>(null);
  const [assistants, setAssistants] = useState<AssistantInfo[]>([]);
  const [bundles, setBundles] = useState<BundleInfo[]>([]);
  const [models, setModels] = useState<Array<{ id: string; provider?: string }>>([]);
  const [llmProfiles, setLlmProfiles] = useState<LLMProfileItem[]>([]);
  const [modelOverride, setModelOverride] = useState<string>("");
  const [engagements, setEngagements] = useState<EngagementSummary[]>([]);
  const [selectedEngagement, setSelectedEngagement] = useState<EngagementSummary | null>(null);
  const [findingsCount, setFindingsCount] = useState<number>(0);
  const [budget, setBudget] = useState<{ spent: number; cap: number; pct: number } | null>(null);

  const navigateTab = (tab: ActiveTab) => {
    setActiveTab(tab);
    const nextHash = `#/${tab}`;
    if (window.location.hash !== nextHash) {
      window.location.hash = nextHash;
    }
  };

  useEffect(() => {
    const onHash = () => setActiveTab(readTabFromHash());
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);

  useEffect(() => {
    document.documentElement.setAttribute("data-theme", theme);
    localStorage.setItem("decepticon-theme", theme);
  }, [theme]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setCmdOpen((v) => !v);
        setCmdQuery("");
      } else if (e.key === "Escape") {
        setCmdOpen(false);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  useEffect(() => {
    void api
      .getMe()
      .then((me) => {
        setAuthRequired(me.authRequired);
        setAuthenticated(me.authenticated);
        if (me.user) setCurrentUser(me.user);
      })
      .finally(() => setAuthChecked(true));
  }, []);

  const loadWorkspaceContext = async () => {
    const [h, asst, mdl, eng, fnd, prof] = await Promise.all([
      api.getHealth(),
      api.getAssistants(),
      api.getModels(),
      api.getEngagements(),
      api.getFindings().catch(() => ({ findings: [] })),
      api.getLlmProfiles().catch(() => ({ profiles: [] as LLMProfileItem[] })),
    ]);
    setHealth(h);
    setAssistants(asst.assistants);
    setBundles(asst.bundles);
    setModels(mdl.models);
    setLlmProfiles(prof.profiles);
    setEngagements(eng.engagements);
    setFindingsCount(fnd.findings.length);
    setSelectedEngagement((prev) => {
      if (prev && eng.engagements.some((e) => e.slug === prev.slug)) {
        return eng.engagements.find((e) => e.slug === prev.slug) ?? null;
      }
      return eng.engagements[0] ?? null;
    });
  };

  useEffect(() => {
    if (!authenticated) return;
    void loadWorkspaceContext();
    const timer = setInterval(() => {
      void api.getHealth().then(setHealth).catch(() => {});
    }, 12000);
    return () => clearInterval(timer);
  }, [authenticated]);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoginErr(null);
    try {
      const r = await api.login(loginUser, loginPass);
      setCurrentUser(r.user);
      setAuthenticated(true);
      setLoginPass("");
    } catch (err) {
      setLoginErr(err instanceof Error ? err.message : "Sign-in failed");
    }
  };

  const handleToggleDemo = async () => {
    const next = !health?.demoMode;
    await api.setDemoMode(next);
    await loadWorkspaceContext();
  };

  if (!authChecked) return null;

  if (!authenticated) {
    return (
      <div className="login-wrap">
        <form className="login-box" onSubmit={(e) => void handleLogin(e)}>
          <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 14 }}>
            <div className="brand-logo">D</div>
            <strong style={{ fontSize: 16 }}>DECEPTICON</strong>
          </div>
          <h2 style={{ margin: "0 0 4px", fontSize: 18 }}>{t.loginTitle}</h2>
          <p style={{ margin: "0 0 18px", fontSize: 12.5, color: "var(--text-muted)" }}>
            {t.loginSub}
          </p>

          <div className="field">
            <label>{t.username}</label>
            <input
              className="input"
              value={loginUser}
              onChange={(e) => setLoginUser(e.target.value)}
              autoFocus
            />
          </div>
          <div className="field">
            <label>{t.password}</label>
            <input
              type="password"
              className="input"
              value={loginPass}
              onChange={(e) => setLoginPass(e.target.value)}
            />
          </div>
          {loginErr && (
            <div style={{ color: "var(--crit-fg)", fontSize: 12, marginBottom: 10 }}>
              {loginErr}
            </div>
          )}
          <button type="submit" className="btn btn-primary" style={{ width: "100%" }}>
            {t.signIn}
          </button>
        </form>
      </div>
    );
  }

  const isDemo = Boolean(health?.demoMode);

  const functionNav: Array<{
    id: ActiveTab;
    label: string;
    icon: React.ReactNode;
    badge?: string | number;
    badgeTone?: "running" | "warn";
  }> = [
    { id: "dashboard", label: lang === "ru" ? "Дашборд" : "Dashboard", icon: <LayoutDashboard size={16} /> },
    {
      id: "chat",
      label: lang === "ru" ? "Чат" : "Chat",
      icon: <MessageSquare size={16} />,
      badge: chatStatus.hasQuestion ? "!" : chatStatus.streaming ? "●" : undefined,
      badgeTone: chatStatus.hasQuestion ? "warn" : chatStatus.streaming ? "running" : undefined,
    },
    { id: "tasks", label: lang === "ru" ? "Задачи" : "Tasks", icon: <ListChecks size={16} /> },
    {
      id: "findings",
      label: lang === "ru" ? "Находки" : "Findings",
      icon: <Bug size={16} />,
      badge: findingsCount > 0 ? findingsCount : undefined,
    },
    { id: "graph", label: lang === "ru" ? "Граф атаки" : "Attack Graph", icon: <Network size={16} /> },
    { id: "sandbox", label: lang === "ru" ? "Терминал Kali" : "Tool Execution", icon: <Terminal size={16} /> },
    { id: "scope", label: lang === "ru" ? "Скоуп (RoE)" : "Scope & RoE", icon: <ShieldCheck size={16} /> },
    { id: "files", label: lang === "ru" ? "Файлы" : "Workspace", icon: <FolderOpen size={16} /> },
  ];

  const systemNav: Array<{ id: ActiveTab; label: string; icon: React.ReactNode }> = [
    { id: "credentials", label: lang === "ru" ? "LLM и Профили" : "LLM", icon: <KeyRound size={16} /> },
    { id: "agents", label: lang === "ru" ? "Агенты" : "Agents", icon: <Bot size={16} /> },
    { id: "logs", label: lang === "ru" ? "Контейнеры и Логи" : "Logs & Stack", icon: <ScrollText size={16} /> },
    { id: "system", label: lang === "ru" ? "Настройки" : "System Settings", icon: <Settings size={16} /> },
  ];

  const allNav = [...functionNav, ...systemNav];
  const filteredCmds = allNav.filter((item) =>
    item.label.toLowerCase().includes(cmdQuery.trim().toLowerCase()),
  );

  return (
    <div className="artex-shell">
      {/* ARTEX-style Left Collapsible Sidebar */}
      <aside className={`artex-sidebar ${sidebarCollapsed ? "collapsed" : ""}`}>
        <div className="sidebar-brand">
          <div className="brand-logo">D</div>
          {!sidebarCollapsed && <span>DECEPTICON</span>}
        </div>

        {!sidebarCollapsed && (
          <div className="sidebar-switcher">
            <select
              className="select"
              style={{ width: "100%", fontSize: 12 }}
              value={selectedEngagement?.slug ?? ""}
              onChange={(e) => {
                const found = engagements.find((x) => x.slug === e.target.value) ?? null;
                setSelectedEngagement(found);
              }}
            >
              <option value="">{t.noEngagement}</option>
              {engagements.map((eng) => (
                <option key={eng.slug} value={eng.slug}>
                  {eng.slug} {eng.hasRoe ? "✓" : "⚠"}
                </option>
              ))}
            </select>
          </div>
        )}

        <nav className="sidebar-nav">
          {!sidebarCollapsed && (
            <div className="nav-group-label">{lang === "ru" ? "Функции" : "Functions"}</div>
          )}
          {functionNav.map((item) => (
            <button
              key={item.id}
              className={`nav-item ${activeTab === item.id ? "active" : ""}`}
              title={item.label}
              onClick={() => navigateTab(item.id)}
            >
              {item.icon}
              {!sidebarCollapsed && <span>{item.label}</span>}
              {!sidebarCollapsed && item.badge !== undefined && (
                <span
                  className="nav-badge"
                  style={
                    item.badgeTone === "running"
                      ? { background: "#10b981", color: "#fff" }
                      : item.badgeTone === "warn"
                        ? { background: "#f59e0b", color: "#fff" }
                        : undefined
                  }
                >
                  {item.badge}
                </span>
              )}
            </button>
          ))}

          {!sidebarCollapsed && (
            <div className="nav-group-label">{lang === "ru" ? "Система" : "System"}</div>
          )}
          {systemNav.map((item) => (
            <button
              key={item.id}
              className={`nav-item ${activeTab === item.id ? "active" : ""}`}
              title={item.label}
              onClick={() => navigateTab(item.id)}
            >
              {item.icon}
              {!sidebarCollapsed && <span>{item.label}</span>}
            </button>
          ))}
        </nav>

        <div className="sidebar-footer">
          <div className="avatar-circle">{currentUser[0]?.toUpperCase() || "O"}</div>
          {!sidebarCollapsed && (
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ fontWeight: 600, fontSize: 12.5 }}>{currentUser}</div>
              <div style={{ fontSize: 11, color: "var(--text-muted)" }}>
                {isDemo ? "Demo Sandbox" : "Live Operator"}
              </div>
            </div>
          )}
          {!sidebarCollapsed && authRequired && (
            <button
              className="icon-btn"
              title={t.logout}
              onClick={() => void api.logout().then(() => setAuthenticated(false))}
            >
              <LogOut size={14} />
            </button>
          )}
        </div>
      </aside>

      {/* Main Inset Area */}
      <div className="artex-main">
        {/* ARTEX-style Minimal Top Header */}
        <header className="artex-topbar">
          <div className="topbar-left">
            <button
              className="icon-btn"
              title="Toggle Sidebar"
              onClick={() => setSidebarCollapsed((v) => !v)}
            >
              <PanelLeft size={16} />
            </button>

            <button
              className="search-trigger"
              onClick={() => {
                setCmdOpen(true);
                setCmdQuery("");
              }}
            >
              <Search size={14} />
              <span>{lang === "ru" ? "Поиск…" : "Search"}</span>
              <span className="kbd-hint">⌘K</span>
            </button>
          </div>

          <div className="topbar-right">
            {budget && (
              <span className="status-pill">
                ${budget.spent.toFixed(2)} / ${budget.cap.toFixed(2)}
              </span>
            )}

            <button
              className="status-pill"
              style={{ cursor: "pointer" }}
              title={lang === "ru" ? "Переключить Live / Demo" : "Toggle Live / Demo"}
              onClick={() => void handleToggleDemo()}
            >
              <span className={`dot ${isDemo ? "demo" : health?.runtime.ok ? "ok" : "err"}`} />
              {isDemo ? "DEMO" : "LIVE"}
            </button>

            <button
              className="btn btn-sm"
              onClick={() => setLang((l) => (l === "ru" ? "en" : "ru"))}
            >
              {lang.toUpperCase()}
            </button>

            <button
              className="icon-btn solid"
              title={theme === "dark" ? "Light Mode" : "Dark Mode"}
              onClick={() => setTheme((prev) => (prev === "dark" ? "light" : "dark"))}
            >
              {theme === "dark" ? <Sun size={15} /> : <Moon size={15} />}
            </button>

            <div className="avatar-circle">{currentUser[0]?.toUpperCase() || "O"}</div>
          </div>
        </header>

        {/* Active Page View */}
        <div style={{ flex: 1, minHeight: 0, display: "flex", overflow: "hidden" }}>
          {/* Keep OperationsTab permanently mounted so switching tabs never drops SSE runs */}
          <div
            style={{
              display: activeTab === "chat" ? "flex" : "none",
              width: "100%",
              height: "100%",
              minHeight: 0,
            }}
          >
            <OperationsTab
              lang={lang}
              engagement={selectedEngagement}
              assistants={assistants}
              bundles={bundles}
              modelOverride={modelOverride}
              llmProfiles={llmProfiles}
              onModelOverride={setModelOverride}
              demoMode={isDemo}
              initialThreadId={chatThreadId}
              initialAssistantId={chatAssistantId}
              initialPrompt={chatPrompt}
              onClearInitial={() => {
                setChatThreadId(null);
                setChatAssistantId(null);
                setChatPrompt(null);
              }}
              onBundlesChange={setBundles}
              onBudgetUpdate={setBudget}
              onStreamStatusChange={setChatStatus}
            />
          </div>

          {activeTab === "dashboard" && (
            <DashboardTab
              lang={lang}
              engagement={selectedEngagement}
              health={health}
              demoMode={isDemo}
              onNavigate={(tab) => navigateTab(tab as ActiveTab)}
              onOpenThread={(tid) => {
                setChatThreadId(tid);
                navigateTab("chat");
              }}
            />
          )}

          {activeTab === "tasks" && (
            <TasksTab
              lang={lang}
              engagement={selectedEngagement}
              demoMode={isDemo}
              onOpenThread={(tid) => {
                setChatThreadId(tid);
                navigateTab("chat");
              }}
              onNewTask={() => {
                setChatThreadId(null);
                navigateTab("chat");
              }}
            />
          )}

          {activeTab === "findings" && (
            <FindingsTab
              lang={lang}
              engagement={selectedEngagement}
              demoMode={isDemo}
              onTriggerAction={(aid, promptText) => {
                setChatThreadId(null);
                setChatAssistantId(aid);
                setChatPrompt(promptText);
                navigateTab("chat");
              }}
            />
          )}

          {activeTab === "graph" && (
            <Suspense fallback={<LazyFallback />}>
              <GraphTab
                lang={lang}
                engagementSlug={selectedEngagement?.slug}
                demoMode={isDemo}
              />
            </Suspense>
          )}

          {activeTab === "sandbox" && (
            <Suspense fallback={<LazyFallback />}>
              <SandboxTab
                lang={lang}
                engagementSlug={selectedEngagement?.slug}
                demoMode={isDemo}
              />
            </Suspense>
          )}

          {activeTab === "scope" && (
            <ScopeTab
              lang={lang}
              engagements={engagements}
              selected={selectedEngagement}
              onSelect={(eng) => {
                setSelectedEngagement(eng);
                navigateTab("chat");
              }}
              onCreated={(eng) => {
                setEngagements((prev) => [...prev.filter((x) => x.slug !== eng.slug), eng]);
                setSelectedEngagement(eng);
              }}
            />
          )}

          {activeTab === "files" && (
            <FilesTab
              lang={lang}
              engagementSlug={selectedEngagement?.slug}
              demoMode={isDemo}
            />
          )}

          {activeTab === "agents" && (
            <AgentsTab
              lang={lang}
              assistants={assistants}
              bundles={bundles}
              models={models}
              modelOverride={modelOverride}
              onModelOverride={setModelOverride}
              onBundlesChange={setBundles}
              onLaunchAgent={(aid) => {
                setChatAssistantId(aid);
                setChatThreadId(null);
                navigateTab("chat");
              }}
            />
          )}

          {activeTab === "credentials" && (
            <Suspense fallback={<LazyFallback />}>
              <CredentialsTab
                lang={lang}
                onUserUpdated={(user) => setCurrentUser(user)}
                onProfilesChanged={setLlmProfiles}
              />
            </Suspense>
          )}

          {activeTab === "logs" && (
            <Suspense fallback={<LazyFallback />}>
              <LogsTab lang={lang} />
            </Suspense>
          )}

          {activeTab === "system" && (
            <SystemTab
              lang={lang}
              bundles={bundles}
              models={models}
              onBundlesChange={setBundles}
            />
          )}
        </div>
      </div>

      {/* ⌘K Command Palette Modal (ARTEX style) */}
      {cmdOpen && (
        <div className="modal-backdrop" onClick={() => setCmdOpen(false)}>
          <div className="cmd-modal" onClick={(e) => e.stopPropagation()}>
            <div style={{ padding: 12, borderBottom: "1px solid var(--border)", display: "flex", gap: 8, alignItems: "center" }}>
              <Search size={15} style={{ color: "var(--text-muted)" }} />
              <input
                autoFocus
                style={{ border: "none", outline: "none", background: "transparent", flex: 1, fontSize: 14 }}
                placeholder={lang === "ru" ? "Перейти к разделу…" : "Jump to page…"}
                value={cmdQuery}
                onChange={(e) => setCmdQuery(e.target.value)}
              />
              <span className="kbd-hint">ESC</span>
            </div>
            <div style={{ padding: 8, maxHeight: 320, overflowY: "auto" }}>
              {filteredCmds.map((item) => (
                <button
                  key={item.id}
                  className="nav-item"
                  onClick={() => {
                    navigateTab(item.id);
                    setCmdOpen(false);
                  }}
                >
                  {item.icon}
                  <span>{item.label}</span>
                </button>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
