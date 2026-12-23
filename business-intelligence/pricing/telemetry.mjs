/**
 * Reads the telemetry of one period for the pricing report (FR-BI-01, FR-BI-02, D34, research R2 and R9).
 *
 * Usage events come from Cloud Logging, AI calls and document recognition calls from Cloud Trace. On `dev`, traces
 * contain complete questions and answers (DEV-10), so everything except a fixed list of fields is dropped here
 * (NFR-SEC-01). Read-only.
 */
const HOUR_MS = 3_600_000;
/** Follow-ups and events recorded shortly after midnight need the records on the other side of it (R4). */
const MARGIN_MS = HOUR_MS;
const DEV_SERVICE = /^everlast-dev-/;
const AI_OPERATIONS = new Set(["generate_content", "embed_content"]);

/** The data is not complete enough for a report. The message is safe to show: it contains no telemetry. */
export class IncompleteDataError extends Error {}

async function requestJson(source, name, url, init = {}) {
  const response = await source.fetch(url, {
    ...init,
    headers: {
      Authorization: `Bearer ${source.token}`,
      "X-Goog-User-Project": source.projectId,
      ...init.headers,
    },
  });
  if (!response.ok) {
    throw new IncompleteDataError(`Reading ${name} failed with HTTP ${response.status}.`);
  }
  return response.json();
}

async function readUsageEntries(source, window) {
  const page = await requestJson(
    source,
    "usage events",
    "https://logging.googleapis.com/v2/entries:list",
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        resourceNames: [`projects/${source.projectId}`],
        filter: [
          'jsonPayload.event_name="everlast.usage"',
          `timestamp>="${window.start}"`,
          `timestamp<"${window.end}"`,
        ].join(" AND "),
        orderBy: "timestamp asc",
        pageSize: 1_000,
      }),
    },
  );
  return page.entries ?? [];
}

async function readTraces(source, window, name, filter) {
  const params = new URLSearchParams({
    startTime: window.start,
    endTime: window.end,
    view: "COMPLETE",
    pageSize: "100",
    filter,
  });
  const url = `https://cloudtrace.googleapis.com/v1/projects/${encodeURIComponent(source.projectId)}/traces`;
  const page = await requestJson(source, name, `${url}?${params}`);
  return page.traces ?? [];
}

const isDev = (service = "") => DEV_SERVICE.test(service);
const spansOfDev = (trace) =>
  (trace.spans ?? []).filter(({ labels }) => isDev(labels?.["faas.name"]));

function toEvent({ timestamp, trace, jsonPayload }, isInPeriod) {
  const time = Date.parse(timestamp);
  return {
    time,
    inPeriod: isInPeriod(time),
    action: jsonPayload["everlast.action"],
    outcome: jsonPayload["everlast.outcome"],
    notebook: jsonPayload["everlast.notebook.id"],
    account: jsonPayload["user.id"],
    trace: trace?.split("/").at(-1),
  };
}

function toAiCall({ startTime, labels }, { trace, finished, isInPeriod }) {
  const start = Date.parse(startTime);
  const failed = "error.type" in labels;
  const tokens = (kind) => (failed ? 0 : Number(labels[`gen_ai.usage.${kind}`] ?? 0));
  return {
    start,
    inPeriod: isInPeriod(start),
    model: labels["gen_ai.request.model"],
    feature: labels["everlast.feature"],
    notebook: labels["everlast.notebook.id"],
    input: tokens("input_tokens"),
    cached: tokens("cache_read.input_tokens"),
    output: tokens("output_tokens"),
    failed,
    trace,
    finished,
  };
}

function aiCallsOf(trace, isInPeriod) {
  const spans = spansOfDev(trace);
  const finished = spans.some(({ kind }) => kind === "RPC_SERVER");
  return spans
    .filter(({ labels }) => AI_OPERATIONS.has(labels["gen_ai.operation.name"]))
    .map((span) => toAiCall(span, { trace: trace.traceId, finished, isInPeriod }));
}

function documentCallsOf(trace, isInPeriod) {
  return spansOfDev(trace)
    .filter(
      ({ labels }) =>
        labels["gcp.client.service"] === "documentai" &&
        labels["everlast.gcp.operation"] === "process",
    )
    .map(({ startTime }) => ({ start: Date.parse(startTime) }))
    .filter(({ start }) => isInPeriod(start));
}

/**
 * @param {{ projectId: string, token: string, period: { from: string, toExclusive: string, days: number },
 *   now: Date, fetch: typeof globalThis.fetch }} source `period` holds UTC dates; the end is excluded.
 */
export async function readDataset(source) {
  const start = Date.parse(source.period.from);
  const end = Date.parse(source.period.toExclusive);
  const isInPeriod = (time) => time >= start && time < end;
  const window = {
    start: new Date(start - MARGIN_MS).toISOString(),
    end: new Date(end + MARGIN_MS).toISOString(),
  };

  const entries = await readUsageEntries(source, window);
  const aiTraces = await readTraces(source, window, "AI calls", "label:gen_ai.operation.name");
  const documentTraces = await readTraces(
    source,
    window,
    "document recognition calls",
    "+gcp.client.service:documentai",
  );

  return {
    period: source.period,
    events: entries
      .filter(({ resource }) => isDev(resource?.labels?.service_name))
      .map((entry) => toEvent(entry, isInPeriod))
      .sort((a, b) => a.time - b.time),
    aiCalls: aiTraces.flatMap((trace) => aiCallsOf(trace, isInPeriod)),
    documentCalls: documentTraces.flatMap((trace) => documentCallsOf(trace, isInPeriod)),
  };
}
