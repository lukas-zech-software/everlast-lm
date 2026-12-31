#!/usr/bin/env node
// =============================================================================
// Everlast LM — Vertex AI / DSQ Pool Status & Synthetic Latency Probe
// Combines a minimal Vertex AI `responseJsonSchema` probe with Cloud Monitoring,
// Personalized Service Health, and the public Google Cloud Status feed to surface
// hints of shared PayGo (DSQ) load vs. project quotas or formal incidents.
//
// Usage:
//   pnpm infra:ai:status
//   node scripts/infra-ai-status.mjs [--project <id>] [--model <id>]
//     [--location <loc>] [--thinking <level>] [--window-minutes <n>]
//     [--timeout-ms <n>] [--no-probe] [--json]
//
// Note: Google Cloud does not expose real-time utilization of internal DSQ pools.
// This script triangulates signals and reports hints, never guarantees.
// =============================================================================

import { execFileSync } from "node:child_process";
import https from "node:https";

const DEFAULT_LOCATION = "eu";
const DEFAULT_MODEL = "gemini-3.8-flash";
const DEFAULT_THINKING = "LOW";
const DEFAULT_WINDOW_MINUTES = 30;
const DEFAULT_TIMEOUT_MS = 60_000;
const RECENT_INCIDENT_DAYS = 7;

const PUBLIC_STATUS_URL = "https://status.cloud.google.com/incidents.json";
const AI_PRODUCT_PATTERN = /vertex|gemini|ai platform|generative|model garden/i;

const SYNTHETIC_PROMPT =
  "Answer strictly in JSON using only this chunk [c1]: Water boils at 100 C at sea level. " +
  "Question: At what temperature does water boil?";

const SYNTHETIC_RESPONSE_JSON_SCHEMA = {
  type: "object",
  additionalProperties: false,
  properties: {
    status: { type: "string", enum: ["answered", "not_in_sources"] },
    missing_topic: { type: "string" },
    sentences: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        properties: {
          text: { type: "string" },
          citations: { type: "array", items: { type: "string" } },
          kind: { type: "string", enum: ["claim", "meta"] },
        },
        required: ["text", "citations", "kind"],
      },
    },
  },
  required: ["status", "sentences"],
};

const HELP_TEXT = `Usage: node scripts/infra-ai-status.mjs [options]

Options:
  --project <id>           GCP project ID (default: VERTEX_PROJECT / GCP_PROJECT_ID / gcloud config)
  --location <loc>         Vertex AI location (default: ${DEFAULT_LOCATION})
  --model <id>             Publisher model ID (default: ${DEFAULT_MODEL})
  --thinking <level>       Thinking level: MINIMAL | LOW | MEDIUM | HIGH (default: ${DEFAULT_THINKING})
  --window-minutes <n>     Cloud Monitoring lookback window in minutes (default: ${DEFAULT_WINDOW_MINUTES})
  --timeout-ms <n>         Probe timeout in milliseconds (default: ${DEFAULT_TIMEOUT_MS})
  --no-probe               Skip the live synthetic Vertex AI request (read-only API checks only)
  --json                   Output structured JSON instead of formatted text
  -h, --help               Show this help message
`;

function takeNextArg(argv, index, flag) {
  const value = argv[index + 1];
  if (value === undefined || value.startsWith("-")) {
    throw new Error(`Missing value for ${flag}`);
  }
  return value;
}

function parsePositiveInt(raw, flag) {
  const parsed = Number.parseInt(raw, 10);
  if (!Number.isFinite(parsed) || parsed <= 0) {
    throw new Error(`Invalid positive integer for ${flag}: ${raw}`);
  }
  return parsed;
}

function applyFlag(options, argv, index) {
  const arg = argv[index];
  if (arg === "--no-probe") {
    options.runProbe = false;
    return 0;
  }
  if (arg === "--json") {
    options.json = true;
    return 0;
  }
  if (arg === "-h" || arg === "--help") {
    options.help = true;
    return 0;
  }
  if (arg === "--project") {
    options.project = takeNextArg(argv, index, arg);
    return 1;
  }
  if (arg === "--location") {
    options.location = takeNextArg(argv, index, arg);
    return 1;
  }
  if (arg === "--model") {
    options.model = takeNextArg(argv, index, arg);
    return 1;
  }
  if (arg === "--thinking") {
    options.thinking = takeNextArg(argv, index, arg).toUpperCase();
    return 1;
  }
  if (arg === "--window-minutes") {
    options.windowMinutes = parsePositiveInt(takeNextArg(argv, index, arg), arg);
    return 1;
  }
  if (arg === "--timeout-ms") {
    options.timeoutMs = parsePositiveInt(takeNextArg(argv, index, arg), arg);
    return 1;
  }
  throw new Error(`Unknown option: ${arg}`);
}

