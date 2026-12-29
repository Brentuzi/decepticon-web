import type { AttackGraphData, EngagementSummary, FindingItem } from "../shared/types.js";

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function renderSafeMarkdownToHtml(md: string): string {
  const lines = md.split(/\r?\n/);
  const out: string[] = [];
  let i = 0;

  const fmtInline = (txt: string) =>
    escapeHtml(txt)
      .replace(/`([^`]+)`/g, "<code>$1</code>")
      .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");

  while (i < lines.length) {
    const line = lines[i];
    if (line.trim().startsWith("```")) {
      const codeLines: string[] = [];
      i++;
      while (i < lines.length && !lines[i].trim().startsWith("```")) {
        codeLines.push(lines[i]);
        i++;
      }
      i++;
      out.push(`<pre><code>${escapeHtml(codeLines.join("\n"))}</code></pre>`);
      continue;
    }

    const h = line.match(/^(#{1,3})\s+(.*)$/);
    if (h) {
      const lvl = Math.min(h[1].length + 2, 5);
      out.push(`<h${lvl}>${fmtInline(h[2])}</h${lvl}>`);
      i++;
      continue;
    }

    if (/^\s*([-*]|\d+\.)\s+/.test(line)) {
      const items: string[] = [];
      while (i < lines.length && /^\s*([-*]|\d+\.)\s+/.test(lines[i])) {
        items.push(`<li>${fmtInline(lines[i].replace(/^\s*([-*]|\d+\.)\s+/, ""))}</li>`);
        i++;
      }
      out.push(`<ul>${items.join("")}</ul>`);
      continue;
    }

    if (!line.trim()) {
      i++;
      continue;
    }

    out.push(`<p>${fmtInline(line)}</p>`);
    i++;
  }

  return out.join("\n");
}

