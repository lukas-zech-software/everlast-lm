import assert from "node:assert/strict";
import { test } from "node:test";
import {
  COLLECTOR_IMAGE,
  evaluateLiveCheckReport,
  evaluateRegistryDiff,
  LIVE_CHECK_TESTS,
  runProcess,
  runTelemetryCli,
  WEAVER_IMAGE,
} from "../telemetry.mjs";

/**
 * [021-observability-telemetry] T005 — governance tooling (NFR-OBS-05, FR-028, FR-029, edge case "Governance tool
 * missing"). A stubbed process runner records every command; nothing starts Docker, Weaver or the collector.
 */

const ROOT = "/repo";

function harness(responder = () => ({ status: 0, stdout: "", stderr: "" }), files = {}) {
  const calls = [];
  const out = [];
  const err = [];
  const deps = {
    root: ROOT,
    run: async (cmd, args, options = {}) => {
      calls.push({ cmd, args, options });
      return responder(cmd, args, options);
    },
    readFile: async (path) => {
      const key = Object.keys(files).find((suffix) => path.endsWith(suffix));
      if (key === undefined) throw new Error(`ENOENT ${path}`);
      return files[key];
    },
    makeTempDir: async () => "/tmp/telemetry-test",
    http: async (method, url) => {
      calls.push({ cmd: "http", args: [method, url] });
      return responder("http", [method, url]);
    },
    sleep: async () => undefined,
    env: { PATH: "/usr/bin" },
    log: (line) => out.push(line),
    error: (line) => err.push(line),
  };
  return { deps, calls, out, err };
}

const dockerRuns = (calls) => calls.filter((c) => c.cmd === "docker" && c.args[0] === "run");
const weaverRun = (calls, ...words) =>
  dockerRuns(calls).find((c) => {
    const at = c.args.indexOf(WEAVER_IMAGE);
    return at !== -1 && words.every((word, i) => c.args[at + 1 + i] === word);
  });

test("images are pinned by digest: Weaver v0.29.0 and otelcol-google 0.166.0 (R1, R13)", () => {
  assert.match(WEAVER_IMAGE, /^otel\/weaver:v0\.29\.0@sha256:[0-9a-f]{64}$/);
  assert.equal(
    COLLECTOR_IMAGE,
    "us-docker.pkg.dev/cloud-ops-agents-artifacts/google-cloud-opentelemetry-collector/otelcol-google:0.166.0@sha256:0636f9e9b777de1ac52107ee3d527ba01ac58667b609638cccaa80d7e9c916f8",
  );
});

test("check runs `weaver registry check` on telemetry/registry, read-only (FR-028)", async () => {
  const { deps, calls } = harness();
  assert.equal(await runTelemetryCli(["check"], deps), 0);
  const call = weaverRun(calls, "registry", "check");
  assert.ok(call, "weaver registry check was not run");
  assert.ok(call.args.includes(`${ROOT}:/work:ro`), "the repository must be mounted read-only");
  assert.deepEqual(call.args.slice(call.args.indexOf("-r"), call.args.indexOf("-r") + 2), [
    "-r",
    "/work/telemetry/registry",
  ]);
});

test("generate renders the TypeScript names and the catalog from the registry (FR-027)", async () => {
  const { deps, calls } = harness();
  assert.equal(await runTelemetryCli(["generate"], deps), 0);
  const ts = weaverRun(calls, "registry", "generate");
  assert.ok(ts, "weaver registry generate was not run");
  const targets = dockerRuns(calls)
    .filter((c) => c.args.includes("generate"))
    .map((c) => c.args.slice(-2));
  assert.deepEqual(
    targets.filter(([target]) => target === "typescript" || target === "markdown"),
    [
      ["typescript", "/work/packages/telemetry/src/generated"],
      ["markdown", "/work/docs"],
    ],
  );
  assert.ok(
    calls.some((c) => c.args.includes("--write") && c.args.join(" ").includes("generated")),
    "generated TypeScript is formatted with Prettier so the drift check is stable",
  );
});