function parseArgs(argv) {
  const options = {
    project: undefined,
    location: DEFAULT_LOCATION,
    model: DEFAULT_MODEL,
    thinking: DEFAULT_THINKING,
    windowMinutes: DEFAULT_WINDOW_MINUTES,
    timeoutMs: DEFAULT_TIMEOUT_MS,
    runProbe: true,
    json: false,
    help: false,
  };
  for (let i = 0; i < argv.length; i += 1) {
    i += applyFlag(options, argv, i);
  }
  return options;
}

function tryGcloud(args) {
  try {
    const out = execFileSync("gcloud", args, {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
    }).trim();
    return out || null;
  } catch {
    return null;
  }
}

function resolveProject(cliProject) {
  const fromEnv =
    cliProject ??
    process.env.VERTEX_PROJECT ??
    process.env.GCP_PROJECT_ID ??
    process.env.GOOGLE_CLOUD_PROJECT;
  if (fromEnv?.trim()) {
    return fromEnv.trim();
  }
  const fromGcloud = tryGcloud(["config", "get-value", "project", "--quiet"]);
  if (fromGcloud && fromGcloud !== "(unset)") {
    return fromGcloud;
  }
  throw new Error(
    "Could not resolve GCP project ID. Pass --project <id> or set VERTEX_PROJECT / GCP_PROJECT_ID.",
  );
}

function getAccessToken() {
  if (process.env.CLOUDSDK_AUTH_ACCESS_TOKEN?.trim()) {
    return process.env.CLOUDSDK_AUTH_ACCESS_TOKEN.trim();
  }
  return (
    tryGcloud(["auth", "print-access-token", "--quiet"]) ??
    tryGcloud(["auth", "application-default", "print-access-token", "--quiet"])
  );
}

function vertexBaseUrl(location) {
  if (location === "global") {
    return "https://aiplatform.googleapis.com";
  }
  if (location === "eu" || location === "us") {
    return `https://aiplatform.${location}.rep.googleapis.com`;
  }
  return `https://${location}-aiplatform.googleapis.com`;
}

function parseServerTimingMs(headerValue) {
  if (!headerValue) {
    return null;
  }
  const match = /dur=([0-9]+(?:\.[0-9]+)?)/.exec(headerValue);
  return match ? Number(match[1]) : null;
}

function authHeaders(token, quotaProject) {
  return {
    Authorization: `Bearer ${token}`,
    ...(quotaProject ? { "X-Goog-User-Project": quotaProject } : {}),
  };
}

async function fetchJson(url, options = {}) {
  const { timeoutMs = 20_000, ...init } = options;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const start = Date.now();
  try {
    const response = await fetch(url, { ...init, signal: controller.signal });
    const ttfbMs = Date.now() - start;
    const rawText = await response.text();
    const totalMs = Date.now() - start;
    let body = null;
    try {
      body = rawText ? JSON.parse(rawText) : null;
    } catch {
      body = null;
    }
    return {
      ok: response.ok,
      status: response.status,
      headers: response.headers,
      body,
      rawText,
      ttfbMs,
      totalMs,
    };
  } finally {
    clearTimeout(timer);
  }
}

function pickHeaders(headers, names) {
  const selected = {};
  for (const name of names) {
    const value = headers.get(name);
    if (value) {
      selected[name] = value;
    }
  }
  return selected;
}

function parseSyntheticProbeResponse(res, endpoint) {
  const headers = pickHeaders(res.headers, [
    "date",
    "retry-after",
    "x-goog-request-id",
    "x-cloud-trace-context",
    "server-timing",
    "server",
  ]);
  const serverTimingMs = parseServerTimingMs(headers["server-timing"]);
  if (!res.ok) {
    return {
      skipped: false,
      ok: false,
      endpoint,
      httpStatus: res.status,
      ttfbMs: res.ttfbMs,
      totalMs: res.totalMs,
      serverTimingMs,
      headers,
      error: res.body?.error ?? { message: res.rawText.slice(0, 400) },
    };
  }
  const candidate = res.body?.candidates?.[0];
  const text = (candidate?.content?.parts ?? []).map((p) => p.text ?? "").join("");
  let validJson;
  try {
    const parsed = JSON.parse(text);
    validJson = Boolean(
      parsed && typeof parsed.status === "string" && Array.isArray(parsed.sentences),
    );
  } catch {
    validJson = false;
  }
  return {
    skipped: false,
    ok: true,
    endpoint,
    httpStatus: res.status,
    ttfbMs: res.ttfbMs,
    totalMs: res.totalMs,
    serverTimingMs,
    headers,
    modelVersion: res.body?.modelVersion ?? null,
    finishReason: candidate?.finishReason ?? null,
    validJson,
    usageMetadata: res.body?.usageMetadata ?? null,
  };
}

