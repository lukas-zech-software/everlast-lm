import type { ObjectStorage } from "./storage.ts";

/**
 * Private `guest-gate/` GCS metadata store (FR-GA-04, D3, D4, D31).
 * Enables pre-wake validation of invitation codes, revocation checks, and idle activity watermarks
 * without opening a PostgreSQL connection while Cloud SQL is paused.
 */

export interface PreWakeInvitationManifest {
  schema_version: 1;
  invitation_id: string;
  guest_user_id: string;
  status: "pending" | "redeemed" | "revoked" | "expired";
  invite_expires_at: string;
}

export interface GuestRevocationTombstone {
  schema_version: 1;
  guest_user_id: string;
  revoked_at: string;
  reason: "expired" | "revoked";
}

export interface ActivityWatermark {
  schema_version: 1;
  last_activity_at: string;
}

export interface GuestGateStorage {
  putInvitationManifest: (input: {
    codeHash: string;
    invitationId: string;
    guestUserId: string;
    inviteExpiresAt: Date;
  }) => Promise<void>;
  readInvitationManifest: (codeHash: string) => Promise<PreWakeInvitationManifest | null>;
  markInvitationManifestStatus: (
    codeHash: string,
    status: "redeemed" | "revoked" | "expired",
  ) => Promise<void>;
  writeRevocationTombstone: (guestUserId: string, reason: "expired" | "revoked") => Promise<void>;
  isGuestRevoked: (guestUserId: string) => Promise<boolean>;
  touchActivity: () => Promise<void>;
  readLastActivity: () => Promise<Date | null>;
}

const INVITATION_PREFIX = "guest-gate/invitations/";
const REVOKED_PREFIX = "guest-gate/revoked/";
const ACTIVITY_OBJECT = "guest-gate/activity/last-active.json";

function invitationObject(codeHash: string): string {
  return `${INVITATION_PREFIX}${codeHash}.json`;
}

function revokedObject(guestUserId: string): string {
  return `${REVOKED_PREFIX}${guestUserId}.json`;
}

export class GcsGuestGateStorage implements GuestGateStorage {
  private readonly storage: ObjectStorage;
  private readonly now: () => Date;
  private readonly activityThrottleMs: number;
  private lastTouchedMs = 0;

  constructor(
    storage: ObjectStorage,
    options: { now?: (() => Date) | undefined; activityThrottleMs?: number | undefined } = {},
  ) {
    this.storage = storage;
    this.now = options.now ?? (() => new Date());
    this.activityThrottleMs = options.activityThrottleMs ?? 60_000;
  }

  async putInvitationManifest(input: {
    codeHash: string;
    invitationId: string;
    guestUserId: string;
    inviteExpiresAt: Date;
  }): Promise<void> {
    const payload: PreWakeInvitationManifest = {
      schema_version: 1,
      invitation_id: input.invitationId,
      guest_user_id: input.guestUserId,
      status: "pending",
      invite_expires_at: input.inviteExpiresAt.toISOString(),
    };
    await this.storage.write(
      invitationObject(input.codeHash),
      Buffer.from(JSON.stringify(payload), "utf8"),
      "application/json",
    );
  }

  async readInvitationManifest(codeHash: string): Promise<PreWakeInvitationManifest | null> {
    if (!/^[0-9a-f]{64}$/.test(codeHash)) return null;
    try {
      const buf = await this.storage.read(invitationObject(codeHash));
      const parsed = JSON.parse(buf.toString("utf8")) as Partial<PreWakeInvitationManifest>;
      if (
        parsed.schema_version !== 1 ||
        typeof parsed.invitation_id !== "string" ||
        typeof parsed.guest_user_id !== "string" ||
        typeof parsed.invite_expires_at !== "string" ||
        (parsed.status !== "pending" &&
          parsed.status !== "redeemed" &&
          parsed.status !== "revoked" &&
          parsed.status !== "expired")
      ) {
        return null;
      }
      return parsed as PreWakeInvitationManifest;
    } catch {
      return null;
    }
  }

  async markInvitationManifestStatus(
    codeHash: string,
    status: "redeemed" | "revoked" | "expired",
  ): Promise<void> {
    const existing = await this.readInvitationManifest(codeHash);
    if (!existing) return;
    const updated: PreWakeInvitationManifest = { ...existing, status };
    await this.storage.write(
      invitationObject(codeHash),
      Buffer.from(JSON.stringify(updated), "utf8"),
      "application/json",
    );
  }

  async writeRevocationTombstone(
    guestUserId: string,
    reason: "expired" | "revoked",
  ): Promise<void> {
    const payload: GuestRevocationTombstone = {
      schema_version: 1,
      guest_user_id: guestUserId,
      revoked_at: this.now().toISOString(),
      reason,
    };
    await this.storage.write(
      revokedObject(guestUserId),
      Buffer.from(JSON.stringify(payload), "utf8"),
      "application/json",
    );
  }

  async isGuestRevoked(guestUserId: string): Promise<boolean> {
    const meta = await this.storage.stat(revokedObject(guestUserId));
    return meta !== null;
  }

  async touchActivity(): Promise<void> {
    const current = this.now();
    const ms = current.getTime();
    if (this.lastTouchedMs > 0 && ms - this.lastTouchedMs < this.activityThrottleMs) {
      return;
    }
    this.lastTouchedMs = ms;
    const payload: ActivityWatermark = {
      schema_version: 1,
      last_activity_at: current.toISOString(),
    };
    await this.storage.write(
      ACTIVITY_OBJECT,
      Buffer.from(JSON.stringify(payload), "utf8"),
      "application/json",
    );
  }

  async readLastActivity(): Promise<Date | null> {
    try {
      const buf = await this.storage.read(ACTIVITY_OBJECT);
      const parsed = JSON.parse(buf.toString("utf8")) as Partial<ActivityWatermark>;
      if (parsed.schema_version !== 1 || typeof parsed.last_activity_at !== "string") return null;
      const d = new Date(parsed.last_activity_at);
      return Number.isNaN(d.getTime()) ? null : d;
    } catch {
      return null;
    }
  }
}
