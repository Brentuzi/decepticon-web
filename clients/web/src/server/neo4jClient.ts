import type {
  AttackGraphData,
  GraphEdge,
  GraphNode,
  NodeLayer,
  ServiceProbe,
} from "../shared/types.js";
import type { AppConfig } from "./config.js";

/**
 * Exact canonical NodeKind labels from `decepticon_core.types.kg`.
 * Filtering explicitly by these labels avoids mixing Skillogy catalog records
 * stored in the same Neo4j instance.
 */
export const DECEPTICON_NODE_LABELS = [
  "Host",
  "Network",
  "Domain",
  "Service",
  "URL",
  "CloudResource",
  "Container",
  "Technology",
  "User",
  "Group",
  "Credential",
  "Secret",
  "Session",
  "Vulnerability",
  "CVE",
  "Misconfiguration",
  "Weakness",
  "Repository",
  "SourceFile",
  "CodeLocation",
  "Contract",
  "Function",
  "StateVar",
  "Technique",
  "Entrypoint",
  "CrownJewel",
  "AttackPath",
  "Finding",
  "Candidate",
  "Hypothesis",
  "Patch",
  "DetectionFired",
  "DefenseAction",
  "ADUser",
  "ADComputer",
  "ADGroup",
  "ADDomain",
  "ADGPO",
  "ADOU",
  "ADCertTemplate",
  "ADEnterpriseCA",
] as const;

const KIND_TO_LAYER: Record<string, NodeLayer> = {
  Host: "infrastructure",
  Network: "infrastructure",
  Domain: "infrastructure",
  Service: "infrastructure",
  URL: "infrastructure",
  CloudResource: "infrastructure",
  Container: "infrastructure",
  Technology: "infrastructure",
  User: "identity",
  Group: "identity",
  Credential: "identity",
  Secret: "identity",
  Session: "identity",
  Vulnerability: "vulnerability",
  CVE: "vulnerability",
  Misconfiguration: "vulnerability",
  Weakness: "vulnerability",
  Repository: "code",
  SourceFile: "code",
  CodeLocation: "code",
  Contract: "code",
  Function: "code",
  StateVar: "code",
  Technique: "progression",
  Entrypoint: "progression",
  CrownJewel: "progression",
  AttackPath: "progression",
  Finding: "progression",
  Candidate: "analysis",
  Hypothesis: "analysis",
  Patch: "analysis",
  DetectionFired: "defense",
  DefenseAction: "defense",
};

export function classifyNodeLayer(kind: string): NodeLayer {
  if (kind.startsWith("AD")) return "ad";
  return KIND_TO_LAYER[kind] ?? "infrastructure";
}

export function normalizeSeverity(
  raw: unknown,
): GraphNode["severity"] | undefined {
  if (typeof raw !== "string") return undefined;
  const s = raw.trim().toLowerCase();
  if (s === "critical" || s === "high" || s === "medium" || s === "low" || s === "info") {
    return s;
  }
  return undefined;
}

export function summarizeAttackGraph(
  nodes: GraphNode[],
  edges: GraphEdge[],
): AttackGraphData {
  const byKind: Record<string, number> = {};
  const bySeverity: Record<string, number> = {};

  for (const n of nodes) {
    byKind[n.kind] = (byKind[n.kind] ?? 0) + 1;
    if (n.severity) {
      bySeverity[n.severity] = (bySeverity[n.severity] ?? 0) + 1;
    }
  }

  return {
    nodes,
    edges,
    stats: {
      totalNodes: nodes.length,
      totalEdges: edges.length,
      byKind,
      bySeverity,
    },
  };
}

export class Neo4jGraphClient {
  constructor(private readonly config: AppConfig) {}

  private authHeader(): string | undefined {
    if (!this.config.neo4jPassword) return undefined;
    const creds = Buffer.from(
      `${this.config.neo4jUser}:${this.config.neo4jPassword}`,
      "utf-8",
    ).toString("base64");
    return `Basic ${creds}`;
  }

  async probeHealth(): Promise<ServiceProbe> {
    const start = Date.now();
    try {
      const res = await fetch(`${this.config.neo4jHttpUrl}/`, {
        signal: AbortSignal.timeout(3000),
      });
      return {
        ok: res.ok,
        url: this.config.neo4jHttpUrl,
        latencyMs: Date.now() - start,
        detail: res.ok ? "Neo4j HTTP Ready" : `HTTP ${res.status}`,
      };
    } catch (err) {
      return {
        ok: false,
        url: this.config.neo4jHttpUrl,
        latencyMs: Date.now() - start,
        detail: err instanceof Error ? err.message : "Unreachable",
      };
    }
  }