test("generate renders one dashboard per metrics backend into the observability module (T074, R2)", async () => {
  const { deps, calls } = harness();
  assert.equal(await runTelemetryCli(["generate"], deps), 0);
  const dashboards = dockerRuns(calls)
    .filter((c) => c.args.includes("generate") && c.args.at(-2) === "dashboard")
    .map((c) => [c.args[c.args.indexOf("-D") + 1], c.args.at(-1)]);
  assert.deepEqual(dashboards, [
    ["backend=telemetry_api", "/work/infra/modules/observability/dashboards"],
    ["backend=managed_prometheus", "/work/infra/modules/observability/dashboards"],
  ]);
});

test("generate renders Business Intelligence contracts and SQL views from the registry", async () => {
  const { deps, calls } = harness();
  assert.equal(await runTelemetryCli(["generate"], deps), 0);
  const biTargets = dockerRuns(calls)
    .filter((c) => c.args.includes("generate") && c.args.at(-2) === "bi")
    .map((c) => c.args.at(-1));
  assert.deepEqual(biTargets, ["/work/business-intelligence"]);
});

test("diff compares the registry with the base ref (FR-029)", async () => {
  const report = JSON.stringify({ changes: { metrics: [] } });
  const { deps, calls } = harness(
    (cmd, args) =>
      cmd === "docker" && args.includes("diff")
        ? { status: 0, stdout: report, stderr: "" }
        : { status: 0, stdout: "", stderr: "" },
    { "head/signals.json": '{"metrics":[]}', "base/signals.json": '{"metrics":[]}' },
  );
  assert.equal(await runTelemetryCli(["diff", "origin/release/v4.5"], deps), 0);
  assert.ok(
    calls.some(
      (c) =>
        c.cmd === "git" &&
        c.args.join(" ") === "cat-file -e origin/release/v4.5:telemetry/registry/manifest.yaml",
    ),
  );
  assert.ok(calls.some((c) => c.cmd === "git" && c.args[0] === "archive"));
  const diff = weaverRun(calls, "registry", "diff");
  assert.ok(diff, "weaver registry diff was not run");
  // The host creates the temporary baseline with mode 0700, even when mounted read-only.
  assert.ok(diff.args.includes(`${ROOT}:/work:ro`));
  assert.ok(diff.args.includes("/tmp/telemetry-test:/baseline:ro"));
  if (typeof process.getuid === "function") {
    const user = diff.args.indexOf("-u");
    assert.ok(user >= 0, "the Weaver diff must run as the owner of the private baseline");
    assert.equal(diff.args[user + 1], `${process.getuid()}:${process.getgid()}`);
  }
  assert.ok(diff.args.includes("--baseline-registry"));
  assert.deepEqual(
    diff.args.slice(diff.args.indexOf("--format"), diff.args.indexOf("--format") + 2),
    ["--format", "json"],
  );
});

test("collector-validate renders both batching variants and validates them in the pinned image (FR-033)", async () => {
  const { deps, calls } = harness((cmd) =>
    cmd === "tofu"
      ? { status: 0, stdout: "<<EOT\nreceivers: {}\nEOT\n", stderr: "" }
      : { status: 0, stdout: "", stderr: "" },
  );
  assert.equal(await runTelemetryCli(["collector-validate"], deps), 0);
  const validations = dockerRuns(calls).filter((c) => c.args.includes(COLLECTOR_IMAGE));
  assert.ok(validations.length >= 2, "both rendered variants are validated");
  for (const call of validations) {
    assert.ok(call.args.includes("validate"));
    assert.ok(call.args.includes("--config=env:OTELCOL_CONFIG"));
  }
  const rendered = calls.filter((c) => c.cmd === "tofu").map((c) => c.options.input ?? "");
  assert.ok(rendered.some((input) => input.includes("batching = true")));
  assert.ok(rendered.some((input) => input.includes("batching = false")));
});

