/** `infra:status` and `infra:logs` (D3, D4, NFR-OBS-02..04). No test uses a network. */
import assert from "node:assert/strict";
import { test } from "node:test";
import { stripVTControlCharacters } from "node:util";
import { buildFilter, formatEntry, maskEntry, readEntries } from "../infra-logs.mjs";
import { collectStatus } from "../infra-status.mjs";
import { createRequest, parseInfraArgs, UsageError } from "../infra/gcp.mjs";
import { createMetrics } from "../infra/metrics.mjs";
import { bytes, cloudRunServices, cloudSql, duration, errorRate } from "../infra/sections.mjs";

const NOW = new Date("2027-01-12T12:00:00Z");
const PROJECT = "example-project";
const API = "everlast-dev-api";

const series = (labels, value, { metric = {}, endTime = NOW.toISOString() } = {}) => ({
  resource: { labels },
  metric: { labels: metric },
  points: [{ interval: { endTime }, value: { doubleValue: value } }],
});

/** Answers by metric type, or by the last part of the address. */
function fakeRequest(answers) {
  return async (url, { query = {} } = {}) => {
    const type = /metric\.type="([^"]+)"/.exec(query.filter ?? "")?.[1];
    return type ? { timeSeries: answers[type] ?? [] } : (answers[url.split("/").at(-1)] ?? {});
  };
}

const contextFor = (request) => ({
  request,
  projectId: PROJECT,
  env: "dev",
  metrics: createMetrics(request, PROJECT, { minutes: 60, now: NOW }),
});

const plain = (rows) => rows.map((row) => row.map((cell) => cell.text ?? cell));

test("Cloud Run shows load and error rate, and only this environment", async () => {
  const name = { service_name: API };
  const request = fakeRequest({
    services: {
      services: [
        {
          name: `projects/p/locations/l/services/${API}`,
          terminalCondition: { state: "CONDITION_SUCCEEDED" },
          scaling: { maxInstanceCount: 10 },
          template: { scaling: { maxInstanceCount: 1 } },
        },
        { name: "projects/p/locations/l/services/everlast-prod-api" },
      ],
    },
    "run.googleapis.com/request_count": [
      series(name, 90, { metric: { response_code_class: "2xx" } }),
      series(name, 10, { metric: { response_code_class: "5xx" } }),
    ],
    "run.googleapis.com/request_latencies": [series(name, 1234)],
    "run.googleapis.com/container/instance_count": [series(name, 1)],
    "run.googleapis.com/container/cpu/utilizations": [series(name, 0.95)],
  });
  const { rows } = await cloudRunServices(contextFor(request));
  assert.deepEqual(plain(rows), [
    ["api", "READY", "1", "0–1", "100", "10.0%", "0", "1.2 s", "95%", "–"],
  ]);
  assert.equal(rows[0][5].level, "bad");
  assert.equal(rows[0][8].level, "bad");
});

test("a paused database is PAUSED, and an old value is not shown as the current one", async () => {
  const id = { database_id: `${PROJECT}:everlast-dev-pg` };
  const request = fakeRequest({
    instances: {
      items: [
        {
          name: "everlast-dev-pg",
          state: "RUNNABLE",
          settings: {
            activationPolicy: "NEVER",
            tier: "db-custom-1-3840",
            databaseFlags: [{ name: "max_connections", value: "100" }],
          },
        },
      ],
    },
    "cloudsql.googleapis.com/database/cpu/utilization": [
      series(id, 0.4, { endTime: "2027-01-12T11:20:00Z" }),
    ],
    "cloudsql.googleapis.com/database/postgresql/num_backends": [series(id, 75)],
  });
  const rows = plain((await cloudSql(contextFor(request))).rows);
  assert.deepEqual(rows[0], ["everlast-dev-pg", "PAUSED", "db-custom-1-3840", "CPU", "–", "40%"]);
  assert.deepEqual(rows[3].slice(3), ["Connections", "75/100", "75/100"]);
});

test("a failed section is UNAVAILABLE, never missing, and leaves the others intact", async () => {
  const results = await collectStatus({}, [
    ["Broken", async () => Promise.reject(new Error("HTTP 403 denied"))],
    ["Fine", async () => ({ title: "Fine", columns: ["Name"], rows: [["one"]] })],
  ]);
  assert.deepEqual(
    results.map(({ failed }) => failed),
    [true, false],
  );
  assert.match(results[0].text, /UNAVAILABLE: HTTP 403 denied/);
  assert.match(results[1].text, /one/);
});

test("a request error carries status and reason, but not the token", async () => {
  const answer = async () =>
    new Response(JSON.stringify({ error: { message: "API disabled" } }), { status: 403 });
  await assert.rejects(
    createRequest("PLANTED", answer)("https://run.googleapis.com/v2/x"),
    (error) => /HTTP 403 API disabled/.test(error.message) && !error.message.includes("PLANTED"),
  );
});

