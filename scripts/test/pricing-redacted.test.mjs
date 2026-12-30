/**
 * The pricing report needs no recorded questions or answers (FR-BI-02, NFR-SEC-01, DEV-10): records written by the
 * real telemetry code in the mode `redacted` give the report everything it reads.
 */
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { readDataset } from "../../business-intelligence/pricing/telemetry.mjs";
import { SPAN_ATTRIBUTES } from "../../packages/telemetry/src/generated/allowlist.ts";
import {
  geminiUsage,
  recordUsage,
  runWithTelemetryContext,
  TELEMETRY_CONTENT_MODE,
  withGenAiSpan,
} from "../../packages/telemetry/src/index.ts";
import { shutdownTelemetry, startTelemetry } from "../../packages/telemetry/src/sdk.ts";
import { googleApi, NOW, PLANTED, WEEK } from "./helpers/pricing.mjs";

const T = "2026-12-15T10:00:00Z";
const NOTEBOOK = "00000000-0000-4000-8000-000000000001";
const ACCOUNT = "00000000-0000-4000-8000-000000000002";
/** The collector adds the service name to every span, in both modes (infra/modules/compute/otel). */
const COLLECTOR_LABELS = { "faas.name": "everlast-dev-api" };

const spans = [];
const spanExporter = {
  export(batch, done) {
    spans.push(...batch);
    done({ code: 0 });
  },
  shutdown: async () => {},
};

before(() => startTelemetry({ serviceName: "everlast-api", env: {}, spanExporter }));
after(() => shutdownTelemetry());

async function captureLogLines(action) {
  const lines = [];
  const write = process.stdout.write;
  process.stdout.write = (line) => lines.push(line) > 0;
  try {
    await action();
  } finally {
    process.stdout.write = write;
  }
  return lines;
}

/** Cloud Trace returns every attribute as a text label. */
const toTrace = (span) => ({
  projectId: "everlast-test",
  traceId: span.spanContext().traceId,
  spans: [
    {
      spanId: "1",
      name: span.name,
      kind: "RPC_CLIENT",
      startTime: T,
      endTime: T,
      labels: {
        ...COLLECTOR_LABELS,
        ...Object.fromEntries(
          Object.entries(span.attributes).map(([name, value]) => [name, String(value)]),
        ),
      },
    },
  ],
});

test("FR-BI-02 / DEV-10: the report reads usage, tokens and outcomes recorded without content", async () => {
  assert.equal(TELEMETRY_CONTENT_MODE, "redacted");
  const lines = await captureLogLines(async () => {
    await runWithTelemetryContext({ feature: "chat", notebookId: NOTEBOOK }, () =>
      withGenAiSpan(
        { operation: "generate_content", model: "model-a", input: PLANTED.question },
        async () => ({
          text: PLANTED.answer,
          usageMetadata: {
            promptTokenCount: 100,
            cachedContentTokenCount: 20,
            candidatesTokenCount: 5,
          },
        }),
        geminiUsage,
      ),
    );
    recordUsage({
      action: "chat.turn",
      notebookId: NOTEBOOK,
      userId: ACCOUNT,
      outcome: "answered",
    });
  });
  const entries = lines.map((line) => ({
    timestamp: T,
    resource: { type: "cloud_run_revision", labels: { service_name: "everlast-dev-api" } },
    jsonPayload: JSON.parse(line),
  }));
  const traces = spans.map(toTrace);
  assert.doesNotMatch(JSON.stringify([entries, traces]), /PLANTED/);

  const api = googleApi({ entries, traces });
  const { events, aiCalls } = await readDataset({
    projectId: "everlast-test",
    token: "fake-test-token",
    period: WEEK,
    now: NOW,
    fetch: api.fetch,
    wait: async () => {},
  });
  assert.deepEqual(
    events.map(({ action, outcome, notebook, account }) => [action, outcome, notebook, account]),
    [["chat.turn", "answered", NOTEBOOK, ACCOUNT]],
  );
  assert.deepEqual(
    aiCalls.map(({ model, feature, notebook, input, cached, output, failed }) => [
      model,
      feature,
      notebook,
      input,
      cached,
      output,
      failed,
    ]),
    [["model-a", "chat", NOTEBOOK, 100, 20, 5, false]],
  );
});

test("FR-BI-02 / DEV-10: the labels of failed calls and document recognition are kept as well", () => {
  for (const name of ["error.type", "gcp.client.service", "everlast.gcp.operation"]) {
    assert.ok(SPAN_ATTRIBUTES.has(name), name);
  }
});