const TIMEOUT_ERROR_CODES = new Set([
  "ETIMEDOUT",
  "UND_ERR_HEADERS_TIMEOUT",
  "UND_ERR_BODY_TIMEOUT",
  "UND_ERR_CONNECT_TIMEOUT",
]);

function extractErrorFields(err) {
  if (!(err instanceof Error)) {
    return { name: typeof err, message: String(err) };
  }
  const fields = {
    name: err.name || "Error",
    message: err.message || "",
  };
  for (const key of ["code", "errno", "syscall", "address", "port", "hostname"]) {
    if (err[key] !== undefined && err[key] !== null) {
      fields[key] = err[key];
    }
  }
  return fields;
}

function describeError(err) {
  const causes = [];
  const seen = new Set();
  let current = err;
  while (current !== undefined && current !== null && causes.length < 6) {
    if (typeof current === "object" && seen.has(current)) {
      break;
    }
    if (typeof current === "object") {
      seen.add(current);
    }
    causes.push(extractErrorFields(current));
    current = current instanceof Error ? current.cause : undefined;
  }
  const primary = causes[0] ?? { name: "Error", message: String(err) };
  const summary = causes
    .map((c) => {
      const codeTag = c.code ? ` [${c.code}]` : "";
      const detail = c.message ? `: ${c.message}` : "";
      return `${c.name}${codeTag}${detail}`;
    })
    .join(" <- ");
  const isTimeout = causes.some(
    (c) => c.name === "AbortError" || c.name === "TimeoutError" || TIMEOUT_ERROR_CODES.has(c.code),
  );
  return {
    name: primary.name,
    message: primary.message,
    code: primary.code ?? causes.find((c) => c.code)?.code ?? null,
    summary,
    isTimeout,
    causes,
    stack: err instanceof Error && err.stack ? err.stack : null,
  };
}

function buildHttpsResponse(res, chunks, ttfbMs, totalMs) {
  const rawText = Buffer.concat(chunks).toString("utf8");
  const normalizedHeaders = new Headers();
  for (const [k, v] of Object.entries(res.headers)) {
    if (Array.isArray(v)) {
      normalizedHeaders.set(k, v.join(", "));
    } else if (v !== undefined) {
      normalizedHeaders.set(k, String(v));
    }
  }
  let parsedBody;
  try {
    parsedBody = rawText ? JSON.parse(rawText) : null;
  } catch {
    parsedBody = null;
  }
  const status = res.statusCode ?? 0;
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: normalizedHeaders,
    body: parsedBody,
    rawText,
    ttfbMs,
    totalMs,
  };
}

function requestJsonHttps(urlString, { method = "POST", headers = {}, body, timeoutMs = 60_000 }) {
  const url = new URL(urlString);
  const bodyBuffer = body === undefined ? undefined : Buffer.from(body, "utf8");
  const requestHeaders =
    bodyBuffer === undefined
      ? { ...headers }
      : { ...headers, "Content-Length": String(bodyBuffer.byteLength) };

  return new Promise((resolve, reject) => {
    const start = Date.now();
    let settled = false;
    let ttfbMs = null;

    const fail = (err) => {
      if (settled) {
        return;
      }
      settled = true;
      clearTimeout(timer);
      reject(Object.assign(err, { _elapsedMs: Date.now() - start, _ttfbMs: ttfbMs }));
    };

    const req = https.request(
      {
        protocol: url.protocol,
        hostname: url.hostname,
        port: url.port || 443,
        path: `${url.pathname}${url.search}`,
        method,
        headers: requestHeaders,
      },
      (res) => {
        ttfbMs = Date.now() - start;
        const chunks = [];
        res.on("data", (chunk) => chunks.push(chunk));
        res.on("error", fail);
        res.on("aborted", () => fail(new Error("Response stream aborted by peer")));
        res.on("end", () => {
          if (settled) {
            return;
          }
          settled = true;
          clearTimeout(timer);
          resolve(buildHttpsResponse(res, chunks, ttfbMs, Date.now() - start));
        });
      },
    );

    const timer = setTimeout(() => {
      const err = new Error(`Probe timed out after ${timeoutMs} ms`);
      err.name = "TimeoutError";
      err.code = "ETIMEDOUT";
      req.destroy(err);
    }, timeoutMs);

    req.on("error", fail);
    if (bodyBuffer !== undefined) {
      req.write(bodyBuffer);
    }
    req.end();
  });
}