export function buildHtmlAssessmentReport(params: {
  engagement?: EngagementSummary | null;
  findings: FindingItem[];
  graph?: AttackGraphData | null;
}): string {
  const eng = params.engagement;
  const roe = eng?.roe;
  const title = eng?.slug ? `Security Assessment Report — ${eng.slug}` : "Decepticon Security Assessment Report";
  const generatedAt = new Date().toISOString().replace("T", " ").slice(0, 19) + " UTC";

  const counts = {
    critical: params.findings.filter((f) => f.severity === "critical").length,
    high: params.findings.filter((f) => f.severity === "high").length,
    medium: params.findings.filter((f) => f.severity === "medium").length,
    low: params.findings.filter((f) => f.severity === "low" || f.severity === "info").length,
  };

  const scopeRows = (roe?.in_scope ?? [])
    .map(
      (s) =>
        `<tr><td><code>${escapeHtml(s.target)}</code></td><td>${escapeHtml(s.type)}</td><td>${escapeHtml(s.notes || "—")}</td></tr>`,
    )
    .join("");

  const summaryRows = params.findings
    .map(
      (f) => `
      <tr>
        <td><span class="pill ${escapeHtml(f.severity)}">${escapeHtml(f.severity.toUpperCase())}</span></td>
        <td><strong>${escapeHtml(f.id)}</strong></td>
        <td>${escapeHtml(f.title)}</td>
        <td><code>${escapeHtml(f.asset)}</code></td>
        <td><span class="pill ${escapeHtml(f.status)}">${escapeHtml(f.status)}</span></td>
      </tr>`,
    )
    .join("");

  const detailBlocks = params.findings
    .map(
      (f) => `
      <section class="finding-card">
        <div class="finding-head">
          <span class="pill ${escapeHtml(f.severity)}">${escapeHtml(f.severity.toUpperCase())}</span>
          <strong>${escapeHtml(f.id)} — ${escapeHtml(f.title)}</strong>
          <span class="meta">Asset: <code>${escapeHtml(f.asset)}</code> · Status: ${escapeHtml(f.status)}</span>
        </div>
        <div class="finding-body">${renderSafeMarkdownToHtml(f.content)}</div>
      </section>`,
    )
    .join("\n");

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <title>${escapeHtml(title)}</title>
  <style>
    * { box-sizing: border-box; }
    body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; color: #09090b; background: #fff; margin: 0; padding: 32px; line-height: 1.55; }
    .container { max-width: 960px; margin: 0 auto; }
    .toolbar { display: flex; justify-content: flex-end; gap: 8px; margin-bottom: 18px; }
    .print-btn { background: #18181b; color: #fff; border: none; padding: 8px 16px; border-radius: 7px; cursor: pointer; font-weight: 600; font-size: 13px; }
    header { border-bottom: 2px solid #18181b; padding-bottom: 18px; margin-bottom: 24px; }
    h1 { margin: 0 0 6px; font-size: 26px; letter-spacing: -0.02em; }
    .sub { color: #52525b; font-size: 13px; }
    .kpis { display: grid; grid-template-columns: repeat(5, 1fr); gap: 10px; margin: 18px 0 24px; }
    .kpi { border: 1px solid #e4e4e7; border-radius: 9px; padding: 12px 14px; }
    .kpi-lbl { font-size: 11px; color: #71717a; text-transform: uppercase; letter-spacing: 0.04em; }
    .kpi-val { font-size: 24px; font-weight: 700; margin-top: 4px; }
    table { width: 100%; border-collapse: collapse; margin: 12px 0 24px; font-size: 13px; }
    th, td { text-align: left; padding: 9px 11px; border: 1px solid #e4e4e7; }
    th { background: #fafafa; font-weight: 600; color: #52525b; }
    code { font-family: Consolas, Menlo, monospace; font-size: 12px; background: #f4f4f5; padding: 1px 5px; border-radius: 4px; }
    pre { background: #0f172a; color: #e2e8f0; padding: 12px 14px; border-radius: 7px; overflow-x: auto; font-size: 12px; }
    pre code { background: transparent; color: inherit; padding: 0; }
    .pill { display: inline-block; padding: 2px 8px; border-radius: 999px; font-size: 11px; font-weight: 700; }
    .pill.critical { background: #fef2f2; color: #dc2626; border: 1px solid #fecaca; }
    .pill.high { background: #fff7ed; color: #ea580c; border: 1px solid #fed7aa; }
    .pill.medium, .pill.pending { background: #fffbeb; color: #d97706; border: 1px solid #fde68a; }
    .pill.low, .pill.info { background: #eff6ff; color: #2563eb; border: 1px solid #bfdbfe; }
    .pill.confirmed { background: #ecfdf5; color: #059669; border: 1px solid #a7f3d0; }
    .finding-card { border: 1px solid #e4e4e7; border-radius: 10px; margin-bottom: 18px; page-break-inside: avoid; overflow: hidden; }
    .finding-head { background: #fafafa; padding: 12px 16px; border-bottom: 1px solid #e4e4e7; display: flex; flex-wrap: wrap; align-items: center; gap: 10px; }
    .finding-head .meta { margin-left: auto; font-size: 12px; color: #52525b; }
    .finding-body { padding: 14px 18px; font-size: 13.5px; }
    @media print {
      body { padding: 0; }
      .toolbar { display: none; }
    }
  </style>
</head>
<body>
  <div class="container">
    <div class="toolbar">
      <button class="print-btn" onclick="window.print()">Print / Save as PDF</button>
    </div>

    <header>
      <h1>${escapeHtml(title)}</h1>
      <div class="sub">
        Client: <strong>${escapeHtml(roe?.client || "Authorized Assessment")}</strong> ·
        Authorization: <code>${escapeHtml(roe?.authorization_reference || "—")}</code> ·
        Window: ${escapeHtml(roe ? `${roe.start_date} → ${roe.end_date}` : "—")} ·
        Generated: ${escapeHtml(generatedAt)}
      </div>
    </header>

    <div class="kpis">
      <div class="kpi"><div class="kpi-lbl">Total Findings</div><div class="kpi-val">${params.findings.length}</div></div>
      <div class="kpi"><div class="kpi-lbl">Critical</div><div class="kpi-val" style="color:#dc2626">${counts.critical}</div></div>
      <div class="kpi"><div class="kpi-lbl">High</div><div class="kpi-val" style="color:#ea580c">${counts.high}</div></div>
      <div class="kpi"><div class="kpi-lbl">Medium</div><div class="kpi-val" style="color:#d97706">${counts.medium}</div></div>
      <div class="kpi"><div class="kpi-lbl">Graph Assets</div><div class="kpi-val">${params.graph?.stats.totalNodes ?? 0}</div></div>
    </div>

    ${
      scopeRows
        ? `<h2>Authorized Scope (RoE)</h2>
           <table><thead><tr><th>Target</th><th>Type</th><th>Notes</th></tr></thead><tbody>${scopeRows}</tbody></table>`
        : ""
    }

    <h2>Executive Findings Summary</h2>
    ${
      summaryRows
        ? `<table><thead><tr><th>Severity</th><th>ID</th><th>Title</th><th>Affected Asset</th><th>Status</th></tr></thead><tbody>${summaryRows}</tbody></table>`
        : `<p>No findings recorded for this engagement.</p>`
    }

    <h2>Detailed Technical Findings</h2>
    ${detailBlocks || "<p>No detailed finding documents available.</p>"}
  </div>
</body>
</html>`;
}
