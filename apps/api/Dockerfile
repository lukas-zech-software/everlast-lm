# Everlast LM backend image (FR-PL-01, FR-001, SC-007, D26): the NestJS API only. It contains no frontend source or
# build output; the frontend ships in its own image (apps/web/Dockerfile).
# Build from the repository root: docker build -f apps/api/Dockerfile -t everlast-api .
FROM node:26-slim AS build
WORKDIR /app
ENV CI=true
RUN npm install --global pnpm@12.31.0
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.base.json ./
COPY packages ./packages
COPY apps/api ./apps/api
# Compile the backend, then keep only the production dependencies of the backend and its workspace packages.
RUN pnpm install --frozen-lockfile --filter "@everlast-lm/api..." \
  && pnpm --filter @everlast-lm/api build \
  && find . -name node_modules -type d -prune -exec rm -rf {} + \
  && pnpm install --frozen-lockfile --prod --filter "@everlast-lm/api..." \
  && chmod -R a+rX /app

FROM node:26-slim
WORKDIR /app
ENV NODE_ENV=production PORT=8080
# Workspace packages stay outside node_modules so Node 26 strips their TypeScript types at load time.
COPY --from=build /app/package.json /app/pnpm-workspace.yaml ./
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/packages ./packages
COPY --from=build /app/apps/api/package.json ./apps/api/package.json
COPY --from=build /app/apps/api/node_modules ./apps/api/node_modules
COPY --from=build /app/apps/api/dist ./apps/api/dist
USER node
EXPOSE 8080
# Telemetry preload (FR-001, research R5): a repository-relative path, because the bare package specifier does not
# resolve from /app. Source maps give code locations in the .ts sources (FR-005).
CMD ["node", "--enable-source-maps", "--import", "./packages/telemetry/src/register.ts", "apps/api/dist/main.js"]
