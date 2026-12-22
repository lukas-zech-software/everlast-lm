#!/usr/bin/env node
/**
 * TEST-ONLY: serves the built backend harness (`apps/api/dist/testing/index.js`) with an in-process
 * `@everlast-lm/worker` drainer, `LocalObjectStorage`, `HashingTestEmbedder`, deterministic `FixtureModel` and
 * `DeterministicStructuredModel`, `DeterministicReportModel` for the two-server Playwright E2E suite (FR-PL-01,
 * FR-SI-01..05, FR-GC-01..06, FR-GC-08, FR-ST-08..10, FR-ST-18, FR-WM-02, Gate v1.0, v2.0 and v3.0 journeys).
 * Provider doubles of the v3 journeys are in e2e-doubles.mjs.
 * Creates a fresh migrated PostgreSQL database from `TEST_DATABASE_URL` and cleans it up on exit.
 */
import { existsSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const testingEntry = join(ROOT, "apps/api/dist/testing/index.js");
if (!existsSync(testingEntry)) {
  console.error(
    "apps/api/dist/testing/index.js is missing: run `pnpm --filter @everlast-lm/api build` first.",
  );
  process.exit(1);
}

const [
  { createTestApp, DeterministicReportModel, DeterministicStructuredModel },
  { createTestDatabase, seedTestGuestInvitation },
  { GcsGuestGateStorage, HashingTestEmbedder, LocalObjectStorage },
  { createWorkerHandler },
  { createDurableStudioRunner },
  {
    DeterministicMindmapModel,
    DeterministicDataTableModel,
    DeterministicFlashcardsModel,
    DeterministicQuizModel,
    DeterministicLearningOverviewModel,
    DeterministicSlideDeckModel,
    DeterministicInfographicModel,
  },
  doubles,
] = await Promise.all([
  import(pathToFileURL(testingEntry).href),
  import(pathToFileURL(join(ROOT, "packages/db/src/testing.ts")).href),
  import(pathToFileURL(join(ROOT, "packages/cloud/src/index.ts")).href),
  import(pathToFileURL(join(ROOT, "apps/worker/src/index.ts")).href),
  import(pathToFileURL(join(ROOT, "packages/studio/src/index.ts")).href),
  import(pathToFileURL(join(ROOT, "packages/studio/src/testing.ts")).href),
  import(pathToFileURL(join(ROOT, "scripts/e2e-doubles.mjs")).href),
]);

const STOP = new Set([
  "what",
  "which",
  "does",
  "with",
  "that",
  "this",
  "from",
  "about",
  "have",
  "there",
  "their",
  "where",
  "when",
  "summarize",
  "tell",
  "please",
  "repeat",
]);

function trimTrailingChars(value, chars) {
  let end = value.length;
  while (end > 0 && chars.includes(value.charAt(end - 1))) {
    end -= 1;
  }
  return value.slice(0, end);
}

function matchWord(text, w) {
  const lower = text.toLowerCase();
  return (
    lower.includes(w) ||
    (w.endsWith("s") && lower.includes(w.slice(0, -1))) ||
    lower.includes(`${w}s`)
  );
}

class FixtureModel {
  id = "e2e-fixture-model";

  correctCode(input) {
    return Promise.resolve(doubles.correctedCode(input));
  }

  generate({ question, chunks, history }) {
    const statistics = doubles.statisticsDraft({ question, chunks, history });
    if (statistics) return Promise.resolve(statistics);
    const words = (question.toLowerCase().match(/[\p{L}\p{N}$.]{4,}/gu) ?? [])
      .map((w) => trimTrailingChars(w, ".?"))
      .filter((w) => !STOP.has(w));
    const hits = chunks.filter((c) => words.some((w) => matchWord(c.text, w)));
    if (hits.length === 0) {
      return Promise.resolve({
        status: "not_in_sources",
        missing_topic: trimTrailingChars(question, "?.!"),
        sentences: [],
      });
    }
    return Promise.resolve({
      status: "answered",
      sentences: hits.slice(0, 8).map((c) => {
        const body =
          c.text
            .split("\n")
            .filter((line) => !line.startsWith("#"))
            .join("\n")
            .trim() || c.text;
        const candidateSentences = body.split(/(?<=[.!?])\s/);
        const matchingSentence =
          candidateSentences.find((s) => words.some((w) => matchWord(s, w))) ??
          candidateSentences[0] ??
          body;
        return {
          text: matchingSentence.slice(0, 300),
          citations: [c.chunk_id],
          kind: "claim",
        };
      }),
    });
  }
}

const port = Number(process.env.E2E_API_PORT ?? "4318");
const webPort = process.env.E2E_WEB_PORT ?? "4317";
const corsOrigin = process.env.CORS_ORIGIN ?? `http://127.0.0.1:${webPort}`;

const database = await createTestDatabase();
const storageDir = await mkdtemp(join(tmpdir(), "everlast-e2e-storage-"));
const storage = new LocalObjectStorage({
  root: storageDir,
  publicBaseUrl: `http://127.0.0.1:${String(port)}`,
});
const embedder = new HashingTestEmbedder({ NODE_ENV: "test" });
// Pedagogy and visual generators (FR-ST-12..17): the same doubles for the inline runner and the worker.
const learningModels = {
  flashcardsModel: new DeterministicFlashcardsModel(),
  quizModel: new DeterministicQuizModel(),
  learningOverviewModel: new DeterministicLearningOverviewModel(),
  slideDeckModel: new DeterministicSlideDeckModel(),
  infographicModel: new DeterministicInfographicModel(),
};
const studioModels = {
  reportModel: new DeterministicReportModel(),
  mindmapModel: new DeterministicMindmapModel(),
  dataTableModel: new DeterministicDataTableModel(),
};
const guestGate = new GcsGuestGateStorage(storage);
const control = doubles.startControlServer(port + 1, {
  async seedGuest(body = {}) {
    const seeded = await seedTestGuestInvitation(database.pool, body);
    await guestGate.putInvitationManifest({
      codeHash: seeded.codeHash,
      invitationId: seeded.invitationId,
      guestUserId: seeded.guestUserId,
      inviteExpiresAt: seeded.inviteExpiresAt,
    });
    return {
      code: seeded.code,
      guestUserId: seeded.guestUserId,
      invitationId: seeded.invitationId,
    };
  },
  async expireGuest(body = {}) {
    await database.pool.query(
      `UPDATE users SET guest_expires_at = now() - interval '1 minute' WHERE id = $1`,
      [body.guestUserId],
    );
  },
  async exhaustGuestQuota(body = {}) {
    await database.pool.query(
      `UPDATE guest_quota_ledgers SET requests_used = max_ai_requests WHERE guest_user_id = $1`,
      [body.guestUserId],
    );
  },
});
const worker = createWorkerHandler(
  {
    pool: database.pool,
    storage,
    embedder,
    ocr: { name: "none", recognize: () => Promise.resolve(new Map()) },
    adapters: doubles.adapters(storage),
    screener: doubles.screener,
    studioRunner: createDurableStudioRunner(database.pool, { ...studioModels, ...learningModels }),
  },
  { NODE_ENV: "test", GUEST_ACCESS_ENABLED: "true" },
);

let draining = Promise.resolve();
const notifyJobs = () => {
  draining = draining.then(() => worker.drain().catch(() => undefined));
};

const testApp = await createTestApp({
  databaseUrl: database.url,
  port,
  env: {
    ...process.env,
    NODE_ENV: "test",
    AUTH_MODE: "local",
    CORS_ORIGIN: corsOrigin,
    DRIVE_OAUTH_STATE_SECRET: "e2e-drive-oauth-state-secret-0123456789",
    GUEST_ACCESS_ENABLED: "true",
    GUEST_CONTACT_EMAIL: "demo-owner@example.com",
    GUEST_SESSION_SECRET: "e2e-guest-session-secret-0123456789abcdef",
  },
  overrides: {
    storage,
    embedder,
    groundedModel: new FixtureModel(),
    // Source Guides (FR-SI-02): deterministic structured double; the Ready watcher polls quickly for E2E.
    structuredModel: new DeterministicStructuredModel(),
    // Studio outputs (FR-ST-08/10/18): deterministic doubles for the inline runner (D16).
    ...studioModels,
    learningModels,
    // Deterministic rubric matching only; never calls Vertex.
    quizGrader: null,
    driveOAuthClient: doubles.driveOAuthDouble(`http://127.0.0.1:${String(port)}`),
    codeExecutionSandbox: doubles.sandbox,
    // Topic emoji (FR-WM-02): a fixed suggestion for the first Ready source; never calls Vertex.
    topicEmoji: { suggest: () => Promise.resolve("🧭") },
    curationLimits: { readyWatcherIntervalMs: 250 },
    notifyJobs,
  },
});

const timer = setInterval(notifyJobs, 500);

let stopping = false;
async function stop(code) {
  if (stopping) return;
  stopping = true;
  clearInterval(timer);
  control.close();
  await draining.catch(() => undefined);
  await testApp.close().catch(() => undefined);
  await rm(storageDir, { recursive: true, force: true }).catch(() => undefined);
  await database.drop().catch(() => undefined);
  process.exit(code);
}

for (const signal of ["SIGINT", "SIGTERM"]) {
  process.once(signal, () => void stop(0));
}
