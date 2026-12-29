import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Background,
  BackgroundVariant,
  Controls,
  Handle,
  MarkerType,
  MiniMap,
  Panel,
  Position,
  ReactFlow,
  ReactFlowProvider,
  useEdgesState,
  useNodesState,
  useReactFlow,
  type Edge as RFEdge,
  type Node as RFNode,
  type NodeProps,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import {
  Bug,
  Cloud,
  Copy,
  Cpu,
  Crown,
  Download,
  FileCode,
  Flame,
  Globe,
  KeyRound,
  LayoutGrid,
  Network,
  Radio,
  RefreshCw,
  Search,
  Server,
  ShieldAlert,
  ShieldCheck,
  Table2,
  Users,
  X,
  type LucideIcon,
} from "lucide-react";
import type { AttackGraphData, GraphEdge, GraphNode, NodeLayer } from "../../shared/types.js";
import { api } from "../api.js";
import type { Lang } from "../i18n.js";

interface Props {
  lang: Lang;
  engagementSlug?: string;
  demoMode: boolean;
}

interface NodeStyleMeta {
  color: string;
  icon: LucideIcon;
  category: string;
}

function getNodeMeta(kind: string, layer: NodeLayer, severity?: GraphNode["severity"]): NodeStyleMeta {
  if (severity === "critical") {
    return {
      color: "#ef4444",
      icon: kind === "CrownJewel" ? Crown : kind === "Finding" ? ShieldAlert : Bug,
      category: "Critical",
    };
  }
  switch (kind) {
    case "Network":
      return { color: "#64748b", icon: Network, category: "Network" };
    case "Domain":
    case "URL":
      return { color: "#3b82f6", icon: Globe, category: "Domain" };
    case "Host":
    case "Container":
      return { color: "#0ea5e9", icon: Server, category: "Host" };
    case "Service":
    case "Technology":
      return { color: "#6366f1", icon: Cpu, category: "Service" };
    case "CloudResource":
      return { color: "#06b6d4", icon: Cloud, category: "Cloud" };
    case "Vulnerability":
    case "CVE":
    case "Misconfiguration":
    case "Weakness":
      return { color: "#ef4444", icon: Bug, category: "Vulnerability" };
    case "Credential":
    case "Secret":
    case "Session":
      return { color: "#f59e0b", icon: KeyRound, category: "Credential" };
    case "CrownJewel":
      return { color: "#ec4899", icon: Crown, category: "Crown Jewel" };
    case "Finding":
      return { color: "#10b981", icon: ShieldAlert, category: "Finding" };
    case "DetectionFired":
    case "DefenseAction":
      return { color: "#14b8a6", icon: ShieldCheck, category: "Defense" };
    default:
      if (layer === "ad") return { color: "#8b5cf6", icon: Users, category: "Active Directory" };
      if (layer === "code") return { color: "#6366f1", icon: FileCode, category: "Code" };
      if (layer === "identity") return { color: "#f59e0b", icon: KeyRound, category: "Identity" };
      if (layer === "vulnerability") return { color: "#ef4444", icon: Bug, category: "Vulnerability" };
      return { color: "#3b82f6", icon: Server, category: "Asset" };
  }
}

function getEdgeColor(kind: string): string {
  const k = kind.toUpperCase();
  if (k.includes("VULN") || k.includes("EXPLOIT") || k.includes("ESCALATE")) return "#ef4444";
  if (k.includes("CRED") || k.includes("YIELD") || k.includes("AUTH") || k.includes("LEAK")) return "#f59e0b";
  if (k.includes("VERIF") || k.includes("PROVE")) return "#10b981";
  if (k.includes("EXPOS") || k.includes("RUN") || k.includes("HOST")) return "#6366f1";
  return "#94a3b8";
}