async function runSyntheticProbe({ project, location, model, thinking, timeoutMs, token }) {
  const endpoint =
    `${vertexBaseUrl(location)}/v1beta1/projects/${encodeURIComponent(project)}` +
    `/locations/${encodeURIComponent(location)}/publishers/google/models/${encodeURIComponent(model)}:generateContent`;

  const payload = {
    contents: [{ role: "user", parts: [{ text: SYNTHETIC_PROMPT }] }],
    generationConfig: {
      temperature: 0,
      candidateCount: 1,
      maxOutputTokens: 256,
      thinkingConfig: { thinkingLevel: thinking },
      responseMimeType: "application/json",
      responseJsonSchema: SYNTHETIC_RESPONSE_JSON_SCHEMA,
    },
  };

  const startedAt = Date.now();
  try {
    // Use node:https directly so --timeout-ms works beyond undici's 300 s default headers/body timeout.
    const res = await requestJsonHttps(endpoint, {
      method: "POST",
      timeoutMs,
      headers: {
        ...authHeaders(token),
        "Content-Type": "application/json",
      },
      body: JSON.stringify(payload),
    });
    return parseSyntheticProbeResponse(res, endpoint);
  } catch (err) {
    const info = describeError(err);
    const elapsedMs =
      err && typeof err === "object" && typeof err._elapsedMs === "number"
        ? err._elapsedMs
        : Date.now() - startedAt;
    const ttfbMs =
      err && typeof err === "object" && typeof err._ttfbMs === "number" ? err._ttfbMs : null;
    return {
      skipped: false,
      ok: false,
      endpoint,
      httpStatus: null,
      timedOut: info.isTimeout,
      ttfbMs,
      totalMs: elapsedMs,
      error: info,
    };
  }
}

async function queryMonitoringSeries(project, token, filter, startIso, endIso) {
  const url = new URL(
    `https://monitoring.googleapis.com/v3/projects/${encodeURIComponent(project)}/timeSeries`,
  );
  url.searchParams.set("filter", filter);
  url.searchParams.set("interval.startTime", startIso);
  url.searchParams.set("interval.endTime", endIso);

  const series = [];
  let pageToken = "";
  while (true) {
    if (pageToken) {
      url.searchParams.set("pageToken", pageToken);
    }
    const res = await fetchJson(url.toString(), { headers: authHeaders(token, project) });
    if (!res.ok) {
      return {
        ok: false,
        status: res.status,
        error: res.body?.error?.message ?? res.rawText.slice(0, 300),
        timeSeries: [],
      };
    }
    series.push(...(res.body?.timeSeries ?? []));
    pageToken = res.body?.nextPageToken ?? "";
    if (!pageToken) {
      break;
    }
  }
  return { ok: true, status: 200, timeSeries: series };
}

function summarizeInvocations(timeSeries) {
  const groups = new Map();
  for (const ts of timeSeries) {
    const m = ts.metric?.labels ?? {};
    const r = ts.resource?.labels ?? {};
    const model = r.model_user_id ?? m.model_user_id ?? "unknown";
    const location = r.location ?? m.location ?? "unknown";
    const key = [
      model,
      location,
      m.request_type ?? "unknown",
      m.shared_request_type ?? "",
      m.response_code ?? "unknown",
    ].join("|");
    const count = (ts.points ?? []).reduce(
      (sum, point) => sum + Number(point.value?.int64Value ?? 0),
      0,
    );
    const existing = groups.get(key) ?? {
      model,
      location,
      requestType: m.request_type ?? "unknown",
      sharedRequestType: m.shared_request_type ?? "",
      responseCode: m.response_code ?? "unknown",
      count: 0,
    };
    existing.count += count;
    groups.set(key, existing);
  }
  return [...groups.values()].sort(
    (a, b) =>
      a.model.localeCompare(b.model) ||
      a.location.localeCompare(b.location) ||
      a.responseCode.localeCompare(b.responseCode),
  );
}

function summarizeLatencies(timeSeries) {
  const groups = new Map();
  for (const ts of timeSeries) {
    const m = ts.metric?.labels ?? {};
    if (m.latency_type && m.latency_type !== "total") {
      continue;
    }
    const r = ts.resource?.labels ?? {};
    const model = r.model_user_id ?? m.model_user_id ?? "unknown";
    const location = r.location ?? m.location ?? "unknown";
    const key = [model, location].join("|");
    const existing = groups.get(key) ?? {
      model,
      location,
      samples: 0,
      weightedSumMs: 0,
    };
    for (const point of ts.points ?? []) {
      const dist = point.value?.distributionValue;
      const count = Number(dist?.count ?? 0);
      const mean = Number(dist?.mean ?? 0);
      existing.samples += count;
      existing.weightedSumMs += count * mean;
    }
    groups.set(key, existing);
  }
  return [...groups.values()]
    .map((g) => ({
      model: g.model,
      location: g.location,
      samples: g.samples,
      meanMs: g.samples > 0 ? Math.round(g.weightedSumMs / g.samples) : null,
    }))
    .sort((a, b) => a.model.localeCompare(b.model) || a.location.localeCompare(b.location));
}

function sumQuotaExceeded(timeSeries) {
  let total = 0;
  for (const ts of timeSeries) {
    for (const point of ts.points ?? []) {
      total += Number(point.value?.int64Value ?? 0);
    }
  }
  return total;
}

