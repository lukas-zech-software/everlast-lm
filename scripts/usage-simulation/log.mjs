/**
 * The simulation's own record (Gate v4.6 #3, FR-033), independent of the telemetry: `attempts.jsonl` has one line per
 * attempt, and `progress.json` says what must not be repeated. Both stay on the owner's computer.
 */
import {
  appendFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";

export const OUTCOMES = ["answered", "refused", "failed"];

const readLines = (file) =>
  existsSync(file)
    ? readFileSync(file, "utf8")
        .split("\n")
        .flatMap((line) => (line ? [JSON.parse(line)] : []))
    : [];

export function openLog(dir) {
  mkdirSync(dir, { recursive: true });
  const attemptsFile = join(dir, "attempts.jsonl");
  const progressFile = join(dir, "progress.json");
  const attempts = readLines(attemptsFile);
  const progress = existsSync(progressFile)
    ? JSON.parse(readFileSync(progressFile, "utf8"))
    : { notebooks: {}, started: [] };

  /** Replaces the file in one step, so that a power cut cannot leave half of it. */
  function save() {
    writeFileSync(`${progressFile}.new`, `${JSON.stringify(progress, null, 2)}\n`);
    renameSync(`${progressFile}.new`, progressFile);
  }
  function add(attempt) {
    appendFileSync(attemptsFile, `${JSON.stringify(attempt)}\n`);
    attempts.push(attempt);
  }

  // The earlier run ended while these questions were open. Asking again would count them twice.
  const logged = new Set(attempts.map(({ question }) => question));
  for (const { question, ...details } of progress.started) {
    if (!logged.has(question)) add({ ...details, question, outcome: "unknown" });
  }

  return {
    attempts,
    notebooks: progress.notebooks,
    saveNotebook(label, notebook) {
      progress.notebooks[label] = notebook;
      save();
    },
    isStarted: (key) => progress.started.some(({ question }) => question === key),
    /** Must be called before the question is sent. */
    start(attempt) {
      progress.started.push(attempt);
      save();
    },
    add,
  };
}

/** Attempts per outcome in the log and in the report. Unknown results never match. */
export function compareWithReport(attempts, reported) {
  const count = (wanted) => attempts.filter(({ outcome }) => outcome === wanted).length;
  const rows = OUTCOMES.map((outcome) => {
    const logged = count(outcome);
    return { outcome, logged, reported: reported[outcome], difference: reported[outcome] - logged };
  });
  const unknown = count("unknown");
  return {
    rows,
    unknown,
    matches: unknown === 0 && rows.every(({ difference }) => difference === 0),
  };
}
