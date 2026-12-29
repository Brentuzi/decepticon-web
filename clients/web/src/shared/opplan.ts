import type { AgentEvent, ObjectiveItem, OpplanState } from "./types.js";

const OPPLAN_TOOLS = new Set(["list_objectives", "add_objective", "update_objective"]);

/**
 * Parses markdown table output emitted by Decepticon's `list_objectives` tool.
 */
export function parseObjectivesTable(content: string): {
  engagement: string;
  objectives: ObjectiveItem[];
} {
  let engagement = "";
  const headerMatch = content.match(/(?:OPPLAN|Engagement)\s*[:—-]\s*([a-zA-Z0-9_-]+)/i);
  if (headerMatch) {
    engagement = headerMatch[1];
  }

  const objectives: ObjectiveItem[] = [];
  const lines = content.split(/\r?\n/);

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line.startsWith("|")) continue;
    const cols = line
      .split("|")
      .map((c) => c.trim())
      .filter((_, idx, arr) => idx > 0 && idx < arr.length - 1);

    if (cols.length < 3) continue;
    const idMatch = cols[0].match(/OBJ-\d+/i);
    if (!idMatch) continue;

    // Common table format: | ID | Phase | Title | Status | Priority | Owner |
    // or: | ID | Title | Phase | Status | Priority |
    const id = idMatch[0].toUpperCase();
    let title = cols[1] ?? "";
    let phase = cols[2] ?? "";
    let status = (cols[3] ?? "pending").toLowerCase();
    let priority = Number.parseInt(cols[4] ?? "0", 10);
    const owner = cols[5] || undefined;

    const knownPhases = new Set([
      "recon",
      "reconnaissance",
      "discovery",
      "enum",
      "exploitation",
      "exploit",
      "post-exploitation",
      "postexploit",
      "verification",
      "reporting",
      "privilege-escalation",
      "lateral-movement",
    ]);

    if (knownPhases.has(cols[1]?.toLowerCase()) && cols[2]) {
      phase = cols[1];
      title = cols[2];
    }

    if (Number.isNaN(priority)) priority = 0;
    status = status.replace(/[`*]/g, "").trim() || "pending";

    objectives.push({
      id,
      title,
      phase,
      status,
      priority,
      ...(owner ? { owner } : {}),
    });
  }

  return { engagement, objectives };
}

/**
 * Reduces streaming AgentEvents into the live OPPLAN state,
 * mirroring @decepticon/tui `useOpplan`.
 */
export function deriveOpplan(events: AgentEvent[]): OpplanState | null {
  let state = null as OpplanState | null;

  for (const event of events) {
    if (event.type !== "tool_result") continue;
    if (!event.toolName || !OPPLAN_TOOLS.has(event.toolName)) continue;

    const args = event.toolArgs ?? {};
    const prev: OpplanState | null = state;

    switch (event.toolName) {
      case "list_objectives": {
        const parsed = parseObjectivesTable(event.content);
        if (parsed.objectives.length > 0) {
          state = {
            engagement: parsed.engagement || prev?.engagement || "",
            objectives: parsed.objectives,
          };
        }
        break;
      }

      case "add_objective": {
        const title = typeof args.title === "string" ? args.title : undefined;
        const phase = typeof args.phase === "string" ? args.phase : "";
        const priority = typeof args.priority === "number" ? args.priority : 0;
        const owner = typeof args.owner === "string" ? args.owner : undefined;
        if (!title) break;

        const idMatch = event.content.match(/OBJ-\d+/i);
        if (!idMatch) break;
        const id = idMatch[0].toUpperCase();

        const obj: ObjectiveItem = {
          id,
          title,
          phase,
          status: "pending",
          priority,
          ...(owner ? { owner } : {}),
        };

        const engName: string =
          typeof args.engagement_name === "string"
            ? args.engagement_name
            : prev?.engagement ?? "";

        const existing: ObjectiveItem[] = prev?.objectives ?? [];
        const idx = existing.findIndex((o) => o.id === id);
        const nextList: ObjectiveItem[] =
          idx >= 0
            ? [...existing.slice(0, idx), obj, ...existing.slice(idx + 1)]
            : [...existing, obj];

        state = { engagement: engName, objectives: nextList };
        break;
      }

      case "update_objective": {
        if (!prev) break;
        const rawId = typeof args.objective_id === "string" ? args.objective_id.toUpperCase() : "";
        if (!rawId) break;
        const newStatus = typeof args.status === "string" ? args.status.toLowerCase() : undefined;
        const newOwner = typeof args.owner === "string" ? args.owner : undefined;
        if (!newStatus && !newOwner) break;

        state = {
          engagement: prev.engagement,
          objectives: prev.objectives.map((o) =>
            o.id === rawId
              ? {
                  ...o,
                  ...(newStatus ? { status: newStatus } : {}),
                  ...(newOwner ? { owner: newOwner } : {}),
                }
              : o,
          ),
        };
        break;
      }
    }
  }

  return state;
}
