#!/usr/bin/env node
/**
 * Recent Cloud Logging entries of all services of one environment (NFR-OBS-02..04, D28).
 * Read-only. Run `pnpm infra:logs --help` for the options.
 */
import { styleText } from "node:util";
import { maskCredentials } from "../packages/telemetry/src/index.ts";
import {
  checkEnvironment,
  connect,
  parseInfraArgs,
  plainText,
  runCli,
  UsageError,
  wholeNumber,
} from "./infra/gcp.mjs";

const USAGE = `Recent logs of all services of one environment, oldest first

Usage: pnpm infra:logs [filter ...] [options]

Filters (default: all; several are combined with OR):
  api, worker, web   One Cloud Run service
  render             The Cloud Run render job
  sql                Cloud SQL (PostgreSQL log)
  tasks              Cloud Tasks queues
  ai                 Gemini, Vertex AI and ADK lines of api and worker

Options:
  --minutes <n>      How far back (default: 5, up to 1440)
  --severity <s>     Lowest severity: DEBUG, INFO, NOTICE, WARNING, ERROR, CRITICAL.
                     Plain text on stdout or stderr often has none and is then left out.
  --limit <n>        Newest entries to show (default: 500, up to 5000)
  --json             All fields, one JSON object per line. The default view shortens long lines.
  --env <name>       dev, staging or prod (default: dev)
  --project <id>     Google Cloud project (default: GCP_PROJECT_ID, then gcloud config)
  --help             Show this help

Known credentials are masked in both views. User content is not: do not publish the output.

Examples:
  pnpm infra:logs
  pnpm infra:logs ai
  pnpm infra:logs api worker --severity WARNING --minutes 30`;

const SEVERITIES = new Set(["DEBUG", "INFO", "NOTICE", "WARNING", "ERROR", "CRITICAL"]);
const PAGE_SIZE = 1000;
const MAX_LINE = 400;

const service = (name) => (env) =>
  `(resource.type="cloud_run_revision" AND resource.labels.service_name="everlast-${env}-${name}")`;

const SOURCES = {
  api: service("api"),
  worker: service("worker"),
  web: service("web"),
  render: (env) =>
    `(resource.type="cloud_run_job" AND resource.labels.job_name="everlast-${env}-render")`,
  sql: (env) =>
    `(resource.type="cloudsql_database" AND resource.labels.database_id:":everlast-${env}-" ` +
    `AND NOT logName:"cloudaudit.googleapis.com")`,
  tasks: (env) =>
    `(resource.type="cloud_tasks_queue" AND resource.labels.queue_id:"everlast-${env}-")`,
};

/** Export errors of the otel-collector and audit entries of a deployment name models too. Those are not AI logs. */
const AI = (env) =>
  `((${SOURCES.api(env)} OR ${SOURCES.worker(env)}) ` +
  `AND NOT labels.container_name="otel-collector" AND NOT logName:"cloudaudit.googleapis.com" ` +
  `AND (textPayload:"[ADK]" OR jsonPayload.model:* OR "gemini" OR "vertex"))`;

export const FILTERS = { ...SOURCES, ai: AI };

export function buildFilter({ filters, env, since, severity }) {
  const unknown = filters.find((name) => !Object.hasOwn(FILTERS, name));
  if (unknown !== undefined) {
    throw new UsageError(
      `Unknown filter "${unknown}". Use one of: ${Object.keys(FILTERS).join(", ")}.`,
    );
  }
  if (severity && !SEVERITIES.has(severity)) {
    throw new UsageError(`Unknown severity. Use one of: ${[...SEVERITIES].join(", ")}.`);
  }
  const names = filters.length > 0 ? filters : Object.keys(SOURCES);
  return [
    `timestamp>="${since.toISOString()}"`,
    `(${names.map((name) => FILTERS[name](env)).join(" OR ")})`,
    ...(severity ? [`severity>=${severity}`] : []),
  ].join(" AND ");
}

/** The newest entries up to the limit, oldest first, and whether there are more. */
export async function readEntries(request, { projectId, filter, limit }) {
  const entries = [];
  let pageToken;
  do {
    const page = await request("https://logging.googleapis.com/v2/entries:list", {
      body: {
        resourceNames: [`projects/${projectId}`],
        filter,
        orderBy: "timestamp desc",
        pageSize: Math.min(PAGE_SIZE, limit + 1 - entries.length),
        ...(pageToken && { pageToken }),
      },
    });
    entries.push(...(page.entries ?? []));
    pageToken = page.nextPageToken;
  } while (pageToken && entries.length <= limit);
  return { entries: entries.slice(0, limit).toReversed(), more: entries.length > limit };
}

