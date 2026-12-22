import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import {
  collectLiveReportData,
  estimateTokenCostUsd,
  parseCliArgs,
  runBiReportCli,
} from "../../business-intelligence/scripts/bi-report.mjs";
import { renderHtmlReport } from "../../business-intelligence/scripts/render-html.mjs";

test("parseCliArgs parses flags and validates bounds", () => {
  const parsed = parseCliArgs([
    "--project",
    "my-proj",
    "--env",
    "prod",
    "--days",
    "30",
    "--backend",
    "managed_prometheus",
    "--billing-table",
    "billing_export.gcp_billing_export_v1_000",
  ]);
  assert.equal(parsed.projectId, "my-proj");
  assert.equal(parsed.environment, "prod");
  assert.equal(parsed.days, 30);
  assert.equal(parsed.backend, "managed_prometheus");
  assert.equal(parsed.billingTable, "billing_export.gcp_billing_export_v1_000");

  assert.throws(() => parseCliArgs(["--days", "0"]), /between 1 and 90/);
  assert.throws(() => parseCliArgs(["--backend", "invalid"]), /telemetry_api/);
});

test("estimateTokenCostUsd prices Flash and Flash-Lite models deterministically", () => {
  const flash = estimateTokenCostUsd("gemini-2.5-flash", {
    inputTokens: 1_000_000,
    outputTokens: 1_000_000,
    cacheReadTokens: 0,
  });
  assert.equal(flash, 2.8);

  const lite = estimateTokenCostUsd("gemini-2.5-flash-lite", {
    inputTokens: 1_000_000,
    outputTokens: 1_000_000,
    cacheReadTokens: 0,
  });
  assert.equal(lite, 0.5);
});

test("demo mode writes data.json and report.html side-by-side in the reports subfolder", async () => {
  const root = await mkdtemp(join(tmpdir(), "everlast-bi-test-"));
  try {
    const out = [];
    const err = [];
    const code = await runBiReportCli(["--demo", "--days", "14"], {
      reportsRoot: root,
      generatedAt: "2026-12-22T05:00:00.000Z",
      log: (line) => out.push(line),
      error: (line) => err.push(line),
    });
    assert.equal(code, 0, err.join("\n"));

    const latestJson = JSON.parse(await readFile(join(root, "latest", "data.json"), "utf8"));
    const latestHtml = await readFile(join(root, "latest", "report.html"), "utf8");
    assert.equal(latestJson.meta.mode, "demo");
    assert.equal(latestJson.meta.windowDays, 14);
    assert.match(latestHtml, /1\. Cloud Costs by Service/);
    assert.match(latestHtml, /2\. AI Usage/);
    assert.match(latestHtml, /3\. API &amp; Web Health/);
    assert.match(latestHtml, /4\. Errors — Count &amp; Severity/);
    assert.match(latestHtml, /DEMO MODE/);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("collectLiveReportData aggregates stubbed Monitoring, Logging, and BigQuery responses", async () => {
  const stubFetch = async (url, init = {}) => {
    const parsed = new URL(url);
    if (
      parsed.hostname === "monitoring.googleapis.com" &&
      parsed.pathname.endsWith("/prometheus/api/v1/query")
    ) {
      const query = new URLSearchParams(String(init.body ?? "")).get("query") ?? "";
      if (query.includes("everlast.genai.token.usage")) {
        return Response.json({
          status: "success",
          data: {
            result: [
              {
                metric: {
                  "gen_ai.request.model": "gemini-2.5-flash",
                  "everlast.feature": "chat",
                  "everlast.token.kind": "input",
                },
                value: [1700000000, "500000"],
              },
              {
                metric: {
                  "gen_ai.request.model": "gemini-2.5-flash",
                  "everlast.feature": "chat",
                  "everlast.token.kind": "output",
                },
                value: [1700000000, "100000"],
              },
            ],
          },
        });
      }
      if (query.includes("run_googleapis_com:request_count")) {
        return Response.json({
          status: "success",
          data: {
            result: [
              {
                metric: { service_name: "everlast-dev-web", response_code_class: "2xx" },
                value: [1700000000, "120"],
              },
              {
                metric: { service_name: "everlast-dev-api", response_code_class: "5xx" },
                value: [1700000000, "3"],
              },
            ],
          },
        });
      }
      return Response.json({ status: "success", data: { result: [] } });
    }
    if (parsed.hostname === "logging.googleapis.com") {
      return Response.json({
        entries: [
          {
            timestamp: "2026-12-22T04:00:00Z",
            severity: "ERROR",
            resource: { labels: { service_name: "everlast-dev-api" } },
            jsonPayload: { message: "Synthetic test error" },
          },
          {
            timestamp: "2026-12-22T03:00:00Z",
            severity: "WARNING",
            resource: { labels: { job_name: "everlast-dev-render" } },
            textPayload: "Synthetic test warning",
          },
        ],
      });
    }
    if (parsed.hostname === "bigquery.googleapis.com") {
      return Response.json({
        rows: [
          {
            f: [
              { v: "Cloud SQL" },
              { v: "everlast-lm" },
              { v: "USD" },
              { v: "12.5" },
              { v: "12.5" },
            ],
          },
        ],
      });
    }
    throw new Error(`Unexpected URL: ${url}`);
  };

  const data = await collectLiveReportData(
    {
      projectId: "everlast-test",
      environment: "dev",
      region: "europe-west4",
      days: 7,
      backend: "telemetry_api",
      billingTable: "billing_export.gcp_billing_export_v1_test",
    },
    { fetch: stubFetch, token: "fake-test-token", generatedAt: "2026-12-22T05:00:00.000Z" },
  );

  assert.equal(data.meta.mode, "live");
  assert.equal(data.sections.cloudCosts.status, "LIVE");
  assert.equal(data.sections.cloudCosts.totalNetCostUsd, 12.5);
  assert.equal(data.sections.aiUsage.totalTokens, 600_000);
  assert.equal(data.sections.apiWebHealth.totalRequests, 123);
  assert.equal(data.sections.errors.totalEntries, 2);
  assert.equal(data.sections.errors.bySeverity[0].severity, "ERROR");

  const html = renderHtmlReport(data);
  assert.match(html, /Cloud SQL/);
  assert.match(html, /everlast-dev-web/);
  assert.match(html, /Synthetic test error/);
});
