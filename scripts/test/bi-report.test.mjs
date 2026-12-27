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
import { loadPrices } from "../../business-intelligence/pricing/prices.mjs";
import { renderHtmlReport } from "../../business-intelligence/scripts/render-html.mjs";
import { BILLING_COLUMNS, bigQueryStub } from "./helpers/bigquery.mjs";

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

const PRICES = loadPrices([
  {
    model: "gemini-2.5-flash",
    currency: "USD",
    input: "0.30",
    cachedInput: "0.03",
    output: "2.50",
    source: "Test",
    validFrom: "2026-01-01",
  },
]);

test("FR-BI-02: estimateTokenCostUsd charges cached tokens once and never borrows a price", () => {
  const estimate = (model, tokens) => estimateTokenCostUsd(PRICES, "2026-12-22", model, tokens);
  assert.equal(
    estimate("gemini-2.5-flash", {
      inputTokens: 1_000_000,
      outputTokens: 1_000_000,
      cacheReadTokens: 0,
    }),
    2.8,
  );
  assert.equal(
    estimate("gemini-2.5-flash", {
      inputTokens: 1_000_000,
      outputTokens: 0,
      cacheReadTokens: 400_000,
    }),
    0.192,
  );
  assert.equal(estimate("gemini-2.5-flash-lite", { inputTokens: 1_000_000 }), null);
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
    assert.equal(latestJson.sections.dailyTraffic.byDay.length, 14);
    assert.ok(latestHtml.includes("Daily web traffic"));
    assert.ok(latestHtml.includes("Median daily requests"));
    delete latestJson.sections.dailyTraffic;
    assert.ok(renderHtmlReport(latestJson).includes("This snapshot has no daily traffic data."));
    assert.match(latestHtml, /DEMO MODE/);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("collectLiveReportData aggregates stubbed Monitoring, Logging, and BigQuery responses", async () => {
  const billing = await bigQueryStub({
    columns: BILLING_COLUMNS,
    rows: [["Cloud SQL", "everlast-lm", "USD", "12.5", "12.5"]],
  });
  const cloudRunQueries = [];
  const stubFetch = async (url, init = {}) => {
    const parsed = new URL(url);
    if (
      parsed.hostname === "monitoring.googleapis.com" &&
      parsed.pathname.endsWith("/prometheus/api/v1/query")
    ) {
      const query = new URLSearchParams(String(init.body ?? "")).get("query") ?? "";
      if (query.includes("run_googleapis_com:")) {
        cloudRunQueries.push(query);
      }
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
              {
                metric: {
                  "gen_ai.request.model": "model-without-price",
                  "everlast.feature": "chat",
                  "everlast.token.kind": "input",
                },
                value: [1700000000, "1000"],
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
    if (parsed.pathname.endsWith("/timeSeries")) {
      return Response.json({});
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
    {
      fetch: stubFetch,
      createBigQuery: billing.createBigQuery,
      token: "fake-test-token",
      generatedAt: "2026-12-22T05:00:00.000Z",
      prices: PRICES,
    },
  );

  assert.equal(
    billing.requests[0].path,
    "/bigquery/v2/projects/everlast-test/datasets/billing_export/tables/gcp_billing_export_v1_test",
  );
  assert.equal(billing.requests[1].path, "/bigquery/v2/projects/everlast-test/jobs");
  const { query: billingQuery, parameters, location } = billing.query();
  assert.equal(location, "EU");
  assert.match(billingQuery, /FROM `everlast-test\.billing_export\.gcp_billing_export_v1_test`/);
  assert.match(billingQuery, /SUM\(cost\)/);
  assert.deepEqual(parameters, { days: 7, projectId: "everlast-test", environment: "dev" });
  assert.equal(data.meta.warnings.length, 1);
  assert.match(data.meta.warnings[0], /model-without-price.*no price/);
  assert.equal(data.meta.mode, "live");
  assert.equal(data.sections.cloudCosts.status, "LIVE");
  assert.equal(data.sections.cloudCosts.totalNetCostUsd, 12.5);
  assert.equal(data.sections.aiUsage.totalTokens, 601_000);
  assert.equal(data.sections.cloudCosts.estimatedAiCostUsd, 0.4); // FR-BI-02: without the unknown model
  assert.equal(cloudRunQueries.length, 5);
  for (const query of cloudRunQueries) {
    assert.match(query, /monitored_resource="cloud_run_revision"/);
  }
  assert.equal(data.sections.apiWebHealth.totalRequests, 123);
  assert.deepEqual(data.sections.dailyTraffic, { status: "NO_DATA", byDay: [] });
  assert.equal(data.sections.errors.totalEntries, 2);
  assert.equal(data.sections.errors.bySeverity[0].severity, "ERROR");

  const html = renderHtmlReport(data);
  assert.match(html, /Cloud SQL/);
  assert.match(html, /everlast-dev-web/);
  assert.match(html, /Synthetic test error/);
  assert.match(html, /model-without-price[\s\S]*?no price/);
});

test("uses the fully qualified FOCUS export and its BigQuery location", async () => {
  const billingTable = "billing-host.immutable_export.gcp_billing_export_focus_test";
  const billing = await bigQueryStub({
    location: "europe-west4",
    field: "BilledCost",
    // The library returns NUMERIC amounts of this export as objects, not as numbers.
    columns: { ...BILLING_COLUMNS, gross_cost: "NUMERIC", net_cost: "NUMERIC" },
    rows: [["Vertex AI", "project-level", "EUR", "25", "20"]],
  });
  const stubFetch = async (url) => {
    const { hostname } = new URL(url);
    if (hostname === "monitoring.googleapis.com") {
      return Response.json({ status: "success", data: { result: [] } });
    }
    if (hostname === "logging.googleapis.com") {
      return Response.json({ entries: [] });
    }
    throw new Error(`Unexpected URL: ${url}`);
  };

  const data = await collectLiveReportData(
    parseCliArgs([
      "--project",
      "app-project",
      "--region",
      "europe-west1",
      "--billing-table",
      billingTable,
    ]),
    { fetch: stubFetch, createBigQuery: billing.createBigQuery, token: "fake-test-token" },
  );

  assert.equal(
    billing.requests[0].path,
    "/bigquery/v2/projects/billing-host/datasets/immutable_export/tables/gcp_billing_export_focus_test",
  );
  assert.equal(billing.requests[1].path, "/bigquery/v2/projects/app-project/jobs");
  const { query, parameters, location } = billing.query();
  assert.equal(location, "europe-west4");
  assert.ok(query.includes(`FROM \`${billingTable}\``));
  assert.match(query, /ROUND\(SUM\(BilledCost\), 4\) AS net_cost/);
  assert.match(query, /UNNEST\(x_Credits\)/);
  assert.match(query, /SubAccountId = @projectId/);
  assert.match(query, /UNNEST\(x_Labels\)/);
  assert.equal(parameters.projectId, "app-project");
  assert.deepEqual(data.meta.warnings, []);
  assert.equal(data.sections.cloudCosts.status, "LIVE");
  assert.equal(data.sections.cloudCosts.currency, "EUR");
  assert.equal(data.sections.cloudCosts.byService[0].grossCostUsd, 25);
  assert.equal(data.sections.cloudCosts.totalNetCostUsd, 20);
  const html = renderHtmlReport(data);
  assert.match(html, /class="kpi-value">€20\.00</);
  assert.match(html, /class="bar-value">€20\.00</);
  assert.match(html, /class="num">€25\.00</);
  assert.match(html, /Est\. AI tokens: \$0\.00/);
});

// NFR-OBS-03 / ADR-002: UTC buckets contain all web requests, with HTTP errors counted once.
test("daily web traffic aligns UTC days, includes quiet days, and charts the total median", async () => {
  const calls = [];
  const series = (status, points) => ({
    metric: { labels: { response_code_class: status } },
    points: points.map(([endDay, count]) => ({
      interval: { endTime: `2026-12-${endDay}T00:00:00Z` },
      value: { int64Value: String(count) },
    })),
  });
  const fetch = async (url) => {
    const { hostname, pathname, searchParams } = new URL(url);
    if (pathname.endsWith("/timeSeries")) {
      calls.push(searchParams);
      if (searchParams.has("pageToken")) {
        return Response.json({ timeSeries: [series("5xx", [[22, 1]])] });
      }
      return Response.json({
        timeSeries: [
          series("2xx", [
            [22, 8],
            [21, 17],
            [20, 4],
          ]),
          series("3xx", [[20, 1]]),
          series("4xx", [
            [22, 1],
            [21, 3],
          ]),
        ],
        nextPageToken: "second-page",
      });
    }
    if (hostname === "logging.googleapis.com") {
      return Response.json({ entries: [] });
    }
    return Response.json({ status: "success", data: { result: [] } });
  };
  const data = await collectLiveReportData(
    parseCliArgs(["--project", "app-project", "--env", "staging", "--days", "4"]),
    { fetch, token: "fake-test-token", generatedAt: "2026-12-22T05:30:00Z" },
  );

  assert.equal(calls.length, 2);
  assert.match(calls[0].get("filter"), /resource.labels.service_name="everlast-staging-web"/);
  assert.equal(calls[0].get("interval.startTime"), "2026-12-18T00:00:00.000Z");
  assert.equal(calls[0].get("interval.endTime"), "2026-12-22T00:00:00.000Z");
  assert.equal(calls[0].get("aggregation.alignmentPeriod"), "86400s");
  assert.equal(calls[0].get("aggregation.perSeriesAligner"), "ALIGN_SUM");
  assert.equal(calls[0].get("aggregation.crossSeriesReducer"), "REDUCE_SUM");
  assert.equal(calls[0].get("aggregation.groupByFields"), "metric.labels.response_code_class");
  assert.equal(calls[1].get("pageToken"), "second-page");
  assert.deepEqual(data.meta.warnings, []);
  assert.equal(data.sections.dailyTraffic.status, "LIVE");
  assert.deepEqual(data.sections.dailyTraffic.byDay, [
    { date: "2026-12-18", totalRequests: 0, errorRequests: 0 },
    { date: "2026-12-19", totalRequests: 5, errorRequests: 0 },
    { date: "2026-12-20", totalRequests: 20, errorRequests: 3 },
    { date: "2026-12-21", totalRequests: 10, errorRequests: 2 },
  ]);

  const html = renderHtmlReport(data);
  assert.ok(html.includes('class="daily-traffic-median"'));
  assert.ok(html.includes("Median daily requests (7.5)"));
  assert.ok(html.includes("2026-12-20: 20 requests, 3 errors"));
  assert.ok(html.includes("Date (UTC)"));
});
