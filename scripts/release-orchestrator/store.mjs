import {
  closeSync,
  existsSync,
  fsyncSync,
  linkSync,
  lstatSync,
  mkdirSync,
  openSync,
  readFileSync,
  readdirSync,
  realpathSync,
  renameSync,
  rmdirSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { homedir, hostname } from "node:os";
import { dirname, join, relative, resolve } from "node:path";
import { randomUUID } from "node:crypto";
import {
  cleanAbsolute,
  demand,
  fileWithin,
  idPattern,
  readJson,
  relativePath,
  safeText,
  sha256,
  timestamp,
} from "./values.mjs";
import { digestFor, schemas, validate, validatePlan } from "./model.mjs";
import { releasePlanLink, verifyReleasePlan } from "./release-plan.mjs";

export const stateDirectory = ".local/release-orchestration/runs";
const revisionName = (revision) => `${String(revision).padStart(16, "0")}.json`;
const pretty = (value) => `${JSON.stringify(value, null, 2)}\n`;

function syncDirectory(directory) {
  const descriptor = openSync(directory, "r");
  try {
    fsyncSync(descriptor);
  } finally {
    closeSync(descriptor);
  }
}

export function secureDirectory(path) {
  if (!existsSync(path)) {
    secureDirectory(dirname(path));
    mkdirSync(path, { mode: 0o700 });
  }
  demand(realpathSync(path) === path, "A managed directory cannot be a symlink");
}

export function atomicWrite(path, contents) {
  const directory = dirname(path);
  const temporary = join(directory, `.${randomUUID()}.tmp`);
  const fd = openSync(temporary, "wx", 0o600);
  try {
    try {
      writeFileSync(fd, contents);
      fsyncSync(fd);
    } finally {
      closeSync(fd);
    }
    renameSync(temporary, path);
    syncDirectory(directory);
  } finally {
    if (existsSync(temporary)) unlinkSync(temporary);
  }
}

export function writeJson(path, data) {
  safeText(data);
  atomicWrite(path, pretty(data));
}

export function sourceDigest(root, path) {
  if (!cleanAbsolute(path)) return sha256(readFileSync(fileWithin(root, path)));
  const stat = lstatSync(path);
  demand(
    realpathSync(path) === path &&
      stat.isFile() &&
      stat.size <= 2_000_000 &&
      relativePath(path.slice(1)) &&
      path.startsWith(`${homedir()}/`),
    "External source must be a regular, non-secret file under the local home directory",
  );
  return sha256(readFileSync(path));
}

export function createStore(root, runId) {
  demand(idPattern.test(runId) && /^(sim-|run-)/.test(runId), "Invalid release run ID");
  const path = resolve(root, stateDirectory, runId);
  return {
    root,
    path,
    runId,
    journal: join(path, "journal"),
    plans: join(path, "plans"),
    lock: join(path, "writer.lock"),
  };
}

function claimFile(path, record) {
  const temporary = join(dirname(path), `.${randomUUID()}.claim`);
  try {
    writeJson(temporary, record);
    linkSync(temporary, path);
    syncDirectory(dirname(path));
  } finally {
    if (existsSync(temporary)) unlinkSync(temporary);
  }
}

export function withLock(store, action, wait = false) {
  demand(realpathSync(store.path) === store.path, "Run cannot be a symbolic link");
  const end = Date.now() + (wait ? 3000 : 0);
  const owner = { pid: process.pid, host: hostname(), openedAt: timestamp() };
  for (;;) {
    try {
      claimFile(store.lock, owner);
      break;
    } catch (error) {
      if (error.code !== "EEXIST") throw error;
      if (Date.now() >= end)
        throw new Error("Release run has an active or unreconciled writer lock", { cause: error });
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 50);
    }
  }
  try {
    return action();
  } finally {
    unlinkSync(store.lock);
    syncDirectory(store.path);
  }
}

