import { createHash, randomBytes } from "node:crypto";
import type { GuestStatus } from "@everlast-lm/contracts";
import type { GuestGateStorage } from "@everlast-lm/cloud";
import type {
  GuestAccountListItem,
  LockedGuestInfo,
  ProvisionedGuestInvitation,
  ProvisionGuestInvitationInput,
} from "@everlast-lm/db";

export type CreateInvitation = Omit<ProvisionGuestInvitationInput, "codeHash" | "now">;

export interface GuestAdminRepository {
  provision: (input: ProvisionGuestInvitationInput) => Promise<ProvisionedGuestInvitation>;
  list: (status?: GuestStatus) => Promise<GuestAccountListItem[]>;
  revoke: (guestUserId: string) => Promise<LockedGuestInfo | null>;
}

export type InvitationStore = Pick<
  GuestGateStorage,
  "putInvitationManifest" | "writeRevocationTombstone" | "markInvitationManifestStatus"
>;

type CreatedInvitation = Omit<ProvisionedGuestInvitation, "codeHash"> & { code: string };

/** Coordinates the owner-only PostgreSQL and GCS workflows (FR-GA-01, FR-GA-02, FR-GA-05). */
export class GuestAdminService {
  private readonly repository: GuestAdminRepository;
  private readonly storage: () => InvitationStore;

  constructor(repository: GuestAdminRepository, storage: () => InvitationStore) {
    this.repository = repository;
    this.storage = storage;
  }

  async create(input: CreateInvitation): Promise<CreatedInvitation> {
    const storage = this.storage();
    const code = randomBytes(32).toString("base64url");
    const codeHash = createHash("sha256").update(code, "utf8").digest("hex");
    const { guestUserId, invitationId, inviteExpiresAt, sessionDurationHours } =
      await this.repository.provision({ ...input, codeHash });

    try {
      await storage.putInvitationManifest({ codeHash, invitationId, guestUserId, inviteExpiresAt });
    } catch (publicationError) {
      try {
        await this.repository.revoke(guestUserId);
      } catch {
        throw new Error(
          `Could not publish the invitation or lock guest ${guestUserId}. Run revoke for this guest before retrying.`,
        );
      }
      throw publicationError;
    }

    return { guestUserId, invitationId, inviteExpiresAt, sessionDurationHours, code };
  }

  list(status?: GuestStatus): Promise<GuestAccountListItem[]> {
    return this.repository.list(status);
  }

  async revoke(guestUserId: string): Promise<LockedGuestInfo | null> {
    const storage = this.storage();
    const locked = await this.repository.revoke(guestUserId);
    if (!locked) return null;

    // Always reconcile storage, including when a previous call already committed the DB lock.
    await storage.writeRevocationTombstone(guestUserId, "revoked");
    if (locked.codeHash) {
      await storage.markInvitationManifestStatus(locked.codeHash, "revoked");
    }
    return locked;
  }
}