function nodeSubtitle(node: GraphNode): string {
  const p = node.props;
  if (p.cvss) return `CVSS ${p.cvss}${p.cwe ? ` · ${p.cwe}` : ""}`;
  if (p.port && p.product) return `:${p.port} · ${p.product}`;
  if (p.ip && p.os) return `${p.ip} · ${p.os}`;
  if (p.cidr) return String(p.cidr);
  if (p.type && p.source) return `${p.type} (${p.source})`;
  if (p.provider && p.access) return `${p.provider} · ${p.access}`;
  if (p.spn) return String(p.spn);
  if (p.artifact) return String(p.artifact);
  if (p.category) return String(p.category);
  return node.layer;
}

type AttackRFNode = RFNode<{
  graphNode: GraphNode;
  accent: string;
}>;

function AttackNodeCard({ data, selected }: NodeProps<AttackRFNode>) {
  const node = data.graphNode;
  const meta = getNodeMeta(node.kind, node.layer, node.severity);
  const Icon = meta.icon;
  const sub = nodeSubtitle(node);

  return (
    <div className={`rf-attack-card ${selected ? "selected" : ""}`}>
      <div className="rf-attack-stripe" style={{ background: meta.color }} />
      <Handle
        type="target"
        position={Position.Left}
        style={{
          width: 7,
          height: 7,
          background: meta.color,
          border: "1.5px solid var(--card)",
        }}
      />

      <div style={{ display: "flex", alignItems: "center", gap: 6, marginBottom: 5 }}>
        <span
          style={{
            width: 19,
            height: 19,
            borderRadius: 5,
            background: meta.color,
            color: "#fff",
            display: "inline-grid",
            placeItems: "center",
            flexShrink: 0,
          }}
        >
          <Icon size={11} />
        </span>
        <span
          style={{
            fontSize: 10.5,
            fontWeight: 700,
            color: "var(--text-dim)",
            letterSpacing: "0.02em",
            textTransform: "uppercase",
            fontFamily: "var(--mono)",
          }}
        >
          {node.kind}
        </span>
        {node.severity && (
          <span
            className={`status-pill ${node.severity}`}
            style={{ marginLeft: "auto", padding: "1px 6px", fontSize: 10 }}
          >
            {node.severity}
          </span>
        )}
      </div>

      <div
        style={{
          fontWeight: 600,
          fontSize: 12.5,
          color: "var(--text)",
          lineHeight: 1.32,
          wordBreak: "break-word",
          marginBottom: 4,
        }}
      >
        {node.label}
      </div>

      <div
        style={{
          fontSize: 11,
          color: "var(--text-muted)",
          fontFamily: "var(--mono)",
          overflow: "hidden",
          textOverflow: "ellipsis",
          whiteSpace: "nowrap",
        }}
      >
        {sub}
      </div>

      <Handle
        type="source"
        position={Position.Right}
        style={{
          width: 7,
          height: 7,
          background: meta.color,
          border: "1.5px solid var(--card)",
        }}
      />
    </div>
  );
}

const NODE_TYPES = { attackCard: AttackNodeCard };

/**
 * Finds shortest directed paths from entrypoints (in-degree 0 or Network/Domain/Host)
 * to high-impact targets (CrownJewel, Finding, or severity === "critical").
 */
