#!/usr/bin/env node
/**
 * The simulated week (Gate v4.6 #3, FR-033 to FR-035; specs/023-chat-monetization-report/contracts/cli.md).
 * Uses the application like a person would. It never starts the database and never writes telemetry itself.
 */
import { readFile, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import {
  IncompleteDataError,
  readDataset,
} from "../../business-intelligence/pricing/telemetry.mjs";
import {
  resolveAccessToken,
  resolveProjectId,
} from "../../business-intelligence/scripts/google-api.mjs";
import { compareWithReport, openLog } from "./log.mjs";
import { dateOfDay, loadPlan, PlanError } from "./plan.mjs";
import { checkDate, resolveTarget, runDay, signIn, SimulationError } from "./runner.mjs";
import { connectUser } from "./user.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const DEFAULT_PLAN = join(HERE, "week.json");
const STATE_ROOT = resolve(HERE, "../../reports/usage-simulation");

const USAGE_TEXT = `Everlast LM simulated week

Usage: pnpm simulate:usage <command> [options]

  run --day <n>             Run one day of the plan, or continue it. On dev, add --confirm-cloud-run
  check                     Sign in with each account and do nothing else
  accounts --out <file>     Write the internal IDs of the simulated accounts to a local file
  compare --report <file>   Compare the log with the data.json of a pricing report

  --plan <file>             Plan (default: scripts/usage-simulation/week.json)
  --state <dir>             Folder of the log (default: reports/usage-simulation/<local or dev>)

SIMULATION_API_URL and SIMULATION_WEB_URL name the target. Each account needs SIMULATION_<LABEL>_EMAIL and, on dev,
SIMULATION_<LABEL>_PASSWORD, for example SIMULATION_HEAVY_1_EMAIL.`;

class OptionError extends Error {}

const text = { type: "string" };
const COMMON = { plan: text, state: text };
const COMMANDS = {
  run: { options: { day: text, "confirm-cloud-run": { type: "boolean" } }, needs: "day" },
  check: { options: {} },
  accounts: { options: { out: text }, needs: "out" },
  compare: { options: { report: text }, needs: "report" },
};

function parseCommand(argv) {
  const [name, ...args] = argv;
  if (!Object.hasOwn(COMMANDS, name ?? "")) throw new OptionError("Name one of the commands.");
  const { options, needs } = COMMANDS[name];
  let values;
  try {
    ({ values } = parseArgs({ args, options: { ...COMMON, ...options }, strict: true }));
  } catch (error) {
    throw new OptionError(error.message);
  }
  if (needs && !values[needs]) throw new OptionError(`"${name}" needs --${needs}.`);
  return { name, ...values };
}

function parseDay(value, { days }) {
  const day = Number(value);
  if (!Number.isInteger(day) || day < 1 || day > days) {
    throw new OptionError(`--day must be a number from 1 to ${days}.`);
  }
  return day;
}

/** Sign-in data comes from the environment only. The message names the variable, never a value. */
function readCredentials({ accounts }, env, target) {
  return Object.fromEntries(
    accounts.map((account) => {
      const prefix = `SIMULATION_${account.toUpperCase().replaceAll("-", "_")}`;
      const read = (name) => {
        if (!env[name]) throw new SimulationError(`${name} is not set.`);
        return env[name];
      };
      const email = read(`${prefix}_EMAIL`);
      return [
        account,
        { email, ...(target === "dev" && { password: read(`${prefix}_PASSWORD`) }) },
      ];
    }),
  );
}

async function isApiReady(apiUrl) {
  const response = await fetch(`${apiUrl}/readyz`, { signal: AbortSignal.timeout(60_000) }).catch(
    () => {},
  );
  return response?.ok === true;
}

/** Everything `run` and `check` need to use the application. */
async function openTarget(plan, { env, isReady = isApiReady, connect = connectUser }) {
  const [apiUrl, webUrl] = [env.SIMULATION_API_URL, env.SIMULATION_WEB_URL].map((url) =>
    url?.replace(/\/+$/, ""),
  );
  const target = resolveTarget(apiUrl, webUrl);
  const credentials = readCredentials(plan, env, target);
  let browser;
  const openBrowser = async () => {
    const { chromium } = await import("@playwright/test");
    browser ??= await chromium.launch();
    return browser;
  };
  return {
    target,
    credentials,
    connect: (account) => connect({ apiUrl, webUrl, openBrowser, ...account }),
    async waitUntilReady() {
      if (!(await isReady(apiUrl))) {
        throw new SimulationError("The application is not ready. Is its database running?");
      }
    },
    close: () => browser?.close(),
  };
}

const stateOf = (options, target) => resolve(options.state ?? join(STATE_ROOT, target));

async function run(options, plan, deps) {
  const day = parseDay(options.day, plan);
  const { SIMULATION_API_URL: apiUrl, SIMULATION_WEB_URL: webUrl } = deps.env;
  if (resolveTarget(apiUrl, webUrl) === "dev" && !options["confirm-cloud-run"]) {
    throw new OptionError("A run on dev costs money. Add --confirm-cloud-run once it is approved.");
  }
  const app = await openTarget(plan, deps);
  if (app.target === "dev") checkDate(plan, day, deps.now().toISOString().slice(0, 10));
  await app.waitUntilReady();
  const log = openLog(stateOf(options, app.target));
  try {
    await runDay({ plan, day, log, now: deps.now, say: deps.log, ...app });
  } finally {
    await app.close();
    const count = log.attempts.filter((attempt) => attempt.day === day).length;
    deps.log(`Day ${day}: ${count} attempts are in the log.`);
  }
  return 0;
}

async function check(options, plan, deps) {
  const app = await openTarget(plan, deps);
  await app.waitUntilReady();
  try {
    for (const account of plan.accounts) {
      const user = await signIn(app.connect, { account, credentials: app.credentials[account] });
      await user.close();
      deps.log(`${account}: signed in`);
    }
  } finally {
    await app.close();
  }
  return 0;
}

function signInWithGcloud(env) {
  return { projectId: resolveProjectId(undefined, env), token: resolveAccessToken(env) };
}

/** The application shows no internal account IDs. The telemetry of the logged notebooks contains them. */
async function writeAccounts(options, plan, deps) {
  const { env, now, wait, fetch: httpFetch = fetch, signInToGoogle = signInWithGcloud } = deps;
  const from = dateOfDay(plan, 1);
  if (!from) throw new SimulationError('The plan has no "startDate" yet.');
  const { events } = await readDataset({
    ...signInToGoogle(env),
    period: { from, toExclusive: dateOfDay(plan, plan.days + 1), days: plan.days },
    now: now(),
    fetch: httpFetch,
    ...(wait && { wait }),
  });
  const notebooks = Object.values(openLog(stateOf(options, "dev")).notebooks);
  const found = new Map(
    notebooks.map(({ id, account }) => [
      account,
      events.find(({ notebook }) => notebook === id)?.account,
    ]),
  );
  const missing = plan.accounts.filter((account) => !found.get(account));
  if (missing.length > 0) {
    throw new SimulationError(`No telemetry was found for: ${missing.join(", ")}.`);
  }
  const ids = plan.accounts.map((account) => found.get(account));
  await writeFile(options.out, `${ids.join("\n")}\n`);
  deps.log(`${ids.length} account IDs were written to ${options.out}`);
  return 0;
}

async function compare(options, plan, deps) {
  const { sample } = JSON.parse(await readFile(options.report, "utf8"));
  const log = openLog(stateOf(options, "dev"));
  const { rows, unknown, matches } = compareWithReport(log.attempts, sample.attempts);
  deps.log("Outcome    Log  Report  Difference");
  for (const { outcome, logged, reported, difference } of rows) {
    const sign = difference > 0 ? "+" : "";
    deps.log(
      `${outcome.padEnd(9)}${String(logged).padStart(5)}${String(reported).padStart(8)}  ${sign}${difference}`,
    );
  }
  deps.log(`unknown  ${String(unknown).padStart(5)}`);
  deps.log(matches ? "The log and the report match." : "The log and the report do not match.");
  return matches ? 0 : 1;
}

const HANDLERS = { run, check, accounts: writeAccounts, compare };

export async function runSimulationCli(argv, overrides = {}) {
  const deps = {
    env: process.env,
    now: () => new Date(),
    log: (line) => console.log(line),
    error: (line) => console.error(line),
    ...overrides,
  };
  try {
    const { name, ...options } = parseCommand(argv);
    const plan = loadPlan(JSON.parse(await readFile(options.plan ?? DEFAULT_PLAN, "utf8")));
    return await HANDLERS[name](options, plan, deps);
  } catch (error) {
    if (error instanceof OptionError) {
      deps.error(`${error.message}\n\n${USAGE_TEXT}`);
      return 2;
    }
    const isSafe = [PlanError, SimulationError, IncompleteDataError].some(
      (kind) => error instanceof kind,
    );
    deps.error(isSafe ? error.message : `An unexpected error occurred (${error?.name}).`);
    return 1;
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  process.exitCode = await runSimulationCli(process.argv.slice(2));
}
