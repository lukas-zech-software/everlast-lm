#!/usr/bin/env node
/**
 * Gate v4.5 live evaluation and dev smoke runner (`dev` environment only; SRS §5.4, NFR-PERF-01, NFR-EVAL-01/03,
 * D24, D27). Usage: `pnpm test:cloud:dev [--only gate,judged,latency,extras] [--warmup-api] [--audio-fixture file]`
 *
 * Settings (environment):
 *   GATE_API_URL          API origin of the deployment (`tofu output api_origin`); a localhost URL rehearses the
 *                         stages against a local backend without touching Google Cloud.
 *   GATE_WEB_URL          Web origin (`tofu output web_origin`), printed with the browser checklist.
 *   GATE_EMAIL            An existing account that may be used for test notebooks (deleted afterwards).
 *   GATE_PASSWORD         Its password (not needed for local sign-in).
 *   GATE_SAMPLES          Latency samples per item, default and minimum 5.
 *   AUDIO_SMOKE_FIXTURE   The 5-minute reference recording for the ASR check.
 *   TEST_DATABASE_URL     Local PostgreSQL for the judged run.
 *   VERTEX_PROJECT, VERTEX_LOCATION and Application Default Credentials for the judged run.
 *
 * Exit 0: every gate check that can run by script passed (the browser checklist stays manual); 1: a check failed;
 * 2: a gate check did not run. The report is written to `reports/gate-v4.5-live.json`.
 */
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import {
  assertDevOnlyEnvironment,
  ensureDevEnvironmentForTests,
} from "../packages/testkit/src/live-fixtures.ts";
import { createClient, Unavailable } from "./cloud-dev/api.mjs";
import { runLatencyChecks } from "./cloud-dev/latency.mjs";
import { exitCodeFor, MIN_SAMPLES } from "./cloud-dev/measure.mjs";
import { STAGES } from "./cloud-dev/stages.mjs";

const arg = (name) => {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
};

try {
  assertDevOnlyEnvironment(process.env);
} catch (err) {
  console.error(
    `[UNAVAILABLE] test:cloud:dev: ${err instanceof Error ? err.message : String(err)}`,
  );
  process.exit(2);
}

const env = { ...process.env, EVERLAST_ENV: process.env.EVERLAST_ENV ?? "dev" };
delete env.GEMINI_API_KEY;
delete env.GOOGLE_API_KEY;
delete env.GOOGLE_GENAI_API_KEY;

const selected = new Set((arg("only") ?? "gate,judged,latency,extras").split(","));
const audioFixture = arg("audio-fixture") ?? env.AUDIO_SMOKE_FIXTURE;
const samples = Math.max(MIN_SAMPLES, Number(env.GATE_SAMPLES) || MIN_SAMPLES);
const apiUrl = env.GATE_API_URL;
const local = Boolean(apiUrl) && ["localhost", "127.0.0.1"].includes(new URL(apiUrl).hostname);

const results = [];
function record(result) {
  results.push(result);
  console.log(`[${result.status}] ${result.name}${result.detail ? `: ${result.detail}` : ""}`);
}
const reason = (err) => (err instanceof Error ? err.message : String(err));

let lease = { restore: () => Promise.resolve() };
// The judged run is local; only checks against the deployment need `dev` started.
if (!local && ["gate", "latency", "extras"].some((part) => selected.has(part))) {
  try {
    lease = await ensureDevEnvironmentForTests({
      env,
      warmupApi: process.argv.includes("--warmup-api"),
    });
  } catch (err) {
    console.error(`[UNAVAILABLE] test:cloud:dev: ${reason(err)}`);
    process.exit(2);
  }
}

const BOOT = "Boot and sign-in (/readyz, /auth/config)";

async function signedInClient() {
  const client = createClient({ baseUrl: apiUrl });
  try {
    await client.call("GET", "/readyz");
    await client.signIn(env.GATE_EMAIL, env.GATE_PASSWORD);
  } catch (err) {
    const status = err instanceof Unavailable ? "UNAVAILABLE" : "FAIL";
    record({ name: BOOT, status, detail: reason(err) });
    return undefined;
  }
  record({ name: BOOT, status: "PASS" });
  return client;
}

async function runGateStages(ctx) {
  for (const [name, stage] of STAGES) {
    try {
      record({ name, status: "PASS", detail: await stage(ctx) });
    } catch (err) {
      record({ name, status: "FAIL", detail: reason(err) });
    }
  }
}

async function runLatency({ client, cleanup }) {
  try {
    await runLatencyChecks({ client, cleanup, audioFixture, samples, record });
  } catch (err) {
    record({ name: "latency spot checks", status: "FAIL", detail: reason(err) });
  }
}

async function deleteNotebooks(client, notebooks) {
  for (const notebook of notebooks) {
    await client.call("DELETE", `/api/notebooks/${notebook}`).catch((err) => {
      console.warn(`cleanup: notebook ${notebook} not deleted (${reason(err)})`);
    });
  }
}

