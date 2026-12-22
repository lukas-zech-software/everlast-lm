#!/usr/bin/env node
/**
 * Local Business Intelligence report generator for Everlast LM.
 *
 * Fetches KPI data across the BI sections from Google Cloud (or runs in `--demo` mode with a synthetic fixture),
 * stores the raw dataset (`data.json`), and renders a self-contained HTML report (`report.html`) next to it inside
 * the gitignored `business-intelligence/reports/` folder.
 *
 * Usage:
 *   pnpm bi:report:demo
 *   pnpm bi:report --project lukas-gcloud-playground --env dev --days 7
 *   pnpm bi:report --project <id> --env dev --days 30 --billing-table billing_export.gcp_billing_export_v1_XXXXXX
 *   pnpm bi:report --from-data business-intelligence/reports/latest/data.json
 */

import { execFileSync } from "node:child_process";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { completeUtcDays, DAY_MS } from "./daily-traffic.mjs";
import { buildConsoleLinks, buildDemoReportData } from "./demo-fixture.mjs";
import { renderHtmlReport } from "./render-html.mjs";

const SCRIPT_DIR = dirname(fileURLToPath(import.meta.url));
const BI_DIR = resolve(SCRIPT_DIR, "..");
const DEFAULT_QUERIES_PATH = join(BI_DIR, "contracts", "queries.json");
const DEFAULT_REPORTS_ROOT = join(BI_DIR, "reports");

/** Indicative USD per 1M tokens for estimated attribution when Cloud Billing export is unavailable. */
const TOKEN_RATE_USD_PER_MILLION = {
  "gemini-2.5-flash": { input: 0.3, output: 2.5, cacheRead: 0.03 },
  "gemini-2.5-flash-lite": { input: 0.1, output: 0.4, cacheRead: 0.01 },
  "gemini-2.5-pro": { input: 1.25, output: 10.0, cacheRead: 0.125 },
  "gemini-embedding-001": { input: 0.15, output: 0.0, cacheRead: 0.0 },
};

const USAGE_TEXT = `Everlast LM Business Intelligence local report generator

Usage:
  node business-intelligence/scripts/bi-report.mjs [options]

Options:
  --demo                        Generate a report from the offline synthetic demo fixture (no GCP auth needed)
  --project <id>                Google Cloud project ID (default: GCP_PROJECT_ID / gcloud config / lukas-gcloud-playground)
  --env <dev|staging|prod>      Environment name (default: dev)
  --region <region>             EU region label (default: europe-west4)
  --days <N>                    Lookback window in days (default: 7)
  --backend <name>              Metrics backend: telemetry_api | managed_prometheus (default: telemetry_api)
  --billing-table <table>       BigQuery billing export (dataset.table or project.dataset.table)
                                Supports standard, detailed, and FOCUS exports.
  --from-data <path>            Re-render report.html from an existing local data.json file
  --out <dir>                   Custom output directory (default: business-intelligence/reports/<timestamp>-<env>)
  --help                        Show this help text`;

const VALUE_FLAGS = {
  "--project": (options, value) => {
    options.projectId = value;
  },
  "--env": (options, value) => {
    options.environment = value;
  },
  "--region": (options, value) => {
    options.region = value;
  },
  "--days": (options, value) => {
    options.days = Number.parseInt(value, 10);
  },
  "--backend": (options, value) => {
    options.backend = value;
  },
  "--billing-table": (options, value) => {
    options.billingTable = value;
  },
  "--from-data": (options, value) => {
    options.fromData = value;
  },
  "--out": (options, value) => {
    options.outDir = value;
  },
};

export function parseCliArgs(argv) {
  const options = {
    demo: false,
    help: false,
    projectId: "",
    environment: "dev",
    region: "europe-west4",
    days: 7,
    backend: "telemetry_api",
    billingTable: "",
    fromData: "",
    outDir: "",
  };

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--demo") {
      options.demo = true;
    } else if (arg === "--help" || arg === "-h") {
      options.help = true;
    } else if (arg in VALUE_FLAGS && argv[i + 1]) {
      VALUE_FLAGS[arg](options, argv[i + 1]);
      i += 1;
    } else {
      throw new Error(`Unknown or incomplete option: ${arg}`);
    }
  }

  if (!Number.isInteger(options.days) || options.days < 1 || options.days > 90) {
    throw new Error("--days must be an integer between 1 and 90.");
  }
  if (!["telemetry_api", "managed_prometheus"].includes(options.backend)) {
    throw new Error("--backend must be telemetry_api or managed_prometheus.");
  }
  return options;
}

