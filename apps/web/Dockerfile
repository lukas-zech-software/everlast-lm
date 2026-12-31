# Everlast LM frontend image (FR-PL-02, FR-017, FR-019, FR-021, D26): the Next.js standalone server only. It contains no
# backend code; the backend URL is read at runtime from API_BASE_URL, so one image serves any backend.
# Build from the repository root: docker build -f apps/web/Dockerfile -t everlast-web .
FROM node:26-slim AS build
WORKDIR /app
ENV CI=true NEXT_TELEMETRY_DISABLED=1
RUN npm install --global pnpm@12.31.0
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.base.json ./
COPY packages/contracts ./packages/contracts
COPY apps/web ./apps/web
RUN pnpm install --frozen-lockfile --filter "@everlast-lm/web..." \
  && pnpm --filter @everlast-lm/web build \
  && chmod -R a+rX /app/apps/web/.next/standalone /app/apps/web/.next/static

FROM node:26-slim
WORKDIR /app
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 PORT=8080 HOSTNAME=0.0.0.0
COPY --from=build /app/apps/web/.next/standalone ./
COPY --from=build /app/apps/web/.next/static ./apps/web/.next/static
USER node
EXPOSE 8080
CMD ["node", "apps/web/server.js"]
