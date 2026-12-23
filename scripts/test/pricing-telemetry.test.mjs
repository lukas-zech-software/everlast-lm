import assert from "node:assert/strict";
import { test } from "node:test";
import { promoWeek } from "../../business-intelligence/pricing/promo-week.mjs";
import {
  IncompleteDataError,
  readDataset,
} from "../../business-intelligence/pricing/telemetry.mjs";
import {
  aiSpan,
  counter,
  documentSpan,
  googleApi,
  isDocumentQuery,
  NOW,
  PLANTED,
  serverSpan,
  trace,
  usageEntry,
  WEEK,
} from "./helpers/pricing.mjs";

const T = "2026-12-15T10:00:00Z";
const read = (api, extra = {}) =>
  readDataset({
    projectId: "everlast-test",
    token: "fake-test-token",
    period: WEEK,
    now: NOW,
    fetch: api.fetch,
    wait: async () => {},
    ...extra,
  });

test("FR-BI-02: events and AI calls keep the trace ID that joins them, and finished requests are known", async () => {
  const api = googleApi({
    entries: [usageEntry({ time: T, trace: "t1" })],
    traces: [
      trace(
        "t1",
        serverSpan({ start: T }),
        aiSpan({ start: T, input: 100, cached: 20, output: 5 }),
      ),
      trace("t2", aiSpan({ start: T, input: 7, output: 1 })),
    ],
  });
  const { events, aiCalls } = await read(api);
  assert.equal(events[0].trace, "t1");
  assert.deepEqual(
    aiCalls.map(({ trace: id, finished, input, cached, output }) => [
      id,
      finished,
      input,
      cached,
      output,
    ]),
    [
      ["t1", true, 100, 20, 5],
      ["t2", false, 7, 0, 1], // a missing cached value is 0
    ],
  );
});

test("FR-BI-02 / NFR-OBS-02: only generate_content and embed_content records are AI calls", async () => {
  const operations = [
    "generate_content",
    "embed_content",
    "count_tokens",
    "invoke_agent",
    "invoke_workflow",
  ];
  const api = googleApi({
    entries: [usageEntry({ time: T })],
    traces: [
      trace("t1", ...operations.map((operation) => aiSpan({ start: T, operation, input: 1 }))),
    ],
  });
  assert.equal((await read(api)).aiCalls.length, 2);
});

test("FR-BI-02: a failed call is counted without tokens", async () => {
  const api = googleApi({
    entries: [usageEntry({ time: T })],
    traces: [trace("t1", aiSpan({ start: T, error: "AbortError" }))],
  });
  const [call] = (await read(api)).aiCalls;
  assert.deepEqual([call.failed, call.input, call.cached, call.output], [true, 0, 0, 0]);
});

test("FR-BI-01: one extra hour is loaded on both sides, and the period excludes its end", async () => {
  const times = {
    "2026-12-13T23:59:59Z": false,
    "2026-12-14T00:00:00Z": true,
    "2026-12-20T23:59:59.999999999Z": true,
    "2026-12-21T00:00:00Z": false,
  };
  const api = googleApi({
    entries: Object.keys(times).map((time) => usageEntry({ time })),
    traces: [trace("t1", ...Object.keys(times).map((start) => aiSpan({ start, input: 1 })))],
  });
  const { events, aiCalls } = await read(api);
  assert.deepEqual(
    events.map((event) => event.inPeriod),
    Object.values(times),
  );
  assert.deepEqual(
    aiCalls.map((call) => call.inPeriod),
    Object.values(times),
  );

  const log = api.requests.find(({ url }) => url.hostname === "logging.googleapis.com");
  assert.match(log.body.filter, /timestamp>="2026-12-13T23:00:00.000Z"/);
  assert.match(log.body.filter, /timestamp<"2026-12-21T01:00:00.000Z"/);
  const traces = api.requests.filter(({ url }) => url.hostname === "cloudtrace.googleapis.com");
  assert.equal(traces.length, 2);
  for (const { url } of traces) {
    assert.equal(url.searchParams.get("startTime"), "2026-12-13T23:00:00.000Z");
    assert.equal(url.searchParams.get("endTime"), "2026-12-21T01:00:00.000Z");
  }
});

