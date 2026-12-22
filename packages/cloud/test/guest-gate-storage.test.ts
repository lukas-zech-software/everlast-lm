import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { GcsGuestGateStorage } from "../src/guest-gate-storage.ts";
import { LocalObjectStorage, type ObjectStorage } from "../src/storage.ts";

/**
 * [022-guest-invitation-access] T016 — Pre-wake GCS guest-gate manifest, revocation tombstone & activity watermark
 * (FR-GA-04, D31).
 */
describe("GcsGuestGateStorage (FR-GA-04, D31)", () => {
  let root: string;
  let storage: LocalObjectStorage;

  beforeAll(() => {
    root = mkdtempSync(join(tmpdir(), "everlast-guest-gate-"));
    storage = new LocalObjectStorage({ root, publicBaseUrl: "http://127.0.0.1:8080" });
  });

  afterAll(() => {
    rmSync(root, { recursive: true, force: true });
  });

  it("writes, reads, and marks invitation manifests consumed without plaintext codes", async () => {
    const gate = new GcsGuestGateStorage(storage);
    const hash = "a".repeat(64);
    const expires = new Date("2026-12-28T12:00:00.000Z");

    await gate.putInvitationManifest({
      codeHash: hash,
      invitationId: "00000000-0000-4000-8000-000000000010",
      guestUserId: "00000000-0000-4000-8000-000000000011",
      inviteExpiresAt: expires,
    });
    const manifest = await gate.readInvitationManifest(hash);
    expect(manifest).toEqual({
      schema_version: 1,
      invitation_id: "00000000-0000-4000-8000-000000000010",
      guest_user_id: "00000000-0000-4000-8000-000000000011",
      status: "pending",
      invite_expires_at: expires.toISOString(),
    });

    await gate.markInvitationManifestStatus(hash, "redeemed");
    const updated = await gate.readInvitationManifest(hash);
    expect(updated?.status).toBe("redeemed");
    expect(await gate.readInvitationManifest("b".repeat(64))).toBeNull();
  });

  it("writes and detects revocation tombstones and throttles activity watermark writes", async () => {
    let nowMs = 1_800_000_000_000;
    let writes = 0;
    const countedStorage: ObjectStorage = {
      kind: storage.kind,
      write: async (...args) => {
        writes += 1;
        return storage.write(...args);
      },
      read: (...args) => storage.read(...args),
      stat: (...args) => storage.stat(...args),
      listVersions: (...args) => storage.listVersions(...args),
      deleteVersion: (...args) => storage.deleteVersion(...args),
      createUploadUrl: (...args) => storage.createUploadUrl(...args),
    };
    const gate = new GcsGuestGateStorage(countedStorage, {
      now: () => new Date(nowMs),
      activityThrottleMs: 60_000,
    });

    const uid = "00000000-0000-4000-8000-000000000022";
    expect(await gate.isGuestRevoked(uid)).toBe(false);
    await gate.writeRevocationTombstone(uid, "revoked");
    expect(await gate.isGuestRevoked(uid)).toBe(true);

    const beforeWrites = writes;
    await gate.touchActivity();
    await gate.touchActivity(); // throttled within 60 s
    expect(writes - beforeWrites).toBe(1);
    nowMs += 61_000;
    await gate.touchActivity();
    expect(writes - beforeWrites).toBe(2);
    const last = await gate.readLastActivity();
    expect(last?.getTime()).toBe(nowMs);
  });
});
