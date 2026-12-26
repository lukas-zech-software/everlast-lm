/**
 * Runs one day of the plan (Gate v4.6 #3, FR-033 to FR-035, D24): one account after another, within the limits of the
 * plan. A question is never sent twice.
 */
import { randomUUID } from "node:crypto";
import { SourceFailedError } from "../cloud-dev/stages.mjs";
import { dateOfDay, tasksOfDay } from "./plan.mjs";

const LOCAL_HOSTS = new Set(["127.0.0.1", "localhost"]);

/** The run cannot start or continue. The message is safe to show: it contains no sign-in data. */
export class SimulationError extends Error {}

function kindOf(address, service) {
  if (!URL.canParse(address))
    throw new SimulationError(`The address of the ${service} is missing.`);
  const { hostname, protocol } = new URL(address);
  if (LOCAL_HOSTS.has(hostname)) return "local";
  const dev = new RegExp(String.raw`^everlast-dev-${service}-[a-z0-9-]+(\.[a-z0-9-]+)?\.run\.app$`);
  if (protocol === "https:" && dev.test(hostname)) return "dev";
  throw new SimulationError(
    `The address of the ${service} is neither a local copy nor dev. Nothing was started.`,
  );
}

/** `local` or `dev`. Everything else is refused. */
export function resolveTarget(apiUrl, webUrl) {
  const target = kindOf(apiUrl, "api");
  if (kindOf(webUrl, "web") !== target) {
    throw new SimulationError("The API and the website must belong to the same environment.");
  }
  return target;
}

/** On dev, a day runs only on its planned UTC date, because repeat use is measured in UTC days. */
export function checkDate(plan, day, today) {
  const date = dateOfDay(plan, day);
  if (!date)
    throw new SimulationError('The plan has no "startDate" yet, so no day can run on dev.');
  if (date !== today) {
    throw new SimulationError(`Day ${day} is planned for the UTC date ${date}. Today is ${today}.`);
  }
}

/** Decides before each request whether the run may continue. */
function createGuard({ plan, day, target, log, now }) {
  const { attemptsPerDay, minutesPerDay, failuresInRow } = plan.limits;
  const startedAt = now().getTime();
  let failures = 0;
  const check = () => {
    if (target === "dev") checkDate(plan, day, now().toISOString().slice(0, 10));
    if (failures >= failuresInRow) {
      throw new SimulationError(`Stopped after ${failures} failures in a row.`);
    }
    if (now().getTime() - startedAt >= minutesPerDay * 60_000) {
      throw new SimulationError(`Stopped at the time limit of ${minutesPerDay} minutes.`);
    }
  };
  return {
    check,
    checkAttempt() {
      check();
      if (log.attempts.filter((attempt) => attempt.day === day).length >= attemptsPerDay) {
        throw new SimulationError(`Stopped at the limit of ${attemptsPerDay} attempts per day.`);
      }
    },
    count(isSuccess) {
      failures = isSuccess ? 0 : failures + 1;
    },
  };
}

/**
 * Adds one document. The ID of the request is saved before it is sent, so that a continued day repeats the same request
 * and the application does not process the document twice. Only a rejected document is sent as a new one.
 */
async function addDocument(user, { name, text }, { state, save }) {
  state.uploads ??= {};
  state.uploads[name] ??= randomUUID();
  save();
  try {
    state.sources[name] = await user.addDocument(state.id, text, state.uploads[name]);
  } catch (error) {
    if (error instanceof SourceFailedError) delete state.uploads[name];
    throw error;
  } finally {
    save();
  }
}

/** Creates what is missing: the notebook, its documents and its reports. */
async function prepareNotebook(user, notebook, { log, guard, say }) {
  const state = log.notebooks[notebook.label] ?? { sources: {}, reports: 0 };
  const save = () => log.saveNotebook(notebook.label, state);
  state.account = notebook.account;
  if (!state.id) {
    guard.check();
    state.id = await user.createNotebook(notebook.title);
    save();
  }
  for (const document of notebook.texts) {
    if (state.sources[document.name]) continue;
    guard.check();
    await addDocument(user, document, { state, save });
  }
  while (state.reports < notebook.reports) {
    guard.check();
    state.reports += 1; // Before the request: a report that fails is not repeated.
    save();
    try {
      await user.createReport(state.id, Object.values(state.sources));
      guard.count(true);
    } catch {
      guard.count(false);
      say(`${notebook.label}: a report failed`);
    }
  }
  return state;
}

async function ask(user, { question, notebook, state }, { day, log, guard, now, say }) {
  guard.checkAttempt();
  const startedAt = now();
  const attempt = {
    time: startedAt.toISOString(),
    day,
    account: notebook.account,
    notebook: notebook.label,
    question: question.key,
    channel: notebook.via,
  };
  log.start(attempt);
  let outcome = "unknown";
  try {
    ({ outcome } = await user.ask({
      notebook: state.id,
      sources: Object.values(state.sources),
      text: question.text,
      via: notebook.via,
    }));
  } catch {
    // The result was not visible. The telemetry may still have counted the attempt.
  }
  log.add({ ...attempt, outcome, durationMs: now().getTime() - startedAt.getTime() });
  guard.count(outcome === "answered" || outcome === "refused");
  say(`${question.key}: ${outcome}`);
}

async function workOn(user, notebook, context) {
  const state = await prepareNotebook(user, notebook, context);
  for (const question of notebook.questions) {
    if (!context.log.isStarted(question.key)) {
      await ask(user, { question, notebook, state }, context);
    }
  }
}

function isDone({ label, texts, reports, questions }, log) {
  const state = log.notebooks[label];
  return (
    state?.id !== undefined &&
    texts.every(({ name }) => state.sources[name]) &&
    state.reports >= reports &&
    questions.every(({ key }) => log.isStarted(key))
  );
}

/** Signs in without ever passing on the message of an error, which could contain sign-in data. */
export async function signIn(connect, account) {
  try {
    return await connect(account);
  } catch {
    throw new SimulationError(`The sign-in of "${account.account}" failed.`);
  }
}

/**
 * @param {object} run
 * @param {(account: { account: string, credentials: object }) => Promise<object>} run.connect Signs a user in
 */
export async function runDay({ plan, day, target, log, credentials, connect, now, say }) {
  const guard = createGuard({ plan, day, target, log, now });
  guard.check();
  const context = { day, log, guard, now, say };
  for (const { account, notebooks } of tasksOfDay(plan, day)) {
    const open = notebooks.filter((notebook) => !isDone(notebook, log));
    if (open.length === 0) continue;
    guard.check();
    const user = await signIn(connect, { account, credentials: credentials[account] });
    try {
      for (const notebook of open) await workOn(user, notebook, context);
    } finally {
      await user.close();
    }
  }
}
