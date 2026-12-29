#!/usr/bin/env bash
set -euo pipefail

# Decepticon Web Operator Console — Interactive Self-Hosted Installer
# Repository: https://github.com/Brentuzi/decepticon-web
# License: Apache-2.0

REPO_URL="${DECEPTICON_WEB_REPO:-https://github.com/Brentuzi/decepticon-web.git}"
INSTALL_DIR="${DECEPTICON_WEB_DIR:-/opt/decepticon-web}"
DECEPTICON_HOME="${DECEPTICON_HOME_DIR:-$HOME/.decepticon}"

BOLD='\033[1m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
RED='\033[0;31m'
NC='\033[0m'

info()  { printf "${GREEN}[+]${NC} %s\n" "$*"; }
warn()  { printf "${YELLOW}[!]${NC} %s\n" "$*"; }
error() { printf "${RED}[x]${NC} %s\n" "$*" >&2; exit 1; }

printf "\n${BOLD}====================================================${NC}\n"
printf "${BOLD}   Decepticon Web Operator Console Installer (v2)   ${NC}\n"
printf "${BOLD}====================================================${NC}\n\n"

# 1. Check prerequisites
command -v docker >/dev/null 2>&1 || error "Docker is required. Install Docker first: https://docs.docker.com/engine/install/"
docker compose version >/dev/null 2>&1 || error "Docker Compose v2 plugin is required ('docker compose version' failed)."
command -v git >/dev/null 2>&1 || error "git is required."

# 2. Clone or update repository
if [ -d "$INSTALL_DIR/.git" ]; then
  info "Existing installation detected at $INSTALL_DIR — pulling latest changes..."
  git -C "$INSTALL_DIR" pull --ff-only
else
  info "Cloning Decepticon Web bundle into $INSTALL_DIR..."
  mkdir -p "$(dirname "$INSTALL_DIR")"
  git clone --depth 1 "$REPO_URL" "$INSTALL_DIR"
fi

WEB_DIR="$INSTALL_DIR/clients/web"
[ -d "$WEB_DIR" ] || error "Expected web console at $WEB_DIR"

# 3. Interactive bind & port selection (defaults safe for non-interactive pipes too)
WEB_HOST_DEFAULT="127.0.0.1"
WEB_PORT_DEFAULT="8790"
WEB_USER_DEFAULT="operator"

if [ -t 0 ]; then
  read -r -p "Bind address [127.0.0.1 recommended for SSH tunnel, or 0.0.0.0]: " WEB_HOST_IN || true
  WEB_HOST="${WEB_HOST_IN:-$WEB_HOST_DEFAULT}"
  read -r -p "Web UI port [$WEB_PORT_DEFAULT]: " WEB_PORT_IN || true
  WEB_PORT="${WEB_PORT_IN:-$WEB_PORT_DEFAULT}"
  read -r -p "Operator username [$WEB_USER_DEFAULT]: " WEB_USER_IN || true
  WEB_OP_USER="${WEB_USER_IN:-$WEB_USER_DEFAULT}"
else
  WEB_HOST="$WEB_HOST_DEFAULT"
  WEB_PORT="$WEB_PORT_DEFAULT"
  WEB_OP_USER="$WEB_USER_DEFAULT"
fi

# 4. Generate strong secrets if .env does not already exist
ENV_FILE="$WEB_DIR/.env"
if [ -f "$ENV_FILE" ]; then
  warn "Preserving existing $ENV_FILE (delete it to regenerate credentials)."
  WEB_OP_PASSWORD="(existing value in $ENV_FILE)"
else
  GEN_PASS="Dcp-$(openssl rand -base64 18 2>/dev/null | tr -dc 'A-Za-z0-9' | head -c 20 || head -c 20 /dev/urandom | base64 | tr -dc 'A-Za-z0-9' | head -c 20)"
  GEN_SECRET="$(openssl rand -hex 32 2>/dev/null || head -c 32 /dev/urandom | od -An -tx1 | tr -d ' \n')"
  WEB_OP_PASSWORD="$GEN_PASS"
  umask 077
  cat > "$ENV_FILE" <<EOF
# Decepticon Web Operator Console Configuration
WEB_HOST=${WEB_HOST}
WEB_PORT=${WEB_PORT}
WEB_OP_USER=${WEB_OP_USER}
WEB_OP_PASSWORD=${GEN_PASS}
WEB_SESSION_SECRET=${GEN_SECRET}
WEB_SESSION_HOURS=12
WEB_DEMO_MODE=0
DECEPTICON_HOME_DIR=${DECEPTICON_HOME}
EOF
  chmod 600 "$ENV_FILE"
  info "Generated secure credentials in $ENV_FILE (mode 0600)."
fi

mkdir -p "$DECEPTICON_HOME/workspace"

# 5. Build and start Decepticon Web Console
info "Building and starting decepticon-web container..."
cd "$WEB_DIR"
docker compose up -d --build

# 6. Summary
printf "\n${GREEN}${BOLD}Decepticon Web Console is running!${NC}\n\n"
printf "  URL:      http://%s:%s\n" "$WEB_HOST" "$WEB_PORT"
printf "  Username: %s\n" "$WEB_OP_USER"
printf "  Password: %s\n\n" "$WEB_OP_PASSWORD"

if [ "$WEB_HOST" = "127.0.0.1" ]; then
  printf "  ${BOLD}SSH Tunnel (run from your laptop):${NC}\n"
  printf "    ssh -N -L 18790:127.0.0.1:%s user@YOUR_SERVER_IP\n" "$WEB_PORT"
  printf "    Then open: http://127.0.0.1:18790\n\n"
fi

printf "  ${BOLD}Next steps inside the Web UI:${NC}\n"
printf "    1. Open 'LLM' to add your Anthropic / OpenAI / Gemini / DeepSeek / OpenRouter key.\n"
printf "    2. Open 'Logs & Stack' and click 'Start Stack' to launch Decepticon containers.\n"
printf "    3. Open 'Scope & RoE' to create your first authorized engagement.\n\n"