function computeCriticalPath(
  nodes: GraphNode[],
  edges: GraphEdge[],
): { nodeIds: Set<string>; edgeIds: Set<string> } {
  const nodeIds = new Set<string>();
  const edgeIds = new Set<string>();
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const adj = new Map<string, GraphEdge[]>();
  const inDeg = new Map<string, number>();

  for (const n of nodes) {
    adj.set(n.id, []);
    inDeg.set(n.id, 0);
  }
  for (const e of edges) {
    if (!byId.has(e.src) || !byId.has(e.dst)) continue;
    adj.get(e.src)!.push(e);
    inDeg.set(e.dst, (inDeg.get(e.dst) ?? 0) + 1);
  }

  const targetIds = new Set(
    nodes
      .filter(
        (n) =>
          n.kind === "CrownJewel" ||
          n.kind === "Finding" ||
          n.severity === "critical",
      )
      .map((n) => n.id),
  );
  if (targetIds.size === 0) return { nodeIds, edgeIds };

  const startIds = nodes
    .filter(
      (n) =>
        (inDeg.get(n.id) ?? 0) === 0 ||
        n.kind === "Network" ||
        n.kind === "Domain",
    )
    .map((n) => n.id);
  if (startIds.length === 0) return { nodeIds, edgeIds };

  // Multi-source BFS from entrypoints; trace back from every reachable target
  const parent = new Map<string, { prevNode: string; edgeId: string }>();
  const visited = new Set<string>(startIds);
  const queue = [...startIds];

  while (queue.length > 0) {
    const cur = queue.shift()!;
    for (const edge of adj.get(cur) ?? []) {
      if (!visited.has(edge.dst)) {
        visited.add(edge.dst);
        parent.set(edge.dst, { prevNode: cur, edgeId: edge.id });
        queue.push(edge.dst);
      }
    }
  }

  for (const tid of targetIds) {
    if (!visited.has(tid)) continue;
    let cur: string | undefined = tid;
    while (cur) {
      nodeIds.add(cur);
      const step = parent.get(cur);
      if (!step) break;
      edgeIds.add(step.edgeId);
      cur = step.prevNode;
    }
  }

  return { nodeIds, edgeIds };
}

/**
 * Computes a clean left-to-right topological DAG layout (safe against cycles)
 * so nodes flow cleanly across kill-chain columns without overlapping.
 */
function buildReactFlowElements(
  nodes: GraphNode[],
  edges: GraphEdge[],
  opts?: {
    existingPositions?: Map<string, { x: number; y: number }>;
    criticalPathOnly?: boolean;
    critical?: { nodeIds: Set<string>; edgeIds: Set<string> };
  },
): { rfNodes: AttackRFNode[]; rfEdges: RFEdge[] } {
  const idSet = new Set(nodes.map((n) => n.id));
  const outAdj = new Map<string, string[]>();
  const inDeg = new Map<string, number>();

  for (const n of nodes) {
    outAdj.set(n.id, []);
    inDeg.set(n.id, 0);
  }
  for (const e of edges) {
    if (!idSet.has(e.src) || !idSet.has(e.dst) || e.src === e.dst) continue;
    outAdj.get(e.src)!.push(e.dst);
    inDeg.set(e.dst, (inDeg.get(e.dst) ?? 0) + 1);
  }

  // Longest-path rank calculation via Kahn BFS
  const rank = new Map<string, number>();
  const queue: string[] = [];
  for (const n of nodes) {
    if ((inDeg.get(n.id) ?? 0) === 0) {
      rank.set(n.id, 0);
      queue.push(n.id);
    }
  }

  const visited = new Set<string>();
  while (queue.length > 0) {
    const cur = queue.shift()!;
    if (visited.has(cur)) continue;
    visited.add(cur);
    const curRank = rank.get(cur) ?? 0;
    for (const nxt of outAdj.get(cur) ?? []) {
      rank.set(nxt, Math.max(rank.get(nxt) ?? 0, curRank + 1));
      const rem = (inDeg.get(nxt) ?? 1) - 1;
      inDeg.set(nxt, rem);
      if (rem <= 0) queue.push(nxt);
    }
  }

  // Fallback rank for any nodes inside cycles
  for (const n of nodes) {
    if (!rank.has(n.id)) rank.set(n.id, 1);
  }

  // Group into vertical columns by rank
  const cols = new Map<number, GraphNode[]>();
  for (const n of nodes) {
    const r = rank.get(n.id) ?? 0;
    const list = cols.get(r) ?? [];
    list.push(n);
    cols.set(r, list);
  }

  const COL_GAP = 305;
  const ROW_GAP = 114;
  const rfNodes: AttackRFNode[] = [];

  const maxColHeight = Math.max(...Array.from(cols.values(), (c) => c.length), 1);
  const highlightMode = Boolean(
    opts?.criticalPathOnly && opts.critical && opts.critical.nodeIds.size > 0,
  );

  for (const [colIdx, list] of cols.entries()) {
    const colStartY = ((maxColHeight - list.length) * ROW_GAP) / 2;
    list.forEach((n, rowIdx) => {
      const meta = getNodeMeta(n.kind, n.layer, n.severity);
      const prevPos = opts?.existingPositions?.get(n.id);
      const onPath = !highlightMode || opts!.critical!.nodeIds.has(n.id);
      rfNodes.push({
        id: n.id,
        type: "attackCard",
        position: prevPos ?? {
          x: colIdx * COL_GAP + 40,
          y: colStartY + rowIdx * ROW_GAP + 40,
        },
        style: highlightMode
          ? {
              opacity: onPath ? 1 : 0.24,
              transition: "opacity 0.2s",
            }
          : undefined,
        data: { graphNode: n, accent: meta.color },
      });
    });
  }

  const rfEdges: RFEdge[] = edges
    .filter((e) => idSet.has(e.src) && idSet.has(e.dst))
    .map((e) => {
      const onPath = Boolean(highlightMode && opts!.critical!.edgeIds.has(e.id));
      const color = onPath ? "#ef4444" : getEdgeColor(e.kind);
      return {
        id: e.id,
        source: e.src,
        target: e.dst,
        label: e.kind.toLowerCase().replace(/_/g, " "),
        type: "default",
        animated: onPath || e.kind.includes("ESCALATE") || e.kind.includes("YIELD"),
        style: {
          stroke: color,
          strokeWidth: onPath ? 2.8 : 1.75,
          opacity: highlightMode ? (onPath ? 1 : 0.16) : 1,
        },
        labelStyle: {
          fill: onPath ? "#ef4444" : "var(--text-muted)",
          fontSize: 10,
          fontWeight: onPath ? 700 : 400,
          fontFamily: "var(--mono)",
        },
        labelBgStyle: {
          fill: "var(--card)",
          fillOpacity: 0.88,
        },
        labelBgPadding: [4, 2] as [number, number],
        labelBgBorderRadius: 4,
        markerEnd: {
          type: MarkerType.ArrowClosed,
          color,
          width: 16,
          height: 16,
        },
      };
    });

  return { rfNodes, rfEdges };
}

