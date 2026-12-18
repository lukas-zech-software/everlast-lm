import type { INestApplication } from "@nestjs/common";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { ErrorEnvelopeSchema, ReadinessResponseSchema } from "@everlast-lm/contracts";
import { getAvailableMigrations, type Pool } from "@everlast-lm/db";
import { createTestDatabase, type TestDatabase } from "@everlast-lm/db/testing";
import { createApp, startListening } from "../src/bootstrap.ts";
import { loadApiConfig } from "../src/config/api-config.ts";
import { PG_POOL } from "../src/database/database.module.ts";
import { LifecycleService, type RestartSweep } from "../src/lifecycle/lifecycle.service.ts";

/**
 * specs/016 T030 — backend lifecycle (FR-014, D16, FR-PL-01): migrate → restart sweeps → listen → ready → drain.
 */

let testDb: TestDatabase;

beforeAll(async () => {
  testDb = await createTestDatabase();
  // The app migrates its own database: start from an empty schema to prove the order.
  await testDb.pool.query("DROP SCHEMA public CASCADE; CREATE SCHEMA public");
});

afterAll(async () => {
  await testDb.drop();
});

describe("FR-014 / D16: start-up order and readiness", () => {
  const order: string[] = [];
  let app: INestApplication;
  let pool: Pool;
  let base: string;

  const sweep = (name: string): RestartSweep => ({
    name,
    async run() {
      const applied = await testDb.pool.query<{ n: number }>(
        "SELECT count(*)::int AS n FROM schema_migrations",
      );
      order.push(`${name}:migrations=${String(applied.rows[0]?.n)}`);
      await new Promise((resolve) => setTimeout(resolve, 20));
      order.push(`${name}:done`);
    },
  });

  beforeAll(async () => {
    app = await createApp(loadApiConfig({ AUTH_MODE: "local" }), {
      databaseUrl: testDb.url,
      logger: false,
      overrides: { restartSweeps: [sweep("first"), sweep("second")] },
    });
    order.push("initialised");
    pool = app.get<Pool>(PG_POOL);
  });

  afterAll(async () => {
    await app.close();
  });

  it("applies every migration before the first sweep and finishes all sweeps before listen is possible", () => {
    const total = getAvailableMigrations().length;
    expect(order).toEqual([
      `first:migrations=${total}`,
      "first:done",
      `second:migrations=${total}`,
      "second:done",
      "initialised",
    ]);
  });

  it("/readyz is 503 ServiceUnavailable until listening, 200 after, 503 again once shutdown starts", async () => {
    await app.listen(0, "127.0.0.1");
    base = await app.getUrl();
    const before = await fetch(`${base}/readyz`);
    expect(before.status).toBe(503);
    expect(ErrorEnvelopeSchema.parse(await before.json()).error.code).toBe("ServiceUnavailable");

    app.get(LifecycleService).markReady();
    const ready = await fetch(`${base}/readyz`);
    expect(ready.status).toBe(200);
    expect(ReadinessResponseSchema.parse(await ready.json())).toEqual({ status: "ready" });

    const databaseQuery = vi
      .spyOn(pool, "query")
      .mockRejectedValueOnce(new Error("Database unavailable"));
    const unavailable = await fetch(`${base}/readyz`);
    expect(unavailable.status).toBe(503);
    expect(ErrorEnvelopeSchema.parse(await unavailable.json()).error.code).toBe(
      "ServiceUnavailable",
    );
    databaseQuery.mockRestore();

    app.get(LifecycleService).beforeApplicationShutdown();
    const draining = await fetch(`${base}/readyz`);
    expect(draining.status).toBe(503);
  });

  it("/healthz is always 200", async () => {
    const res = await fetch(`${base}/healthz`);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ status: "ok" });
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(res.headers.get("x-content-type-options")).toBe("nosniff");
    expect(res.headers.get("x-frame-options")).toBe("DENY");
    expect(res.headers.get("referrer-policy")).toBe("no-referrer");
    expect(res.headers.get("etag")).toBeNull();
    expect(res.headers.get("x-powered-by")).toBeNull();
  });

  it("shutdown closes the pool", async () => {
    expect(pool.ended).toBe(false);
    await app.close();
    expect(pool.ended).toBe(true);
  });
});

describe("FR-014: startListening marks the app ready only after listen", () => {
  it("is not ready before and ready after listening", async () => {
    const app = await createApp(loadApiConfig({ AUTH_MODE: "local" }), {
      databaseUrl: testDb.url,
      logger: false,
    });
    try {
      expect(app.get(LifecycleService).isReady()).toBe(false);
      await startListening(app, 0, "127.0.0.1");
      expect(app.get(LifecycleService).isReady()).toBe(true);
      const res = await fetch(`${await app.getUrl()}/readyz`);
      expect(res.status).toBe(200);
    } finally {
      await app.close();
    }
  });
});
