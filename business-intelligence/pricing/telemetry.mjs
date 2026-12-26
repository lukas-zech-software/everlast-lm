/**
 * Reads the telemetry of one period for the pricing report (FR-BI-01, FR-BI-02, D34, research R2 and R9).
 *
 * Usage events come from Cloud Logging, AI calls and document recognition calls from Cloud Trace. On `dev`, traces
 * contain complete questions and answers (DEV-10), so everything except a fixed list of fields is dropped here
 * (NFR-SEC-01). Read-only.
 *
 * Missing AI calls would make Chat look cheaper than it is, so the records are compared with two independent metrics
 * and nothing is returned if the data is incomplete (FR-007, R3).
 */
import { setTimeout as sleep } from "node:timers/promises";

const HOUR_MS = 3_600_000;
/** Follow-ups and events recorded shortly after midnight need the records on the other side of it (R4). */
const MARGIN_MS = HOUR_MS;
const RETENTION_DAYS = 30;
/** Cloud Trace allows about 12 detailed reads per minute (R2). */
const TRACE_PAUSE_MS = 5_500;
const RETRY_WAITS_MS = [15_000, 30_000, 60_000];
const DEV_SERVICE = /^everlast-dev-/;
const AI_OPERATIONS = new Set(["generate_content", "embed_content"]);

/** The data is not complete enough for a report. The message is safe to show: it contains no telemetry. */
export class IncompleteDataError extends Error {}

/** Only a used-up quota and a failure on Google's side can disappear by waiting. */
const isTemporary = (status) => status === 429 || status >= 500;

/** One attempt: the content, or why there is none. Never the text of the response, which could contain telemetry. */
async function tryRequest(source, url, init) {
  try {
    const response = await source.fetch(url, {
      ...init,
      headers: {
        Authorization: `Bearer ${source.token}`,
        "X-Goog-User-Project": source.projectId,
        ...init.headers,
      },
    });
    if (response.ok) return { content: await response.json() };
    return { problem: `HTTP ${response.status}`, isFinal: !isTemporary(response.status) };
  } catch {
    return { problem: "no usable response" };
  }
}

async function requestJson(source, name, url, init = {}) {
  for (const waitMs of [...RETRY_WAITS_MS, undefined]) {
    const { content, problem, isFinal } = await tryRequest(source, url, init);
    if (content) return content;
    if (isFinal || waitMs === undefined) {
      throw new IncompleteDataError(`Reading the ${name} failed: ${problem}.`);
    }
    await source.wait(waitMs);
  }
}

/** Collects `key` of every page. `requestPage` gets the token of the page, or nothing for the first one. */
async function readPages(key, requestPage) {
  const items = [];
  let pageToken;
  do {
    const page = await requestPage(pageToken);
    items.push(...(page[key] ?? []));
    pageToken = page.nextPageToken;
  } while (pageToken);
  return items;
}

function readUsageEntries(source, window) {
  const url = "https://logging.googleapis.com/v2/entries:list";
  const query = {
    resourceNames: [`projects/${source.projectId}`],
    filter: [
      'jsonPayload.event_name="everlast.usage"',
      `timestamp>="${window.start}"`,
      `timestamp<"${window.end}"`,
    ].join(" AND "),
    orderBy: "timestamp asc",
    pageSize: 1_000,
  };
  return readPages("entries", (pageToken) =>
    requestJson(source, "usage events", url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...query, pageToken }),
    }),
  );
}

function readTraces(source, window, name, filter) {
  const url = `https://cloudtrace.googleapis.com/v1/projects/${encodeURIComponent(source.projectId)}/traces`;
  return readPages("traces", async (pageToken) => {
    if (pageToken) await source.wait(TRACE_PAUSE_MS);
    const params = new URLSearchParams({
      startTime: window.start,
      endTime: window.end,
      view: "COMPLETE",
      pageSize: "100",
      filter,
      ...(pageToken && { pageToken }),
    });
    return requestJson(source, name, `${url}?${params}`);
  });
}