export function estimateTokenCostUsd(
  model,
  { inputTokens = 0, outputTokens = 0, cacheReadTokens = 0 },
) {
  const normalized = String(model ?? "").toLowerCase();
  const matchedKey = Object.keys(TOKEN_RATE_USD_PER_MILLION)
    .sort((a, b) => b.length - a.length)
    .find((key) => normalized.includes(key));
  const rates = matchedKey
    ? TOKEN_RATE_USD_PER_MILLION[matchedKey]
    : TOKEN_RATE_USD_PER_MILLION["gemini-2.5-flash"];
  const raw =
    (inputTokens * rates.input + outputTokens * rates.output + cacheReadTokens * rates.cacheRead) /
    1_000_000;
  return Number(raw.toFixed(4));
}

function tryGcloud(args) {
  try {
    return execFileSync("gcloud", args, {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    }).trim();
  } catch {
    return "";
  }
}

export function resolveAccessToken(env = process.env) {
  if (env.GOOGLE_OAUTH_ACCESS_TOKEN) {
    return env.GOOGLE_OAUTH_ACCESS_TOKEN.trim();
  }
  const adcToken = tryGcloud(["auth", "application-default", "print-access-token"]);
  if (adcToken) {
    return adcToken;
  }
  return tryGcloud(["auth", "print-access-token"]);
}

export function resolveProjectId(cliProjectId, env = process.env) {
  if (cliProjectId) {
    return cliProjectId;
  }
  if (env.GCP_PROJECT_ID) {
    return env.GCP_PROJECT_ID;
  }
  if (env.GOOGLE_CLOUD_PROJECT) {
    return env.GOOGLE_CLOUD_PROJECT;
  }
  return tryGcloud(["config", "get-value", "project"]) || "lukas-gcloud-playground";
}

function fillQueryTemplate(template, { windowStr, environment, startIso }) {
  return template
    .replaceAll("__WINDOW__", windowStr)
    .replaceAll("__ENV__", environment)
    .replaceAll("__START_ISO__", startIso);
}

function metricLabel(metric, ...keys) {
  for (const key of keys) {
    if (metric && key in metric) {
      return metric[key];
    }
  }
  return "";
}

function metricValue(sample) {
  const num = Number(sample?.value?.[1]);
  return Number.isFinite(num) ? num : 0;
}

async function queryPromQl(httpFetch, { projectId, token, query }) {
  const url = `https://monitoring.googleapis.com/v1/projects/${encodeURIComponent(projectId)}/location/global/prometheus/api/v1/query`;
  const body = new URLSearchParams({ query });
  const response = await httpFetch(url, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "X-Goog-User-Project": projectId,
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body: body.toString(),
  });
  if (!response.ok) {
    const text = await response.text();
    throw new Error(`Cloud Monitoring PromQL HTTP ${response.status}: ${text.slice(0, 240)}`);
  }
  const json = await response.json();
  if (json.status !== "success") {
    throw new Error(`PromQL query failed: ${json.error ?? "unknown error"}`);
  }
  return json.data?.result ?? [];
}

async function queryDailyWebTraffic(httpFetch, { projectId, token, filter, window }) {
  const params = new URLSearchParams({
    filter,
    "interval.startTime": window.start.toISOString(),
    "interval.endTime": window.end.toISOString(),
    "aggregation.alignmentPeriod": `${DAY_MS / 1000}s`,
    "aggregation.perSeriesAligner": "ALIGN_SUM",
    "aggregation.crossSeriesReducer": "REDUCE_SUM",
    "aggregation.groupByFields": "metric.labels.response_code_class",
  });
  const url = `https://monitoring.googleapis.com/v3/projects/${encodeURIComponent(projectId)}/timeSeries`;
  const series = [];
  do {
    const response = await httpFetch(`${url}?${params}`, {
      headers: { Authorization: `Bearer ${token}`, "X-Goog-User-Project": projectId },
    });
    if (!response.ok) {
      const text = await response.text();
      throw new Error(`Cloud Monitoring timeSeries HTTP ${response.status}: ${text.slice(0, 240)}`);
    }
    const page = await response.json();
    if (page.executionErrors?.length || page.unreachable?.length) {
      throw new Error("Cloud Monitoring returned incomplete daily web traffic data.");
    }
    series.push(...(page.timeSeries ?? []));
    params.delete("pageToken");
    if (page.nextPageToken) {
      params.set("pageToken", page.nextPageToken);
    }
  } while (params.has("pageToken"));

  return buildDailyTrafficSection(window, series);
}

