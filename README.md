# Decepticon + Self-Hosted Web Operator Console

**A community distribution combining [BitterSecurity/Decepticon](https://github.com/BitterSecurity/Decepticon) (Autonomous Multi-Agent Red Team Framework) with a full-featured, self-hosted Operator Web Console (`clients/web/`).**

> **FOR AUTHORIZED SECURITY TESTING, RESEARCH & EDUCATION ONLY.** Only use against systems, networks, and scopes where you hold explicit written authorization. You are solely responsible for your actions.

---

## What's Inside

This repository includes:

1. **The full Decepticon framework** (agent orchestrators, Kali Linux sandbox, Neo4j knowledge graph, LiteLLM model gateway, LangGraph / Quantum runtime, skills, and Docker Compose stack — see [UPSTREAM_README.md](UPSTREAM_README.md)).
2. **`clients/web/` — Self-Hosted Operator Web Console** (React 19 + TypeScript + Express + Docker):
   - **Minimalist Shadcn-style UI (Light & Dark Modes):** Collapsible navigation sidebar (`Functions` / `System`), `⌘K` / `Ctrl+K` Command Palette, engagement switcher, and English / Russian toggle.
   - **Dashboard & LiteLLM Spend Telemetry:** Live KPI overview (Total / Critical / High / Medium Findings, Attack Graph Nodes, Active Sessions) plus hourly & per-model token/USD spend charts.
   - **Operations Chat & Live Sub-Agent Streaming (`:2024`):** Switch between `Decepticon` (Red), `Soundwave` (Plan), `VulnResearch`, `Recon`, `Exploit`, `AD Operator`, `Cloud Hunter`, `Reverser`, and `AutoBot` (Blue); stream tokens & inline tool executions over SSE, handle interactive `ask_user_question` interrupts, Pause (`interrupt`) / Resume / Abort (`rollback`), and track **OPPLAN** objectives live.
   - **Tasks & Findings (`FIND-*.md`):** Searchable task table, 6-KPI vulnerability dashboard, slide-over Markdown evidence viewer, one-click **Retest** (`finding_verifier`) and **Deepen** (`exploit`) triggers, Markdown export, and print-to-PDF **Executive HTML Report** generation (`/api/reports/export`).
   - **Interactive Attack Graph (`Neo4j :7474`):** Card-shaped layered kill-chain visualizer with floating legend, zoom controls, search/filtering, and node inspector (filtered strictly to Decepticon `NodeKind` labels).
   - **Kali Sandbox & Scope Builder (`:8080`):** Visual canonical `plan/roe.json` provisioner (with `machine_enforcement` sync and create-only protection), live Kali `tmux` console with ANSI sanitization, and workspace file browser.
   - **Browser-Based API Keys & Credentials Manager:** Configure LLM keys (Anthropic, OpenAI, Google Gemini, OpenRouter, DeepSeek, xAI, Mistral, Groq, NVIDIA NIM, OpenAI-compatible gateways, Ollama), internal service secrets (`NEO4J_PASSWORD`, `LITELLM_MASTER_KEY`, `SANDBOX_TOKEN`), run one-click **Live Key Tests**, and change the Web Console operator username/password directly from the browser.
   - **Docker Stack Lifecycle & Live Logs:** Strictly scoped to `decepticon*` containers only — start, stop, or restart the Decepticon stack and tail live container logs right inside the Web UI.
   - **Security Fail-Safe Auth Gate:** `HMAC-SHA256 HttpOnly` session cookies with login rate limiting; refuses public `0.0.0.0` binding unless `WEB_OP_PASSWORD` is configured.
   - **Demo Sandbox Mode:** Toggle `DEMO` in the top bar to evaluate the entire UI locally without running Kali or Neo4j.

---

## Quick Start

### 1. Deploy the Web Console on Your Server (Docker)

```bash
git clone https://github.com/Brentuzi/decepticon-web.git
cd decepticon-web/clients/web
cp .env.example .env
# Edit .env and set a strong WEB_OP_PASSWORD
docker compose up -d --build
```

Connect safely over an SSH tunnel (default bind is `127.0.0.1:8790`):

```bash
ssh -N -L 18790:127.0.0.1:8790 user@YOUR_SERVER
# Open http://127.0.0.1:18790
```

Inside the Web UI:
1. Open **System → API Keys & Creds**, enter your LLM API key (e.g., Anthropic, OpenAI, Gemini, OpenRouter, or custom OpenAI-compatible gateway), click **Test**, and click **Save LLM Keys**.
2. Open **System → Containers & Logs** and click **Start Stack** to boot Decepticon's containers.
3. Click the **DEMO / LIVE** badge in the top bar to switch to **LIVE**.

### 2. Local Web Console Development & Tests

```bash
cd clients/web
npm install
npm run typecheck
npm test
npm run build
WEB_DEMO_MODE=1 npm start
```

### 3. Upstream Decepticon CLI & Stack

For full Decepticon CLI installation, agent architecture, benchmarks, and plugin development docs, refer to [UPSTREAM_README.md](UPSTREAM_README.md) and [`docs/`](docs/README.md).

---

## Repository Structure

```text
.
├── clients/
│   ├── web/                 # Self-hosted Web Operator Console (React + Express + Docker)
│   ├── tui/                 # Upstream Ink terminal client
│   ├── launcher/            # Upstream Go CLI launcher
│   ├── desktop/             # Upstream Tauri desktop shell (WIP)
│   └── shared/              # Shared streaming definitions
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

This repository is distributed under the **[Apache License 2.0](LICENSE)**.

- Upstream project: **[BitterSecurity/Decepticon](https://github.com/BitterSecurity/Decepticon)** (Copyright 2025 BitterSecurity, Apache-2.0).
- All original `LICENSE` and [`THIRD_PARTY_LICENSES.md`](THIRD_PARTY_LICENSES.md) notices are retained verbatim; modifications are documented in [`NOTICE`](NOTICE) pursuant to Apache-2.0 §4.
- This is an independent community distribution and is not affiliated with or endorsed by BitterSecurity.


<img width="1712" height="966" alt="image" src="https://github.com/user-attachments/assets/467c5138-47ac-451a-a1ff-d47276e53dc3" />
