/**
 * Synthetic demo dataset for offline local BI report testing (`pnpm bi:report:demo`).
 * Every figure is clearly flagged as `mode: "demo"` — never presented as live production data.
 */

import { completeUtcDays, DAY_MS } from "./daily-traffic.mjs";

export function buildDemoReportData({
  projectId = "lukas-gcloud-playground",
  environment = "dev",
  days = 7,
  backend = "telemetry_api",
  generatedAt = new Date().toISOString(),
} = {}) {
  const endDate = new Date(generatedAt);
  const startDate = new Date(endDate.getTime() - days * DAY_MS);

  return {
    meta: {
      mode: "demo",
      projectId,
      environment,
      region: "europe-west4",
      backend,
      windowDays: days,
      windowStartIso: startDate.toISOString(),
      windowEndIso: endDate.toISOString(),
      generatedAt,
      contractSource: "business-intelligence/contracts/queries.json (OpenTelemetry Weaver)",
      note: "Synthetic demo dataset for local testing and visualization preview (no live GCP queries were executed).",
    },
    consoleLinks: buildConsoleLinks(projectId),
    sections: {
      dailyTraffic: {
        status: "DEMO",
        byDay: completeUtcDays(generatedAt, days).byDay.map(({ date }, index) => ({
          date,
          totalRequests: [142, 218, 196, 365, 270, 83, 91][index % 7] + (index % 5) * 13,
          errorRequests: [5, 13, 0, 29, 16, 3, 5][index % 7],
        })),
      },
      cloudCosts: {
        status: "DEMO",
        source:
          "Synthetic demo fixture (simulates Cloud Billing BigQuery export + Gemini token pricing)",
        currency: "USD",
        totalNetCostUsd: 18.42,
        estimatedAiCostUsd: 3.16,
        byService: [
          {
            service: "Cloud SQL",
            netCostUsd: 11.85,
            grossCostUsd: 11.85,
            labelScope: "app=everlast-lm",
          },
          {
            service: "Vertex AI",
            netCostUsd: 3.16,
            grossCostUsd: 3.16,
            labelScope: "project-level AI API",
          },
          {
            service: "Cloud Run",
            netCostUsd: 2.34,
            grossCostUsd: 2.34,
            labelScope: "app=everlast-lm",
          },
          {
            service: "Cloud Logging & Trace",
            netCostUsd: 0.62,
            grossCostUsd: 0.62,
            labelScope: "app=everlast-lm",
          },
          {
            service: "Cloud Storage",
            netCostUsd: 0.31,
            grossCostUsd: 0.31,
            labelScope: "app=everlast-lm",
          },
          {
            service: "Artifact Registry & Secrets",
            netCostUsd: 0.14,
            grossCostUsd: 0.14,
            labelScope: "app=everlast-lm",
          },
        ],
        billableInstanceSeconds: [
          { service: `everlast-${environment}-api`, seconds: 64_800 },
          { service: `everlast-${environment}-worker`, seconds: 4_250 },
          { service: `everlast-${environment}-web`, seconds: 9_620 },
        ],
      },
      aiUsage: {
        status: "DEMO",
        source:
          "Synthetic demo fixture (mirrors Weaver metrics everlast.genai.token.usage & traces.span.metrics.duration)",
        totalInputTokens: 2_840_000,
        totalOutputTokens: 615_000,
        totalCacheReadTokens: 420_000,
        totalReasoningTokens: 98_000,
        totalTokens: 3_973_000,
        byModelAndFeature: [
          {
            model: "gemini-2.5-flash",
            feature: "chat",
            inputTokens: 1_450_000,
            outputTokens: 310_000,
            cacheReadTokens: 320_000,
            reasoningTokens: 72_000,
            estimatedCostUsd: 1.56,
          },
          {
            model: "gemini-2.5-flash",
            feature: "report",
            inputTokens: 610_000,
            outputTokens: 175_000,
            cacheReadTokens: 100_000,
            reasoningTokens: 26_000,
            estimatedCostUsd: 0.84,
          },
          {
            model: "gemini-2.5-flash-lite",
            feature: "source_guide",
            inputTokens: 430_000,
            outputTokens: 78_000,
            cacheReadTokens: 0,
            reasoningTokens: 0,
            estimatedCostUsd: 0.36,
          },
          {
            model: "gemini-2.5-flash-lite",
            feature: "follow_ups",
            inputTokens: 190_000,
            outputTokens: 32_000,
            cacheReadTokens: 0,
            reasoningTokens: 0,
            estimatedCostUsd: 0.15,
          },
          {
            model: "gemini-embedding-001",
            feature: "ingestion",
            inputTokens: 160_000,
            outputTokens: 0,
            cacheReadTokens: 0,
            reasoningTokens: 0,
            estimatedCostUsd: 0.03,
          },
          {
            model: "gemini-2.5-flash",
            feature: "quiz",
            inputTokens: 0,
            outputTokens: 20_000,
            cacheReadTokens: 0,
            reasoningTokens: 0,
            estimatedCostUsd: 0.22,
          },
        ],
        latencyByModel: [
          { model: "gemini-2.5-flash", p50Seconds: 2.14, p95Seconds: 6.85 },
          { model: "gemini-2.5-flash-lite", p50Seconds: 0.78, p95Seconds: 1.92 },
          { model: "gemini-embedding-001", p50Seconds: 0.21, p95Seconds: 0.54 },
        ],
        notebookActions: [
          { action: "chat.turn", outcome: "answered", count: 142 },
          { action: "chat.turn", outcome: "refused", count: 11 },
          { action: "source.added", outcome: "none", count: 38 },
          { action: "studio.requested", outcome: "none", count: 29 },
          { action: "studio.finished", outcome: "completed", count: 27 },
          { action: "studio.finished", outcome: "failed", count: 2 },
          { action: "notebook.opened", outcome: "none", count: 86 },
        ],
      },
      apiWebHealth: {
        status: "DEMO",
        source: "Synthetic demo fixture (mirrors Cloud Run platform metrics + OTel spanmetrics)",
        totalRequests: 14_820,
        errorRatePercent: 0.42,
        byCloudRunService: [
          {
            service: `everlast-${environment}-web`,
            requests2xx: 8_940,
            requests4xx: 64,
            requests5xx: 3,
            p95LatencyMs: 142,
            maxInstances: 2,
            cpuP95Ratio: 0.31,
          },
          {
            service: `everlast-${environment}-api`,
            requests2xx: 5_180,
            requests4xx: 112,
            requests5xx: 47,
            p95LatencyMs: 890,
            maxInstances: 1,
            cpuP95Ratio: 0.48,
          },
          {
            service: `everlast-${environment}-worker`,
            requests2xx: 462,
            requests4xx: 0,
            requests5xx: 12,
            p95LatencyMs: 4_320,
            maxInstances: 3,
            cpuP95Ratio: 0.62,
          },
        ],
        byHttpRoute: [
          {
            route: "POST /api/notebooks/:notebookId/chat",
            requests: 1_240,
            errors5xx: 18,
            p95Seconds: 4.82,
          },
          {
            route: "GET /api/notebooks/:notebookId",
            requests: 2_310,
            errors5xx: 4,
            p95Seconds: 0.19,
          },
          {
            route: "POST /api/notebooks/:notebookId/sources",
            requests: 410,
            errors5xx: 9,
            p95Seconds: 0.74,
          },
          {
            route: "POST /api/notebooks/:notebookId/studio",
            requests: 290,
            errors5xx: 6,
            p95Seconds: 0.51,
          },
          { route: "GET /api/notebooks", requests: 1_089, errors5xx: 2, p95Seconds: 0.14 },
        ],
        outboundGcpServices: [
          { service: "cloudsql", calls: 9_840, p95Seconds: 0.045 },
          { service: "aiplatform", calls: 612, p95Seconds: 5.91 },
          { service: "storage", calls: 428, p95Seconds: 0.18 },
          { service: "identitytoolkit", calls: 215, p95Seconds: 0.24 },
          { service: "cloudtasks", calls: 118, p95Seconds: 0.11 },
        ],
      },
      errors: {
        status: "DEMO",
        source:
          "Synthetic demo fixture (mirrors Cloud Logging severity breakdown + OTel span error counters)",
        totalEntries: 119,
        bySeverity: [
          { severity: "CRITICAL", count: 2 },
          { severity: "ERROR", count: 34 },
          { severity: "WARNING", count: 83 },
        ],
        byServiceAndSeverity: [
          { service: `everlast-${environment}-api`, severity: "CRITICAL", count: 1 },
          { service: `everlast-${environment}-api`, severity: "ERROR", count: 19 },
          { service: `everlast-${environment}-api`, severity: "WARNING", count: 46 },
          { service: `everlast-${environment}-worker`, severity: "CRITICAL", count: 1 },
          { service: `everlast-${environment}-worker`, severity: "ERROR", count: 11 },
          { service: `everlast-${environment}-worker`, severity: "WARNING", count: 24 },
          { service: `everlast-${environment}-web`, severity: "ERROR", count: 3 },
          { service: `everlast-${environment}-web`, severity: "WARNING", count: 11 },
          { service: `everlast-${environment}-render`, severity: "ERROR", count: 1 },
          { service: `everlast-${environment}-render`, severity: "WARNING", count: 2 },
        ],
        outboundGcpErrors: [
          { service: "aiplatform", errorType: "429", count: 9 },
          { service: "aiplatform", errorType: "timeout", count: 3 },
          { service: "storage", errorType: "404", count: 4 },
        ],
        recentSamples: [
          {
            timestamp: new Date(endDate.getTime() - 3_600_000).toISOString(),
            service: `everlast-${environment}-worker`,
            severity: "CRITICAL",
            message: "Studio artifact job exceeded retry limit (demo sample)",
          },
          {
            timestamp: new Date(endDate.getTime() - 7_200_000).toISOString(),
            service: `everlast-${environment}-api`,
            severity: "ERROR",
            message: "Vertex AI generate_content transient 429 rate limit (demo sample)",
          },
          {
            timestamp: new Date(endDate.getTime() - 18_000_000).toISOString(),
            service: `everlast-${environment}-api`,
            severity: "WARNING",
            message: "Citation validator rejected ungrounded span before publish (demo sample)",
          },
        ],
      },
    },
  };
}

export function buildConsoleLinks(projectId) {
  const encoded = encodeURIComponent(projectId);
  return {
    monitoringDashboards: `https://console.cloud.google.com/monitoring/dashboards?project=${encoded}`,
    billingReports: `https://console.cloud.google.com/billing/reports?project=${encoded}`,
    traceExplorer: `https://console.cloud.google.com/traces/explorer?project=${encoded}`,
    logAnalytics: `https://console.cloud.google.com/logs/analytics?project=${encoded}`,
    errorReporting: `https://console.cloud.google.com/errors?project=${encoded}`,
    bigqueryStudio: `https://console.cloud.google.com/bigquery?project=${encoded}`,
    lookerStudio: "https://lookerstudio.google.com/datasources/create",
  };
}