test("missing Docker prints UNAVAILABLE and exits non-zero, never as passing (edge case)", async () => {
  for (const command of ["check", "generate", "collector-validate"]) {
    const { deps, err } = harness((cmd, args) =>
      cmd === "docker" && args[0] === "version"
        ? {
            status: 127,
            stdout: "",
            stderr: "",
            error: Object.assign(new Error("spawn docker ENOENT"), { code: "ENOENT" }),
          }
        : { status: 0, stdout: "", stderr: "" },
    );
    const code = await runTelemetryCli([command], deps);
    assert.notEqual(code, 0, `${command} must not pass without Docker`);
    assert.ok(
      err.some((line) => line.includes("UNAVAILABLE: docker not found")),
      command,
    );
  }
});

const signals = (metrics) => ({ metrics });
const metric = (name, unit, instrument, deprecated = false) => ({
  name,
  unit,
  instrument,
  deprecated,
});

test("a removed signal without deprecation fails and names it (FR-029)", () => {
  const problems = evaluateRegistryDiff(
    { changes: { metrics: [{ type: "removed", name: "everlast.notebook.actions" }] } },
    signals([]),
    signals([metric("everlast.notebook.actions", "{action}", "counter")]),
  );
  // Weaver's removal and the independent head/base comparison both name it.
  assert.equal(problems.length, 2);
  assert.match(problems[0], /removed.*everlast\.notebook\.actions/);
  assert.ok(problems.every((p) => p.includes("everlast.notebook.actions")));
});

test("the Weaver v0.29.0 report of a rename without deprecation fails (T065 case 3, FR-029)", () => {
  // Verbatim shape of `weaver registry diff --diff-format json` for the T065 rename.
  const report = {
    head: { semconv_version: "0.1.0" },
    baseline: { semconv_version: "0.1.0" },
    changes: {
      events: [],
      registry_attributes: [],
      spans: [],
      entities: [],
      metrics: [
        { type: "added", name: "everlast.notebook.action_count" },
        { type: "removed", name: "everlast.notebook.actions" },
      ],
    },
  };
  const problems = evaluateRegistryDiff(
    report,
    signals([metric("everlast.notebook.action_count", "{action}", "counter")]),
    signals([metric("everlast.notebook.actions", "{action}", "counter")]),
  );
  assert.ok(
    problems.some((p) => /metrics: removed everlast\.notebook\.actions/.test(p)),
    problems.join("\n"),
  );
});

test("a metric missing from head fails even when the Weaver report lists no change (FR-029)", () => {
  const problems = evaluateRegistryDiff(
    { changes: {} },
    signals([]),
    signals([metric("everlast.notebook.actions", "{action}", "counter")]),
  );
  assert.equal(problems.length, 1);
  assert.match(problems[0], /metric everlast\.notebook\.actions: missing from head/);
});

test("a rename without deprecation (removed + added) fails (FR-029)", () => {
  const problems = evaluateRegistryDiff(
    {
      changes: {
        metrics: [
          { type: "removed", name: "everlast.notebook.actions" },
          { type: "added", name: "everlast.notebook.events" },
        ],
      },
    },
    signals([metric("everlast.notebook.events", "{action}", "counter")]),
    signals([metric("everlast.notebook.actions", "{action}", "counter")]),
  );
  assert.ok(problems.some((p) => p.includes("everlast.notebook.actions")));
});

test("a changed unit or instrument fails even though Weaver reports no change (FR-029)", () => {
  const unit = evaluateRegistryDiff(
    { changes: { metrics: [] } },
    signals([metric("everlast.genai.token.usage", "1", "counter")]),
    signals([metric("everlast.genai.token.usage", "{token}", "counter")]),
  );
  assert.equal(unit.length, 1);
  assert.match(unit[0], /unit.*\{token\}.*1/);
  const instrument = evaluateRegistryDiff(
    { changes: {} },
    signals([metric("everlast.genai.token.usage", "{token}", "histogram")]),
    signals([metric("everlast.genai.token.usage", "{token}", "counter")]),
  );
  assert.equal(instrument.length, 1);
  assert.match(instrument[0], /instrument.*counter.*histogram/);
});