function buildDailyTrafficSection({ start, byDay }, series) {
  // Monitoring timestamps each aligned bucket by its end, midnight after the displayed day.
  const dayByEnd = new Map(
    byDay.map((day, index) => [start.getTime() + (index + 1) * DAY_MS, day]),
  );
  let hasMetrics = false;
  for (const { metric, points } of series) {
    const isError = ["4xx", "5xx"].includes(metric?.labels?.response_code_class);
    for (const { interval, value } of points ?? []) {
      const day = dayByEnd.get(Date.parse(interval?.endTime));
      const count = Number(value?.int64Value);
      if (!day || !Number.isSafeInteger(count) || count < 0) {
        continue;
      }
      hasMetrics = true;
      day.totalRequests += count;
      day.errorRequests += isError ? count : 0;
    }
  }

  return hasMetrics ? { status: "LIVE", byDay } : { status: "NO_DATA", byDay: [] };
}

async function queryLoggingErrors(httpFetch, { projectId, token, filter }) {
  const url = "https://logging.googleapis.com/v2/entries:list";
  const response = await httpFetch(url, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "X-Goog-User-Project": projectId,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      resourceNames: [`projects/${projectId}`],
      filter,
      orderBy: "timestamp desc",
      pageSize: 500,
    }),
  });
  if (!response.ok) {
    const text = await response.text();
    throw new Error(`Cloud Logging HTTP ${response.status}: ${text.slice(0, 240)}`);
  }
  const json = await response.json();
  return json.entries ?? [];
}

