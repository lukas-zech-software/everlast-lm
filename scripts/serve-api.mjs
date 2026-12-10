#!/usr/bin/env node
/**
 * TEST-ONLY: serves the built backend (`apps/api/dist`) for the two-server Playwright run (FR-PL-01, SC-005).
 * Creates a fresh, migrated PostgreSQL database from TEST_DATABASE_URL, starts `node apps/api/dist/main.js` with
 * local sign-in and drops the database when stopped. Without TEST_DATABASE_URL it fails with UNAVAILABLE.
 */
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const entry = join(ROOT, "apps/api/dist/main.js");
if (!existsSync(entry)) {
  console.error(
    "apps/api/dist/main.js is missing: run `pnpm --filter @everlast-lm/api build` first.",
  );
  process.exit(1);
}

const { createTestDatabase } = await import(
  pathToFileURL(join(ROOT, "packages/db/src/testing.ts")).href
);
// The pool stays open until `drop()`, which ends it before dropping the database.
const database = await createTestDatabase();

const child = spawn(process.execPath, [entry], {
  stdio: "inherit",
  env: {
    ...process.env,
    NODE_ENV: "test",
    AUTH_MODE: "local",
    DATABASE_URL: database.url,
    PORT: process.env.E2E_API_PORT ?? "4318",
    CORS_ORIGIN:
      process.env.CORS_ORIGIN ?? `http://127.0.0.1:${process.env.E2E_WEB_PORT ?? "4317"}`,
  },
});

let stopping = false;
async function stop(code) {
  if (stopping) return;
  stopping = true;
  child.kill("SIGTERM");
  await new Promise((done) => {
    if (child.exitCode === null) child.once("exit", done);
    else done();
  });
  await database.drop().catch(() => undefined);
  process.exit(code);
}

child.once("exit", (code) => void stop(typeof code === "number" ? code : 1));
for (const signal of ["SIGINT", "SIGTERM"]) process.once(signal, () => void stop(0));
