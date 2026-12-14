import { execFileSync } from "node:child_process";
import { readFile } from "node:fs/promises";
import { GoogleAuth } from "google-auth-library";
import { GoogleGenAI } from "@google/genai";
import { AdkGroundedModel } from "@everlast-lm/api/testing";
import {
  createOcrEngine,
  createVertexClient,
  resolveEnterpriseGeminiConfig,
  vertexConfigFromEnv,
  VertexEmbedder,
} from "@everlast-lm/cloud";
import { createTestDatabase } from "@everlast-lm/db/testing";
import { assertDevOnlyEnvironment } from "@everlast-lm/testkit/live-fixtures";
import {
  assertDatasetMinimums,
  buildGoldenDataset,
  corpusHash,
  datasetCounts,
  datasetHash,
  DATASET_VERSION,
  releaseSample,
  RELEASE_SAMPLE_SIZE,
} from "./dataset.ts";
import { VertexJudge } from "./judge.ts";
import { buildGateReport, renderMarkdown, writeGateReport, type UiGateEvidence } from "./report.ts";
import { runResponseLengthEval } from "./response-length.ts";
import { runEvaluation } from "./runner.ts";
import { runSecurityPreflight } from "./security-preflight.ts";
import { renderStudioGate, runStudioReportsReleaseGate } from "./studio-gate.ts";

/**
 * `pnpm eval:judged` (NFR-EVAL-01..04, NFR-SEC-01; Gate v4.5 check a) — the fixed stratified release sample
 * against the real Vertex AI model, embeddings and judge, on a local PostgreSQL (`TEST_DATABASE_URL`). Exits 2
 * (UNAVAILABLE) without credentials; never reports a pass it did not run. `--smoke` runs 5 cases as a diagnostic.
 * The deterministic suites of every PR are `pnpm eval:deterministic`.
 */

const arg = (name: string) => {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
};

function unavailable(reason: string): never {
  console.error(`[UNAVAILABLE] eval:judged: ${reason}`);
  process.exit(2);
}

function usage(message: string): never {
  console.error(message);
  process.exit(64);
}

if (process.argv[2] !== "release") {
  usage("usage: cli.ts release [--out reports] [--concurrency N] [--smoke] [--cases ID,ID]");
}
const outDir = arg("out") ?? "reports";
const concurrency = Number(arg("concurrency") ?? 4);
const smoke = process.argv.includes("--smoke");
const onlyCases = arg("cases")
  ?.split(",")
  .map((x) => x.trim())
  .filter(Boolean);
if (process.argv.includes("--cases") && !onlyCases?.length) {
  usage("--cases requires a comma-separated list of case IDs");
}
const diagnostic = smoke || onlyCases !== undefined;

const cases = buildGoldenDataset();
assertDatasetMinimums(cases);

function selectCases() {
  if (onlyCases) return cases.filter((c) => onlyCases.includes(c.id));
  // Release evidence uses the fixed stratified 50-case sample (Constitution v2.0.0).
  return releaseSample(cases, smoke ? 5 : RELEASE_SAMPLE_SIZE);
}
const selected = selectCases();
if (onlyCases?.some((id) => !selected.some((c) => c.id === id))) {
  usage("--cases contains an unknown case ID");
}

try {
  assertDevOnlyEnvironment(process.env);
  vertexConfigFromEnv();
  resolveEnterpriseGeminiConfig("flash");
  resolveEnterpriseGeminiConfig("flash-lite");
} catch (err) {
  unavailable(err instanceof Error ? err.message : String(err));
}
try {
  await new GoogleAuth({
    scopes: ["https://www.googleapis.com/auth/cloud-platform"],
  }).getAccessToken();
} catch (err) {
  const reason = err instanceof Error ? err.message.split("\n")[0] : String(err);
  unavailable(
    `no Application Default Credentials (${reason ?? "unknown"}); run gcloud auth application-default login`,
  );
}
if (!process.env.TEST_DATABASE_URL) {
  unavailable("TEST_DATABASE_URL is not set (start a local PostgreSQL with pgvector)");
}

function commit(): string {
  try {
    const sha = execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim();
    const dirty = execFileSync("git", ["status", "--porcelain"], { encoding: "utf8" }).trim();
    return dirty ? `${sha}+dirty` : sha;
  } catch {
    return process.env.GITHUB_SHA ?? "unknown";
  }
}

async function readUiEvidence(): Promise<UiGateEvidence> {
  try {
    return JSON.parse(await readFile(`${outDir}/gate-v1-ui.json`, "utf8")) as UiGateEvidence;
  } catch {
    return {};
  }
}

