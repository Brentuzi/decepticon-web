# ── Stage 1: Build Frontend & Backend ──────────────────────────
FROM node:22-alpine AS builder
WORKDIR /app

COPY package.json package-lock.json* ./
RUN npm ci

COPY tsconfig.client.json tsconfig.server.json vite.config.ts index.html ./
COPY src ./src
RUN npm run build

# ── Stage 2: Production Runtime ────────────────────────────────
FROM node:22-alpine
WORKDIR /app
ENV NODE_ENV=production

# docker-cli + docker-cli-compose enable one-click Decepticon stack lifecycle from Web UI
RUN apk add --no-cache docker-cli docker-cli-compose

COPY package.json package-lock.json* ./
RUN npm ci --omit=dev && npm cache clean --force

COPY --from=builder /app/dist ./dist

RUN mkdir -p /decepticon-home/workspace && chown -R node:node /app /decepticon-home
USER node

EXPOSE 8790
CMD ["node", "dist/server/index.js"]