  async fetchAttackGraph(engagement?: string, limit = 300): Promise<AttackGraphData> {
    const headers: Record<string, string> = {
      "Content-Type": "application/json",
      Accept: "application/json",
    };
    const auth = this.authHeader();
    if (auth) headers.Authorization = auth;

    const endpoint = `${this.config.neo4jHttpUrl}/db/${encodeURIComponent(
      this.config.neo4jDatabase,
    )}/tx/commit`;

    const nodeCypher = `
      MATCH (n)
      WHERE any(lbl IN labels(n) WHERE lbl IN $allowedLabels)
        AND ($engagement = '' OR coalesce(n.engagement, n.partition, '') = '' OR n.engagement = $engagement OR n.partition = $engagement)
      RETURN coalesce(n.id, elementId(n)) AS id, labels(n) AS labels, properties(n) AS props
      LIMIT $limit
    `;

    const edgeCypher = `
      MATCH (a)-[r]->(b)
      WHERE any(lbl IN labels(a) WHERE lbl IN $allowedLabels)
        AND any(lbl IN labels(b) WHERE lbl IN $allowedLabels)
      RETURN coalesce(r.id, elementId(r)) AS id,
             coalesce(a.id, elementId(a)) AS src,
             coalesce(b.id, elementId(b)) AS dst,
             type(r) AS kind,
             properties(r) AS props
      LIMIT $edgeLimit
    `;

    const res = await fetch(endpoint, {
      method: "POST",
      headers,
      body: JSON.stringify({
        statements: [
          {
            statement: nodeCypher,
            parameters: {
              allowedLabels: DECEPTICON_NODE_LABELS,
              engagement: engagement ?? "",
              limit,
            },
          },
          {
            statement: edgeCypher,
            parameters: {
              allowedLabels: DECEPTICON_NODE_LABELS,
              edgeLimit: limit * 2,
            },
          },
        ],
      }),
      signal: AbortSignal.timeout(6000),
    });

    if (!res.ok) {
      const txt = await res.text().catch(() => "");
      throw new Error(`Neo4j HTTP ${res.status}: ${txt || res.statusText}`);
    }

    const body = (await res.json()) as {
      results?: Array<{ data?: Array<{ row?: unknown[] }> }>;
      errors?: Array<{ message?: string }>;
    };

    if (body.errors && body.errors.length > 0) {
      throw new Error(body.errors.map((e) => e.message).join("; "));
    }

    const allowedSet = new Set<string>(DECEPTICON_NODE_LABELS);
    const nodeRows = body.results?.[0]?.data ?? [];
    const edgeRows = body.results?.[1]?.data ?? [];

    const nodes: GraphNode[] = [];
    const nodeIds = new Set<string>();

    for (const item of nodeRows) {
      const row = item.row ?? [];
      const id = String(row[0] ?? "");
      const labels = Array.isArray(row[1]) ? (row[1] as string[]) : [];
      const props = (typeof row[2] === "object" && row[2] !== null ? row[2] : {}) as Record<
        string,
        unknown
      >;
      if (!id || nodeIds.has(id)) continue;

      const kind = labels.find((l) => allowedSet.has(l)) || String(props.kind || labels[0] || "Host");
      const label = String(
        props.label || props.name || props.hostname || props.ip || props.url || props.title || id,
      );
      const severity = normalizeSeverity(props.severity);

      nodeIds.add(id);
      nodes.push({
        id,
        kind,
        layer: classifyNodeLayer(kind),
        label,
        ...(severity ? { severity } : {}),
        props,
      });
    }

    const edges: GraphEdge[] = [];
    for (const item of edgeRows) {
      const row = item.row ?? [];
      const id = String(row[0] ?? "");
      const src = String(row[1] ?? "");
      const dst = String(row[2] ?? "");
      const kind = String(row[3] ?? "RELATES_TO");
      const props = (typeof row[4] === "object" && row[4] !== null ? row[4] : {}) as Record<
        string,
        unknown
      >;
      if (!src || !dst || !nodeIds.has(src) || !nodeIds.has(dst)) continue;
      edges.push({
        id: id || `${src}-${kind}-${dst}`,
        src,
        dst,
        kind,
        weight: typeof props.weight === "number" ? props.weight : undefined,
        props,
      });
    }

    return summarizeAttackGraph(nodes, edges);
  }
}
