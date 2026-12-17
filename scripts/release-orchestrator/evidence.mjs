import { readFileSync } from "node:fs";
import { schemas, validate } from "./model.mjs";
import { demand, fileWithin, safeText, sha256, timestamp } from "./values.mjs";

export const fresh = (store, record) =>
  Boolean(
    record?.passed &&
    Date.parse(record.expiresAt) > Date.now() &&
    (!record.evidence || evidenceExists(store, record.evidence)),
  );
export const attemptOf = (entry) => entry.attempts.at(-1);
export function verifiedTask(store, entry) {
  if (entry.status !== "COMPLETED") return false;
  const attempt = attemptOf(entry);
  return (
    attempt.result.artifacts.every((artifact) => evidenceExists(store, artifact)) &&
    Object.values(attempt.validation).every((criterion) => evidenceExists(store, criterion))
  );
}

export function evidenceExists(store, item) {
  try {
    return Boolean(
      item.path &&
      item.digest &&
      sha256(readFileSync(fileWithin(store.path, item.path))) === item.digest,
    );
  } catch {
    return false;
  }
}

export function checkEvidence(
  store,
  value,
  { id, target, head, scope = "evidence/", mustPass = false },
) {
  validate(value, schemas["criterion-evidence"], "evidence");
  demand(
    value.id === id && value.target === target && value.revision === head,
    "Criterion, target or revision does not match",
  );
  demand(!mustPass || value.status === "PASSED", "Criterion must pass");
  if (value.status === "PASSED" || value.path || value.digest) {
    demand(
      value.path?.startsWith(scope) && evidenceExists(store, value),
      "Evidence file or checksum is missing or outside its scope",
    );
    const contents = readFileSync(fileWithin(store.path, value.path));
    safeText(contents.toString("utf8"));
  }
  if (value.status === "PASSED")
    demand(
      value.exitCode === undefined || value.exitCode === 0,
      "Passing criterion has a failing exit code",
    );
  return { ...value, checkedAt: timestamp() };
}

export function checkResults(store, task, values, attempt, { head, simulation }) {
  demand(
    Array.isArray(values) && values.length === task.acceptance.length,
    "Every task criterion requires validation",
  );
  const scope = `tasks/${task.id}/${attempt.id}/files/`;
  const checked = {};
  for (const criterion of task.acceptance) {
    const value = values.find((item) => item.id === criterion.id);
    demand(
      value &&
        value.method === criterion.method &&
        value.validator !== attempt.agent &&
        (simulation ||
          value.validator !==
            attempt.result?.evidence.find((item) => item.id === criterion.id)?.validator),
      "Task validation requires a reviewer independent of the worker evidence",
    );
    Object.defineProperty(checked, criterion.id, {
      value: checkEvidence(store, value, {
        id: criterion.id,
        target: criterion.target,
        head,
        scope,
        mustPass: true,
      }),
      enumerable: true,
    });
  }
  return checked;
}

export function checkArtifacts(store, artifacts, task, attempt) {
  const scope = `tasks/${task.id}/${attempt.id}/files/`;
  demand(
    artifacts.length === task.outputs.length &&
      task.outputs.every((id) =>
        artifacts.some(
          (item) => item.id === id && item.path.startsWith(scope) && evidenceExists(store, item),
        ),
      ),
    "Required task artifacts are missing or changed",
  );
}
