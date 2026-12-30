# Everlast LM worker image (Cloud Run worker, D26): ingestion and Studio jobs only. The backend (apps/api/Dockerfile)
# and the frontend (apps/web/Dockerfile) ship in their own images. TypeScript sources run directly on Node 26.
FROM node:26-slim AS build
WORKDIR /app
ENV CI=true
RUN npm install --global pnpm@12.31.0
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.base.json ./
COPY packages ./packages
COPY apps/worker ./apps/worker
COPY scripts/start.mjs ./scripts/start.mjs
RUN pnpm install --frozen-lockfile --prod --filter "@everlast-lm/worker..." \
  && chmod -R a+rX /app

FROM node:26-slim
WORKDIR /app
ENV NODE_ENV=production PORT=8080 SERVICE_ROLE=worker
COPY --from=build /app /app
USER node
EXPOSE 8080
# Telemetry preload (FR-001, research R5): a repository-relative path, because the bare package specifier does not
# resolve from /app. The worker runs .ts sources directly, so no source maps are needed.
CMD ["node", "--import", "./packages/telemetry/src/register.ts", "scripts/start.mjs"]