async function checkCloudMonitoring({ project, windowMinutes, token }) {
  const endMs = Date.now();
  const startIso = new Date(endMs - windowMinutes * 60_000).toISOString();
  const endIso = new Date(endMs).toISOString();

  const [invocationsRes, latenciesRes, quotaRes] = await Promise.all([
    queryMonitoringSeries(
      project,
      token,
      'metric.type="aiplatform.googleapis.com/publisher/online_serving/model_invocation_count"',
      startIso,
      endIso,
    ),
    queryMonitoringSeries(
      project,
      token,
      'metric.type="aiplatform.googleapis.com/publisher/online_serving/model_invocation_latencies"',
      startIso,
      endIso,
    ),
    queryMonitoringSeries(
      project,
      token,
      'metric.type="serviceruntime.googleapis.com/quota/exceeded"',
      startIso,
      endIso,
    ),
  ]);

  return {
    windowStart: startIso,
    windowEnd: endIso,
    invocations: {
      ok: invocationsRes.ok,
      error: invocationsRes.error ?? null,
      groups: invocationsRes.ok ? summarizeInvocations(invocationsRes.timeSeries) : [],
    },
    latencies: {
      ok: latenciesRes.ok,
      error: latenciesRes.error ?? null,
      groups: latenciesRes.ok ? summarizeLatencies(latenciesRes.timeSeries) : [],
    },
    quotaExceeded: {
      ok: quotaRes.ok,
      error: quotaRes.error ?? null,
      count: quotaRes.ok ? sumQuotaExceeded(quotaRes.timeSeries) : null,
      seriesCount: quotaRes.timeSeries.length,
    },
  };
}

function isRecentIso(iso, cutoffMs) {
  if (!iso) {
    return false;
  }
  const ts = Date.parse(iso);
  return Number.isFinite(ts) && ts >= cutoffMs;
}

function isAiServiceHealthEvent(event) {
  const impactText = JSON.stringify(event.eventImpacts ?? []);
  return AI_PRODUCT_PATTERN.test(`${event.title ?? ""} ${impactText}`);
}

async function checkServiceHealth({ project, token }) {
  const url =
    `https://servicehealth.googleapis.com/v1/projects/${encodeURIComponent(project)}` +
    "/locations/global/events?pageSize=50";
  const cutoffMs = Date.now() - RECENT_INCIDENT_DAYS * 86_400_000;

  try {
    const res = await fetchJson(url, { headers: authHeaders(token, project) });
    if (!res.ok) {
      return {
        ok: false,
        httpStatus: res.status,
        error: res.body?.error?.message ?? res.rawText.slice(0, 300),
        activeAiEvents: [],
        recentAiEvents: [],
      };
    }
    const events = res.body?.events ?? [];
    const activeAiEvents = [];
    const recentAiEvents = [];
    for (const event of events) {
      if (!isAiServiceHealthEvent(event)) {
        continue;
      }
      const summary = {
        name: event.name,
        state: event.state,
        detailedState: event.detailedState,
        relevance: event.relevance,
        startTime: event.startTime ?? null,
        endTime: event.endTime ?? null,
        title: event.title ?? "",
      };
      if (event.state === "ACTIVE") {
        activeAiEvents.push(summary);
      } else if (
        isRecentIso(event.startTime, cutoffMs) ||
        isRecentIso(event.updateTime, cutoffMs)
      ) {
        recentAiEvents.push(summary);
      }
    }
    return {
      ok: true,
      httpStatus: res.status,
      totalInspected: events.length,
      activeAiEvents,
      recentAiEvents,
    };
  } catch (err) {
    const info = describeError(err);
    return {
      ok: false,
      httpStatus: null,
      error: info.summary,
      errorDetails: info,
      activeAiEvents: [],
      recentAiEvents: [],
    };
  }
}

async function checkPublicStatus() {
  const cutoffMs = Date.now() - RECENT_INCIDENT_DAYS * 86_400_000;
  try {
    const res = await fetchJson(PUBLIC_STATUS_URL);
    if (!res.ok) {
      return {
        ok: false,
        httpStatus: res.status,
        error: `HTTP ${res.status}`,
        activeAiIncidents: [],
        recentAiIncidents: [],
        latestOverall: null,
      };
    }
    const incidents = Array.isArray(res.body) ? res.body : [];
    const activeAiIncidents = [];
    const recentAiIncidents = [];
    for (const incident of incidents) {
      const text = `${incident.service_name ?? ""} ${incident.external_desc ?? ""}`;
      if (!AI_PRODUCT_PATTERN.test(text)) {
        continue;
      }
      const summary = {
        id: incident.id,
        service: incident.service_name,
        severity: incident.severity,
        begin: incident.begin,
        end: incident.end ?? null,
        description: incident.external_desc,
      };
      if (!incident.end) {
        activeAiIncidents.push(summary);
      } else if (isRecentIso(incident.begin, cutoffMs)) {
        recentAiIncidents.push(summary);
      }
    }
    const latest = incidents[0];
    return {
      ok: true,
      httpStatus: res.status,
      totalIncidents: incidents.length,
      activeAiIncidents,
      recentAiIncidents,
      latestOverall: latest
        ? { service: latest.service_name, begin: latest.begin, end: latest.end ?? null }
        : null,
    };
  } catch (err) {
    const info = describeError(err);
    return {
      ok: false,
      httpStatus: null,
      error: info.summary,
      errorDetails: info,
      activeAiIncidents: [],
      recentAiIncidents: [],
      latestOverall: null,
    };
  }
}

