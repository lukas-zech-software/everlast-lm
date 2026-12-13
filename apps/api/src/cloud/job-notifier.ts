import { GoogleAuth } from "google-auth-library";
import type { JobNotifier } from "./tokens.ts";

/**
 * Worker wake-up for the durable job outbox (FR-SI-01, FR-PL-01, D26). On Cloud Run the backend enqueues a Cloud Tasks
 * HTTP task with an OIDC token for the internal worker, which scales to zero; locally it calls the worker directly.
 * Notifications are coalesced; losing one is safe because the outbox is durable and every later wake-up drains it.
 */

export interface JobNotifierDeps {
  request: (options: { url: string; method: "POST"; data: object }) => Promise<unknown>;
  fetchFn: (url: URL, init: RequestInit) => Promise<unknown>;
}

function defaultDeps(): JobNotifierDeps {
  const auth = new GoogleAuth({ scopes: ["https://www.googleapis.com/auth/cloud-platform"] });
  return {
    request: async (options) => (await auth.getClient()).request(options),
    fetchFn: (url, init) => fetch(url, init),
  };
}

/** A missing setting on Cloud Run stops startup: ingestion would otherwise stall silently. */
function required(env: NodeJS.ProcessEnv, name: string): string {
  const value = env[name];
  if (!value) throw new Error(`${name} must be set on Cloud Run (FR-SI-01)`);
  return value;
}

function cloudTaskSender(env: NodeJS.ProcessEnv, deps: JobNotifierDeps): () => Promise<unknown> {
  const workerUrl = required(env, "WORKER_INTERNAL_URL");
  const queue = required(env, "CLOUD_TASKS_INGESTION_QUEUE");
  const serviceAccountEmail = required(env, "CLOUD_TASKS_INVOKER_SA_EMAIL");
  const project = env.GCP_PROJECT_ID ?? required(env, "GOOGLE_CLOUD_PROJECT");
  const location = env.CLOUD_TASKS_LOCATION ?? env.GCP_REGION ?? "europe-west4";
  const task = {
    httpRequest: {
      httpMethod: "POST",
      url: new URL("/tasks/drain", workerUrl).toString(),
      oidcToken: { serviceAccountEmail, audience: workerUrl },
    },
  };
  return () =>
    deps.request({
      url: `https://cloudtasks.googleapis.com/v2/projects/${project}/locations/${location}/queues/${queue}/tasks`,
      method: "POST",
      data: { task },
    });
}

function localSender(workerUrl: string, deps: JobNotifierDeps): () => Promise<unknown> {
  const target = new URL("/tasks/drain", workerUrl);
  return () => deps.fetchFn(target, { method: "POST", headers: { "x-everlast-dev-worker": "1" } });
}

function coalesced(send: () => Promise<unknown>): JobNotifier {
  let scheduled: ReturnType<typeof setTimeout> | null = null;
  return () => {
    scheduled ??= setTimeout(() => {
      scheduled = null;
      send().catch((err: unknown) => {
        const reason = err instanceof Error ? err.message : String(err);
        console.warn(
          JSON.stringify({ severity: "WARNING", message: `worker notify failed: ${reason}` }),
        );
      });
    }, 50);
  };
}

export function createJobNotifierFromEnv(
  env: NodeJS.ProcessEnv = process.env,
  deps: JobNotifierDeps = defaultDeps(),
): JobNotifier {
  if (env.K_SERVICE) return coalesced(cloudTaskSender(env, deps));
  return env.WORKER_URL ? coalesced(localSender(env.WORKER_URL, deps)) : () => undefined;
}
