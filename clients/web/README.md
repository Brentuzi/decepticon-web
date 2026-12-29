# Decepticon Web Console

Self-hosted Operator Web UI & Security Gateway for [BitterSecurity/Decepticon](https://github.com/BitterSecurity/Decepticon) — built with React 19, TypeScript, Express, and Docker.

> **FOR AUTHORIZED SECURITY TESTING, RESEARCH & EDUCATION ONLY.** Only operate against targets and scopes where you hold explicit written authorization.

---

## Features

- **Minimalist Operator UI (Light & Dark Themes):** Collapsible left navigation rail (`Functions` / `System`), `⌘K` / `Ctrl+K` Command Palette, engagement switcher, and instant English / Russian toggle.
- **Dashboard & LiteLLM Spend Telemetry:** KPI overview of findings by severity, attack graph assets, active sessions, and hourly/per-model token & USD spend charts.
- **Operations Console & Live Sub-Agent Streaming (`LangGraph / Quantum :2024`):**
  - Switch between `Decepticon` (Red Orchestrator), `Soundwave` (Plan), `VulnResearch`, `Recon`, `Exploit`, `AD Operator`, `Cloud Hunter`, `Reverser`, `AutoBot` (Blue), and workflow profiles (`red-team`, `pentest`, `bug-bounty`, `vulnerability-research`).
  - Token-by-token SSE streaming, deduplicated multi-turn history, collapsible inline tool execution rows, interactive `ask_user_question` operator decision cards, Pause (`interrupt`) / Resume / Abort (`rollback`), and a live **OPPLAN** objectives drawer.
- **Tasks & Findings Management:**
  - Searchable task table with status badges (`Running`, `Paused`, `Completed`).
  - Cross-engagement **Findings** dashboard with 6 severity KPI cards, slide-over Markdown evidence viewer, one-click **Retest** (`finding_verifier`) and **Deepen** (`exploit`) actions, Markdown export, and print-to-PDF **Executive HTML Report** generation (`/api/reports/export`).
- **Interactive Attack Graph (`Neo4j :7474`):** Card-based layered kill-chain visualizer with floating legend, zoom controls, node search/filtering, and relationship inspector (strictly filtered to Decepticon `NodeKind` labels to exclude Skillogy catalog entries).
- **Kali Sandbox & Scope Provisioning (`Sandbox :8080` + `workspace/`):**
  - Canonical `plan/roe.json` Scope Builder with `machine_enforcement` sync, runtime schema validation, and create-only scope immutability protection.
  - Live Kali `tmux` session inspector & command runner with ANSI sanitization + Workspace file browser.
- **In-Browser API Keys, Credentials & Live Key Tester:**
  - Configure LLM provider keys (Anthropic, OpenAI, Google Gemini, OpenRouter, DeepSeek, xAI, Mistral, Groq, NVIDIA NIM, custom OpenAI-compatible gateways, Ollama) and internal Decepticon service secrets directly into `~/.decepticon/.env` (`chmod 600`), with masked display and one-click live **Test** verification.
  - Change Web Console operator login & password directly from the browser.
- **Docker Stack Control & Live Container Logs:**
  - Strictly scoped to `decepticon*` containers only (never touches unrelated containers on the host). Start, stop, or restart the Decepticon stack and tail live container logs directly in the browser.
- **Security Fail-Safe Auth Gate:** Signed `HMAC-SHA256 HttpOnly` session cookies with login rate-limiting. Refuses to bind to `0.0.0.0` unless `WEB_OP_PASSWORD` is configured.
- **Built-in Demo Sandbox Mode:** Toggle `DEMO` in the header to explore every feature without running the full Kali/Neo4j stack locally.

---

## Quick Start (Docker alongside Decepticon)

1. Copy `.env.example` to `.env` and set a strong `WEB_OP_PASSWORD`:

```bash
cp .env.example .env
```

2. Build and start the Web Console:

```bash
docker compose up -d --build
```

3. By default, the console binds safely to `127.0.0.1:8790` for SSH tunnel access:

```bash
ssh -N -L 18790:127.0.0.1:8790 user@YOUR_SERVER
# Open http://127.0.0.1:18790
```

4. Open **System → API Keys & Creds** to enter and test your LLM provider key, then open **System → Containers & Logs** and click **Start Stack** to boot Decepticon. Switch the top header toggle from `DEMO` to `LIVE`.

---

## Local Development & Testing

```bash
npm install
npm run typecheck
npm test
npm run build
WEB_DEMO_MODE=1 npm start
```

---

## License

Released under the [Apache License 2.0](LICENSE).