export function recoverLock(store, body) {
  demand(realpathSync(store.lock) === store.lock, "Writer lock cannot be a symbolic link");
  const owner = readJson(store.lock);
  demand(
    owner.host === hostname() && owner.pid === body.pid && owner.openedAt === body.openedAt,
    "Lock identity differs or belongs to a different host",
  );
  let dead = false;
  try {
    process.kill(owner.pid, 0);
  } catch (error) {
    dead = error.code === "ESRCH";
  }
  demand(dead, "Lock owner is still active or its death could not be established");
  const reaping = `${store.lock}.reaping`;
  mkdirSync(reaping, { mode: 0o700 });
  try {
    const current = readJson(store.lock);
    demand(current.pid === owner.pid && current.openedAt === owner.openedAt, "Lock changed");
    unlinkSync(store.lock);
  } finally {
    rmdirSync(reaping);
  }
}

export function initializeStore(store) {
  secureDirectory(dirname(store.path));
  mkdirSync(store.path, { mode: 0o700 }); // A run is never silently replaced.
  for (const directory of ["journal", "plans", "tasks", "evidence"])
    secureDirectory(join(store.path, directory));
}

function journalNames(store) {
  demand(
    realpathSync(store.path) === store.path && realpathSync(store.journal) === store.journal,
    "Run directories must be physical paths",
  );
  const files = readdirSync(store.journal)
    .filter((name) => /^\d{16}\.json$/.test(name))
    .sort();
  demand(
    files.length && files.every((name, offset) => name === revisionName(offset + 1)),
    "Run journal has a gap or is empty",
  );
  return files;
}

export function loadRun(store) {
  const name = journalNames(store).at(-1);
  const entry = readJson(fileWithin(store.journal, name));
  const { state } = entry;
  validate(state, schemas["execution-state"], "state");
  demand(
    state.revision === Number(name.slice(0, -5)) &&
      state.runId === store.runId &&
      state.simulation === store.runId.startsWith("sim-"),
    "Journal state identity mismatch",
  );
  const releasePlan = state.planning?.plan && loadReleasePlan(store, state.planning.plan);
  if (!state.planDigest) {
    demand(
      state.planning &&
        (state.phase === "PLANNING" || state.phase === "TERMINAL") &&
        state.planRevision === undefined &&
        !Object.keys(state.tasks).length &&
        !state.request &&
        !state.approval,
      "Invalid planning-only run state",
    );
    return { state, releasePlan };
  }
  const plan = readJson(fileWithin(store.plans, `${state.planDigest}.json`));
  demand(
    digestFor(plan) === state.planDigest && plan.revision === state.planRevision,
    "Canonical plan digest or revision mismatch",
  );
  validatePlan(plan);
  demand(
    plan.tasks.length === Object.keys(state.tasks).length &&
      plan.tasks.every((task) => Object.hasOwn(state.tasks, task.id)),
    "State task IDs do not match the canonical plan",
  );
  if (
    state.phase !== "PLANNING" &&
    state.phase !== "TERMINAL" &&
    (plan.releasePlan || releasePlan)
  ) {
    demand(
      plan.releasePlan &&
        releasePlan &&
        digestFor(plan.releasePlan) === digestFor(releasePlanLink(releasePlan)),
      "Execution Plan references a different Release Plan revision",
    );
  }
  return { state, plan, releasePlan };
}

export function planningArtifactPath(store, category, digest) {
  demand(
    ["release", "discovery", "analysis"].includes(category) && /^[a-f0-9]{64}$/.test(digest),
    "Invalid planning artifact identity",
  );
  return join(store.plans, `${category}-${digest}.json`);
}

function writePlanningArtifact(store, category, digest, payload) {
  const body = pretty(payload);
  demand(
    Buffer.byteLength(body) <= 2_000_000,
    "Planning artifact exceeds the readable limit; narrow the evidence scope",
  );
  atomicWrite(planningArtifactPath(store, category, digest), body);
}

export function savePlanningEvidence(store, category, evidence) {
  const digest = digestFor(evidence);
  writePlanningArtifact(store, category, digest, evidence);
  return digest;
}

export function loadPlanningEvidence(store, category, digest) {
  const path = planningArtifactPath(store, category, digest);
  const evidence = readJson(fileWithin(store.plans, relative(store.plans, path)));
  demand(digestFor(evidence) === digest, "Planning evidence checksum differs");
  return evidence;
}

