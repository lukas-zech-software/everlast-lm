// FR-019, FR-022, SC-005 (specs/016 T100): one standalone frontend build serves any backend. Two processes started from
// the same build with different API_BASE_URL values each render their own backend URL under a nonce CSP.
// Without a build (`pnpm --filter @everlast-lm/web build`) the test is skipped as UNAVAILABLE.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { prepareStandalone } from "../serve-web.mjs";

const ROOT = new URL("../..", import.meta.url).pathname;
const BUILT = existsSync(join(ROOT, "apps/web/.next/standalone/apps/web/server.js"));

async function waitFor(url, timeoutMs = 30_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(url);
      if (res.ok) return;
    } catch {
      // not listening yet
    }
    await delay(200);
  }
  throw new Error(`${url} did not become ready`);
}

function start(server, port, apiBaseUrl) {
  return spawn(process.execPath, [server], {
    stdio: "ignore",
    env: {
      ...process.env,
      NODE_ENV: "production",
      HOSTNAME: "127.0.0.1",
      PORT: String(port),
      API_BASE_URL: apiBaseUrl,
    },
  });
}

test(
  "FR-019 / FR-022: two processes from one build carry their own API_BASE_URL and a fresh nonce CSP",
  {
    skip: BUILT
      ? false
      : "UNAVAILABLE: apps/web/.next/standalone is missing; build the frontend first",
  },
  async (t) => {
    const server = prepareStandalone();
    const backends = [
      { port: 4471, api: "https://backend-a.example.test" },
      { port: 4472, api: "https://backend-b.example.test" },
    ];
    const children = backends.map(({ port, api }) => start(server, port, api));
    t.after(() => {
      for (const child of children) child.kill("SIGTERM");
    });
    for (const { port, api } of backends) {
      await waitFor(`http://127.0.0.1:${port}/healthz`);
      const first = await fetch(`http://127.0.0.1:${port}/`);
      const second = await fetch(`http://127.0.0.1:${port}/`);
      const html = await first.text();
      assert.ok(html.includes(api), `page on :${port} must carry ${api}`);
      for (const other of backends.filter((b) => b.api !== api))
        assert.ok(!html.includes(other.api));
      const csp = first.headers.get("content-security-policy") ?? "";
      assert.match(csp, /script-src 'self' 'nonce-[A-Za-z0-9+/=]+' 'strict-dynamic'/);
      assert.ok(csp.includes(`connect-src 'self' ${api}`), csp);
      assert.doesNotMatch(csp, /'unsafe-inline'/);
      const nonce = (header) => /'nonce-([^']+)'/.exec(header)?.[1];
      const secondCsp = second.headers.get("content-security-policy") ?? "";
      assert.notEqual(nonce(csp), nonce(secondCsp));
    }
  },
);