test("a deprecated rename and pure additions pass (FR-029)", () => {
  const problems = evaluateRegistryDiff(
    {
      changes: {
        metrics: [
          {
            type: "renamed",
            old_name: "everlast.notebook.actions",
            new_name: "everlast.notebook.events",
          },
          { type: "added", name: "everlast.notebook.events" },
        ],
        registry_attributes: [{ type: "added", name: "everlast.new" }],
      },
    },
    signals([
      metric("everlast.notebook.actions", "{action}", "counter", true),
      metric("everlast.notebook.events", "{action}", "counter"),
    ]),
    signals([metric("everlast.notebook.actions", "{action}", "counter")]),
  );
  assert.deepEqual(problems, []);
});

test("diff fails, printing the report, when a signal was removed (FR-029)", async () => {
  const report = JSON.stringify({
    changes: { metrics: [{ type: "removed", name: "everlast.notebook.actions" }] },
  });
  const { deps, out, err } = harness(
    (cmd, args) =>
      cmd === "docker" && args.includes("diff")
        ? { status: 0, stdout: report, stderr: "" }
        : { status: 0, stdout: "", stderr: "" },
    {
      "head/signals.json": '{"metrics":[]}',
      "base/signals.json": JSON.stringify(
        signals([metric("everlast.notebook.actions", "{action}", "counter")]),
      ),
    },
  );
  assert.equal(await runTelemetryCli(["diff", "origin/release/v4.5"], deps), 1);
  assert.ok(
    [...out, ...err].some((line) => line.includes('"removed"')),
    "the diff report is printed",
  );
  assert.ok(err.some((line) => line.includes("everlast.notebook.actions")));
});

test("diff without a baseline registry reports N/A with the reason (first introduction)", async () => {
  const { deps, out } = harness((cmd, args) =>
    cmd === "git" && args[0] === "cat-file"
      ? { status: 128, stdout: "", stderr: "fatal: path does not exist" }
      : { status: 0, stdout: "", stderr: "" },
  );
  assert.equal(await runTelemetryCli(["diff", "origin/release/v4.5"], deps), 0);
  assert.ok(
    out.some((line) => /^N\/A: no telemetry registry at origin\/release\/v4\.5/.test(line)),
  );
});

test("diff fails when the base ref is missing, never reporting N/A (shallow CI checkout)", async () => {
  const { deps, out, err } = harness((cmd, args) =>
    cmd === "git" && (args[0] === "rev-parse" || args[0] === "cat-file")
      ? { status: 128, stdout: "", stderr: "fatal: Needed a single revision" }
      : { status: 0, stdout: "", stderr: "" },
  );
  assert.equal(await runTelemetryCli(["diff", "origin/release/v4.5"], deps), 1);
  assert.ok(err.some((line) => /base ref origin\/release\/v4\.5 not found/.test(line)));
  assert.ok(!out.some((line) => line.startsWith("N/A")));
});

test("an unknown subcommand prints usage and exits 2", async () => {
  const { deps, err } = harness();
  assert.equal(await runTelemetryCli(["nope"], deps), 2);
  assert.ok(err.some((line) => line.includes("usage")));
});

// ---------------------------------------------------------------------------------------------------------------
// [021-observability-telemetry] T062 — live-check (FR-028, Gate v4.5 #5a). A canned Weaver report stands in for the
// `GET /report` body; nothing starts Docker or Weaver.

const advice = (level, id, message, extra = {}) => ({
  level,
  id,
  message,
  signal_type: "span",
  signal_name: "GET /api/notebooks/:notebookId",
  context: {},
  ...extra,
});

function weaverReport({ samples = [], violations = 0, nonRegistry = {} } = {}) {
  return {
    samples,
    statistics: {
      total_advisories: violations,
      advice_level_counts: violations
        ? { violation: violations, improvement: 4 }
        : { improvement: 4 },
      seen_non_registry_attributes: nonRegistry.attributes ?? {},
      seen_non_registry_metrics: nonRegistry.metrics ?? {},
      seen_non_registry_events: nonRegistry.events ?? {},
    },
  };
}