test("FR-BI-03: telemetry of any service other than everlast-dev-* is ignored", async () => {
  const services = ["everlast-dev-api", "everlast-prod-api", "everlast-development-api", undefined];
  const api = googleApi({
    entries: services.map((service) => {
      const entry = usageEntry({ time: T, service });
      if (!service) delete entry.resource.labels.service_name;
      return entry;
    }),
    traces: [
      trace(
        "t1",
        ...services.map((service) => {
          const call = aiSpan({ start: T, input: 1, service });
          if (!service) delete call.labels["faas.name"];
          return call;
        }),
      ),
      trace(
        "t2",
        serverSpan({ start: T, service: "everlast-prod-api" }),
        aiSpan({ start: T, input: 1 }),
      ),
    ],
    documents: [
      trace(
        "t3",
        documentSpan({ start: T }),
        documentSpan({ start: T, service: "everlast-prod-worker" }),
      ),
    ],
  });
  const { events, aiCalls, documentCalls } = await read(api);
  assert.equal(events.length, 1);
  assert.equal(aiCalls.length, 2);
  assert.equal(aiCalls[1].finished, false, "a request of another environment does not count");
  assert.equal(documentCalls.length, 1);
});

test("FR-BI-02: document recognition is read by its own query, also without any AI call", async () => {
  const api = googleApi({
    entries: [usageEntry({ time: T })],
    documents: [
      trace(
        "t9",
        documentSpan({ start: T }),
        documentSpan({ start: T, operation: "get" }),
        documentSpan({ start: "2026-12-13T23:59:59Z" }),
      ),
    ],
  });
  const { aiCalls, documentCalls } = await read(api);
  assert.equal(aiCalls.length, 0);
  assert.deepEqual(documentCalls, [{ start: Date.parse(T) }]);
  assert.ok(api.requests.some(({ url }) => isDocumentQuery(url)));
});

test("NFR-SEC-01: only the listed fields survive reading", async () => {
  const api = googleApi({
    entries: [usageEntry({ time: T })],
    traces: [trace("t1", serverSpan({ start: T }), aiSpan({ start: T, input: 1, output: 1 }))],
    documents: [trace("t2", documentSpan({ start: T }))],
  });
  const dataset = await read(api);
  assert.deepEqual(Object.keys(dataset.events[0]).sort(), [
    "account",
    "action",
    "inPeriod",
    "notebook",
    "outcome",
    "time",
    "trace",
  ]);
  assert.deepEqual(Object.keys(dataset.aiCalls[0]).sort(), [
    "cached",
    "failed",
    "feature",
    "finished",
    "inPeriod",
    "input",
    "model",
    "notebook",
    "output",
    "start",
    "trace",
  ]);
  const text = JSON.stringify(dataset);
  for (const planted of Object.values(PLANTED)) assert.ok(!text.includes(planted));
});

// Complete data (FR-007) ----------------------------------------------------------------------------------------

const incomplete = (message) => (error) => {
  assert.ok(error instanceof IncompleteDataError, error.stack);
  assert.match(error.message, message);
  for (const planted of Object.values(PLANTED)) assert.ok(!error.message.includes(planted));
  return true;
};
const isTraceRequest = (url) => url.hostname === "cloudtrace.googleapis.com";

test("FR-BI-01: every page of events, AI calls and document calls is read", async () => {
  const five = Array.from({ length: 5 }, (_, index) => index);
  const api = googleApi({
    pageSize: 2,
    entries: five.map(() => usageEntry({ time: T })),
    traces: five.map((index) => trace(`t${index}`, aiSpan({ start: T, input: 1 }))),
    documents: five.map((index) => trace(`d${index}`, documentSpan({ start: T }))),
  });
  const { events, aiCalls, documentCalls } = await read(api);
  assert.deepEqual([events.length, aiCalls.length, documentCalls.length], [5, 5, 5]);
});

test("FR-BI-01: the reader stays below 12 trace requests per minute", async () => {
  const waits = [];
  const api = googleApi({
    pageSize: 1,
    entries: [usageEntry({ time: T })],
    traces: [1, 2, 3].map((index) => trace(`t${index}`, aiSpan({ start: T, input: 1 }))),
  });
  await read(api, { wait: async (ms) => waits.push(ms) });
  const traceRequests = api.requests.filter(({ url }) => isTraceRequest(url)).length;
  assert.equal(traceRequests, 4);
  assert.equal(waits.length, traceRequests - 1);
  assert.ok(waits.every((ms) => ms >= 5_000));
});

