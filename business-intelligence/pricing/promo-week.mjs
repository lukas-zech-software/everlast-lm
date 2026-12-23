/**
 * The synthetic promo week (Gate v4.6 #1, research R10): spec/requirements/v4.6/promo_week_dataset.md.
 *
 * Answers in the format of the Google APIs, so that the synthetic report passes through the same reader as real
 * telemetry. No real user, account or notebook is behind it. The model names and prices are made up.
 */
const PERIOD = { from: "2026-12-14", toExclusive: "2026-12-21", days: 7 };
const PERIOD_START = Date.parse(PERIOD.from);
const PERIOD_END = Date.parse(PERIOD.toExclusive);
const SECOND_MS = 1_000;
const MINUTE_MS = 60 * SECOND_MS;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;
const API = "everlast-dev-api";
const WORKER = "everlast-dev-worker";

/** Notebook, account, answered, refused, failed, days with an attempt. */
const CHAT = [
  [1, 1, 113, 13, 4, 7],
  [2, 2, 87, 10, 3, 6],
  [3, 3, 34, 5, 1, 5],
  [4, 1, 20, 2, 1, 4],
  [5, 1, 16, 2, 0, 3],
  [6, 1, 13, 1, 1, 3],
  [7, 4, 11, 1, 0, 3],
  [8, 5, 9, 1, 0, 2],
  [9, 2, 7, 1, 0, 2],
  [10, 2, 6, 0, 0, 2],
  [11, 4, 4, 0, 0, 2],
  [12, 5, 3, 1, 0, 2],
  [13, 6, 3, 0, 0, 2],
  [14, 6, 3, 0, 0, 2],
  [15, 6, 2, 0, 1, 2],
  [16, 7, 3, 0, 0, 1],
  [17, 7, 2, 1, 0, 1],
  [18, 8, 3, 0, 0, 1],
  [19, 8, 2, 0, 0, 1],
  [20, 9, 1, 0, 1, 1],
  [21, 8, 1, 0, 0, 1],
  [22, 9, 1, 0, 0, 1],
  [23, 10, 1, 0, 0, 1],
  [24, 11, 1, 0, 0, 1],
  [25, 12, 1, 0, 0, 1],
  [26, 13, 0, 1, 0, 1],
  [27, 14, 1, 0, 0, 1],
  [28, 14, 0, 1, 0, 1],
];
/** Accounts of the notebooks without a chat attempt: N29 to N40. */
const OTHER_ACCOUNTS = [1, 5, 14, 15, 15, 16, 16, 17, 18, 17, 19, 20];
const ACCOUNT_OF = new Map([
  ...CHAT.map(([notebook, account]) => [notebook, account]),
  ...OTHER_ACCOUNTS.map((account, index) => [29 + index, account]),
]);

function sourcesIn(notebook) {
  if (notebook <= 6) return 5;
  if (notebook <= 20) return 4;
  return notebook <= 37 ? 2 : 0;
}

const reportsIn = (notebook) => (notebook <= 20 || (notebook >= 28 && notebook <= 37) ? 2 : 0);

const ANSWER_TOKENS = {
  answered: { input: 10_000, cached: 2_000, output: 750 },
  refused: { input: 8_000, output: 250 },
  failed: { input: 6_000 },
};

const id = (kind, number) => `${kind}-0000-4000-8000-${String(number).padStart(12, "0")}`;
const notebookId = (number) => id("0000b00c", number);
const accountId = (number) => id("0000acc0", number);

class Recorder {
  entries = [];
  traces = [];
  documentTraces = [];
  #traces = 0;
  #spans = 0;

