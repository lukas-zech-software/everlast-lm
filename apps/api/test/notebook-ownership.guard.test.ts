import { randomUUID } from "node:crypto";
import type { ExecutionContext } from "@nestjs/common";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ErrorEnvelopeSchema } from "@everlast-lm/contracts";
import { createDatabase, createNotebook, type Database } from "@everlast-lm/db";
import { attachUser } from "../src/common/current-user.decorator.ts";
import { NotebookOwnershipGuard } from "../src/notebooks/notebook-ownership.guard.ts";
import { readJson, startTestApi, type TestApi } from "./support.ts";

/** specs/016 T046 — notebook ownership before pipes, bodies and storage (FR-010, FR-WM-04, SC-003). */

let api: TestApi;
let aliceNotebook: string;

async function userIdOf(user: string): Promise<string> {
  const res = await api.fetch("/__test/whoami", { as: user });
  return (await readJson<{ user_id: string }>(res)).user_id;
}

beforeAll(async () => {
  api = await startTestApi({ testRoutes: true });
  const alice = await userIdOf("alice");
  await userIdOf("bob");
  aliceNotebook = (await createNotebook(createDatabase(api.db.pool), alice, { title: "Alice" }))
    .notebook.id;
});

afterAll(async () => {
  await api.close();
});

async function expectError(res: Response, status: number, code: string): Promise<void> {
  expect(res.status).toBe(status);
  expect(ErrorEnvelopeSchema.parse(await res.json()).error.code).toBe(code);
}

describe("FR-010: guard outcomes over HTTP", () => {
  const echo = (id: string, as: string, json: unknown) =>
    api.fetch(`/__test/notebooks/${id}/echo`, { method: "PATCH", as, json });

  it("lets the owner through", async () => {
    const res = await echo(aliceNotebook, "alice", { title: "Fine" });
    expect(res.status).toBe(200);
  });

  it("answers 404 NotebookNotFound for malformed and unknown IDs", async () => {
    await expectError(await echo("not-a-uuid", "alice", { title: "x" }), 404, "NotebookNotFound");
    await expectError(await echo(randomUUID(), "alice", { title: "x" }), 404, "NotebookNotFound");
  });

  it("answers 403 Forbidden for another owner's notebook, even with an invalid body", async () => {
    await expectError(await echo(aliceNotebook, "bob", { title: "x" }), 403, "Forbidden");
    await expectError(await echo(aliceNotebook, "bob", { title: "", extra: 1 }), 403, "Forbidden");
    await expectError(
      await echo(aliceNotebook, "alice", { title: "", extra: 1 }),
      422,
      "ValidationFailed",
    );
  });
});

describe("FR-010: a malformed ID never reaches the repository", () => {
  it("rejects before any database call", async () => {
    const calls: string[] = [];
    const database = new Proxy(
      {},
      {
        get(_target, property) {
          calls.push(String(property));
          throw new Error("database must not be used");
        },
      },
    ) as Database;
    const guard = new NotebookOwnershipGuard(database);
    const req = { params: { notebookId: "../etc/passwd" } } as never;
    attachUser(req, { userId: randomUUID(), issuer: "i", subject: "s" });
    const context = {
      switchToHttp: () => ({ getRequest: () => req }),
    } as unknown as ExecutionContext;
    await expect(guard.canActivate(context)).rejects.toMatchObject({
      code: "NotebookNotFound",
      status: 404,
    });
    expect(calls).toEqual([]);
  });
});
