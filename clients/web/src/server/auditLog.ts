import fs from "node:fs/promises";
import path from "node:path";
import type { AppConfig } from "./config.js";

export interface AuditEntry {
  ts: string;
  actor: string;
  action: string;
  target?: string;
  status: "ok" | "error";
  detail?: string;
}

const MAX_AUDIT_LINES = 2000;

export class AuditLogger {
  constructor(private readonly config: AppConfig) {}

  private filePath(): string {
    return path.join(path.dirname(this.config.decepticonEnvFile), "web-audit.jsonl");
  }

  async record(entry: Omit<AuditEntry, "ts">): Promise<void> {
    const full: AuditEntry = {
      ts: new Date().toISOString(),
      ...entry,
      detail: entry.detail ? entry.detail.slice(0, 240) : undefined,
    };
    const file = this.filePath();
    try {
      await fs.mkdir(path.dirname(file), { recursive: true });
      await fs.appendFile(file, JSON.stringify(full) + "\n", {
        encoding: "utf-8",
        mode: 0o600,
      });
    } catch {
      // Non-fatal
    }
  }

  async list(limit = 150, actionFilter?: string): Promise<AuditEntry[]> {
    try {
      const raw = await fs.readFile(this.filePath(), "utf-8");
      const lines = raw.trim().split(/\r?\n/).filter(Boolean);

      // Trim file if it grows significantly past cap
      if (lines.length > MAX_AUDIT_LINES + 250) {
        const trimmed = lines.slice(-MAX_AUDIT_LINES).join("\n") + "\n";
        await fs.writeFile(this.filePath(), trimmed, { encoding: "utf-8", mode: 0o600 }).catch(() => {});
      }

      const parsed: AuditEntry[] = [];
      for (let i = lines.length - 1; i >= 0 && parsed.length < limit; i--) {
        try {
          const item = JSON.parse(lines[i]) as AuditEntry;
          if (actionFilter && !item.action.toLowerCase().includes(actionFilter.toLowerCase())) {
            continue;
          }
          parsed.push(item);
        } catch {
          // skip malformed line
        }
      }
      return parsed;
    } catch {
      return [];
    }
  }
}
