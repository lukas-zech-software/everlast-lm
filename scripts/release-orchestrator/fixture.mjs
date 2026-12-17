import { mkdirSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { git, inspectRepository } from "./project.mjs";
import { sha256 } from "./values.mjs";

const root = realpathSync(mkdtempSync(join(tmpdir(), "everlast-release-simulation-")));
const source = readFileSync(
  new URL(
    "../../.agents/skills/release-orchestrator/assets/templates/fixture-release.md",
    import.meta.url,
  ),
);
writeFileSync(join(root, "fixture-release.md"), source);
writeFileSync(join(root, ".gitignore"), ".local/\n");
writeFileSync(
  join(root, "package.json"),
  '{"name":"everlast-lm","packageManager":"pnpm@12.0.0"}\n',
);
git(root, "init", "-b", "fixture");
git(root, "remote", "add", "origin", "https://example.invalid/everlast-simulation");
git(root, "add", "fixture-release.md", "package.json", ".gitignore");
git(
  root,
  "-c",
  "user.name=Everlast fixture",
  "-c",
  "user.email=fixture@example.invalid",
  "commit",
  "-m",
  "Isolated simulation inputs",
);
const { head, branch, identity, environment } = inspectRepository(root, true);

const baseline = { head, branch, identity, environment };
function criterion(id, target) {
  return {
    id,
    target,
    method: "Review synthetic observation",
    expected: "Fixture evidence matches the attempt",
    validator: "Independent fixture reviewer",
  };
}

function task(id, adapter, target, dependsOn = []) {
  const local = target === "local";
  return {
    id,
    title: `Simulate ${id}`,
    role: "Fixture reviewer",
    objective: "Generate one synthetic observation",
    requirements: ["REQ-01", "REQ-02"],
    phase: "execution",
    dependsOn,
    prerequisites: [],
    inputs: [],
    outputs: [],
    allowedPaths: [],
    workspace: ".",
    resources: { read: local ? ["workspace"] : ["git/checks"], write: [] },
    operation: {
      adapter,
      target,
      effect: "read-only",
      params: local ? {} : { subject: "fixture/checks" },
    },
    acceptance: [criterion(`${id}-verified`, target)],
    maxAttempts: 2,
    recovery: "Inspect the original fixture intent",
    rollback: "Simulation has no external effect",
    mandatory: true,
    applicability: "Fixture only",
    expectedChange: "none",
  };
}

const plan = {
  schemaVersion: 1,
  revision: 1,
  title: "Everlast isolated dry run",
  analysis: "Two independent observations, a join, and separate final acceptance.",
  source: { path: "fixture-release.md", revision: head, digest: sha256(source) },
  baseline,
  assumptions: ["Simulation exclusively"],
  decisions: [],
  risks: [],
  rollback: "No external work; keep fixture files only as needed for evaluation.",
  concurrency: 2,
  requirements: [
    {
      id: "REQ-01",
      source: "fixture-release.md",
      text: "Obtain synthetic approval for the exact revision and scope",
    },
    {
      id: "REQ-02",
      source: "fixture-release.md",
      text: "Validate separate observations before dispatching the join",
    },
    {
      id: "REQ-03",
      source: "fixture-release.md",
      text: "Independently verify final fixture evidence",
    },
  ],
  prerequisites: [],
  tasks: [
    task("inspect-local", "toolchain", "local"),
    task("inspect-ci", "ci-evidence", "github"),
    {
      ...task("join", "toolchain", "local", ["inspect-local", "inspect-ci"]),
      requirements: ["REQ-01", "REQ-02", "REQ-03"],
    },
  ],
  acceptance: [
    {
      ...criterion("fixture-final", "local"),
      tasks: ["inspect-local", "inspect-ci", "join"],
      requirements: ["REQ-01", "REQ-02", "REQ-03"],
      mandatory: true,
      applicability: "Fixture only",
    },
  ],
};
mkdirSync(join(root, ".local"), { mode: 0o700 });
const input = join(root, ".local", "simulation-input.json");
writeFileSync(input, `${JSON.stringify({ simulation: true, plan }, null, 2)}\n`, { mode: 0o600 });
process.stdout.write(
  `${JSON.stringify({ root, input, cli: realpathSync(new URL("../release-orchestrator.mjs", import.meta.url)) }, null, 2)}\n`,
);
