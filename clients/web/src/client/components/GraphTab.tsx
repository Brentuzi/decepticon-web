import { useEffect, useMemo, useState } from "react";
import { Maximize2, Minus, Plus, RefreshCw, Search } from "lucide-react";
import type { AttackGraphData, GraphNode, NodeLayer } from "../../shared/types.js";
import { api } from "../api.js";
import type { Lang } from "../i18n.js";

interface Props {
  lang: Lang;
  engagementSlug?: string;
  demoMode: boolean;
}

const LAYER_COLUMN: Record<NodeLayer, number> = {
  infrastructure: 0,
  code: 1,
  vulnerability: 2,
  analysis: 2,
  identity: 3,
  ad: 4,
  progression: 5,
  defense: 5,
};

const LAYER_COLOR: Record<NodeLayer, string> = {
  infrastructure: "#3b82f6",
  code: "#6366f1",
  vulnerability: "#ef4444",
  analysis: "#f59e0b",
  identity: "#eab308",
  ad: "#8b5cf6",
  progression: "#10b981",
  defense: "#14b8a6",
};

const CARD_W = 196;
const CARD_H = 62;

export function GraphTab({ lang, engagementSlug, demoMode }: Props) {
  const [graph, setGraph] = useState<AttackGraphData | null>(null);
  const [selectedNode, setSelectedNode] = useState<GraphNode | null>(null);
  const [filterLayer, setFilterLayer] = useState<string>("all");
  const [search, setSearch] = useState<string>("");
  const [zoom, setZoom] = useState<number>(1);
  const [error, setError] = useState<string | null>(null);

  const loadGraph = async () => {
    setError(null);
    try {
      const data = await api.getGraph(engagementSlug);
      setGraph(data);
      if (data.nodes.length > 0 && !selectedNode) {
        setSelectedNode(data.nodes[0]);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load Neo4j graph");
    }
  };

  useEffect(() => {
    void loadGraph();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [engagementSlug, demoMode]);

  const filtered = useMemo(() => {
    if (!graph) return { nodes: [], edges: [] };
    const q = search.trim().toLowerCase();
    const nodes = graph.nodes.filter((n) => {
      if (filterLayer !== "all" && n.layer !== filterLayer) return false;
      if (q && !n.label.toLowerCase().includes(q) && !n.kind.toLowerCase().includes(q)) {
        return false;
      }
      return true;
    });
    const ids = new Set(nodes.map((n) => n.id));
    const edges = graph.edges.filter((e) => ids.has(e.src) && ids.has(e.dst));
    return { nodes, edges };
  }, [graph, filterLayer, search]);

  const layout = useMemo(() => {
    const cols = new Map<number, GraphNode[]>();
    for (const n of filtered.nodes) {
      const col = LAYER_COLUMN[n.layer] ?? 0;
      const list = cols.get(col) ?? [];
      list.push(n);
      cols.set(col, list);
    }

    const pos = new Map<string, { x: number; y: number }>();
    let maxRows = 1;
    for (const [col, list] of cols.entries()) {
      maxRows = Math.max(maxRows, list.length);
      list.forEach((n, idx) => {
        pos.set(n.id, {
          x: 40 + col * 255,
          y: 110 + idx * 96,
        });
      });
    }

    return {
      pos,
      width: 1620,
      height: Math.max(580, 160 + maxRows * 96),
    };
  }, [filtered.nodes]);

  return (
    <div style={{ display: "flex", width: "100%", height: "100%", overflow: "hidden" }}>
      <div style={{ flex: 1, display: "flex", flexDirection: "column", overflow: "hidden" }}>
        {/* Header Bar */}
        <div className="chat-header-bar">
          <div style={{ position: "relative", minWidth: 210 }}>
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
              style={{ paddingLeft: 28, width: "100%" }}
              placeholder={lang === "ru" ? "Поиск узла / IP / CVE…" : "Search node / IP / CVE…"}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>

          <select
            className="select"
            value={filterLayer}
            onChange={(e) => setFilterLayer(e.target.value)}
          >
            <option value="all">{lang === "ru" ? "Все слои" : "All Layers"}</option>
            <option value="infrastructure">Infrastructure</option>
            <option value="vulnerability">Vulnerabilities</option>
            <option value="identity">Identity & Credentials</option>
            <option value="ad">Active Directory</option>
            <option value="progression">Findings & Crown Jewels</option>
            <option value="code">Code & Contracts</option>
          </select>

          <button className="btn btn-sm" onClick={() => void loadGraph()}>
            <RefreshCw size={13} /> {lang === "ru" ? "Обновить" : "Refresh"}
          </button>

          {graph && (
            <span style={{ marginLeft: "auto", fontSize: 12, color: "var(--text-muted)" }}>
              Nodes: <strong>{graph.stats.totalNodes}</strong> · Edges:{" "}
              <strong>{graph.stats.totalEdges}</strong>
            </span>
          )}
        </div>

        {error && (
          <div style={{ padding: "8px 16px", background: "var(--crit-bg)", color: "var(--crit-fg)", fontSize: 12 }}>
            {error}
          </div>
        )}

        {/* ARTEX-style Exploration Graph Canvas with Floating Legend & Zoom Stack */}
        <div
          style={{
            flex: 1,
            position: "relative",
            overflow: "auto",
            background: "var(--graph-bg)",
          }}
        >
          {/* Floating Top-Left Legend Card (exact ARTEX touch) */}
          <div
            style={{
              position: "sticky",
              top: 14,
              left: 14,
              display: "inline-flex",
              flexWrap: "wrap",
              gap: 8,
              padding: "8px 12px",
              borderRadius: 10,
              background: "var(--card)",
              border: "1px solid var(--border)",
              boxShadow: "var(--shadow-sm)",
              margin: "14px 0 0 14px",
              zIndex: 5,
              fontSize: 11.5,
            }}
          >
            {(
              [
                ["Infrastructure", "#3b82f6"],
                ["Vulnerability", "#ef4444"],
                ["Credential", "#eab308"],
                ["Active Directory", "#8b5cf6"],
                ["Finding / Goal", "#10b981"],
              ] as const
            ).map(([lbl, col]) => (
              <span key={lbl} style={{ display: "inline-flex", alignItems: "center", gap: 5 }}>
                <span style={{ width: 9, height: 9, borderRadius: 3, background: col }} />
                {lbl}
              </span>
            ))}
          </div>

          {filtered.nodes.length === 0 ? (
            <div style={{ padding: 48, textAlign: "center", color: "var(--text-muted)" }}>
              {lang === "ru"
                ? "В графе Neo4j пока нет узлов для этой операции (включите Демо-стенд для примера)."
                : "No attack graph nodes recorded in Neo4j yet (switch to Demo Sandbox for sample graph)."}
            </div>
          ) : (
            <svg
              width={layout.width * zoom}
              height={layout.height * zoom}
              viewBox={`0 0 ${layout.width} ${layout.height}`}
              style={{ display: "block" }}
            >
              <defs>
                <pattern id="dotGrid" width="22" height="22" patternUnits="userSpaceOnUse">
                  <circle cx="2" cy="2" r="1" fill="var(--graph-dot)" />
                </pattern>
                <marker
                  id="artexArrow"
                  viewBox="0 0 10 10"
                  refX="8"
                  refY="5"
                  markerWidth="6"
                  markerHeight="6"
                  orient="auto-start-reverse"
                >
                  <path d="M 0 1.5 L 9 5 L 0 8.5 z" fill="#94a3b8" />
                </marker>
              </defs>

              <rect width={layout.width} height={layout.height} fill="url(#dotGrid)" />

              {/* Curved Bezier Edges */}
              {filtered.edges.map((e) => {
                const a = layout.pos.get(e.src);
                const b = layout.pos.get(e.dst);
                if (!a || !b) return null;
                const x1 = a.x + CARD_W;
                const y1 = a.y + CARD_H / 2;
                const x2 = b.x;
                const y2 = b.y + CARD_H / 2;
                const dx = Math.max(40, Math.abs(x2 - x1) * 0.45);
                const pathD = `M ${x1} ${y1} C ${x1 + dx} ${y1}, ${x2 - dx} ${y2}, ${x2} ${y2}`;
                const mx = (x1 + x2) / 2;
                const my = (y1 + y2) / 2;
                const edgeColor =
                  e.kind.includes("VULN") || e.kind.includes("ESCALATE")
                    ? "#ef4444"
                    : e.kind.includes("CRED") || e.kind.includes("AUTH")
                      ? "#eab308"
                      : "#94a3b8";

                return (
                  <g key={e.id}>
                    <path
                      d={pathD}
                      fill="none"
                      stroke={edgeColor}
                      strokeOpacity={0.65}
                      strokeWidth={1.6}
                      markerEnd="url(#artexArrow)"
                    />
                    <text
                      x={mx}
                      y={my - 5}
                      textAnchor="middle"
                      fill="var(--text-muted)"
                      fontSize="9"
                      fontFamily="monospace"
                    >
                      {e.kind}
                    </text>
                  </g>
                );
              })}

              {/* ARTEX Card-Shaped Nodes */}
              {filtered.nodes.map((n) => {
                const p = layout.pos.get(n.id);
                if (!p) return null;
                const accent =
                  n.severity === "critical"
                    ? "#ef4444"
                    : n.severity === "high"
                      ? "#f97316"
                      : LAYER_COLOR[n.layer];
                const isSel = selectedNode?.id === n.id;

                return (
                  <g
                    key={n.id}
                    transform={`translate(${p.x}, ${p.y})`}
                    style={{ cursor: "pointer" }}
                    onClick={() => setSelectedNode(n)}
                  >
                    <rect
                      width={CARD_W}
                      height={CARD_H}
                      rx={9}
                      fill="var(--card)"
                      stroke={isSel ? accent : "var(--border-strong)"}
                      strokeWidth={isSel ? 2.2 : 1}
                    />
                    <rect x={0} y={0} width={5} height={CARD_H} rx={2.5} fill={accent} />
                    <text
                      x={14}
                      y={21}
                      fill={accent}
                      fontSize="10"
                      fontWeight="700"
                      fontFamily="monospace"
                    >
                      {n.kind.toUpperCase()}
                      {n.severity ? ` · ${n.severity.toUpperCase()}` : ""}
                    </text>
                    <text
                      x={14}
                      y={42}
                      fill="var(--text)"
                      fontSize="12"
                      fontWeight="600"
                    >
                      {n.label.length > 24 ? n.label.slice(0, 22) + "…" : n.label}
                    </text>
                  </g>
                );
              })}
            </svg>
          )}

          {/* Floating Bottom-Left Zoom Controls (ARTEX style) */}
          <div
            style={{
              position: "fixed",
              bottom: 22,
              marginLeft: 16,
              display: "flex",
              flexDirection: "column",
              gap: 4,
              background: "var(--card)",
              border: "1px solid var(--border)",
              borderRadius: 9,
              padding: 4,
              boxShadow: "var(--shadow-sm)",
            }}
          >
            <button className="icon-btn" style={{ border: "none" }} onClick={() => setZoom((z) => Math.min(1.5, z + 0.15))}>
              <Plus size={14} />
            </button>
            <button className="icon-btn" style={{ border: "none" }} onClick={() => setZoom((z) => Math.max(0.6, z - 0.15))}>
              <Minus size={14} />
            </button>
            <button className="icon-btn" style={{ border: "none" }} onClick={() => setZoom(1)}>
              <Maximize2 size={13} />
            </button>
          </div>
        </div>
      </div>

      {/* Right Node Inspector */}
      <aside className="opplan-drawer" style={{ width: 315 }}>
        <div
          style={{
            padding: "12px 14px",
            borderBottom: "1px solid var(--border)",
            fontWeight: 600,
            fontSize: 12.5,
          }}
        >
          {lang === "ru" ? "Инспектор узла" : "Node Inspector"}
        </div>
        <div style={{ padding: 14, overflowY: "auto", flex: 1 }}>
          {!selectedNode ? (
            <div style={{ color: "var(--text-muted)", fontSize: 12.5 }}>
              {lang === "ru"
                ? "Нажмите на любую карточку узла в графе для просмотра свойств."
                : "Click any node card in the graph to inspect properties."}
            </div>
          ) : (
            <>
              <div style={{ display: "flex", gap: 6, marginBottom: 8, flexWrap: "wrap" }}>
                <span className="status-pill">{selectedNode.kind}</span>
                {selectedNode.severity && (
                  <span className={`status-pill ${selectedNode.severity}`}>
                    ● {selectedNode.severity}
                  </span>
                )}
              </div>
              <h3 style={{ margin: "0 0 10px", fontSize: 15 }}>{selectedNode.label}</h3>
              <pre className="pre-code">{JSON.stringify(selectedNode.props, null, 2)}</pre>

              <div style={{ marginTop: 14, fontSize: 12, fontWeight: 600, color: "var(--text-dim)" }}>
                {lang === "ru" ? "Связи узла:" : "Relationships:"}
              </div>
              <div style={{ display: "flex", flexDirection: "column", gap: 6, marginTop: 8 }}>
                {(graph?.edges ?? [])
                  .filter((e) => e.src === selectedNode.id || e.dst === selectedNode.id)
                  .map((e) => {
                    const otherId = e.src === selectedNode.id ? e.dst : e.src;
                    const other = graph?.nodes.find((x) => x.id === otherId);
                    const dir = e.src === selectedNode.id ? "→" : "←";
                    return (
                      <button
                        key={e.id}
                        className="btn btn-sm"
                        style={{ justifyContent: "flex-start", fontFamily: "var(--mono)", fontSize: 11 }}
                        onClick={() => other && setSelectedNode(other)}
                      >
                        {dir} {e.kind} {dir} {other?.label ?? otherId}
                      </button>
                    );
                  })}
              </div>
            </>
          )}
        </div>
      </aside>
    </div>
  );
}
