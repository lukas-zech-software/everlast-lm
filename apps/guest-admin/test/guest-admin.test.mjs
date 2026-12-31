import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { GcsGuestGateStorage, LocalObjectStorage } from "@everlast-lm/cloud";
import { createTestDatabase } from "@everlast-lm/db/testing";

const entry = new URL("../src/main.ts", import.meta.url);
const legacyEntry = new URL("../../../scripts/guest-admin.mjs", import.meta.url);

function run(args, env = {}, target = entry) {
  const result = spawnSync(process.execPath, [fileURLToPath(target), ...args], {
    env,
    encoding: "utf8",
    timeout: 15_000,
  });
  assert.ifError(result.error);
  return result;
}

// [022-guest-invitation-access] FR-GA-01, FR-GA-02, FR-GA-05, CC-09.
it("serves help and rejects invalid commands without database or cloud configuration", () => {
  for (const target of [entry, legacyEntry]) {
    const help = run(["--help"], { NODE_ENV: "production" }, target);
    assert.equal(help.status, 0, help.stderr);
    assert.match(help.stdout, /create.*\n.*list.*\n.*revoke/);
    assert.equal(help.stderr, "");
  }

  const invalid = run(["create", "--hours", "0"], { NODE_ENV: "production" });
  assert.equal(invalid.status, 1);
  assert.match(invalid.stderr, /--hours must be a positive integer/);
  assert.equal(invalid.stdout, "");
});

describe("guest-admin standalone process with PostgreSQL and local object storage", () => {
  let db;
  let storageRoot;
  let gate;
  let env;

  before(async () => {
    db = await createTestDatabase();
    storageRoot = mkdtempSync(join(tmpdir(), "everlast-cli-guest-"));
    gate = new GcsGuestGateStorage(
      new LocalObjectStorage({ root: storageRoot, publicBaseUrl: "http://127.0.0.1:8080" }),
    );
    env = { DATABASE_URL: db.url, LOCAL_STORAGE_DIR: storageRoot };
  });

  after(async () => {
    if (db) await db.drop();
    if (storageRoot) rmSync(storageRoot, { recursive: true, force: true });
  });

  it("creates an invitation, lists usage without the raw code, and repairs storage on revocation retry", async () => {
    const create = run(
      [
        "create",
        "--label",
        "demo-stakeholder",
        "--hours",
        "12",
        "--max-requests",
        "15",
        "--max-tokens",
        "50000",
        "--web-origin",
        "https://demo.everlast.test/",
      ],
      env,
      legacyEntry,
    );
    assert.equal(create.status, 0, create.stderr);
    const rawCode = create.stdout.match(
      /One-Time URL: +https:\/\/demo\.everlast\.test\/invite\/([A-Za-z0-9_-]+)/,
    )?.[1];
    assert.ok(rawCode, "The CLI must print the one-time URL");
    assert.equal(create.stdout.split(rawCode).length, 2);
    const codeHash = createHash("sha256").update(rawCode, "utf8").digest("hex");
    const manifest = await gate.readInvitationManifest(codeHash);
    assert.equal(manifest?.status, "pending");
    const guestUserId = manifest.guest_user_id;

    const list = run(["list", "--status", "provisioned", "--json"], env);
    assert.equal(list.status, 0, list.stderr);
    assert.equal(list.stdout.includes(rawCode), false);
    const [guest] = JSON.parse(list.stdout);
    assert.equal(guest.guestUserId, guestUserId);
    assert.equal(guest.label, "demo-stakeholder");
    assert.equal(guest.sessionDurationHours, 12);
    assert.equal(guest.maxAiRequests, 15);
    assert.equal(guest.maxTotalTokens, 50000);
    assert.equal(guest.codeHash, codeHash);
    const table = run(["list"], env);
    assert.equal(table.status, 0, table.stderr);
    assert.match(table.stdout, /demo-stakeholder.*req=0\/15.*tok=0\/50000/);

    const blockedRoot = join(storageRoot, "storage-unavailable");
    writeFileSync(blockedRoot, "");
    const failed = run(["revoke", guestUserId], { ...env, LOCAL_STORAGE_DIR: blockedRoot });
    assert.equal(failed.status, 1);
    assert.equal(failed.stdout, "");
    assert.equal(await gate.isGuestRevoked(guestUserId), false);

    const retry = run(["revoke", guestUserId], env);
    assert.equal(retry.status, 0, retry.stderr);
    assert.match(retry.stdout, /already locked/);
    assert.equal(await gate.isGuestRevoked(guestUserId), true);
    assert.equal((await gate.readInvitationManifest(codeHash))?.status, "revoked");
  });

  it("locks a provisioned account when publishing the manifest fails and prints no invitation", async () => {
    const blockedRoot = join(storageRoot, "publish-unavailable");
    writeFileSync(blockedRoot, "");
    const failed = run(["create", "--label", "failed-publication"], {
      ...env,
      LOCAL_STORAGE_DIR: blockedRoot,
    });
    assert.equal(failed.status, 1);
    assert.equal(failed.stdout, "");
    assert.doesNotMatch(failed.stderr, /\/invite\//);

    const list = run(["list", "--status", "locked", "--json"], env);
    assert.equal(list.status, 0, list.stderr);
    const failedGuest = JSON.parse(list.stdout).find(
      (guest) => guest.label === "failed-publication",
    );
    assert.equal(failedGuest?.guestStatus, "locked");
    assert.equal(failedGuest.invitationStatus, "revoked");
  });

  // [022-guest-invitation-access] FR-GA-01, FR-GA-02, D32: the CLI never changes the schema.
  describe("with pending migrations", () => {
    const commands = [["create"], ["list"], ["revoke", "00000000-0000-4000-8000-000000000000"]];
    let pendingDb;

    before(async () => {
      pendingDb = await createTestDatabase();
    });

    after(async () => {
      if (pendingDb) await pendingDb.drop();
    });

    function assertRefused(pattern) {
      for (const command of commands) {
        const result = run(command, { ...env, DATABASE_URL: pendingDb.url });
        assert.equal(result.status, 1, `${command[0]} must fail`);
        assert.equal(result.stdout, "");
        assert.match(result.stderr, pattern);
      }
    }

    it("refuses every command when one migration is missing and leaves it unapplied", async () => {
      const removed = await pendingDb.pool.query(
        "DELETE FROM schema_migrations WHERE version = '0002_guest_access.sql'",
      );
      assert.equal(removed.rowCount, 1);
      assertRefused(/pending migrations: 0002_guest_access\.sql\./);
      const { rows } = await pendingDb.pool.query("SELECT version FROM schema_migrations");
      assert.equal(
        rows.some(({ version }) => version === "0002_guest_access.sql"),
        false,
      );
      const guests = await pendingDb.pool.query("SELECT 1 FROM guest_invitations");
      assert.equal(guests.rowCount, 0);
    });

    it("refuses every command on an empty database and creates no tables", async () => {
      await pendingDb.pool.query("DROP SCHEMA public CASCADE; CREATE SCHEMA public");
      assertRefused(
        /pending migrations: 0001_baseline\.sql, 0002_guest_access\.sql, 0003_drop_unused_vector_index\.sql, 0004_fair_guest_allowance\.sql\./,
      );
      const { rows } = await pendingDb.pool.query(
        "SELECT tablename FROM pg_tables WHERE schemaname = 'public'",
      );
      assert.deepEqual(rows, []);
    });
  });
});
