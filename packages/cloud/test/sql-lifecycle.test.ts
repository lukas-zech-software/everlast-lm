import { describe, expect, it } from "vitest";
import { CloudSqlAdminController } from "../src/sql-lifecycle.ts";

/**
 * [022-guest-invitation-access] T016 — SqlInstanceController / CloudSqlAdminController tests (FR-GA-04, D31).
 */
describe("CloudSqlAdminController (FR-GA-04, D31)", () => {
  it("inspects state, patches activationPolicy=ALWAYS idempotently, and pauses with NEVER", async () => {
    const calls: Array<{ url: string; method: string; body?: unknown }> = [];
    let state: { state: string; activationPolicy: "ALWAYS" | "NEVER" } = {
      state: "RUNNABLE",
      activationPolicy: "NEVER",
    };

    const controller = new CloudSqlAdminController({
      projectId: "proj-test",
      instanceName: "everlast-dev-pg",
      request: (req) => {
        calls.push({ url: req.url, method: req.method, body: req.data });
        if (req.method === "GET") {
          return Promise.resolve({
            state: state.state,
            settings: { activationPolicy: state.activationPolicy },
          });
        }
        const patch = req.data as { settings?: { activationPolicy?: "ALWAYS" | "NEVER" } };
        if (patch.settings?.activationPolicy) {
          state = { state: "PENDING_UPDATE", activationPolicy: patch.settings.activationPolicy };
        }
        return Promise.resolve({
          state: state.state,
          settings: { activationPolicy: state.activationPolicy },
        });
      },
    });

    expect(await controller.getState()).toBe("paused");
    expect(await controller.ensureStarted()).toBe("starting");
    expect(calls.filter((c) => c.method === "PATCH")).toHaveLength(1);

    // Second call while PENDING_UPDATE must NOT send a duplicate PATCH.
    expect(await controller.ensureStarted()).toBe("starting");
    expect(calls.filter((c) => c.method === "PATCH")).toHaveLength(1);

    // Transition to RUNNABLE + ALWAYS -> ready
    state = { state: "RUNNABLE", activationPolicy: "ALWAYS" };
    expect(await controller.getState()).toBe("ready");
    expect(await controller.ensureStarted()).toBe("ready");

    // Pause patches activationPolicy = NEVER
    await controller.pause();
    const patches = calls.filter((c) => c.method === "PATCH");
    expect(patches).toHaveLength(2);
    expect(patches[1]?.body).toEqual({ settings: { activationPolicy: "NEVER" } });
  });
});
