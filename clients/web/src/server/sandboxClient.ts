import fs from "node:fs/promises";
import path from "node:path";
import type {
  EngagementSummary,
  FindingItem,
  RoEDocument,
  ServiceProbe,
  TmuxSessionInfo,
  WorkspaceFileEntry,
} from "../shared/types.js";
import { isValidSlug, machineScopeTargets, validateRoeDocument } from "../shared/roe.js";
import type { AppConfig } from "./config.js";

const PLANNING_DOCS = [
  "threat-profile.json",
  "conops.json",
  "deconfliction.json",
  "contact.json",
  "data-handling.json",
  "abort.json",
  "cleanup.json",
];

export class SandboxWorkspaceClient {
  constructor(private readonly config: AppConfig) {}

  private headers(): Record<string, string> {
    const h: Record<string, string> = {
      "Content-Type": "application/json",
    };
    if (this.config.sandboxToken) {
      h.Authorization = `Bearer ${this.config.sandboxToken}`;
    }
    return h;
  }

  async probeHealth(): Promise<ServiceProbe> {
    const start = Date.now();
    try {
      const res = await fetch(`${this.config.sandboxUrl}/docs`, {
        headers: this.headers(),
        signal: AbortSignal.timeout(3000),
      });
      return {
        ok: res.ok,
        url: this.config.sandboxUrl,
        latencyMs: Date.now() - start,
        detail: res.ok ? "Kali Daemon Online" : `HTTP ${res.status}`,
      };
    } catch (err) {
      return {
        ok: false,
        url: this.config.sandboxUrl,
        latencyMs: Date.now() - start,
        detail: err instanceof Error ? err.message : "Unreachable",
      };
    }
  }

  async executeInSandbox(
    command: string,
    timeoutSec = 10,
  ): Promise<{ output: string; exitCode: number | null }> {
    const res = await fetch(`${this.config.sandboxUrl}/execute`, {
      method: "POST",
      headers: this.headers(),
      body: JSON.stringify({ command, timeout: timeoutSec }),
      signal: AbortSignal.timeout((timeoutSec + 3) * 1000),
    });
    if (!res.ok) {
      const txt = await res.text().catch(() => "");
      throw new Error(`Sandbox /execute HTTP ${res.status}: ${txt}`);
    }
    const body = (await res.json()) as { output?: string; exit_code?: number | null };
    return {
      output: body.output ?? "",
      exitCode: body.exit_code ?? null,
    };
  }

