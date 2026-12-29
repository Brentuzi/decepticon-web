# Architecture Overview

**Decepticon Web** is a self-hosted operator gateway and single-page React console designed specifically for [Decepticon](https://github.com/BitterSecurity/Decepticon), the autonomous multi-agent Red Team framework.

## System Topology

```mermaid
flowchart LR
    Browser["Operator Browser (React 19 + xyflow + xterm.js)"]
    Gateway["decepticon-web Gateway (Express + WS :8790)"]
    LangGraph["LangGraph / Quantum Runtime (:2024)"]
    Sandbox["Kali Linux Sandbox (HTTP :8080 or docker exec)"]
    Neo4j["Neo4j Attack Graph (:7474 / :7687)"]
    LiteLLM["LiteLLM Proxy (:4000)"]
    Docker["Docker Engine Socket (decepticon* only)"]
    Alerts["Telegram Bot / Discord Webhook"]

    Browser -- "HTTPS / SSE / WebSocket (/ws/sandbox)" --> Gateway
    Gateway -- "LangGraph Runs & Interrupts" --> LangGraph
    Gateway -- "Dual-mode tmux & Workspace I/O" --> Sandbox
    Gateway -- "Cypher Query API" --> Neo4j
    Gateway -- "Models & /spend/logs" --> LiteLLM
    Gateway -- "Allowlisted Lifecycle & Logs" --> Docker
    Gateway -- "Async Operator Alerts" --> Alerts
```

## Core Components

### 1. Security & Authentication (`src/server/auth.ts`, `src/server/app.ts`)
- **Zero-Exposure Fail-Safe:** Refuses to bind to `0.0.0.0` unless `WEB_OP_PASSWORD` is explicitly configured.
- **Session Cookies:** HMAC-SHA256 signed `HttpOnly`, `SameSite=Lax` cookies verified on both HTTP `/api/*` and WebSocket `/ws/sandbox` upgrade requests.
- **CSRF Origin Guard:** Rejects cross-origin mutating requests (`POST`, `PUT`, `DELETE`) when `Origin` does not match `Host`.
- **Rate Limiting & Audit Log:** Login brute-force protection plus an append-only JSONL audit trail (`~/.decepticon/web-audit.jsonl`).
- **Strict Container Isolation:** Docker socket operations (`start`, `stop`, `restart`, `logs`) enforce an allowlist matching strictly `^decepticon([_-].*)?$` so unrelated host containers are never visible or controllable.

### 2. Dual-Mode Kali Sandbox (`src/server/sandboxClient.ts`, `src/server/sandboxWs.ts`)
- Supports **both** upstream `main` (HTTP sandbox daemon on `:8080`) **and** published `Decepticon v2.2.2` (native `docker exec decepticon-sandbox` fallback when `:8080` is absent).
- Streams ANSI-colored tmux panes (`tmux capture-pane -e`) over authenticated WebSocket `/ws/sandbox` directly into `@xterm/xterm` in the browser, with `Ctrl+C`/`Ctrl+D`/`Ctrl+L` signals and session management.

### 3. Persistent Operations & Streaming (`src/client/App.tsx`, `src/client/components/OperationsTab.tsx`)
- `OperationsTab` remains mounted across tab navigation so live SSE agent streams never abort when inspecting the Attack Graph, Findings, or Kali Terminal.
- Supports token-by-token `ai_delta` streaming, human-in-the-loop interrupt decision cards, pause/resume/rollback checkpoints, live OPPLAN derivation, and a prompt queue for follow-up instructions.

### 4. Interactive Attack Graph (`src/client/components/GraphTab.tsx`)
- Built with `@xyflow/react` (React Flow) using a cycle-safe topological DAG layout, draggable entity cards, interactive MiniMap, zoom/fit controls, and a slide-in Node Inspector.
- Includes **Critical Path** shortest-path highlighting (entrypoints → Crown Jewels / Critical Vulnerabilities / Findings), **10s Live Sync** that preserves manually dragged node positions, and one-click JSON / Cypher export.

### 5. LLM Profile Cards & Token Telemetry (`src/server/llmProfileStore.ts`, `src/server/litellmClient.ts`)
- Manages named provider profiles (`web-llm-profiles.json`, mode `0600`) for Anthropic, OpenAI, Google Gemini, DeepSeek, OpenRouter, xAI, Ollama, and custom OpenAI-compatible endpoints.
- Supports live provider model discovery, one-click connection verification, drag/priority fallback chain synchronization into `~/.decepticon/.env`, and LiteLLM token/spend analytics.
