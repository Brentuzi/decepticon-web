import crypto from "node:crypto";
import type { NextFunction, Request, Response } from "express";
import type { AppConfig } from "./config.js";

const COOKIE_NAME = "decepticon_web_session";

interface SessionPayload {
  sub: string;
  exp: number;
}

function safeEqual(a: string, b: string): boolean {
  const hashA = crypto.createHash("sha256").update(a).digest();
  const hashB = crypto.createHash("sha256").update(b).digest();
  return crypto.timingSafeEqual(hashA, hashB) && a.length === b.length;
}

export function signSessionToken(user: string, secret: string, ttlHours: number): string {
  const payload: SessionPayload = {
    sub: user,
    exp: Date.now() + ttlHours * 3600 * 1000,
  };
  const encoded = Buffer.from(JSON.stringify(payload), "utf-8").toString("base64url");
  const sig = crypto.createHmac("sha256", secret).update(encoded).digest("base64url");
  return `${encoded}.${sig}`;
}

export function verifySessionToken(token: string | undefined, secret: string): SessionPayload | null {
  if (!token || !token.includes(".")) return null;
  const [encoded, sig] = token.split(".", 2);
  if (!encoded || !sig) return null;

  const expected = crypto.createHmac("sha256", secret).update(encoded).digest("base64url");
  if (!safeEqual(sig, expected)) return null;

  try {
    const parsed = JSON.parse(Buffer.from(encoded, "base64url").toString("utf-8")) as SessionPayload;
    if (typeof parsed.sub !== "string" || typeof parsed.exp !== "number") return null;
    if (Date.now() > parsed.exp) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function parseCookies(cookieHeader: string | undefined): Record<string, string> {
  if (!cookieHeader) return {};
  const result: Record<string, string> = {};
  for (const part of cookieHeader.split(";")) {
    const eq = part.indexOf("=");
    if (eq === -1) continue;
    const key = part.slice(0, eq).trim();
    const val = part.slice(eq + 1).trim();
    if (key) result[key] = decodeURIComponent(val);
  }
  return result;
}

export function createAuthHandlers(config: AppConfig) {
  const loginAttempts = new Map<string, { count: number; resetAt: number }>();

  const isAuthRequired = () => Boolean(config.opPassword);

  function getSession(req: Request): SessionPayload | null {
    if (!isAuthRequired()) {
      return { sub: config.opUser || "local-operator", exp: Date.now() + 86400_000 };
    }
    const cookies = parseCookies(req.headers.cookie);
    return verifySessionToken(cookies[COOKIE_NAME], config.sessionSecret);
  }

  function requireAuth(req: Request, res: Response, next: NextFunction): void {
    const session = getSession(req);
    if (!session) {
      res.status(401).json({ error: "Unauthorized. Operator sign-in required." });
      return;
    }
    next();
  }

  function issueSessionCookie(req: Request, res: Response, username: string): void {
    const token = signSessionToken(username, config.sessionSecret, config.sessionHours);
    const maxAge = config.sessionHours * 3600;
    const secureFlag = req.secure || req.headers["x-forwarded-proto"] === "https" ? "; Secure" : "";
    res.setHeader(
      "Set-Cookie",
      `${COOKIE_NAME}=${encodeURIComponent(token)}; HttpOnly; Path=/; Max-Age=${maxAge}; SameSite=Lax${secureFlag}`,
    );
  }

  function handleMe(req: Request, res: Response): void {
    const session = getSession(req);
    res.json({
      authRequired: isAuthRequired(),
      authenticated: Boolean(session),
      user: session?.sub ?? null,
    });
  }

  function handleLogin(req: Request, res: Response): void {
    if (!isAuthRequired()) {
      res.json({ ok: true, user: config.opUser });
      return;
    }

    const ip = req.ip || req.socket.remoteAddress || "unknown";
    const now = Date.now();
    const entry = loginAttempts.get(ip);
    if (entry && now < entry.resetAt && entry.count >= 10) {
      res.status(429).json({ error: "Too many login attempts. Wait 1 minute and retry." });
      return;
    }

    const { username, password } = (req.body ?? {}) as {
      username?: string;
      password?: string;
    };

    const userOk = safeEqual(String(username ?? ""), config.opUser);
    const passOk = safeEqual(String(password ?? ""), config.opPassword);

    if (!userOk || !passOk) {
      const nextCount = entry && now < entry.resetAt ? entry.count + 1 : 1;
      loginAttempts.set(ip, { count: nextCount, resetAt: now + 60_000 });
      res.status(401).json({ error: "Invalid username or password." });
      return;
    }

    loginAttempts.delete(ip);
    issueSessionCookie(req, res, config.opUser);
    res.json({ ok: true, user: config.opUser });
  }

  function handleLogout(_req: Request, res: Response): void {
    res.setHeader(
      "Set-Cookie",
      `${COOKIE_NAME}=; HttpOnly; Path=/; Max-Age=0; SameSite=Lax`,
    );
    res.json({ ok: true });
  }

  function verifyCurrentPassword(candidate: string): boolean {
    if (!isAuthRequired()) return true;
    return safeEqual(candidate, config.opPassword);
  }

  return {
    get authRequired() {
      return isAuthRequired();
    },
    requireAuth,
    handleMe,
    handleLogin,
    handleLogout,
    issueSessionCookie,
    verifyCurrentPassword,
  };
}
