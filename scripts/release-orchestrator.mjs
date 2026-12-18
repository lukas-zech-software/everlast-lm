#!/usr/bin/env node
import { randomUUID } from "node:crypto";
import { existsSync, readdirSync, realpathSync } from "node:fs";
import { join } from "node:path";
import { init, mutate, renderProgress, status } from "./release-orchestrator/engine.mjs";
import { schemas, validatePlan } from "./release-orchestrator/model.mjs";
import { inspectRepository } from "./release-orchestrator/project.mjs";
import {
  createStore,
  recoverLock,
  sourceDigest,
  stateDirectory,
} from "./release-orchestrator/store.mjs";
import { demand, readJson } from "./release-orchestrator/values.mjs";

const commands = [
  "baseline",
  "validate-plan",
  "schema",
  "init",
  "list",
  "status",
  "eligible",
  "check-prerequisites",
  "record-readiness",
  "request-approval",
  "record-approval",
  "simulate-approval",
  "revoke-approval",
  "reserve",
  "start",
  "run-operation",
  "submit-result",
  "validate-result",
  "reject-result",
  "retry",
  "reconcile",
  "reconcile-attempt",
  "revise-plan",
  "skip",
  "render-progress",
  "begin-final-validation",
  "record-final-criterion",
  "record-exception",
  "finalize",
  "decline",
  "close-blocked",
  "recover-lock",
  "lock-owner",
  "release-settled-reservation",
];

function cmd(root, [command, first, second, ...extra]) {
  demand(extra.length === 0, "Unexpected extra arguments");
  switch (command) {
    case undefined:
    case "--help":
      return {
        usage: "node scripts/release-orchestrator.mjs <command> [run-id] [input.json]",
        commands,
      };
    case "schema":
      demand(Object.hasOwn(schemas, first), "Unknown schema");
      return { $schema: "https://json-schema.org/draft/2020-12/schema", ...schemas[first] };
    case "baseline": {
      demand(!second || second === "--simulation", "Unknown baseline option");
      const { head, branch, identity, environment, clean, linked } = inspectRepository(
        root,
        second === "--simulation",
      );
      return {
        baseline: { head, branch, identity, environment },
        clean,
        linked,
        source: first ? { path: first, revision: head, digest: sourceDigest(root, first) } : null,
      };
    }
    case "validate-plan":
      return validatePlan(readJson(first));
    case "list": {
      const storage = join(root, stateDirectory);
      if (!existsSync(storage)) return { runs: [] };
      return {
        runs: readdirSync(storage, { withFileTypes: true })
          .filter((file) => file.isDirectory())
          .map((file) => file.name)
          .filter((name) => /^(?:run|sim)-[A-Za-z0-9_-]+$/.test(name))
          .sort(),
      };
    }
    case "init": {
      const input = readJson(first);
      const id = (input.simulation === true ? "sim-" : "run-") + randomUUID();
      return { runId: id, ...init(createStore(root, id), input) };
    }
    default: {
      demand(commands.includes(command), "Unknown command");
      const store = createStore(root, first ?? "");
      if (command === "status" || command === "eligible") {
        demand(!second, "Status or eligibility takes only a run ID");
        return status(store);
      }
      if (command === "render-progress") return renderProgress(store);
      if (command === "lock-owner") return readJson(store.lock);
      if (command === "recover-lock") {
        recoverLock(store, readJson(second));
        return { recovered: true };
      }
      return mutate(store, command, readJson(second));
    }
  }
}

try {
  const root = realpathSync(process.cwd());
  const output = cmd(root, process.argv.slice(2));
  process.stdout.write(`${JSON.stringify(output, null, 2)}\n`);
  if (process.argv[2] === "request-approval") process.exitCode = 3;
  if (
    output.receipt?.passed === false ||
    (process.argv[2] === "check-prerequisites" && output.data?.passed === false)
  )
    process.exitCode = 4;
} catch (error) {
  // Avoid exposing raw JSON parser excerpts, filenames, stack traces or credential values.
  let diagnostic = error.message;
  if (error.code || error instanceof TypeError)
    diagnostic = "File, argument or process precondition failed";
  if (error instanceof SyntaxError) diagnostic = "Malformed JSON input";
  process.stderr.write(`release-orchestrator: ${diagnostic}\n`);
  process.exitCode = 2;
}