  /** One finished request with its AI calls and, if `event` is given, its usage event. */
  request(notebook, start, calls, { event, service = API } = {}) {
    this.#traces += 1;
    const traceId = this.#traces.toString(16).padStart(32, "0");
    const server = this.#span(start, "RPC_SERVER", { "faas.name": service });
    this.traces.push({
      traceId,
      spans: [server, ...calls.map((call) => this.#aiCall(notebook, start, call, service))],
    });
    if (event) this.#event(notebook, traceId, event);
  }

  documentCall(start) {
    this.#traces += 1;
    const labels = {
      "faas.name": WORKER,
      "gcp.client.service": "documentai",
      "everlast.gcp.operation": "process",
    };
    this.documentTraces.push({
      traceId: this.#traces.toString(16).padStart(32, "0"),
      spans: [this.#span(start, "RPC_CLIENT", labels)],
    });
  }

  #event(notebook, traceId, { time, action, outcome = "none", account }) {
    this.entries.push({
      timestamp: new Date(time).toISOString(),
      trace: `projects/synthetic/traces/${traceId}`,
      resource: { labels: { service_name: API } },
      jsonPayload: {
        event_name: "everlast.usage",
        "everlast.action": action,
        "everlast.outcome": outcome,
        "everlast.notebook.id": notebookId(notebook),
        "user.id": accountId(account ?? ACCOUNT_OF.get(notebook)),
      },
    });
  }

  #aiCall(notebook, start, call, service) {
    const { feature, model, input, cached, output, operation = "generate_content" } = call;
    return this.#span(start, "RPC_CLIENT", {
      "faas.name": service,
      "gen_ai.operation.name": operation,
      "gen_ai.request.model": model,
      "everlast.feature": feature,
      "everlast.notebook.id": notebookId(notebook),
      "gen_ai.input.messages": "Synthetic question",
      "gen_ai.usage.input_tokens": String(input),
      ...(cached && { "gen_ai.usage.cache_read.input_tokens": String(cached) }),
      ...(output && { "gen_ai.usage.output_tokens": String(output) }),
    });
  }

  #span(start, kind, labels) {
    this.#spans += 1;
    const time = new Date(start).toISOString();
    return { spanId: String(this.#spans), kind, startTime: time, endTime: time, labels };
  }
}

/** An attempt whose event is recorded at `time`. Suggestions for an answer follow five or six seconds later. */
function recordAttempt(recorder, notebook, outcome, time, followUpsAt = time + 5 * SECOND_MS) {
  recorder.request(
    notebook,
    time - 9 * SECOND_MS,
    [{ feature: "chat", model: "promo-answer", ...ANSWER_TOKENS[outcome] }],
    { event: { time, action: "chat.turn", outcome } },
  );
  if (outcome === "answered") {
    recorder.request(notebook, followUpsAt, [
      { feature: "follow_ups", model: "promo-lite", input: 2_000, output: 100 },
    ]);
  }
}

function recordChat(recorder) {
  for (const [notebook, , answered, refused, failed, days] of CHAT) {
    const outcomes = [
      ...Array(answered).fill("answered"),
      ...Array(refused).fill("refused"),
      ...Array(failed).fill("failed"),
    ];
    const firstDay = notebook % (PERIOD.days - days + 1);
    outcomes.forEach((outcome, index) => {
      const day = firstDay + (index % days);
      const minute = Math.floor(index / days) * 10;
      recordAttempt(
        recorder,
        notebook,
        outcome,
        PERIOD_START + day * DAY_MS + 8 * HOUR_MS + minute * MINUTE_MS + notebook * SECOND_MS,
      );
    });
  }
}

function recordOtherActivity(recorder) {
  for (const notebook of ACCOUNT_OF.keys()) {
    const start =
      PERIOD_START + (notebook % PERIOD.days) * DAY_MS + 6 * HOUR_MS + notebook * SECOND_MS;
    recorder.request(
      notebook,
      start,
      [{ feature: "overview", model: "promo-lite", input: 3_000, output: 200 }],
      { event: { time: start, action: "notebook.opened" } },
    );
    for (let i = 1; i <= sourcesIn(notebook); i += 1) {
      const time = start + i * MINUTE_MS;
      const calls = [
        { feature: "ingestion", model: "promo-embed", input: 20_000, operation: "embed_content" },
        { feature: "source_guide", model: "promo-lite", input: 10_000, output: 500 },
      ];
      recorder.request(notebook, time, calls, {
        event: { time, action: "source.added" },
        service: WORKER,
      });
    }
    for (let i = 1; i <= reportsIn(notebook); i += 1) {
      const time = start + (30 + i) * MINUTE_MS;
      const calls = [{ feature: "report", model: "promo-answer", input: 15_000, output: 3_000 }];
      recorder.request(notebook, time, calls, {
        event: { time, action: "studio.finished", outcome: "completed" },
        service: WORKER,
      });
    }
  }
}