/** Counts of one metric in the period, per value of `label`. Without any series, the result is empty. */
async function readCounts(source, { name, type, label }) {
  const { period, projectId } = source;
  const url = `https://monitoring.googleapis.com/v3/projects/${encodeURIComponent(projectId)}/timeSeries`;
  const series = await readPages("timeSeries", (pageToken) => {
    const params = new URLSearchParams({
      filter: `metric.type="prometheus.googleapis.com/${type}/counter"`,
      "interval.startTime": new Date(period.from).toISOString(),
      "interval.endTime": new Date(period.toExclusive).toISOString(),
      "aggregation.alignmentPeriod": `${period.days * 24 * 3_600}s`,
      "aggregation.perSeriesAligner": "ALIGN_DELTA",
      ...(pageToken && { pageToken }),
    });
    return requestJson(source, name, `${url}?${params}`);
  });
  const counts = new Map();
  for (const { metric, points = [] } of series) {
    const key = metric.labels?.[label] ?? metric.labels?.[label.replaceAll(".", "_")];
    const count = points.reduce(
      (sum, { value }) => sum + Number(value.doubleValue ?? value.int64Value ?? 0),
      0,
    );
    counts.set(key, (counts.get(key) ?? 0) + count);
  }
  return counts;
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

function checkRetention({ period, now }) {
  if (now.getTime() - Date.parse(period.from) > RETENTION_DAYS * 24 * HOUR_MS) {
    throw new IncompleteDataError(
      `Telemetry from ${period.from} is no longer complete, because it is deleted after ${RETENTION_DAYS} days.`,
    );
  }
}

const isTurn = ({ action }) => action === "chat.turn";
const total = (numbers) => numbers.reduce((sum, number) => sum + number, 0);

/**
 * Compares the records with the token metric and the action metric. The records include one more hour on both sides,
 * because the metrics are written up to a minute later. That can hide a loss of the same size, but never invents one.
 */
async function checkCompleteness(source, { events, aiCalls }) {
  const tokenCounts = await readCounts(source, {
    name: "token metric",
    type: "everlast.genai.token.usage",
    label: "everlast.token.kind",
  });
  const actionCounts = await readCounts(source, {
    name: "action metric",
    type: "everlast.notebook.actions",
    label: "everlast.action",
  });

  const turnsInPeriod = events.filter((event) => event.inPeriod && isTurn(event)).length;
  const tokensInPeriod = total(
    aiCalls.filter(({ inPeriod }) => inPeriod).map(({ input, output }) => input + output),
  );
  if (tokenCounts.size === 0 && turnsInPeriod + tokensInPeriod > 0) {
    throw new IncompleteDataError("The token metric has no data for the period.");
  }
  if (!actionCounts.get("chat.turn") && turnsInPeriod > 0) {
    throw new IncompleteDataError("The action metric has no chat attempts for the period.");
  }

  const recorded = total(aiCalls.map(({ input, output }) => input + output));
  const expected = (tokenCounts.get("input") ?? 0) + (tokenCounts.get("output") ?? 0);
  if (recorded * 100 < expected * 99) {
    throw new IncompleteDataError(
      `AI calls are missing: they contain ${recorded} of ${Math.round(expected)} tokens.`,
    );
  }
  const turns = events.filter(isTurn).length;
  const expectedTurns = Math.floor(actionCounts.get("chat.turn") ?? 0);
  if (turns < expectedTurns) {
    throw new IncompleteDataError(
      `Records of chat attempts are missing: found ${turns} of ${expectedTurns}.`,
    );
  }
}

/**
 * @param {{ projectId: string, token: string, period: { from: string, toExclusive: string, days: number },
 *   now: Date, fetch: typeof globalThis.fetch, wait?: (ms: number) => Promise<unknown> }} options
 *   `period` holds UTC dates; the end is excluded.
 */
export async function readDataset(options) {
  const source = { wait: sleep, ...options };
  checkRetention(source);
  const start = Date.parse(source.period.from);
  const end = Date.parse(source.period.toExclusive);
  const isInPeriod = (time) => time >= start && time < end;
  const window = {
    start: new Date(start - MARGIN_MS).toISOString(),
    end: new Date(end + MARGIN_MS).toISOString(),
  };

  const entries = await readUsageEntries(source, window);
  const events = entries
    .filter(({ resource }) => isDev(resource?.labels?.service_name))
    .map((entry) => toEvent(entry, isInPeriod))
    .sort((a, b) => a.time - b.time);
  if (!events.some(({ inPeriod }) => inPeriod)) {
    throw new IncompleteDataError("There is no usage event from dev in the period.");
  }

  const aiTraces = await readTraces(source, window, "AI calls", "label:gen_ai.operation.name");
  await source.wait(TRACE_PAUSE_MS);
  const documentTraces = await readTraces(
    source,
    window,
    "document recognition calls",
    "+gcp.client.service:documentai",
  );
  const dataset = {
    period: source.period,
    events,
    aiCalls: aiTraces.flatMap((trace) => aiCallsOf(trace, isInPeriod)),
    documentCalls: documentTraces.flatMap((trace) => documentCallsOf(trace, isInPeriod)),
  };
  await checkCompleteness(source, dataset);
  return dataset;
}
