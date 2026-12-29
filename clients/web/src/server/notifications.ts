import fs from "node:fs/promises";
import path from "node:path";
import type { AppConfig } from "./config.js";
import { maskSecret } from "./credentialsStore.js";

export interface NotificationSettings {
  enabled: boolean;
  telegramBotToken: string;
  telegramChatId: string;
  discordWebhookUrl: string;
  events: {
    onQuestion: boolean;
    onBudget: boolean;
    onRunDone: boolean;
    onError: boolean;
  };
}

export interface PublicNotificationSettings {
  enabled: boolean;
  telegramConfigured: boolean;
  telegramTokenHint: string;
  telegramChatId: string;
  discordConfigured: boolean;
  discordUrlHint: string;
  events: NotificationSettings["events"];
}

const DEFAULT_SETTINGS: NotificationSettings = {
  enabled: false,
  telegramBotToken: "",
  telegramChatId: "",
  discordWebhookUrl: "",
  events: {
    onQuestion: true,
    onBudget: true,
    onRunDone: true,
    onError: true,
  },
};

export class NotificationService {
  constructor(private readonly config: AppConfig) {}

  private filePath(): string {
    return path.join(path.dirname(this.config.decepticonEnvFile), "web-notifications.json");
  }

  private async readSettings(): Promise<NotificationSettings> {
    try {
      const raw = await fs.readFile(this.filePath(), "utf-8");
      const parsed = JSON.parse(raw) as Partial<NotificationSettings>;
      return {
        ...DEFAULT_SETTINGS,
        ...parsed,
        events: { ...DEFAULT_SETTINGS.events, ...(parsed.events ?? {}) },
      };
    } catch {
      return { ...DEFAULT_SETTINGS, events: { ...DEFAULT_SETTINGS.events } };
    }
  }

  async getPublicSettings(): Promise<PublicNotificationSettings> {
    const s = await this.readSettings();
    return {
      enabled: s.enabled,
      telegramConfigured: Boolean(s.telegramBotToken && s.telegramChatId),
      telegramTokenHint: s.telegramBotToken ? maskSecret(s.telegramBotToken) : "",
      telegramChatId: s.telegramChatId,
      discordConfigured: Boolean(s.discordWebhookUrl),
      discordUrlHint: s.discordWebhookUrl ? maskSecret(s.discordWebhookUrl) : "",
      events: s.events,
    };
  }

  async updateSettings(patch: {
    enabled?: boolean;
    telegramBotToken?: string | null;
    telegramChatId?: string;
    discordWebhookUrl?: string | null;
    events?: Partial<NotificationSettings["events"]>;
  }): Promise<PublicNotificationSettings> {
    const cur = await this.readSettings();
    if (patch.enabled !== undefined) cur.enabled = Boolean(patch.enabled);
    if (patch.telegramBotToken === null) cur.telegramBotToken = "";
    else if (typeof patch.telegramBotToken === "string" && patch.telegramBotToken.trim()) {
      cur.telegramBotToken = patch.telegramBotToken.trim();
    }
    if (patch.telegramChatId !== undefined) cur.telegramChatId = patch.telegramChatId.trim();

    if (patch.discordWebhookUrl === null) cur.discordWebhookUrl = "";
    else if (typeof patch.discordWebhookUrl === "string" && patch.discordWebhookUrl.trim()) {
      const u = patch.discordWebhookUrl.trim();
      if (!/^https:\/\/(discord\.com|discordapp\.com)\/api\/webhooks\//i.test(u)) {
        throw new Error("Discord webhook URL must start with https://discord.com/api/webhooks/");
      }
      cur.discordWebhookUrl = u;
    }

    if (patch.events) {
      cur.events = { ...cur.events, ...patch.events };
    }

    const file = this.filePath();
    await fs.mkdir(path.dirname(file), { recursive: true });
    await fs.writeFile(file, JSON.stringify(cur, null, 2) + "\n", {
      encoding: "utf-8",
      mode: 0o600,
    });
    await fs.chmod(file, 0o600).catch(() => {});
    return this.getPublicSettings();
  }

  private async dispatch(title: string, body: string, force = false): Promise<{
    telegram?: { ok: boolean; detail: string };
    discord?: { ok: boolean; detail: string };
  }> {
    const s = await this.readSettings();
    if (!force && !s.enabled) return {};

    const results: {
      telegram?: { ok: boolean; detail: string };
      discord?: { ok: boolean; detail: string };
    } = {};

    const text = `[Decepticon] ${title}\n${body}`.slice(0, 3500);

    if (s.telegramBotToken && s.telegramChatId) {
      try {
        const res = await fetch(
          `https://api.telegram.org/bot${encodeURIComponent(s.telegramBotToken)}/sendMessage`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ chat_id: s.telegramChatId, text }),
            signal: AbortSignal.timeout(5000),
          },
        );
        results.telegram = {
          ok: res.ok,
          detail: res.ok ? "Sent" : `HTTP ${res.status}`,
        };
      } catch (err) {
        results.telegram = {
          ok: false,
          detail: err instanceof Error ? err.message : "Network error",
        };
      }
    }

    if (s.discordWebhookUrl) {
      try {
        const res = await fetch(s.discordWebhookUrl, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            username: "Decepticon Operator",
            content: `**${title}**\n${body}`.slice(0, 1900),
          }),
          signal: AbortSignal.timeout(5000),
        });
        results.discord = {
          ok: res.ok,
          detail: res.ok ? "Sent" : `HTTP ${res.status}`,
        };
      } catch (err) {
        results.discord = {
          ok: false,
          detail: err instanceof Error ? err.message : "Network error",
        };
      }
    }

    return results;
  }

  async sendTest(): Promise<{
    ok: boolean;
    channels: {
      telegram?: { ok: boolean; detail: string };
      discord?: { ok: boolean; detail: string };
    };
  }> {
    const channels = await this.dispatch(
      "Test Alert",
      "Decepticon Web Console notifications are configured and working.",
      true,
    );
    const anyOk = Boolean(channels.telegram?.ok || channels.discord?.ok);
    return { ok: anyOk, channels };
  }

  notifyEvent(
    kind: keyof NotificationSettings["events"],
    title: string,
    body: string,
  ): void {
    void this.readSettings()
      .then((s) => {
        if (!s.enabled || !s.events[kind]) return;
        return this.dispatch(title, body, false);
      })
      .catch(() => {});
  }
}
