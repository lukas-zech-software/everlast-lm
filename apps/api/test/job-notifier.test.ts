import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { captureLogLines } from "@everlast-lm/testkit/telemetry";
import { createJobNotifierFromEnv } from "../src/cloud/job-notifier.ts";

/**
 * [020-active-learning-cutover] T031a — worker wake-up of the split deployment (FR-SI-01, FR-PL-01, D26), ported from
 * v4.0-legacy `apps/api/src/server.ts` `createJobNotifier` (DEV-08). The worker scales to zero, so without a wake-up
 * an accepted upload would stay in Processing.
 */

const CLOUD = {
  K_SERVICE: "everlast-dev-api",
  GCP_PROJECT_ID: "everlast-test",
  WORKER_INTERNAL_URL: "https://worker.example.test",
  CLOUD_TASKS_INGESTION_QUEUE: "ingestion",
  CLOUD_TASKS_LOCATION: "europe-west1",
  CLOUD_TASKS_INVOKER_SA_EMAIL: "tasks@everlast-test.iam.gserviceaccount.com",
};

const deps = () => ({
  request: vi.fn(() => Promise.resolve()),
  fetchFn: vi.fn(() => Promise.resolve(new Response())),
});

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("job notifier (FR-SI-01, FR-PL-01)", () => {
  it("does nothing outside Cloud Run without a worker URL", async () => {
    const d = deps();
    createJobNotifierFromEnv({}, d)();
    await vi.runAllTimersAsync();
    expect(d.request).not.toHaveBeenCalled();
    expect(d.fetchFn).not.toHaveBeenCalled();
  });

  it("enqueues one coalesced Cloud Tasks drain task with an OIDC token on Cloud Run", async () => {
    const d = deps();
    const notify = createJobNotifierFromEnv(CLOUD, d);
    notify();
    notify();
    await vi.runAllTimersAsync();
    expect(d.request).toHaveBeenCalledTimes(1);
    expect(d.request).toHaveBeenCalledWith({
      url: "https://cloudtasks.googleapis.com/v2/projects/everlast-test/locations/europe-west1/queues/ingestion/tasks",
      method: "POST",
      data: {
        task: {
          httpRequest: {
            httpMethod: "POST",
            url: "https://worker.example.test/tasks/drain",
            oidcToken: {
              serviceAccountEmail: CLOUD.CLOUD_TASKS_INVOKER_SA_EMAIL,
              audience: CLOUD.WORKER_INTERNAL_URL,
            },
          },
        },
      },
    });
    notify();
    await vi.runAllTimersAsync();
    expect(d.request).toHaveBeenCalledTimes(2);
  });

  it.each(["WORKER_INTERNAL_URL", "CLOUD_TASKS_INGESTION_QUEUE", "CLOUD_TASKS_INVOKER_SA_EMAIL"])(
    "stops startup on Cloud Run without %s, so ingestion cannot stall silently",
    (name) => {
      expect(() => createJobNotifierFromEnv({ ...CLOUD, [name]: "" }, deps())).toThrow(name);
    },
  );

  it("calls a local worker directly", async () => {
    const d = deps();
    createJobNotifierFromEnv({ WORKER_URL: "http://127.0.0.1:8081" }, d)();
    await vi.runAllTimersAsync();
    expect(d.fetchFn).toHaveBeenCalledWith(new URL("http://127.0.0.1:8081/tasks/drain"), {
      method: "POST",
      headers: { "x-everlast-dev-worker": "1" },
    });
  });

  it("logs a failed wake-up without failing the request; the outbox keeps the job", async () => {
    const logs = captureLogLines();
    try {
      const d = { ...deps(), request: vi.fn(() => Promise.reject(new Error("queue down"))) };
      createJobNotifierFromEnv(CLOUD, d)();
      await vi.runAllTimersAsync();
    } finally {
      logs.restore();
    }
    expect(
      logs
        .entries()
        .some((e) => e.severity === "WARNING" && String(e.message).includes("queue down")),
    ).toBe(true);
  });
});
