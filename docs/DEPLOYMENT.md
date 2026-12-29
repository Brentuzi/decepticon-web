# Deployment & Operations Guide

This guide covers self-hosting **Decepticon Web** alongside the official **Decepticon** Docker stack on Linux servers (Ubuntu 22.04 / 24.04 recommended, 4+ vCPU, 8+ GB RAM).

---

## Option 1: One-Line Installer (Recommended)

```bash
curl -fsSL https://raw.githubusercontent.com/Brentuzi/decepticon-web/main/install.sh | bash
```

The installer:
1. Clones the repository to `/opt/decepticon-web`.
2. Generates a strong `WEB_OP_PASSWORD` and `WEB_SESSION_SECRET` in `clients/web/.env` (`chmod 600`).
3. Builds and starts `decepticon-web` bound to `127.0.0.1:8790` by default.

---

## Option 2: Manual Docker Compose

```bash
git clone https://github.com/Brentuzi/decepticon-web.git
cd decepticon-web/clients/web
cp .env.example .env
# Set WEB_OP_PASSWORD and WEB_SESSION_SECRET in .env
chmod 600 .env
docker compose up -d --build
```

---

## Accessing Safely via SSH Tunnel (Default)

When `WEB_HOST=127.0.0.1`, nothing is exposed to the public internet:

```bash
ssh -N -L 18790:127.0.0.1:8790 operator@YOUR_SERVER_IP
```

Open **http://127.0.0.1:18790** in your browser.

---

## Optional: HTTPS Reverse Proxy (Caddy / Nginx)

If you prefer domain access with TLS, keep `WEB_HOST=127.0.0.1` and terminate TLS in front of `127.0.0.1:8790`.

### Caddy (automatic Let's Encrypt + WebSocket support)

```caddyfile
decepticon.example.com {
    reverse_proxy 127.0.0.1:8790
}
```

### Nginx (with SSE + WebSocket `/ws/sandbox` headers)

```nginx
server {
    listen 443 ssl http2;
    server_name decepticon.example.com;

    ssl_certificate     /etc/letsencrypt/live/decepticon.example.com/fullchain.pem;
    ssl_certificate_key /etc/letsencrypt/live/decepticon.example.com/privkey.pem;

    location / {
        proxy_pass http://127.0.0.1:8790;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection "upgrade";
        proxy_buffering off;
        proxy_read_timeout 3600s;
    }
}
```

---

## Launching the Decepticon Agent Stack

1. Install the official Decepticon CLI on the host if not already installed:
   ```bash
   curl -fsSL https://decepticon.red/install | bash
   ```
2. Open **LLM** in the Web Console, create a provider profile (Anthropic, OpenAI, Gemini, DeepSeek, OpenRouter, or custom OpenAI-compatible proxy), and click **Verify**.
3. Open **Logs & Stack** and click **Start Stack**. The console automatically initializes required PostgreSQL, Neo4j, and LiteLLM secrets plus VPS-friendly Neo4j memory caps in `~/.decepticon/.env`.
4. Toggle from **DEMO** to **LIVE** in the top header.

---

## Notifications (Telegram & Discord)

Navigate to **System Settings → Operator Alerts** to configure:
- **Telegram Bot:** Bot token from `@BotFather` + target Chat ID.
- **Discord Webhook:** `https://discord.com/api/webhooks/...` URL.
- Trigger toggles for operator decision prompts (`ask_user_question`), budget warnings (`≥80%`), run completion, and errors.

---

## Updating

```bash
cd /opt/decepticon-web
git pull --ff-only
cd clients/web
docker compose up -d --build
```
