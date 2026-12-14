#!/usr/bin/env node
/**
 * Telemetry governance tooling ([021-observability-telemetry] T006, T063; NFR-OBS-05, FR-027..FR-029, FR-033,
 * research R1, R13). Every tool runs from a container image pinned by digest, so local runs and CI use the same
 * versions and nothing is installed on the host:
 *
 *   node scripts/telemetry.mjs check                 weaver registry check
 *   node scripts/telemetry.mjs generate              regenerate packages/telemetry/src/generated and the catalog
 *   node scripts/telemetry.mjs diff <base-ref>       fail on removed/renamed signals or changed unit/instrument
 *   node scripts/telemetry.mjs collector-validate    render both collector variants, run `otelcol-google validate`
 *
 * A missing tool is reported `UNAVAILABLE` with a non-zero exit code; it never counts as passing.
 */
import { spawn } from "node:child_process";
import { mkdtemp, readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

/** OpenTelemetry Weaver v0.29.0 (2026-12-03), resolved with `docker pull otel/weaver:v0.29.0` on 2026-12-14. */
export const WEAVER_IMAGE =
  "otel/weaver:v0.29.0@sha256:b54cbea7eab65797a68523244dfe91b075dcdca5da08138725c4380450b1f9ee";

/** Google-Built OpenTelemetry Collector 0.166.0 (research R1); the same digest runs as the Cloud Run sidecar. */
export const COLLECTOR_IMAGE =
  "us-docker.pkg.dev/cloud-ops-agents-artifacts/google-cloud-opentelemetry-collector/otelcol-google:0.166.0@sha256:0636f9e9b777de1ac52107ee3d527ba01ac58667b609638cccaa80d7e9c916f8";

const REGISTRY = "/work/telemetry/registry";
const TEMPLATES = "/work/telemetry/templates";
const COLLECTOR_TEMPLATE = "infra/modules/compute/otel/collector.yaml.tftpl";

/** Generated artefacts: [Weaver target, output directory inside /work, extra -D parameters]. */
const GENERATE_TARGETS = [
  ["typescript", "/work/packages/telemetry/src/generated", []],
  ["markdown", "/work/docs", []],
];

const USAGE =
  "usage: node scripts/telemetry.mjs <check | generate | diff <base-ref> | collector-validate>";

const userFlag = () =>
  typeof process.getuid === "function" ? ["-u", `${process.getuid()}:${process.getgid()}`] : [];

function weaver(deps, mounts, args, { writable = false } = {}) {
  return deps.run("docker", [
    "run",
    "--rm",
    ...(writable ? userFlag() : []),
    "-e",
    "HOME=/tmp",
    "-v",
    `${deps.root}:/work${writable ? "" : ":ro"}`,
    ...mounts.flatMap((mount) => ["-v", mount]),
    WEAVER_IMAGE,
    ...args,
  ]);
}

async function requireTool(deps, tool, args) {
  const result = await deps.run(tool, args);
  if (result.error || result.status !== 0) {
    deps.error(
      `UNAVAILABLE: ${tool} not found or not running (${result.error?.message ?? `exit ${result.status}`})`,
    );
    return false;
  }
  return true;
}

const requireDocker = (deps) =>
  requireTool(deps, "docker", ["version", "--format", "{{.Server.Version}}"]);

function reportFailure(deps, label, result) {
  deps.error(`${label} failed (exit ${result.status})`);
  if (result.stdout) deps.error(result.stdout);
  if (result.stderr) deps.error(result.stderr);
  return 1;
}

async function check(deps) {
  if (!(await requireDocker(deps))) return 1;
  const result = await weaver(deps, [], ["registry", "check", "-r", REGISTRY]);
  if (result.status !== 0) return reportFailure(deps, "weaver registry check", result);
  deps.log("telemetry check: PASS (weaver registry check)");
  return 0;
}

async function generate(deps) {
  if (!(await requireDocker(deps))) return 1;
  for (const [target, output, params] of GENERATE_TARGETS) {
    const result = await weaver(
      deps,
      [],
      ["registry", "generate", "-r", REGISTRY, "-t", TEMPLATES, ...params, target, output],
      { writable: true },
    );
    if (result.status !== 0)
      return reportFailure(deps, `weaver registry generate ${target}`, result);
  }
  const prettier = createRequire(import.meta.url).resolve("prettier/bin/prettier.cjs");
  const formatted = await deps.run(process.execPath, [
    prettier,
    "--write",
    join(deps.root, "packages/telemetry/src/generated"),
  ]);
  if (formatted.status !== 0) return reportFailure(deps, "prettier --write (generated)", formatted);
  deps.log(
    "telemetry generate: PASS (packages/telemetry/src/generated, docs/TELEMETRY_CATALOG.md)",
  );
  return 0;
}

const changeName = (change) => change.name ?? change.old_name ?? change.new_name ?? "?";

/**
 * Breaking-change rules (FR-029). Weaver reports `removed` when a signal or attribute disappears without a
 * `deprecated` entry (a rename without deprecation is `removed` + `added`); `renamed`/`obsoleted`/`uncategorized`
 * only arise from a deprecation and pass. Weaver 0.29 does not implement field-level `updated` changes, so unit
 * and instrument changes are compared here from both resolved registries.
 */
export function evaluateRegistryDiff(report, headSignals, baseSignals) {
  const problems = [];
  for (const [kind, changes] of Object.entries(report?.registry ?? {})) {
    for (const change of Array.isArray(changes) ? changes : []) {
      if (change.type === "removed") {
        problems.push(
          `${kind}: removed ${changeName(change)} without a deprecation entry (mark it deprecated instead)`,
        );
      }
    }
  }
  const head = new Map((headSignals?.metrics ?? []).map((m) => [m.name, m]));
  for (const base of baseSignals?.metrics ?? []) {
    const now = head.get(base.name);
    if (!now) continue;
    if (now.unit !== base.unit) {
      problems.push(
        `metric ${base.name}: unit changed from ${base.unit} to ${now.unit}; add a new metric and deprecate the old one`,
      );
    }
    if (now.instrument !== base.instrument) {
      problems.push(
        `metric ${base.name}: instrument changed from ${base.instrument} to ${now.instrument}; add a new metric and deprecate the old one`,
      );
    }
  }
  return problems;
}

async function readSignals(deps, path) {
  return JSON.parse(await deps.readFile(path));
}

async function diff(deps, baseRef) {
  if (!baseRef) {
    deps.error(USAGE);
    return 2;
  }
  const present = await deps.run("git", [
    "cat-file",
    "-e",
    `${baseRef}:telemetry/registry/manifest.yaml`,
  ]);
  if (present.status !== 0) {
    deps.log(`N/A: no telemetry registry at ${baseRef} (first introduction); nothing to compare`);
    return 0;
  }
  if (!(await requireDocker(deps))) return 1;
  const tmp = await deps.makeTempDir();
  for (const [cmd, args] of [
    ["git", ["archive", "--format=tar", "-o", join(tmp, "base.tar"), baseRef, "telemetry"]],
    ["tar", ["-xf", join(tmp, "base.tar"), "-C", tmp]],
  ]) {
    const result = await deps.run(cmd, args);
    if (result.status !== 0) return reportFailure(deps, `${cmd} ${args[0]}`, result);
  }
  const result = await weaver(
    deps,
    [`${tmp}:/baseline:ro`],
    [
      "registry",
      "diff",
      "-r",
      REGISTRY,
      "--baseline-registry",
      "/baseline/telemetry/registry",
      "--format",
      "json",
    ],
  );
  if (result.status !== 0) return reportFailure(deps, "weaver registry diff", result);
  const report = JSON.parse(result.stdout.slice(result.stdout.indexOf("{")));
  for (const [side, registry] of [
    ["head", REGISTRY],
    ["base", "/baseline/telemetry/registry"],
  ]) {
    const signals = await weaver(
      deps,
      [`${tmp}:/baseline`],
      ["registry", "generate", "-r", registry, "-t", TEMPLATES, "signals", `/baseline/${side}`],
      { writable: true },
    );
    if (signals.status !== 0)
      return reportFailure(deps, `weaver registry generate signals (${side})`, signals);
  }
  const problems = evaluateRegistryDiff(
    report,
    await readSignals(deps, join(tmp, "head/signals.json")),
    await readSignals(deps, join(tmp, "base/signals.json")),
  );
  deps.log(JSON.stringify(report, null, 2));
  if (problems.length > 0) {
    for (const problem of problems) deps.error(`FAIL: ${problem}`);
    return 1;
  }
  deps.log(`telemetry diff: PASS against ${baseRef}`);
  return 0;
}

/** `tofu console` prints multi-line strings as a heredoc and escapes template sequences. */
export function parseConsoleString(stdout) {
  const text = stdout.trim();
  const lines = text.split("\n");
  const body =
    lines[0]?.startsWith("<<") && lines.length >= 2
      ? lines.slice(1, -1).join("\n")
      : JSON.parse(text);
  return body.replaceAll("$${", "${").replaceAll("%%{", "%{");
}

export const COLLECTOR_VARIANTS = [
  { batching: true, metrics_backend: "telemetry_api" },
  { batching: false, metrics_backend: "telemetry_api" },
  { batching: true, metrics_backend: "managed_prometheus" },
  { batching: false, metrics_backend: "managed_prometheus" },
];

async function collectorValidate(deps) {
  if (!(await requireDocker(deps))) return 1;
  if (!(await requireTool(deps, "tofu", ["version"]))) return 1;
  const tmp = await deps.makeTempDir();
  for (const variant of COLLECTOR_VARIANTS) {
    const label = `batching=${variant.batching} metrics_backend=${variant.metrics_backend}`;
    const expression = `templatefile("${join(deps.root, COLLECTOR_TEMPLATE)}", { project_id = "everlast-validate", batching = ${variant.batching}, metrics_backend = "${variant.metrics_backend}" })\n`;
    const rendered = await deps.run("tofu", [`-chdir=${tmp}`, "console"], { input: expression });
    if (rendered.status !== 0) return reportFailure(deps, `tofu console (${label})`, rendered);
    const config = parseConsoleString(rendered.stdout);
    const result = await deps.run("docker", [
      "run",
      "--rm",
      "-e",
      `OTELCOL_CONFIG=${config}`,
      COLLECTOR_IMAGE,
      "validate",
      "--config=env:OTELCOL_CONFIG",
    ]);
    if (result.status !== 0)
      return reportFailure(deps, `otelcol-google validate (${label})`, result);
    deps.log(`collector config valid: ${label}`);
  }
  deps.log("telemetry collector-validate: PASS");
  return 0;
}

export async function runTelemetryCli(argv, deps) {
  const [command, ...rest] = argv;
  switch (command) {
    case "check":
      return check(deps);
    case "generate":
      return generate(deps);
    case "diff":
      return diff(deps, rest[0]);
    case "collector-validate":
      return collectorValidate(deps);
    default:
      deps.error(USAGE);
      return 2;
  }
}

/** Real process runner: captures output; `input` is written to stdin. */
export function runProcess(cmd, args, options = {}) {
  return new Promise((resolve) => {
    const child = spawn(cmd, args, {
      cwd: options.cwd,
      env: options.env ?? process.env,
      stdio: ["pipe", "pipe", "pipe"],
    });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (chunk) => (stdout += chunk));
    child.stderr.on("data", (chunk) => (stderr += chunk));
    child.on("error", (error) => resolve({ status: 127, stdout, stderr, error }));
    child.on("close", (code) =>
      resolve({ status: Number.isInteger(code) ? code : 1, stdout, stderr }),
    );
    child.stdin.end(options.input ?? "");
  });
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const root = join(dirname(fileURLToPath(import.meta.url)), "..");
  const code = await runTelemetryCli(process.argv.slice(2), {
    root,
    run: (cmd, args, options = {}) => runProcess(cmd, args, { cwd: root, ...options }),
    readFile: (path) => readFile(path, "utf8"),
    makeTempDir: () => mkdtemp(join(tmpdir(), "everlast-telemetry-")),
    log: (line) => console.log(line),
    error: (line) => console.error(line),
  });
  process.exit(code);
}
