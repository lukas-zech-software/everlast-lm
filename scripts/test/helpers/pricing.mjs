/**
 * [023-chat-monetization-report] Raw Google API records for the pricing tests, written independently of
 * `promo-week.mjs`, so that a mistake in the generator cannot hide a mistake in the reader.
 */
export const WEEK = { from: "2026-12-14", toExclusive: "2026-12-21", days: 7 };
export const NOW = new Date("2026-12-21T00:00:00Z");

/** Content that telemetry on `dev` really contains (DEV-10) and that must never leave the reader. */
export const PLANTED = {
  question: "PLANTED-QUESTION how much does the depot store?",
  answer: "PLANTED-ANSWER 480 pallets",
  title: "PLANTED-TITLE Operations",
  email: "planted.reader@example.test",
};

let nextSpan = 1;

export function usageEntry({
  time,
  action = "chat.turn",
  outcome = "answered",
  notebook = "notebook-1",
  account = "account-1",
  trace = "trace-1",
  service = "everlast-dev-api",
}) {
  return {
    insertId: `entry-${nextSpan++}`,
    timestamp: time,
    severity: "INFO",
    trace: `projects/everlast-test/traces/${trace}`,
    resource: { type: "cloud_run_revision", labels: { service_name: service } },
    jsonPayload: {
      event_name: "everlast.usage",
      message: "notebook usage",
      "everlast.action": action,
      "everlast.outcome": outcome,
      "everlast.notebook.id": notebook,
      "user.id": account,
      "user.email": PLANTED.email,
      "notebook.title": PLANTED.title,
    },
  };
}

export function aiSpan({
  start,
  operation = "generate_content",
  model = "model-a",
  feature = "chat",
  notebook = "notebook-1",
  input,
  cached,
  output,
  error,
  service = "everlast-dev-api",
}) {
  const labels = {
    "gen_ai.operation.name": operation,
    "gen_ai.request.model": model,
    "everlast.feature": feature,
    "everlast.notebook.id": notebook,
    "faas.name": service,
    "gen_ai.input.messages": PLANTED.question,
    "gen_ai.output.messages": PLANTED.answer,
  };
  if (input !== undefined) labels["gen_ai.usage.input_tokens"] = String(input);
  if (cached !== undefined) labels["gen_ai.usage.cache_read.input_tokens"] = String(cached);
  if (output !== undefined) labels["gen_ai.usage.output_tokens"] = String(output);
  if (error) labels["error.type"] = error;
  return span({ name: `${operation} ${model}`, start, kind: "RPC_CLIENT", labels });
}

export function documentSpan({ start, service = "everlast-dev-worker", operation = "process" }) {
  return span({
    name: "documentai process",
    start,
    kind: "RPC_CLIENT",
    labels: {
      "gcp.client.service": "documentai",
      "everlast.gcp.operation": operation,
      "faas.name": service,
    },
  });
}

export function serverSpan({ start, service = "everlast-dev-api" }) {
  return span({
    name: "POST /api/notebooks/:notebookId/chat/turns",
    start,
    kind: "RPC_SERVER",
    labels: { "faas.name": service },
  });
}

function span({ name, start, kind, labels }) {
  return { spanId: String(nextSpan++), name, kind, startTime: start, endTime: start, labels };
}

export const trace = (traceId, ...spans) => ({ projectId: "everlast-test", traceId, spans });

/** One counter series as `timeSeries.list` returns it after alignment to the whole period. */
export const counter = (labels, count) => ({
  metric: { labels },
  points: [{ value: { doubleValue: count } }],
});

export const isDocumentQuery = (url) => url.searchParams.get("filter")?.includes("documentai");

const isCounted = (service = "", time) =>
  service.startsWith("everlast-dev-") && isInWeek(Date.parse(time));

/** The token metric that belongs to complete traces. */
function tokensOf(traces) {
  const counted = traces
    .flatMap(({ spans }) => spans)
    .filter(({ labels }) => /^(generate|embed)_content$/.test(labels["gen_ai.operation.name"]))
    .filter(({ labels, startTime }) => isCounted(labels["faas.name"], startTime));
  return ["input", "output"].map((kind) => {
    const counts = counted.map(({ labels }) => Number(labels[`gen_ai.usage.${kind}_tokens`] || 0));
    return counter(
      { "everlast.token.kind": kind },
      counts.reduce((sum, count) => sum + count, 0),
    );
  });
}