for (const status of [429, 503]) {
  test(`FR-BI-01: after HTTP ${status}, the reader waits and asks again`, async () => {
    const waits = [];
    const api = googleApi({
      entries: [usageEntry({ time: T })],
      traces: [trace("t1", aiSpan({ start: T, input: 1 }))],
      fail: (url, attempt) =>
        isTraceRequest(url) && attempt <= 2 ? new Response(PLANTED.answer, { status }) : undefined,
    });
    const { aiCalls } = await read(api, { wait: async (ms) => waits.push(ms) });
    assert.equal(aiCalls.length, 1);
    assert.ok(waits.some((ms) => ms >= 15_000));
  });
}

test("FR-BI-01: a page that stays missing stops the report", async () => {
  const records = {
    pageSize: 1,
    entries: [usageEntry({ time: T })],
    traces: [1, 2].map((index) => trace(`t${index}`, aiSpan({ start: T, input: 1 }))),
  };
  const isSecondPage = (url) => isTraceRequest(url) && url.searchParams.has("pageToken");
  const refused = googleApi({
    ...records,
    fail: (url) => (isSecondPage(url) ? new Response(PLANTED.answer, { status: 429 }) : undefined),
  });
  await assert.rejects(read(refused), incomplete(/AI calls.*429/));
  const broken = googleApi({
    ...records,
    fail: (url) => {
      if (isSecondPage(url)) throw new TypeError(PLANTED.question);
    },
  });
  await assert.rejects(read(broken), incomplete(/AI calls/));
});

test("FR-BI-01: an error that waiting cannot solve is not repeated", async () => {
  const api = googleApi({ fail: () => new Response(PLANTED.answer, { status: 403 }) });
  await assert.rejects(read(api), incomplete(/usage events.*403/));
  assert.equal(api.requests.length, 1);
});

test("FR-BI-01: a period may start exactly 30 x 24 hours ago, but not a second earlier", async () => {
  const limit = Date.parse(WEEK.from) + 30 * 24 * 3_600_000;
  const records = { entries: [usageEntry({ time: T })] };
  await read(googleApi(records), { now: new Date(limit) });
  const late = googleApi(records);
  await assert.rejects(
    read(late, { now: new Date(limit + 1_000) }),
    incomplete(/2026-12-14.*30 days/),
  );
  assert.equal(late.requests.length, 0);
});

test("FR-BI-01: a period without any event on dev stops the report", async () => {
  const outside = [
    usageEntry({ time: T, service: "everlast-prod-api" }),
    usageEntry({ time: "2026-12-13T23:59:59Z" }),
  ];
  await assert.rejects(read(googleApi({ entries: outside })), incomplete(/no usage.*dev/i));
});

const withMetrics = ({ input = 990, tokens = [], turns = 1 }) =>
  googleApi({
    entries: [usageEntry({ time: T })],
    traces: [trace("t1", aiSpan({ start: T, input }))],
    tokens,
    turns: [counter({ "everlast.action": "chat.turn" }, turns)],
  });
const tokenCounter = (kind, count, key = "everlast.token.kind") => counter({ [key]: kind }, count);

test("FR-BI-01: exactly 1% fewer tokens than the metric are accepted, slightly more are not", async () => {
  await read(withMetrics({ tokens: [tokenCounter("input", 900), tokenCounter("output", 100)] }));
  await assert.rejects(
    read(withMetrics({ tokens: [tokenCounter("input", 900), tokenCounter("output", 100.2)] })),
    incomplete(/tokens/),
  );
});

test("FR-BI-01: cached and reasoning tokens are part of the others and are not added", async () => {
  const tokens = [
    tokenCounter("input", 900, "everlast_token_kind"),
    tokenCounter("output", 90, "everlast_token_kind"),
    tokenCounter("cache_read_input", 500, "everlast_token_kind"),
    tokenCounter("reasoning_output", 50, "everlast_token_kind"),
  ];
  await read(withMetrics({ tokens }));
});

test("FR-BI-01: one attempt fewer than the action metric stops the report", async () => {
  const tokens = [tokenCounter("input", 990)];
  await read(withMetrics({ tokens, turns: 1.4 })); // Google estimates values between two points
  await assert.rejects(
    read(withMetrics({ tokens, turns: 2 })),
    incomplete(/chat attempts.*1 of 2/),
  );
});

