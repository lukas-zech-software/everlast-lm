import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { createClient, Unavailable } from "../cloud-dev/api.mjs";
import { exitCodeFor, LATENCY_LIMITS_MS, latencyResult, p95 } from "../cloud-dev/measure.mjs";

/**
 * [020-active-learning-cutover] T036 — Gate v4.5 live runner and the judged CI job (NFR-EVAL-01/03, NFR-PERF-01,
 * D24, D27). No cloud access: the API is a fetch double.
 */

const ROOT = fileURLToPath(new URL("../../", import.meta.url));
const read = (path) => readFileSync(join(ROOT, path), "utf8");

test("latency limits are the DEV-07 values of Gate v4.5", () => {
  assert.deepEqual(LATENCY_LIMITS_MS, {
    chat_ttft: 10_000,
    source_guide: 30_000,
    report: 60_000,
    asr: 120_000,
    sandbox_status: 10_000,
    sandbox_execution: 15_000,
    mindmap: 60_000,
  });
});

test("P95 is the nearest rank, and fewer than five samples never pass", () => {
  assert.equal(p95([5, 1, 3, 2, 4]), 5);
  assert.equal(p95(Array.from({ length: 20 }, (_, i) => i + 1)), 19);
  assert.equal(latencyResult("chat_ttft", [1, 2, 3, 4]).status, "UNAVAILABLE");
  assert.equal(latencyResult("chat_ttft", [1, 2, 3, 4, 10_000]).status, "PASS");
  assert.equal(latencyResult("chat_ttft", [1, 2, 3, 4, 10_001]).status, "FAIL");
});

const json = (body, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });

test("signs in the way the deployed backend announces (password or local)", async () => {
  const calls = [];
  const fetchFn = async (url, init) => {
    calls.push([String(url), init?.body]);
    if (String(url).endsWith("/auth/config")) {
      return json({ method: { kind: "password", firebase: { api_key: "public-key" } } });
    }
    return String(url).includes("identitytoolkit")
      ? json({ idToken: "token-1" })
      : json({ notebooks: [] });
  };
  const client = createClient({ baseUrl: "https://api.example.test", fetchFn });
  await client.signIn("owner@example.test", "pw");
  await client.call("GET", "/api/notebooks");
  assert.match(calls[1][0], /identitytoolkit\.googleapis\.com.*signInWithPassword\?key=public-key/);
  assert.equal(calls[2][0], "https://api.example.test/api/notebooks");
});

test("a chat turn reports each status and the final messages with their timing", async () => {
  const sse =
    'event: status\ndata: {"phase":"retrieving"}\n\nevent: status\ndata: {"phase":"running_code"}\n\n' +
    'event: final\ndata: {"messages":[{"role":"assistant","content":"a"}],"replayed":false}\n\n';
  const client = createClient({
    baseUrl: "https://api.example.test",
    fetchFn: async () => new Response(sse, { headers: { "content-type": "text/event-stream" } }),
  });
  const turn = await client.chatTurn("nb", ["s1"], "question");
  assert.deepEqual(
    turn.statuses.map((s) => s.phase),
    ["retrieving", "running_code"],
  );
  assert.equal(turn.messages.length, 1);
  assert.ok(turn.ms >= turn.statuses[1].ms);
});

test("an API error names the request and the error code", async () => {
  const client = createClient({
    baseUrl: "https://api.example.test",
    fetchFn: async () => json({ error: { code: "NotFound", message: "no" } }, 404),
  });
  await assert.rejects(
    client.call("GET", "/api/notebooks/x"),
    /GET \/api\/notebooks\/x.*404.*NotFound/,
  );
});

test("the runner refuses every environment but dev", () => {
  const result = spawnSync(process.execPath, ["scripts/test-cloud-dev.mjs"], {
    cwd: ROOT,
    env: { ...process.env, EVERLAST_ENV: "prod" },
    encoding: "utf8",
  });
  assert.equal(result.status, 2);
  assert.match(result.stderr, /UNAVAILABLE/);
});

test("the judged command removes developer API keys", () => {
  const command = JSON.parse(read("package.json")).scripts["eval:judged"];
  assert.match(command, /env -u GEMINI_API_KEY -u GOOGLE_API_KEY -u GOOGLE_GENAI_API_KEY/);
  assert.match(command, /packages\/evals\/src\/cli\.ts/);
});

test("CI runs the judged suite only on request, after every other suite, and keyless", () => {
  const workflow = read(".github/workflows/ci.yml");
  const job = workflow.slice(workflow.indexOf("\n  judged:"));
  assert.match(job, /if: github\.event_name == 'workflow_dispatch' && inputs\.release_gate/);
  assert.match(job, /needs: \[[^\]]*e2e-tests[^\]]*\]/);
  assert.match(job, /workload_identity_provider:/);
  assert.match(job, /apps\/web\/test\/e2e\/gate-v1\.spec\.ts/);
  assert.match(job, /run: pnpm eval:judged/);
  assert.match(job, /exit 2/);
});

test("a check that did not run keeps the gate open, unless it is optional or manual", () => {
  const pass = { status: "PASS" };
  assert.equal(exitCodeFor([pass, { status: "MANUAL" }]), 0);
  assert.equal(exitCodeFor([pass, { status: "UNAVAILABLE", optional: true }]), 0);
  assert.equal(exitCodeFor([pass, { status: "UNAVAILABLE" }]), 2);
  assert.equal(exitCodeFor([{ status: "UNAVAILABLE" }, { status: "FAIL" }]), 1);
});

test("a sign-in the runner cannot do is UNAVAILABLE, not a failed check", async () => {
  const configured = (method) =>
    createClient({
      baseUrl: "https://api.example.test",
      fetchFn: async () => json({ method }),
    });
  const password = { kind: "password", firebase: { api_key: "public-key" } };
  await assert.rejects(configured(password).signIn("owner@example.test"), Unavailable);
  await assert.rejects(
    configured({ kind: "oidc" }).signIn("owner@example.test", "pw"),
    Unavailable,
  );
});
