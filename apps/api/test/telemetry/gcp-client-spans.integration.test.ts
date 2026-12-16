import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createInMemoryTelemetry, kindOf } from "@everlast-lm/testkit/telemetry";
import { startGoogleDouble, type GoogleDoubleRequest } from "@everlast-lm/testkit/google-double";

/**
 * [021-observability-telemetry] T043 — every Google Cloud call of the API's adapters yields a CLIENT span with its
 * registry service (never `other`) and operation; a retried call yields one span per attempt; `pg` spans are
 * `cloudsql` (US2 scenario 2, FR-012, edge case "Retries", NFR-OBS-02).
 *
 * Google is a TEST DOUBLE (`startGoogleDouble`): `fetch` and `node:https` are routed to a local server, and a
 * generated service-account key stands in for ADC. No request leaves the machine (D24).
 */

const telemetry = await createInMemoryTelemetry({ serviceName: "api" });
// Everything that loads `pg`, `http` clients or the adapters is imported after the SDK started (research R5).
const { trace } = await import("@opentelemetry/api");
const { runWithFeature } = await import("@everlast-lm/telemetry");
const pg = (await import("pg")).default;
const { testDatabaseUrl } = await import("@everlast-lm/db/testing");
const { GcsObjectStorage, VertexStructuredGenerationClient, VertexEmbedder, DocumentAiOcr } =
  await import("@everlast-lm/cloud");
const { GoogleGenAI } = await import("@google/genai");
const { AgentPlatformSandboxRuntime } = await import("../../src/chat/execution/runtime.ts");
const { GoogleSecureTokenKeys, IdentityToolkitRevocationChecker } =
  await import("../../src/auth/identity.ts");
const { createGoogleDriveOAuthFromEnv } = await import("../../src/cloud/google-drive-oauth.ts");
const { createJobNotifierFromEnv } = await import("../../src/cloud/job-notifier.ts");

const PROJECT = "everlast-test";
const EMBEDDING = Array.from({ length: 768 }, () => 0.01);
let embedFailuresLeft = 0;

function reply(request: GoogleDoubleRequest) {
  const { path, body } = request;
  if (request.host === "oauth2.googleapis.com" && body.includes("authorization_code")) {
    return {
      json: {
        access_token: "drive-access",
        refresh_token: "drive-refresh",
        scope: "https://www.googleapis.com/auth/drive.file",
        expires_in: 3600,
        token_type: "Bearer",
      },
    };
  }
  if (/:(?:predict|embedContent)$/.test(path)) {
    if (embedFailuresLeft > 0) {
      embedFailuresLeft -= 1;
      return { status: 503, json: { error: { code: 503, status: "UNAVAILABLE" } } };
    }
    return {
      json: {
        predictions: [{ embeddings: { values: EMBEDDING, statistics: { token_count: 3 } } }],
        embeddings: [{ values: EMBEDDING }],
      },
    };
  }
  if (path.endsWith(":generateContent")) {
    return {
      json: {
        candidates: [
          { content: { role: "model", parts: [{ text: '{"ok":1}' }] }, finishReason: "STOP" },
        ],
        usageMetadata: { promptTokenCount: 5, candidatesTokenCount: 2 },
      },
    };
  }
  if (path.includes("/sandboxEnvironments"))
    return { json: { name: "op", done: true, error: { code: 9 } } };
  if (path.startsWith("/upload/storage/")) {
    return {
      json: { name: "x", bucket: "b", generation: "1", size: "2", contentType: "text/plain" },
    };
  }
  if (path.startsWith("/storage/v1/b/b/o/")) {
    return {
      json: { name: "x", bucket: "b", generation: "1", size: "2", contentType: "text/plain" },
    };
  }
  if (path.endsWith("accounts:lookup"))
    return { json: { users: [{ localId: "u", validSince: "0" }] } };
  if (path.includes(":process")) return { json: { document: { text: "", pages: [] } } };
  if (path.includes("/secrets"))
    return { json: { name: `projects/${PROJECT}/secrets/s/versions/1` } };
  return undefined;
}

