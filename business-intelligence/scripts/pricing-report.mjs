#!/usr/bin/env node
/**
 * Creates one pricing report for the CEO (FR-BI-01..03, D34, contracts/cli.md). Read-only: it writes nothing except its
 * own new folder.
 *
 *   pnpm bi:pricing --synthetic
 *   pnpm bi:pricing --from 2027-01-11 --to 2027-01-17 --accounts <file> --billing-table <id>
 */
import { mkdir, mkdtemp, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { calculateKpis } from "../pricing/kpis.mjs";
import { loadPrices, PriceError, readPriceList } from "../pricing/prices.mjs";
import { promoWeek } from "../pricing/promo-week.mjs";
import { rateReport } from "../pricing/ratings.mjs";
import { renderPricingReport } from "../pricing/render.mjs";
import { buildReportData } from "../pricing/report-data.mjs";
import { IncompleteDataError, readDataset } from "../pricing/telemetry.mjs";
import {
  createBigQuery,
  queryHosting,
  resolveAccessToken,
  resolveProjectId,
} from "./google-api.mjs";

const DAY_MS = 86_400_000;
const MAX_DAYS = 90;
const BI_DIR = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const DEFAULT_OUT = join(BI_DIR, "reports", "pricing");
const RATING_TEXT = { ready: "Ready to price", watchlist: "Watchlist", blocker: "Blocker" };

const USAGE_TEXT = `Everlast LM pricing report

Usage: pnpm bi:pricing [options]

  --synthetic             Use the synthetic promo week. No sign-in, no network. Only --out can be added
  --from <date>           First UTC day, for example 2027-01-11 (default: the last 7 full days)
  --to <date>             Last UTC day, not later than yesterday. At most ${MAX_DAYS} days
  --accounts <file>       Limit the report to the internal account IDs in this file, one per line
  --billing-table <id>    Billing export (dataset.table or project.dataset.table) for the hosting cost
  --project <id>          Google Cloud project
  --out <dir>             Parent folder of the report (default: business-intelligence/reports/pricing)
  --help                  Show this text`;

class OptionError extends Error {}
/** A reason why there is no report. Its message is safe to show. */
class ReportError extends Error {}

function parseUtcDay(name, text) {
  const time = Date.parse(`${text}T00:00:00Z`);
  if (!Number.isFinite(time) || new Date(time).toISOString().slice(0, 10) !== text) {
    throw new OptionError(`--${name} must be a date such as 2027-01-11.`);
  }
  return time;
}

function parsePeriod({ from, to }, now) {
  if (!from !== !to) throw new OptionError("--from and --to belong together.");
  const today = Math.floor(now.getTime() / DAY_MS) * DAY_MS;
  const start = from ? parseUtcDay("from", from) : today - 7 * DAY_MS;
  const end = to ? parseUtcDay("to", to) + DAY_MS : today;
  const days = (end - start) / DAY_MS;
  if (days < 1 || days > MAX_DAYS) {
    throw new OptionError(`The period must have 1 to ${MAX_DAYS} days.`);
  }
  if (end > today) throw new OptionError("The last day must not be later than yesterday (UTC).");
  const day = (time) => new Date(time).toISOString().slice(0, 10);
  return { from: day(start), toExclusive: day(end), days };
}

const text = { type: "string" };
const OPTIONS = {
  synthetic: { type: "boolean" },
  help: { type: "boolean" },
  from: text,
  to: text,
  accounts: text,
  "billing-table": text,
  project: text,
  out: text,
};

export function parsePricingArgs(argv, now) {
  let values;
  try {
    ({ values } = parseArgs({ args: argv, options: OPTIONS, strict: true }));
  } catch (error) {
    throw new OptionError(error.message);
  }
  const { synthetic = false, help = false, out = DEFAULT_OUT, ...cloud } = values;
  if (synthetic && Object.keys(cloud).length > 0) {
    throw new OptionError("--synthetic can only be combined with --out.");
  }
  return {
    synthetic,
    help,
    out: resolve(out),
    accountsFile: cloud.accounts,
    billingTable: cloud["billing-table"],
    projectId: cloud.project,
    period: parsePeriod(cloud, now),
  };
}

async function readAccounts(file) {
  if (file === undefined) return;
  const content = await readFile(file, "utf8").catch(() => {
    throw new OptionError("The file for --accounts cannot be read.");
  });
  const accounts = content.split(/\r?\n/).flatMap((line) => line.trim() || []);
  if (accounts.length === 0) throw new OptionError("The file for --accounts has no account.");
  return accounts;
}

/** Everything the calculation needs, from the synthetic week. */
function syntheticInput() {
  const { source, prices, currency, bill } = promoWeek();
  return { kind: "synthetic", source, prices, currency, bill };
}

function signInWithGcloud({ projectId, env }) {
  return { projectId: resolveProjectId(projectId, env), token: resolveAccessToken(env) };
}

/** Everything the calculation needs, from `dev`. Read-only. */
async function devInput({ period, projectId, billingTable }, deps) {
  const { now, env, fetch, wait, signIn, connect } = deps;
  const access = signIn({ projectId, env });
  if (!access.token) {
    throw new ReportError("You are not signed in. Run: gcloud auth application-default login");
  }
  const table = billingTable || env.EVERLAST_BI_BILLING_TABLE;
  const bill =
    table &&
    (await queryHosting(connect(access), {
      projectId: access.projectId,
      billingTable: table,
      environment: "dev",
      period,
      currency: "EUR",
    }).catch(() => {
      throw new ReportError("The billing export cannot be read. Check --billing-table.");
    }));
  return {
    kind: "simulated",
    source: { ...access, period, now, fetch, ...(wait && { wait }) },
    prices: deps.prices ?? (await readPriceList()),
    currency: "EUR",
    bill: bill || undefined,
  };
}

async function createReportData({ kind, source, prices, currency, bill, accounts }, createdAt) {
  const priceList = loadPrices(prices);
  const dataset = await readDataset(source);
  const result = calculateKpis({ dataset, prices: priceList, currency, bill, accounts });
  return buildReportData({
    result,
    rating: rateReport(result),
    kind,
    period: source.period,
    createdAt,
  });
}

const exists = (path) =>
  stat(path).then(
    () => true,
    () => false,
  );

/** Writes both files into a temporary folder and renames it, so that no partial report can remain (FR-031). */
async function writeReport(data, { out, kind, write }) {
  const lastDay = new Date(Date.parse(data.period.toExclusive) - DAY_MS).toISOString().slice(0, 10);
  const created = data.createdAt.replaceAll(/[:.]/g, "-");
  const folder = join(out, `${data.period.from}_${lastDay}-${kind}-${created}`);
  if (await exists(folder))
    throw new ReportError("This report exists already. It was not changed.");
  const html = renderPricingReport(data);
  await mkdir(out, { recursive: true });
  const partial = await mkdtemp(join(out, ".partial-"));
  try {
    await write(join(partial, "data.json"), `${JSON.stringify(data, null, 2)}\n`);
    await write(join(partial, "report.html"), html);
    await rename(partial, folder);
  } catch (error) {
    await rm(partial, { recursive: true, force: true });
    throw error;
  }
  return folder;
}

/** Only messages written for this report are shown. Others could contain telemetry or internal IDs (NFR-SEC-01). */
function explain(error) {
  const isSafe = [ReportError, IncompleteDataError, PriceError].some(
    (kind) => error instanceof kind,
  );
  return isSafe ? error.message : `An unexpected error occurred (${error?.name ?? "unknown"}).`;
}

export async function runPricingReportCli(argv, deps = {}) {
  const {
    now = new Date(),
    env = process.env,
    fetch = globalThis.fetch,
    signIn = signInWithGcloud,
    createBigQuery: connect = createBigQuery,
    wait,
    prices,
    log = (line) => console.log(line),
    error: logError = (line) => console.error(line),
    writeFile: write = writeFile,
  } = deps;

  let options;
  let accounts;
  try {
    options = parsePricingArgs(argv, now);
    accounts = await readAccounts(options.accountsFile);
  } catch (error) {
    if (!(error instanceof OptionError)) throw error;
    logError(error.message);
    logError(USAGE_TEXT);
    return 2;
  }
  if (options.help) {
    log(USAGE_TEXT);
    return 0;
  }

  try {
    const input = options.synthetic
      ? syntheticInput()
      : await devInput(options, { now, env, fetch, signIn, connect, wait, prices });
    const data = await createReportData({ ...input, accounts }, now);
    const folder = await writeReport(data, { out: options.out, kind: input.kind, write });
    log(`Pricing report created (${data.label}): ${RATING_TEXT[data.rating.overall]}`);
    log(`  Report: ${join(folder, "report.html")}`);
    log(`  Data:   ${join(folder, "data.json")}`);
    return 0;
  } catch (error) {
    logError(`No report was created. ${explain(error)}`);
    return 1;
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  process.exitCode = await runPricingReportCli(process.argv.slice(2));
}
