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

/** Answers the read requests with one page each and records them. */
export function googleApi({ entries = [], traces = [], documents = [], tokens, turns } = {}) {
  const requests = [];
  const fetch = async (address, init = {}) => {
    const url = new URL(address);
    requests.push({ url, method: init.method ?? "GET", body: init.body && JSON.parse(init.body) });
    if (url.hostname === "logging.googleapis.com") return Response.json({ entries });
    if (url.hostname === "cloudtrace.googleapis.com") {
      return Response.json({ traces: isDocumentQuery(url) ? documents : traces });
    }
    if (url.hostname === "monitoring.googleapis.com") {
      const isTokens = url.searchParams.get("filter").includes("token.usage");
      return Response.json({ timeSeries: (isTokens ? tokens : turns) ?? [] });
    }
    throw new Error(`Unexpected request to ${url.hostname}`);
  };
  return { fetch, requests };
}
