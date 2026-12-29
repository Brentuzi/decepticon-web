export type EngagementType =
  | "external"
  | "internal"
  | "hybrid"
  | "assumed-breach"
  | "physical";

export interface ScopeEntry {
  target: string;
  type: "ip-range" | "domain" | "host" | "url" | "cidr" | "repository" | string;
  notes?: string;
}

export interface RoEDocument {
  engagement_name: string;
  client: string;
  start_date: string;
  end_date: string;
  engagement_type: EngagementType;
  testing_window: string;
  in_scope: ScopeEntry[];
  out_of_scope: ScopeEntry[];
  authorization_reference: string;
  machine_enforcement: {
    in_scope: string[];
    out_of_scope?: string[];
  };
}

export interface EngagementSummary {
  slug: string;
  workspacePath: string;
  hasRoe: boolean;
  roe?: RoEDocument | null;
  targets: string[];
  planningDocs: string[];
  findingsCount: number;
}

export type AgentEventType =
  | "user"
  | "ai_message"
  | "delegate"
  | "subagent_start"
  | "subagent_end"
  | "tool_call"
  | "tool_result"
  | "bash_result"
  | "background_complete"
  | "ask_user_question"
  | "ask_user_answer"
  | "budget"
  | "system"
  | "error";

export interface AskUserOption {
  label: string;
  description: string;
}

export interface ActiveQuestion {
  sourceId: string;
  question: string;
  header: string;
  options: AskUserOption[];
  multiSelect: boolean;
  allowOther: boolean;
}

export interface AgentEvent {
  id: string;
  type: AgentEventType;
  content: string;
  timestamp: number;
  subagent?: string;
  sessionId?: string;
  toolName?: string;
  toolArgs?: Record<string, unknown>;
  status?: "success" | "error" | "running";
  session?: string;
  command?: string;
  exitCode?: number | null;
  elapsed?: number;
  question?: ActiveQuestion;
  budget?: {
    spent: number;
    cap: number;
    pct: number;
  };
}

export interface ObjectiveItem {
  id: string;
  title: string;
  phase: string;
  status: string;
  priority: number;
  owner?: string;
}

export interface OpplanState {
  engagement: string;
  objectives: ObjectiveItem[];
}

export interface ServiceProbe {
  ok: boolean;
  url: string;
  latencyMs?: number;
  detail?: string;
}

export interface SystemHealth {
  demoMode: boolean;
  runtime: ServiceProbe;
  sandbox: ServiceProbe;
  neo4j: ServiceProbe;
  litellm: ServiceProbe;
}

export interface AssistantInfo {
  assistantId: string;
  graphId: string;
  name: string;
  role: "orchestrator" | "planner" | "research" | "blue" | "specialist";
  description: string;
}

export interface BundleInfo {
  name: string;
  enabled: boolean;
  graphs: string[];
}

export interface ThreadSummary {
  threadId: string;
  assistantId: string;
  engagement?: string;
  title: string;
  updatedAt: string;
  status?: string;
}

export type NodeLayer =
  | "infrastructure"
  | "identity"
  | "vulnerability"
  | "progression"
  | "code"
  | "ad"
  | "defense"
  | "analysis";

export interface GraphNode {
  id: string;
  kind: string;
  layer: NodeLayer;
  label: string;
  severity?: "critical" | "high" | "medium" | "low" | "info";
  props: Record<string, unknown>;
}

export interface GraphEdge {
  id: string;
  src: string;
  dst: string;
  kind: string;
  weight?: number;
  props?: Record<string, unknown>;
}

export interface AttackGraphData {
  nodes: GraphNode[];
  edges: GraphEdge[];
  stats: {
    totalNodes: number;
    totalEdges: number;
    byKind: Record<string, number>;
    bySeverity: Record<string, number>;
  };
}

export interface TmuxSessionInfo {
  name: string;
  windows: number;
  attached: boolean;
  created?: string;
}

export interface WorkspaceFileEntry {
  path: string;
  name: string;
  type: "file" | "dir";
  size?: number;
  updatedAt?: string;
}

export interface FindingItem {
  id: string;
  title: string;
  summary: string;
  severity: "critical" | "high" | "medium" | "low" | "info";
  asset: string;
  status: "confirmed" | "pending";
  engagement: string;
  filePath: string;
  updatedAt: string;
  content: string;
}

export type LLMProviderPreset =
  | "anthropic"
  | "openai"
  | "gemini"
  | "openrouter"
  | "deepseek"
  | "xai"
  | "mistral"
  | "groq"
  | "nvidia"
  | "openai-compat"
  | "ollama";

export type ReasoningEffort = "auto" | "low" | "medium" | "high" | "max";

export interface LLMProfileItem {
  id: string;
  name: string;
  provider: LLMProviderPreset;
  model: string;
  baseUrl?: string;
  effort: ReasoningEffort;
  timeoutSec: number;
  priority: number;
  active: boolean;
  hasKey: boolean;
  apiKeyHint: string;
  health: "healthy" | "error" | "no_key" | "untested";
  lastError?: string;
  lastLatencyMs?: number;
  updatedAt: string;
}