/** The action metric that belongs to complete usage events. */
function turnsOf(entries) {
  const counted = entries.filter(
    ({ jsonPayload, resource, timestamp }) =>
      jsonPayload["everlast.action"] === "chat.turn" &&
      isCounted(resource.labels.service_name, timestamp),
  );
  return [counter({ "everlast.action": "chat.turn" }, counted.length)];
}

/**
 * Answers the read requests and records them. `pageSize` splits events and traces into pages. `fail(url, attempt)`
 * can return an error response instead. The metrics match the records unless they are given.
 */
export function googleApi({
  entries = [],
  traces = [],
  documents = [],
  tokens = tokensOf(traces),
  turns = turnsOf(entries),
  pageSize = Infinity,
  fail = () => {},
} = {}) {
  const requests = [];
  const page = (name, items, pageToken) => {
    const start = pageToken ? Number(pageToken) : 0;
    const isLast = start + pageSize >= items.length;
    return Response.json({
      [name]: items.slice(start, start + pageSize),
      ...(!isLast && { nextPageToken: String(start + pageSize) }),
    });
  };
  const fetch = async (address, init = {}) => {
    const url = new URL(address);
    const body = init.body && JSON.parse(init.body);
    requests.push({ url, method: init.method ?? "GET", body });
    const failure = fail(url, requests.filter((request) => request.url.href === url.href).length);
    if (failure) return failure;
    if (url.hostname === "logging.googleapis.com") return page("entries", entries, body.pageToken);
    if (url.hostname === "cloudtrace.googleapis.com") {
      const found = isDocumentQuery(url) ? documents : traces;
      return page("traces", found, url.searchParams.get("pageToken"));
    }
    if (url.hostname === "monitoring.googleapis.com") {
      const isTokens = url.searchParams.get("filter").includes("token.usage");
      return Response.json({ timeSeries: isTokens ? tokens : turns });
    }
    throw new Error(`Unexpected request to ${url.hostname}`);
  };
  return { fetch, requests };
}

// Records as `readDataset` returns them -------------------------------------------------------------------------

const isInWeek = (time) => time >= Date.parse(WEEK.from) && time < Date.parse(WEEK.toExclusive);

export function event({
  at = "2026-12-15T10:00:00Z",
  action = "chat.turn",
  outcome = "answered",
  notebook = "n1",
  account = "a1",
  trace: traceId = "",
}) {
  const time = Date.parse(at);
  return { time, inPeriod: isInWeek(time), action, outcome, notebook, account, trace: traceId };
}

export function call({
  at = "2026-12-15T10:00:00Z",
  model = "model-a",
  feature = "chat",
  notebook = "n1",
  input = 0,
  cached = 0,
  output = 0,
  failed = false,
  finished = true,
  trace: traceId = "",
}) {
  const start = Date.parse(at);
  return {
    start,
    inPeriod: isInWeek(start),
    model,
    feature,
    notebook,
    input,
    cached,
    output,
    failed,
    finished,
    trace: traceId,
  };
}

export const documentCall = (at = "2026-12-15T10:00:00Z") => ({ start: Date.parse(at) });

export const dataset = ({ events = [], aiCalls = [], documentCalls = [] }) => ({
  period: WEEK,
  events,
  aiCalls,
  documentCalls,
});

/** `count` attempts of one notebook on one day. */
export const attempts = (count, fields) => Array.from({ length: count }, () => event(fields));

/** The exact value of a KPI, rounded the way the expected results are: shares in percent. */
export function rounded(kpi, decimals) {
  if (kpi.status !== "available") return kpi.status;
  const scale = { share: 100, number: 1, money: 1e-12 }[kpi.kind];
  const value = (Number(kpi.numerator) / Number(kpi.denominator)) * scale;
  return value.toFixed(decimals);
}