async function queryBigQueryBilling(
  httpFetch,
  { projectId, token, billingTable, environment, days },
) {
  const reference = billingTable.split(".");
  if (reference.length === 2) {
    reference.unshift(projectId);
  }
  if (reference.length !== 3 || reference.some((part) => !part || /[`\\]/.test(part))) {
    throw new Error("--billing-table must be dataset.table or project.dataset.table.");
  }

  const [tableProject, dataset, table] = reference.map(encodeURIComponent);
  const api = "https://bigquery.googleapis.com/bigquery/v2/projects";
  const headers = {
    Authorization: `Bearer ${token}`,
    "X-Goog-User-Project": projectId,
  };
  const metadataUrl = `${api}/${tableProject}/datasets/${dataset}/tables/${table}?fields=location,schema(fields(name))`;
  const metadataResponse = await httpFetch(metadataUrl, { method: "GET", headers });
  if (!metadataResponse.ok) {
    const text = await metadataResponse.text();
    throw new Error(
      `BigQuery Billing table metadata HTTP ${metadataResponse.status}: ${text.slice(0, 240)}`,
    );
  }
  const { location, schema } = await metadataResponse.json();
  if (!location) {
    throw new Error(`BigQuery did not report a location for billing table ${reference.join(".")}.`);
  }

  const isFocus = schema?.fields?.some(({ name }) => name === "BilledCost");
  const service = isFocus ? "ServiceName" : "service.description";
  const labels = isFocus ? "x_Labels" : "labels";
  const currency = isFocus ? "BillingCurrency" : "currency";
  const chargeStart = isFocus ? "ChargePeriodStart" : "usage_start_time";
  const usageProject = isFocus ? "SubAccountId" : "project.id";
  const credits = isFocus ? "x_Credits" : "credits";
  const totalCredits = `IFNULL(SUM((SELECT SUM(c.amount) FROM UNNEST(${credits}) AS c)), 0)`;
  // FOCUS BilledCost already includes credits. Reverse them to recover the pre-credit cost.
  const grossCost = isFocus ? `SUM(BilledCost) - ${totalCredits}` : "SUM(cost)";
  const netCost = isFocus ? "SUM(BilledCost)" : `SUM(cost) + ${totalCredits}`;
  const sql = `
    SELECT
      ${service} AS service_name,
      COALESCE((SELECT value FROM UNNEST(${labels}) WHERE key = 'app' LIMIT 1), 'project-level') AS label_scope,
      ${currency},
      ROUND(${grossCost}, 4) AS gross_cost,
      ROUND(${netCost}, 4) AS net_cost
    FROM \`${reference.join(".")}\`
    WHERE ${chargeStart} >= TIMESTAMP_SUB(CURRENT_TIMESTAMP(), INTERVAL @days DAY)
      AND ${usageProject} = @projectId
      AND (
        EXISTS (SELECT 1 FROM UNNEST(${labels}) WHERE key = 'app' AND value = 'everlast-lm')
        OR ${service} IN ('Vertex AI', 'Cloud Document AI', 'Cloud Speech-to-Text')
      )
      AND (
        NOT EXISTS (SELECT 1 FROM UNNEST(${labels}) WHERE key = 'environment')
        OR EXISTS (SELECT 1 FROM UNNEST(${labels}) WHERE key = 'environment' AND value = @environment)
      )
    GROUP BY 1, 2, 3
    ORDER BY net_cost DESC
  `;
  const response = await httpFetch(`${api}/${encodeURIComponent(projectId)}/queries`, {
    method: "POST",
    headers: { ...headers, "Content-Type": "application/json" },
    body: JSON.stringify({
      query: sql,
      useLegacySql: false,
      location,
      parameterMode: "NAMED",
      queryParameters: [
        { name: "days", parameterType: { type: "INT64" }, parameterValue: { value: String(days) } },
        {
          name: "projectId",
          parameterType: { type: "STRING" },
          parameterValue: { value: projectId },
        },
        {
          name: "environment",
          parameterType: { type: "STRING" },
          parameterValue: { value: environment },
        },
      ],
    }),
  });
  if (!response.ok) {
    const text = await response.text();
    throw new Error(`BigQuery Billing HTTP ${response.status}: ${text.slice(0, 240)}`);
  }
  const json = await response.json();
  return (json.rows ?? []).map((row) => ({
    service: row.f[0]?.v ?? "Unknown",
    labelScope: row.f[1]?.v ?? "project-level",
    currency: row.f[2]?.v ?? "USD",
    grossCostUsd: Number(row.f[3]?.v ?? 0),
    netCostUsd: Number(row.f[4]?.v ?? 0),
  }));
}

function buildAiSectionFromSamples({ tokenSamples, p50Samples, p95Samples, actionSamples }) {
  const byKey = new Map();
  let totalInput = 0;
  let totalOutput = 0;
  let totalCache = 0;
  let totalReasoning = 0;

  for (const sample of tokenSamples) {
    const model =
      metricLabel(sample.metric, "gen_ai.request.model", "gen_ai_request_model") || "unknown";
    const feature = metricLabel(sample.metric, "everlast.feature", "everlast_feature") || "unknown";
    const kind =
      metricLabel(sample.metric, "everlast.token.kind", "everlast_token_kind") || "input";
    const count = Math.round(metricValue(sample));
    const key = `${model}::${feature}`;
    const entry = byKey.get(key) ?? {
      model,
      feature,
      inputTokens: 0,
      outputTokens: 0,
      cacheReadTokens: 0,
      reasoningTokens: 0,
      estimatedCostUsd: 0,
    };
    if (kind === "output") {
      entry.outputTokens += count;
      totalOutput += count;
    } else if (kind === "cache_read_input") {
      entry.cacheReadTokens += count;
      totalCache += count;
    } else if (kind === "reasoning_output") {
      entry.reasoningTokens += count;
      totalReasoning += count;
    } else {
      entry.inputTokens += count;
      totalInput += count;
    }
    byKey.set(key, entry);
  }

  const byModelAndFeature = [...byKey.values()]
    .map((entry) => ({
      ...entry,
      estimatedCostUsd: estimateTokenCostUsd(entry.model, entry),
    }))
    .sort((a, b) => b.inputTokens + b.outputTokens - (a.inputTokens + a.outputTokens));

  const latencyMap = new Map();
  for (const sample of p50Samples) {
    const model =
      metricLabel(sample.metric, "gen_ai.request.model", "gen_ai_request_model") || "unknown";
    latencyMap.set(model, {
      model,
      p50Seconds: Number(metricValue(sample).toFixed(3)),
      p95Seconds: 0,
    });
  }
  for (const sample of p95Samples) {
    const model =
      metricLabel(sample.metric, "gen_ai.request.model", "gen_ai_request_model") || "unknown";
    const row = latencyMap.get(model) ?? { model, p50Seconds: 0, p95Seconds: 0 };
    row.p95Seconds = Number(metricValue(sample).toFixed(3));
    latencyMap.set(model, row);
  }

  const notebookActions = actionSamples
    .map((sample) => ({
      action: metricLabel(sample.metric, "everlast.action", "everlast_action") || "unknown",
      outcome: metricLabel(sample.metric, "everlast.outcome", "everlast_outcome") || "none",
      count: Math.round(metricValue(sample)),
    }))
    .sort((a, b) => b.count - a.count);

  const totalTokens = totalInput + totalOutput + totalCache + totalReasoning;
  const hasAny = totalTokens > 0 || notebookActions.length > 0 || latencyMap.size > 0;

  return {
    status: hasAny ? "LIVE" : "NO_DATA",
    source:
      "Cloud Monitoring PromQL (Weaver metrics: everlast.genai.token.usage, traces.span.metrics.duration, everlast.notebook.actions)",
    totalInputTokens: totalInput,
    totalOutputTokens: totalOutput,
    totalCacheReadTokens: totalCache,
    totalReasoningTokens: totalReasoning,
    totalTokens,
    byModelAndFeature,
    latencyByModel: [...latencyMap.values()],
    notebookActions,
  };
}

function buildCloudRunServiceRows({ crReqSamples, crLatSamples, crInstSamples, crCpuSamples }) {
  const crMap = new Map();
  const ensureService = (service) => {
    if (!crMap.has(service)) {
      crMap.set(service, {
        service,
        requests2xx: 0,
        requests4xx: 0,
        requests5xx: 0,
        p95LatencyMs: 0,
        maxInstances: 0,
        cpuP95Ratio: 0,
      });
    }
    return crMap.get(service);
  };

  const statusBuckets = { "2xx": "requests2xx", "4xx": "requests4xx", "5xx": "requests5xx" };
  for (const sample of crReqSamples) {
    const row = ensureService(metricLabel(sample.metric, "service_name") || "unknown");
    const bucket = statusBuckets[metricLabel(sample.metric, "response_code_class")];
    if (bucket) {
      row[bucket] += Math.round(metricValue(sample));
    }
  }
  for (const sample of crLatSamples) {
    ensureService(metricLabel(sample.metric, "service_name") || "unknown").p95LatencyMs =
      Math.round(metricValue(sample));
  }
  for (const sample of crInstSamples) {
    ensureService(metricLabel(sample.metric, "service_name") || "unknown").maxInstances =
      Math.round(metricValue(sample));
  }
  for (const sample of crCpuSamples) {
    ensureService(metricLabel(sample.metric, "service_name") || "unknown").cpuP95Ratio = Number(
      metricValue(sample).toFixed(3),
    );
  }
  return [...crMap.values()].sort(
    (a, b) =>
      b.requests2xx +
      b.requests4xx +
      b.requests5xx -
      (a.requests2xx + a.requests4xx + a.requests5xx),
  );
}

function buildHttpRouteRows(routeReqSamples, routeLatSamples) {
  const routeMap = new Map();
  for (const sample of routeReqSamples) {
    const route = metricLabel(sample.metric, "http.route", "http_route") || "unmatched";
    const status = String(
      metricLabel(sample.metric, "http.response.status_code", "http_response_status_code"),
    );
    const count = Math.round(metricValue(sample));
    const row = routeMap.get(route) ?? { route, requests: 0, errors5xx: 0, p95Seconds: 0 };
    row.requests += count;
    if (status.startsWith("5")) {
      row.errors5xx += count;
    }
    routeMap.set(route, row);
  }
  for (const sample of routeLatSamples) {
    const route = metricLabel(sample.metric, "http.route", "http_route") || "unmatched";
    const row = routeMap.get(route) ?? { route, requests: 0, errors5xx: 0, p95Seconds: 0 };
    row.p95Seconds = Number(metricValue(sample).toFixed(3));
    routeMap.set(route, row);
  }
  return [...routeMap.values()].sort((a, b) => b.requests - a.requests);
}

function buildOutboundGcpRows(gcpCallSamples, gcpLatSamples) {
  const gcpMap = new Map();
  for (const sample of gcpCallSamples) {
    const service =
      metricLabel(sample.metric, "gcp.client.service", "gcp_client_service") || "other";
    gcpMap.set(service, { service, calls: Math.round(metricValue(sample)), p95Seconds: 0 });
  }
  for (const sample of gcpLatSamples) {
    const service =
      metricLabel(sample.metric, "gcp.client.service", "gcp_client_service") || "other";
    const row = gcpMap.get(service) ?? { service, calls: 0, p95Seconds: 0 };
    row.p95Seconds = Number(metricValue(sample).toFixed(3));
    gcpMap.set(service, row);
  }
  return [...gcpMap.values()].sort((a, b) => b.calls - a.calls);
}

function buildApiWebSectionFromSamples({
  crReqSamples,
  crLatSamples,
  crInstSamples,
  crCpuSamples,
  routeReqSamples,
  routeLatSamples,
  gcpCallSamples,
  gcpLatSamples,
}) {
  const byCloudRunService = buildCloudRunServiceRows({
    crReqSamples,
    crLatSamples,
    crInstSamples,
    crCpuSamples,
  });
  const byHttpRoute = buildHttpRouteRows(routeReqSamples, routeLatSamples);
  const outboundGcpServices = buildOutboundGcpRows(gcpCallSamples, gcpLatSamples);
  const totalRequests = byCloudRunService.reduce(
    (acc, row) => acc + row.requests2xx + row.requests4xx + row.requests5xx,
    0,
  );
  const total5xx = byCloudRunService.reduce((acc, row) => acc + row.requests5xx, 0);
  const errorRatePercent =
    totalRequests > 0 ? Number(((total5xx / totalRequests) * 100).toFixed(2)) : 0;
  const hasAny = totalRequests > 0 || byHttpRoute.length > 0 || outboundGcpServices.length > 0;

  return {
    status: hasAny ? "LIVE" : "NO_DATA",
    source:
      "Cloud Monitoring PromQL (Cloud Run platform metrics for web/api/worker + OTel spanmetrics)",
    totalRequests,
    errorRatePercent,
    byCloudRunService,
    byHttpRoute,
    outboundGcpServices,
  };
}

function extractLogMessage(entry) {
  const raw =
    entry.jsonPayload?.message ??
    entry.textPayload ??
    entry.protoPayload?.status?.message ??
    "(structured log entry)";
  return String(raw).slice(0, 180);
}

function buildErrorsSectionFromEntries({ logEntries, gcpErrorSamples }) {
  const sevCounts = new Map();
  const svcSevCounts = new Map();
  const recentSamples = [];

  for (const entry of logEntries) {
    const severity = String(entry.severity ?? "WARNING").toUpperCase();
    const service =
      entry.resource?.labels?.service_name ?? entry.resource?.labels?.job_name ?? "unknown";
    sevCounts.set(severity, (sevCounts.get(severity) ?? 0) + 1);
    const key = `${service}::${severity}`;
    svcSevCounts.set(key, (svcSevCounts.get(key) ?? 0) + 1);
    if (recentSamples.length < 15) {
      recentSamples.push({
        timestamp: entry.timestamp ?? "",
        service,
        severity,
        message: extractLogMessage(entry),
      });
    }
  }

  const severityOrder = ["CRITICAL", "ALERT", "EMERGENCY", "ERROR", "WARNING"];
  const bySeverity = [...sevCounts.entries()]
    .map(([severity, count]) => ({ severity, count }))
    .sort((a, b) => severityOrder.indexOf(a.severity) - severityOrder.indexOf(b.severity));

  const byServiceAndSeverity = [...svcSevCounts.entries()]
    .map(([key, count]) => {
      const [service, severity] = key.split("::");
      return { service, severity, count };
    })
    .sort((a, b) => b.count - a.count);

  const outboundGcpErrors = gcpErrorSamples
    .map((sample) => ({
      service: metricLabel(sample.metric, "gcp.client.service", "gcp_client_service") || "other",
      errorType: metricLabel(sample.metric, "error.type", "error_type") || "error",
      count: Math.round(metricValue(sample)),
    }))
    .sort((a, b) => b.count - a.count);

  const totalEntries = logEntries.length;
  return {
    status: totalEntries > 0 || outboundGcpErrors.length > 0 ? "LIVE" : "NO_DATA",
    source:
      "Cloud Logging entries (severity >= WARNING, latest 500 sampled) + OTel spanmetrics errors",
    totalEntries,
    bySeverity,
    byServiceAndSeverity,
    outboundGcpErrors,
    recentSamples,
  };
}

async function safeQuery(label, fn, warnings, fallback = []) {
  try {
    return await fn();
  } catch (error) {
    warnings.push(`${label}: ${error instanceof Error ? error.message : String(error)}`);
    return fallback;
  }
}

export async function collectLiveReportData(options, deps = {}) {
  const httpFetch = deps.fetch ?? globalThis.fetch;
  const token = deps.token ?? resolveAccessToken(deps.env ?? process.env);
  if (!token) {
    throw new Error(
      "UNAVAILABLE: No Google Cloud access token found. Run `gcloud auth application-default login` or use `--demo`.",
    );
  }

  const queriesPath = deps.queriesPath ?? DEFAULT_QUERIES_PATH;
  const manifest = JSON.parse(await readFile(queriesPath, "utf8"));
  const generatedAt = deps.generatedAt ?? new Date().toISOString();
  const endDate = new Date(generatedAt);
  const startDate = new Date(endDate.getTime() - options.days * DAY_MS);
  const vars = {
    windowStr: `${options.days}d`,
    environment: options.environment,
    startIso: startDate.toISOString(),
  };

  const backendQueries = manifest.backends[options.backend];
  const warnings = [];
  const runProm = (label, template) =>
    safeQuery(
      label,
      () =>
        queryPromQl(httpFetch, {
          projectId: options.projectId,
          token,
          query: fillQueryTemplate(template, vars),
        }),
      warnings,
    );

  const [
    tokenSamples,
    p50Samples,
    p95Samples,
    actionSamples,
    crReqSamples,
    crLatSamples,
    crInstSamples,
    crCpuSamples,
    crBillableSamples,
    routeReqSamples,
    routeLatSamples,
    gcpCallSamples,
    gcpLatSamples,
    gcpErrorSamples,
    logEntries,
    billingRows,
    dailyTraffic,
  ] = await Promise.all([
    runProm("ai.tokens", backendQueries.ai.tokensByModelFeatureKind),
    runProm("ai.p50", backendQueries.ai.genaiLatencyP50ByModel),
    runProm("ai.p95", backendQueries.ai.genaiLatencyP95ByModel),
    runProm("ai.actions", backendQueries.ai.notebookActions),
    runProm("cr.requests", manifest.cloudRun.requestsByServiceAndStatus),
    runProm("cr.latency", manifest.cloudRun.latencyP95ByServiceMs),
    runProm("cr.instances", manifest.cloudRun.maxInstancesByService),
    runProm("cr.cpu", manifest.cloudRun.cpuUtilizationP95ByService),
    runProm("cr.billable", manifest.cloudRun.billableInstanceSecondsByService),
    runProm("api.routes", backendQueries.apiWeb.httpRequestsByRoute),
    runProm("api.latency", backendQueries.apiWeb.httpLatencyP95ByRoute),
    runProm("gcp.calls", backendQueries.apiWeb.gcpCallsByService),
    runProm("gcp.latency", backendQueries.apiWeb.gcpLatencyP95ByService),
    runProm("gcp.errors", backendQueries.errors.gcpErrorsByService),
    safeQuery(
      "logging.errors",
      () =>
        queryLoggingErrors(httpFetch, {
          projectId: options.projectId,
          token,
          filter: fillQueryTemplate(manifest.logging.errorEntriesFilter, vars),
        }),
      warnings,
    ),
    options.billingTable
      ? safeQuery(
          "bigquery.billing",
          () =>
            queryBigQueryBilling(httpFetch, {
              projectId: options.projectId,
              token,
              billingTable: options.billingTable,
              environment: options.environment,
              days: options.days,
            }),
          warnings,
        )
      : Promise.resolve([]),
    safeQuery(
      "cr.dailyWebTraffic",
      () =>
        queryDailyWebTraffic(httpFetch, {
          projectId: options.projectId,
          token,
          filter: fillQueryTemplate(manifest.cloudRun.dailyWebRequestFilter, vars),
          window: completeUtcDays(generatedAt, options.days),
        }),
      warnings,
      { status: "UNAVAILABLE", byDay: [] },
    ),
  ]);

  const aiUsage = buildAiSectionFromSamples({
    tokenSamples,
    p50Samples,
    p95Samples,
    actionSamples,
  });
  const apiWebHealth = buildApiWebSectionFromSamples({
    crReqSamples,
    crLatSamples,
    crInstSamples,
    crCpuSamples,
    routeReqSamples,
    routeLatSamples,
    gcpCallSamples,
    gcpLatSamples,
  });
  const errors = buildErrorsSectionFromEntries({ logEntries, gcpErrorSamples });
  const estimatedAiCostUsd = Number(
    aiUsage.byModelAndFeature.reduce((sum, row) => sum + row.estimatedCostUsd, 0).toFixed(4),
  );
  const billableInstanceSeconds = crBillableSamples
    .map((sample) => ({
      service: metricLabel(sample.metric, "service_name") || "unknown",
      seconds: Math.round(metricValue(sample)),
    }))
    .sort((a, b) => b.seconds - a.seconds);

  const hasBilling = billingRows.length > 0;
  const totalNetCostUsd = hasBilling
    ? Number(billingRows.reduce((sum, row) => sum + row.netCostUsd, 0).toFixed(4))
    : null;

  const cloudCosts = {
    status: hasBilling ? "LIVE" : "ESTIMATED",
    source: hasBilling
      ? `Cloud Billing BigQuery export (${options.billingTable}) + Cloud Run billable instance time`
      : "Estimated Gemini token spend from OTel metrics + Cloud Run billable instance time (pass --billing-table for exact Cloud Billing totals)",
    currency: billingRows[0]?.currency ?? "USD",
    totalNetCostUsd,
    estimatedAiCostUsd,
    byService: billingRows,
    billableInstanceSeconds,
  };

  return {
    meta: {
      mode: "live",
      projectId: options.projectId,
      environment: options.environment,
      region: options.region,
      backend: options.backend,
      windowDays: options.days,
      windowStartIso: startDate.toISOString(),
      windowEndIso: endDate.toISOString(),
      generatedAt,
      contractSource: "business-intelligence/contracts/queries.json (OpenTelemetry Weaver)",
      warnings,
    },
    consoleLinks: buildConsoleLinks(options.projectId),
    sections: {
      dailyTraffic,
      cloudCosts,
      aiUsage,
      apiWebHealth,
      errors,
    },
  };
}

function timestampSlug(iso) {
  return iso.replaceAll(":", "-").replace(/\.\d+Z$/, "Z");
}

export async function writeReportBundle(data, { outDir, reportsRoot = DEFAULT_REPORTS_ROOT } = {}) {
  const slug = `${timestampSlug(data.meta.generatedAt)}-${data.meta.environment}-${data.meta.mode}`;
  const targetDir = outDir ? resolve(outDir) : join(reportsRoot, slug);
  const latestDir = join(reportsRoot, "latest");
  const jsonText = `${JSON.stringify(data, null, 2)}\n`;
  const htmlText = renderHtmlReport(data);

  await mkdir(targetDir, { recursive: true });
  const dataPath = join(targetDir, "data.json");
  const htmlPath = join(targetDir, "report.html");
  await Promise.all([writeFile(dataPath, jsonText, "utf8"), writeFile(htmlPath, htmlText, "utf8")]);

  if (!outDir) {
    await mkdir(latestDir, { recursive: true });
    await Promise.all([
      writeFile(join(latestDir, "data.json"), jsonText, "utf8"),
      writeFile(join(latestDir, "report.html"), htmlText, "utf8"),
    ]);
  }

  return {
    targetDir,
    dataPath,
    htmlPath,
    latestHtmlPath: outDir ? htmlPath : join(latestDir, "report.html"),
  };
}

async function loadReportData(options, deps) {
  if (options.fromData) {
    return JSON.parse(await readFile(resolve(options.fromData), "utf8"));
  }
  if (options.demo) {
    return buildDemoReportData({
      projectId: options.projectId || "lukas-gcloud-playground",
      environment: options.environment,
      days: options.days,
      backend: options.backend,
      generatedAt: deps.generatedAt,
    });
  }
  const env = deps.env ?? process.env;
  const projectId = resolveProjectId(options.projectId, env);
  const billingTable = options.billingTable || env.EVERLAST_BI_BILLING_TABLE || "";
  return collectLiveReportData({ ...options, projectId, billingTable }, deps);
}

function logReportSummary(data, bundle, options, { log, errorLog }) {
  log(`BI report generated (${data.meta.mode} mode):`);
  log(`  Data JSON:   ${bundle.dataPath}`);
  log(`  HTML Report: ${bundle.htmlPath}`);
  if (!options.outDir) {
    log(`  Latest HTML: ${bundle.latestHtmlPath}`);
  }
  for (const warning of data.meta.warnings ?? []) {
    errorLog(`Warning: ${warning}`);
  }
}

export async function runBiReportCli(argv, deps = {}) {
  const log = deps.log ?? ((line) => console.log(line));
  const errorLog = deps.error ?? ((line) => console.error(line));

  let options;
  try {
    options = parseCliArgs(argv);
  } catch (error) {
    errorLog(error instanceof Error ? error.message : String(error));
    errorLog(USAGE_TEXT);
    return 2;
  }

  if (options.help) {
    log(USAGE_TEXT);
    return 0;
  }

  let data;
  try {
    data = await loadReportData(options, deps);
  } catch (error) {
    errorLog(error instanceof Error ? error.message : String(error));
    return 1;
  }

  const bundle = await writeReportBundle(data, {
    outDir: options.outDir,
    reportsRoot: deps.reportsRoot ?? DEFAULT_REPORTS_ROOT,
  });
  logReportSummary(data, bundle, options, { log, errorLog });
  return 0;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  const exitCode = await runBiReportCli(process.argv.slice(2));
  process.exit(exitCode);
}
