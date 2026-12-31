/** Read-only Google Cloud access for `infra:status` and `infra:logs` (D3, D4, NFR-OBS-02..04). */
import { execFileSync } from "node:child_process";
import { parseArgs, stripVTControlCharacters } from "node:util";

export const REGION = "europe-west4";
const ENVIRONMENTS = new Set(["dev", "staging", "prod"]);
const REQUEST_LIMIT_MS = 30_000;

export class UsageError extends Error {}

/** Parses the arguments. Every script has `--env`, `--project`, `--minutes` and `--help`. */
export function parseInfraArgs(argv, { minutes, maxMinutes, options = {} }) {
  let parsed;
  try {
    parsed = parseArgs({
      args: argv,
      allowPositionals: true,
      options: {
        env: { type: "string" },
        project: { type: "string" },
        minutes: { type: "string", default: String(minutes) },
        help: { type: "boolean", short: "h", default: false },
        ...options,
      },
    });
  } catch (error) {
    throw new UsageError(error.message);
  }
  const { values, positionals } = parsed;
  return {
    ...values,
    minutes: wholeNumber("--minutes", values.minutes, maxMinutes),
    positionals,
  };
}

export function wholeNumber(name, text, max) {
  const value = Number(text);
  if (!Number.isInteger(value) || value < 1 || value > max) {
    throw new UsageError(`${name} must be a whole number between 1 and ${max}.`);
  }
  return value;
}

export function checkEnvironment(environment) {
  if (!ENVIRONMENTS.has(environment)) {
    throw new UsageError(`Unknown environment "${environment}". Use dev, staging or prod.`);
  }
  return environment;
}

function gcloud(args) {
  return execFileSync("gcloud", args, {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  }).trim();
}

/** Project and token of the signed-in gcloud user. */
export function connect(project, env = process.env) {
  try {
    const projectId =
      project ||
      env.GCP_PROJECT_ID ||
      env.GOOGLE_CLOUD_PROJECT ||
      gcloud(["config", "get-value", "project"]);
    if (!projectId || projectId === "(unset)") {
      throw new UsageError("No Google Cloud project. Pass --project <id>.");
    }
    const token = env.GOOGLE_OAUTH_ACCESS_TOKEN || gcloud(["auth", "print-access-token"]);
    return { projectId, request: createRequest(token) };
  } catch (error) {
    if (error instanceof UsageError) {
      throw error;
    }
    throw new Error("No access through gcloud. Run `gcloud auth login` first.", { cause: error });
  }
}

/** Fetches JSON. Every failure is thrown, so that no caller can mistake it for a missing resource. */
export function createRequest(token, fetchImpl = fetch) {
  return async (url, { query = {}, body } = {}) => {
    const address = new URL(url);
    for (const [key, value] of Object.entries(query)) {
      for (const item of [value].flat()) {
        address.searchParams.append(key, item);
      }
    }
    const response = await fetchImpl(address, {
      method: body ? "POST" : "GET",
      headers: {
        authorization: `Bearer ${token}`,
        ...(body && { "content-type": "application/json" }),
      },
      body: body && JSON.stringify(body),
      signal: AbortSignal.timeout(REQUEST_LIMIT_MS),
    });
    const text = await response.text();
    if (!response.ok) {
      throw new Error(`${address.hostname}: HTTP ${response.status} ${errorMessage(text)}`.trim());
    }
    return JSON.parse(text || "{}");
  };
}

function errorMessage(text) {
  try {
    return JSON.parse(text).error?.message ?? "";
  } catch {
    return "";
  }
}

/** All items of a paged list. */
export async function listAll(request, url, field, query = {}) {
  const items = [];
  let pageToken = "";
  do {
    const page = await request(url, { query: { ...query, ...(pageToken && { pageToken }) } });
    items.push(...(page[field] ?? []));
    pageToken = page.nextPageToken ?? "";
  } while (pageToken);
  return items;
}

/** Removes colours and control characters: a log line must not be able to control the terminal. */
export const plainText = (value) =>
  stripVTControlCharacters(String(value))
    .replaceAll(/[\p{Cc}\s]+/gu, " ")
    .trim();

export async function runCli(main) {
  try {
    process.exitCode = await main(process.argv.slice(2));
  } catch (error) {
    console.error(`Error: ${plainText(error.message)}`);
    process.exitCode = error instanceof UsageError ? 2 : 1;
  }
}