function GraphCanvasInner({ lang, engagementSlug, demoMode }: Props) {
  const [graph, setGraph] = useState<AttackGraphData | null>(null);
  const [selectedNode, setSelectedNode] = useState<GraphNode | null>(null);
  const [filterLayer, setFilterLayer] = useState<string>("all");
  const [search, setSearch] = useState<string>("");
  const [viewMode, setViewMode] = useState<"graph" | "table">("graph");
  const [highlightCritical, setHighlightCritical] = useState<boolean>(false);
  const [liveSync, setLiveSync] = useState<boolean>(false);
  const [copiedCypher, setCopiedCypher] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);

  const [rfNodes, setRfNodes, onNodesChange] = useNodesState<AttackRFNode>([]);
  const [rfEdges, setRfEdges, onEdgesChange] = useEdgesState<RFEdge>([]);
  const { fitView, setCenter, getNode, getNodes } = useReactFlow();

  const loadGraph = useCallback(async () => {
    setError(null);
    try {
      const data = await api.getGraph(engagementSlug);
      setGraph(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load Neo4j graph");
    }
  }, [engagementSlug]);

  useEffect(() => {
    void loadGraph();
  }, [loadGraph, demoMode]);

  useEffect(() => {
    if (!liveSync) return;
    const timer = setInterval(() => void loadGraph(), 10000);
    return () => clearInterval(timer);
  }, [liveSync, loadGraph]);

  const filtered = useMemo(() => {
    if (!graph) return { nodes: [], edges: [] };
    const q = search.trim().toLowerCase();
    const nodes = graph.nodes.filter((n) => {
      if (filterLayer !== "all" && n.layer !== filterLayer) return false;
      if (
        q &&
        !n.label.toLowerCase().includes(q) &&
        !n.kind.toLowerCase().includes(q) &&
        !JSON.stringify(n.props).toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
    const ids = new Set(nodes.map((n) => n.id));
    const edges = graph.edges.filter((e) => ids.has(e.src) && ids.has(e.dst));
    return { nodes, edges };
  }, [graph, filterLayer, search]);

  const critical = useMemo(
    () => computeCriticalPath(filtered.nodes, filtered.edges),
    [filtered.nodes, filtered.edges],
  );

  const applyLayout = useCallback(
    (preservePositions: boolean) => {
      const posMap = preservePositions
        ? new Map(getNodes().map((n) => [n.id, n.position]))
        : undefined;
      const { rfNodes: nextNodes, rfEdges: nextEdges } = buildReactFlowElements(
        filtered.nodes,
        filtered.edges,
        {
          existingPositions: posMap,
          criticalPathOnly: highlightCritical,
          critical,
        },
      );
      setRfNodes(nextNodes);
      setRfEdges(nextEdges);
      if (!preservePositions) {
        setTimeout(() => {
          void fitView({ padding: 0.22, duration: 280 });
        }, 40);
      }
    },
    [filtered.nodes, filtered.edges, highlightCritical, critical, setRfNodes, setRfEdges, fitView, getNodes],
  );

  useEffect(() => {
    // Preserve dragged positions when graph refreshes in Live Sync or Critical Path toggles
    const hasExisting = getNodes().length > 0;
    applyLayout(hasExisting);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filtered.nodes, filtered.edges, highlightCritical, critical]);

  const exportJson = () => {
    const blob = new Blob([JSON.stringify(filtered, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `attack-graph-${engagementSlug || "all"}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const copyCypher = async () => {
    const q = engagementSlug
      ? `MATCH (n)-[r]->(m) WHERE n.engagement = "${engagementSlug}" RETURN n, r, m LIMIT 300;`
      : `MATCH (n)-[r]->(m) RETURN n, r, m LIMIT 300;`;
    await navigator.clipboard.writeText(q).catch(() => {});
    setCopiedCypher(true);
    setTimeout(() => setCopiedCypher(false), 1800);
  };

  const focusNodeById = (nodeId: string) => {
    const found = graph?.nodes.find((n) => n.id === nodeId) ?? null;
    if (found) setSelectedNode(found);
    const rf = getNode(nodeId);
    if (rf) {
      void setCenter(rf.position.x + 116, rf.position.y + 38, { zoom: 1.05, duration: 320 });
    }
  };

  return (
    <div style={{ display: "flex", width: "100%", height: "100%", overflow: "hidden" }}>
      <div style={{ flex: 1, display: "flex", flexDirection: "column", overflow: "hidden" }}>
        {/* Clean Toolbar */}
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
                background: viewMode === "graph" ? "var(--card)" : "transparent",
                fontWeight: viewMode === "graph" ? 600 : 500,
              }}
              onClick={() => setViewMode("graph")}
            >
              <Network size={13} /> Graph
            </button>
            <button
              className="btn btn-sm"
              style={{
                border: "none",
                background: viewMode === "table" ? "var(--card)" : "transparent",
                fontWeight: viewMode === "table" ? 600 : 500,
              }}
              onClick={() => setViewMode("table")}
            >
              <Table2 size={13} /> Assets
            </button>
          </div>

          {viewMode === "graph" && (
            <>
              <button
                className={`btn btn-sm ${highlightCritical ? "btn-danger" : ""}`}
                title="Highlight shortest paths to Crown Jewels / Critical Vulnerabilities"
                onClick={() => setHighlightCritical((v) => !v)}
              >
                <Flame size={13} /> {lang === "ru" ? "Крит. путь" : "Critical Path"}
              </button>
              <button
                className={`btn btn-sm ${liveSync ? "btn-primary" : ""}`}
                title="Refresh from Neo4j every 10s while preserving dragged positions"
                onClick={() => setLiveSync((v) => !v)}
              >
                <Radio size={13} /> {liveSync ? "Live 10s" : "Live Sync"}
              </button>
              <button className="btn btn-sm" onClick={() => applyLayout(false)}>
                <LayoutGrid size={13} /> {lang === "ru" ? "Выровнять" : "Auto-layout"}
              </button>
            </>
          )}

          <button className="btn btn-sm" title="Export JSON" onClick={exportJson}>
            <Download size={13} /> JSON
          </button>
          <button className="btn btn-sm" title="Copy Neo4j Cypher query" onClick={() => void copyCypher()}>
            <Copy size={13} /> {copiedCypher ? "Copied!" : "Cypher"}
          </button>

          <button className="btn btn-sm" onClick={() => void loadGraph()}>
            <RefreshCw size={13} />
          </button>

          {graph && (
            <span style={{ marginLeft: "auto", fontSize: 12, color: "var(--text-muted)" }}>
              Nodes: <strong>{filtered.nodes.length}</strong> · Edges:{" "}
              <strong>{filtered.edges.length}</strong>
            </span>
          )}
        </div>

        {error && (
          <div
            style={{
              padding: "8px 16px",
              background: "var(--crit-bg)",
              color: "var(--crit-fg)",
              fontSize: 12,
            }}
          >
            {error}
          </div>
        )}

        {/* Graph View (React Flow) vs Assets Table View */}
        {viewMode === "table" ? (
          <div className="page-scroll">
            <div className="table-card">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Kind</th>
                    <th>Asset / Label</th>
                    <th>Layer</th>
                    <th>Severity</th>
                    <th>Details</th>
                  </tr>
                </thead>
                <tbody>
                  {filtered.nodes.map((n) => (
                    <tr
                      key={n.id}
                      style={{ cursor: "pointer" }}
                      onClick={() => setSelectedNode(n)}
                    >
                      <td>
                        <span className="status-pill">{n.kind}</span>
                      </td>
                      <td style={{ fontWeight: 600 }}>{n.label}</td>
                      <td style={{ color: "var(--text-dim)" }}>{n.layer}</td>
                      <td>
                        {n.severity ? (
                          <span className={`status-pill ${n.severity}`}>● {n.severity}</span>
                        ) : (
                          "—"
                        )}
                      </td>
                      <td style={{ fontFamily: "var(--mono)", fontSize: 12, color: "var(--text-muted)" }}>
                        {nodeSubtitle(n)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        ) : (
          <div style={{ flex: 1, minHeight: 0, position: "relative" }}>
            {filtered.nodes.length === 0 ? (
              <div style={{ padding: 48, textAlign: "center", color: "var(--text-muted)" }}>
                {lang === "ru"
                  ? "В графе Neo4j пока нет узлов (включите DEMO в шапке для примера графа атаки)."
                  : "No attack graph nodes recorded in Neo4j yet (toggle DEMO in the top bar for a sample kill chain)."}
              </div>
            ) : (
              <ReactFlow
                nodes={rfNodes}
                edges={rfEdges}
                nodeTypes={NODE_TYPES}
                onNodesChange={onNodesChange}
                onEdgesChange={onEdgesChange}
                onNodeClick={(_ev, node) => setSelectedNode(node.data.graphNode)}
                onPaneClick={() => setSelectedNode(null)}
                nodesDraggable
                nodesConnectable={false}
                panOnDrag
                zoomOnScroll
                minZoom={0.25}
                maxZoom={2}
                fitView
                fitViewOptions={{ padding: 0.22 }}
              >
                <Background
                  variant={BackgroundVariant.Dots}
                  gap={20}
                  size={1.25}
                  color="var(--graph-dot)"
                />

                {/* ARTEX-style Floating Top-Left Legend Panel */}
                <Panel position="top-left">
                  <div
                    style={{
                      background: "var(--card)",
                      border: "1px solid var(--border)",
                      borderRadius: 10,
                      padding: "8px 12px",
                      boxShadow: "var(--shadow-sm)",
                      display: "flex",
                      flexDirection: "column",
                      gap: 6,
                      fontSize: 11.5,
                    }}
                  >
                    <div style={{ display: "flex", flexWrap: "wrap", gap: 10, alignItems: "center" }}>
                      {(
                        [
                          ["Host / Net", "#0ea5e9"],
                          ["Service", "#6366f1"],
                          ["Vulnerability", "#ef4444"],
                          ["Credential", "#f59e0b"],
                          ["AD / Cloud", "#8b5cf6"],
                          ["Finding", "#10b981"],
                        ] as const
                      ).map(([lbl, col]) => (
                        <span key={lbl} style={{ display: "inline-flex", alignItems: "center", gap: 5 }}>
                          <span style={{ width: 10, height: 10, borderRadius: 3, background: col }} />
                          <span>{lbl}</span>
                        </span>
                      ))}
                    </div>
                    <div
                      style={{
                        display: "flex",
                        flexWrap: "wrap",
                        gap: 12,
                        fontSize: 11,
                        color: "var(--text-muted)",
                        borderTop: "1px solid var(--border)",
                        paddingTop: 5,
                      }}
                    >
                      <span>
                        <span style={{ color: "#6366f1", fontWeight: 700 }}>──</span> exposes / runs
                      </span>
                      <span>
                        <span style={{ color: "#f59e0b", fontWeight: 700 }}>──</span> yields / auth
                      </span>
                      <span>
                        <span style={{ color: "#ef4444", fontWeight: 700 }}>──</span> vuln / escalates
                      </span>
                      <span>
                        <span style={{ color: "#10b981", fontWeight: 700 }}>──</span> verified
                      </span>
                    </div>
                  </div>
                </Panel>

                {/* ARTEX-style Bottom-Left Controls (+, -, Fit) */}
                <Controls position="bottom-left" showInteractive={false} />

                {/* ARTEX-style Bottom-Right Interactive MiniMap */}
                <MiniMap
                  position="bottom-right"
                  pannable
                  zoomable
                  nodeColor={(node) => (node.data as { accent?: string })?.accent || "#6366f1"}
                  maskColor="rgba(100, 116, 139, 0.14)"
                />
              </ReactFlow>
            )}
          </div>
        )}
      </div>

      {/* Slide-in Right Node Inspector */}
      {selectedNode && (
        <aside className="opplan-drawer" style={{ width: 320 }}>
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
            <span>{lang === "ru" ? "Инспектор узла" : "Node Inspector"}</span>
            <button className="icon-btn" style={{ width: 26, height: 26 }} onClick={() => setSelectedNode(null)}>
              <X size={14} />
            </button>
          </div>
          <div style={{ padding: 14, overflowY: "auto", flex: 1 }}>
            <div style={{ display: "flex", gap: 6, marginBottom: 8, flexWrap: "wrap" }}>
              <span className="status-pill">{selectedNode.kind}</span>
              <span className="status-pill">{selectedNode.layer}</span>
              {selectedNode.severity && (
                <span className={`status-pill ${selectedNode.severity}`}>
                  ● {selectedNode.severity}
                </span>
              )}
            </div>
            <h3 style={{ margin: "0 0 10px", fontSize: 15, lineHeight: 1.35 }}>
              {selectedNode.label}
            </h3>
            <pre className="pre-code">{JSON.stringify(selectedNode.props, null, 2)}</pre>

            <div style={{ marginTop: 14, fontSize: 12, fontWeight: 600, color: "var(--text-dim)" }}>
              {lang === "ru" ? "Связи узла (нажмите для фокуса):" : "Relationships (click to focus):"}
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
                      style={{
                        justifyContent: "flex-start",
                        textAlign: "left",
                        fontFamily: "var(--mono)",
                        fontSize: 11,
                      }}
                      onClick={() => focusNodeById(otherId)}
                    >
                      {dir} {e.kind} {dir} {other?.label ?? otherId}
                    </button>
                  );
                })}
            </div>
          </div>
        </aside>
      )}
    </div>
  );
}

export function GraphTab(props: Props) {
  return (
    <ReactFlowProvider>
      <GraphCanvasInner {...props} />
    </ReactFlowProvider>
  );
}