/** Gate v4.5 (2): boot and sign-in, the Gate v4.0 stages, then the latency spot checks (b). */
async function runApiChecks() {
  const parts = [
    ["gate", "API stages", runGateStages],
    ["latency", "latency spot checks", runLatency],
  ].filter(([part]) => selected.has(part));
  if (parts.length === 0) return;
  if (!apiUrl || !env.GATE_EMAIL) {
    const detail = "set GATE_API_URL and GATE_EMAIL";
    for (const [, name] of parts) record({ name, status: "UNAVAILABLE", detail });
    return;
  }
  const client = await signedInClient();
  if (!client) return;
  const ctx = { client, cleanup: [] };
  try {
    for (const [, , run] of parts) await run(ctx);
  } finally {
    await deleteNotebooks(client, ctx.cleanup);
  }
}

function runStep(name, command, args, { optional = false, extraEnv = {} } = {}) {
  console.log(`\n=== [dev-cloud] ${name} ===`);
  const res = spawnSync(command, args, {
    stdio: "inherit",
    env: { ...env, EVERLAST_START_DEV_APPROVED: "1", ...extraEnv },
  });
  const status = { 0: "PASS", 2: "UNAVAILABLE" }[res.status] ?? "FAIL";
  record({ name, status, optional });
  return status;
}

const skipped = (name, detail) => record({ name, status: "UNAVAILABLE", detail, optional: true });

/** Gate v4.5 (a): NFR-EVAL-01 < 10 %, NFR-EVAL-03 >= 90 % on the release sample, with the UI evidence it needs. */
function runJudged() {
  const name = "Judged evals (NFR-EVAL-01 < 10 %, NFR-EVAL-03 >= 90 %)";
  if (!env.TEST_DATABASE_URL) {
    record({ name, status: "UNAVAILABLE", detail: "set TEST_DATABASE_URL" });
    return;
  }
  const ui = runStep("Gate v1.0 UI evidence (gate-v1.spec.ts)", "pnpm", [
    "exec",
    "playwright",
    "test",
    "apps/web/test/e2e/gate-v1.spec.ts",
    "--project=chromium",
  ]);
  if (ui === "PASS") runStep(name, "pnpm", ["eval:judged"]);
  else record({ name, status: "UNAVAILABLE", detail: "no UI evidence" });
}

/** Provider smoke checks of earlier releases; informative, not part of Gate v4.5. */
function runExtras() {
  runStep(
    "Studio mindmap and data table live (eval:v3-studio --smoke)",
    "node",
    ["scripts/eval-v3-studio.mjs", "--smoke"],
    { optional: true },
  );

  if (audioFixture && existsSync(audioFixture)) {
    runStep(
      "Speech V2 transcription live (eval:v3-audio --smoke)",
      "node",
      ["scripts/eval-v3-audio.mjs", "--smoke", "--fixture", audioFixture],
      { optional: true },
    );
  } else {
    skipped("Speech V2 transcription live", "no audio fixture");
  }

  const bucket = env.WORKSPACE_IT_BUCKET ?? env.GCS_WORKSPACE_BUCKET ?? env.STORAGE_BUCKET;
  if (env.WORKSPACE_STORAGE_IT === "1" || (bucket && env.TEST_DATABASE_URL)) {
    runStep(
      "GCS signed PUT and versioned cleanup (notebook-cleanup.integration)",
      "pnpm",
      ["vitest", "run", "apps/worker/test/notebook-cleanup.integration.test.ts"],
      { optional: true, extraEnv: { WORKSPACE_STORAGE_IT: "1" } },
    );
  } else {
    skipped("GCS signed PUT and versioned cleanup", "no test bucket");
  }

  if (env.WORKSPACE_IDENTITY_IT === "1" && env.WORKSPACE_IT_API_KEY && env.WORKSPACE_IT_EMAIL) {
    runStep(
      "Identity Platform sign-in and revocation (identity.integration)",
      "pnpm",
      ["vitest", "run", "apps/api/test/identity.integration.test.ts"],
      { optional: true, extraEnv: { WORKSPACE_IDENTITY_IT: "1" } },
    );
  } else {
    skipped("Identity Platform sign-in and revocation", "not enabled");
  }
}

try {
  await runApiChecks();
  if (selected.has("judged")) runJudged();
  if (selected.has("extras")) runExtras();
} finally {
  await lease.restore();
}

/** Gate v4.5 (c): done by a person in a browser. */
const checklist = [
  `open ${env.GATE_WEB_URL ?? "the web origin (`tofu output web_origin`)"} and sign in`,
  "open a notebook with a Ready source",
  "ask one question and click the citation of the answer",
  'add a source, choose "Google Drive" and see the Google Picker open',
];
console.log("\n=== Gate v4.5 (c) browser smoke test (manual) ===");
checklist.forEach((line, i) => console.log(`  ${i + 1}. ${line}`));
record({ name: "Browser smoke test (checklist above)", status: "MANUAL" });

console.log("\n=== Summary ===");
for (const r of results) {
  console.log(`  [${r.status}] ${r.name}${r.optional ? " (optional)" : ""}`);
}
mkdirSync("reports", { recursive: true });
writeFileSync(
  "reports/gate-v4.5-live.json",
  `${JSON.stringify(
    {
      commit: execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim(),
      timestamp: new Date().toISOString(),
      api: apiUrl ?? null,
      results,
    },
    null,
    2,
  )}\n`,
);
process.exitCode = exitCodeFor(results);
