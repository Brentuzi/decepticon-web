# Decepticon Web — Self-Hosted Operator Console for Decepticon

[![Web Console CI](https://github.com/Brentuzi/decepticon-web/actions/workflows/web-console-ci.yml/badge.svg)](https://github.com/Brentuzi/decepticon-web/actions/workflows/web-console-ci.yml)
[![License](https://img.shields.io/badge/License-Apache_2.0-blue.svg)](LICENSE)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.x-3178C6?logo=typescript&logoColor=white)](clients/web/package.json)
[![Docker](https://img.shields.io/badge/Docker-Ready-2496ED?logo=docker&logoColor=white)](clients/web/Dockerfile)

**A self-hosted Web Operator Console & community distribution for [BitterSecurity/Decepticon](https://github.com/BitterSecurity/Decepticon) — the Autonomous Multi-Agent Red Team Framework.**

> **FOR AUTHORIZED SECURITY TESTING, RESEARCH & EDUCATION ONLY.** Only operate against systems, networks, and scopes where you hold explicit written authorization. You are solely responsible for your actions.

---

## Interface Gallery

### Dashboard & LiteLLM Spend Telemetry (Light Mode)
![Dashboard Light](docs/screenshots/dashboard-light.png)

### Interactive Attack Graph & Critical Path Highlighting (Dark Mode)
![Attack Graph Dark](docs/screenshots/graph-dark.png)

### Persistent Operations Chat, Sub-Agent Streaming & Live OPPLAN
![Operations Chat Light](docs/screenshots/chat-light.png)

### LLM Provider Profile Cards & Failover Policy
![LLM Profiles Light](docs/screenshots/llm-profiles-light.png)

### Interactive WebSocket Kali Linux Terminal (`xterm.js`)
![Kali Terminal Dark](docs/screenshots/sandbox-dark.png)

### Findings Dashboard, Retest Triggers & Print-to-PDF Report Export
![Findings Dark](docs/screenshots/findings-dark.png)

---

## Key Features

- **Minimalist Light & Dark Operator UI:** Collapsible sidebar, `⌘K` / `Ctrl+K` Command Palette, URL hash deep-linking (`#/graph`, `#/chat`, `#/sandbox`, `#/llm`), engagement switcher, and EN / RU language toggle.
- **Persistent Operations Chat (`:2024`):** Switch tabs freely without dropping active SSE streams. Includes live sidebar run/question indicators, token-by-token streaming, collapsible inline sub-agent tool traces, interactive `ask_user_question` decision cards, Pause (`interrupt`) / Resume / Abort (`rollback`), follow-up **Message Queue**, and live **OPPLAN Objectives** drawer.
- **Interactive Attack Graph (`@xyflow/react` + Neo4j `:7474`):** Draggable kill-chain cards, cycle-safe topological DAG layout, MiniMap, **Critical Path** shortest-path highlighting (entrypoints → Crown Jewels / Critical Findings), **10s Live Sync** preserving dragged node coordinates, Assets table view, and JSON / Cypher export.
- **Real-Time Kali Linux Terminal (`@xterm/xterm` + WebSocket `/ws/sandbox`):** Dual-mode Sandbox integration supporting both upstream `main` (`:8080` HTTP daemon) and published **`Decepticon v2.2.2`** (automatic `docker exec decepticon-sandbox` fallback). Streams ANSI-colored `tmux` panes with `Ctrl+C`, `Clear`, `+ New Session`, and quick-command chips.
- **LLM Profile Cards & Token Telemetry:** Visual provider cards (Anthropic, OpenAI, Google Gemini, DeepSeek, OpenRouter, xAI, Ollama, and custom OpenAI-compatible gateways) with live model discovery, one-click key verification, priority failover chain synced directly to `~/.decepticon/.env`, and LiteLLM spend analytics.
- **Findings, RoE Scope & Archive Export:** Visual canonical `plan/roe.json` builder (`machine_enforcement` sync + create-only protection), `FIND-*.md` viewer with one-click **Retest** / **Deepen**, print-to-PDF **Executive HTML Report** (`/api/reports/export`), and full workspace `.tar.gz` archive download.
- **Docker Stack Lifecycle, Alerts & Audit Log:** One-click Start / Restart / Stop for Decepticon containers (strictly allowlisted to `decepticon*` containers only), live container log tailing, **Telegram Bot & Discord Webhook** notifications, and append-only operator **Audit Log** (`web-audit.jsonl`).
- **Security-First Defaults:** `HMAC-SHA256 HttpOnly` session cookies, login rate limiting, CSRF `Origin` guard on mutating `/api/*`, authenticated WebSocket upgrades, and a fail-safe that refuses `0.0.0.0` binding without `WEB_OP_PASSWORD`.
- **Built-In Demo Sandbox:** Toggle `DEMO` in the top bar to evaluate the entire console without running Kali or Neo4j.

---

## Quick Start

### 1. One-Line Self-Hosted Installer (Linux / macOS)

```bash
curl -fsSL https://raw.githubusercontent.com/Brentuzi/decepticon-web/main/install.sh | bash
```

### 2. Manual Docker Compose

```bash
git clone https://github.com/Brentuzi/decepticon-web.git
cd decepticon-web/clients/web
cp .env.example .env
# Edit .env and set a strong WEB_OP_PASSWORD
chmod 600 .env
docker compose up -d --build
```

Connect safely over an SSH tunnel (default bind is `127.0.0.1:8790`):

```bash
ssh -N -L 18790:127.0.0.1:8790 user@YOUR_SERVER_IP
# Open http://127.0.0.1:18790
```

Inside the Web Console:
1. Open **LLM** → click **+ Create** to connect Anthropic, OpenAI, Gemini, DeepSeek, OpenRouter, or a custom OpenAI-compatible endpoint.
2. Open **Logs & Stack** → click **Start Stack** to boot the Decepticon Docker stack (`langgraph`, `sandbox`, `neo4j`, `litellm`, `postgres`, `skillogy`).
3. Toggle **DEMO → LIVE** in the top header and create an authorized scope under **Scope & RoE**.

### 3. Local Development & Tests

```bash
cd clients/web
npm install
npm run typecheck
npm test
npm run build
WEB_DEMO_MODE=1 npm start
```

---

## Documentation

- [Web Console Architecture](docs/WEB_ARCHITECTURE.md) — system topology, dual-mode Sandbox, security controls, and Attack Graph engine.
- [Deployment & Operations Guide](docs/DEPLOYMENT.md) — VPS deployment, SSH tunnels, Caddy/Nginx TLS + WebSocket reverse proxy, and Telegram/Discord alerts.
- [Upstream Decepticon Documentation](UPSTREAM_README.md) — official BitterSecurity/Decepticon CLI, agent design, and benchmarks.

---

## Repository Structure

```text
.
├── clients/
│   ├── web/                 # Self-hosted Web Operator Console (React + Express + WS + Docker)
│   ├── tui/                 # Upstream Ink terminal client
│   ├── launcher/            # Upstream Go CLI launcher
│   ├── desktop/             # Upstream Tauri desktop shell
│   └── shared/              # Shared streaming definitions
├── docs/
│   ├── WEB_ARCHITECTURE.md  # Web Console architecture & security model
│   ├── DEPLOYMENT.md        # Production VPS & reverse proxy guide
│   └── screenshots/         # Light & Dark UI screenshots
├── .github/workflows/web-console-ci.yml # Automated Typecheck, Vitest, Vite build & Docker CI
├── install.sh               # Interactive self-hosted installer
├── packages/                # Upstream Decepticon Python agent packages
├── runtime/                 # Upstream Rust Quantum Agent runtime
├── docker-compose.yml       # Upstream Decepticon core stack
├── docker-compose.web.yml   # Root compose file for the Web Operator Console
├── LICENSE                  # Apache License 2.0
├── NOTICE                   # Upstream attribution & modification notice
└── UPSTREAM_README.md       # Original BitterSecurity/Decepticon README
```

---

## License & Attribution

Distributed under the **[Apache License 2.0](LICENSE)**.

- Upstream project: **[BitterSecurity/Decepticon](https://github.com/BitterSecurity/Decepticon)** (Copyright 2025 BitterSecurity, Apache-2.0).
- All original `LICENSE` and [`THIRD_PARTY_LICENSES.md`](THIRD_PARTY_LICENSES.md) notices are retained verbatim; modifications are documented in [`NOTICE`](NOTICE) pursuant to Apache-2.0 §4.
- Independent community distribution; not affiliated with or endorsed by BitterSecurity.