export function saveReleasePlan(store, plan) {
  verifyReleasePlan(plan);
  demand(plan.runId === store.runId, "Release Plan belongs to another run");
  writePlanningArtifact(store, "release", plan.integrityHash, plan);
  return releasePlanLink(plan);
}

export function loadReleasePlan(store, link) {
  const path = planningArtifactPath(store, "release", link.integrityHash);
  const plan = readJson(fileWithin(store.plans, relative(store.plans, path)));
  verifyReleasePlan(plan);
  demand(
    plan.runId === store.runId && digestFor(releasePlanLink(plan)) === digestFor(link),
    "Release Plan identity or revision does not match the checkpoint",
  );
  return plan;
}

export function savePlan(store, plan) {
  const digest = digestFor(plan);
  writeJson(join(store.plans, `${digest}.json`), plan);
  return digest;
}

export function checkpoint(store, context, type, details, render) {
  const { state } = context;
  state.revision += 1;
  state.updatedAt = timestamp();
  state.checkpoint = { revision: state.revision, type, details, at: state.updatedAt };
  validate(state, schemas["execution-state"], "state");
  const file = join(store.journal, revisionName(state.revision));
  demand(!existsSync(file), "Checkpoint revision already exists");
  writeJson(file, { state, event: state.checkpoint });
  // Journal is authoritative even when a derived file cannot be refreshed.
  let renderPending = false;
  try {
    render(store, context);
  } catch {
    renderPending = true;
  }
  return { revision: state.revision, renderPending };
}

export function projections(store, context, documents) {
  const { plan, state } = context;
  writeJson(join(store.path, "execution-state.json"), state);
  if (plan && state.phase !== "PLANNING") writeJson(join(store.path, "execution-plan.json"), plan);
  else if (existsSync(join(store.path, "execution-plan.json")))
    unlinkSync(join(store.path, "execution-plan.json"));
  const events = journalNames(store)
    .slice(0, state.revision)
    .map((name) => readJson(fileWithin(store.journal, name)).event);
  atomicWrite(
    join(store.path, "events.jsonl"),
    `${events.map((event) => JSON.stringify(event)).join("\n")}\n`,
  );
  atomicWrite(
    join(store.path, "execution-log.md"),
    `# Audit trail\n\n${events
      .map(
        (event) =>
          `- ${event.revision} · ${event.at} · ${event.type} · ${JSON.stringify(event.details)}`,
      )
      .join("\n")}\n`,
  );
  for (const [name, content] of Object.entries(documents))
    atomicWrite(join(store.path, name), content);
  for (const name of [
    "release-report.md",
    "approval-request.md",
    "execution-plan.md",
    "acceptance-criteria.md",
  ]) {
    if (!Object.hasOwn(documents, name) && existsSync(join(store.path, name)))
      unlinkSync(join(store.path, name));
  }
}

function activeDirectory(store, repository) {
  return join(repository.commonDirectory, "everlast-release-orchestration", "active");
}

export function claimRepository(store, repository) {
  const path = activeDirectory(store, repository);
  secureDirectory(dirname(path));
  try {
    claimFile(path, { runId: store.runId, checkout: store.root, runPath: store.path });
  } catch (error) {
    if (error.code !== "EEXIST") throw error;
    demand(
      ownsRepository(store, repository),
      "Another real release run holds this repository reservation",
    );
  }
}

export function ownsRepository(store, repository) {
  const path = activeDirectory(store, repository);
  if (!existsSync(path)) return false;
  const owner = readJson(path);
  return (
    owner.runId === store.runId &&
    relative(owner.checkout, store.root) === "" &&
    owner.runPath === store.path
  );
}

export function releaseRepository(store, repository) {
  if (ownsRepository(store, repository)) {
    const path = activeDirectory(store, repository);
    unlinkSync(path);
    syncDirectory(dirname(path));
  }
}

export function attemptDirectory(store, taskId, attemptId) {
  demand(idPattern.test(taskId) && idPattern.test(attemptId), "Unsafe task or attempt ID");
  return join(store.path, "tasks", taskId, attemptId);
}
