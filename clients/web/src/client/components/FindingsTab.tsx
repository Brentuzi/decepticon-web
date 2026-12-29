import { useEffect, useState } from "react";
import {
  AlertTriangle,
  Bug,
  Clock,
  Download,
  FileText,
  Flame,
  Info,
  RotateCw,
  Search,
  ShieldAlert,
  X,
} from "lucide-react";
import type { EngagementSummary, FindingItem } from "../../shared/types.js";
import { api } from "../api.js";
import type { Lang } from "../i18n.js";
import { MarkdownView } from "./MarkdownView.js";

interface Props {
  lang: Lang;
  engagement: EngagementSummary | null;
  demoMode: boolean;
  onTriggerAction: (assistantId: string, prompt: string) => void;
}

export function FindingsTab({ lang, engagement, demoMode, onTriggerAction }: Props) {
  const [findings, setFindings] = useState<FindingItem[]>([]);
  const [query, setQuery] = useState("");
  const [sevFilter, setSevFilter] = useState<string>("all");
  const [selected, setSelected] = useState<FindingItem | null>(null);
  const [rawMode, setRawMode] = useState(false);

  useEffect(() => {
    void api
      .getFindings(engagement?.slug)
      .then((r) => setFindings(r.findings))
      .catch(() => setFindings([]));
  }, [engagement?.slug, demoMode]);

  const counts = {
    total: findings.length,
    pending: findings.filter((f) => f.status === "pending").length,
    critical: findings.filter((f) => f.severity === "critical").length,
    high: findings.filter((f) => f.severity === "high").length,
    medium: findings.filter((f) => f.severity === "medium").length,
    low: findings.filter((f) => f.severity === "low" || f.severity === "info").length,
  };

  const filtered = findings.filter((f) => {
    if (sevFilter !== "all" && f.severity !== sevFilter) return false;
    const q = query.trim().toLowerCase();
    if (
      q &&
      !f.title.toLowerCase().includes(q) &&
      !f.asset.toLowerCase().includes(q) &&
      !f.summary.toLowerCase().includes(q)
    ) {
      return false;
    }
    return true;
  });

  const exportMarkdown = (items: FindingItem[], filename: string) => {
    const body = items.map((i) => i.content).join("\n\n---\n\n");
    const blob = new Blob([body], { type: "text/markdown;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  };

  const triggerRetest = (f: FindingItem) => {
    const prompt =
      lang === "ru"
        ? `Перепроверь находку ${f.id} («${f.title}») на активе ${f.asset} из файла ${f.filePath}. Выполни независимое воспроизведение с позитивным и негативным контролем и обнови статус верификации.`
        : `Independently retest finding ${f.id} ("${f.title}") on asset ${f.asset} documented in ${f.filePath}. Reproduce with positive and negative controls and confirm verification status.`;
    onTriggerAction("finding_verifier", prompt);
  };

  const triggerDeepen = (f: FindingItem) => {
    const prompt =
      lang === "ru"
        ? `Углуби эксплуатацию находки ${f.id} («${f.title}») на активе ${f.asset} (${f.filePath}). Проверь возможности повышения привилегий, сбора кредов и горизонтального перемещения строго в рамках разрешённого скоупа RoE.`
        : `Deepen exploitation of finding ${f.id} ("${f.title}") on asset ${f.asset} (${f.filePath}). Evaluate post-exploitation impact, credential harvesting, and lateral movement strictly within authorized RoE scope.`;
    onTriggerAction("exploit", prompt);
  };

  const openHtmlReport = (download = false) => {
    const q = new URLSearchParams();
    if (engagement?.slug) q.set("engagement", engagement.slug);
    if (download) q.set("download", "1");
    window.open(`/api/reports/export?${q.toString()}`, "_blank", "noopener,noreferrer");
  };

  return (
    <div className="page-scroll">
      <div className="page-header">
        <div>
          <h1 className="page-title">{lang === "ru" ? "Найденные уязвимости" : "Findings"}</h1>
          <p className="page-sub">
            {lang === "ru"
              ? "Сводный реестр подтверждённых уязвимостей и отчётов FIND-*.md"
              : "Cross-engagement vulnerability overview backed by workspace FIND-*.md evidence"}
          </p>
        </div>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          <button className="btn btn-primary" onClick={() => openHtmlReport(false)}>
            <FileText size={14} /> {lang === "ru" ? "Отчёт HTML / PDF" : "HTML / PDF Report"}
          </button>
          <button
            className="btn"
            disabled={filtered.length === 0}
            onClick={() => exportMarkdown(filtered, `decepticon-findings-${engagement?.slug || "all"}.md`)}
          >
            <Download size={14} /> {lang === "ru" ? "Экспорт .md" : "Export .md"}
          </button>
        </div>
      </div>

      {/* Exact ARTEX 6-KPI Findings Strip */}
      <div className="kpi-grid">
        <div className="kpi-card">
          <div className="kpi-label">{lang === "ru" ? "Всего находок" : "Total findings"}</div>
          <div className="kpi-value">
            <Bug size={19} /> {counts.total}
          </div>
        </div>
        <div className="kpi-card">
          <div className="kpi-label">{lang === "ru" ? "На проверке" : "Pending"}</div>
          <div className="kpi-value" style={{ color: "var(--med-fg)" }}>
            <Clock size={19} /> {counts.pending}
          </div>
        </div>
        <div className="kpi-card">
          <div className="kpi-label">Critical</div>
          <div className="kpi-value" style={{ color: "var(--crit-fg)" }}>
            <ShieldAlert size={19} /> {counts.critical}
          </div>
        </div>
        <div className="kpi-card">
          <div className="kpi-label">High</div>
          <div className="kpi-value" style={{ color: "var(--high-fg)" }}>
            <AlertTriangle size={19} /> {counts.high}
          </div>
        </div>
        <div className="kpi-card">
          <div className="kpi-label">Medium</div>
          <div className="kpi-value" style={{ color: "var(--med-fg)" }}>
            <AlertTriangle size={19} /> {counts.medium}
          </div>
        </div>
        <div className="kpi-card">
          <div className="kpi-label">Low / Info</div>
          <div className="kpi-value" style={{ color: "var(--low-fg)" }}>
            <Info size={19} /> {counts.low}
          </div>
        </div>
      </div>

      {/* Filter Bar */}
      <div
        style={{
          display: "flex",
          alignItems: "center",
          gap: 10,
          marginBottom: 14,
          flexWrap: "wrap",
        }}
      >
        <div style={{ position: "relative", minWidth: 240, flex: 1 }}>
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
            placeholder={lang === "ru" ? "Поиск по названию, активу…" : "Search findings…"}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </div>

        <div
          style={{
            display: "inline-flex",
            padding: 3,
            borderRadius: 8,
            border: "1px solid var(--border)",
            background: "var(--bg-subtle)",
            gap: 2,
          }}
        >
          {["all", "critical", "high", "medium", "low"].map((sev) => (
            <button
              key={sev}
              className="btn btn-sm"
              style={{
                border: "none",
                background: sevFilter === sev ? "var(--card)" : "transparent",
                fontWeight: sevFilter === sev ? 600 : 500,
              }}
              onClick={() => setSevFilter(sev)}
            >
              {sev === "all" ? (lang === "ru" ? "Все" : "All") : sev[0].toUpperCase() + sev.slice(1)}
            </button>
          ))}
        </div>
      </div>

      {/* Findings Table */}
      <div className="table-card">
        <table className="data-table">
          <thead>
            <tr>
              <th>Severity</th>
              <th>{lang === "ru" ? "Уязвимость" : "Vulnerability"}</th>
              <th>{lang === "ru" ? "Актив" : "Asset"}</th>
              <th>{lang === "ru" ? "Статус" : "Status"}</th>
              <th>{lang === "ru" ? "Операция" : "Engagement"}</th>
              <th style={{ textAlign: "right" }}>{lang === "ru" ? "Действия" : "Actions"}</th>
            </tr>
          </thead>
          <tbody>
            {filtered.length === 0 ? (
              <tr>
                <td colSpan={6} style={{ textAlign: "center", padding: 28, color: "var(--text-muted)" }}>
                  {lang === "ru"
                    ? "Уязвимости по выбранному фильтру не найдены."
                    : "No findings match the current filter."}
                </td>
              </tr>
            ) : (
              filtered.map((f) => (
                <tr key={f.id} style={{ cursor: "pointer" }} onClick={() => { setSelected(f); setRawMode(false); }}>
                  <td>
                    <span className={`status-pill ${f.severity}`}>
                      ● {f.severity[0].toUpperCase() + f.severity.slice(1)}
                    </span>
                  </td>
                  <td>
                    <div style={{ fontWeight: 600 }}>{f.title}</div>
                    <div style={{ fontSize: 12, color: "var(--text-muted)", marginTop: 2 }}>
                      {f.summary}
                    </div>
                  </td>
                  <td style={{ fontFamily: "var(--mono)", fontSize: 12, color: "var(--text-dim)" }}>
                    {f.asset}
                  </td>
                  <td>
                    <span className={`status-pill ${f.status}`}>
                      ● {f.status === "confirmed" ? (lang === "ru" ? "Подтверждено" : "Confirmed") : (lang === "ru" ? "На проверке" : "Pending")}
                    </span>
                  </td>
                  <td style={{ color: "var(--text-dim)" }}>{f.engagement}</td>
                  <td style={{ textAlign: "right" }} onClick={(e) => e.stopPropagation()}>
                    <div style={{ display: "inline-flex", gap: 5 }}>
                      <button
                        className="btn btn-sm"
                        title={lang === "ru" ? "Перепроверить (finding_verifier)" : "Retest with finding_verifier"}
                        onClick={() => triggerRetest(f)}
                      >
                        <RotateCw size={12} /> Retest
                      </button>
                      <button
                        className="btn btn-sm"
                        title={lang === "ru" ? "Углубить атаку (exploit)" : "Deepen with exploit agent"}
                        onClick={() => triggerDeepen(f)}
                      >
                        <Flame size={12} /> Deepen
                      </button>
                      <button
                        className="btn btn-sm"
                        onClick={() => exportMarkdown([f], `${f.id}.md`)}
                      >
                        <Download size={12} />
                      </button>
                    </div>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {/* Slide-over Finding Report Drawer */}
      {selected && (
        <div className="drawer-backdrop" onClick={() => setSelected(null)}>
          <div className="drawer-panel" onClick={(e) => e.stopPropagation()}>
            <div
              style={{
                padding: "14px 18px",
                borderBottom: "1px solid var(--border)",
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                gap: 10,
              }}
            >
              <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                <span className={`status-pill ${selected.severity}`}>● {selected.severity}</span>
                <strong>{selected.id}</strong>
              </div>
              <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                <button className="btn btn-sm" onClick={() => triggerRetest(selected)}>
                  <RotateCw size={12} /> Retest
                </button>
                <button className="btn btn-sm" onClick={() => triggerDeepen(selected)}>
                  <Flame size={12} /> Deepen
                </button>
                <button className="btn btn-sm" onClick={() => setRawMode((v) => !v)}>
                  {rawMode ? "Rendered" : "Raw"}
                </button>
                <button
                  className="btn btn-sm"
                  onClick={() => exportMarkdown([selected], `${selected.id}.md`)}
                >
                  <Download size={12} /> .md
                </button>
                <button className="icon-btn" onClick={() => setSelected(null)}>
                  <X size={16} />
                </button>
              </div>
            </div>

            <div style={{ flex: 1, overflowY: "auto", padding: 20 }}>
              {rawMode ? (
                <pre className="pre-code" style={{ maxHeight: "none" }}>
                  {selected.content}
                </pre>
              ) : (
                <MarkdownView content={selected.content} />
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
