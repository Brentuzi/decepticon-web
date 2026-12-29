import type { IncomingMessage, Server } from "node:http";
import { WebSocketServer, type WebSocket } from "ws";
import { parseCookies, verifySessionToken } from "./auth.js";
import type { AppConfig } from "./config.js";
import type { DemoEngine } from "./demoEngine.js";
import type { SandboxWorkspaceClient } from "./sandboxClient.js";

interface WsClientMsg {
  type: "exec" | "signal" | "select" | "refresh";
  command?: string;
  signal?: "C-c" | "C-d" | "C-l";
  session?: string;
  engagement?: string;
}

export function attachSandboxWebSocket(
  server: Server,
  config: AppConfig,
  sandbox: SandboxWorkspaceClient,
  demo: DemoEngine,
  isDemoMode: () => boolean,
): WebSocketServer {
  const wss = new WebSocketServer({ noServer: true });

  const isAuthorized = (req: IncomingMessage): boolean => {
    if (!config.opPassword) return true;
    const cookies = parseCookies(req.headers.cookie);
    return Boolean(verifySessionToken(cookies["decepticon_web_session"], config.sessionSecret));
  };

  server.on("upgrade", (req, socket, head) => {
    const url = new URL(req.url || "/", `http://${req.headers.host || "localhost"}`);
    if (url.pathname !== "/ws/sandbox") {
      return;
    }
    if (!isAuthorized(req)) {
      socket.write("HTTP/1.1 401 Unauthorized\r\n\r\n");
      socket.destroy();
      return;
    }
    wss.handleUpgrade(req, socket, head, (ws) => {
      wss.emit("connection", ws, req);
    });
  });

  wss.on("connection", (ws: WebSocket, req: IncomingMessage) => {
    const url = new URL(req.url || "/", `http://${req.headers.host || "localhost"}`);
    let activeSession = url.searchParams.get("session") || "main";
    let engagement = url.searchParams.get("engagement") || undefined;
    let lastFrame = "";
    let polling = false;

    const sendFrame = (payload: unknown) => {
      if (ws.readyState === ws.OPEN) {
        ws.send(JSON.stringify(payload));
      }
    };

    const pollOnce = async (force = false) => {
      if (polling || ws.readyState !== ws.OPEN) return;
      polling = true;
      try {
        const output = isDemoMode()
          ? demo.captureTmux(activeSession)
          : await sandbox.captureTmuxPane(activeSession, 200, true);
        if (force || output !== lastFrame) {
          lastFrame = output;
          sendFrame({ type: "frame", session: activeSession, output });
        }
      } catch (err) {
        const msg = `\x1b[31m[Sandbox offline]: ${err instanceof Error ? err.message : String(err)}\x1b[0m`;
        if (force || msg !== lastFrame) {
          lastFrame = msg;
          sendFrame({ type: "frame", session: activeSession, output: msg });
        }
      } finally {
        polling = false;
      }
    };

    void pollOnce(true);
    const timer = setInterval(() => void pollOnce(false), 600);

    ws.on("message", async (raw) => {
      let msg: WsClientMsg;
      try {
        msg = JSON.parse(raw.toString("utf-8")) as WsClientMsg;
      } catch {
        return;
      }

      if (msg.type === "select" && msg.session && /^[a-zA-Z0-9_.:-]+$/.test(msg.session)) {
        activeSession = msg.session;
        if (msg.engagement !== undefined) engagement = msg.engagement || undefined;
        lastFrame = "";
        await pollOnce(true);
        return;
      }

      if (msg.type === "refresh") {
        await pollOnce(true);
        return;
      }

      if (msg.type === "signal" && msg.signal) {
        if (!isDemoMode()) {
          await sandbox.sendTmuxSignal(activeSession, msg.signal).catch(() => {});
        }
        await pollOnce(true);
        return;
      }

      if (msg.type === "exec" && typeof msg.command === "string" && msg.command.trim()) {
        try {
          if (isDemoMode()) {
            demo.execTmux(activeSession, msg.command);
          } else {
            await sandbox.executeTmuxCommand({
              session: activeSession,
              command: msg.command,
              engagement: msg.engagement || engagement,
            });
          }
          await pollOnce(true);
        } catch (err) {
          sendFrame({
            type: "error",
            message: err instanceof Error ? err.message : "Command failed",
          });
        }
      }
    });

    ws.on("close", () => {
      clearInterval(timer);
    });
  });

  return wss;
}
