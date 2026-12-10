#!/usr/bin/env node
/**
 * Worker container entrypoint (Cloud Run, D26): SERVICE_ROLE=worker starts the ingestion/Studio worker. The backend
 * runs from its own image (apps/api/Dockerfile, `node apps/api/dist/main.js`) and the frontend from apps/web/Dockerfile.
 * TypeScript sources run directly on Node 26 (type stripping).
 */
const role = process.env.SERVICE_ROLE ?? "worker";
if (role === "worker") {
  await import("../apps/worker/src/server.ts").then((m) => m.startWorker());
} else {
  console.error(
    `SERVICE_ROLE must be "worker", got ${role}; the backend and the frontend have their own images (FR-PL-01, D26).`,
  );
  process.exit(64);
}