const google = await startGoogleDouble(reply);
const saved = { ...process.env };

beforeAll(() => {
  process.env.GOOGLE_APPLICATION_CREDENTIALS = google.credentialsFile;
  delete process.env.GOOGLE_CLOUD_PROJECT;
  delete process.env.GCLOUD_PROJECT;
});

afterAll(async () => {
  process.env = saved;
  await google.close();
  await telemetry.stop();
});

/**
 * Runs `fn` inside a parent span (pg needs one) and swallows adapter-level failures: spans are the subject. Like every
 * production call site, it sets a feature, so the token metrics carry their required `everlast.feature` (live-check).
 */
async function within(name: string, fn: () => Promise<unknown>): Promise<void> {
  await trace.getTracer("test").startActiveSpan(name, async (span) => {
    try {
      await runWithFeature("chat", fn);
    } catch {
      // The double's minimal answers may not satisfy every adapter; the request was still made.
    } finally {
      span.end();
    }
  });
}

function googleClientSpans() {
  return telemetry
    .spans()
    .filter(
      (s) => kindOf(s) === "CLIENT" && typeof s.attributes["gcp.client.service"] === "string",
    );
}

async function waitFor(predicate: () => boolean, timeoutMs = 5_000): Promise<void> {
  const until = Date.now() + timeoutMs;
  while (!predicate()) {
    if (Date.now() > until) throw new Error("timed out waiting for the Google double");
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
}

function isGoogleApiHost(host: unknown): boolean {
  return (
    typeof host === "string" && (host === "googleapis.com" || host.endsWith(".googleapis.com"))
  );
}

describe("Google client spans (FR-012, US2 scenario 2)", () => {
  it("counts Google API hosts on a domain boundary only (NFR-OBS-02)", () => {
    expect(isGoogleApiHost("googleapis.com")).toBe(true);
    expect(isGoogleApiHost("aiplatform.eu.rep.googleapis.com")).toBe(true);
    expect(isGoogleApiHost("nongoogleapis.com")).toBe(false);
    expect(isGoogleApiHost(undefined)).toBe(false);
  });

  it("classifies every adapter call to its service and operation", async () => {
    await within("vertex", () =>
      new VertexStructuredGenerationClient({
        role: "flash-lite",
        env: { VERTEX_PROJECT: PROJECT },
      }).generateStructured({
        contents: { q: 1 },
        responseSchema: {},
        schema: { safeParse: (v: unknown) => ({ success: true as const, data: v }) },
      }),
    );
    await within("sandbox", async () => {
      const runtime = new AgentPlatformSandboxRuntime({
        reasoningEngine: `projects/${PROJECT}/locations/europe-west4/reasoningEngines/1`,
        location: "europe-west4",
        accessToken: () => Promise.resolve("test"),
      });
      await runtime.create("attempt-1").catch(() => undefined);
      await runtime.destroy({
        name: `projects/${PROJECT}/locations/europe-west4/reasoningEngines/1/sandboxEnvironments/s1`,
      });
    });
    await within("storage", async () => {
      const storage = new GcsObjectStorage({ bucket: "b" });
      await storage.write("x", Buffer.from("hi"), "text/plain").catch(() => undefined);
      await storage.read("x").catch(() => undefined);
      await storage.stat("x").catch(() => undefined);
      await storage.deleteVersion("x", "1");
    });
    await within("identity", () =>
      new IdentityToolkitRevocationChecker({ projectId: PROJECT }).isRevoked("u", 1),
    );
    await within("securetoken", () =>
      new GoogleSecureTokenKeys({ minRefreshIntervalMs: 0 }).getKey("kid"),
    );
    await within("drive-oauth", () =>
      createGoogleDriveOAuthFromEnv({
        GOOGLE_OAUTH_CLIENT_ID: "client",
        DELEGATED_OAUTH_CLIENT_SECRET: "secret",
        PUBLIC_BASE_URL: "http://127.0.0.1:3000",
        GCP_PROJECT_ID: PROJECT,
      })!.exchangeAndStore("00000000-0000-4000-8000-000000000001", "code", "verifier"),
    );
    await within("documentai", () =>
      new DocumentAiOcr({ project: PROJECT, location: "eu", processorId: "p" }).recognize(
        Buffer.from("%PDF"),
        [1],
      ),
    );
    await within("cloudtasks", async () => {
      createJobNotifierFromEnv({
        K_SERVICE: "api",
        WORKER_INTERNAL_URL: "https://worker.example.test",
        CLOUD_TASKS_INGESTION_QUEUE: "q",
        CLOUD_TASKS_INVOKER_SA_EMAIL: "invoker@everlast-test.iam.gserviceaccount.com",
        GCP_PROJECT_ID: PROJECT,
      })();
      await waitFor(() => google.requests().some((r) => r.host === "cloudtasks.googleapis.com"));
      await waitFor(() =>
        googleClientSpans().some((s) => s.attributes["gcp.client.service"] === "cloudtasks"),
      );
    });

    const seen = new Set(
      googleClientSpans().map(
        (s) =>
          `${String(s.attributes["gcp.client.service"])}/${String(s.attributes["everlast.gcp.operation"])}`,
      ),
    );
    for (const expected of [
      "aiplatform/generate_content",
      "aiplatform/sandbox_create",
      "aiplatform/sandbox_delete",
      "storage/upload",
      "storage/get_metadata",
      "storage/download",
      "storage/delete",
      "identitytoolkit/accounts_lookup",
      "securetoken/public_keys",
      "oauth2/token",
      "secretmanager/create_secret",
      "secretmanager/add_version",
      "documentai/process",
      "cloudtasks/create_task",
    ]) {
      expect([...seen], expected).toContain(expected);
    }
    const googleHosts = telemetry
      .spans()
      .filter((s) => kindOf(s) === "CLIENT" && isGoogleApiHost(s.attributes["server.address"]));
    expect(googleHosts.length).toBeGreaterThan(0);
    for (const span of googleHosts) {
      expect(span.attributes["gcp.client.service"], span.name).not.toBe("other");
      expect(span.attributes["everlast.gcp.operation"], span.name).toEqual(expect.any(String));
    }
    // Every Google request the double saw was traced, token exchanges included.
    expect(google.requests().length).toBeLessThanOrEqual(googleHosts.length);
  });

  it("records one span per attempt of a retried call", async () => {
    await telemetry.reset();
    embedFailuresLeft = 1;
    const embedder = new VertexEmbedder({
      client: new GoogleGenAI({ vertexai: true, project: PROJECT, location: "europe-west4" }),
      model: "gemini-embedding-001",
    });
    await within("embed", () => embedder.embed(["hello"], "RETRIEVAL_QUERY", { maxAttempts: 2 }));
    const attempts = googleClientSpans().filter(
      (s) => s.attributes["everlast.gcp.operation"] === "embed_content",
    );
    expect(attempts.map((s) => s.attributes["http.response.status_code"])).toEqual([503, 200]);
  });

  it("marks pg spans as Cloud SQL", async () => {
    await telemetry.reset();
    const pool = new pg.Pool({ connectionString: testDatabaseUrl(), max: 1 });
    try {
      await within("db", () => pool.query("SELECT 1"));
    } finally {
      await pool.end();
    }
    const query = telemetry
      .spans()
      .find(
        (s) =>
          s.attributes["db.system.name"] === "postgresql" &&
          kindOf(s) === "CLIENT" &&
          s.attributes["everlast.gcp.operation"] === "query",
      );
    expect(query?.attributes["gcp.client.service"]).toBe("cloudsql");
  });
});