function upgradeLevel(current, next) {
  const rank = { NORMAL: 0, ELEVATED: 1, HIGH_LOAD_HINT: 2, DEGRADED_INCIDENT: 3 };
  return rank[next] > rank[current] ? next : current;
}

function evaluateFailedProbe(probe, state) {
  const isLoadCode =
    probe.timedOut ||
    probe.httpStatus === 429 ||
    probe.httpStatus === 503 ||
    probe.httpStatus === 504;
  if (isLoadCode) {
    state.level = upgradeLevel(state.level, "HIGH_LOAD_HINT");
    const reason = probe.timedOut
      ? `timed out (${probe.error?.code ?? "TIMEOUT"})`
      : `returned HTTP ${probe.httpStatus}`;
    state.hints.push(`Synthetic probe ${reason} after ${formatMs(probe.totalMs)}.`);
    return;
  }
  state.level = upgradeLevel(state.level, "ELEVATED");
  const detail = probe.httpStatus
    ? `HTTP ${probe.httpStatus}`
    : (probe.error?.summary ?? probe.error?.message ?? "network error");
  state.hints.push(`Synthetic probe failed (${detail}) after ${formatMs(probe.totalMs)}.`);
}

function evaluateProbeSignals(probe, state) {
  if (!probe || probe.skipped) {
    return;
  }
  if (!probe.ok) {
    evaluateFailedProbe(probe, state);
    return;
  }

  const latencyMs = probe.serverTimingMs ?? probe.totalMs;
  if (latencyMs >= 15_000) {
    state.level = upgradeLevel(state.level, "HIGH_LOAD_HINT");
    state.hints.push(
      `Synthetic probe server latency is high (${Math.round(latencyMs)} ms >= 15 s).`,
    );
  } else if (latencyMs >= 6_000) {
    state.level = upgradeLevel(state.level, "ELEVATED");
    state.hints.push(`Synthetic probe latency is elevated (${Math.round(latencyMs)} ms >= 6 s).`);
  }

  const thoughts = probe.usageMetadata?.thoughtsTokenCount ?? 0;
  if (thoughts > 0) {
    state.hints.push(`Probe generated ${thoughts} thinking tokens, which adds to latency.`);
  }
  if (!probe.validJson) {
    state.hints.push("Probe returned 200 OK but output did not match the expected JSON shape.");
  }
}

function evaluateMonitoringSignals(monitoring, targetModel, targetLocation, state) {
  const targetRows = monitoring.invocations.groups.filter(
    (g) => g.model === targetModel && g.location === targetLocation,
  );
  const countByCode = (predicate) =>
    targetRows.filter((r) => predicate(r.responseCode)).reduce((sum, r) => sum + r.count, 0);

  const count429 = countByCode((c) => c === "429");
  const count499 = countByCode((c) => c === "499");
  const count5xx = countByCode((c) => /^5/.test(c));
  const totalTarget = countByCode(() => true);
  const quotaExceeded = monitoring.quotaExceeded.count ?? 0;

  if (quotaExceeded > 0) {
    state.hints.push(
      `Static project quota exceeded ${quotaExceeded} time(s) — check IAM & Admin > Quotas before assuming DSQ load.`,
    );
  }
  if (count429 > 0 && quotaExceeded === 0) {
    state.level = upgradeLevel(state.level, "HIGH_LOAD_HINT");
    state.hints.push(
      `${count429}/${totalTarget} ${targetModel} (${targetLocation}) calls returned 429 with 0 static quota-exceeded events (consistent with DSQ contention).`,
    );
  }
  if (count499 > 0) {
    state.level = upgradeLevel(state.level, "ELEVATED");
    state.hints.push(
      `${count499}/${totalTarget} ${targetModel} (${targetLocation}) calls ended with 499 (client timeout/abort).`,
    );
  }
  if (count5xx > 0) {
    state.level = upgradeLevel(state.level, "HIGH_LOAD_HINT");
    state.hints.push(
      `${count5xx}/${totalTarget} ${targetModel} (${targetLocation}) calls returned 5xx.`,
    );
  }

  const targetLatency = monitoring.latencies.groups.find(
    (g) => g.model === targetModel && g.location === targetLocation,
  );
  if (targetLatency?.meanMs !== null && targetLatency?.meanMs >= 15_000) {
    state.level = upgradeLevel(state.level, "ELEVATED");
    state.hints.push(
      `Average observed ${targetModel} (${targetLocation}) latency is ${targetLatency.meanMs} ms across ${targetLatency.samples} call(s).`,
    );
  }
}