const CLEAN = weaverReport({
  samples: [
    {
      span: {
        name: "chat",
        live_check_result: {
          all_advice: [advice("improvement", "not_stable", "Attribute is not stable")],
          highest_advice_level: "improvement",
        },
      },
    },
  ],
});

const DIRTY = weaverReport({
  violations: 3,
  nonRegistry: {
    attributes: { "everlast.secret.prompt": 2 },
    metrics: { "everlast.unknown.total": 1 },
  },
  samples: [
    {
      span: {
        name: "chat",
        attributes: [
          {
            name: "everlast.secret.prompt",
            live_check_result: {
              all_advice: [
                advice(
                  "violation",
                  "missing_attribute",
                  "Attribute `everlast.secret.prompt` does not exist in the registry.",
                  {
                    context: { attribute_key: "everlast.secret.prompt" },
                  },
                ),
              ],
              highest_advice_level: "violation",
            },
          },
        ],
        live_check_result: {
          all_advice: [
            advice(
              "violation",
              "required_attribute_not_present",
              "Required attribute 'everlast.feature' is not present.",
              {
                context: { attribute_key: "everlast.feature" },
              },
            ),
          ],
          highest_advice_level: "violation",
        },
      },
    },
    {
      metric: {
        name: "everlast.unknown.total",
        live_check_result: {
          all_advice: [
            advice(
              "violation",
              "missing_metric",
              "Metric `everlast.unknown.total` does not exist in the registry.",
              {
                signal_type: "metric",
                signal_name: "everlast.unknown.total",
              },
            ),
          ],
          highest_advice_level: "violation",
        },
      },
    },
  ],
});

function liveResponder(body, { testsStatus = 0, health = 200 } = {}) {
  return (cmd, args) => {
    if (cmd === "http") {
      const [method, url] = args;
      if (url.endsWith("/health")) return { status: health, body: "{}" };
      if (method === "POST" && url.endsWith("/stop")) {
        return { status: 200, body: '{"state":"stopped","report":true}' };
      }
      if (method === "GET" && url.endsWith("/report"))
        return { status: 200, body: JSON.stringify(body) };
      return { status: 200, body: "" };
    }
    if (cmd === "pnpm") return { status: testsStatus, stdout: "tests ran", stderr: "" };
    return { status: 0, stdout: "", stderr: "" };
  };
}

test("live-check starts Weaver with the OTLP gRPC and HTTP admin listeners (FR-028)", async () => {
  const { deps, calls } = harness(liveResponder(CLEAN));
  assert.equal(await runTelemetryCli(["live-check"], deps), 0);
  const call = weaverRun(calls, "registry", "live-check");
  assert.ok(call, "weaver registry live-check was not started");
  const args = call.args.slice(call.args.indexOf(WEAVER_IMAGE) + 1).join(" ");
  for (const flag of [
    "-r /work/telemetry/registry",
    "--input-source otlp",
    "--otlp-grpc-port 4317",
    "--admin-port 4320",
    "--output http",
    "--format json",
  ]) {
    assert.ok(args.includes(flag), `missing ${flag} in: ${args}`);
  }
  assert.ok(call.args.includes(`${ROOT}:/work:ro`), "the registry is mounted read-only");
  assert.ok(call.args.includes("127.0.0.1:4317:4317") && call.args.includes("127.0.0.1:4320:4320"));
});