const log = (line: string) => console.log(`[eval] ${line}`);

interface ClientIdentity {
  vertexai: boolean;
  apiKey?: string;
  location?: string;
  project?: string;
}
const pick = (c: ClientIdentity) => ({
  vertexai: c.vertexai,
  apiKey: c.apiKey,
  location: c.location,
  project: c.project,
});

const candidate = commit();
const db = await createTestDatabase();
let exitCode: number;
try {
  const vertex = vertexConfigFromEnv();
  const client = createVertexClient(vertex);
  const embedder = new VertexEmbedder({ client, model: process.env.EMBEDDING_MODEL });
  const chatRoute = resolveEnterpriseGeminiConfig("flash");
  const judgeRoute = resolveEnterpriseGeminiConfig("flash-lite");
  const chat = new AdkGroundedModel({
    ...chatRoute.clientOptions,
    model: chatRoute.model,
    thinkingConfig: chatRoute.thinkingConfig,
  });
  const judgeClient = new GoogleGenAI(judgeRoute.clientOptions);
  const judge = new VertexJudge({
    client: judgeClient,
    model: judgeRoute.model,
    thinkingConfig: judgeRoute.thinkingConfig,
  });
  const ocr = createOcrEngine();
  const regionalClient = client as unknown as {
    apiClient: ClientIdentity & { getBaseUrl: () => string };
  } & ClientIdentity;
  const preflight = await runSecurityPreflight({
    env: process.env,
    clients: [
      {
        name: "chat",
        purpose: `Grounded chat (${chat.id})`,
        ...pick(chat.llm.apiClient as unknown as ClientIdentity),
        route: "gemini",
        endpoint: chatRoute.clientOptions.httpOptions.baseUrl,
      },
      {
        name: "embedding",
        purpose: `Embeddings (${embedder.model})`,
        ...pick(regionalClient),
        route: "regional",
        endpoint: regionalClient.apiClient.getBaseUrl(),
      },
      {
        name: "judge",
        purpose: `Eval judge (${judge.model})`,
        ...pick(judgeClient as unknown as ClientIdentity),
        route: "gemini",
        endpoint: judgeRoute.clientOptions.httpOptions.baseUrl,
      },
    ],
    ocr,
    live: true,
  });
  if (!preflight.passed) {
    const failed = preflight.checks.filter((check) => check.status !== "pass");
    throw new Error(
      `NFR-SEC-01 preflight failed before inference: ${failed.map((check) => check.id).join(", ")}`,
    );
  }

  const run = await runEvaluation(
    {
      pool: db.pool,
      embedder,
      model: chat,
      ocr,
      judge,
      concurrency,
      log,
      measureResponseLength: !diagnostic,
    },
    selected,
  );
  const report = buildGateReport({
    mode: "release",
    commit: candidate,
    run,
    preflight,
    ui: await readUiEvidence(),
    dataset: {
      version: DATASET_VERSION,
      hash: datasetHash(cases),
      corpus_hash: corpusHash(),
      counts: datasetCounts(selected),
      sample: diagnostic
        ? null
        : {
            size: RELEASE_SAMPLE_SIZE,
            method: "stratified-largest-remainder-v1",
            case_ids: selected.map((c) => c.id),
          },
    },
    models: {
      chat: chat.id,
      embedding: `vertex:${vertex.location}:${embedder.model}`,
      judge: `vertex:${judgeRoute.clientOptions.location}:${judge.model}`,
      ocr: ocr.name,
    },
    responseLength: run.responseLength ?? (await runResponseLengthEval(null, selected)),
    diagnostic,
  });
  await writeGateReport(report, diagnostic ? `${outDir}/diagnostic` : outDir);
  console.log(renderMarkdown(report));
  const passed = diagnostic
    ? report.state !== "GateFailed" && report.criteria.gate2_evaluation.status === "pass"
    : report.state === "GatePassed";
  exitCode = passed ? 0 : 1;

  // Gate v2.0 #3 (FR-ST-10): all four report templates through the Studio runtime path on Vertex AI Flash.
  if (!onlyCases) {
    const studio = await runStudioReportsReleaseGate(process.env);
    if (studio.status === "ran") {
      for (const line of renderStudioGate(studio.result)) log(line);
      if (!studio.result.passed) exitCode = 1;
    } else {
      log(`[UNAVAILABLE] Gate v2.0 #3 Studio reports (Vertex Flash): ${studio.reason}`);
    }
  }
} finally {
  await db.drop();
}
process.exit(exitCode);