/** The cases that must not distort the result. */
function recordSpecialCases(recorder) {
  const cancelled = [{ feature: "chat", model: "promo-answer", input: 5_000 }];
  [1, 1, 1, 2, 2].forEach((notebook, index) => {
    recorder.request(notebook, PERIOD_START + (index + 1) * DAY_MS + 20 * HOUR_MS, cancelled);
  });
  const deletedAt = PERIOD_START + 2 * DAY_MS + 12 * HOUR_MS;
  recorder.request(41, deletedAt, [], {
    event: { time: deletedAt, action: "notebook.deleted", account: 20 },
  });
  recordAttempt(recorder, 1, "answered", PERIOD_START - SECOND_MS, PERIOD_START + 5 * SECOND_MS);
  recordAttempt(recorder, 3, "answered", PERIOD_END);
  for (let day = 1; day <= 4; day += 1) {
    recorder.documentCall(PERIOD_START + day * DAY_MS + 9 * HOUR_MS);
  }
  recorder.documentCall(PERIOD_START - SECOND_MS);
}

function record() {
  const recorder = new Recorder();
  recordChat(recorder);
  recordOtherActivity(recorder);
  recordSpecialCases(recorder);
  return recorder;
}

const isInWeek = (time) => time >= PERIOD_START && time < PERIOD_END;
const series = (labels, count) => ({
  metric: { labels },
  points: [{ value: { doubleValue: count } }],
});

/** The two metrics that the completeness check compares with the records. */
function countMetrics({ entries, traces }) {
  const spans = traces
    .flatMap((trace) => trace.spans)
    .filter(({ startTime }) => isInWeek(Date.parse(startTime)));
  const tokens = (kind) =>
    spans.reduce((sum, { labels }) => sum + Number(labels[`gen_ai.usage.${kind}_tokens`] || 0), 0);
  const turns = entries.filter(
    ({ timestamp, jsonPayload }) =>
      jsonPayload["everlast.action"] === "chat.turn" && isInWeek(Date.parse(timestamp)),
  );
  return {
    tokens: ["input", "output"].map((kind) =>
      series({ "everlast.token.kind": kind }, tokens(kind)),
    ),
    actions: [series({ "everlast.action": "chat.turn" }, turns.length)],
  };
}

/** Stands in for `fetch`. Every answer fits on one page. */
function standIn(recorder) {
  const { entries, traces, documentTraces } = recorder;
  const metrics = countMetrics(recorder);
  return async (address) => {
    const { hostname, searchParams } = new URL(address);
    if (hostname === "logging.googleapis.com") return Response.json({ entries });
    if (hostname === "cloudtrace.googleapis.com") {
      const isDocuments = searchParams.get("filter").includes("documentai");
      return Response.json({ traces: isDocuments ? documentTraces : traces });
    }
    if (hostname === "monitoring.googleapis.com") {
      const isTokens = searchParams.get("filter").includes("token.usage");
      return Response.json({ timeSeries: isTokens ? metrics.tokens : metrics.actions });
    }
    throw new Error("The synthetic week has no answer for this request.");
  };
}

const PRICE = {
  currency: "USD",
  source: "Made-up price of the synthetic promo week",
  validFrom: "2026-12-01",
};

export function promoWeek() {
  return {
    /** What `readDataset` needs. The fixed clock keeps the 30-day limit from blocking the synthetic report. */
    source: {
      projectId: "synthetic",
      token: "synthetic",
      period: PERIOD,
      now: new Date(PERIOD_END),
      fetch: standIn(record()),
      wait: async () => {},
    },
    currency: "USD",
    prices: [
      { model: "promo-answer", input: "1.00", cachedInput: "0.10", output: "4.00", ...PRICE },
      { model: "promo-lite", input: "0.20", cachedInput: "0.02", output: "1.00", ...PRICE },
      { model: "promo-embed", input: "0.10", ...PRICE },
      { service: "document-recognition", per1000Pages: "10.00", ...PRICE },
    ],
    bill: {
      hosting: { status: "available", amount: "21.00" },
      currency: "USD",
      otherServices: [],
    },
  };
}