test("live-check runs the telemetry tests against Weaver, then stops it and reads the report (FR-028)", async () => {
  const { deps, calls, out } = harness(liveResponder(CLEAN));
  assert.equal(await runTelemetryCli(["live-check"], deps), 0);
  const order = calls.map((c) =>
    c.cmd === "http" ? `${c.args[0]} ${new URL(c.args[1]).pathname}` : c.cmd,
  );
  const tests = calls.find((c) => c.cmd === "pnpm");
  assert.ok(tests, "the telemetry tests were not run");
  for (const file of LIVE_CHECK_TESTS) assert.ok(tests.args.includes(file), `missing ${file}`);
  assert.deepEqual(
    [
      "apps/api/test/telemetry/chat-trace.integration.test.ts",
      "apps/worker/test/telemetry-propagation.integration.test.ts",
      "apps/api/test/telemetry/gcp-client-spans.integration.test.ts",
      "apps/api/test/telemetry/http-route.integration.test.ts",
      "apps/api/test/telemetry/usage.integration.test.ts",
    ].filter((f) => !LIVE_CHECK_TESTS.includes(f)),
    [],
    "T025, T026, T043, T049 and T056 run under live-check",
  );
  assert.equal(tests.options.env.TELEMETRY_LIVE_CHECK, "1");
  assert.equal(tests.options.env.OTEL_EXPORTER_OTLP_PROTOCOL, "grpc");
  assert.equal(tests.options.env.TELEMETRY_ATTRIBUTE_FILTER, "off");
  assert.equal(tests.options.env.PATH, "/usr/bin", "the caller's environment is kept");
  const at = (step) => order.indexOf(step);
  assert.ok(at("GET /health") < at("pnpm"), "waits for Weaver before the tests");
  assert.ok(at("pnpm") < at("POST /stop") && at("POST /stop") < at("GET /report"));
  assert.ok(order.includes("POST /shutdown"), "Weaver is shut down");
  assert.ok(out.some((line) => /live-check: PASS/.test(line)));
});

test("live-check fails on violations and names each undeclared attribute, signal and missing required attribute", async () => {
  const { deps, err } = harness(liveResponder(DIRTY));
  assert.equal(await runTelemetryCli(["live-check"], deps), 1);
  const text = err.join("\n");
  assert.match(text, /undeclared attribute: everlast\.secret\.prompt/);
  assert.match(text, /undeclared metric: everlast\.unknown\.total/);
  assert.match(text, /required_attribute_not_present.*everlast\.feature/);
  assert.match(text, /3 violation/);
});

test("evaluateLiveCheckReport passes a clean report and lists findings once each", () => {
  assert.deepEqual(evaluateLiveCheckReport(CLEAN), []);
  const findings = evaluateLiveCheckReport(DIRTY);
  assert.equal(findings.filter((f) => f.includes("everlast.secret.prompt")).length, 2);
  assert.ok(findings.some((f) => f.startsWith("violation missing_metric")));
});

test("live-check fails when the tests fail, still stopping Weaver", async () => {
  const { deps, calls, err } = harness(liveResponder(CLEAN, { testsStatus: 1 }));
  assert.equal(await runTelemetryCli(["live-check"], deps), 1);
  assert.ok(err.some((line) => /live-check tests failed/.test(line)));
  assert.ok(calls.some((c) => c.cmd === "http" && c.args[1].endsWith("/shutdown")));
  assert.ok(calls.some((c) => c.cmd === "docker" && c.args[0] === "rm"));
});

test("live-check fails when Weaver never becomes ready", async () => {
  const { deps, err } = harness(liveResponder(CLEAN, { health: 503 }));
  assert.equal(await runTelemetryCli(["live-check"], deps), 1);
  assert.ok(err.some((line) => /did not become ready/.test(line)));
});

// [021-observability-telemetry] T112 — child process behavior (NFR-OBS-05, FR-029).
test("commands without input can exit immediately and retain their exit status", async () => {
  const result = await runProcess(process.execPath, ["-e", "process.exit(7)"]);
  assert.equal(result.status, 7);
});

test("explicit input is delivered to the child and ends at EOF", async () => {
  const input = "templatefile(...)\n";
  const result = await runProcess(process.execPath, ["-e", "process.stdin.pipe(process.stdout)"], {
    input,
  });
  assert.equal(result.status, 0);
  assert.equal(result.stdout, input);
});

test("a child that exits without consuming required input fails the check", async () => {
  // Exceed the pipe buffer so a write remains outstanding when the child exits.
  const result = await runProcess(process.execPath, ["-e", "process.exit(0)"], {
    input: "x".repeat(4 * 1024 * 1024),
  });
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /stdin/);
});
