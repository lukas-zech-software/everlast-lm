import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createInMemoryTelemetry, kindOf } from "@everlast-lm/testkit/telemetry";
import { startGoogleDouble, type GoogleDoubleRequest } from "@everlast-lm/testkit/google-double";

/**
 * [021-observability-telemetry] T043 (worker part) — Model Armor, Cloud Run jobs, Drive, Secret Manager, OAuth and
 * Speech calls of the worker adapters yield CLIENT spans with their registry service (never `other`) and operation
 * (US2 scenario 2, FR-012, NFR-OBS-02). Google is a TEST DOUBLE (`startGoogleDouble`); nothing leaves the machine.
 */

const telemetry = await createInMemoryTelemetry({ serviceName: "worker" });
const { trace } = await import("@opentelemetry/api");
const { ModelArmorScreener } = await import("../src/ingestion/screening.ts");
const { CloudRunJobRenderer } = await import("../src/ingestion/render-client.ts");
const { GoogleDriveRestApi, SecretManagerTokenProvider } =
  await import("../src/ingestion/drive.ts");
const { SpeechV2Transcriber } = await import("../src/ingestion/media.ts");

const PROJECT = "everlast-test";

function reply(request: GoogleDoubleRequest) {
  const { path } = request;
  if (path.endsWith(":sanitizeUserPrompt")) {
    return { json: { sanitizationResult: { filterMatchState: "NO_MATCH_FOUND" } } };
  }
  if (path.endsWith(":run")) {
    return {
      json: { name: `projects/${PROJECT}/locations/europe-west4/operations/o1`, done: false },
    };
  }
  if (path.endsWith("/operations/o1")) return { json: { name: "o1", done: true } };
  if (path.endsWith(":access")) {
    return { json: { payload: { data: Buffer.from("refresh-token").toString("base64") } } };
  }
  if (request.host === "oauth2.googleapis.com" && request.body.includes("refresh_token")) {
    return { json: { access_token: "drive-access", expires_in: 3600, token_type: "Bearer" } };
  }
  if (path.startsWith("/drive/v3/files/f1?")) {
    return { json: { id: "f1", name: "Doc", mimeType: "application/vnd.google-apps.document" } };
  }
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

async function within(name: string, fn: () => Promise<unknown>): Promise<void> {
  await trace.getTracer("test").startActiveSpan(name, async (span) => {
    try {
      await fn();
    } catch {
      // The double's minimal answers may not satisfy every adapter; the request was still made.
    } finally {
      span.end();
    }
  });
}

describe("worker Google client spans (FR-012)", () => {
  it("classifies Model Armor, Cloud Run, Drive, Secret Manager, OAuth and Speech calls", async () => {
    await within("screen", () =>
      new ModelArmorScreener({
        projectId: PROJECT,
        location: "europe-west4",
        templateId: "t",
      }).screen(["hello"]),
    );
    await within("render", () =>
      new CloudRunJobRenderer({
        projectId: PROJECT,
        location: "europe-west4",
        jobName: "render",
        pollMs: 1,
        timeoutMs: 2_000,
        storage: {
          stat: () =>
            Promise.resolve({
              name: "out",
              generation: "1",
              size: 1,
              contentType: "application/pdf",
            }),
        } as never,
      }).runToObject(
        "office-to-pdf",
        { name: "notebooks/n/sources/s/raw.docx", generation: "1" },
        null,
      ),
    );
    await within("drive", async () => {
      const token = await new SecretManagerTokenProvider({
        clientId: "client",
        clientSecret: () => Promise.resolve("secret"),
      }).accessToken({ id: "c1", secret_ref: `projects/${PROJECT}/secrets/s/versions/latest` });
      const drive = new GoogleDriveRestApi();
      await drive.getMetadata(token, "f1").catch(() => undefined);
      await drive.exportFile(token, "f1", "application/pdf");
    });
    await within("speech", () =>
      new SpeechV2Transcriber({
        projectId: PROJECT,
        location: "europe-west4",
        bucket: "b",
        pollMs: 1,
        timeoutMs: 2_000,
      }).transcribe({
        object: { name: "notebooks/n/sources/s/a.flac", generation: "1" },
        mediaType: "audio/flac",
        durationMs: 1_000,
      }),
    );

    const spans = telemetry
      .spans()
      .filter(
        (s) => kindOf(s) === "CLIENT" && typeof s.attributes["gcp.client.service"] === "string",
      );
    const seen = spans.map(
      (s) =>
        `${String(s.attributes["gcp.client.service"])}/${String(s.attributes["everlast.gcp.operation"])}`,
    );
    for (const expected of [
      "modelarmor/sanitize_user_prompt",
      "run/run_job",
      "run/get_operation",
      "secretmanager/access_version",
      "oauth2/token",
      "drive/files_get",
      "drive/files_export",
    ]) {
      expect(seen, expected).toContain(expected);
    }
    expect(
      seen.some((s) => /^speech\/(?:recognize|batch_recognize)$/.test(s)),
      seen.join(","),
    ).toBe(true);
    expect(seen.filter((s) => s.startsWith("other/") || s.endsWith("/other"))).toEqual([]);
  });
});
