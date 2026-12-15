import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import {
  captureLogLines,
  createInMemoryTelemetry,
  type CapturedLogLines,
  type InMemoryTelemetry,
} from "@everlast-lm/testkit/telemetry";
import { ReportGenerationError } from "../src/reports/model.ts";
import { VertexReportModel } from "../src/reports/vertex-model.ts";

/**
 * [021-observability-telemetry] T090 — content mode `full` in the Studio report model (DEV-10, D29; FR-036). Runs in
 * the `unit-full` project. Redaction points R13 (attempt failure log) and R17 (`ReportGenerationError` cause). The
 * Vertex transport is a TEST DOUBLE.
 */

const BLUEBIRD = "Project Bluebird";
let telemetry: InMemoryTelemetry;
let capture: CapturedLogLines;
beforeAll(async () => {
  telemetry = await createInMemoryTelemetry({ serviceName: "studio-full-test" });
});
afterAll(async () => {
  await telemetry.stop();
});
beforeEach(async () => {
  await telemetry.reset();
  capture = captureLogLines();
});
afterEach(() => capture.restore());

const request = {
  subtype: "briefing_doc",
  signal: new AbortController().signal,
  chunks: [
    { chunk_id: "11111111-1111-4111-8111-111111111111", text: "The treaty was signed in 1648." },
  ],
} as never;

describe("Studio report model in content mode full (R13, R17)", () => {
  it("logs the full error of a failed attempt and keeps it as the cause", async () => {
    const m = VertexReportModel.fromFactory(
      "p",
      () =>
        ({
          models: {
            generateContent: () =>
              Promise.reject(
                Object.assign(new Error(`Resource exhausted for ${BLUEBIRD}`), { status: 429 }),
              ),
            countTokens: () => Promise.resolve({ totalTokens: 10 }),
          },
        }) as never,
      { retryDelaysMs: [] },
    );
    const error = await m.extract(request).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ReportGenerationError);
    expect((error as Error).cause).toBeInstanceOf(Error);
    const attempt = capture
      .entries()
      .find((e) => e.message === "Studio report model attempt failed");
    expect(attempt).toMatchObject({
      reason: "upstream_unavailable",
      error_name: "StructuredGenerationError",
    });
    expect(JSON.stringify(attempt!.causes)).toContain(`Resource exhausted for ${BLUEBIRD}`);
  });
});
