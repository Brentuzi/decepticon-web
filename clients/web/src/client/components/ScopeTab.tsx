import { useMemo, useState } from "react";
import type { EngagementSummary, EngagementType, ScopeEntry } from "../../shared/types.js";
import { buildCanonicalRoe } from "../../shared/roe.js";
import { api } from "../api.js";
import type { Lang } from "../i18n.js";

interface Props {
  lang: Lang;
  engagements: EngagementSummary[];
  selected: EngagementSummary | null;
  onSelect: (eng: EngagementSummary) => void;
  onCreated: (eng: EngagementSummary) => void;
}

export function ScopeTab({ lang, engagements, selected, onSelect, onCreated }: Props) {
  const today = new Date().toISOString().slice(0, 10);
  const nextWeek = new Date(Date.now() + 7 * 86400_000).toISOString().slice(0, 10);

  const [name, setName] = useState("corp-pentest-01");
  const [client, setClient] = useState("Internal Security Team");
  const [engType, setEngType] = useState<EngagementType>("external");
  const [startDate, setStartDate] = useState(today);
  const [endDate, setEndDate] = useState(nextWeek);
  const [testingWindow, setTestingWindow] = useState("00:00-23:59 UTC");
  const [authRef, setAuthRef] = useState("ROE-AUTH-2026-001");
  const [inScope, setInScope] = useState<ScopeEntry[]>([
    { target: "127.0.0.1", type: "ip-range", notes: "Local test target" },
  ]);
  const [outScope, setOutScope] = useState<ScopeEntry[]>([]);
  const [statusMsg, setStatusMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  const previewRoe = useMemo(
    () =>
      buildCanonicalRoe({
        engagementName: name,
        client,
        startDate,
        endDate,
        engagementType: engType,
        testingWindow,
        authorizationReference: authRef,
        inScope,
        outOfScope: outScope,
      }),
    [name, client, startDate, endDate, engType, testingWindow, authRef, inScope, outScope],
  );

  const handleValidate = async () => {
    setBusy(true);
    setStatusMsg(null);
    try {
      const res = await api.validateRoe(previewRoe);
      if (res.valid) {
        setStatusMsg({
          ok: true,
          text:
            lang === "ru"
              ? `Схема RoE валидна. Машинный скоуп: ${res.targets.join(", ")}`
              : `RoE schema valid. Enforced machine targets: ${res.targets.join(", ")}`,
        });
      } else {
        setStatusMsg({ ok: false, text: res.errors.join(" | ") });
      }
    } catch (err) {
      setStatusMsg({ ok: false, text: err instanceof Error ? err.message : "Validation error" });
    } finally {
      setBusy(false);
    }
  };

  const handleCreate = async () => {
    setBusy(true);
    setStatusMsg(null);
    try {
      const res = await api.createEngagement(previewRoe);
      onCreated(res.engagement);
      setStatusMsg({
        ok: true,
        text:
          lang === "ru"
            ? `Операция "${res.engagement.slug}" и файл plan/roe.json успешно созданы!`
            : `Engagement "${res.engagement.slug}" provisioned with plan/roe.json!`,
      });
    } catch (err) {
      setStatusMsg({ ok: false, text: err instanceof Error ? err.message : "Creation failed" });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="page-scroll">
      <div className="two-col">
        {/* Left: New Engagement & plan/roe.json Builder */}
        <div className="panel">
          <h3>
            {lang === "ru"
              ? "Создание операции и скоупа (plan/roe.json)"
              : "Provision New Engagement & Scope (plan/roe.json)"}
          </h3>
          <p style={{ fontSize: 12, color: "var(--text-dim)", marginTop: 0 }}>
            {lang === "ru"
              ? "Генерирует канонический документ RoE с блоком machine_enforcement, без которого режим Red в Decepticon блокирует запуск утилит."
              : "Generates Decepticon's canonical RoE with machine_enforcement required for Red mode execution."}
          </p>

          <div className="form-grid">
            <div className="field">
              <label>Engagement Slug</label>
              <input className="input" value={name} onChange={(e) => setName(e.target.value)} />
            </div>
            <div className="field">
              <label>Client / Owner</label>
              <input className="input" value={client} onChange={(e) => setClient(e.target.value)} />
            </div>
            <div className="field">
              <label>Engagement Type</label>
              <select
                className="select"
                value={engType}
                onChange={(e) => setEngType(e.target.value as EngagementType)}
              >
                <option value="external">external</option>
                <option value="internal">internal</option>
                <option value="hybrid">hybrid</option>
                <option value="assumed-breach">assumed-breach</option>
                <option value="physical">physical</option>
              </select>
            </div>
            <div className="field">
              <label>Testing Window</label>
              <input
                className="input"
                value={testingWindow}
                onChange={(e) => setTestingWindow(e.target.value)}
              />
            </div>
            <div className="field">
              <label>Start Date</label>
              <input
                type="date"
                className="input"
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
              />
            </div>
            <div className="field">
              <label>End Date</label>
              <input
                type="date"
                className="input"
                value={endDate}
                onChange={(e) => setEndDate(e.target.value)}
              />
            </div>
          </div>

          <div className="field">
            <label>Signed Authorization Reference</label>
            <input className="input" value={authRef} onChange={(e) => setAuthRef(e.target.value)} />
          </div>

          {/* In-Scope Targets */}
          <div className="field">
            <label>
              {lang === "ru" ? (
                <>In-Scope Targets (автоматически синхронизируются с <code>machine_enforcement</code>)</>
              ) : (
                <>In-Scope Targets (auto-synced to <code>machine_enforcement</code>)</>
              )}
            </label>
            {inScope.map((row, idx) => (
              <div key={idx} style={{ display: "flex", gap: 6, marginBottom: 6 }}>
                <input
                  className="input"
                  style={{ flex: 2 }}
                  placeholder="10.10.24.0/24 or app.example.com"
                  value={row.target}
                  onChange={(e) =>
                    setInScope((prev) =>
                      prev.map((r, i) => (i === idx ? { ...r, target: e.target.value } : r)),
                    )
                  }
                />
                <select
                  className="select"
                  value={row.type}
                  onChange={(e) =>
                    setInScope((prev) =>
                      prev.map((r, i) => (i === idx ? { ...r, type: e.target.value } : r)),
                    )
                  }
                >
                  <option value="ip-range">ip-range</option>
                  <option value="cidr">cidr</option>
                  <option value="domain">domain</option>
                  <option value="host">host</option>
                  <option value="url">url</option>
                </select>
                <button
                  type="button"
                  className="btn btn-sm"
                  disabled={inScope.length <= 1}
                  onClick={() => setInScope((prev) => prev.filter((_, i) => i !== idx))}
                >
                  ✕
                </button>
              </div>
            ))}
            <button
              type="button"
              className="btn btn-sm"
              style={{ alignSelf: "flex-start" }}
              onClick={() =>
                setInScope((prev) => [...prev, { target: "", type: "domain", notes: "" }])
              }
            >
              + {lang === "ru" ? "Добавить цель" : "Add Target"}
            </button>
          </div>

          {/* Out-of-Scope Exclusions */}
          <div className="field">
            <label>Out-of-Scope Exclusions</label>
            {outScope.map((row, idx) => (
              <div key={idx} style={{ display: "flex", gap: 6, marginBottom: 6 }}>
                <input
                  className="input"
                  style={{ flex: 1 }}
                  placeholder="prod-db.example.com"
                  value={row.target}
                  onChange={(e) =>
                    setOutScope((prev) =>
                      prev.map((r, i) => (i === idx ? { ...r, target: e.target.value } : r)),
                    )
                  }
                />
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() => setOutScope((prev) => prev.filter((_, i) => i !== idx))}
                >
                  ✕
                </button>
              </div>
            ))}
            <button
              type="button"
              className="btn btn-sm"
              style={{ alignSelf: "flex-start" }}
              onClick={() => setOutScope((prev) => [...prev, { target: "", type: "host" }])}
            >
              + {lang === "ru" ? "Добавить исключение" : "Add Exclusion"}
            </button>
          </div>

          {statusMsg && (
            <div
              style={{
                padding: "8px 12px",
                borderRadius: 6,
                marginBottom: 12,
                fontSize: 12,
                background: statusMsg.ok ? "rgba(34, 197, 94, 0.16)" : "rgba(239, 68, 68, 0.16)",
                color: statusMsg.ok ? "#86efac" : "#fca5a5",
              }}
            >
              {statusMsg.text}
            </div>
          )}

          <div style={{ display: "flex", gap: 8 }}>
            <button className="btn" disabled={busy} onClick={() => void handleValidate()}>
              {lang === "ru" ? "Проверить схему RoE" : "Validate RoE"}
            </button>
            <button className="btn btn-primary" disabled={busy} onClick={() => void handleCreate()}>
              {lang === "ru" ? "Создать операцию и записать RoE" : "Provision Engagement & RoE"}
            </button>
          </div>
        </div>

        {/* Right: Existing Engagements & JSON Preview */}
        <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
          <div className="panel">
            <h3>{lang === "ru" ? "Существующие операции" : "Existing Engagements"}</h3>
            {engagements.length === 0 ? (
              <div style={{ color: "var(--text-muted)", fontSize: 13 }}>
                {lang === "ru"
                  ? "В рабочей папке пока нет созданных операций."
                  : "No engagements found in workspace directory yet."}
              </div>
            ) : (
              <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                {engagements.map((eng) => (
                  <div
                    key={eng.slug}
                    className={`thread-item ${selected?.slug === eng.slug ? "active" : ""}`}
                    onClick={() => onSelect(eng)}
                  >
                    <div style={{ display: "flex", justifyContent: "space-between" }}>
                      <strong>{eng.slug}</strong>
                      <span className={`badge ${eng.hasRoe ? "success" : "critical"}`}>
                        {eng.hasRoe ? "RoE Enforced" : "Missing RoE"}
                      </span>
                    </div>
                    <div className="thread-meta" style={{ marginTop: 4 }}>
                      Targets: {eng.targets.join(", ") || "none"} · Findings: {eng.findingsCount}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="panel">
            <h3>plan/roe.json Preview</h3>
            <pre className="pre-code" style={{ maxHeight: 340 }}>
              {JSON.stringify(previewRoe, null, 2)}
            </pre>
          </div>
        </div>
      </div>
    </div>
  );
}
