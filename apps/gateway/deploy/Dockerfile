FROM node:24-bookworm-slim AS build
WORKDIR /workspace
RUN apt-get update && apt-get install -y --no-install-recommends python3 make g++ ca-certificates && rm -rf /var/lib/apt/lists/*
RUN corepack enable && corepack prepare pnpm@11.25.0 --activate
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY packages/core ./packages/core
COPY apps/gateway ./apps/gateway
RUN pnpm install --frozen-lockfile --filter @chrome-mcp-bridge/gateway...
RUN pnpm --filter @chrome-mcp-bridge/core build && pnpm --filter @chrome-mcp-bridge/gateway build

FROM node:24-bookworm-slim
ENV NODE_ENV=production GATEWAY_CONFIG=/data/config.json GATEWAY_DATABASE=/data/gateway.sqlite PORT=8080
WORKDIR /workspace
COPY --from=build --chown=node:node /workspace /workspace
RUN mkdir /data && chown node:node /data
USER node
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=5s --start-period=15s CMD node -e "fetch('http://127.0.0.1:8080/healthz').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "apps/gateway/dist/main.js"]
