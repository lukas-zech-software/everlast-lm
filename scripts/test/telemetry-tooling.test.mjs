import assert from "node:assert/strict";
import { test } from "node:test";
import {
  COLLECTOR_IMAGE,
  evaluateRegistryDiff,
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

test("diff compares the registry with the base ref (FR-029)", async () => {
  const report = JSON.stringify({ registry: { metric_changes: [] } });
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
    { registry: { metric_changes: [{ type: "removed", name: "everlast.notebook.actions" }] } },
    signals([]),
    signals([metric("everlast.notebook.actions", "{action}", "counter")]),
  );
  assert.equal(problems.length, 1);
  assert.match(problems[0], /removed.*everlast\.notebook\.actions/);
});

test("a rename without deprecation (removed + added) fails (FR-029)", () => {
  const problems = evaluateRegistryDiff(
    {
      registry: {
        metric_changes: [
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
    { registry: { metric_changes: [] } },
    signals([metric("everlast.genai.token.usage", "1", "counter")]),
    signals([metric("everlast.genai.token.usage", "{token}", "counter")]),
  );
  assert.equal(unit.length, 1);
  assert.match(unit[0], /unit.*\{token\}.*1/);
  const instrument = evaluateRegistryDiff(
    { registry: {} },
    signals([metric("everlast.genai.token.usage", "{token}", "histogram")]),
    signals([metric("everlast.genai.token.usage", "{token}", "counter")]),
  );
  assert.equal(instrument.length, 1);
  assert.match(instrument[0], /instrument.*counter.*histogram/);
});

test("a deprecated rename and pure additions pass (FR-029)", () => {
  const problems = evaluateRegistryDiff(
    {
      registry: {
        metric_changes: [
          {
            type: "renamed",
            old_name: "everlast.notebook.actions",
            new_name: "everlast.notebook.events",
          },
          { type: "added", name: "everlast.notebook.events" },
        ],
        attribute_changes: [{ type: "added", name: "everlast.new" }],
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
    registry: { metric_changes: [{ type: "removed", name: "everlast.notebook.actions" }] },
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

test("an unknown subcommand prints usage and exits 2", async () => {
  const { deps, err } = harness();
  assert.equal(await runTelemetryCli(["nope"], deps), 2);
  assert.ok(err.some((line) => line.includes("usage")));
});