test("numbers are readable", () => {
  assert.equal(errorRate(0, 0), "–");
  assert.equal(errorRate(0, 5), "0.0%");
  assert.equal(errorRate(1, 100).level, "warn");
  assert.equal(duration(12.4), "12 ms");
  assert.equal(bytes(1_961_405_371), "2.0 GB");
  assert.equal(bytes(0), "0 B");
});

test("wrong arguments are refused", () => {
  const parse = (...argv) => parseInfraArgs(argv, { minutes: 5, maxMinutes: 60 });
  assert.equal(parse().minutes, 5);
  for (const argv of [["--minutes", "0"], ["--minutes", "61"], ["--minutes", "x"], ["--nope"]]) {
    assert.throws(() => parse(...argv), UsageError);
  }
});

const filterFor = (filters, severity) => buildFilter({ filters, env: "dev", since: NOW, severity });

test("log filters select the services", () => {
  const all = filterFor([]);
  assert.match(all, /^timestamp>="2027-01-12T12:00:00\.000Z" AND /);
  for (const part of ["-api", "-worker", "-web", "-render", "cloudsql_database", "cloud_tasks"]) {
    assert.ok(all.includes(part), part);
  }
  const sql = filterFor(["sql"], "ERROR");
  assert.ok(!sql.includes("cloud_run"));
  assert.ok(sql.endsWith("severity>=ERROR"));
  assert.ok(filterFor(["ai"]).includes("[ADK]"));
  assert.ok(filterFor(["ai"]).includes('NOT logName:"cloudaudit.googleapis.com"'));
  assert.throws(() => filterFor(["toString"]), UsageError);
  assert.throws(() => filterFor([], "LOUD"), UsageError);
});

test("the newest entries are read over several pages and shown oldest first", async () => {
  const pages = [
    { entries: [{ id: 5 }, { id: 4 }], nextPageToken: "next" },
    { entries: [{ id: 3 }, { id: 2 }] },
  ];
  const read = (limit) => {
    const queue = [...pages];
    return readEntries(async () => queue.shift(), { projectId: PROJECT, filter: "", limit });
  };
  assert.deepEqual(await read(3), { entries: [{ id: 3 }, { id: 4 }, { id: 5 }], more: true });
  assert.equal((await read(4)).more, false);
});

const entry = (fields) => ({
  timestamp: "2027-01-12T12:00:00.123456Z",
  resource: { labels: { service_name: API } },
  ...fields,
});
const line = (fields) => stripVTControlCharacters(formatEntry(maskEntry(entry(fields))));

test("a request line hides the query and the access keys in a path", () => {
  const text = (requestUrl) =>
    line({ httpRequest: { requestMethod: "GET", status: 200, latency: "0.0125s", requestUrl } });
  assert.match(text("https://x.test/login?code=PLANTED"), /api\s+GET 200 13 ms \/login$/);
  assert.match(text("https://x.test/media/PLANTED"), /\/media\/\[masked\]$/);
  assert.match(text("https://x.test/invite/PLANTED"), /\/invite\/\[masked\]$/);
  assert.match(text("https://x.test/%c0"), /\/%c0$/);
  assert.match(text("https://x.test/_next/static/media/a.woff2"), /\/static\/media\/a\.woff2$/);
});

test("no view shows a credential from any field (NFR-SEC-01, FR-GA-01)", () => {
  const planted = entry({
    httpRequest: {
      requestUrl: "https://x.test/auth/callback?code=PLANTED",
      referer: "https://x.test/invite/PLANTED",
    },
    jsonPayload: {
      message: "failed with Bearer PLANTED at https://x.test/media/PLANTED?x=1",
      password: "PLANTED",
      note: "kept",
    },
  });
  const json = JSON.stringify(maskEntry(planted));
  assert.ok(!json.includes("PLANTED"), json);
  assert.ok(json.includes("kept"));
  const { httpRequest: _request, ...payloadOnly } = planted;
  assert.ok(!formatEntry(maskEntry(payloadOnly)).includes("PLANTED"));
});

test("a log line cannot control the terminal", () => {
  const text = formatEntry(entry({ textPayload: "\u001B[32mINFO\u001B[39m a\r\nb\u0007" }));
  assert.ok(text.endsWith("INFO a b"));
});

test("an audit entry shows the action, not the configuration or the account", () => {
  const text = line({
    protoPayload: {
      methodName: "UpdateService",
      status: { message: "Ready" },
      authenticationInfo: { principalEmail: "PLANTED" },
      response: { spec: "PLANTED" },
    },
  });
  assert.match(text, /api\s+audit UpdateService Ready$/);
});

test("structured and task entries keep the facts and drop the stack", () => {
  const failure = line({
    severity: "WARNING",
    jsonPayload: { message: "Vertex AI failed", error_code: "429", stack: "at x" },
  });
  assert.match(failure, /^12:00:00\.123 WARNING\s+api\s+Vertex AI failed error_code=429$/);
  const task = line({
    resource: { labels: { queue_id: "everlast-dev-studio-queue" } },
    jsonPayload: {
      attemptResponseLog: { status: "OK", targetAddress: "POST https://x.test/internal/run?a=b" },
    },
  });
  assert.match(task, /studio-queue\s+task answered OK POST \/internal\/run$/);
});