  async listTmuxSessions(): Promise<TmuxSessionInfo[]> {
    const { output, exitCode } = await this.executeInSandbox(
      `tmux list-sessions -F "#{session_name}|#{session_windows}|#{session_attached}|#{session_created}" 2>/dev/null || true`,
      5,
    );
    if (exitCode !== 0 && !output.trim()) return [];
    const sessions: TmuxSessionInfo[] = [];
    for (const line of output.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || !trimmed.includes("|")) continue;
      const [name, winStr, attStr, createdEpoch] = trimmed.split("|");
      if (!name) continue;
      const createdNum = Number.parseInt(createdEpoch ?? "", 10);
      sessions.push({
        name,
        windows: Number.parseInt(winStr ?? "1", 10) || 1,
        attached: attStr === "1",
        created: !Number.isNaN(createdNum)
          ? new Date(createdNum * 1000).toISOString()
          : undefined,
      });
    }
    return sessions;
  }

  async captureTmuxPane(sessionName = "main", lines = 180): Promise<string> {
    if (!/^[a-zA-Z0-9_.:-]+$/.test(sessionName)) {
      throw new Error("Invalid tmux session name.");
    }
    const safeLines = Math.min(Math.max(lines, 20), 1000);
    const { output } = await this.executeInSandbox(
      `tmux capture-pane -pt "${sessionName}" -S -${safeLines} 2>&1 || echo "[tmux session '${sessionName}' is not active]"`,
      6,
    );
    return output;
  }

  async executeTmuxCommand(params: {
    session: string;
    command: string;
    isInput?: boolean;
    engagement?: string;
  }): Promise<{ output: string; background?: boolean }> {
    if (!/^[a-zA-Z0-9_.:-]+$/.test(params.session)) {
      throw new Error("Invalid tmux session name.");
    }
    const workspacePath = params.engagement
      ? `${this.config.containerWorkspaceRoot}/${params.engagement}`
      : this.config.containerWorkspaceRoot;

    const res = await fetch(`${this.config.sandboxUrl}/execute_tmux`, {
      method: "POST",
      headers: this.headers(),
      body: JSON.stringify({
        session: params.session,
        command: params.command,
        is_input: Boolean(params.isInput),
        timeout: 15,
        workspace_path: workspacePath,
      }),
      signal: AbortSignal.timeout(20000),
    });
    if (!res.ok) {
      const txt = await res.text().catch(() => "");
      throw new Error(`Sandbox /execute_tmux HTTP ${res.status}: ${txt}`);
    }
    return (await res.json()) as { output: string; background?: boolean };
  }

  async killTmuxSession(session: string, engagement?: string): Promise<void> {
    if (!/^[a-zA-Z0-9_.:-]+$/.test(session)) {
      throw new Error("Invalid tmux session name.");
    }
    const workspacePath = engagement
      ? `${this.config.containerWorkspaceRoot}/${engagement}`
      : this.config.containerWorkspaceRoot;

    const res = await fetch(`${this.config.sandboxUrl}/kill_session`, {
      method: "POST",
      headers: this.headers(),
      body: JSON.stringify({ session, workspace_path: workspacePath }),
      signal: AbortSignal.timeout(6000),
    });
    if (!res.ok) {
      const txt = await res.text().catch(() => "");
      throw new Error(`Sandbox /kill_session HTTP ${res.status}: ${txt}`);
    }
  }

  // ── Host Workspace & RoE Provisioning ─────────────────────────

  private resolveEngagementHostDir(slug: string): string {
    if (!isValidSlug(slug)) {
      throw new Error(`Invalid engagement slug: "${slug}"`);
    }
    const root = path.resolve(this.config.hostWorkspaceRoot);
    const target = path.resolve(root, slug);
    if (!target.startsWith(root + path.sep) && target !== root) {
      throw new Error("Workspace path traversal rejected.");
    }
    return target;
  }

  private resolveSafeSubpath(slug: string, relPath = ""): string {
    const base = this.resolveEngagementHostDir(slug);
    const normalizedRel = relPath.replace(/^[/\\]+/, "");
    const resolved = path.resolve(base, normalizedRel);
    if (resolved !== base && !resolved.startsWith(base + path.sep)) {
      throw new Error("File path traversal rejected.");
    }
    return resolved;
  }

  async listEngagements(): Promise<EngagementSummary[]> {
    const root = path.resolve(this.config.hostWorkspaceRoot);
    try {
      await fs.mkdir(root, { recursive: true });
    } catch {
      return [];
    }

    const entries = await fs.readdir(root, { withFileTypes: true }).catch(() => []);
    const summaries: EngagementSummary[] = [];

    for (const entry of entries) {
      if (!entry.isDirectory() || entry.isSymbolicLink()) continue;
      if (!isValidSlug(entry.name)) continue;

      const slug = entry.name;
      const engDir = path.join(root, slug);
      const roePath = path.join(engDir, "plan", "roe.json");
      let roe: RoEDocument | null = null;
      let hasRoe = false;

      try {
        const stat = await fs.lstat(roePath);
        if (stat.isFile() && !stat.isSymbolicLink()) {
          const raw = await fs.readFile(roePath, "utf-8");
          roe = JSON.parse(raw) as RoEDocument;
          hasRoe = true;
        }
      } catch {
        // Missing or unreadable roe.json
      }

      const planDir = path.join(engDir, "plan");
      const planFiles: string[] = await fs.readdir(planDir).catch((): string[] => []);
      const planningDocs = PLANNING_DOCS.filter((d) => planFiles.includes(d));

      const findingsDir = path.join(engDir, "findings");
      const findingFiles: string[] = await fs.readdir(findingsDir).catch((): string[] => []);
      const findingsCount = findingFiles.filter((f) => f.endsWith(".md")).length;

      summaries.push({
        slug,
        workspacePath: `${this.config.containerWorkspaceRoot}/${slug}`,
        hasRoe,
        roe,
        targets: roe ? machineScopeTargets(roe) : [],
        planningDocs,
        findingsCount,
      });
    }

    return summaries.sort((a, b) => a.slug.localeCompare(b.slug));
  }

  /**
   * Create-only provisioning of `plan/roe.json` for an engagement workspace,
   * preserving Decepticon's operator scope immutability rule and syncing to
   * the sandbox container if reachable.
   */
  async provisionEngagementRoe(roe: RoEDocument): Promise<EngagementSummary> {
    const check = validateRoeDocument(roe);
    if (!check.valid) {
      throw new Error(`Invalid RoE document: ${check.errors.join(" ")}`);
    }

    const slug = roe.engagement_name.trim();
    const engDir = this.resolveEngagementHostDir(slug);
    const planDir = path.join(engDir, "plan");
    const findingsDir = path.join(engDir, "findings");
    const reportDir = path.join(engDir, "report");

    await fs.mkdir(planDir, { recursive: true });
    await fs.mkdir(findingsDir, { recursive: true });
    await fs.mkdir(reportDir, { recursive: true });

    const planStat = await fs.lstat(planDir);
    if (!planStat.isDirectory() || planStat.isSymbolicLink()) {
      throw new Error("Refusing symlinked or non-directory plan path.");
    }

    const roePath = path.join(planDir, "roe.json");
    const existing = await fs.lstat(roePath).catch(() => null);
    if (existing) {
      throw new Error(
        `plan/roe.json already exists for engagement "${slug}". Create a new engagement slug rather than overwriting an active scope.`,
      );
    }

    const serialized = JSON.stringify(roe, null, 2) + "\n";
    await fs.writeFile(roePath, serialized, { encoding: "utf-8", flag: "wx" });

    // Best-effort upload to sandbox daemon when online (for remote/unmounted sandboxes)
    try {
      const containerRoePath = `${this.config.containerWorkspaceRoot}/${slug}/plan/roe.json`;
      await fetch(`${this.config.sandboxUrl}/upload_files`, {
        method: "POST",
        headers: this.headers(),
        body: JSON.stringify({
          files: [
            {
              path: containerRoePath,
              data_b64: Buffer.from(serialized, "utf-8").toString("base64"),
            },
          ],
        }),
        signal: AbortSignal.timeout(4000),
      });
    } catch {
      // Host bind-mount already handles local Docker setups
    }

    const all = await this.listEngagements();
    const created = all.find((e) => e.slug === slug);
    if (!created) {
      throw new Error("Engagement created, but summary lookup failed.");
    }
    return created;
  }

  async listFiles(slug: string, relDir = ""): Promise<WorkspaceFileEntry[]> {
    const dirPath = this.resolveSafeSubpath(slug, relDir);
    const items = await fs.readdir(dirPath, { withFileTypes: true }).catch(() => []);
    const result: WorkspaceFileEntry[] = [];

    for (const item of items) {
      if (item.isSymbolicLink()) continue;
      const itemRel = relDir ? `${relDir.replace(/\\/g, "/")}/${item.name}` : item.name;
      const full = path.join(dirPath, item.name);
      const st = await fs.stat(full).catch(() => null);
      result.push({
        path: itemRel,
        name: item.name,
        type: item.isDirectory() ? "dir" : "file",
        size: item.isFile() ? st?.size : undefined,
        updatedAt: st?.mtime ? st.mtime.toISOString() : undefined,
      });
    }

    return result.sort((a, b) => {
      if (a.type !== b.type) return a.type === "dir" ? -1 : 1;
      return a.name.localeCompare(b.name);
    });
  }

  async readFile(slug: string, relFile: string): Promise<{ path: string; content: string }> {
    const full = this.resolveSafeSubpath(slug, relFile);
    const st = await fs.lstat(full);
    if (st.isSymbolicLink() || !st.isFile()) {
      throw new Error("Requested path is not a regular file.");
    }
    if (st.size > 2 * 1024 * 1024) {
      throw new Error("File exceeds 2 MB preview limit.");
    }
    const content = await fs.readFile(full, "utf-8");
    return { path: relFile, content };
  }

  async listFindings(slug?: string): Promise<FindingItem[]> {
    const engagements = await this.listEngagements();
    const targetEngs = slug ? engagements.filter((e) => e.slug === slug) : engagements;
    const findings: FindingItem[] = [];

    for (const eng of targetEngs) {
      const files = await this.listFiles(eng.slug, "findings").catch(() => []);
      for (const f of files) {
        if (f.type !== "file" || !f.name.endsWith(".md")) continue;
        const read = await this.readFile(eng.slug, f.path).catch(() => null);
        if (!read) continue;
        const content = read.content;
        const titleMatch = content.match(/^#\s+(.+)$/m);
        const sevMatch = content.match(/Severity\**\s*:\s*\**(CRITICAL|HIGH|MEDIUM|LOW|INFO)/i);
        const assetMatch = content.match(/(?:Affected Asset|Asset|Target)\**\s*:\s*\**`?([^`\n]+)`?/i);
        const verified = /Verified|Confirmed/i.test(content);
        const summaryLine =
          content
            .split(/\r?\n/)
            .find((l) => l.trim() && !l.startsWith("#") && !l.startsWith("-") && !l.startsWith("```")) ??
          "";

        const rawSev = (sevMatch?.[1] ?? "medium").toLowerCase();
        const severity: FindingItem["severity"] =
          rawSev === "critical" || rawSev === "high" || rawSev === "medium" || rawSev === "low" || rawSev === "info"
            ? rawSev
            : "medium";

        findings.push({
          id: f.name.replace(/\.md$/i, ""),
          title: titleMatch?.[1]?.trim() || f.name,
          summary: summaryLine.slice(0, 160),
          severity,
          asset: assetMatch?.[1]?.trim() || eng.targets[0] || eng.slug,
          status: verified ? "confirmed" : "pending",
          engagement: eng.slug,
          filePath: f.path,
          updatedAt: f.updatedAt || new Date().toISOString(),
          content,
        });
      }
    }

    const rank: Record<FindingItem["severity"], number> = {
      critical: 0,
      high: 1,
      medium: 2,
      low: 3,
      info: 4,
    };
    return findings.sort((a, b) => rank[a.severity] - rank[b.severity]);
  }
}