function sourceOf({ resource, labels }) {
  const { service_name: app, job_name: job, queue_id: queue } = resource.labels;
  const name = (app ?? job ?? queue ?? "sql").replace(/^everlast-(dev|staging|prod)-/, "");
  return labels?.container_name === "otel-collector" ? `${name}/otel` : name;
}

/** The path of a media file or an invitation is itself an access key. `/_next/static/media/` holds public fonts. */
const KEY_PATH = /(?<!\/static)(\/(?:media|invite)\/)[^\s"\\?#]+/gi;

/** Masks credentials in the complete entry (NFR-SEC-01, FR-GA-01), for the default view and for `--json`. */
export const maskEntry = (entry) =>
  JSON.parse(JSON.stringify(maskCredentials(entry)).replaceAll(KEY_PATH, "$1[masked]"));

const pathOf = (url) => (URL.canParse(url) ? new URL(url).pathname : url.split("?")[0]);

function requestText({ requestMethod, requestUrl = "", status = "-", latency = "0" }) {
  const ms = Math.round(Number.parseFloat(latency) * 1000);
  return `${requestMethod} ${status} ${ms} ms ${pathOf(requestUrl)}`;
}

const TASK_EVENTS = {
  taskCreationLog: "created",
  attemptDispatchLog: "dispatched",
  attemptResponseLog: "answered",
};

function taskText(payload) {
  const key = Object.keys(TASK_EVENTS).find((name) => payload[name]);
  if (!key) {
    return null;
  }
  const { status = "", targetAddress = "" } = payload[key];
  const [method, url = ""] = targetAddress.split(" ");
  return `task ${TASK_EVENTS[key]} ${status} ${method} ${pathOf(url)}`;
}

function payloadText(payload) {
  const { message = "", stack: _stack, "@type": _type, ...rest } = payload;
  const fields = Object.entries(rest).map(
    ([key, value]) => `${key}=${typeof value === "object" ? JSON.stringify(value) : value}`,
  );
  return [message, ...fields].join(" ");
}

/** An audit entry holds the complete configuration and the account. Only the action and its result are shown. */
const auditText = ({ methodName = "", status }) =>
  ["audit", methodName, status?.message].filter(Boolean).join(" ");

function messageOf({ httpRequest, textPayload, protoPayload, jsonPayload = {} }) {
  if (httpRequest) {
    return requestText(httpRequest);
  }
  if (textPayload !== undefined) {
    return textPayload;
  }
  if (protoPayload) {
    return auditText(protoPayload);
  }
  return taskText(jsonPayload) ?? payloadText(jsonPayload);
}

function severityColour(severity) {
  if (["ERROR", "CRITICAL", "ALERT", "EMERGENCY"].includes(severity)) {
    return "red";
  }
  return severity === "WARNING" ? "yellow" : "dim";
}

export function formatEntry(entry) {
  const severity = entry.severity ?? "DEFAULT";
  const text = plainText(messageOf(entry));
  return [
    entry.timestamp.slice(11, 23).replace("Z", "").padEnd(12),
    styleText(severityColour(severity), severity.padEnd(8)),
    plainText(sourceOf(entry)).padEnd(15),
    text.length > MAX_LINE ? `${text.slice(0, MAX_LINE)}…` : text,
  ].join(" ");
}

async function main(argv) {
  const options = parseInfraArgs(argv, {
    minutes: 5,
    maxMinutes: 1440,
    options: {
      severity: { type: "string" },
      limit: { type: "string", default: "500" },
      json: { type: "boolean", default: false },
    },
  });
  if (options.help) {
    console.log(USAGE);
    return 0;
  }
  const limit = wholeNumber("--limit", options.limit, 5000);
  const env = checkEnvironment(options.env ?? "dev");
  const filter = buildFilter({
    filters: options.positionals,
    env,
    since: new Date(Date.now() - options.minutes * 60_000),
    severity: options.severity?.toUpperCase(),
  });
  const { projectId, request } = connect(options.project);
  const { entries, more } = await readEntries(request, { projectId, filter, limit });
  for (const entry of entries.map((item) => maskEntry(item))) {
    console.log(options.json ? JSON.stringify(entry) : formatEntry(entry));
  }
  // On stderr, so that `--json` stays clean for a pipe.
  console.error(
    `${entries.length} entries (${options.positionals.join(", ") || "all"}, ${env}, last ${options.minutes} minutes, UTC)` +
      `${more ? `. Older ones were left out: raise --limit (now ${limit}).` : ""}`,
  );
  return 0;
}

if (import.meta.main) {
  await runCli(main);
}
