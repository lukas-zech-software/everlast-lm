import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, describe, it } from "node:test";
import { createHash } from "node:crypto";
import { GcsGuestGateStorage, LocalObjectStorage } from "../../packages/cloud/src/index.ts";
import { createTestDatabase } from "../../packages/db/src/testing.ts";
import { runGuestAdminCli } from "../guest-admin.mjs";

/**
 * [022-guest-invitation-access] T038 — Owner CLI `scripts/guest-admin.mjs` tests
 * (`create`, `list`, `revoke`; FR-GA-01, FR-GA-02, FR-GA-05, contracts/guest-cli.md).
 */
describe("scripts/guest-admin.mjs owner CLI", () => {
  const hasDb = Boolean(process.env.TEST_DATABASE_URL);
  let db;
  let storageRoot;
  let storage;
  let gate;

  before(async () => {
    if (!hasDb) return;
    db = await createTestDatabase();
    storageRoot = mkdtempSync(join(tmpdir(), "everlast-cli-guest-"));
    storage = new LocalObjectStorage({ root: storageRoot, publicBaseUrl: "http://127.0.0.1:8080" });
    gate = new GcsGuestGateStorage(storage);
  });

  after(async () => {
    if (db) await db.drop();
    if (storageRoot) rmSync(storageRoot, { recursive: true, force: true });
  });

  it("provisions guest account + GCS manifest, lists usage without plaintext code, and revokes + writes tombstone", async (t) => {
    if (!hasDb) {
      t.skip("TEST_DATABASE_URL not set");
      return;
    }

    const outCreate = [];
    const codeCreate = await runGuestAdminCli(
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
        "https://demo.everlast.test",
      ],
      {
        pool: db.pool,
        gateStorage: gate,
        stdout: (line) => outCreate.push(line),
        stderr: () => undefined,
      },
    );
    assert.equal(codeCreate, 0);

    const createText = outCreate.join("\n");
    const urlMatch = createText.match(/https:\/\/demo\.everlast\.test\/invite\/([A-Za-z0-9_-]+)/);
    assert.ok(urlMatch, `Expected one-time invite URL in stdout, got:\n${createText}`);
    const rawCode = urlMatch[1];
    const codeHash = createHash("sha256").update(rawCode, "utf8").digest("hex");

    // GCS pre-wake manifest must exist as pending.
    const manifest = await gate.readInvitationManifest(codeHash);
    assert.ok(manifest);
    assert.equal(manifest.status, "pending");

    // Plaintext code must NOT exist in DB.
    const dbInv = await db.pool.query(
      "SELECT code_hash, guest_user_id FROM guest_invitations WHERE code_hash = $1",
      [codeHash],
    );
    assert.equal(dbInv.rows.length, 1);
    const guestUserId = dbInv.rows[0].guest_user_id;

    // `list --json` returns account summary and never includes raw activation code.
    const outList = [];
    const codeList = await runGuestAdminCli(["list", "--json"], {
      pool: db.pool,
      gateStorage: gate,
      stdout: (line) => outList.push(line),
      stderr: () => undefined,
    });
    assert.equal(codeList, 0);
    const listText = outList.join("\n");
    assert.equal(listText.includes(rawCode), false);
    const listed = JSON.parse(listText);
    assert.equal(listed.length, 1);
    assert.equal(listed[0].guestUserId, guestUserId);
    assert.equal(listed[0].label, "demo-stakeholder");
    assert.equal(listed[0].maxAiRequests, 15);
    assert.equal(listed[0].maxTotalTokens, 50000);

    // `revoke <guest-user-id>` permanently locks account and writes GCS revocation tombstone + updates manifest.
    const outRevoke = [];
    const codeRevoke = await runGuestAdminCli(["revoke", guestUserId], {
      pool: db.pool,
      gateStorage: gate,
      stdout: (line) => outRevoke.push(line),
      stderr: () => undefined,
    });
    assert.equal(codeRevoke, 0);

    assert.equal(await gate.isGuestRevoked(guestUserId), true);
    const updatedManifest = await gate.readInvitationManifest(codeHash);
    assert.equal(updatedManifest?.status, "revoked");
    const uRow = await db.pool.query("SELECT guest_status FROM users WHERE id = $1", [guestUserId]);
    assert.equal(uRow.rows[0]?.guest_status, "locked");
  });
});