test("FR-BI-01: without the independent counts, completeness is unknown and the report stops", async () => {
  await assert.rejects(read(withMetrics({ tokens: [] })), incomplete(/token metric/));
  const tokens = [tokenCounter("input", 990)];
  await assert.rejects(read(withMetrics({ tokens, turns: 0 })), incomplete(/action metric/));
});

test("FR-BI-01: the metrics are read for exactly the period", async () => {
  const api = withMetrics({ tokens: [tokenCounter("input", 990)] });
  await read(api);
  const requests = api.requests.filter(({ url }) => url.hostname === "monitoring.googleapis.com");
  assert.equal(requests.length, 2);
  for (const { url } of requests) {
    assert.equal(url.searchParams.get("interval.startTime"), "2026-12-14T00:00:00.000Z");
    assert.equal(url.searchParams.get("interval.endTime"), "2026-12-21T00:00:00.000Z");
    assert.equal(url.searchParams.get("aggregation.perSeriesAligner"), "ALIGN_DELTA");
    assert.equal(url.searchParams.get("aggregation.alignmentPeriod"), "604800s");
  }
});

// Gate v4.6 #1 -------------------------------------------------------------------------------------------------

const countBy = (items, key) => {
  const counts = {};
  for (const item of items) counts[key(item)] = (counts[key(item)] ?? 0) + 1;
  return counts;
};
const readPromoWeek = async () => {
  const week = promoWeek();
  return { week, dataset: await readDataset(week.source) };
};

test("Gate v4.6 #1: the promo week has the listed accounts, notebooks and attempts", async () => {
  const { dataset } = await readPromoWeek();
  const active = dataset.events.filter((e) => e.inPeriod && e.action !== "notebook.deleted");
  assert.equal(new Set(active.map((e) => e.account)).size, 20);
  assert.equal(new Set(active.map((e) => e.notebook)).size, 40);
  const turns = active.filter((e) => e.action === "chat.turn");
  assert.deepEqual(
    countBy(turns, (e) => e.outcome),
    { answered: 348, refused: 40, failed: 12 },
  );
  assert.deepEqual(
    countBy(active, (e) => e.action),
    { "chat.turn": 400, "source.added": 120, "studio.finished": 60, "notebook.opened": 40 },
  );
  assert.equal(dataset.documentCalls.length, 4);
});

test("Gate v4.6 #1: attempts are spread over exactly the listed days", async () => {
  const { dataset } = await readPromoWeek();
  const days = new Map();
  for (const e of dataset.events.filter((x) => x.inPeriod && x.action === "chat.turn")) {
    const seen = days.get(e.notebook) ?? new Set();
    days.set(e.notebook, seen.add(new Date(e.time).toISOString().slice(0, 10)));
  }
  assert.deepEqual(
    [...days.values()].map((seen) => seen.size).sort((a, b) => b - a),
    [7, 6, 5, 4, 3, 3, 3, ...Array(8).fill(2), ...Array(13).fill(1)],
  );
});

test("Gate v4.6 #1: every special case of the dataset is present", async () => {
  const { dataset } = await readPromoWeek();
  const { events, aiCalls } = dataset;
  const turnTraces = new Set(events.filter((e) => e.action === "chat.turn").map((e) => e.trace));
  const cancelled = aiCalls.filter((c) => c.feature === "chat" && !turnTraces.has(c.trace));
  assert.deepEqual(Object.values(countBy(cancelled, (c) => c.notebook)).sort(), [2, 3]);
  assert.ok(cancelled.every((c) => c.finished && c.input === 5_000 && c.output === 0));

  assert.equal(events.filter((e) => e.action === "notebook.deleted").length, 1);
  const outside = events.filter((e) => !e.inPeriod && e.action === "chat.turn");
  assert.deepEqual(
    outside.map((e) => [new Date(e.time).toISOString(), e.outcome]),
    [
      ["2026-12-13T23:59:59.000Z", "answered"],
      ["2026-12-21T00:00:00.000Z", "answered"],
    ],
  );
  const firstSecond = Date.parse("2026-12-14T00:00:05Z");
  assert.ok(aiCalls.some((c) => c.feature === "follow_ups" && c.start === firstSecond));
});
