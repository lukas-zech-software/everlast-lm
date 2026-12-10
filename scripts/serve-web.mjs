#!/usr/bin/env node
/**
 * Serves the built standalone frontend (FR-PL-02, FR-017, FR-019): copies `.next/static` (and `public`) into the
 * standalone tree, as the frontend image does, then starts `server.js` with the runtime `API_BASE_URL`.
 * Used by the two-server Playwright run and the standalone runtime-config test.
 */
import { spawn } from "node:child_process";
import { cpSync, existsSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const WEB = join(ROOT, "apps/web");
const STANDALONE = join(WEB, ".next/standalone");

/** Copies the static assets next to the standalone server; returns the server entry. */
export function prepareStandalone() {
  const server = join(STANDALONE, "apps/web/server.js");
  if (!existsSync(server)) {
    throw new Error(
      "apps/web/.next/standalone is missing: run `pnpm --filter @everlast-lm/web build` first.",
    );
  }
  cpSync(join(WEB, ".next/static"), join(STANDALONE, "apps/web/.next/static"), { recursive: true });
  if (existsSync(join(WEB, "public"))) {
    cpSync(join(WEB, "public"), join(STANDALONE, "apps/web/public"), { recursive: true });
  }
  return server;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const server = prepareStandalone();
  const child = spawn(process.execPath, [server], {
    stdio: "inherit",
    env: {
      ...process.env,
      NODE_ENV: "production",
      HOSTNAME: process.env.HOSTNAME_OVERRIDE ?? "127.0.0.1",
      PORT: process.env.E2E_WEB_PORT ?? process.env.PORT ?? "4317",
      API_BASE_URL:
        process.env.API_BASE_URL ?? `http://127.0.0.1:${process.env.E2E_API_PORT ?? "4318"}`,
    },
  });
  for (const signal of ["SIGINT", "SIGTERM"]) process.once(signal, () => child.kill(signal));
  child.once("exit", (code) => process.exit(typeof code === "number" ? code : 1));
}