function assessLoadState({ model, location, probe, monitoring, serviceHealth, publicStatus }) {
  const state = { level: "NORMAL", hints: [] };

  if (serviceHealth.activeAiEvents.length > 0 || publicStatus.activeAiIncidents.length > 0) {
    state.level = upgradeLevel(state.level, "DEGRADED_INCIDENT");
    state.hints.push(
      "Active Vertex AI / Gemini incident reported by Service Health or Google Cloud Status.",
    );
  }

  evaluateProbeSignals(probe, state);
  evaluateMonitoringSignals(monitoring, model, location, state);

  if (state.hints.length === 0) {
    state.hints.push("No high-load, throttling, or active incident signals detected.");
  }
  return state;
}

function formatMs(value) {
  return value === null || value === undefined ? "n/a" : `${Math.round(value)} ms`;
}

function colorLevel(level) {
  const codes = {
    NORMAL: "\x1b[32m",
    ELEVATED: "\x1b[33m",
    HIGH_LOAD_HINT: "\x1b[31m",
    DEGRADED_INCIDENT: "\x1b[31m",
  };
  return `${codes[level] ?? ""}${level}\x1b[0m`;
}

function printProbeFailure(probe) {
  console.log(` Status:        \x1b[31mFAILED\x1b[0m (HTTP ${probe.httpStatus ?? "n/a"})`);
  const ttfb =
    probe.ttfbMs === null || probe.ttfbMs === undefined ? "none" : formatMs(probe.ttfbMs);
  console.log(` Elapsed:       ${formatMs(probe.totalMs)} (TTFB: ${ttfb})`);
  const error = probe.error ?? {};
  const errText = error.summary ?? error.message ?? JSON.stringify(error);
  console.log(` Error:         ${errText}`);
  if (error.code) {
    console.log(` Error Code:    ${error.code}`);
  }
  if (error.status || error.details) {
    console.log(
      ` Error Details: ${JSON.stringify({ status: error.status, details: error.details })}`,
    );
  }
  if (Array.isArray(error.causes) && error.causes.length > 1) {
    console.log(" Cause Chain:");
    for (const cause of error.causes) {
      console.log(`   - ${JSON.stringify(cause)}`);
    }
  }
  if (probe.headers && Object.keys(probe.headers).length > 0) {
    console.log(` Headers:       ${JSON.stringify(probe.headers)}`);
  }
}

function printProbeSuccess(probe) {
  const usage = probe.usageMetadata ?? {};
  console.log(
    ` Status:        \x1b[32mHTTP ${probe.httpStatus}\x1b[0m (valid JSON: ${probe.validJson})`,
  );
  console.log(
    ` Latency:       total ${formatMs(probe.totalMs)}, TTFB ${formatMs(probe.ttfbMs)}, server-timing ${formatMs(probe.serverTimingMs)}`,
  );
  console.log(
    ` Tokens:        in=${usage.promptTokenCount ?? "?"} out=${usage.candidatesTokenCount ?? "?"} thoughts=${usage.thoughtsTokenCount ?? 0} total=${usage.totalTokenCount ?? "?"}`,
  );
  console.log(
    ` Metadata:      modelVersion=${probe.modelVersion ?? "n/a"} trafficType=${usage.trafficType ?? "n/a"} requestId=${probe.headers["x-goog-request-id"] ?? "n/a"}`,
  );
}

function printProbeSection(probe) {
  console.log("\n--- 1. Synthetic Vertex AI Probe (responseJsonSchema) ---");
  if (probe.skipped) {
    console.log(" Skipped (--no-probe).");
    return;
  }
  console.log(` Endpoint:      ${probe.endpoint}`);
  if (!probe.ok) {
    printProbeFailure(probe);
    return;
  }
  printProbeSuccess(probe);
}

function printInvocations(invocations) {
  if (!invocations.ok) {
    console.log(` Invocations:   unavailable (${invocations.error})`);
    return;
  }
  if (invocations.groups.length === 0) {
    console.log(" Invocations:   none recorded in window.");
    return;
  }
  console.log(" Invocations (model | location | pool | status -> count):");
  for (const g of invocations.groups) {
    const pool = g.sharedRequestType ? `${g.requestType}/${g.sharedRequestType}` : g.requestType;
    console.log(`   ${g.model} | ${g.location} | ${pool} | HTTP ${g.responseCode} -> ${g.count}`);
  }
}

