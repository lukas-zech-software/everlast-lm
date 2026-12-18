import { createHash, randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  consumeOAuthStartTicket,
  createDatabase,
  createDelegatedConnection,
  createOAuthStartTicket,
  ensureUser,
  listDelegatedConnectionsForUser,
} from "../src/index.ts";
import { createTestDatabase, type TestDatabase } from "../src/testing.ts";

/**
 * [019-multimodal-analytics] T006 — Kysely OAuth start-ticket & delegated connection tests (FR-SI-01, D11, FR-PL-03).
 */

describe("oauth_start_tickets & delegated connection repository", () => {
  let tdb: TestDatabase;

  beforeAll(async () => {
    tdb = await createTestDatabase();
  });

  afterAll(async () => {
    await tdb.drop();
  });

  it("issues and consumes a start ticket exactly once and rejects expired tickets", async () => {
    const db = createDatabase(tdb.pool);
    const user = await ensureUser(db, {
      issuer: "https://local.test",
      subject: `sub-${randomUUID()}`,
      email: "drive-owner@example.com",
    });

    const rawTicket = `ticket-${randomUUID()}`;
    const ticketHash = createHash("sha256").update(rawTicket).digest("hex");
    await createOAuthStartTicket(db, {
      ticketHash,
      userId: user.id,
      returnTo: "/notebook/123",
      ttlSeconds: 300,
    });

    const first = await consumeOAuthStartTicket(db, ticketHash);
    expect(first).toEqual({ userId: user.id, returnTo: "/notebook/123" });

    // Replay is rejected
    expect(await consumeOAuthStartTicket(db, ticketHash)).toBeNull();

    // Expired ticket is rejected
    const expiredHash = createHash("sha256").update(`expired-${randomUUID()}`).digest("hex");
    await createOAuthStartTicket(db, {
      ticketHash: expiredHash,
      userId: user.id,
      returnTo: "/",
      ttlSeconds: -10,
    });
    expect(await consumeOAuthStartTicket(db, expiredHash)).toBeNull();
  });

  it("lists active delegated connections as contract DTOs without secret refs", async () => {
    const db = createDatabase(tdb.pool);
    const user = await ensureUser(db, {
      issuer: "https://local.test",
      subject: `sub-${randomUUID()}`,
      email: "drive-dto@example.com",
    });
    const created = await createDelegatedConnection(tdb.pool, {
      userId: user.id,
      secretRef: "projects/test/secrets/token-1/versions/1",
      scopes: ["https://www.googleapis.com/auth/drive.readonly"],
      accountLabel: "owner@corp.example",
    });

    const dtos = await listDelegatedConnectionsForUser(db, user.id);
    expect(dtos).toHaveLength(1);
    expect(dtos[0]).toMatchObject({
      id: created.id,
      provider: "google",
      account_label: "owner@corp.example",
      scopes: ["https://www.googleapis.com/auth/drive.readonly"],
    });
    expect("secret_ref" in (dtos[0] as Record<string, unknown>)).toBe(false);
  });
});