function printLatencies(latencies) {
  if (!latencies.ok) {
    console.log(` Latencies:     unavailable (${latencies.error})`);
    return;
  }
  if (latencies.groups.length === 0) {
    console.log(" Latencies:     none recorded in window.");
    return;
  }
  console.log(" Total latency means (model | location -> mean, samples):");
  for (const g of latencies.groups) {
    console.log(`   ${g.model} | ${g.location} -> ${formatMs(g.meanMs)} (${g.samples} samples)`);
  }
}

function printMonitoringSection(monitoring, windowMinutes) {
  console.log(`\n--- 2. Cloud Monitoring (last ${windowMinutes} min) ---`);
  printInvocations(monitoring.invocations);
  printLatencies(monitoring.latencies);
  if (monitoring.quotaExceeded.ok) {
    console.log(
      ` Static Quotas: ${monitoring.quotaExceeded.count} exceeded event(s) (${monitoring.quotaExceeded.seriesCount} series)`,
    );
  } else {
    console.log(` Static Quotas: unavailable (${monitoring.quotaExceeded.error})`);
  }
}

function printHealthSection(serviceHealth, publicStatus) {
  console.log("\n--- 3. Service Health & Public Cloud Status ---");
  if (serviceHealth.ok) {
    console.log(
      ` Service Health API:  ${serviceHealth.activeAiEvents.length} active AI event(s), ${serviceHealth.recentAiEvents.length} recent (last ${RECENT_INCIDENT_DAYS}d, inspected ${serviceHealth.totalInspected})`,
    );
    for (const event of [...serviceHealth.activeAiEvents, ...serviceHealth.recentAiEvents]) {
      console.log(`   [${event.state}] ${event.startTime} — ${event.title}`);
    }
  } else {
    console.log(
      ` Service Health API:  unavailable (HTTP ${serviceHealth.httpStatus ?? "n/a"}: ${serviceHealth.error})`,
    );
  }

  if (publicStatus.ok) {
    const latest = publicStatus.latestOverall
      ? `latest overall: ${publicStatus.latestOverall.service} (${publicStatus.latestOverall.begin})`
      : "no incidents listed";
    console.log(
      ` Public Status JSON:  ${publicStatus.activeAiIncidents.length} active AI incident(s), ${publicStatus.recentAiIncidents.length} recent (${latest})`,
    );
    for (const incident of [...publicStatus.activeAiIncidents, ...publicStatus.recentAiIncidents]) {
      console.log(
        `   [${incident.severity}] ${incident.begin} — ${incident.service}: ${incident.description}`,
      );
    }
  } else {
    console.log(` Public Status JSON:  unavailable (${publicStatus.error})`);
  }
}

function printTextReport(report) {
  console.log("\n=================================================================");
  console.log(
    ` Everlast LM — AI / DSQ Pool Status [${report.project} · ${report.model} @ ${report.location}]`,
  );
  console.log("=================================================================");
  console.log(` Timestamp:     ${report.timestamp}`);
  console.log(` Assessment:    ${colorLevel(report.assessment.level)}`);
  for (const hint of report.assessment.hints) {
    console.log(`   - ${hint}`);
  }

  printProbeSection(report.probe);
  printMonitoringSection(report.monitoring, report.windowMinutes);
  printHealthSection(report.serviceHealth, report.publicStatus);

  console.log(
    "\n Note: Google Cloud does not expose internal DSQ pool utilization; treat this as diagnostic hints.\n",
  );
}

async function main() {
  const options = parseArgs(process.argv.slice(2));
  if (options.help) {
    console.log(HELP_TEXT);
    return;
  }

  const project = resolveProject(options.project);
  const token = getAccessToken();
  if (!token) {
    throw new Error(
      "Could not retrieve gcloud access token. Run `gcloud auth login` or set CLOUDSDK_AUTH_ACCESS_TOKEN.",
    );
  }

  const [probe, monitoring, serviceHealth, publicStatus] = await Promise.all([
    options.runProbe
      ? runSyntheticProbe({ ...options, project, token })
      : Promise.resolve({ skipped: true }),
    checkCloudMonitoring({ project, windowMinutes: options.windowMinutes, token }),
    checkServiceHealth({ project, token }),
    checkPublicStatus(),
  ]);

  const assessment = assessLoadState({
    model: options.model,
    location: options.location,
    probe,
    monitoring,
    serviceHealth,
    publicStatus,
  });

  const report = {
    timestamp: new Date().toISOString(),
    project,
    location: options.location,
    model: options.model,
    thinking: options.thinking,
    windowMinutes: options.windowMinutes,
    assessment,
    probe,
    monitoring,
    serviceHealth,
    publicStatus,
  };

  if (options.json) {
    console.log(JSON.stringify(report, null, 2));
    return;
  }
  printTextReport(report);
}

main().catch((err) => {
  console.error(`Error: ${err instanceof Error ? err.message : String(err)}`);
  process.exit(1);
});
